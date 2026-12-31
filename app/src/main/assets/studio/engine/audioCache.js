// audioCache.js — 書き出し音声の AAC キャッシュ (v7.0.29〜)
//
// 設計は aac-cache-evaluation.md が正。書き出しで実際にエンコードした
// AAC フレーム列を捕捉し、プロジェクトの「派生データ」として保持する
// (ZIP では cache/export-audio.aac + project.json の audioCache 記述子、
// オートセーブでは専用 blob キー)。次回書き出しで失効キーが完全に一致
// すれば、音声フェーズ (デコード→ミックス→エンコード) を丸ごと省略し
// 多重化だけを行う。
//
// 不変条件:
// - キャッシュは再生成可能な派生データであり、利用者データではない。
//   旧版で開くと無視され、旧版で保存し直すと落ちるが、失われるのは
//   キャッシュだけでプロジェクトは無傷 (stills / references のような
//   利用者データとは扱いが違う。保存時の確認ダイアログも出さない)。
// - 失効キーは確率的要約を使わない。メイン音源・音素材はバイト内容の
//   CRC-32、クリップ側は全量直列化で同一性を取る。同定できない要素が
//   1つでもあればキーは作れず、キャッシュは使われない (再計算側に倒す)。
// - ミックスの入力・処理 (ミックス段のコード、既定値、素材の正規化等)
//   を変えたら AUDIO_CACHE_MIX_VERSION を必ず上げること。上げ忘れると
//   旧ミックス結果のキャッシュが新コードで使われてしまう。
// - 対象は全尺の通常書き出しと AI 確認用動画 (設定一致時) のみ。
//   部分範囲・使用箇所動画は AAC フレーム格子 (1024 サンプル) では
//   サンプル精度の切り出しができないため常に対象外。分割パートには
//   載せない。

import { crc32OfBuffer, createCrc32Counter } from './zipEntries.js?ver=8.4.2';
import {
  getMainSegments,
  estimateWholeTrackPcmBytes,
  WHOLE_TRACK_EXPORT_MAX_PCM_BYTES,
} from './mainSegments.js?ver=8.4.2';
import { analyzeWholeTrackEligibility } from './audio.js?ver=8.4.2';
import { midiSettingsSignature } from './midiMain.js?ver=8.4.2';
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';

// ミックス処理の世代。ミックス結果に影響するコード・既定値を変えたら
// 必ず +1 する (AI_MAINTENANCE_GUIDE.md §10 参照)。
export const AUDIO_CACHE_MIX_VERSION = 1;

export const AUDIO_CACHE_FILE_PATH = 'cache/export-audio.aac';
// ZIP へ同梱する上限 (評価 §6.5 案A): 尺 30 分超のプロジェクトでは
// ZIP には入れず、オートセーブ層にだけ保持する。
export const AUDIO_CACHE_ZIP_MAX_DURATION_SEC = 1800;

// 失効キーの部品と、センチネル行に出す日本語名。照合はこの順序で行い、
// 最初に食い違った部品名を理由として報告する。
export const AUDIO_CACHE_KEY_PARTS = [
  'mixVersion',
  'mainAudio',
  'audioAssets',
  'clips',
  'lanes',
  'mixParams',
  'vocal',
  'audioSettings',
];
export const AUDIO_CACHE_PART_LABELS = {
  mixVersion: 'ミックス処理',
  mainAudio: 'メイン音源',
  audioAssets: '音素材',
  clips: 'クリップ',
  lanes: 'レーン設定',
  mixParams: 'ミックス設定',
  vocal: 'ボーカル',
  audioSettings: '音声設定',
};

// ---------------------------------------------------------------------
// 小物: ハッシュ・正規直列化・base64
// ---------------------------------------------------------------------

// exportResume.js の指紋と同じ cyrb53 (決定的ハッシュ)。
function hashString(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function round4(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : 0;
}

// 決定的な全量直列化: オブジェクトキーを再帰的にソートし、プレーンな
// データだけを通す。関数・undefined・シンボルは落とし、Blob 等の実行時
// オブジェクトは安定したトークンに置換する (exportResume の
// summarizeAsset と同じ考え方)。クリップに将来追加される音に関わる
// プロパティは、プレーンデータである限り自動的にキーへ入る。
export function stableSerialize(value) {
  const seen = new Set();
  const walk = (v) => {
    if (v === null || v === undefined) return null;
    const t = typeof v;
    if (t === 'number') return Number.isFinite(v) ? v : String(v);
    if (t === 'string' || t === 'boolean') return v;
    if (t === 'function' || t === 'symbol' || t === 'bigint') return undefined;
    if (Array.isArray(v)) return v.map((x) => walk(x) ?? null);
    if (typeof Blob !== 'undefined' && v instanceof Blob) return { __blob: v.size, type: v.type || '' };
    if (v instanceof ArrayBuffer) return { __buf: v.byteLength };
    if (ArrayBuffer.isView(v)) return { __view: v.byteLength };
    if (typeof v === 'object') {
      const proto = Object.getPrototypeOf(v);
      const isPlain = proto === Object.prototype || proto === null;
      if (!isPlain) {
        // AudioBuffer / HTMLCanvasElement 等の実行時オブジェクトは
        // 寸法だけの安定トークンにする (中身の同一性は別部品で取る)。
        if (typeof v.length === 'number' && typeof v.duration === 'number' && typeof v.sampleRate === 'number') {
          return { __audioBuffer: v.length, ch: v.numberOfChannels || 0, sr: v.sampleRate };
        }
        if (typeof v.width === 'number' && typeof v.height === 'number') {
          return { __sized: v.width, h: v.height };
        }
        return { __obj: (v.constructor && v.constructor.name) || 'object' };
      }
      if (seen.has(v)) return { __cycle: true };
      seen.add(v);
      const out = {};
      for (const k of Object.keys(v).sort()) {
        const w = walk(v[k]);
        if (w !== undefined) out[k] = w;
      }
      seen.delete(v);
      return out;
    }
    return String(v);
  };
  return JSON.stringify(walk(value) ?? null);
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(String(b64), 'base64'));
  const s = atob(String(b64));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------
// 素材の同一性 (CRC-32)
// ---------------------------------------------------------------------

// 素材オブジェクトの現在のバイト源。deckAssetMeasureKey と同じ発想で、
// 検証キーはオブジェクト参照そのものも含めるため、トリム等で実体が
// 差し替われば参照不一致で再同定される (同サイズの別バイトでも安全)。
// バイト源のフィールドは保持形態で違う: デッキ素材は mediaBlob、
// メイン音源とその区間は file。
function byteSourceRefs(item) {
  return {
    blob: item && item.mediaBlob instanceof Blob ? item.mediaBlob : null,
    file: item && item.file instanceof Blob ? item.file : null,
    entryRef: item && item.entryRef && typeof item.entryRef === 'object' ? item.entryRef : null,
    buffer: item && item.audioBuffer && typeof item.audioBuffer === 'object' ? item.audioBuffer : null,
  };
}

// AudioBuffer の PCM 全量に対する CRC-32 (チャンネル順に Float32 バイト列)。
export function crc32OfAudioBufferPcm(audioBuffer) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') return null;
  const counter = createCrc32Counter();
  let bytes = 0;
  const channels = Math.max(1, audioBuffer.numberOfChannels || 1);
  for (let ch = 0; ch < channels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    const view = new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
    counter.update(view);
    bytes += view.byteLength;
  }
  return { crc: counter.digest() >>> 0, size: bytes };
}

// 1素材のバイト同一性を同定する。同定結果は素材オブジェクトへ検証付き
// でキャッシュする (projectArchive の __vsZipBytes と同じ作法)。
// 優先順位は「ミックスが実際にデコードする現在の源」:
//   1. mediaBlob / file (現行のバイト実体。トリム差し替え後はこれが正)
//   2. entryRef の中央目録 CRC (未実体化の遅延素材。読み取り不要)
//   3. audioBuffer の PCM CRC (バイト源を持たない録音系など)
// どれでも同定できなければ null (= キーを作らず再計算側に倒す)。
export async function determineByteIdentity(item) {
  if (!item || typeof item !== 'object') return null;
  const refs = byteSourceRefs(item);
  const cached = item.__vsContentCrc;
  if (
    cached &&
    cached.blob === refs.blob &&
    cached.file === refs.file &&
    cached.entryRef === refs.entryRef &&
    cached.buffer === refs.buffer &&
    Number.isFinite(cached.crc)
  ) {
    return { crc: cached.crc >>> 0, size: cached.size };
  }
  let result = null;
  const byteBlob = refs.blob || refs.file;
  if (byteBlob) {
    const buf = await byteBlob.arrayBuffer();
    result = { crc: crc32OfBuffer(buf), size: byteBlob.size };
  } else if (refs.entryRef && Number.isFinite(refs.entryRef.crc32) && Number.isFinite(refs.entryRef.rawSize)) {
    result = { crc: refs.entryRef.crc32 >>> 0, size: refs.entryRef.rawSize };
  } else if (refs.buffer) {
    result = crc32OfAudioBufferPcm(refs.buffer);
  }
  if (result) {
    try {
      item.__vsContentCrc = { ...refs, crc: result.crc >>> 0, size: result.size };
    } catch {
      /* 読み取り専用オブジェクト等ではキャッシュを諦める */
    }
  }
  return result;
}

// メイン音源の同一性。区間列は区間ごとの {crc, size, duration} と
// デコード経路 (全体デコードか区間デコードか) まで含める — 経路が
// 変われば継ぎ目の音も変わり得るため (評価 §5.2)。
export async function determineMainAudioIdentity(audioData) {
  if (!audioData || typeof audioData !== 'object') return null;
  const segments = getMainSegments(audioData);
  if (segments && segments.length > 0) {
    const parts = [];
    for (const seg of segments) {
      const identity = await determineByteIdentity(seg);
      if (!identity) return null;
      parts.push({ crc: identity.crc, size: identity.size, duration: round4(seg.duration || 0) });
    }
    let decodePath = 'segments';
    if (segments.length >= 2) {
      try {
        const plan = await analyzeWholeTrackEligibility(audioData);
        if (plan && estimateWholeTrackPcmBytes(plan.totalDurationSec, plan.channels) <= WHOLE_TRACK_EXPORT_MAX_PCM_BYTES) {
          decodePath = 'whole';
        }
      } catch {
        decodePath = 'segments';
      }
    }
    return {
      segments: parts,
      count: parts.length,
      decodePath,
      duration: round4(parts.reduce((sum, p) => sum + (p.duration || 0), 0)),
    };
  }
  const identity = await determineByteIdentity(audioData);
  if (!identity) return null;
  return {
    segments: [{ crc: identity.crc, size: identity.size, duration: round4(audioData.duration || 0) }],
    count: 1,
    decodePath: 'single',
    duration: round4(audioData.duration || 0),
    // v8.0.0: MIDI メインは .mid バイトが同じでもパート設定でベイク
    // 結果 (ミックス) が変わるため、設定の署名を同一性へ含める
    // (含めないと音量変更前の書き出し音声が再利用されてしまう)。
    ...(audioData.kind === 'midi' ? { midiBake: midiSettingsSignature(audioData.midiSettings) } : {}),
  };
}

// ---------------------------------------------------------------------
// 失効キー
// ---------------------------------------------------------------------

// 書き出し1回分の入力から失効キーを作る。同定不能な要素があれば null。
// input: {
//   audioData, deck: [item...], clips,
//   mutedLanes, soloLanes, soloGroupIds,
//   bgmVolume, bgmVocalCancel, vocalTrack, vocalMixConfig,
//   introDur, outroDur,
//   audioSettings: { sampleRate, channels, bitrate },
// }
export async function buildAudioCacheKey(input) {
  if (!input || typeof input !== 'object') return null;
  const mainIdentity = await determineMainAudioIdentity(input.audioData);
  if (!mainIdentity) return null;

  const audioAssetParts = [];
  const deckItems = Array.isArray(input.deck) ? input.deck : [];
  for (const item of deckItems) {
    if (!item || (!item.isAudio && !item.isVideo)) continue;
    const identity = await determineByteIdentity(item);
    if (!identity) return null;
    audioAssetParts.push({ id: String(item.id ?? ''), crc: identity.crc, size: identity.size });
  }
  audioAssetParts.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  let vocalPayload = 'null';
  if (input.vocalTrack) {
    const vocalBuffer = input.vocalTrack.audioBuffer;
    if (!vocalBuffer) return null;
    const pcm = crc32OfAudioBufferPcm(vocalBuffer);
    if (!pcm) return null;
    vocalPayload = stableSerialize({
      startOffsetSec: round4(input.vocalTrack.startOffsetSec || 0),
      duration: round4(vocalBuffer.duration || 0),
      crc: pcm.crc,
      size: pcm.size,
    });
  }

  const settings = input.audioSettings || {};
  if (!Number.isFinite(settings.sampleRate) || !Number.isFinite(settings.channels) || !Number.isFinite(settings.bitrate)) {
    return null;
  }

  const partPayloads = {
    mixVersion: String(AUDIO_CACHE_MIX_VERSION),
    mainAudio: stableSerialize(mainIdentity),
    audioAssets: stableSerialize(audioAssetParts),
    clips: stableSerialize(Array.isArray(input.clips) ? input.clips : []),
    lanes: stableSerialize({
      muted: Array.isArray(input.mutedLanes) ? input.mutedLanes.map(Boolean) : [],
      solo: Array.isArray(input.soloLanes) ? input.soloLanes.map(Boolean) : [],
      soloGroups: Array.isArray(input.soloGroupIds) ? input.soloGroupIds.map(String) : null,
    }),
    mixParams: stableSerialize({
      bgmVolume: input.bgmVolume ?? 1,
      bgmVocalCancel: Boolean(input.bgmVocalCancel),
      // vocalMixConfig はボーカルがあり実設定が渡ったときだけ部品へ
      // 含める。ボーカル有無そのものは vocal 部品が担う (不一致の理由
      // が「ボーカル」になるように)。
      vocalMixConfig: input.vocalTrack && input.vocalMixConfig ? stableSerialize(input.vocalMixConfig) : null,
      introDur: round4(input.introDur || 0),
      outroDur: round4(input.outroDur || 0),
    }),
    vocal: vocalPayload,
    audioSettings: stableSerialize({
      codec: 'aac',
      sampleRate: settings.sampleRate,
      channels: settings.channels,
      bitrate: settings.bitrate,
    }),
  };
  const parts = {};
  for (const name of AUDIO_CACHE_KEY_PARTS) {
    parts[name] = name === 'mixVersion' ? partPayloads[name] : hashString(partPayloads[name]);
  }
  const hash = hashString(AUDIO_CACHE_KEY_PARTS.map((name) => `${name}=${parts[name]}`).join('|'));
  return { parts, hash };
}

// 保存済みキーと現在キーの照合。最初に食い違った部品名を返す。
export function compareAudioCacheKeys(storedKey, currentKey) {
  if (!storedKey || !currentKey || !storedKey.parts || !currentKey.parts) {
    return { match: false, mismatch: 'mixVersion' };
  }
  for (const name of AUDIO_CACHE_KEY_PARTS) {
    if (String(storedKey.parts[name] ?? '') !== String(currentKey.parts[name] ?? '')) {
      return { match: false, mismatch: name };
    }
  }
  if (storedKey.hash && currentKey.hash && storedKey.hash !== currentKey.hash) {
    return { match: false, mismatch: 'mixVersion' };
  }
  return { match: true, mismatch: null };
}

// 記述子の検証と正規化 (ZIP / オートセーブから読んだ外部データを信用
// しない)。通らなければ null = キャッシュ無しとして通常経路へ。
export function normalizeAudioCacheDescriptor(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.format !== 'adts' || raw.codec !== 'aac-lc') return null;
  const sampleRate = Number(raw.sampleRate);
  const channels = Number(raw.channels);
  const frames = Number(raw.frames);
  const totalSamples = Number(raw.totalSamples);
  const bytes = Number(raw.bytes);
  if (![22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000].includes(sampleRate)) return null;
  if (!(channels === 1 || channels === 2)) return null;
  if (!Number.isFinite(frames) || frames <= 0 || !Number.isFinite(totalSamples) || totalSamples <= 0) return null;
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  const key = raw.key && typeof raw.key === 'object' ? raw.key : null;
  if (!key || !key.parts || typeof key.parts !== 'object' || typeof key.hash !== 'string' || !key.hash) return null;
  const parts = {};
  for (const name of AUDIO_CACHE_KEY_PARTS) {
    if (key.parts[name] === undefined || key.parts[name] === null) return null;
    parts[name] = String(key.parts[name]);
  }
  const timing = raw.timing && typeof raw.timing === 'object' ? raw.timing : null;
  if (!timing || (timing.mode !== 'grid' && timing.mode !== 'table')) return null;
  const cleanTiming = { mode: timing.mode };
  if (timing.mode === 'grid') {
    if (Number.isFinite(Number(timing.lastDuration)) && Number(timing.lastDuration) > 0) {
      cleanTiming.lastDuration = Math.round(Number(timing.lastDuration));
    }
  }
  if (timing.mode === 'table') {
    if (!Array.isArray(timing.ts) || !Array.isArray(timing.dur) || timing.ts.length !== frames || timing.dur.length !== frames) return null;
    cleanTiming.ts = timing.ts.map((v) => Number(v) || 0);
    cleanTiming.dur = timing.dur.map((v) => Number(v) || 0);
    cleanTiming.types = Array.isArray(timing.types) ? timing.types.map((v) => (v === 'delta' ? 'delta' : 'key')) : null;
  }
  let asc = null;
  if (typeof raw.asc === 'string' && raw.asc) {
    try {
      const decoded = base64ToBytes(raw.asc);
      if (decoded.length >= 2) asc = raw.asc;
    } catch {
      asc = null;
    }
  }
  return {
    file: AUDIO_CACHE_FILE_PATH,
    format: 'adts',
    codec: 'aac-lc',
    sampleRate,
    channels,
    bitrate: Number(raw.bitrate) || 0,
    frames,
    totalSamples,
    bytes,
    adtsCrc: Number.isFinite(Number(raw.adtsCrc)) ? Number(raw.adtsCrc) >>> 0 : null,
    asc,
    timing: cleanTiming,
    key: { parts, hash: key.hash },
    mixVersion: Number(raw.mixVersion) || AUDIO_CACHE_MIX_VERSION,
    generatedBy: typeof raw.generatedBy === 'string' ? raw.generatedBy : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
  };
}

// 記述子の AudioSpecificConfig バイト列 (多重化の decoderConfig 用)。
export function audioCacheAscBytes(descriptor) {
  if (descriptor && typeof descriptor.asc === 'string' && descriptor.asc) {
    try {
      return base64ToBytes(descriptor.asc);
    } catch {
      /* fall through */
    }
  }
  // ASC が無い場合はサンプリング周波数表から合成する (AAC-LC)。
  const sr = descriptor?.sampleRate || 48000;
  const ch = descriptor?.channels || 2;
  const idx = AAC_SAMPLING_FREQUENCIES.indexOf(sr);
  if (idx < 0) return null;
  const asc = new Uint8Array(2);
  const bits = ((2 << 11) | (idx << 7) | (ch << 3)) >>> 0;
  asc[0] = (bits >> 8) & 0xff;
  asc[1] = bits & 0xff;
  return asc;
}

// センチネル行用の短い設定ラベル: "48kHz AAC 96k"
export function audioCacheSettingsLabel(descriptor) {
  if (!descriptor) return 'AAC';
  const sr = Number(descriptor.sampleRate) || 0;
  const srLabel = sr ? (sr % 1000 === 0 ? `${sr / 1000}kHz` : `${(sr / 1000).toFixed(1)}kHz`) : '?kHz';
  const br = Number(descriptor.bitrate) || 0;
  return `${srLabel} AAC${br ? ` ${Math.round(br / 1000)}k` : ''}`;
}

// ---------------------------------------------------------------------
// ADTS
// ---------------------------------------------------------------------

const AAC_SAMPLING_FREQUENCIES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

function buildAdtsHeader({ sampleRate, channels, payloadLength }) {
  const srIndex = AAC_SAMPLING_FREQUENCIES.indexOf(sampleRate);
  if (srIndex < 0) return null;
  const frameLength = payloadLength + 7;
  if (frameLength > 0x1fff) return null;
  const h = new Uint8Array(7);
  // syncword 0xFFF, ID=0 (MPEG-4), layer=00, protection_absent=1
  h[0] = 0xff;
  h[1] = 0xf1;
  h[2] = ((1 << 6) | (srIndex << 2) | ((channels >> 2) & 1)) & 0xff; // profile=1 (AAC LC) + sr index + ch bit
  h[3] = (((channels & 3) << 6) | ((frameLength >> 11) & 0x3)) & 0xff;
  h[4] = (frameLength >> 3) & 0xff;
  h[5] = (((frameLength & 0x7) << 5) | 0x1f) & 0xff; // fullness low bits
  h[6] = 0xfc; // fullness + num_raw_data_blocks=0
  return h;
}

// 生 AAC フレーム列を ADTS ストリームへ包む。
export function wrapAacFramesAsAdts(frames, { sampleRate, channels }) {
  const parts = [];
  let total = 0;
  for (const frame of frames) {
    const data = frame.data instanceof Uint8Array ? frame.data : new Uint8Array(frame.data);
    const header = buildAdtsHeader({ sampleRate, channels, payloadLength: data.length });
    if (!header) return null;
    parts.push(header, data);
    total += header.length + data.length;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ADTS ストリームを検証しながらフレーム列へ戻す。壊れていれば null。
export function parseAdtsStream(bytes) {
  if (!bytes || bytes.length < 7) return null;
  const frames = [];
  let off = 0;
  let sampleRate = 0;
  let channels = 0;
  while (off < bytes.length) {
    if (off + 7 > bytes.length) return null;
    if (bytes[off] !== 0xff || (bytes[off + 1] & 0xf0) !== 0xf0) return null;
    if ((bytes[off + 1] & 0x6) !== 0) return null; // layer must be 00
    const srIndex = (bytes[off + 2] >> 2) & 0xf;
    if (srIndex >= AAC_SAMPLING_FREQUENCIES.length) return null;
    const ch = ((bytes[off + 2] & 0x1) << 2) | ((bytes[off + 3] >> 6) & 0x3);
    const frameLength = ((bytes[off + 3] & 0x3) << 11) | (bytes[off + 4] << 3) | ((bytes[off + 5] >> 5) & 0x7);
    if (frameLength < 7 || off + frameLength > bytes.length) return null;
    const sr = AAC_SAMPLING_FREQUENCIES[srIndex];
    if (!sampleRate) {
      sampleRate = sr;
      channels = ch;
    } else if (sr !== sampleRate || ch !== channels) {
      return null;
    }
    frames.push({ data: bytes.slice(off + 7, off + frameLength) });
    off += frameLength;
  }
  if (frames.length === 0 || off !== bytes.length) return null;
  return { sampleRate, channels, frames };
}

// ---------------------------------------------------------------------
// 捕捉コレクタ (エンコーダ出力 → 記述子 + ADTS)
// ---------------------------------------------------------------------

const AAC_FRAME_SAMPLES = 1024;

// エンコーダのコールバックからフレームを集め、書き出し成功時に
// finalize() で記述子と ADTS を確定する。タイムスタンプが 1024
// サンプル格子どおりなら timing は grid (時刻表を持たない)、崩れて
// いれば実測の時刻表 (table) を記述子へ残す — どちらの場合も再利用
// されるフレーム列・時刻はエンコーダが実際に出したものと同一になる。
export function createAudioCacheCapture({ sampleRate, channels }) {
  const frames = [];
  let asc = null;
  let fedSamples = 0;
  return {
    noteFedSamples(n) {
      if (Number.isFinite(n) && n > 0) fedSamples += n;
    },
    pushChunk({ data, timestamp, duration, type, description }) {
      if (!data) return;
      frames.push({
        data: data instanceof Uint8Array ? data.slice() : new Uint8Array(data),
        timestamp: Number.isFinite(timestamp) ? Math.round(timestamp) : null,
        duration: Number.isFinite(duration) ? Math.round(duration) : null,
        type: type === 'delta' ? 'delta' : 'key',
      });
      if (!asc && description && description.byteLength >= 2) {
        asc = description instanceof Uint8Array ? description.slice() : new Uint8Array(description);
      }
    },
    get frameCount() {
      return frames.length;
    },
    get fedSamples() {
      return fedSamples;
    },
    finalize({ key, bitrate }) {
      if (!key || frames.length === 0 || fedSamples <= 0) return null;
      // 欠けた duration は隣接タイムスタンプと総サンプル数から補う。
      const totalUs = Math.round((fedSamples * 1e6) / sampleRate);
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        if (f.timestamp === null) return null;
        if (f.duration === null) {
          const next = i + 1 < frames.length ? frames[i + 1].timestamp : totalUs;
          f.duration = Math.max(0, next - f.timestamp);
        }
      }
      // 格子判定: タイムスタンプはフィーダ由来で 1024 サンプル格子に
      // 厳密に乗り (ts_i = round(i*1024*1e6/sr))、全フレーム key で、
      // 最終以外の duration が公称フレーム長 round(1024*1e6/sr) と一致
      // するときだけ grid とする。最終フレームの duration は端数で
      // 格子差分と最大 1µs ずれるため、実測値を lastDuration として
      // 別に持つ (再構成は常に実測どおりになる)。どれか1つでも崩れて
      // いれば時刻表 (table) で実測値をそのまま保持する。
      const nominalDur = Math.round((AAC_FRAME_SAMPLES * 1e6) / sampleRate);
      let grid = frames[0].timestamp === 0 && frames.every((f) => f.type === 'key');
      if (grid) {
        for (let i = 0; i < frames.length; i++) {
          const expectedTs = Math.round((i * AAC_FRAME_SAMPLES * 1e6) / sampleRate);
          if (frames[i].timestamp !== expectedTs) {
            grid = false;
            break;
          }
          if (i < frames.length - 1 && frames[i].duration !== nominalDur) {
            grid = false;
            break;
          }
        }
      }
      const adts = wrapAacFramesAsAdts(frames, { sampleRate, channels });
      if (!adts) return null;
      const timing = grid
        ? { mode: 'grid', lastDuration: frames[frames.length - 1].duration }
        : {
            mode: 'table',
            ts: frames.map((f) => f.timestamp),
            dur: frames.map((f) => f.duration),
            types: frames.map((f) => f.type),
          };
      const descriptor = {
        file: AUDIO_CACHE_FILE_PATH,
        format: 'adts',
        codec: 'aac-lc',
        sampleRate,
        channels,
        bitrate: Number(bitrate) || 0,
        frames: frames.length,
        totalSamples: fedSamples,
        bytes: adts.length,
        adtsCrc: crc32OfBuffer(adts),
        asc: asc ? bytesToBase64(asc) : null,
        timing,
        key,
        mixVersion: AUDIO_CACHE_MIX_VERSION,
        generatedBy: `VERMILION STUDIO v${APP_VERSION}`,
        createdAt: new Date().toISOString(),
      };
      return { descriptor, adts };
    },
  };
}

// 記述子と実フレーム列から、多重化へ渡すフレーム (時刻つき) を再構成
// する。ADTS の中身・記述子の整合が取れなければ null。
export function buildReplayFrames(descriptor, adtsBytes) {
  const desc = normalizeAudioCacheDescriptor(descriptor);
  if (!desc || !adtsBytes) return null;
  const bytes = adtsBytes instanceof Uint8Array ? adtsBytes : new Uint8Array(adtsBytes);
  if (bytes.length !== desc.bytes) return null;
  // ペイロードの破損は ADTS の構造検証では検出できないため、記述子の
  // CRC-32 (ADTS 全体) で照合する。entryRef 経由は展開時にも CRC
  // 照合されるが、オートセーブ blob 等の経路ではここが唯一の検査。
  if (desc.adtsCrc != null && crc32OfBuffer(bytes) !== desc.adtsCrc) return null;
  const parsed = parseAdtsStream(bytes);
  if (!parsed) return null;
  if (parsed.sampleRate !== desc.sampleRate || parsed.channels !== desc.channels) return null;
  if (parsed.frames.length !== desc.frames) return null;
  const sr = desc.sampleRate;
  const totalUs = Math.round((desc.totalSamples * 1e6) / sr);
  const out = [];
  for (let i = 0; i < parsed.frames.length; i++) {
    let timestamp;
    let duration;
    let type = 'key';
    if (desc.timing.mode === 'grid') {
      timestamp = Math.round((i * AAC_FRAME_SAMPLES * 1e6) / sr);
      if (i < parsed.frames.length - 1) {
        duration = Math.round((AAC_FRAME_SAMPLES * 1e6) / sr);
      } else if (Number.isFinite(desc.timing.lastDuration)) {
        duration = desc.timing.lastDuration;
      } else {
        duration = Math.max(0, totalUs - timestamp);
      }
    } else {
      timestamp = desc.timing.ts[i];
      duration = desc.timing.dur[i];
      type = desc.timing.types ? desc.timing.types[i] : 'key';
    }
    out.push({ data: parsed.frames[i].data, timestamp, duration, type });
  }
  return out;
}
