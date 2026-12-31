/**
 * midiMain.js — v8.0.0: Nocturne MIDI Player 同梱の中核モジュール。
 *
 * 役割:
 *  - SMF (.mid) のパース (nocturneCore の readMidi) と曲モデルの保持
 *  - SF2 バンク (TimGM6mb.sf2 等、GPL v2) の解決と PCM ベイク
 *    (v8.1.1〜: バンクは端末内登録が最優先。midiBankStore.js を参照)
 *    (OfflineAudioContext へ本家 Engine.play を時刻指定スケジューラとして移植。
 *     ベイク結果は通常の AudioBuffer として既存の全体バッファ経路へ渡る)
 *  - MIDI ステージ素材 (デッキ素材) の生成と、ステージ描画キャンバスの管理
 *    (描画は本家 stage() の draw(t) — 時刻の純粋関数)
 *
 * パート設定 (audio.midi / asset.midiSettings) は
 *   { groups: [{ volume: 0..1.5, muted: bool } × 8], ahead: 秒 }
 * の形で正規化され、メイン音源とそのミラー素材では「同じオブジェクト」を
 * 共有する (映像側のミュート表示とベイク音量が常時連動する)。
 */
import { createNocturneCore } from './nocturneCore.js?ver=8.4.2';
import {
  DEVICE_FILE_KEYS,
  deleteDeviceFile,
  getDeviceFile,
  getDeviceFileMeta,
  putDeviceFile,
} from './midiBankStore.js?ver=8.4.2';

let coreSingleton = null;
export function getNocturneCore() {
  if (!coreSingleton) coreSingleton = createNocturneCore();
  return coreSingleton;
}

export const MIDI_GROUP_COUNT = 8;

/** パート (グループ) の表示名 — 本家プレイヤーの labels そのまま。 */
export function midiGroupLabels() {
  return getNocturneCore().labels;
}
export const MIDI_STAGE_WIDTH = 1920;
export const MIDI_STAGE_HEIGHT = 1080;

// ---------------------------------------------------------------------------
// CRC-32 (ZIP / 既存 determineByteIdentity と同じ物差し)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
// パート設定の正規化とベイク失効キー
// ---------------------------------------------------------------------------
const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

export function normalizeMidiSettings(raw) {
  const groups = [];
  for (let i = 0; i < MIDI_GROUP_COUNT; i++) {
    const g = raw?.groups?.[i];
    groups.push({
      volume: clampNum(g?.volume, 0, 1.5, 1),
      muted: Boolean(g?.muted),
    });
  }
  return {
    groups,
    ahead: clampNum(raw?.ahead, 0.5, 6, 2.04),
  };
}

export function isDefaultMidiSettings(settings) {
  const s = normalizeMidiSettings(settings);
  return s.ahead === 2.04 && s.groups.every((g) => g.volume === 1 && !g.muted);
}

/** ベイク結果の失効キー要素 (ahead は音に影響しないので含めない)。 */
export function midiSettingsSignature(settings) {
  const s = normalizeMidiSettings(settings);
  return s.groups.map((g) => `${g.muted ? 0 : 1}:${Math.round(g.volume * 200)}`).join('|');
}

export function midiBakeKey(bytesCrc, settings) {
  return `midi-bake:${(bytesCrc >>> 0).toString(16)}:${midiSettingsSignature(settings)}`;
}

/** ステージ描画側のミュート配列 (本家 draw の mutedGroups 形式)。 */
export function midiMutedGroups(settings) {
  const s = normalizeMidiSettings(settings);
  return s.groups.map((g) => g.muted || g.volume <= 0);
}

// ---------------------------------------------------------------------------
// SMF パース
// ---------------------------------------------------------------------------
export function parseMidiSong(arrayBuffer, filename = 'song.mid') {
  return getNocturneCore().readMidi(arrayBuffer, filename);
}

export function isMidiFileName(name) {
  return /\.(mid|midi)$/i.test(String(name || ''));
}

// ---------------------------------------------------------------------------
// SF2 バンクと背景画の解決 (v8.1.1: 端末内登録方式 / v8.1.2: ハブ共通素材)
// ---------------------------------------------------------------------------
// v8.1.0 まではプラグイン同梱の assets/nocturne/ を fetch していたが、
// 実サーバーへ同梱フォルダが展開されず 404 になり MIDI が鳴らなかった。
// v8.1.1 からは「ユーザーが一度 .sf2 を選んだら端末内 (IndexedDB) に
// 保持し、それを使う」方式に移行する (midiBankStore.js)。
// v8.1.2 では取得先にバーミリオンハブの共通素材 (オリジンルート直下の
// /shared/TimGM6mb.sf2) を追加した。ハブ配下 (versions/<版>/) でも
// WordPress (/vs/) でも、同じドメインなら絶対パスで届く。
// 解決の優先順位は「端末内コピー → 自分のサーバーの assets/nocturne/ →
// ハブ共通素材 /shared/ → 未登録の案内 (ファイル選択)」。
// ハブやサーバーから取得したバンクは端末内登録とは扱わない (設定画面の
// 「登録済み」は利用者が登録したファイルだけを指し、削除の意味を保つ)。
// 取得済みバンクは parsedBank に保持されるため、再取得はページを
// 開くたびに最大で一度だけになる。バンク登録は端末ローカルの状態
// であり、プロジェクトには含まれない。
let bankPromise = null;
let bankOverride = null; // テスト用: readBank 済みバンクを直接差す
let parsedBank = null; // 解決済みのパース結果 (端末・サーバー・ハブのどれか)
let parsedBankSource = null; // 'device' | 'server' | 'hub'

export function setMidiBankForTest(bank) {
  bankOverride = bank || null;
}

// v8.1.3: ベイクのフェーズ記録用シンク。audio.js がメイン音源イベント
// シンク（センチネル＋デバッグログ）へ中継する。ベイク処理そのものには
// 一切関与せず、「危険な await の直前」に同期で呼ばれる記録専用。
let midiBakeEventSink = null;
export function setMidiBakeEventSink(fn) {
  midiBakeEventSink = typeof fn === 'function' ? fn : null;
}
function emitBakeEvent(text) {
  if (!midiBakeEventSink) return;
  try {
    midiBakeEventSink(text);
  } catch (_) {}
}

/** 現在解決済みバンクの出所 ('device' | 'server' | 'hub' | null)。 */
export function getParsedBankSource() {
  return parsedBankSource;
}

const BANK_SOURCE_LABELS = { device: '端末内', server: '自サーバー', hub: 'ハブ' };

/**
 * v8.1.3: バンク取得 fetch のタイムアウト（60秒）。接続が応答のないまま
 * stall するとブラウザの TCP タイムアウト（分単位）まで返ってこず、
 * 「デコード中」が永遠に終わらない見た目になっていた。タイムアウトは
 * 理由つきの失敗として投げ、既存の失敗表示に乗せる。
 */
export const MIDI_BANK_FETCH_TIMEOUT_MS = 60000;
async function fetchBankWithTimeout(url, timeoutMs = MIDI_BANK_FETCH_TIMEOUT_MS) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  if (!ctl) return fetch(url);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      ctl.abort();
    } catch (_) {}
  }, timeoutMs);
  try {
    return await fetch(url, { signal: ctl.signal });
  } catch (e) {
    if (timedOut) {
      throw new Error(`音源バンクの取得がタイムアウトしました (${Math.round(timeoutMs / 1000)}秒)`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** SF2 の署名 (RIFF + sfbk) を持つか。 */
export function isSf2ArrayBuffer(buf) {
  if (!buf || typeof buf.byteLength !== 'number' || buf.byteLength < 12) return false;
  const u8 = new Uint8Array(buf, 0, 12);
  const tag = (off) => String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
  return tag(0) === 'RIFF' && tag(8) === 'sfbk';
}

/**
 * SF2 バイト列を検証してパースする。本物でなければ理由つきの例外。
 * 登録時の検証と、端末内コピーの読み出し時の検証を兼ねる。
 */
export function parseSf2Bank(arrayBuffer) {
  if (!isSf2ArrayBuffer(arrayBuffer)) {
    throw new Error(
      'SF2ファイルではありません（RIFF/sfbk の署名がありません）。MIDI音源バンクには .sf2 ファイル（例: TimGM6mb.sf2）を選んでください'
    );
  }
  let bank;
  try {
    bank = getNocturneCore().readBank(arrayBuffer);
  } catch (e) {
    throw new Error(`SF2ファイルを解析できませんでした: ${e?.message || e}`);
  }
  if (!bank || !bank.presets || bank.presets.size === 0) {
    throw new Error('SF2ファイルに音色（プリセット）が含まれていません');
  }
  return bank;
}

export async function loadMidiBank() {
  if (bankOverride) return bankOverride;
  if (parsedBank) return parsedBank;
  if (!bankPromise) {
    const p = (async () => {
      // 1) 端末内コピー (最優先)。
      const stored = await getDeviceFile(DEVICE_FILE_KEYS.MIDI_BANK);
      if (stored?.blob) {
        try {
          const data = await stored.blob.arrayBuffer();
          const bank = parseSf2Bank(data);
          parsedBank = bank;
          parsedBankSource = 'device';
          return bank;
        } catch (_) {
          // 端末内コピーが壊れている場合はサーバー取得へ落とす。
        }
      }
      // 2) 自分のサーバー fetch (従来経路)。
      let fetchError = null;
      try {
        const url = new URL('../nocturne/TimGM6mb.sf2', import.meta.url);
        const res = await fetchBankWithTimeout(url);
        if (!res.ok) throw new Error(`サウンドフォントの読み込みに失敗しました (${res.status})`);
        const data = await res.arrayBuffer();
        const bank = parseSf2Bank(data);
        parsedBank = bank;
        parsedBankSource = 'server';
        return bank;
      } catch (e) {
        fetchError = e;
      }
      // 3) バーミリオンハブの共通素材 (オリジンルート /shared/)。
      // ハブが無い環境では 404 になるだけで、静かに次の候補 (案内) へ進む。
      try {
        const res = await fetchBankWithTimeout('/shared/TimGM6mb.sf2');
        if (!res.ok) throw new Error(`ハブの共通素材からサウンドフォントを取得できませんでした (${res.status})`);
        const data = await res.arrayBuffer();
        const bank = parseSf2Bank(data);
        parsedBank = bank;
        parsedBankSource = 'hub';
        return bank;
      } catch (e) {
        fetchError = e;
      }
      const err = new Error(
        `MIDI音源バンクが未登録で、サーバー・ハブからも取得できませんでした${fetchError ? `（${fetchError.message}）` : ''}。設定の「MIDI音源バンク」から .sf2 ファイルを登録してください`
      );
      err.code = 'MIDI_BANK_MISSING';
      throw err;
    })();
    bankPromise = p;
    // v8.1.0 (v8.0.2 と同じ堅牢化): 取得失敗を恒久キャッシュしない。
    // 失敗した promise は破棄し、次回の呼び出しで再取得する。実サーバーで
    // assets/nocturne/ が 404 だった際、失敗が固定されてページ再読み込み
    // までベイク不能になった実測を受けたもの。
    p.catch(() => {
      if (bankPromise === p) bankPromise = null;
    });
  }
  return bankPromise;
}

// ---------------------------------------------------------------------------
// バンク登録の管理 (設定画面から使う)
// ---------------------------------------------------------------------------
export async function getMidiBankStatus() {
  const meta = await getDeviceFileMeta(DEVICE_FILE_KEYS.MIDI_BANK);
  return {
    registered: Boolean(meta),
    name: meta?.name || null,
    size: meta?.size || 0,
    registeredAt: meta?.registeredAt || 0,
    source: parsedBankSource,
  };
}

/** .sf2 ファイルを検証して端末内に登録する。検証 NG は理由つき例外。 */
export async function registerMidiBank(blob, name) {
  const data = await blob.arrayBuffer();
  const bank = parseSf2Bank(data);
  await putDeviceFile(DEVICE_FILE_KEYS.MIDI_BANK, blob, name || 'soundfont.sf2');
  parsedBank = bank;
  parsedBankSource = 'device';
  bankPromise = null;
  return getMidiBankStatus();
}

export async function removeMidiBank() {
  await deleteDeviceFile(DEVICE_FILE_KEYS.MIDI_BANK);
  parsedBank = null;
  parsedBankSource = null;
  bankPromise = null;
}

// ---------------------------------------------------------------------------
// MIDI ステージ背景画 (無ければ背景なしで成立する)
// ---------------------------------------------------------------------------
// 背景画は装飾であり、ベイク (音) には関与しない。同梱を外した v8.1.1
// では、バンクと同じ端末内登録に乗せた。v8.1.2 ではバンクと同じ解決順
// (端末内 → 自分のサーバーの assets/nocturne/night.png → ハブ共通素材
// /shared/night.png) で自動取得も試す。どこにも無い・読み込み前・消失
// 時は背景なし (stage 側は img.width=0 で背景描画を省き、暗色の地と
// 手続き的な星空で成立する) に倒す。サーバー／ハブから取得した画像は
// 端末内登録とは扱わず、メモリ内にだけ保持する。登録・削除・読み込み
// 完了のたびに nightBgRevision を進め、ステージ描画キャッシュ
// (renderMidiStageCanvas の bgKey) を失効させて次フレームから差し替える。
const EMPTY_BG = { width: 0, height: 0 };
let nightImage = null;
let nightBgRevision = 0;
let nightBgLoadState = 'idle'; // idle | loading | ready | absent | error
let nightBgLoadPromise = null;
let imageDecoderOverride = null; // テスト用

export function setMidiImageDecoderForTest(fn) {
  imageDecoderOverride = typeof fn === 'function' ? fn : null;
}

export function getNightBgRevision() {
  return nightBgRevision;
}

async function decodeImageBlob(blob) {
  if (imageDecoderOverride) return imageDecoderOverride(blob);
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch (_) {}
  }
  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const url = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('画像を読み込めませんでした'));
      img.src = url;
    });
  }
  throw new Error('画像を読み込めない環境です');
}

/** 背景画の読み込みを開始し、読み込めたら返す (無ければ null)。 */
export async function ensureNightBackground() {
  if (nightBgLoadState === 'ready') return nightImage;
  if (nightBgLoadState === 'absent') return null;
  if (nightBgLoadPromise) return nightBgLoadPromise;
  nightBgLoadState = 'loading';
  nightBgLoadPromise = (async () => {
    try {
      // 1) 端末内コピー (最優先)。
      const stored = await getDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
      if (stored?.blob) {
        nightImage = await decodeImageBlob(stored.blob);
        nightBgLoadState = 'ready';
        nightBgRevision++;
        return nightImage;
      }
      // 2) 自分のサーバー (assets/nocturne/night.png) → 3) ハブ共通素材
      // (/shared/night.png)。失敗は静かに次の候補へ進む。
      const candidates = [
        new URL('../nocturne/night.png', import.meta.url),
        '/shared/night.png',
      ];
      for (const url of candidates) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const blob = await res.blob();
          nightImage = await decodeImageBlob(blob);
          nightBgLoadState = 'ready';
          nightBgRevision++;
          return nightImage;
        } catch (_) {
          // この候補は使えない。次の候補へ。
        }
      }
      nightBgLoadState = 'absent';
      return null;
    } catch (_) {
      // 壊れている・消えた場合は背景なしに倒す (次回は再試行する)。
      nightBgLoadState = 'idle';
      return null;
    } finally {
      nightBgLoadPromise = null;
    }
  })();
  return nightBgLoadPromise;
}

export function getNightImage() {
  if (nightBgLoadState === 'idle') void ensureNightBackground();
  return nightImage && nightImage.width ? nightImage : EMPTY_BG;
}

export async function getMidiStageBgStatus() {
  const meta = await getDeviceFileMeta(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
  return {
    registered: Boolean(meta),
    name: meta?.name || null,
    size: meta?.size || 0,
    registeredAt: meta?.registeredAt || 0,
  };
}

/** 背景画を検証 (デコード可否) して端末内に登録する。 */
export async function registerMidiStageBackground(blob, name) {
  let img = null;
  try {
    img = await decodeImageBlob(blob);
  } catch (_) {
    img = null;
  }
  if (!img || !img.width || !img.height) {
    throw new Error('画像ファイルとして読み込めませんでした');
  }
  await putDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG, blob, name || 'background.png');
  nightImage = img;
  nightBgLoadState = 'ready';
  nightBgRevision++;
  return getMidiStageBgStatus();
}

export async function removeMidiStageBackground() {
  await deleteDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
  nightImage = null;
  nightBgLoadState = 'absent';
  nightBgRevision++;
}

// ---------------------------------------------------------------------------
// PCM ベイク: 本家 Engine.play (sound.js) の時刻指定スケジューラ移植。
// 本家は realtime の AudioContext + 28ms ポンプだが、play(n, when) 自体は
// 「when へ向けて全パラメータを時刻指定で並べる」形なので、speed=1 /
// head=0 / zero=0 と置けば OfflineAudioContext へそのまま写せる。
// 声数上限 (192) の数え方だけ、リアルタイムの「鳴っている声」から
// 「予約済みでまだ終わっていない声」へ読み替えている (設計書 §A.3)。
// ---------------------------------------------------------------------------
export async function bakeMidiSong(song, settings, opts = {}) {
  const core = getNocturneCore();
  const { upper, lastAt, clamp } = core;
  // v8.1.3: フェーズ記録（ベイクの数学・スケジューリングには触れない）。
  // 各行は危険な await の「直前」に同期で書く。固まった場合、最後に
  // 残った行が固まったフェーズを指す。
  const bakeNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  emitBakeEvent('[音源] バンク解決開始');
  const bankT0 = bakeNow();
  const bank = opts.bank || (await loadMidiBank());
  const bankSource = opts.bank ? 'provided' : BANK_SOURCE_LABELS[parsedBankSource] || parsedBankSource || '不明';
  emitBakeEvent(`[音源] バンク解決完了: 出所=${bankSource}, ${((bakeNow() - bankT0) / 1000).toFixed(1)}秒`);
  const sampleRate = opts.sampleRate || 48000;
  const OAC =
    opts.OfflineAudioContextImpl ||
    (typeof window !== 'undefined' ? window.OfflineAudioContext || window.webkitOfflineAudioContext : null);
  if (!OAC) throw new Error('OfflineAudioContext が使えない環境です');
  const norm = normalizeMidiSettings(settings);
  // 末尾のリリースが切れないよう少しだけ余分に描く (プロジェクト尺は song.duration のまま)。
  const renderSec = Math.max(0.6, Number(song.duration) || 0) + 1.0;
  const ctx = new OAC(2, Math.ceil(renderSec * sampleRate), sampleRate);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -15;
  comp.ratio.value = 5;
  comp.knee.value = 12;
  const master = ctx.createGain();
  comp.connect(master);
  master.connect(ctx.destination);
  const bus = ctx.createGain();
  bus.connect(comp);
  const mix = norm.groups.map((g) => {
    const node = ctx.createGain();
    node.gain.value = g.muted ? 0 : g.volume;
    node.connect(bus);
    return node;
  });

  const voices = []; // { src, startAt, stopAt }
  const playNote = (n) => {
    const when = n.t;
    const a = ctx;
    const c = song.channels[n.ch];
    const perc = n.ch === 9;
    const list = perc ? bank.presets.get(16384 + n.p) || bank.presets.get(16384) : bank.presets.get(n.p);
    if (!list) return;
    const st = Math.max(0, when);
    let len = Math.max(0.03, n.end - when);
    function auto(param, seq, func) {
      param.setValueAtTime(func(lastAt(seq, when).v), st);
      for (let i = upper(seq, when); i < seq.length && seq[i].t < n.end; i++)
        param.setValueAtTime(func(seq[i].v), seq[i].t);
    }
    for (const z of list) {
      if (n.k < z.lo || n.k > z.hi) continue;
      // 声数上限: 予約済みで未終了の声が 192 に達したら最古を st で打ち切る。
      let live = 0;
      let oldest = null;
      for (const v of voices) {
        if (v.stopAt > st) {
          live++;
          if (!oldest || v.startAt < oldest.startAt) oldest = v;
        }
      }
      if (live >= 192 && oldest) {
        try { oldest.src.stop(st); } catch (_) {}
        oldest.stopAt = st;
      }
      const src = a.createBufferSource();
      const g = z.g;
      src.buffer = bank.buffer(a, z);
      const cents = (n.k - z.root) * (g[56] ?? 100) + z.fine;
      src.playbackRate.value = 2 ** (cents / 1200);
      auto(src.detune, c.bend, (v) => v);
      if ((g[54] & 1) && z.le > z.ls) {
        src.loop = true;
        src.loopStart = z.ls / z.rate;
        src.loopEnd = z.le / z.rate;
      }
      const env = a.createGain();
      const pan = a.createStereoPanner();
      const vol = a.createGain();
      const expr = a.createGain();
      auto(pan.pan, c.pan, (v) => clamp((v - 64) / 64 + (g[17] || 0) / 500, -1, 1));
      auto(vol.gain, c.gain, (v) => (v / 127) ** 1.65);
      auto(expr.gain, c.expr, (v) => v / 127);
      src.connect(env);
      env.connect(vol);
      vol.connect(expr);
      expr.connect(pan);
      pan.connect(mix[n.group]);
      const tc = (i, f) => (g[i] != null ? 2 ** (g[i] / 1200) : f);
      const level = 0.55 * (n.v / 127) ** 1.65 * 10 ** (-(g[48] || 0) / 350);
      const att = Math.min(len * 0.75, clamp(tc(34, 0.002), 0.002, 0.32));
      const hold = Math.min(len, att + tc(35, 0));
      const dec = tc(36, 1);
      const rel = clamp(tc(38, 0.14), 0.035, 1.6);
      if (perc) len = Math.max(len, src.loop ? 0.22 : Math.min(3, src.buffer.duration / src.playbackRate.value));
      const drop = Math.min((g[37] || 0) / 200, (4.8 * (len - hold)) / Math.max(0.01, dec));
      const tail = level * 10 ** -drop;
      const dt = Math.min(len - hold, ((g[37] || 0) * dec) / 960);
      const v = env.gain;
      v.setValueAtTime(0, st);
      v.linearRampToValueAtTime(level, st + att);
      v.setValueAtTime(level, st + hold);
      if (dt > 0) v.exponentialRampToValueAtTime(tail, st + hold + dt);
      v.setValueAtTime(tail, st + len);
      v.exponentialRampToValueAtTime(Math.max(0.00000001, tail * 0.001), st + len + rel);
      src.start(st);
      src.stop(st + len + rel + 0.02);
      voices.push({ src, startAt: st, stopAt: st + len + rel + 0.02 });
    }
  };
  emitBakeEvent(`[音源] スケジューリング開始: ノート ${(song.notes || []).length} 件`);
  const schedT0 = bakeNow();
  for (const n of song.notes) playNote(n);
  emitBakeEvent(`[音源] スケジューリング完了: 声 ${voices.length} 件, ${((bakeNow() - schedT0) / 1000).toFixed(1)}秒`);
  emitBakeEvent(`[音源] レンダリング開始: ${renderSec.toFixed(1)}秒 @${sampleRate}Hz`);
  return ctx.startRendering();
}

// ---------------------------------------------------------------------------
// メイン音源 (MIDI) の audioData ファクトリ
// ---------------------------------------------------------------------------
export function createMidiMainAudioData({ file = null, name = 'song.mid', bytes, song, settings } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const norm = normalizeMidiSettings(settings);
  return {
    name,
    file,
    kind: 'midi',
    isMidi: true,
    duration: Math.max(0.05, Number(song?.duration) || 0),
    audioBuffer: null,
    sourceAudioBuffer: null,
    // 波形はベイク後に実測へ差し替わる (audio.js の ensureMainAudioBuffer)。
    // それまでは遅延登録音源と同じ平坦な仮波形を置く。
    peaks: Array.from(
      { length: Math.max(720, Math.min(28800, Math.ceil((Number(song?.duration) || 0) * 4))) },
      () => 0.05
    ),
    midiBytes: u8,
    midiSong: song || null,
    midiSettings: norm,
    midiBytesCrc: crc32Bytes(u8),
    _midiBakeKey: '',
    initialTempo: song?.tempo?.length > 1 ? song.tempo[1].v : song?.tempo?.[0]?.v || 120,
  };
}

// ---------------------------------------------------------------------------
// MIDI ステージ素材 (デッキ素材) とステージ描画
// ---------------------------------------------------------------------------
function makeStageThumbnail(asset) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 270;
    const draw = getNocturneCore().stage(canvas, EMPTY_BG, asset.midiSong);
    draw(Math.min(6, (asset.duration || 10) / 4), 1, midiMutedGroups(asset.midiSettings), asset.midiSettings.ahead);
    return canvas;
  } catch (_) {
    return null;
  }
}

export function createMidiStageAsset({ id, name, bytes, song, settings, isMainMirror = false } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const asset = {
    id,
    name: name || song?.title || 'MIDIステージ',
    mediaType: 'midi',
    isMidi: true,
    isAudio: false,
    isVideo: false,
    midiBytes: u8,
    midiSong: song || null,
    midiSettings: normalizeMidiSettings(settings),
    midiBg: 'night',
    isMainMidiMirror: Boolean(isMainMirror),
    duration: Math.max(0.05, Number(song?.duration) || 0),
    logicalWidth: MIDI_STAGE_WIDTH,
    logicalHeight: MIDI_STAGE_HEIGHT,
    canvas: null,
    thumbUrl: null,
    _stageCanvas: null,
    _stageDraw: null,
    _stageBgKey: '',
  };
  asset.canvas = makeStageThumbnail(asset);
  if (asset.canvas) {
    try { asset.thumbUrl = asset.canvas.toDataURL('image/png'); } catch (_) {}
  }
  return asset;
}

/**
 * ステージをオフスクリーン (1920×1080) に描いて返す。
 * 描画は本家 draw(t) の純粋関数呼び出しのみで、蓄積状態は持たない。
 */
export function renderMidiStageCanvas(asset, timeSec) {
  if (!asset?.midiSong) return null;
  // v8.1.1: 背景は端末内登録。登録・読み込み完了で revision が進み、
  // キーが変わることで描画関数が作り直され背景が差し替わる。
  const bgKey = asset.midiBg === 'none' ? 'none' : `night:${nightBgRevision}`;
  if (!asset._stageCanvas || asset._stageBgKey !== bgKey) {
    const canvas = document.createElement('canvas');
    canvas.width = MIDI_STAGE_WIDTH;
    canvas.height = MIDI_STAGE_HEIGHT;
    const img = bgKey === 'night' ? getNightImage() : EMPTY_BG;
    asset._stageDraw = getNocturneCore().stage(canvas, img, asset.midiSong);
    asset._stageCanvas = canvas;
    asset._stageBgKey = bgKey;
  }
  const settings = normalizeMidiSettings(asset.midiSettings);
  asset._stageDraw(Math.max(0, Number(timeSec) || 0), 1, midiMutedGroups(settings), settings.ahead);
  return asset._stageCanvas;
}
