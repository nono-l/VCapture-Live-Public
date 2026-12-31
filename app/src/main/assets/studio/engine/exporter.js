import { STAGE_WIDTH, STAGE_HEIGHT, getStageSize, normalizeStageSize, EXPORT_FPS, createExportRenderSession, renderStageFrame, renderAiDebugHud, computeAiHudBands, renderProfile, clearDownscaleCache, clearTextBitmapCache } from './renderer.js?ver=8.4.2';

// v8.1.0: 書き出し解像度はステージに対する倍率で決める (ステージが
// 座標系、解像度指定は出力ピクセルの倍率)。偶数丸めは H.264 の都合。
const evenRound = (v) => Math.max(2, Math.round(v / 2) * 2);
const stageOutDims = (stage, factor) => ({
  outWidth: evenRound(stage.width * factor),
  outHeight: evenRound(stage.height * factor),
});
// v8.1.10: AI確認用のステージ描画先（出力キャンバスとは別。帯の間へ等倍で貼る）
function createAiStageSurface(width, height, alpha = false) {
  const canvas =
    typeof document !== 'undefined' && document.createElement
      ? document.createElement('canvas')
      : new OffscreenCanvas(width, height);
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d', { alpha: Boolean(alpha) }), width, height };
}
const isAiStateMarkLike = (m) => Boolean(m && /^[0-9a-f]{8}$/.test(String(m.hash || '')));
import { getAudioEnergyAtTime, predecodeAudioAssets, ensureMainAudioBuffer, ensureSegmentBuffer, ensureWholeTrackBuffer, releaseWholeTrackBuffer, releaseMainSegmentBuffers, isSeDecodeCandidate, ensureVideoFrames, isVideoFramesPending } from './audio.js?ver=8.4.2';
import { scheduleExportPhaseCheckpoints } from './loadLogStore.js?ver=8.4.2';
import { getMainSegments, segmentStartOffsets, WHOLE_TRACK_EXPORT_MAX_PCM_BYTES } from './mainSegments.js?ver=8.4.2';
import { buildVocalEffectChain, buildBgmVocalCancelChain } from './vocalMix.js?ver=8.4.2';
import { renderCardSlideFrame } from './introOutro.js?ver=8.4.2';
import { computeExportFingerprint, createExportResumeStore, createCheckpointStore } from './exportResume.js?ver=8.4.2';
import { createParallelFrameRenderer, lastParallelSkipReason } from './exportParallel.js?ver=8.4.2';
import { shadowBlurBackend } from './glBlur.js?ver=8.4.2';
import { ensureAudioContextRunning } from './audioSession.js?ver=8.4.2';
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';
import {
  buildAudioCacheKey,
  compareAudioCacheKeys,
  createAudioCacheCapture,
  buildReplayFrames,
  audioCacheAscBytes,
  audioCacheSettingsLabel,
  AUDIO_CACHE_PART_LABELS,
} from './audioCache.js?ver=8.4.2';
import {
  ANIMATED_IMAGE_FORMATS,
  encodeAnimatedGif,
  encodeAnimatedPng,
  encodeAnimatedWebp,
  detectNativeWebpEncodeSupport,
} from './animatedImageEncoder.js?ver=8.4.2';

export { ANIMATED_IMAGE_FORMATS, detectNativeWebpEncodeSupport };

// ---------------------------------------------------------------------------
// v6.19.0: プロ書き出し（コンテナ・映像コーデック・音声フォーマット詳細設定）
// ---------------------------------------------------------------------------
export const PRO_CONTAINERS = [
  {
    id: 'mp4',
    label: 'MP4 (.mp4)',
    desc: '汎用・SNS / スマホ最適',
    mime: 'video/mp4',
    ext: 'mp4',
    videoCodecs: ['avc', 'hevc', 'vp9', 'av1'],
    audioCodecs: ['aac', 'opus', 'none'],
  },
  {
    id: 'webm',
    label: 'WebM (.webm)',
    desc: 'Web / 高圧縮・VP9+Opus',
    mime: 'video/webm',
    ext: 'webm',
    videoCodecs: ['vp9', 'vp8', 'av1'],
    audioCodecs: ['opus', 'none'],
  },
  {
    id: 'mkv',
    label: 'MKV (.mkv)',
    desc: 'Matroska 互換コンテナ',
    mime: 'video/x-matroska',
    ext: 'mkv',
    videoCodecs: ['vp9', 'vp8', 'av1', 'avc'],
    audioCodecs: ['opus', 'none'],
  },
];

export const PRO_VIDEO_CODECS = [
  { id: 'avc', label: 'H.264 (AVC)', desc: '最高互換・全端末で再生可能' },
  { id: 'hevc', label: 'H.265 (HEVC)', desc: '高効率圧縮・Safari/Apple向け' },
  { id: 'vp9', label: 'VP9', desc: 'YouTube/WebM標準・高画質圧縮' },
  { id: 'av1', label: 'AV1', desc: '次世代超高圧縮（対応端末のみ）' },
  { id: 'vp8', label: 'VP8', desc: '軽量WebM互換コーデック' },
];

export const PRO_H264_PROFILES = [
  { id: 'auto', label: '自動' },
  { id: 'high', label: 'High' },
  { id: 'main', label: 'Main' },
  { id: 'baseline', label: 'Baseline' },
];

export const PRO_AUDIO_CODECS = [
  { id: 'aac', label: 'AAC-LC', desc: 'MP4標準・最高互換' },
  { id: 'opus', label: 'Opus', desc: '低ビットレート高音質・48kHz' },
  { id: 'none', label: '音声なし', desc: '映像のみの無音書き出し' },
];

export const PRO_EXPORT_PRESETS = [
  {
    id: 'youtube_master',
    label: 'YouTube 高画質マスター',
    desc: 'MP4 / H.264 High / 1080p 60fps / 16Mbps / AAC 256k',
    container: 'mp4',
    videoCodec: 'avc',
    h264Profile: 'high',
    exportResolution: '1080p',
    fps: 60,
    sizeLimitEnabled: false,
    bitrate: 16_000_000,
    bitrateMode: 'variable',
    keyFrameIntervalSec: 2,
    hardwareAcceleration: 'no-preference',
    audioCodec: 'aac',
    audioBitrate: 256_000,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  {
    id: 'sns_standard',
    label: 'SNS 標準（X / Shorts）',
    desc: 'MP4 / H.264 / 720p 30fps / 目標50MB / AAC 128k',
    container: 'mp4',
    videoCodec: 'avc',
    h264Profile: 'auto',
    exportResolution: '720p',
    fps: 30,
    sizeLimitEnabled: true,
    targetSizeMb: 50,
    bitrate: 6_000_000,
    bitrateMode: 'variable',
    keyFrameIntervalSec: 2,
    hardwareAcceleration: 'no-preference',
    audioCodec: 'aac',
    audioBitrate: 128_000,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  {
    id: 'discord_10mb',
    label: 'Discord 軽量（10MB）',
    desc: 'MP4 / H.264 / 540p 30fps / 目標10MB / AAC 96k',
    container: 'mp4',
    videoCodec: 'avc',
    h264Profile: 'main',
    exportResolution: '540p',
    fps: 30,
    sizeLimitEnabled: true,
    targetSizeMb: 10,
    bitrate: 2_500_000,
    bitrateMode: 'variable',
    keyFrameIntervalSec: 2,
    hardwareAcceleration: 'no-preference',
    audioCodec: 'aac',
    audioBitrate: 96_000,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  {
    id: 'webm_vp9',
    label: 'WebM 高圧縮（VP9）',
    desc: 'WebM / VP9 / 720p 30fps / 4Mbps / Opus 128k',
    container: 'webm',
    videoCodec: 'vp9',
    h264Profile: 'auto',
    exportResolution: '720p',
    fps: 30,
    sizeLimitEnabled: false,
    bitrate: 4_000_000,
    bitrateMode: 'variable',
    keyFrameIntervalSec: 2,
    hardwareAcceleration: 'no-preference',
    audioCodec: 'opus',
    audioBitrate: 128_000,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
  {
    id: 'hevc_hq',
    label: '次世代高効率（H.265）',
    desc: 'MP4 / HEVC / 1080p 30fps / 8Mbps / AAC 192k',
    container: 'mp4',
    videoCodec: 'hevc',
    h264Profile: 'auto',
    exportResolution: '1080p',
    fps: 30,
    sizeLimitEnabled: false,
    bitrate: 8_000_000,
    bitrateMode: 'variable',
    keyFrameIntervalSec: 2,
    hardwareAcceleration: 'no-preference',
    audioCodec: 'aac',
    audioBitrate: 192_000,
    audioSampleRate: 48000,
    audioChannels: 2,
  },
];

export function normalizeProExportOptions(raw = {}) {
  const containerMeta = PRO_CONTAINERS.find((c) => c.id === raw?.container) || PRO_CONTAINERS[0];
  const container = containerMeta.id;
  const videoCodec = containerMeta.videoCodecs.includes(raw?.videoCodec)
    ? raw.videoCodec
    : containerMeta.videoCodecs[0];
  const audioCodec = containerMeta.audioCodecs.includes(raw?.audioCodec)
    ? raw.audioCodec
    : containerMeta.audioCodecs[0];
  const h264Profile = ['auto', 'high', 'main', 'baseline'].includes(raw?.h264Profile)
    ? raw.h264Profile
    : 'auto';
  const bitrateMode = raw?.bitrateMode === 'constant' ? 'constant' : 'variable';
  const keyFrameIntervalSec = Math.max(1, Math.min(10, Number(raw?.keyFrameIntervalSec) || 2));
  const hardwareAcceleration = ['no-preference', 'prefer-hardware', 'prefer-software'].includes(
    raw?.hardwareAcceleration
  )
    ? raw.hardwareAcceleration
    : 'no-preference';
  const audioBitrate =
    audioCodec === 'none'
      ? 0
      : Math.max(32_000, Math.min(512_000, Number(raw?.audioBitrate) || 128_000));
  const audioSampleRate =
    audioCodec === 'opus' ? 48000 : Number(raw?.audioSampleRate) === 44100 ? 44100 : 48000;
  const audioChannels = Number(raw?.audioChannels) === 1 ? 1 : 2;
  return {
    container,
    videoCodec,
    h264Profile,
    bitrateMode,
    keyFrameIntervalSec,
    hardwareAcceleration,
    audioCodec,
    audioBitrate,
    audioSampleRate,
    audioChannels,
  };
}

function pickMediaRecorderMimeType(container = 'mp4', videoCodec = 'avc', audioCodec = 'aac') {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  const vMap = {
    avc: ['avc1.640028', 'avc1.42E01E', 'h264'],
    hevc: ['hvc1', 'hev1', 'hevc'],
    vp9: ['vp9'],
    av1: ['av01', 'av1'],
    vp8: ['vp8'],
  };
  const aMap = {
    aac: ['mp4a.40.2', 'aac'],
    opus: ['opus'],
    none: [],
  };
  const baseMime =
    container === 'mp4'
      ? 'video/mp4'
      : container === 'mkv'
      ? 'video/x-matroska'
      : 'video/webm';
  const vList = vMap[videoCodec] || ['vp9'];
  const aList = aMap[audioCodec] || [];
  const candidates = [];
  for (const vc of vList) {
    if (aList.length) {
      for (const ac of aList) candidates.push(`${baseMime};codecs=${vc},${ac}`);
    }
    candidates.push(`${baseMime};codecs=${vc}`);
  }
  candidates.push(baseMime);
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch (_) {}
  }
  if (MediaRecorder.isTypeSupported('video/mp4')) return 'video/mp4';
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) return 'video/webm;codecs=vp9';
  return 'video/webm';
}

export async function detectProExportSupport({
  container = 'mp4',
  videoCodec = 'avc',
  h264Profile = 'auto',
  bitrateMode = 'variable',
  hardwareAcceleration = 'no-preference',
  audioCodec = 'aac',
  audioSampleRate = 48000,
  audioChannels = 2,
  width = STAGE_WIDTH,
  height = STAGE_HEIGHT,
  fps = EXPORT_FPS,
  videoBitrate = 6_000_000,
  audioBitrate = 128_000,
  exportEngine = 'auto',
} = {}) {
  const norm = normalizeProExportOptions({
    container,
    videoCodec,
    h264Profile,
    bitrateMode,
    hardwareAcceleration,
    audioCodec,
    audioBitrate,
    audioSampleRate,
    audioChannels,
  });

  const canWebCodecsMux =
    (norm.container === 'mp4' && ['avc', 'hevc', 'vp9', 'av1'].includes(norm.videoCodec)) ||
    ((norm.container === 'webm' || norm.container === 'mkv') &&
      ['vp9', 'vp8', 'av1'].includes(norm.videoCodec));

  if (exportEngine !== 'realtime' && canWebCodecsMux) {
    const vCandidates = videoCodecCandidates(width, height, norm.videoCodec, norm.h264Profile);
    const vCfgs = await pickSupportedVideoConfigs(width, height, videoBitrate, fps, vCandidates, {
      bitrateMode: norm.bitrateMode,
      hardwareAcceleration: norm.hardwareAcceleration,
    });
    const aOk =
      norm.audioCodec === 'none'
        ? true
        : Boolean(
            await pickSupportedAudioConfig(
              norm.audioChannels,
              norm.audioSampleRate,
              norm.audioBitrate,
              norm.audioCodec
            )
          );
    if (vCfgs.length > 0 && aOk) {
      return {
        level: 'webcodecs',
        videoCodecString: vCfgs[0].codec,
        message: `WebCodecs 高速オフライン書き出しに対応しています（${vCfgs[0].codec} / ${
          norm.audioCodec === 'none' ? '無音' : norm.audioCodec.toUpperCase()
        }）。`,
      };
    }
  }

  // Fallback check via MediaRecorder
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    const mrMime = pickMediaRecorderMimeType(norm.container, norm.videoCodec, norm.audioCodec);
    const baseExpected =
      norm.container === 'mp4'
        ? 'video/mp4'
        : norm.container === 'mkv'
        ? 'video/x-matroska'
        : 'video/webm';
    if (mrMime && mrMime.startsWith(baseExpected)) {
      return {
        level: 'mediarecorder',
        mimeType: mrMime,
        message: `互換リアルタイム録画（MediaRecorder: ${mrMime}）で書き出せます。`,
      };
    }
  }

  return {
    level: 'unsupported',
    message: `このブラウザ／端末では ${norm.container.toUpperCase()} + ${norm.videoCodec.toUpperCase()} の組み合わせに対応していません。H.264 + MP4 または VP9 + WebM をお試しください。`,
  };
}

function buildAacLcAudioSpecificConfig(sampleRate, numberOfChannels) {
  const freqTable = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  let freqIdx = freqTable.indexOf(Number(sampleRate));
  if (freqIdx < 0) freqIdx = 3; // default 48000Hz
  const ch = Math.max(1, Math.min(2, Number(numberOfChannels) || 1));
  const objectType = 2; // AAC-LC
  const val = (objectType << 11) | (freqIdx << 7) | (ch << 3);
  return new Uint8Array([(val >> 8) & 0xff, val & 0xff]);
}

function readDescriptorLength(bytes, pos) {
  let len = 0;
  let count = 0;
  while (pos < bytes.length && count < 4) {
    const b = bytes[pos++];
    len = (len << 7) | (b & 0x7f);
    count++;
    if ((b & 0x80) === 0) break;
  }
  return { len, nextPos: pos };
}

function findDecSpecificInfoPayload(bytes, start, end) {
  let pos = start;
  while (pos < end) {
    const tag = bytes[pos++];
    const { len, nextPos } = readDescriptorLength(bytes, pos);
    pos = nextPos;
    const payloadEnd = Math.min(end, pos + len);
    if (tag === 0x05 && payloadEnd > pos) {
      // Found DecSpecificInfoTag (AudioSpecificConfig)
      return bytes.slice(pos, payloadEnd);
    }
    if (tag === 0x03 && payloadEnd >= pos + 3) {
      // ES_DescrTag: skip ES_ID (2B) + flags (1B) + optional fields
      const flags = bytes[pos + 2];
      let inner = pos + 3;
      if (flags & 0x80) inner += 2;
      if (flags & 0x40 && inner < payloadEnd) inner += 1 + bytes[inner];
      if (flags & 0x20) inner += 2;
      const found = findDecSpecificInfoPayload(bytes, inner, payloadEnd);
      if (found) return found;
    } else if (tag === 0x04 && payloadEnd >= pos + 13) {
      // DecoderConfigDescrTag: skip 13-byte fixed header
      const found = findDecSpecificInfoPayload(bytes, pos + 13, payloadEnd);
      if (found) return found;
    }
    pos = payloadEnd;
  }
  return null;
}

/**
 * Safari/WebKit の AudioEncoder は meta.decoderConfig.description に生の2バイト AudioSpecificConfig ではなく
 * ES_Descriptor 全体 (先頭 0x03...) や esds ボックスを返すため、mp4-muxer に渡すと esds が二重ラップされて無音化する。
 * ここで必ず生の AudioSpecificConfig (通常2バイト: 例 0x11 0x88) を抽出・正規化する。
 */
function normalizeAacDescription(rawDesc, sampleRate, numberOfChannels) {
  if (rawDesc) {
    const bytes =
      rawDesc instanceof Uint8Array
        ? rawDesc
        : ArrayBuffer.isView(rawDesc)
        ? new Uint8Array(rawDesc.buffer, rawDesc.byteOffset, rawDesc.byteLength)
        : rawDesc instanceof ArrayBuffer
        ? new Uint8Array(rawDesc)
        : null;

    if (bytes && bytes.length >= 2) {
      // Case 1: Full 'esds' box header (size + 'esds' + version/flags = 12 bytes)
      if (
        bytes.length > 14 &&
        bytes[4] === 0x65 &&
        bytes[5] === 0x73 &&
        bytes[6] === 0x64 &&
        bytes[7] === 0x73
      ) {
        const extracted = findDecSpecificInfoPayload(bytes, 12, bytes.length);
        if (extracted && extracted.length >= 2 && extracted[0] !== 0x03) {
          return extracted;
        }
      }
      // Case 2: WebKit raw ES_Descriptor (starts with 0x03) or DecoderConfigDescriptor (0x04)
      if (bytes[0] === 0x03 || bytes[0] === 0x04) {
        const extracted = findDecSpecificInfoPayload(bytes, 0, bytes.length);
        if (extracted && extracted.length >= 2 && extracted[0] !== 0x03) {
          return extracted;
        }
      }
      // Case 3: Already raw AudioSpecificConfig (typically 2-5 bytes, AAC-LC starts with 0x11..0x15 etc.)
      if (bytes.length <= 8 && bytes[0] !== 0x03) {
        return bytes;
      }
    }
  }
  return buildAacLcAudioSpecificConfig(sampleRate, numberOfChannels);
}


/**
 * 動画の長さ・目標ファイルサイズ(MB)・解像度設定から、最適な映像/音声ビットレートと出力サイズを計算する。
 * ハードウェアH.264エンコーダの上振れやMP4コンテナ(moov/AAC)のオーバーヘッドを考慮し、
 * 目標サイズ指定時は 0.88x の安全係数を掛けて上限超過（Discord 50MB制限等）を防ぐ。
 */
export function computeExportPlan({
  durationSec = 10,
  sizeLimitEnabled = true,
  targetSizeMb = 50,
  fixedBitrate = 6_000_000,
  exportResolution = 'auto',
  fps = EXPORT_FPS,
  audioBitrateOverride = null,
  aiDebugMode = false,
  aiDebugFps = 12,
  aiDebugQuality = 'high',
  stageSize = null,
}) {
  const dur = Math.max(0.1, Number(durationSec) || 0.1);
  // v8.1.0: 解像度プリセットはステージ寸法に対する倍率 (既定ステージでは
  // 従来の絶対値と一致する: 1080p=×1.5 / 720p=×1 / 540p=×0.75 / 360p=×0.5)。
  const stage = normalizeStageSize(stageSize) || getStageSize();

  if (aiDebugMode) {
    const targetFps = Math.max(8, Math.min(30, Number(aiDebugFps) || 12));
    const qKey = String(aiDebugQuality || 'high').toLowerCase();
    const presetDefs = {
      low: { factor: 0.5, videoBitrate: 750_000, audioBitrate: 96_000 },
      medium: { factor: 0.75, videoBitrate: 1_800_000, audioBitrate: 96_000 },
      high: { factor: 1, videoBitrate: 3_800_000, audioBitrate: 128_000 },
      ultra: { factor: 1, videoBitrate: 6_500_000, audioBitrate: 128_000 },
    };
    const def = presetDefs[qKey] || presetDefs.high;
    // v8.1.10: 上下のデバッグ帯はステージの外に足す（絵を隠さない）。
    // 出力 = 上の帯 + ステージ（従来と同じ倍率・同じ寸法）+ 下の帯。
    // ビットレートは足した面積の分だけ比例で上げ、ステージ部分の画質を保つ。
    const stageDims = stageOutDims(stage, def.factor);
    const bands = computeAiHudBands(stageDims.outWidth, stage.width);
    const outHeightWithBands = stageDims.outHeight + bands.top + bands.bottom;
    const areaRatio = outHeightWithBands / Math.max(1, stageDims.outHeight);
    const chosen = {
      outWidth: stageDims.outWidth,
      outHeight: outHeightWithBands,
      videoBitrate: Math.round((def.videoBitrate * areaRatio) / 1000) * 1000,
      audioBitrate: def.audioBitrate,
    };
    chosen.resolutionLabel = `${chosen.outWidth}×${chosen.outHeight}`;
    const presets = presetDefs;
    const estimatedMb = ((chosen.videoBitrate + chosen.audioBitrate) * dur) / 8 / (1024 * 1024);
    return {
      outWidth: chosen.outWidth,
      outHeight: chosen.outHeight,
      targetFps,
      videoBitrate: chosen.videoBitrate,
      audioBitrate: chosen.audioBitrate,
      estimatedMb,
      resolutionLabel: chosen.resolutionLabel,
      qualityKey: qKey in presets ? qKey : 'high',
      // v8.1.10: ステージ部分の寸法と帯（renderAt がステージを y = hudBands.top に置く）
      stageOutWidth: stageDims.outWidth,
      stageOutHeight: stageDims.outHeight,
      hudBands: bands,
    };
  }

  const targetFps = Math.max(1, Math.min(60, Number(fps) || EXPORT_FPS));
  let videoBitrate = Math.max(160_000, Math.min(30_000_000, Number(fixedBitrate) || 6_000_000));
  const hasExplicitAudioBr = audioBitrateOverride !== null && audioBitrateOverride !== undefined;
  let audioBitrate = hasExplicitAudioBr ? Math.max(0, Number(audioBitrateOverride) || 0) : 96_000;

  if (sizeLimitEnabled) {
    const safeMb = Math.max(1, Math.min(4096, Number(targetSizeMb) || 50));
    // 0.88 safety factor prevents hardware VBR overshoot from exceeding hard upload caps (e.g., 50.0MB)
    const safeBudgetBits = safeMb * 1024 * 1024 * 8 * 0.88;
    const totalBps = safeBudgetBits / dur;
    if (!hasExplicitAudioBr) {
      audioBitrate = totalBps < 550_000 ? 64_000 : 96_000;
    }
    videoBitrate = Math.max(160_000, Math.min(30_000_000, Math.round(totalBps - audioBitrate)));
  }

  let resolvedRes = exportResolution || 'auto';
  if (resolvedRes === 'auto') {
    if (!sizeLimitEnabled) {
      resolvedRes = '720p';
    } else if (videoBitrate >= 2_400_000) {
      resolvedRes = '720p';
    } else if (videoBitrate >= 800_000) {
      resolvedRes = '540p';
    } else {
      resolvedRes = '360p';
    }
  }

  // v8.1.0: '720p' = ステージ原寸 (×1)。他はステージに対する倍率。
  const resFactors = { '1080p': 1.5, '720p': 1, '540p': 0.75, '360p': 0.5 };
  const dims = stageOutDims(stage, resFactors[resolvedRes] ?? 1);
  const outWidth = dims.outWidth;
  const outHeight = dims.outHeight;

  const estimatedMb = ((videoBitrate + audioBitrate) * dur) / 8 / (1024 * 1024);
  return {
    outWidth,
    outHeight,
    targetFps,
    videoBitrate,
    audioBitrate,
    estimatedMb,
    resolutionLabel: `${outWidth}×${outHeight}`,
  };
}

function yieldToUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// v7.0.6: sentinel phase evidence for exports. The caller (app.js)
// passes onPhase to route [書き出し] lines into the session record —
// the same record the [保存] / [再生] lines use — so a tab that dies
// mid-export leaves the phase it died in behind. A throwing sink
// must never break the export, hence the guard; a missing sink
// (benchmarks, direct calls) simply records nothing. Phase lines
// are boundary events only (plus the survival checkpoints from
// loadLogStore), never per-frame, so recording cannot measurably
// change the export's behavior or memory profile.
function emitPhase(onPhase, text) {
  if (typeof onPhase !== 'function') return;
  try {
    onPhase(text);
  } catch (_) {
    /* measurement must never break the export */
  }
}

function pcmBytesOf(buffer) {
  if (!buffer) return 0;
  return (buffer.length || 0) * Math.max(1, buffer.numberOfChannels || 1) * 4;
}

function mbText(bytes) {
  return `約${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

// v7.0.7: streaming receive side for mp4-muxer's StreamTarget.
//
// Until v7.0.6 the MP4 export used ArrayBufferTarget +
// fastStart:'in-memory': the muxer retained every encoded sample
// until finalize, then wrote moov + all media into a buffer that
// grows by doubling (a full copy per growth) and sliced out one
// more full copy — a ~3-4x file-size spike concentrated in the
// final join, which is exactly where the v7.0.6 device session
// died (60fps / 1080x1920; the ~120 MB of PCM released in v7.0.6
// was not enough, the spike alone is the wall at that size). The
// muxer now writes with fastStart:false into a chunked
// StreamTarget: media data leaves the muxer in fixed-size pieces
// as encoding proceeds (the muxer itself keeps at most a couple
// of pieces in RAM), and the pieces are collected here as Blob
// parts — the final new Blob(parts) performs no bulk copy. The
// price is the moov box moving to the END of the file (a plain,
// non-faststart MP4; see the v7.0.7 report for the trade-off).
//
// onData contract (mp4-muxer): pieces arrive in file order with
// ONE exception — at finalize the muxer patches the mdat header
// in place (a few bytes near the start of the file, delivered as
// a late write into an already-covered range). Such a backward
// write is applied directly into the part that covers it. If a
// backward write ever spanned parts (not expected from the
// muxer), finish() falls back to a position-ordered reassembly
// so the output stays correct.
export const MUX_STREAM_CHUNK_SIZE = 4 * 1024 * 1024;
export function createMuxStreamReceiver() {
  const parts = []; // [{ start, data: Uint8Array }] in arrival order
  let end = 0;
  // v7.0.8: join-phase evidence counters. bytesReceived counts every
  // byte handed over through onData (including the finalize-time
  // backward patch); partsCount is the number of Blob parts held.
  // Both are plain counters — reading them changes nothing about
  // what is stored or copied.
  let bytesReceived = 0;
  let needsReassembly = false;
  const onData = (data, position) => {
    bytesReceived += data.byteLength;
    if (position >= end) {
      parts.push({ start: position, data });
      end = position + data.byteLength;
      return;
    }
    // Backward patch (the mdat header at finalize): overwrite the
    // covering part in place — no copy of anything else.
    for (const part of parts) {
      if (position >= part.start && position + data.byteLength <= part.start + part.data.byteLength) {
        part.data.set(data, position - part.start);
        return;
      }
    }
    parts.push({ start: position, data });
    needsReassembly = true;
  };
  const finish = (type) => {
    if (!needsReassembly) {
      return new Blob(
        parts.map((p) => p.data),
        { type }
      );
    }
    const sorted = [...parts].sort((a, b) => a.start - b.start);
    let total = 0;
    for (const p of sorted) total = Math.max(total, p.start + p.data.byteLength);
    const out = new Uint8Array(total);
    for (const p of sorted) out.set(p.data, p.start);
    return new Blob([out], { type });
  };
  return {
    onData,
    finish,
    get size() {
      return end;
    },
    get bytesReceived() {
      return bytesReceived;
    },
    get partsCount() {
      return parts.length;
    },
  };
}

export async function resampleRangeTo48kStereo(
  audioBuffer,
  rangeStart,
  exportDur,
  {
    clips = [],
    deckMap = {},
    mutedLanes = [false, false, false, false],
    soloLanes = [false, false, false, false],
    soloGroupIds = null,
    introDur = 0,
    outroDur = 0,
    bgmVolume = 1,
    bgmVocalCancel = false,
    vocalTrack = null,
    vocalMixConfig = null,
    targetSampleRate = 48000,
    targetChannels = null,
    mainAudioData = null,
    onPhase = null,
    keepWholeTrackBuffer = false,
  } = {}
) {
  // v6.20.27: a segmented main track is decoded per segment, and only
  // the segments overlapping the export range — the whole-track decode
  // this replaces peaked at the track's full PCM size (the same memory
  // spike that killed playback at play-start). The offline render
  // buffer itself stays full-range (pre-existing architecture).
  const mainSegments = !audioBuffer ? getMainSegments(mainAudioData) : null;
  // v7.0.5: when the segments provably came from ONE file (import-time
  // auto-split / v7.0.4 repair), decode that file ONCE and let the
  // single-source path below slice it by the timeline — per-segment
  // decoding corrupts every boundary (the previous segment's tail is
  // lost to the whole file's gapless trim and the next segment starts
  // cold; measured as ~51 ms of silence plus a distorted first frame
  // at a 150 s boundary, reported on device as the export audio
  // "cutting out for an instant"). Export is a one-shot batch whose
  // render buffer is already full-duration, so the budget behind
  // WHOLE_TRACK_EXPORT_MAX_PCM_BYTES only excludes extreme lengths
  // (the 2468 s class); joined tracks and over-budget tracks keep
  // the per-segment path below, unchanged.
  if (mainSegments) {
    const wholeBuffer = await ensureWholeTrackBuffer(mainAudioData, {
      maxPcmBytes: WHOLE_TRACK_EXPORT_MAX_PCM_BYTES,
    });
    if (wholeBuffer) audioBuffer = wholeBuffer;
  }
  let segmentBuffers = null;
  if (mainSegments && !audioBuffer) {
    const segStarts = segmentStartOffsets(mainSegments);
    segmentBuffers = [];
    for (let i = 0; i < mainSegments.length; i++) {
      const segStart = segStarts[i];
      const segEnd = segStart + mainSegments[i].duration;
      if (segEnd <= rangeStart || segStart >= rangeStart + exportDur) continue;
      const buf = await ensureSegmentBuffer(mainSegments[i]);
      if (!buf) {
        throw new Error('メイン音源のデコードに失敗したため、書き出しを中止しました');
      }
      segmentBuffers.push({ start: segStart, duration: mainSegments[i].duration, buffer: buf });
    }
    if (segmentBuffers.length === 0) {
      throw new Error('メイン音源のデコードに失敗したため、書き出しを中止しました');
    }
  }
  // v6.20.6: メイン音源が遅延登録（未デコード）の場合は、ミックス前に
  // ここでデコードする。デコードできない場合は無音で続行せず中止する。
  if (!audioBuffer && mainAudioData && !mainSegments) {
    // v8.1.0: 書き出し開始は明示操作なので、過去の失敗ラッチがあっても再試行する。
    audioBuffer = await ensureMainAudioBuffer(mainAudioData, { retry: true });
  }
  if (!audioBuffer && !segmentBuffers) {
    // v8.1.0: 失敗理由があれば中止メッセージにも出す。
    const reason = mainAudioData?._mainDecodeError?.message || '';
    throw new Error(
      reason
        ? `メイン音源のデコードに失敗したため、書き出しを中止しました: ${reason}`
        : 'メイン音源のデコードに失敗したため、書き出しを中止しました'
    );
  }
  // v7.0.6: record WHICH decode fed this render (whole-track /
  // per-segment / single buffer) and its PCM size — the export's
  // memory profile depends on it, and the [書き出し] start line in
  // the session record is only half the evidence without it.
  if (segmentBuffers) {
    const segPcm = segmentBuffers.reduce((acc, s) => acc + pcmBytesOf(s.buffer), 0);
    emitPhase(onPhase, `[書き出し] 音声デコード (区間方式, ${segmentBuffers.length}区間, PCM ${mbText(segPcm)})`);
  } else if (mainSegments) {
    emitPhase(onPhase, `[書き出し] 音声デコード (全体デコード, PCM ${mbText(pcmBytesOf(audioBuffer))})`);
  } else {
    emitPhase(onPhase, '[書き出し] 音声デコード (単一バッファ)');
  }
  const targetRate = Number(targetSampleRate) === 44100 ? 44100 : 48000;
  const numChannels =
    targetChannels === 1 || targetChannels === 2
      ? targetChannels
      : Math.min(2, Math.max(1, (audioBuffer || segmentBuffers[0].buffer).numberOfChannels || 1));
  const safeIntro = Math.max(0, Number(introDur) || 0);
  const safeOutro = Math.max(0, Number(outroDur) || 0);
  const totalDur = Math.max(0.1, safeIntro + exportDur + safeOutro);
  const frameCount = Math.max(1, Math.ceil(totalDur * targetRate));
  const offline = new OfflineAudioContext(numChannels, frameCount, targetRate);

  // Main BGM track (placed at safeIntro)
  const bgmGain = offline.createGain();
  bgmGain.gain.setValueAtTime(Math.max(0, Math.min(2, Number(bgmVolume ?? 1))), safeIntro);
  bgmGain.connect(offline.destination);
  if (segmentBuffers) {
    // v6.20.27: one source per overlapping segment, clamped to the
    // export range; all sources feed the same gain / vocal-cancel
    // chain the single-source path uses.
    const vcChain = bgmVocalCancel
      ? buildBgmVocalCancelChain(offline, (segmentBuffers[0].buffer.numberOfChannels || 1) >= 2)
      : null;
    if (vcChain) vcChain.output.connect(bgmGain);
    for (const seg of segmentBuffers) {
      const overlapStart = Math.max(rangeStart, seg.start);
      const overlapEnd = Math.min(rangeStart + exportDur, seg.start + seg.duration);
      if (overlapEnd - overlapStart <= 0.005) continue;
      const segSrc = offline.createBufferSource();
      segSrc.buffer = seg.buffer;
      if (vcChain) segSrc.connect(vcChain.input);
      else segSrc.connect(bgmGain);
      segSrc.start(safeIntro + (overlapStart - rangeStart), overlapStart - seg.start, overlapEnd - overlapStart);
    }
  } else {
    const mainSrc = offline.createBufferSource();
    mainSrc.buffer = audioBuffer;
    if (bgmVocalCancel) {
      const vcChain = buildBgmVocalCancelChain(offline, (audioBuffer.numberOfChannels || 1) >= 2);
      mainSrc.connect(vcChain.input);
      vcChain.output.connect(bgmGain);
    } else {
      mainSrc.connect(bgmGain);
    }
    mainSrc.start(safeIntro, rangeStart, exportDur);
  }

  // Mix Recorded Vocal Track through Automatic MIX Chain (v4.8.0)
  if (vocalTrack?.audioBuffer) {
    const vBuf = vocalTrack.audioBuffer;
    const latencySec = (Number(vocalMixConfig?.latencyMs) || 0) / 1000;
    const vSrc = offline.createBufferSource();
    vSrc.buffer = vBuf;
    const vChain = buildVocalEffectChain(offline, vocalMixConfig || {});
    vSrc.connect(vChain.input);
    vChain.output.connect(offline.destination);

    const vocalStartTimeline = (Number(vocalTrack.startOffsetSec) || 0) + latencySec;
    const overlapStart = Math.max(rangeStart, vocalStartTimeline);
    const overlapEnd = Math.min(rangeStart + exportDur, vocalStartTimeline + vBuf.duration);
    if (overlapEnd > overlapStart + 0.01) {
      const whenInOut = safeIntro + (overlapStart - rangeStart);
      const vOffset = Math.max(0, overlapStart - vocalStartTimeline);
      const vDur = Math.min(overlapEnd - overlapStart, Math.max(0, vBuf.duration - vOffset));
      if (vDur > 0.01) {
        vSrc.start(whenInOut, vOffset, vDur);
      }
    }
  }

  // Mix short SE audio clips and video-clip embedded audio tracks (v3.0.0)
  const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
  const soloGroupSet = Array.isArray(soloGroupIds) && soloGroupIds.length > 0 ? new Set(soloGroupIds) : null;
  const rangeEnd = rangeStart + exportDur;

  // Lazy SE assets: decode only the assets actually mixed into this range
  // (identical output; undecoded assets in range are decoded here, assets
  // outside the range stay compressed).
  {
    const usedSeAssets = new Map();
    for (const clip of clips || []) {
      if (soloGroupSet && !soloGroupSet.has(clip.groupId)) continue;
      if (hasSolo) {
        if (!soloLanes[clip.lane]) continue;
      } else if (mutedLanes[clip.lane]) {
        continue;
      }
      if (Math.min(rangeEnd, clip.endTime) <= Math.max(rangeStart, clip.startTime) + 0.005) continue;
      const asset = deckMap?.[clip.assetId];
      // v6.20.28: same predicate as the timeline collector — deferred
      // assets (entryRef only) must be decoded before mixing too, or
      // their clips are skipped below and the export is silently
      // missing every SE voice.
      if (isSeDecodeCandidate(asset)) usedSeAssets.set(asset.id, asset);
    }
    if (usedSeAssets.size > 0) await predecodeAudioAssets([...usedSeAssets.values()]);
  }

  for (const clip of clips || []) {
    if (soloGroupSet && !soloGroupSet.has(clip.groupId)) continue;
    if (hasSolo) {
      if (!soloLanes[clip.lane]) continue;
    } else if (mutedLanes[clip.lane]) {
      continue;
    }
    const asset = deckMap?.[clip.assetId];
    if (!asset?.audioBuffer) continue;
    const vol = clip.volume !== undefined ? Math.max(0, Math.min(2, Number(clip.volume))) : 1;
    if (vol <= 0.001) continue;

    const overlapStart = Math.max(rangeStart, clip.startTime);
    const overlapEnd = Math.min(rangeEnd, clip.endTime);
    if (overlapEnd <= overlapStart + 0.005) continue;

    const whenInOut = safeIntro + (overlapStart - rangeStart);
    const clipOffset = overlapStart - clip.startTime;
    const playDur = overlapEnd - overlapStart;
    const bufDur = Math.max(0.02, asset.audioBuffer.duration);

    if (clipOffset < bufDur) {
      const sfxSrc = offline.createBufferSource();
      sfxSrc.buffer = asset.audioBuffer;
      const gain = offline.createGain();
      gain.gain.setValueAtTime(vol, whenInOut);
      sfxSrc.connect(gain);
      gain.connect(offline.destination);
      sfxSrc.start(whenInOut, clipOffset, Math.min(playDur, bufDur - clipOffset));
    }
  }

  const rendered = await offline.startRendering();
  // v7.0.6: the decode caches that fed this render (the whole-track
  // buffer and every decoded segment buffer) are dead weight from
  // here on — the rendered mix above is the only PCM the rest of
  // the export reads. They used to stay cached through the whole
  // frame loop AND the muxer's final join, stacking their full PCM
  // size (58 MB on the 165 s device fixture; the whole track's PCM
  // on per-segment exports) on top of the join's own peak. Both are
  // pure caches (peaks stay; a later playback or export simply
  // decodes again), so drop them now, before the caller's most
  // memory-hungry phases. The legacy single buffer
  // (audioData.audioBuffer) is NOT a decode cache of this render —
  // it is the app's materialized main buffer — and is left alone.
  if (mainAudioData) {
    // v7.0.18: the windowed export driver (exportWithWebCodecs)
    // keeps the whole-track decode alive across its windows —
    // releasing it here would re-decode the whole file once per
    // window — and releases it once after the last window instead.
    // Segment buffers are released unconditionally: holding them
    // across windows is exactly the residency the windowing
    // exists to remove.
    if (!keepWholeTrackBuffer) releaseWholeTrackBuffer(mainAudioData);
    releaseMainSegmentBuffers(mainAudioData);
  }
  return rendered;
}


// ---------------------------------------------------------------------------
// v7.0.18: windowed audio render for long exports.
//
// Until v7.0.17 the WebCodecs export rendered the WHOLE range into
// one OfflineAudioContext buffer before encoding anything. For the
// 2468 s all-voices project that meant three full-duration holds
// co-resident at startRendering time: the decoded segment PCM
// (452 MB, device-measured), the SE buffers of every clip in range
// (~207 MB for 1098 voices — the mix predecode protects its whole
// batch from the LRU, so the usual 120-buffer cap does not apply
// mid-mix) and the rendered mix itself (2468 s x 48 kHz x 2 ch x
// 4 B = 948 MB) — a >= 1.6 GB peak that killed the tab inside the
// audio phase (device record 2026-12-15 21:01: the last [書き出し]
// line was the segment decode line; frame rendering was never
// reached). The video side already streams (frame-by-frame encode,
// chunked muxer target since v7.0.7); only the audio side held the
// full duration. This was the leftover noted since v6.20.27
// ("書き出しの描画バッファ自体は全体尺のまま").
//
// When the full-range mix estimate exceeds the export PCM budget
// (WHOLE_TRACK_EXPORT_MAX_PCM_BYTES — the same budget the
// whole-track decode already uses), the audio is produced in
// windows of EXPORT_AUDIO_WINDOW_SEC seconds of OUTPUT timeline
// instead: per window, only the segments and SE overlapping that
// window are decoded, the window is mixed, encoded and released
// before the next one starts. The peak drops to one window's mix
// (~35 MB at 90 s / 48 kHz / stereo) plus the segments overlapping
// it (~53 MB on the 17-segment fixture) plus the LRU-bounded SE
// cache (<= 120 buffers, ~23 MB for the voice fixture). Short
// exports keep the legacy single render untouched: its behavior
// (resume interplay, benchmark timings, one continuous effect
// chain) is the known quantity, and the second path is only paid
// for where the single render cannot fit.
//
// Window boundaries are sample-exact: each window owns the output
// sample span [round(start*rate), round(end*rate)) and the encoder
// is fed exactly that many samples (a window render can come back
// < 1 sample longer or shorter than its span at the seam; the
// difference is truncated / silence-padded), so encoder timestamps
// stay continuous and the PCM stream the encoder sees is the
// legacy stream, re-chunked — fed in the same 1024/960-sample
// AudioData grid from sample 0, so the encoded frames line up.
// Sources spanning a seam are scheduled by the render in both
// windows with their usual clamped offsets, exactly like clips
// spanning the export-range edges. Two honest caveats: (1) the
// per-segment decode seam (v7.0.5: ~51 ms at segment boundaries on
// joined / over-budget tracks) is a property of the segment path
// itself and is unchanged — windowing adds no new main-track
// seams; (2) stateful effect chains (the vocal MIX chain, the BGM
// vocal-cancel filters) are rebuilt per window, so their internal
// state resets at window seams. For the memoryless mixing that
// dominates exports (buffer sources + constant gains) the output
// is identical; a windowed-length export that uses those chains
// may differ from the legacy render in the chain's transient
// right at a seam.
export const EXPORT_AUDIO_WINDOW_SEC = 90;

/** PCM bytes of a rendered mix of `durationSec` at the given format. */
export function estimateAudioMixPcmBytes(durationSec, sampleRate, channels) {
  const rate = Math.max(1, Number(sampleRate) || 48000);
  const ch = Math.max(1, Number(channels) || 1);
  return Math.ceil(Math.max(0, Number(durationSec) || 0) * rate) * ch * 4;
}

/** True when the single full-range render would exceed the PCM budget. */
export function shouldUseWindowedAudioExport({
  totalDur,
  sampleRate,
  channels,
  maxPcmBytes = WHOLE_TRACK_EXPORT_MAX_PCM_BYTES,
} = {}) {
  return estimateAudioMixPcmBytes(totalDur, sampleRate, channels) > maxPcmBytes;
}

/**
 * Split the OUTPUT timeline [0, totalDur] (intro + export range +
 * outro) into windows. Each entry maps its window back to the
 * export-range slice it must render: `sliceStart` / `sliceDur` are
 * export-range-relative seconds for resampleRangeTo48kStereo, and
 * `leadSec` / `trailSec` are the silences the render must place
 * around the slice (its introDur / outroDur arguments) so the
 * returned buffer covers exactly [startSec, endSec] of the output
 * timeline. Windows with no audible slice (fully inside the
 * intro / outro, or a slice under the mixer's own 5 ms audibility
 * clamp) are marked isSilence and fed as zeros without a render.
 * Sample spans come from rounded global boundaries, so the spans
 * tile the timeline with no gap and no overlap.
 */
export function buildAudioWindowPlan({
  totalDur,
  introDur = 0,
  exportDur = 0,
  windowSec = EXPORT_AUDIO_WINDOW_SEC,
  sampleRate = 48000,
} = {}) {
  const total = Math.max(0.1, Number(totalDur) || 0);
  const intro = Math.max(0, Number(introDur) || 0);
  const range = Math.max(0, Number(exportDur) || 0);
  const winRaw = Number(windowSec);
  const win = Number.isFinite(winRaw) && winRaw > 0 ? winRaw : EXPORT_AUDIO_WINDOW_SEC;
  const rate = Math.max(1, Number(sampleRate) || 48000);
  const plan = [];
  let index = 0;
  for (let start = 0; start < total - 1e-9; start += win, index++) {
    const end = Math.min(total, start + win);
    const sliceStart = Math.min(range, Math.max(0, start - intro));
    const sliceEnd = Math.min(range, Math.max(0, end - intro));
    const sliceDur = Math.max(0, sliceEnd - sliceStart);
    const startSample = Math.round(start * rate);
    const endSample = Math.round(end * rate);
    plan.push({
      index,
      startSec: start,
      endSec: end,
      sliceStart,
      sliceDur,
      leadSec: Math.max(0, intro + sliceStart - start),
      trailSec: Math.max(0, end - (intro + sliceEnd)),
      startSample,
      sampleCount: Math.max(0, endSample - startSample),
      isSilence: sliceDur <= 0.005,
    });
  }
  return plan;
}

/**
 * Drive a window plan: render each window, feed exactly its sample
 * span to the sink, then move on (the caller drops its reference
 * to the rendered buffer as soon as feedBuffer returns, so at most
 * one window's mix is ever held). `renderWindow(win)` returns the
 * window's mixed AudioBuffer (never called for silence windows);
 * `feedBuffer(buffer, startSample, sampleCount)` pushes that many
 * samples from the buffer's start; `feedSilence(startSample,
 * sampleCount)` pushes zeros. A render that comes back shorter
 * than its span is silence-padded, a longer one truncated — the
 * fed stream always matches the plan's spans exactly. Returns the
 * total samples fed (== the plan's last endSample).
 */
export async function runAudioWindowPlan(
  plan,
  { renderWindow, feedBuffer, feedSilence, onWindowDone = null, checkAbort = null } = {}
) {
  let totalFed = 0;
  for (const win of plan || []) {
    checkAbort?.();
    let fed = 0;
    if (!win.isSilence) {
      const buffer = await renderWindow(win);
      if (buffer) {
        const take = Math.min(win.sampleCount, buffer.length || 0);
        if (take > 0) {
          await feedBuffer(buffer, win.startSample, take);
          fed = take;
        }
      }
    }
    if (fed < win.sampleCount) {
      await feedSilence(win.startSample + fed, win.sampleCount - fed);
    }
    totalFed += win.sampleCount;
    onWindowDone?.(win);
  }
  return totalFed;
}

// ---------------------------------------------------------------------------
// v7.0.22: multi-range export timeline ("usage-only" AI review video).
//
// The export renders a LIST of absolute timeline ranges back to
// back: the output timeline is the concatenation of the ranges, and
// every output time maps back to exactly one absolute time inside
// one range (hard cuts at the joins — the same evaluation the main
// export performs at that absolute time, so trims / fades / effects
// match the main export by construction). Ranges are merged and
// sorted first; nothing outside the ranges is ever mapped.
// ---------------------------------------------------------------------------

/**
 * Build the virtual timeline for a multi-range export.
 * Returns { ranges (merged, sorted), segments: [{ start, end, dur,
 * outStart }], totalDur, mapOutToAbs(outT) }.
 */
export function buildRangeTimeline(ranges) {
  const sorted = (Array.isArray(ranges) ? ranges : [])
    .filter((r) => r && Number.isFinite(Number(r.start)) && Number.isFinite(Number(r.end)) && Number(r.end) > Number(r.start))
    .map((r) => ({ start: Number(r.start), end: Number(r.end) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + 0.0001) {
      if (r.end > last.end) last.end = r.end;
    } else {
      merged.push({ ...r });
    }
  }
  const segments = [];
  let acc = 0;
  for (const r of merged) {
    const dur = r.end - r.start;
    segments.push({ start: r.start, end: r.end, dur, outStart: acc });
    acc += dur;
  }
  const totalDur = acc;
  const mapOutToAbs = (outT) => {
    if (segments.length === 0) return 0;
    const t = Math.max(0, Math.min(totalDur, Number(outT) || 0));
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (t < seg.outStart + seg.dur || i === segments.length - 1) {
        return seg.start + Math.min(seg.dur, Math.max(0, t - seg.outStart));
      }
    }
    return segments[segments.length - 1].end;
  };
  return { ranges: merged, segments, totalDur, mapOutToAbs };
}

/**
 * Window plan for a multi-range export, in the same shape
 * buildAudioWindowPlan returns so runAudioWindowPlan can drive it:
 * windows never straddle a range boundary, `sliceStart` is the
 * ABSOLUTE source time to render from (not range-relative), and
 * lead/trail are always 0 (no intro/outro in ranges mode). Sample
 * spans come from rounded cumulative output boundaries, so the fed
 * stream tiles the concatenated timeline exactly.
 */
export function buildMultiRangeWindowPlan({ ranges, windowSec = EXPORT_AUDIO_WINDOW_SEC, sampleRate = 48000 } = {}) {
  const timeline = buildRangeTimeline(ranges);
  const winRaw = Number(windowSec);
  const win = Number.isFinite(winRaw) && winRaw > 0 ? winRaw : EXPORT_AUDIO_WINDOW_SEC;
  const rate = Math.max(1, Number(sampleRate) || 48000);
  const plan = [];
  let index = 0;
  for (const seg of timeline.segments) {
    let cursor = 0;
    while (cursor < seg.dur - 1e-9) {
      const wDur = Math.min(win, seg.dur - cursor);
      const outStart = seg.outStart + cursor;
      const outEnd = outStart + wDur;
      const startSample = Math.round(outStart * rate);
      const endSample = Math.round(outEnd * rate);
      plan.push({
        index: index++,
        startSec: outStart,
        endSec: outEnd,
        sliceStart: seg.start + cursor,
        sliceDur: wDur,
        leadSec: 0,
        trailSec: 0,
        startSample,
        sampleCount: Math.max(0, endSample - startSample),
        isSilence: wDur <= 0.005,
      });
      cursor += wDur;
    }
  }
  return plan;
}

/**
 * AudioBuffer を iPhone Safari / 全ブラウザ互換の軽量 AAC-LC (.m4a / audio/mp4) に変換する。
 * WebCodecs AudioEncoder が利用できない環境では null を返し、呼び出し元がフォールバックできるようにする。
 */
export async function encodeAudioBufferToM4aBlob(audioBuffer, { bitrate = 160_000, onProgress } = {}) {
  if (
    !audioBuffer ||
    typeof AudioEncoder === 'undefined' ||
    typeof AudioEncoder.isConfigSupported !== 'function' ||
    typeof AudioData === 'undefined'
  ) {
    return null;
  }

  onProgress?.(0.05, '音声を48kHzにリサンプリング中...');
  await yieldToUi();
  let renderedAudio = await resampleRangeTo48kStereo(audioBuffer, 0, audioBuffer.duration);
  const audioCfg = await pickSupportedAudioConfig(
    renderedAudio.numberOfChannels,
    renderedAudio.sampleRate,
    bitrate
  );
  if (!audioCfg) {
    return null;
  }

  const { Muxer, StreamTarget } = await import('/runtime/mp4-muxer.js');
  // v7.0.7: same streaming join as the video export — no
  // fastStart:'in-memory' full-file spike (see
  // createMuxStreamReceiver). The moov box lands at the end of
  // the .m4a, which local players handle like any plain MP4 file.
  const muxReceiver = createMuxStreamReceiver();
  const muxer = new Muxer({
    target: new StreamTarget({ onData: muxReceiver.onData, chunked: true, chunkSize: MUX_STREAM_CHUNK_SIZE }),
    audio: {
      codec: 'aac',
      numberOfChannels: audioCfg.numberOfChannels,
      sampleRate: audioCfg.sampleRate,
    },
    fastStart: false,
    firstTimestampBehavior: 'offset',
  });

  let encoderError = null;
  let audioChunksAdded = 0;
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      let safeMeta = meta;
      if (meta && meta.decoderConfig) {
        const cleanDesc = normalizeAacDescription(
          meta.decoderConfig.description,
          audioCfg.sampleRate,
          audioCfg.numberOfChannels
        );
        safeMeta = {
          ...meta,
          decoderConfig: {
            ...meta.decoderConfig,
            description: cleanDesc,
          },
        };
      } else if (audioChunksAdded === 0) {
        safeMeta = {
          ...(meta || {}),
          decoderConfig: {
            codec: audioCfg.codec,
            sampleRate: audioCfg.sampleRate,
            numberOfChannels: audioCfg.numberOfChannels,
            description: buildAacLcAudioSpecificConfig(
              audioCfg.sampleRate,
              audioCfg.numberOfChannels
            ),
          },
        };
      }
      audioChunksAdded++;
      muxer.addAudioChunk(chunk, safeMeta);
    },
    error: (err) => {
      encoderError = err;
    },
  });
  audioEncoder.configure(audioCfg);

  try {
    const chCount = renderedAudio.numberOfChannels;
    const sr = renderedAudio.sampleRate;
    const totalSamples = renderedAudio.length;
    const chunkSamples = 1024;
    const channels = [];
    for (let c = 0; c < chCount; c++) {
      channels.push(renderedAudio.getChannelData(c));
    }

    let lastYieldOffset = 0;
    for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
      if (encoderError) throw encoderError;
      const len = Math.min(chunkSamples, totalSamples - offset);
      const planar = new Float32Array(len * chCount);
      for (let c = 0; c < chCount; c++) {
        planar.set(channels[c].subarray(offset, offset + len), c * len);
      }
      const timestampUs = Math.round((offset / sr) * 1_000_000);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: sr,
        numberOfFrames: len,
        numberOfChannels: chCount,
        timestamp: timestampUs,
        data: planar,
      });
      audioEncoder.encode(ad);
      ad.close();

      if (audioEncoder.encodeQueueSize > 16 || offset - lastYieldOffset >= sr * 4) {
        lastYieldOffset = offset;
        const frac = 0.15 + (offset / Math.max(1, totalSamples)) * 0.75;
        onProgress?.(Math.min(0.9, frac), `AAC圧縮中 (${Math.round((offset / Math.max(1, totalSamples)) * 100)}%)...`);
        await yieldToUi();
      }
    }

    // v7.0.6: the encode loop above is the last reader of the
    // rendered PCM (channels[] aliases its channel data) — release
    // both before the container join, the same discipline as the
    // video export path.
    channels.length = 0;
    renderedAudio = null;

    await audioEncoder.flush();
    audioEncoder.close();
    if (audioChunksAdded === 0) {
      return null;
    }
    onProgress?.(0.95, 'M4Aコンテナを結合中...');
    muxer.finalize();
    const blob = muxReceiver.finish('audio/mp4');
    return blob.size > 1024 ? blob : null;
  } catch (err) {
    console.warn('[VERMILION] AAC M4A compression failed, falling back to WAV:', err);
    return null;
  } finally {
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch (_) {}
  }
}

async function pickSupportedVideoConfig(width, height, bitrate, framerate) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }
  // H.264 Level 3.0 (1E) maxes out at 1,620 macroblocks (480p).
  // 720x1280 has 3,600 macroblocks and requires Level 3.1 (1F) or Level 4.0 (28)!
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const codecs =
    macroblocks > 1620
      ? ['avc1.4d001f', 'avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.64001f']
      : ['avc1.42E01E', 'avc1.4d001f', 'avc1.64001f'];

  const list = await pickSupportedVideoConfigs(width, height, bitrate, framerate, codecs);
  return list[0] || null;
}

/** v6.18.20 / v6.19.0: 使える映像エンコーダ設定をすべて返す（プロ書き出しのレート制御・HW加速指定対応） */
async function pickSupportedVideoConfigs(width, height, bitrate, framerate, codecs, opts = {}) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return [];
  }
  const bitrateMode = opts?.bitrateMode === 'constant' ? 'constant' : opts?.bitrateMode === 'variable' ? 'variable' : null;
  const hw =
    opts?.hardwareAcceleration === 'prefer-hardware' || opts?.hardwareAcceleration === 'prefer-software'
      ? opts.hardwareAcceleration
      : null;
  const out = [];
  for (const codec of codecs) {
    const baseCfg = {
      codec,
      width,
      height,
      bitrate,
      framerate,
      ...(hw ? { hardwareAcceleration: hw } : {}),
    };
    const cfgWithMode = bitrateMode ? { ...baseCfg, bitrateMode } : baseCfg;
    try {
      const res = await VideoEncoder.isConfigSupported(cfgWithMode);
      if (res && res.supported) {
        out.push({ ...cfgWithMode, ...(res.config || {}), width, height, bitrate, framerate });
        continue;
      }
    } catch (_) {}
    if (bitrateMode) {
      try {
        const res2 = await VideoEncoder.isConfigSupported(baseCfg);
        if (res2 && res2.supported) {
          out.push({ ...baseCfg, ...(res2.config || {}), width, height, bitrate, framerate });
        }
      } catch (_) {}
    }
  }
  return out;
}

function videoCodecCandidates(width, height, videoCodec = 'avc', h264Profile = 'auto') {
  if (videoCodec === 'hevc') {
    return ['hvc1.1.6.L120.90', 'hev1.1.6.L120.90', 'hvc1.1.6.L93.90', 'hev1.1.6.L93.90'];
  }
  if (videoCodec === 'vp9') {
    return ['vp09.00.41.08', 'vp09.00.31.08', 'vp09.00.10.08'];
  }
  if (videoCodec === 'av1') {
    return ['av01.0.08M.08', 'av01.0.04M.08', 'av01.0.01M.08'];
  }
  if (videoCodec === 'vp8') {
    return ['vp8'];
  }
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const lvl = macroblocks > 3600 ? '2a' : macroblocks > 1620 ? '28' : '1f';
  if (h264Profile === 'high') {
    return [`avc1.6400${lvl}`, 'avc1.640028', 'avc1.64001f'];
  }
  if (h264Profile === 'main') {
    return [`avc1.4d00${lvl}`, 'avc1.4d0028', 'avc1.4d001f'];
  }
  if (h264Profile === 'baseline') {
    return [`avc1.4200${lvl}`, 'avc1.420028', 'avc1.42E01E'];
  }
  if (macroblocks > 3600) {
    return ['avc1.64002a', 'avc1.4d002a', 'avc1.640028', 'avc1.4d0028'];
  }
  return macroblocks > 1620
    ? // v6.18.21: 720×1280（3600マクロブロック）は Level 3.1 の上限ちょうどで、iPhone の Safari は
      // Main 3.1（4d001f）を「対応」と答えるのに実際は失敗する。Level 4.0 を先に使う
      ['avc1.640028', 'avc1.4d0028', 'avc1.4d001f', 'avc1.420028', 'avc1.64001f', 'avc1.42001f']
    : ['avc1.42E01E', 'avc1.4d001f', 'avc1.64001f'];
}

// v6.18.20: エンコーダへのフレームの渡し方と設定の組み合わせ（端末で失敗したら次を試す）
const WC_STRATEGY_KEY = 'vermilion_studio_wc_strategy2'; // v6.18.21: 候補の順番を変えたので覚え直す
function strategyKey(st) {
  return `${st.mode}|${st.cfg.codec}|${st.cfg.hardwareAcceleration === 'prefer-software' ? 'sw' : 'auto'}`;
}
function buildEncodeStrategies(cfgs) {
  // 設定（プロファイル）ごとに、速い渡し方から順に試す。最後にソフトウェア処理
  const list = [];
  for (const c of cfgs) {
    list.push({ mode: 'canvas', cfg: c }, { mode: 'rgba', cfg: c }, { mode: 'bitmap', cfg: c });
  }
  list.push({ mode: 'rgba', cfg: { ...cfgs[0], hardwareAcceleration: 'prefer-software' } });
  const seen = new Set();
  const uniq = list.filter((st) => {
    const k = strategyKey(st);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // 前回この端末で成功した組み合わせを先頭に
  let pref = '';
  try {
    pref = window.localStorage?.getItem(WC_STRATEGY_KEY) || '';
  } catch (_) {}
  const idx = uniq.findIndex((st) => strategyKey(st) === pref);
  if (idx > 0) uniq.unshift(uniq.splice(idx, 1)[0]);
  return uniq;
}

async function pickSupportedAudioConfig(numberOfChannels, sampleRate, audioBitrate = 96_000, audioCodec = 'aac') {
  if (audioCodec === 'none') return null;
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return null;
  }
  const codecStr = audioCodec === 'opus' ? 'opus' : 'mp4a.40.2';
  const effRate = audioCodec === 'opus' ? 48000 : sampleRate;
  const cfg = {
    codec: codecStr,
    numberOfChannels,
    sampleRate: effRate,
    bitrate: audioBitrate,
  };
  try {
    const res = await AudioEncoder.isConfigSupported(cfg);
    if (res && res.supported) {
      return res.config || cfg;
    }
  } catch (_) {}
  return null;
}

async function exportWithWebCodecs({
  audioData,
  clips = [],
  deckMap = {},
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  rangeStart,
  ranges = null, // v7.0.22: 使用箇所連結モード（sliceStart は絶対時刻）
  exportDur,
  totalExportDur,
  introDur = 0,
  outroDur = 0,
  bgmVolume = 1,
  bgmVocalCancel = false,
  vocalTrack = null,
  vocalMixConfig = null,
  fullDur,
  targetFps,
  outWidth,
  outHeight,
  outBitrate,
  audioBitrate = 96_000,
  container = 'mp4',
  videoCodec = 'avc',
  h264Profile = 'auto',
  bitrateMode = 'variable',
  keyFrameIntervalSec = 2,
  hardwareAcceleration = 'no-preference',
  audioCodec = 'aac',
  audioSampleRate = 48000,
  audioChannels = 2,
  aiDebugMode,
  aiTextOnly,
  renderAt,
  onProgress,
  onPhase = null, // v7.0.6: [書き出し] センチネル行の受け口
  signal,
  resumeStore = null, // v6.18.14: 途中保存（exportResume.js）
  createParallel = null, // v6.18.15: (totalFrames) => Promise<並列描画 | null>
  decorateFrame = null, // v6.18.18: ベンチマーク用の焼き込み (source, i, info) => canvas
  benchCard = null, // v6.18.18: ベンチマーク結果カード { seconds, render(stats) => canvas }
  onBenchStats = null, // v6.18.18: 計測結果を受け取る
  audioCacheBridge = null, // v7.0.29: AAC キャッシュ { candidate, loadFrames, onCapture } (標準書き出しのみ)
}) {
  const checkAbort = () => {
    if (signal?.aborted) {
      const err = new Error('書き出しを中止しました');
      err.name = 'AbortError';
      throw err;
    }
  };

  const isWebmMux = container === 'webm' || container === 'mkv';
  onProgress?.(0.01, `${videoCodec.toUpperCase()}エンコーダ確認中...`);
  const { Muxer, ArrayBufferTarget, StreamTarget } = isWebmMux ? await import('/runtime/webm-muxer.js') : await import('/runtime/mp4-muxer.js');

  const videoCfgs = await pickSupportedVideoConfigs(
    outWidth,
    outHeight,
    outBitrate,
    targetFps,
    videoCodecCandidates(outWidth, outHeight, videoCodec, h264Profile),
    { bitrateMode, hardwareAcceleration }
  );
  if (!videoCfgs.length) {
    throw new Error(`WebCodecs ${videoCodec.toUpperCase()} encoder unavailable`);
  }
  const strategies = buildEncodeStrategies(videoCfgs);
  let strategyIdx = 0;
  const tried = [];
  let encOutputs = 0; // 今のエンコーダが出力したチャンク数
  let scratchRgba = null;
  // フレームの渡し方：canvas＝キャンバスから直接 / rgba＝画素を読み出して渡す / bitmap＝ImageBitmap 経由
  const makeFrame = async (src, timestamp, duration) => {
    const mode = strategies[strategyIdx].mode;
    if (mode === 'canvas') return new VideoFrame(src, { timestamp, duration });
    if (mode === 'bitmap') {
      const bmp = await createImageBitmap(src);
      try {
        return new VideoFrame(bmp, { timestamp, duration });
      } finally {
        bmp.close?.();
      }
    }
    if (!scratchRgba) {
      scratchRgba = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(outWidth, outHeight) : Object.assign(document.createElement('canvas'), { width: outWidth, height: outHeight });
    }
    const sctx = scratchRgba.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(src, 0, 0, outWidth, outHeight);
    const img = sctx.getImageData(0, 0, outWidth, outHeight);
    return new VideoFrame(img.data, { format: 'RGBA', codedWidth: outWidth, codedHeight: outHeight, timestamp, duration });
  };
  checkAbort();

  const hasAudio = audioCodec !== 'none';
  let renderedAudio = null;
  let audioCfg = null;
  // v7.0.18: long exports mix their audio in windows instead of
  // one full-range render (see buildAudioWindowPlan). The plan is
  // built here because the muxer / encoder setup below already
  // needs the channel count and sample rate the mix will have —
  // in windowed mode those come from the render TARGETS this
  // function passes in (pickSupportedAudioConfig echoes them back
  // unchanged), where the legacy mode reads them off the rendered
  // buffer. The renders themselves happen later, inside the try
  // block next to the encoder that consumes them.
  let audioWindowPlan = null;
  // v7.0.23: declared OUTSIDE the hasAudio block — the renderWindow
  // closure far below reads it to tell multi-range windows (absolute
  // slice starts, no lead/trail) from long-export windows. In
  // v7.0.22 it was a const inside the block, so every audio window
  // (usage videos AND long windowed exports) died with a
  // ReferenceError at the first non-silence window.
  let multiRangeAudioPlan = null;
  let audioTargetRate = 48000;
  let audioTargetChannels = 2;
  // v7.0.29: AAC キャッシュの照合 (設計は aac-cache-evaluation.md)。
  // 全尺・MP4・AAC のときだけ、音声フェーズの前に失効キーを組み立て、
  // 保持済みキャッシュと完全に一致すれば音声フェーズ自体を省略する。
  // キーが作れない (素材の同一性を同定できない) 場合や照合で例外が
  // 出た場合はキャッシュ無しとして従来経路へ倒す — 書き出し自体を
  // キャッシュの都合で失敗させることは決してしない。
  let audioCacheHit = null; // { descriptor, frames }
  let audioCacheKey = null;
  let audioCacheKeySettings = null;
  let audioCacheCapture = null;
  const audioCacheEligible =
    audioCacheBridge &&
    hasAudio &&
    !isWebmMux &&
    container === 'mp4' &&
    audioCodec === 'aac' &&
    !Array.isArray(ranges) &&
    rangeStart <= 0.01 &&
    rangeStart + exportDur >= fullDur - 0.01;
  if (audioCacheEligible) {
    try {
      const targetRate = Number(audioSampleRate) === 44100 ? 44100 : 48000;
      const targetChannels = audioChannels === 1 ? 1 : 2;
      const supportedCfg = await pickSupportedAudioConfig(targetChannels, targetRate, audioBitrate, 'aac');
      audioCacheKeySettings = supportedCfg
        ? {
            sampleRate: supportedCfg.sampleRate,
            channels: supportedCfg.numberOfChannels,
            bitrate: Number(supportedCfg.bitrate) || audioBitrate,
          }
        : { sampleRate: targetRate, channels: targetChannels, bitrate: audioBitrate };
      audioCacheKey = await buildAudioCacheKey({
        audioData,
        deck: Object.values(deckMap || {}),
        clips,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        bgmVolume,
        bgmVocalCancel,
        vocalTrack,
        vocalMixConfig,
        introDur,
        outroDur,
        audioSettings: audioCacheKeySettings,
      });
      const candidate = audioCacheBridge.candidate || null;
      if (audioCacheKey && candidate) {
        const cmp = compareAudioCacheKeys(candidate.key, audioCacheKey);
        if (cmp.match) {
          const adtsBytes = await audioCacheBridge.loadFrames();
          const frames = adtsBytes ? buildReplayFrames(candidate, adtsBytes) : null;
          if (frames) {
            audioCacheHit = { descriptor: candidate, frames };
            audioCfg = {
              codec: 'mp4a.40.2',
              sampleRate: candidate.sampleRate,
              numberOfChannels: candidate.channels,
              bitrate: candidate.bitrate || audioCacheKeySettings.bitrate,
            };
          } else {
            emitPhase(onPhase, '[書き出し] 音声キャッシュ 使用不可のため再計算 (要因: データ破損)');
          }
        } else {
          emitPhase(
            onPhase,
            `[書き出し] 音声キャッシュ 不一致のため再計算 (要因: ${AUDIO_CACHE_PART_LABELS[cmp.mismatch] || cmp.mismatch})`
          );
        }
      }
      // 捕捉はボーカル無しの書き出しだけ (ボーカルはセッション状態で、
      // 記述子に残るキーは常に vocal=null — §5.3 の正規入力規則)。
      if (!audioCacheHit && audioCacheKey && !vocalTrack) {
        audioCacheCapture = createAudioCacheCapture({
          sampleRate: audioCacheKeySettings.sampleRate,
          channels: audioCacheKeySettings.channels,
        });
      }
    } catch (cacheErr) {
      console.warn('[VERMILION] audio cache check failed, exporting without cache:', cacheErr);
      audioCacheHit = null;
      audioCacheCapture = null;
    }
  }
  if (hasAudio && !audioCacheHit) {
    const rateLabel = `${Math.round((audioCodec === 'opus' ? 48000 : audioSampleRate) / 100) / 10}kHz ${audioCodec.toUpperCase()}`;
    onProgress?.(0.03, `音声トラック準備中 (${rateLabel})...`);
    // v7.0.25: the 音声デコード line below is emitted only AFTER the
    // buffers exist, so a death inside the decode itself (the single
    // biggest allocation of the audio phase) used to leave the record
    // at 開始 / 音声ミックス with nothing marking that the decode had
    // begun. This start line brackets it, like 開始/完了 elsewhere.
    emitPhase(onPhase, `[書き出し] 音声処理 開始 (${rateLabel})`);
    // v7.0.27: release the pure render caches BEFORE the audio
    // decode + offline render — the audio phase's peak (whole-track
    // PCM + the rendered mix) stacks on whatever a previous export
    // or preview left cached, and the 2026-12-16 device session
    // died at exactly this point on the SECOND export of the
    // session (the first export's frame-extraction and render
    // caches were still resident, and split-plan measurements had
    // run in between). Both caches are rebuildable on demand (the
    // frame loop below re-creates what it needs; they were already
    // cleared once more before the final join), so this changes no
    // output — it only lowers the residency the decode starts from.
    clearDownscaleCache();
    clearTextBitmapCache();
    emitPhase(onPhase, '[書き出し] 音声デコード前に描画キャッシュを解放');
    await yieldToUi();
    audioTargetRate = audioCodec === 'opus' ? 48000 : Number(audioSampleRate) === 44100 ? 44100 : 48000;
    audioTargetChannels = audioChannels === 1 ? 1 : 2;
    const totalTimelineDur = Math.max(0.1, (Number(introDur) || 0) + exportDur + (Number(outroDur) || 0));
    // v7.0.22: multi-range exports always take the window path —
    // one window render per range piece, slices addressed in
    // ABSOLUTE source time, no intro/outro silences. The fed PCM
    // is the concatenation of the per-range mixes, sample-exact.
    multiRangeAudioPlan =
      Array.isArray(ranges) && ranges.length > 0
        ? buildMultiRangeWindowPlan({ ranges, sampleRate: audioTargetRate })
        : null;
    if (multiRangeAudioPlan) {
      audioWindowPlan = multiRangeAudioPlan;
      audioCfg = await pickSupportedAudioConfig(audioTargetChannels, audioTargetRate, audioBitrate, audioCodec);
      emitPhase(onPhase, `[書き出し] 音声ミックス (使用箇所 ${ranges.length}区間・全${multiRangeAudioPlan.length}窓)`);
    } else if (
      shouldUseWindowedAudioExport({
        totalDur: totalTimelineDur,
        sampleRate: audioTargetRate,
        channels: audioTargetChannels,
      })
    ) {
      audioWindowPlan = buildAudioWindowPlan({
        totalDur: totalTimelineDur,
        introDur,
        exportDur,
        sampleRate: audioTargetRate,
      });
      audioCfg = await pickSupportedAudioConfig(audioTargetChannels, audioTargetRate, audioBitrate, audioCodec);
    } else {
      renderedAudio = await resampleRangeTo48kStereo(audioData.audioBuffer, rangeStart, exportDur, {
        clips,
        deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        introDur,
        outroDur,
        bgmVolume,
        bgmVocalCancel,
        vocalTrack,
        vocalMixConfig,
        targetSampleRate: audioCodec === 'opus' ? 48000 : audioSampleRate,
        targetChannels: audioChannels,
        mainAudioData: audioData,
        onPhase,
      });
      emitPhase(onPhase, `[書き出し] 音声レンダリング 完了 (PCM ${mbText(pcmBytesOf(renderedAudio))})`);
      audioCfg = await pickSupportedAudioConfig(
        renderedAudio.numberOfChannels,
        renderedAudio.sampleRate,
        audioBitrate,
        audioCodec
      );
    }
    if (!audioCfg || typeof AudioData === 'undefined') {
      throw new Error(`WebCodecs ${audioCodec.toUpperCase()} AudioEncoder unavailable`);
    }
    checkAbort();
  }

  // v7.0.7: MP4 writes stream out through a chunked StreamTarget
  // into Blob parts (createMuxStreamReceiver) — the muxer no
  // longer holds the whole file for a final in-memory join. WebM
  // keeps its ArrayBufferTarget (different muxer, no fastStart
  // spike of this kind).
  const muxReceiver = isWebmMux ? null : createMuxStreamReceiver();
  const target = isWebmMux
    ? new ArrayBufferTarget()
    : new StreamTarget({ onData: muxReceiver.onData, chunked: true, chunkSize: MUX_STREAM_CHUNK_SIZE });
  const mp4VideoCodecMap = { avc: 'avc', hevc: 'hevc', vp9: 'vp9', av1: 'av1' };
  const webmVideoCodecMap = { vp9: 'V_VP9', vp8: 'V_VP8', av1: 'V_AV1' };
  const muxVideoCodec = isWebmMux ? webmVideoCodecMap[videoCodec] : mp4VideoCodecMap[videoCodec];
  if (!muxVideoCodec) {
    throw new Error(`${container.toUpperCase()} container does not support ${videoCodec.toUpperCase()} in WebCodecs`);
  }
  const muxAudioCodec = !hasAudio
    ? null
    : isWebmMux
    ? audioCodec === 'opus'
      ? 'A_OPUS'
      : null
    : audioCodec === 'opus'
    ? 'opus'
    : 'aac';
  if (hasAudio && !muxAudioCodec) {
    throw new Error(`${container.toUpperCase()} container does not support ${audioCodec.toUpperCase()} audio in WebCodecs`);
  }

  const muxer = new Muxer({
    target,
    video: {
      codec: muxVideoCodec,
      width: outWidth,
      height: outHeight,
      ...(isWebmMux ? { frameRate: targetFps } : {}),
    },
    ...(hasAudio
      ? {
          audio: {
            codec: muxAudioCodec,
            numberOfChannels: audioCfg.numberOfChannels,
            sampleRate: audioCfg.sampleRate,
          },
        }
      : {}),
    ...(isWebmMux ? {} : { fastStart: false }),
    firstTimestampBehavior: 'offset',
  });

  let encoderError = null;
  let videoChunksAdded = 0;
  let videoBytesCommitted = 0; // v7.0.7: 結合 開始 行の出力見込み用
  let audioBytesAdded = 0; // v7.0.7: 同上 (音声側)
  // v6.18.13: 電話・アプリ切替などで止まっても続きから再開できるよう、映像は
  // キーフレーム単位（GOP）でまとめてから mp4 に書き込む。エンコーダが落ちたら
  // 書き込み前のGOPだけ捨てて、そのGOPの先頭フレームから作り直す。
  let pendingGop = []; // [{ chunk, meta }]
  let videoEncoderError = null;
  let committedEnd = 0; // mp4 に書き込み済みのフレーム数（＝次に書くフレーム番号）
  const commitPendingGop = () => {
    for (const { chunk, meta } of pendingGop) {
      muxer.addVideoChunk(chunk, meta);
      videoChunksAdded++;
      videoBytesCommitted += chunk.byteLength || 0;
      committedEnd = Math.round(chunk.timestamp / videoFrameDurUs) + 1;
    }
    resumeStore?.appendGop(pendingGop, committedEnd); // v6.18.14: 書き込んだGOPを途中保存
    pendingGop = [];
  };
  const createVideoEncoder = () => {
    encOutputs = 0;
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        encOutputs++;
        if (chunk.type === 'key' && pendingGop.length) commitPendingGop();
        pendingGop.push({ chunk, meta });
      },
      error: (err) => {
        videoEncoderError = err || new Error('VideoEncoder error');
      },
    });
    enc.configure(strategies[strategyIdx].cfg);
    return enc;
  };
  const videoFrameDurUs = Math.round(1_000_000 / targetFps);
  let videoEncoder = createVideoEncoder();

  let audioChunksAdded = 0;
  let audioEncoder = null;
  if (hasAudio && !audioCacheHit) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        let safeMeta = meta;
        if (audioCodec === 'aac') {
          if (meta && meta.decoderConfig) {
            const cleanDesc = normalizeAacDescription(
              meta.decoderConfig.description,
              audioCfg.sampleRate,
              audioCfg.numberOfChannels
            );
            safeMeta = {
              ...meta,
              decoderConfig: {
                ...meta.decoderConfig,
                description: cleanDesc,
              },
            };
          } else if (audioChunksAdded === 0) {
            safeMeta = {
              ...(meta || {}),
              decoderConfig: {
                codec: audioCfg.codec,
                sampleRate: audioCfg.sampleRate,
                numberOfChannels: audioCfg.numberOfChannels,
                description: buildAacLcAudioSpecificConfig(
                  audioCfg.sampleRate,
                  audioCfg.numberOfChannels
                ),
              },
            };
          }
        }
        audioChunksAdded++;
        audioBytesAdded += chunk.byteLength || 0;
        muxer.addAudioChunk(chunk, safeMeta);
        // v7.0.29: AAC キャッシュ捕捉 — エンコーダが実際に出した
        // フレーム列をそのまま写し取る (追加のエンコードはしない)。
        // 捕捉の確定は書き出し成功時のみ (この後の try の末尾)。
        if (audioCacheCapture) {
          try {
            const buf = new ArrayBuffer(chunk.byteLength);
            chunk.copyTo(buf);
            audioCacheCapture.pushChunk({
              data: new Uint8Array(buf),
              timestamp: chunk.timestamp,
              duration: chunk.duration,
              type: chunk.type,
              description: safeMeta?.decoderConfig?.description,
            });
          } catch {
            audioCacheCapture = null;
          }
        }
      },
      error: (err) => {
        encoderError = err;
      },
    });
    audioEncoder.configure(audioCfg);
  }

  // v7.0.6: survival-checkpoint watchdog for the currently running
  // phase (frame rendering, then the final join). Reassigned at
  // each phase boundary and always disarmed in the finally below,
  // so a failed or aborted export never leaves stray 継続中 lines
  // behind as false evidence.
  let cancelPhaseWatch = null;
  const watchPhase = (label) => {
    if (cancelPhaseWatch) cancelPhaseWatch();
    cancelPhaseWatch = scheduleExportPhaseCheckpoints(onPhase, label);
  };
  const unwatchPhase = () => {
    if (cancelPhaseWatch) cancelPhaseWatch();
    cancelPhaseWatch = null;
  };

  // v7.0.18: the PCM -> AudioEncoder feeder, shared by the legacy
  // single render and the windowed render. `channels` entries may
  // be null (silence). Timestamps are derived from the GLOBAL
  // sample position (startSample + offset), so a stream fed window
  // by window is indistinguishable from one fed from a single
  // buffer: same samples, same order, same 1024/960-sample grid.
  const encodeAudioSamples = async ({ channels, totalSamples, sampleRate, startSample }) => {
    const chCount = channels.length;
    const chunkSamples = audioCodec === 'opus' ? 960 : 1024;
    for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
      checkAbort();
      if (encoderError) throw encoderError;
      const len = Math.min(chunkSamples, totalSamples - offset);
      const planar = new Float32Array(len * chCount);
      for (let c = 0; c < chCount; c++) {
        const data = channels[c];
        if (data) planar.set(data.subarray(offset, offset + len), c * len);
      }
      const timestampUs = Math.round(((startSample + offset) / sampleRate) * 1_000_000);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: len,
        numberOfChannels: chCount,
        timestamp: timestampUs,
        data: planar,
      });
      audioEncoder.encode(ad);
      ad.close();
      if (audioCacheCapture) audioCacheCapture.noteFedSamples(len);

      if (audioEncoder.encodeQueueSize > 16) {
        await yieldToUi();
      }
    }
  };
  const feedPcmBuffer = async (buffer, startSample, sampleCount) => {
    const channels = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      channels.push(buffer.getChannelData(c));
    }
    await encodeAudioSamples({ channels, totalSamples: sampleCount, sampleRate: buffer.sampleRate, startSample });
  };
  const feedSilence = async (startSample, sampleCount) => {
    const channels = new Array(audioTargetChannels).fill(null);
    await encodeAudioSamples({ channels, totalSamples: sampleCount, sampleRate: audioTargetRate, startSample });
  };

  try {
    if (audioCacheHit) {
      // v7.0.29: 音声フェーズ (デコード→ミックス→エンコード) を丸ごと
      // 省略し、捕捉済み AAC フレームをそのまま多重化する。フレームの
      // バイト列・タイムスタンプ・尺はエンコーダが実際に出したものと
      // 同一 (記述子の timing が格子/時刻表のどちらでも再構成は実測値
      // ベースで、合成した時刻にはならない)。
      const hitDesc = audioCacheHit.descriptor;
      const ascBytes = audioCacheAscBytes(hitDesc);
      audioCacheHit.frames.forEach((frame, i) => {
        muxer.addAudioChunkRaw(
          frame.data,
          frame.type,
          frame.timestamp,
          frame.duration,
          i === 0
            ? {
                decoderConfig: {
                  codec: 'mp4a.40.2',
                  sampleRate: hitDesc.sampleRate,
                  numberOfChannels: hitDesc.channels,
                  ...(ascBytes ? { description: ascBytes } : {}),
                },
              }
            : undefined
        );
        audioChunksAdded++;
        audioBytesAdded += frame.data.byteLength || 0;
      });
      const created = hitDesc.createdAt ? new Date(hitDesc.createdAt) : null;
      const createdLabel =
        created && !Number.isNaN(created.getTime())
          ? `${created.getFullYear()}/${String(created.getMonth() + 1).padStart(2, '0')}/${String(created.getDate()).padStart(2, '0')} ${String(created.getHours()).padStart(2, '0')}:${String(created.getMinutes()).padStart(2, '0')}`
          : '日時不明';
      emitPhase(onPhase, `[書き出し] 音声キャッシュ 使用 (${audioCacheSettingsLabel(hitDesc)} / 生成 ${createdLabel})`);
    }
    if (hasAudio && audioEncoder && (renderedAudio || audioWindowPlan)) {
      // Encode audio chunks first (fast in-memory PCM -> AAC / Opus)
      onProgress?.(0.05, `音声${audioCodec.toUpperCase()}エンコード中...`);
      if (audioWindowPlan) {
        // v7.0.18: windowed mix — render, encode and release one
        // window at a time. The [書き出し] 音声 窓 lines are the
        // phase evidence for this stretch: if the tab dies here,
        // the last completed window is in the record. The decode
        // mode line is kept (first window only — it is identical
        // for every window, and the recorder collapses repeats).
        watchPhase('音声窓');
        try {
          await runAudioWindowPlan(audioWindowPlan, {
            renderWindow: async (win) => {
              onProgress?.(
                0.03 + (win.index / audioWindowPlan.length) * 0.02,
                `音声ミックス中 (窓 ${win.index + 1}/${audioWindowPlan.length})...`
              );
              // v7.0.22: multi-range windows address the source in
              // ABSOLUTE seconds and carry no lead/trail silences.
              const sliceAbsStart = multiRangeAudioPlan ? win.sliceStart : rangeStart + win.sliceStart;
              return resampleRangeTo48kStereo(audioData.audioBuffer, sliceAbsStart, win.sliceDur, {
                clips,
                deckMap,
                mutedLanes,
                soloLanes,
                soloGroupIds,
                introDur: multiRangeAudioPlan ? 0 : win.leadSec,
                outroDur: multiRangeAudioPlan ? 0 : win.trailSec,
                bgmVolume,
                bgmVocalCancel,
                vocalTrack,
                vocalMixConfig,
                targetSampleRate: audioCodec === 'opus' ? 48000 : audioSampleRate,
                targetChannels: audioTargetChannels,
                mainAudioData: audioData,
                onPhase: win.index === 0 ? onPhase : null,
                keepWholeTrackBuffer: true,
              });
            },
            feedBuffer: feedPcmBuffer,
            feedSilence,
            checkAbort,
            onWindowDone: (win) => {
              emitPhase(
                onPhase,
                `[書き出し] 音声 窓 ${win.index + 1}/${audioWindowPlan.length} 完了 (${win.startSec.toFixed(1)}〜${win.endSec.toFixed(1)}秒)`
              );
            },
          });
        } finally {
          // The whole-track decode (when the track took that path)
          // was kept across the windows by keepWholeTrackBuffer;
          // it is dead weight from here on, on every exit path.
          if (audioData) releaseWholeTrackBuffer(audioData);
        }
        emitPhase(onPhase, `[書き出し] 音声レンダリング 完了 (窓方式, 全${audioWindowPlan.length}窓)`);
      } else {
        const channels = [];
        for (let c = 0; c < renderedAudio.numberOfChannels; c++) {
          channels.push(renderedAudio.getChannelData(c));
        }
        await encodeAudioSamples({
          channels,
          totalSamples: renderedAudio.length,
          sampleRate: renderedAudio.sampleRate,
          startSample: 0,
        });
      }
      await audioEncoder.flush();
      audioEncoder.close();
      if (audioChunksAdded === 0) {
        throw new Error('AudioEncoder produced 0 chunks (fallback to MediaRecorder)');
      }
      emitPhase(onPhase, `[書き出し] 音声エンコード 完了 (${audioChunksAdded}チャンク)`);
      // v7.0.6: the rendered mix is fully encoded at this point —
      // nothing below reads it again (the video loop renders
      // frames; the join assembles encoded chunks). It used to
      // stay referenced through the muxer's final join, stacking
      // the full-range PCM (64 MB on the 165 s fixture; ~950 MB on
      // a 2468 s export) onto the join's peak for no benefit.
      renderedAudio = null;
    }

    // Offline frame-by-frame video rendering & encoding
    const effTotalDur = Math.max(0.1, Number(totalExportDur) || exportDur);
    const totalFrames = Math.max(1, Math.ceil(effTotalDur * targetFps));
    const frameDurUs = Math.round(1_000_000 / targetFps);
    const keyFrameInterval = Math.max(1, Math.round(targetFps * Math.max(1, Math.min(10, Number(keyFrameIntervalSec) || 2))));
    const loopStartWall = performance.now();
    let pausedMs = 0; // 一時停止していた時間（経過・残り時間の計算から除く）
    let recoveries = 0;
    const MAX_RECOVERIES = 8;
    let restartFrame = 0; // この番号のフレームは必ずキーフレームにする
    let lastDone = 0;
    let resumedFromFrame = 0; // v6.18.14: 途中保存から再開したフレーム番号

    const reportProgress = (doneCount, extraMsg = '') => {
      const frac = doneCount / totalFrames;
      const prog = 0.08 + frac * 0.88;
      const elapsed = Math.max(0, (performance.now() - loopStartWall - pausedMs) / 1000);
      const doneHere = doneCount - resumedFromFrame; // 今回描いた枚数（速さの見積もりに使う）
      const eta = doneHere > 4 ? Math.max(0, (elapsed / doneHere) * (totalFrames - doneCount)) : 0;
      const etaStr = doneHere > 4 ? ` | 残り約${eta.toFixed(0)}s` : '';
      onProgress?.(
        Math.min(0.96, prog),
        extraMsg || `${doneCount}/${totalFrames}f (${outWidth}×${outHeight} | 経過${elapsed.toFixed(1)}s${etaStr})`,
        // v6.18.6: 進捗表示用の構造化情報（フレーム数・残り時間）
        { done: doneCount, total: totalFrames, elapsedSec: elapsed, etaSec: doneHere > 4 ? eta + 1 : null, paused: Boolean(extraMsg), resumedFrom: resumedFromFrame || null }
      );
    };

    // v6.18.13: 画面が裏に回っている間（電話・アプリ切替・画面ロック）は描画を止めて待つ
    const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const waitUntilVisible = async (doneCount) => {
      if (!isHidden()) return false;
      const t0 = performance.now();
      reportProgress(doneCount, `一時停止中（${doneCount}/${totalFrames}f）… この画面に戻ると続きから再開します`);
      await new Promise((resolve) => {
        const onVis = () => {
          if (!isHidden() || signal?.aborted) {
            document.removeEventListener('visibilitychange', onVis);
            signal?.removeEventListener?.('abort', onVis);
            resolve();
          }
        };
        document.addEventListener('visibilitychange', onVis);
        signal?.addEventListener?.('abort', onVis);
      });
      pausedMs += performance.now() - t0;
      checkAbort();
      return true;
    };

    // エンコーダが落ちた（裏に回って端末に回収された・タイムアウトなど）ときの立て直し。
    // まだ mp4 に書いていないGOPを捨て、その先頭フレームから描き直す。
    const recoverEncoder = async (reason) => {
      // v6.18.20: 1つも出力できずに失敗した＝この端末ではその渡し方・設定が使えない → 次の組み合わせへ
      if (encOutputs === 0) {
        const cur = strategies[strategyIdx];
        tried.push(`${cur.mode}/${cur.cfg.codec}${cur.cfg.hardwareAcceleration === 'prefer-software' ? '/sw' : ''}`);
        let next = strategyIdx + 1;
        // 書き込み済みの映像があるときは、コーデック設定（codec・ハード/ソフト）を変えない
        if (videoChunksAdded > 0) {
          while (next < strategies.length && strategyKey({ ...strategies[next], mode: '' }) !== strategyKey({ ...cur, mode: '' })) next++;
        }
        if (next >= strategies.length) {
          const msg = String(reason?.message || reason || 'VideoEncoder failed');
          throw new Error(`${msg}（試した方式: ${tried.join(', ')}）`);
        }
        strategyIdx = next;
        console.warn('[VERMILION] エンコーダへの渡し方・設定を変えて再試行:', strategies[strategyIdx], reason);
      } else {
        if (recoveries >= MAX_RECOVERIES) throw reason || new Error('VideoEncoder failed');
        recoveries += 1;
      }
      console.warn('[VERMILION] VideoEncoder を作り直して再開します:', reason);
      try {
        if (videoEncoder.state !== 'closed') videoEncoder.close();
      } catch (_) {}
      let from;
      if (pendingGop.length) from = Math.round(pendingGop[0].chunk.timestamp / frameDurUs);
      else from = Math.min(totalFrames, committedEnd);
      pendingGop = [];
      videoEncoderError = null;
      await waitUntilVisible(from);
      videoEncoder = createVideoEncoder();
      restartFrame = from;
      return from;
    };
    emitPhase(onPhase, `[書き出し] フレーム描画 開始 (全${totalFrames}f)`);
    watchPhase('フレーム描画');
    onProgress?.(0.08, `フレーム描画中 (0/${totalFrames}f)...`);
    await yieldToUi();

    let i = 0;
    // v6.18.27: 1フレームあたりの時間の内訳（ベンチマーク表示用）
    const loopProf = { render: 0, decorate: 0, frame: 0, encode: 0, wait: 0, ui: 0 };
    let benchStatsRef = null; // 最後の圧縮（flush）でエンコード方式が変わることがあるので、後で書き直す
    let lastProgressWall = 0;
    // v6.18.14: 同じ内容・設定の途中保存があれば、その続きから書き出す
    if (resumeStore?.enabled) {
      const saved = await resumeStore.load(totalFrames);
      checkAbort();
      if (saved) {
        const dc = saved.decoderConfig;
        const firstMeta = { decoderConfig: { codec: dc.codec, codedWidth: dc.codedWidth, codedHeight: dc.codedHeight, ...(dc.description ? { description: dc.description } : {}), ...(dc.colorSpace ? { colorSpace: dc.colorSpace } : {}) } };
        let first = true;
        for (const gop of saved.gops) {
          for (const c of gop) {
            const chunk = new EncodedVideoChunk({ type: c.type, timestamp: c.timestamp, ...(c.duration != null ? { duration: c.duration } : {}), data: c.data });
            muxer.addVideoChunk(chunk, first ? firstMeta : undefined);
            first = false;
            videoChunksAdded++;
          }
        }
        committedEnd = saved.committedEnd;
        resumeStore.continueFrom(saved.gops.length);
        i = committedEnd;
        restartFrame = committedEnd;
        lastDone = committedEnd;
        resumedFromFrame = committedEnd;
        onProgress?.(0.08 + (committedEnd / totalFrames) * 0.88, `前回の続き（${committedEnd}/${totalFrames}f）から再開します`, {
          done: committedEnd,
          total: totalFrames,
          elapsedSec: 0,
          etaSec: null,
          resumedFrom: committedEnd,
        });
        await yieldToUi();
      } else {
        await resumeStore.begin(totalFrames);
      }
    }
    // v6.18.15: フレーム描画をワーカーで並列化（使えない・結果が一致しないときは null＝従来どおり）
    let par = null;
    if (createParallel && !aiDebugMode) {
      try {
        par = await createParallel(totalFrames);
      } catch (_) {
        par = null;
      }
      checkAbort();
    }
    if (onBenchStats) {
      renderProfile.reset();
      renderProfile.on = true;
    }
    // v7.0.25: frame-loop quartile checkpoints (see the progress
    // block inside the loop). The loop is the longest phase of a
    // long export; until now it left only 開始/完了, so a death
    // mid-loop said nothing about how far rendering had gotten.
    let lastFrameQuartile = 0;
    try {
    while (i < totalFrames) {
      checkAbort();
      if (encoderError) throw encoderError;
      await waitUntilVisible(lastDone);
      if (videoEncoderError || videoEncoder.state === 'closed') {
        i = await recoverEncoder(videoEncoderError || new Error('VideoEncoder was closed'));
        continue;
      }

      const outRelT = Math.min(effTotalDur, i / targetFps);
      const bmp = par ? await par.getFrame(i) : null;
      if (!bmp) checkAbort();
      const pfR = performance.now();
      let canvas = bmp || renderAt(outRelT, { fastMode: aiDebugMode, textOnly: aiDebugMode && aiTextOnly });
      const pfD = performance.now();
      loopProf.render += pfD - pfR;
      if (decorateFrame) {
        const el = Math.max(0, (performance.now() - loopStartWall - pausedMs) / 1000);
        canvas = decorateFrame(canvas, i, {
          elapsedSec: el,
          done: i + 1,
          total: totalFrames,
          fps: el > 0 ? (i + 1 - resumedFromFrame) / el : 0,
          workers: par && !par.failed ? par.workers : 0,
        });
      }

      const timestampUs = i * frameDurUs;
      let frame;
      const pfF = performance.now();
      loopProf.decorate += pfF - pfD;
      try {
        frame = await makeFrame(canvas, timestampUs, frameDurUs);
        loopProf.frame += performance.now() - pfF;
      } catch (frameErr) {
        if (bmp) bmp.close();
        i = await recoverEncoder(frameErr);
        continue;
      }
      if (bmp) bmp.close();
      const pfE = performance.now();
      try {
        videoEncoder.encode(frame, { keyFrame: i === restartFrame || (i - restartFrame) % keyFrameInterval === 0 });
        loopProf.encode += performance.now() - pfE;
      } catch (encErr) {
        frame.close();
        i = await recoverEncoder(encErr);
        continue;
      }
      frame.close();

      // Backpressure control with 5-second stall watchdog so it never hangs silently
      let waitStart = 0;
      let stalled = null;
      const pfW = performance.now();
      while (videoEncoder.encodeQueueSize > 4) {
        checkAbort();
        if (encoderError) throw encoderError;
        if (videoEncoderError) break;
        if (await waitUntilVisible(i)) {
          waitStart = 0; // 裏に回っていた時間はタイムアウトに数えない
          continue;
        }
        if (!waitStart) waitStart = performance.now();
        else if (performance.now() - waitStart > 5000) {
          stalled = new Error('H.264ハードウェアエンコーダがタイムアウトしました');
          break;
        }
        await yieldToUi();
      }
      loopProf.wait += performance.now() - pfW;
      if (videoEncoderError || stalled) {
        i = await recoverEncoder(videoEncoderError || stalled);
        continue;
      }

      const doneCount = i + 1;
      lastDone = Math.max(lastDone, doneCount);
      // v6.18.29: 進捗の表示更新は0.7秒ごと（毎2フレームだと iPhone で1フレームあたり約14msかかっていた）
      const pfY = performance.now();
      if (pfY - lastProgressWall >= 700 || i === totalFrames - 1) {
        lastProgressWall = pfY;
        reportProgress(doneCount);
        // v7.0.25: quartile checkpoints (25/50/75%) in the session
        // record — boundary events only, never per-frame, so the
        // recording cannot change the loop's behavior.
        const quartile = Math.floor((doneCount / Math.max(1, totalFrames)) * 4);
        if (quartile > lastFrameQuartile && quartile < 4) {
          lastFrameQuartile = quartile;
          emitPhase(onPhase, `[書き出し] フレーム描画 進行 (${doneCount}/${totalFrames}f)`);
        }
        await yieldToUi();
        loopProf.ui += performance.now() - pfY;
      }
      i += 1;
    }
    } finally {
      par?.dispose();
      renderProfile.on = false;
    }
    unwatchPhase();
    emitPhase(onPhase, '[書き出し] フレーム描画 完了');

    // v6.18.18: ベンチマーク：計測結果をまとめ、最後に結果カードを数秒つける
    if (onBenchStats || benchCard) {
      const renderSec = Math.max(0.001, (performance.now() - loopStartWall - pausedMs) / 1000);
      const framesHere = totalFrames - resumedFromFrame;
      const per = (v) => v / Math.max(1, framesHere);
      const rp = renderProfile;
      const rpPer = (v) => v / Math.max(1, rp.frames);
      const stats = {
        // 1フレームあたりの内訳（ms）
        breakdown: {
          loop: { render: per(loopProf.render), decorate: per(loopProf.decorate), frame: per(loopProf.frame), encode: per(loopProf.encode), wait: per(loopProf.wait), ui: per(loopProf.ui) },
          render: {
            total: rpPer(rp.ms.total),
            plain: rpPer(rp.ms.plain),
            rigBody: rpPer(rp.ms.rigBody),
            castBody: rpPer(rp.ms.castBody),
            castShadow: rpPer(rp.ms.castShadow),
            blur: rpPer(rp.ms.blur),
            flush: rpPer(rp.ms.flush),
            casters: rp.casters / Math.max(1, rp.frames),
          },
        },
        frames: framesHere,
        renderSec,
        fps: framesHere / renderSec,
        width: outWidth,
        height: outHeight,
        targetFps,
        workers: par && !par.failed ? par.workers : 0,
        recoveries,
        pausedSec: pausedMs / 1000,
        encodeStrategy: `${strategies[strategyIdx].mode}/${strategies[strategyIdx].cfg.codec}${strategies[strategyIdx].cfg.hardwareAcceleration === 'prefer-software' ? '/sw' : ''}`,
        triedStrategies: tried.slice(),
        parallelNote: par?.failed
          ? `途中で並列描画をやめました：${par.failReason}`
          : createParallel && !par
            ? `並列描画を使えませんでした：${lastParallelSkipReason || '不明'}`
            : '',
      };
      onBenchStats?.(stats);
      benchStatsRef = stats;
      if (benchCard && !videoEncoderError && videoEncoder.state !== 'closed') {
        try {
          const cardFrames = Math.max(1, Math.round((benchCard.seconds || 3) * targetFps));
          for (let j = 0; j < cardFrames; j++) {
            checkAbort();
            const cv = benchCard.render(stats, j / Math.max(1, cardFrames - 1));
            const fr = await makeFrame(cv, (totalFrames + j) * frameDurUs, frameDurUs);
            try {
              videoEncoder.encode(fr, { keyFrame: j === 0 });
            } finally {
              fr.close();
            }
            while (videoEncoder.encodeQueueSize > 4 && !videoEncoderError) await yieldToUi();
            if (videoEncoderError) break;
          }
        } catch (e) {
          if (e?.name === 'AbortError') throw e;
          console.warn('[VERMILION] ベンチマーク結果カードを付けられませんでした:', e);
        }
      }
    }

    // v7.0.6: the final join (encoder flush + muxer finalize +
    // output buffer assembly) is where the v7.0.5 device crash
    // died with no evidence. Bracket it with phase lines and its
    // own survival watchdog: if the tab dies here, the last line
    // in the record is 結合 開始 (or a 結合 継続中 checkpoint).
    // v7.0.7: the expected output size (encoded bytes committed
    // so far + the pending GOP + audio) rides on the 開始 line, so
    // a future record shows the F this join was facing.
    const pendingGopBytes = pendingGop.reduce((sum, entry) => sum + (entry?.chunk?.byteLength || 0), 0);
    // v7.0.8: the 開始 line also carries how much the streaming
    // receiver has already taken over (bytes + Blob part count),
    // so a record shows how far the hand-over had progressed when
    // the join began. WebM has no receiver (ArrayBufferTarget) and
    // simply omits the suffix.
    const receivedText = muxReceiver ? `, 受け渡し済み ${mbText(muxReceiver.bytesReceived)}・${muxReceiver.partsCount}パーツ` : '';
    emitPhase(onPhase, `[書き出し] 結合 開始 (出力見込み ${mbText(videoBytesCommitted + pendingGopBytes + audioBytesAdded)}${receivedText})`);
    watchPhase('結合');
    // 最後のGOPを書き出す（ここで落ちた場合も最後のGOPだけ描き直す）
    for (;;) {
      checkAbort();
      if (encoderError) throw encoderError;
      await waitUntilVisible(totalFrames);
      onProgress?.(0.97, 'MP4ファイルを結合中...');
      await yieldToUi();
      let flushErr = null;
      try {
        await videoEncoder.flush();
      } catch (e) {
        flushErr = e;
      }
      if (!flushErr && !videoEncoderError) break;
      let j = await recoverEncoder(videoEncoderError || flushErr);
      for (; j < totalFrames; j++) {
        checkAbort();
        await waitUntilVisible(j);
        const canvas = renderAt(Math.min(effTotalDur, j / targetFps), { fastMode: aiDebugMode, textOnly: aiDebugMode && aiTextOnly });
        let frame;
        try {
          frame = await makeFrame(canvas, j * frameDurUs, frameDurUs);
        } catch (frameErr) {
          // フレームを作れない渡し方だった → 次の組み合わせで最後の部分を描き直す
          videoEncoderError = frameErr;
          break;
        }
        try {
          videoEncoder.encode(frame, { keyFrame: j === restartFrame || (j - restartFrame) % keyFrameInterval === 0 });
        } finally {
          frame.close();
        }
        while (videoEncoder.encodeQueueSize > 4 && !videoEncoderError) await yieldToUi();
        if (videoEncoderError) break;
      }
    }
    // v7.0.8 (join-start residue audit): the flush / recovery loop
    // above is the last makeFrame caller, so the RGBA scratch
    // canvas (outWidth x outHeight, ~8 MB at 1080x1920) is dead
    // from here on — drop the reference before finalize so it does
    // not ride on the join's peak. Everything else that reaches
    // this point is either payload (the pending GOP, the receiver
    // parts — the output itself) or already released: renderedAudio
    // was nulled after the audio encode, the decode caches were
    // released at the end of the audio render, the parallel
    // renderer was disposed with the frame loop, and both encoders
    // are closed by finalize time.
    // v7.0.17: the v7.0.16 step-down cache broke that audit's
    // premise — up to ~16 MiB of stepped canvases (v7.0.17 cap;
    // ~64 MiB at the v7.0.16 cap) would otherwise ride the join's
    // peak, the phase that died on device in v7.0.7/v7.0.8. The
    // recovery loop above is the last renderAt caller, so release
    // the whole cache here; preview rebuilds it on demand.
    scratchRgba = null;
    clearDownscaleCache();
    // v7.0.21: テキストビットマップキャッシュ（上限 約16MiB）も
    // 同じ理由で結合のピークに乗せない。プレビューは必要時に再生成する。
    clearTextBitmapCache();
    commitPendingGop();
    videoEncoder.close();
    if (benchStatsRef) {
      const st = strategies[strategyIdx];
      benchStatsRef.encodeStrategy = `${st.mode}/${st.cfg.codec}${st.cfg.hardwareAcceleration === 'prefer-software' ? '/sw' : ''}`;
      benchStatsRef.triedStrategies = tried.slice();
    }
    // v6.18.20: この端末で成功した渡し方・設定を覚えておき、次回は最初から使う（標準H.264時）
    if (videoCodec === 'avc' && hardwareAcceleration === 'no-preference') {
      try {
        window.localStorage?.setItem(WC_STRATEGY_KEY, strategyKey(strategies[strategyIdx]));
      } catch (_) {}
    }
    if (videoChunksAdded === 0) {
      throw new Error('VideoEncoder produced 0 chunks');
    }
    muxer.finalize();
    // v7.0.8: the join is now split into sub-milestones — the
    // v7.0.7 device session died somewhere inside this phase with
    // only 結合 開始 in the record, so finalize returning and the
    // output Blob being assembled each get their own line.
    emitPhase(onPhase, '[書き出し] 結合 finalize 完了');

    const outMime = container === 'mkv' ? 'video/x-matroska' : container === 'webm' ? 'video/webm' : 'video/mp4';
    // v7.0.7: MP4 はストリーミングで受けた Blob パーツから組み立てる
    // (コピーを作らない)。WebM は従来どおり target.buffer から。
    const outBlob = isWebmMux ? new Blob([target.buffer], { type: outMime }) : muxReceiver.finish(outMime);
    unwatchPhase();
    emitPhase(onPhase, `[書き出し] 結合 組み立て 完了 (${(outBlob.size / (1024 * 1024)).toFixed(1)} MB)`);
    // v7.0.29: AAC キャッシュの捕捉は書き出しが成功したここでのみ
    // 確定する (失敗・中断した書き出しのフレーム列は決して残さない)。
    if (audioCacheCapture && audioCacheBridge?.onCapture) {
      try {
        const captured = audioCacheCapture.finalize({
          key: audioCacheKey,
          bitrate: audioCacheKeySettings?.bitrate || audioBitrate,
        });
        if (captured) {
          emitPhase(
            onPhase,
            `[書き出し] 音声キャッシュ 記録 (${audioCacheSettingsLabel(captured.descriptor)} / ${(captured.adts.length / (1024 * 1024)).toFixed(1)}MB)`
          );
          audioCacheBridge.onCapture(captured);
        }
      } catch (captureErr) {
        console.warn('[VERMILION] audio cache capture failed:', captureErr);
      }
    }
    return outBlob;
  } finally {
    if (cancelPhaseWatch) cancelPhaseWatch();
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch (_) {}
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch (_) {}
  }
}

async function exportWithMediaRecorder({
  audioData,
  clips = [],
  deckMap = {},
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  offCanvas,
  rangeStart,
  exportDur,
  totalExportDur,
  introDur = 0,
  outroDur = 0,
  bgmVolume = 1,
  bgmVocalCancel = false,
  vocalTrack = null,
  vocalMixConfig = null,
  targetFps,
  outBitrate,
  audioBitrate = 96_000,
  container = 'mp4',
  videoCodec = 'avc',
  audioCodec = 'aac',
  audioSampleRate = 48000,
  audioChannels = 2,
  aiDebugMode,
  aiTextOnly,
  renderAt,
  onProgress,
  onPhase = null, // v7.0.6: [書き出し] センチネル行の受け口
  signal,
}) {
  const frameIntervalMs = 1000 / targetFps;
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  // v8.1.13: 着信後の 'interrupted' でも resume し、宣言も置き直す。
  await ensureAudioContextRunning(audioCtx);

  const rawStream = offCanvas.captureStream(0);
  const videoTrack = rawStream.getVideoTracks()[0] || null;
  const canRequestFrame = Boolean(videoTrack && typeof videoTrack.requestFrame === 'function');
  const stream = canRequestFrame ? rawStream : offCanvas.captureStream(targetFps);
  const activeVideoTrack = stream.getVideoTracks()[0] || null;

  const effTotalDur = Math.max(0.1, Number(totalExportDur) || exportDur);
  const mixedRangeBuf = await resampleRangeTo48kStereo(audioData.audioBuffer, rangeStart, exportDur, {
    clips,
    deckMap,
    mutedLanes,
    soloLanes,
    soloGroupIds,
    introDur,
    outroDur,
    bgmVolume,
    bgmVocalCancel,
    vocalTrack,
    vocalMixConfig,
    targetSampleRate: audioCodec === 'opus' ? 48000 : audioSampleRate,
    targetChannels: audioChannels,
    mainAudioData: audioData,
    onPhase,
  });
  emitPhase(onPhase, `[書き出し] 音声レンダリング 完了 (PCM ${mbText(pcmBytesOf(mixedRangeBuf))})`);
  const dest = audioCtx.createMediaStreamDestination();
  const src = audioCtx.createBufferSource();
  src.buffer = mixedRangeBuf;
  src.connect(dest);
  if (audioCodec !== 'none') {
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }

  const mimeType = pickMediaRecorderMimeType(container, videoCodec, audioCodec);

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: outBitrate,
    ...(audioCodec !== 'none' && audioBitrate > 0 ? { audioBitsPerSecond: audioBitrate } : {}),
  });
  const chunks = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise((resolve) => {
    recorder.onstop = () => resolve();
  });

  const drawAndPush = (absT) => {
    renderAt(absT, { fastMode: aiDebugMode, textOnly: aiDebugMode && aiTextOnly });
    if (canRequestFrame && activeVideoTrack) {
      try {
        activeVideoTrack.requestFrame();
      } catch (_) {}
    }
  };

  // v7.0.6: survival checkpoints while the realtime recording runs
  // (it lasts the content's full duration by definition). Disarmed
  // in the finally below on every exit path.
  let cancelRecWatch = null;
  try {
    emitPhase(onPhase, `[書き出し] 録画 開始 (全${effTotalDur.toFixed(1)}秒)`);
    cancelRecWatch = scheduleExportPhaseCheckpoints(onPhase, '録画');
    drawAndPush(0);
    recorder.start(1000);
    const audioStart = audioCtx.currentTime;
    const wallStart = performance.now();
    src.start(0, 0, effTotalDur);

    let lastRenderWall = wallStart - frameIntervalMs;
    let rafId = null;
    let timerId = null;
    // v6.18.16: 電話・アプリ切替・画面ロックで裏に回ったら、録画と音を一時停止し、
    // 戻ってきたら続きから録画する（音の再生時刻で進むので、止まっていた間は動画に入らない）
    let paused = false;
    let resumeCount = 0;
    let pausedMs = 0;
    let pausedAtWall = 0;
    const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
    let cleanupPause = () => {};

    await new Promise((resolve, reject) => {
      let finished = false;
      const finish = (err) => {
        if (finished) return;
        finished = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (timerId !== null) clearTimeout(timerId);
        cleanupPause();
        if (err) reject(err);
        else resolve();
      };
      const schedule = (ms) => {
        clearTimeout(timerId);
        timerId = setTimeout(tick, ms);
      };

      const pauseRec = () => {
        if (paused || finished) return;
        paused = true;
        pausedAtWall = performance.now();
        audioCtx.suspend().catch(() => {});
        try {
          if (recorder.state === 'recording') recorder.pause();
        } catch (_) {}
        const relNow = Math.max(0, audioCtx.currentTime - audioStart);
        onProgress?.(Math.min(0.95, relNow / effTotalDur), `一時停止中（${relNow.toFixed(1)}s）… この画面に戻ると続きから録画します`, {
          done: Math.round(relNow * targetFps),
          total: Math.round(effTotalDur * targetFps),
          elapsedSec: (performance.now() - wallStart - pausedMs) / 1000,
          etaSec: null,
          paused: true,
        });
      };
      const tryResume = async () => {
        if (!paused || finished || isHidden()) return;
        try {
          await audioCtx.resume();
        } catch (_) {}
        // 通話中などで音がまだ使えないときは、録画も止めたまま待つ
        if (audioCtx.state !== 'running' || !paused || finished) return;
        try {
          if (recorder.state === 'paused') recorder.resume();
        } catch (_) {}
        paused = false;
        resumeCount += 1;
        pausedMs += performance.now() - pausedAtWall;
        lastRenderWall = 0;
        tick();
      };
      const onVis = () => (isHidden() ? pauseRec() : tryResume());
      const onCtxState = () => {
        // 端末側で音が止められた（iOSの通話割り込みなど）ときも一時停止扱い
        if (!paused && audioCtx.state !== 'running') pauseRec();
      };
      const onAbort = () => finish(new DOMException('Export aborted', 'AbortError'));
      document.addEventListener('visibilitychange', onVis);
      audioCtx.addEventListener?.('statechange', onCtxState);
      signal?.addEventListener?.('abort', onAbort);
      cleanupPause = () => {
        document.removeEventListener('visibilitychange', onVis);
        audioCtx.removeEventListener?.('statechange', onCtxState);
        signal?.removeEventListener?.('abort', onAbort);
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }

      function tick() {
        if (finished) return;
        if (paused) {
          // 戻ってきた合図を取りこぼしても、ここで再開を試みる
          tryResume();
          schedule(300);
          return;
        }
        if (isHidden()) {
          pauseRec();
          schedule(300);
          return;
        }
        const audioElapsed = audioCtx.currentTime - audioStart;
        const wallElapsed = (performance.now() - wallStart - pausedMs) / 1000;
        const relT = audioElapsed > 0.01 ? audioElapsed : wallElapsed;

        if (relT >= effTotalDur) {
          drawAndPush(effTotalDur);
          onProgress?.(0.95);
          finish();
          return;
        }

        const now = performance.now();
        if (now - lastRenderWall >= frameIntervalMs * 0.9) {
          lastRenderWall = now;
          drawAndPush(relT);
          // v6.18.6: リアルタイム録画は曲の残り時間がそのまま残り時間
          onProgress?.(Math.min(0.95, relT / effTotalDur), `リアルタイム録画中 ${relT.toFixed(1)}s / ${effTotalDur.toFixed(1)}s`, {
            done: Math.round(relT * targetFps),
            total: Math.round(effTotalDur * targetFps),
            elapsedSec: wallElapsed,
            etaSec: Math.max(0, effTotalDur - relT) + 1,
          });
        }

        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(tick);
        schedule(Math.ceil(frameIntervalMs * 1.5));
      }

      rafId = requestAnimationFrame(tick);
      schedule(Math.ceil(frameIntervalMs * 1.5));
      if (isHidden()) pauseRec();
    });
    if (resumeCount) console.info(`[VERMILION] リアルタイム録画を${resumeCount}回 一時停止→再開しました`);

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    try {
      src.stop();
    } catch (_) {}
    await donePromise;
  } finally {
    if (cancelRecWatch) cancelRecWatch();
    // 中止・エラーで抜けたときも録画を止める
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch (_) {}
    try {
      src.stop();
    } catch (_) {}
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch (_) {}
    });
    await audioCtx.close().catch(() => {});
  }
  emitPhase(onPhase, '[書き出し] 録画 完了');

  const outBlob = new Blob(chunks, { type: mimeType });
  // v7.0.8: same sub-milestone name as the WebCodecs join — this
  // path has no muxer finalize, assembly is its only join step.
  emitPhase(onPhase, `[書き出し] 結合 組み立て 完了 (${(outBlob.size / (1024 * 1024)).toFixed(1)} MB)`);
  return outBlob;
}

// v7.0.9: lazily-restored video assets must be extracted before the
// (synchronous) export render loop and the audio mix read them —
// otherwise the renderer would skip their frames and the mix would
// miss their embedded audio. Collect every pending video used by a
// clip (or a clip swap) overlapping the export range and extract
// them all up front. Extraction failures resolve to null inside
// ensureVideoFrames; the render then skips that clip exactly like a
// failed decode does today.
async function ensureExportVideoFrames(clips, deckMap, rangeStart, rangeEnd, onProgress, ranges = null, onPhase = null, onVideosMissing = null) {
  const pending = new Map();
  const consider = (asset) => {
    if (isVideoFramesPending(asset)) pending.set(asset.id, asset);
  };
  // v7.0.22: in multi-range mode a clip counts when it overlaps ANY
  // of the ranges (there is no single [rangeStart, rangeEnd) span).
  const rangeList = Array.isArray(ranges) && ranges.length > 0 ? buildRangeTimeline(ranges).ranges : null;
  for (const clip of clips || []) {
    if (!clip) continue;
    if (rangeList) {
      if (!rangeList.some((r) => clip.endTime > r.start && clip.startTime < r.end)) continue;
    } else if (clip.endTime <= rangeStart || clip.startTime >= rangeEnd) continue;
    consider(deckMap?.[clip.assetId]);
    if (Array.isArray(clip.assetSwaps)) {
      for (const swap of clip.assetSwaps) consider(deckMap?.[swap?.assetId]);
    }
  }
  if (pending.size === 0) return;
  // v7.0.25: phase lines bracket the extraction. On device this step
  // really decodes videos (restored sessions keep their frames lazy),
  // and until now a death here left the record at [書き出し] 開始 —
  // indistinguishable from a death in the audio decode that follows.
  emitPhase(onPhase, `[書き出し] 動画展開 開始 (${pending.size}件)`);
  // v7.0.11: per-item progress. Extraction runs 2 at a time (audio.js
  // queue), so a many-video export spends the sum/2 here; a single
  // static message for that whole span looks frozen.
  let done = 0;
  onProgress?.(0.01, `動画素材を展開中 (${done}/${pending.size}件)...`);
  // v7.0.10: priority lane — export must not queue behind background
  // deck-card thumbnail extractions (audio.js extraction queue).
  await Promise.all(
    [...pending.values()].map((a) =>
      ensureVideoFrames(a, { priority: true, retry: true }).then((result) => {
        done++;
        onProgress?.(0.01, `動画素材を展開中 (${done}/${pending.size}件)...`);
        return result;
      })
    )
  );
  emitPhase(onPhase, `[書き出し] 動画展開 完了 (${pending.size}件)`);
  // v8.2.1: 読めなかった動画は描かれない。黙って抜けた動画にならないよう、
  // 名前を呼び出し側へ返して完了の表示に添える。
  const missing = [...pending.values()].filter((a) => isVideoFramesPending(a));
  if (missing.length > 0) {
    emitPhase(
      onPhase,
      `[書き出し] 読めない動画を除いて続行: ${missing.map((a) => `${a.name}（${a._videoLoad?.message || '理由不明'}）`).join(', ')}`
    );
    onVideosMissing?.(missing.map((a) => a.name || a.id));
  }
}

export async function exportCanvasVideo({
  audioData,
  clips,
  deckMap,
  mutedLanes,
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  fileNameSuffix = '',
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  fps = EXPORT_FPS,
  videoBitsPerSecond = 6_000_000,
  sizeLimitEnabled = true,
  targetSizeMb = 50,
  exportResolution = 'auto', // 'auto' | '720p' (720x1280) | '540p' (540x960) | '360p' (360x640)
  startTime = 0,
  endTime = null,
  ranges = null, // v7.0.22: 使用箇所だけの書き出し（絶対時刻の範囲リストを連結）
  aiDebugMode = false,
  aiDebugFps = 12,
  aiDebugQuality = 'high',
  aiTextOnly = false,
  exportEngine = 'auto', // 'auto' (WebCodecs fast offline) | 'realtime' (MediaRecorder)
  bpm = 128,
  beatOffset = 0,
  effectSets = null, // v8.1.7: プロジェクト定義エフェクトセット
  introOutroConfig = null,
  vocalTrack = null,
  vocalMixConfig = null,
  bgmVocalCancel = false,
  bgmVolume = 1,
  proExport = null, // v6.19.0: プロ書き出し詳細設定
  onVideosMissing = null, // v8.2.1: 読めずに写らなかった動画の名前
  onProgress,
  onPhase = null, // v7.0.6: [書き出し] センチネル行の受け口
  signal,
  benchmark = null, // v6.18.18: { parallel: 'auto' | 'off', label } 書き出しベンチマーク
  audioCacheBridge = null, // v7.0.29: AAC キャッシュ (app が標準書き出しでのみ渡す)
  aiStateMark = null, // v8.1.10: AI確認用動画に焼き込む状態の印（aiStateMark.js の buildAiStateMark）
}) {
  const tStartWall = performance.now();
  const fullDur = Math.max(0.1, audioData.duration);
  const rangeStart = Math.max(0, Math.min(fullDur - 0.1, Number(startTime) || 0));
  const rawEnd = endTime === null || endTime === undefined ? fullDur : Number(endTime);
  const rangeEnd = Math.max(rangeStart + 0.1, Math.min(fullDur, rawEnd || fullDur));
  // v7.0.22: multi-range mode (usage-only video). The output is the
  // concatenation of `ranges`; intro/outro cards do not apply, and
  // the MediaRecorder fallback cannot express a concatenation, so
  // this mode is WebCodecs-only (enforced below).
  const rangeTimeline = Array.isArray(ranges) && ranges.length > 0 ? buildRangeTimeline(ranges) : null;
  if (rangeTimeline && rangeTimeline.totalDur < 0.1) {
    throw new Error('書き出す使用箇所の合計が短すぎます（0.1秒以上が必要です）');
  }
  const exportDur = rangeTimeline ? rangeTimeline.totalDur : rangeEnd - rangeStart;
  const isSubRange = rangeTimeline ? true : rangeStart > 0.01 || rangeEnd < fullDur - 0.01;
  const introDur = !rangeTimeline && !aiDebugMode && introOutroConfig?.intro?.enabled ? Math.max(1, Number(introOutroConfig.intro.duration) || 4) : 0;
  const outroDur = !rangeTimeline && !aiDebugMode && introOutroConfig?.outro?.enabled ? Math.max(1, Number(introOutroConfig.outro.duration) || 8) : 0;
  const totalExportDur = introDur + exportDur + outroDur;

  // v6.18.26: ベンチマークは条件をそろえるため常に固定 6Mbps（目標サイズを短い範囲に当てはめると
  // ビットレートが上限まで上がり、回によって条件が変わるため）
  const usePro = Boolean(proExport) && !aiDebugMode && !benchmark;
  const proOpts = usePro
    ? normalizeProExportOptions(proExport)
    : {
        container: 'mp4',
        videoCodec: 'avc',
        h264Profile: 'auto',
        bitrateMode: 'variable',
        keyFrameIntervalSec: 2,
        hardwareAcceleration: 'no-preference',
        audioCodec: 'aac',
        audioBitrate: null,
        audioSampleRate: 48000,
        audioChannels: 2,
      };
  const BENCH_BITRATE = 6_000_000;
  const plan = computeExportPlan({
    durationSec: totalExportDur,
    sizeLimitEnabled: benchmark ? false : sizeLimitEnabled,
    targetSizeMb,
    fixedBitrate: benchmark ? BENCH_BITRATE : videoBitsPerSecond,
    exportResolution,
    fps: benchmark?.fps > 0 ? Number(benchmark.fps) : fps, // v6.18.31: AIの計測レシピで fps を指定できる
    audioBitrateOverride: usePro ? (proOpts.audioCodec === 'none' ? 0 : proOpts.audioBitrate) : null,
    aiDebugMode,
    aiDebugFps,
    aiDebugQuality,
  });

  const { outWidth, outHeight, targetFps, videoBitrate: outBitrate, audioBitrate } = plan;

  const offCanvas = document.createElement('canvas');
  offCanvas.width = outWidth;
  offCanvas.height = outHeight;
  offCanvas.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(offCanvas);

  const offCtx = offCanvas.getContext('2d', { alpha: false });

  // v8.1.10: AI確認用はステージを別キャンバスへ本番と同じ寸法で描き、
  // 出力キャンバスの上下の帯の間（y = hudBands.top）へ等倍で貼る。
  // 帯は外付けなので絵に重ならない。通常の書き出しは従来どおり offCanvas へ直接描く。
  const aiHudBands = aiDebugMode && plan.hudBands ? plan.hudBands : null;
  const aiStage = aiHudBands
    ? createAiStageSurface(plan.stageOutWidth, plan.stageOutHeight)
    : { canvas: offCanvas, ctx: offCtx, width: outWidth, height: outHeight };

  let wakeLock = null;
  const acquireWakeLock = async () => {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock?.request) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (_) {}
  };
  await acquireWakeLock();
  // v6.18.13: 画面が裏に回ると画面ロック防止は自動で外れるので、戻ってきたら取り直す
  const onWakeVis = () => {
    if (document.visibilityState === 'visible' && (!wakeLock || wakeLock.released)) acquireWakeLock();
  };
  document.addEventListener('visibilitychange', onWakeVis);

  // v6.18.15: 本編フレームの時刻と音量（並列描画のワーカーにも同じ値を渡す）
  const stageInputsAt = (outRelT) => {
    const absT = rangeTimeline
      ? rangeTimeline.mapOutToAbs(Math.max(0, outRelT - introDur))
      : Math.min(fullDur, rangeStart + Math.max(0, outRelT - introDur));
    const energy = getAudioEnergyAtTime(audioData, absT);
    let vocalEnergy = null;
    if (vocalTrack?.audioBuffer) {
      const vStart = (Number(vocalTrack.startOffsetSec) || 0) + (Number(vocalMixConfig?.latencyMs) || 0) / 1000;
      const vRel = absT - vStart;
      if (vRel >= 0 && vRel < vocalTrack.audioBuffer.duration) {
        const sr = vocalTrack.audioBuffer.sampleRate || 48000;
        const ch0 = vocalTrack.audioBuffer.getChannelData(0);
        const center = Math.floor(vRel * sr);
        const win = Math.min(1024, ch0.length);
        const s0 = Math.max(0, Math.min(ch0.length - win, center - Math.floor(win / 2)));
        let sumSq = 0;
        for (let k = 0; k < win; k++) {
          const v = ch0[s0 + k];
          sumSq += v * v;
        }
        vocalEnergy = Math.min(1, Math.sqrt(sumSq / Math.max(1, win)) * 3.8);
      } else {
        vocalEnergy = 0;
      }
    }
    return { absT, energy, vocalEnergy };
  };

  const exportSession = createExportRenderSession(clips);
  const renderAt = (outRelT, { fastMode = false, textOnly = false } = {}) => {
    if (introDur > 0 && outRelT < introDur) {
      renderCardSlideFrame({
        ctx: offCtx,
        width: outWidth,
        height: outHeight,
        cardConfig: introOutroConfig.intro,
        themeId: introOutroConfig.theme || 'cinema',
        progress: Math.max(0, Math.min(1, outRelT / introDur)),
        kind: 'intro',
      });
      return offCanvas;
    }
    if (outroDur > 0 && outRelT >= introDur + exportDur) {
      const oRel = outRelT - (introDur + exportDur);
      renderCardSlideFrame({
        ctx: offCtx,
        width: outWidth,
        height: outHeight,
        cardConfig: introOutroConfig.outro,
        themeId: introOutroConfig.theme || 'cinema',
        progress: Math.max(0, Math.min(1, oRel / outroDur)),
        kind: 'outro',
      });
      return offCanvas;
    }
    const { absT, energy, vocalEnergy } = stageInputsAt(outRelT);
    renderStageFrame({
      exportSession,
      ctx: aiStage.ctx,
      width: aiStage.width,
      height: aiStage.height,
      currentTime: absT,
      clips,
      deckMap,
      mutedLanes,
      soloLanes,
      soloGroupIds,
      selectedClipId: null,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel: energy,
      vocalAudioLevel: vocalEnergy,
      isExport: true,
      bpm, // v8.1.6: beatMod 用
      beatOffset, // v8.1.6: beatMod 用
      effectSets, // v8.1.7: エフェクトセット
      ...(benchmark?.shadow ? { shadowQuality: benchmark.shadow } : {}), // v6.18.29: ベンチマークの影比較
      
      fastMode,
      textOnly,
    });

    if (aiDebugMode) {
      if (aiHudBands) offCtx.drawImage(aiStage.canvas, 0, aiHudBands.top);
      renderAiDebugHud({
        ctx: offCtx,
        width: outWidth,
        height: outHeight,
        currentTime: absT,
        duration: fullDur,
        clips,
        deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        bpm,
        beatOffset,
        audioData,
        audioLevel: energy,
        textOnly,
        bands: aiHudBands,
        stateMark: aiStateMark,
      });
    }
    return offCanvas;
  };

  let blob = null;
  let usedEngine = 'WebCodecs高速';
  let fallbackReason = ''; // v6.18.19: 互換方式に切り替えた理由
  // v6.18.18: ベンチマーク（実時刻・経過・速度の焼き込みと、最後の結果カード）
  let benchStats = null;
  // v6.18.29: ベンチマークでぼかし方式を比べる（ネイティブの blur が無い環境だけ意味がある）
  const prevForceBlur = globalThis.__VST_FORCE_BLUR;
  if (benchmark?.blur) globalThis.__VST_FORCE_BLUR = benchmark.blur;
  // v6.18.30（実験）: 影の作業キャンバスを CPU 描画にして比べる
  const prevShadowCpu = globalThis.__VST_SHADOW_CPU;
  if (benchmark?.shadowCpu === true || benchmark?.shadowCpu === false) globalThis.__VST_SHADOW_CPU = benchmark.shadowCpu;
  const BLUR_LABEL = { native: 'キャンバス標準', canvas2d: 'キャンバス重ね描き', webgl: 'WebGL', none: 'ぼかし無し（非対応）' };
  const benchBlurBackend = benchmark
    ? benchmark.shadow === 'off'
      ? '（影なし）'
      : BLUR_LABEL[
          shadowBlurBackend(() => (typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1))) === 'native'
            ? 'native'
            : benchmark.blur || 'canvas2d'
        ] || '?'
    : '';
  const benchModeLabel = (workers) =>
    `${benchmark?.parallel === 'off' ? '並列なし' : workers ? `並列×${workers}` : '並列なし（この端末では使わない）'}${
      benchmark?.shadow === 'off' ? '・影なし' : benchmark?.shadow === 'lite' ? '・影を軽量' : ''
    }${benchmark?.shadowCpu === true ? '・影をCPUで' : benchmark?.shadowCpu === false ? '・影をGPUで' : ''}${benchmark?.blur === 'webgl' ? '・ぼかしWebGL' : ''}`;
  const decorateBenchFrame = (src, i, info) => {
    if (src !== offCanvas) offCtx.drawImage(src, 0, 0, outWidth, outHeight);
    drawBenchOverlay(offCtx, outWidth, outHeight, {
      mode: benchModeLabel(info.workers),
      wallClock: new Date(),
      elapsedSec: info.elapsedSec,
      done: info.done,
      total: info.total,
      fps: info.fps,
    });
    return offCanvas;
  };
  // 結果カードは「歌ってみた」のアウトロと同じカード描画（テーマも同じ）を使う
  const renderBenchCard = (st, progress) => {
    const score = computeBenchScore(st);
    const mode = benchModeLabel(st.workers);
    renderCardSlideFrame({
      ctx: offCtx,
      width: outWidth,
      height: outHeight,
      cardConfig: {
        heading: 'VERMILION STUDIO  BENCHMARK',
        singerName: `SCORE ${score}`,
        subCredit: `${mode} ／ ${st.fps.toFixed(2)} フレーム/秒`,
      },
      themeId: introOutroConfig?.theme || 'cinema',
      // 最初のフェードインは省き、最後だけフェードアウト
      progress: 0.08 + Math.max(0, Math.min(1, progress)) * 0.92,
      kind: 'outro',
    });
    drawBenchCardDetails(offCtx, outWidth, outHeight, {
      ...st,
      appVersion: APP_VERSION,
      shadowBlur: benchBlurBackend,
      videoBitrate: outBitrate,
      label: benchmark?.label || '',
      alpha: progress > 0.92 ? Math.max(0, (1 - progress) / 0.08) : 1,
    });
    return offCanvas;
  };

  // v6.18.15: フレーム描画の並列化（ワーカー）
  let parallelWorkers = 0;
  const createParallel = async (totalFrames) => {
    const r = await createParallelFrameRenderer({
      clips,
      deckMap,
      mutedLanes,
      soloLanes,
      soloGroupIds,
      bgConfig,
      width: outWidth,
      height: outHeight,
      // v8.1.0: ワーカー別レルムへ論理ステージ寸法を渡す。
      stageWidth: getStageSize().width,
      stageHeight: getStageSize().height,
      // v8.1.6: beatMod 用の拍コンテキストもワーカーへ渡す。
      bpm,
      beatOffset,
      effectSets,
      totalFrames,
      frameInput: (i) => {
        const outRelT = Math.min(totalExportDur, i / targetFps);
        if (introDur > 0 && outRelT < introDur) return null;
        if (outroDur > 0 && outRelT >= introDur + exportDur) return null;
        const { absT, energy, vocalEnergy } = stageInputsAt(outRelT);
        return { t: absT, energy, vocal: vocalEnergy };
      },
      renderOnMain: (i) => renderAt(Math.min(totalExportDur, i / targetFps)),
      onStatus: (msg) => onProgress?.(0.08, msg),
    });
    parallelWorkers = r ? r.workers : 0;
    return r;
  };
  // v6.18.14: 途中保存（ページが再読み込みされても、同じ内容・設定ならその続きから書き出す）
  const resumeStore =
    exportEngine !== 'realtime' && !benchmark // ベンチマークは毎回最初から測る
      ? createExportResumeStore(
          computeExportFingerprint({
            clips,
            deckMap,
            audioData,
            vocalTrack,
            params: {
              mutedLanes, soloLanes, soloGroupIds, bgConfig, rangeStart, rangeEnd, introDur, outroDur,
              ranges: rangeTimeline ? rangeTimeline.ranges : null,
              outWidth, outHeight, targetFps, outBitrate, audioBitrate,
              container: proOpts.container, videoCodec: proOpts.videoCodec, h264Profile: proOpts.h264Profile,
              bitrateMode: proOpts.bitrateMode, keyFrameIntervalSec: proOpts.keyFrameIntervalSec,
              hardwareAcceleration: proOpts.hardwareAcceleration, audioCodec: proOpts.audioCodec,
              audioSampleRate: proOpts.audioSampleRate, audioChannels: proOpts.audioChannels,
              aiDebugMode, aiTextOnly, bpm, beatOffset, introOutroConfig, vocalMixConfig, bgmVocalCancel, bgmVolume,
              ...(aiDebugMode ? { aiStateMark } : {}), // v8.1.10: 印が違えば途中保存も別物
            },
          })
        )
      : null;

  // v7.0.6: the start line carries the export's shape (resolution /
  // fps / duration / frame count) so a session record alone states
  // the conditions of a death — the v7.0.5 crash left neither the
  // settings nor the phase behind. The decode mode line follows
  // from the audio render (全体デコード / 区間方式 / 単一バッファ).
  emitPhase(
    onPhase,
    `[書き出し] 開始 (${outWidth}x${outHeight}, ${targetFps}fps, ${totalExportDur.toFixed(1)}秒, ${Math.max(1, Math.ceil(totalExportDur * targetFps))}f)`
  );
  // v7.0.9: extract lazily-restored videos before any phase reads them.
  await ensureExportVideoFrames(clips, deckMap, rangeStart, rangeEnd, onProgress, rangeTimeline ? rangeTimeline.ranges : null, onPhase, onVideosMissing);
  try {
    if (exportEngine !== 'realtime' || benchmark) {
      try {
        blob = await exportWithWebCodecs({
          audioData,
          clips,
          deckMap,
          mutedLanes,
          soloLanes,
          soloGroupIds,
          rangeStart,
          ranges: rangeTimeline ? rangeTimeline.ranges : null,
          exportDur,
          totalExportDur,
          introDur,
          outroDur,
          bgmVolume,
          bgmVocalCancel,
          vocalTrack,
          vocalMixConfig,
          fullDur,
          targetFps,
          outWidth,
          outHeight,
          outBitrate,
          audioBitrate,
          container: proOpts.container,
          videoCodec: proOpts.videoCodec,
          h264Profile: proOpts.h264Profile,
          bitrateMode: proOpts.bitrateMode,
          keyFrameIntervalSec: proOpts.keyFrameIntervalSec,
          hardwareAcceleration: proOpts.hardwareAcceleration,
          audioCodec: proOpts.audioCodec,
          audioSampleRate: proOpts.audioSampleRate,
          audioChannels: proOpts.audioChannels,
          aiDebugMode,
          aiTextOnly,
          renderAt,
          onProgress,
          onPhase,
          signal,
          resumeStore,
          createParallel: benchmark?.parallel === 'off' ? null : createParallel,
          decorateFrame: benchmark ? decorateBenchFrame : null,
          benchCard: benchmark ? { seconds: 3, render: renderBenchCard } : null,
          onBenchStats: benchmark ? (st) => (benchStats = st) : null,
          audioCacheBridge,
        });
        if (parallelWorkers) usedEngine = `WebCodecs高速（並列×${parallelWorkers}）`;
      } catch (wcErr) {
        if (wcErr?.name === 'AbortError' || signal?.aborted) throw wcErr;
        console.warn('[VERMILION] WebCodecs unavailable or failed, falling back to MediaRecorder:', wcErr);
        fallbackReason = String(wcErr?.message || wcErr || '不明なエラー');
        // v7.0.25: record the engine switch in the session record.
        // The realtime fallback renders at wall-clock speed with a
        // completely different memory profile; if the tab died
        // during it, the record previously showed only the fast
        // path's phase lines and the switch itself was invisible.
        emitPhase(onPhase, `[書き出し] 高速方式に失敗し互換方式へ (${fallbackReason})`);
        // v6.18.19: ベンチマークは高速方式を測るためのものなので、互換方式に切り替えず理由を出す
        if (benchmark) throw new Error(`高速方式（WebCodecs）で書き出せませんでした：${fallbackReason}`);
        // v7.0.22: 使用箇所の連結は互換方式（実時間・単一範囲）では
        // 表現できないため、理由を出して止める（黙って別物を出さない）。
        if (rangeTimeline) throw new Error(`使用箇所だけの動画は高速方式（WebCodecs）でのみ書き出せます：${fallbackReason}`);
        blob = null;
      }
    }

    if (!blob && rangeTimeline) {
      // v7.0.22: exportEngine='realtime' was requested explicitly —
      // the realtime engine renders one contiguous range only.
      throw new Error('使用箇所だけの動画は高速方式（WebCodecs）でのみ書き出せます（書き出し方式を「自動」または「高速」にしてください）');
    }

    if (!blob) {
      usedEngine = '互換リアルタイム';
      blob = await exportWithMediaRecorder({
        audioData,
        clips,
        deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        offCanvas,
        rangeStart,
        exportDur,
        totalExportDur,
        introDur,
        outroDur,
        bgmVolume,
        bgmVocalCancel,
        vocalTrack,
        vocalMixConfig,
        targetFps,
        outBitrate,
        audioBitrate,
        container: proOpts.container,
        videoCodec: proOpts.videoCodec,
        audioCodec: proOpts.audioCodec,
        audioSampleRate: proOpts.audioSampleRate,
        audioChannels: proOpts.audioChannels,
        aiDebugMode,
        aiTextOnly,
        renderAt,
        onProgress,
        onPhase,
        signal,
      });
    }
  } catch (err) {
    // ユーザーが中止したときは途中保存も消す（エラー・再読み込みのときは残して次回に再開）
    if (err?.name === 'AbortError' || signal?.aborted) await resumeStore?.clear();
    else await resumeStore?.flush();
    throw err;
  } finally {
    if (benchmark?.blur) globalThis.__VST_FORCE_BLUR = prevForceBlur;
    if (benchmark?.shadowCpu === true || benchmark?.shadowCpu === false) {
      if (prevShadowCpu === undefined) delete globalThis.__VST_SHADOW_CPU;
      else globalThis.__VST_SHADOW_CPU = prevShadowCpu;
    }
    document.removeEventListener('visibilitychange', onWakeVis);
    if (wakeLock) {
      try {
        await wakeLock.release();
      } catch (_) {}
    }
    if (offCanvas.parentNode) {
      offCanvas.parentNode.removeChild(offCanvas);
    }
  }

  await resumeStore?.clear(); // 書き出し完了：途中保存は不要
  const elapsedSec = (performance.now() - tStartWall) / 1000;
  const mimeType = blob.type || (proOpts.container === 'mkv' ? 'video/x-matroska' : proOpts.container === 'webm' ? 'video/webm' : 'video/mp4');
  const ext = mimeType.includes('matroska') ? 'mkv' : mimeType.includes('webm') ? 'webm' : 'mp4';
  const rangeTag = rangeTimeline ? '' : isSubRange ? `_${rangeStart.toFixed(1)}s-${rangeEnd.toFixed(1)}s` : '';
  // v8.1.10: AI確認用動画のファイル名にも状態ハッシュを入れる（vermilion_ai_sync_st-1a2b3c4d.mp4）
  const prefix = aiDebugMode
    ? `vermilion_ai_sync${isAiStateMarkLike(aiStateMark) ? `_st-${aiStateMark.hash}` : ''}`
    : 'vermilion_edit';
  // v7.0.8: bracket the save preparation (object URL + File) with
  // its own sub-milestones — the last un-instrumented step of the
  // export, and the one the caller's download / share hand-off
  // starts from.
  emitPhase(onPhase, '[書き出し] 保存 開始');
  const url = URL.createObjectURL(blob);
  const safeSuffix = fileNameSuffix ? `_${String(fileNameSuffix).replace(/[\\/:*?"<>|\s]+/g, '_')}` : '';
  const file = new File([blob], `${prefix}${safeSuffix}${rangeTag}.${ext}`, { type: mimeType });
  emitPhase(onPhase, `[書き出し] 保存 完了 (${(file.size / (1024 * 1024)).toFixed(1)} MB)`);

  const bench = benchStats
    ? {
        ...benchStats,
        mode: benchModeLabel(benchStats.workers),
        score: computeBenchScore(benchStats),
        engine: usedEngine,
        totalSec: elapsedSec,
        // v6.18.25: 結果だけを見ても条件が分かるように
        appVersion: APP_VERSION,
        videoBitrate: outBitrate,
        audioBitrate,
        shadowBlur: benchBlurBackend,
      }
    : null;
  const proTag = usePro
    ? ` [${proOpts.container.toUpperCase()}/${proOpts.videoCodec.toUpperCase()}/${proOpts.audioCodec === 'none' ? '無音' : proOpts.audioCodec.toUpperCase()}]`
    : '';
  emitPhase(onPhase, `[書き出し] 完了 (${(file.size / (1024 * 1024)).toFixed(1)} MB)`);
  return { url, file, engine: fallbackReason ? `${usedEngine}${proTag}（高速方式が失敗：${fallbackReason}）` : `${usedEngine}${proTag}`, elapsedSec, bench };
}

// ---------------------------------------------------------------------------
// v6.18.18: 書き出しベンチマーク
// ---------------------------------------------------------------------------
/** スコア＝1秒あたりに書き出せたフレーム数 × 画素数の係数（1280×720＝1）× 100 */
export function computeBenchScore(st) {
  if (!st || !(st.fps > 0)) return 0;
  return Math.round(st.fps * ((st.width * st.height) / (1280 * 720)) * 100);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function drawBenchOverlay(ctx, W, H, { mode, wallClock, elapsedSec, done, total, fps }) {
  const fs = Math.max(11, Math.round(Math.min(W, H) * 0.032));
  const lines = [
    `BENCH  ${mode}`,
    `実時刻 ${pad2(wallClock.getHours())}:${pad2(wallClock.getMinutes())}:${pad2(wallClock.getSeconds())}.${String(wallClock.getMilliseconds()).padStart(3, '0')}`,
    `経過 ${elapsedSec.toFixed(3)}s  ${done}/${total}f`,
    `速度 ${fps.toFixed(2)} f/s`,
  ];
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.font = `bold ${fs}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textBaseline = 'top';
  let bw = 0;
  for (const l of lines) bw = Math.max(bw, ctx.measureText(l).width);
  const pad = Math.round(fs * 0.5);
  const lh = Math.round(fs * 1.3);
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillRect(pad, pad, bw + pad * 2, lh * lines.length + pad * 1.4);
  lines.forEach((l, k) => {
    ctx.fillStyle = k === 0 ? '#fbbf24' : '#f4f4f5';
    ctx.fillText(l, pad * 2, pad * 1.7 + k * lh);
  });
  ctx.restore();
}

function drawBenchCardDetails(ctx, W, H, st) {
  // カード（720×1280基準のステージ座標）の区切り線の下に、計測の詳細を並べる
  const sx = W / 720;
  const sy = H / 1280;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || '?' : '?';
  const lines = [
    st.label,
    `${st.frames}フレームを ${st.renderSec.toFixed(2)}秒で描画・圧縮`,
    `${st.width}×${st.height} ／ ${st.targetFps}fps ／ ${(st.videoBitrate / 1e6).toFixed(1)}Mbps ／ CPUコア ${cores}`,
    `v${st.appVersion} ／ 影のぼかし: ${st.shadowBlur} ／ ${st.encodeStrategy || ''}`,
    st.pausedSec > 0.05 || st.recoveries ? `一時停止 ${st.pausedSec.toFixed(1)}秒（計測から除外）／ 再起動 ${st.recoveries}回` : '',
    'スコア＝1秒あたりのフレーム数 × 画素数(720p＝1) × 100',
  ].filter(Boolean);
  ctx.save();
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.globalAlpha = Math.max(0, Math.min(1, st.alpha ?? 1));
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let y = 616;
  lines.forEach((l, k) => {
    const last = k === lines.length - 1;
    ctx.font = `${last ? 400 : 600} ${last ? 15 : 21}px "Hiragino Sans", "Noto Sans JP", sans-serif`;
    ctx.fillStyle = last ? 'rgba(212,212,216,0.7)' : 'rgba(244,244,245,0.92)';
    if (last) y += 16;
    ctx.fillText(l, 360, y, 660);
    y += last ? 22 : 34;
  });
  ctx.restore();
}



/**
 * v5.0.0: アニメーション画像（GIF / APNG / Animated WebP）書き出しプラン計算
 */
export function computeAnimatedImagePlan({
  format = 'gif',
  durationSec = 5,
  resolution = '360p',
  fps = 12,
  gifColors = 256,
  gifDither = true,
  webpQuality = 80,
  transparentBg = false,
  stageSize = null,
} = {}) {
  const fmtRaw = String(format || 'gif').toLowerCase();
  const safeFormat = fmtRaw === 'apng' || fmtRaw === 'png' ? 'apng' : fmtRaw === 'webp' ? 'webp' : 'gif';
  const dur = Math.max(0.1, Number(durationSec) || 0.1);
  const targetFps = Math.max(2, Math.min(30, Math.round(Number(fps) || 12)));

  // v8.1.0: 解像度はステージに対する倍率 (既定ステージでは従来値と一致)。
  const stage = normalizeStageSize(stageSize) || getStageSize();
  const resFactors = { '180p': 0.25, '270p': 0.375, '360p': 0.5, '480p': 2 / 3, '720p': 1 };
  const resKey = String(resolution || '360p').toLowerCase();
  const chosen = stageOutDims(stage, resFactors[resKey] ?? resFactors['360p']);
  const totalFrames = Math.max(1, Math.ceil(dur * targetFps));
  const pixels = chosen.outWidth * chosen.outHeight;

  let bpp = 0.22;
  if (safeFormat === 'gif') {
    const colorFactor = Number(gifColors) <= 64 ? 0.65 : Number(gifColors) <= 128 ? 0.82 : 1.0;
    const ditherFactor = gifDither ? 1.25 : 0.82;
    bpp = 0.24 * colorFactor * ditherFactor;
  } else if (safeFormat === 'apng') {
    bpp = transparentBg ? 0.42 : 0.52;
  } else if (safeFormat === 'webp') {
    const q = Math.max(30, Math.min(100, Number(webpQuality) || 80));
    bpp = 0.06 + ((q - 30) / 70) * 0.14;
  }

  const estimatedBytes = pixels * bpp * totalFrames;
  const estimatedMb = estimatedBytes / (1024 * 1024);
  const heavyWarning = totalFrames > 240 || estimatedMb > 35;

  return {
    format: safeFormat,
    outWidth: chosen.outWidth,
    outHeight: chosen.outHeight,
    resolutionLabel: `${chosen.outWidth}×${chosen.outHeight}`,
    targetFps,
    totalFrames,
    estimatedMb,
    heavyWarning,
  };
}

/**
 * v5.0.0: タイムライン区間またはフル尺をアニメーション画像（GIF / APNG / Animated WebP）として書き出す。
 */
export async function exportCanvasAnimatedImage({
  audioData,
  clips,
  deckMap,
  mutedLanes,
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  fileNameSuffix = '',
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  format = 'gif',
  resolution = '360p',
  fps = 12,
  loopCount = 0,
  gifColors = 256,
  gifDither = true,
  webpQuality = 80,
  transparentBg = false,
  startTime = 0,
  endTime = null,
  aiDebugMode = false,
  aiTextOnly = false,
  bpm = 128,
  beatOffset = 0,
  effectSets = null, // v8.1.7: プロジェクト定義エフェクトセット
  introOutroConfig = null,
  onVideosMissing = null,
  onProgress,
  signal,
  aiStateMark = null, // v8.1.10: AI確認用の状態の印
}) {
  const tStartWall = performance.now();
  const fullDur = Math.max(0.1, Number(audioData?.duration) || 10);
  const rangeStart = Math.max(0, Math.min(fullDur - 0.1, Number(startTime) || 0));
  const rawEnd = endTime === null || endTime === undefined ? fullDur : Number(endTime);
  const rangeEnd = Math.max(rangeStart + 0.1, Math.min(fullDur, rawEnd || fullDur));
  const exportDur = rangeEnd - rangeStart;
  const isSubRange = rangeStart > 0.01 || rangeEnd < fullDur - 0.01;
  const introDur = !aiDebugMode && introOutroConfig?.intro?.enabled ? Math.max(1, Number(introOutroConfig.intro.duration) || 4) : 0;
  const outroDur = !aiDebugMode && introOutroConfig?.outro?.enabled ? Math.max(1, Number(introOutroConfig.outro.duration) || 8) : 0;
  const totalExportDur = introDur + exportDur + outroDur;

  const plan = computeAnimatedImagePlan({
    format,
    durationSec: totalExportDur,
    resolution,
    fps,
    gifColors,
    gifDither,
    webpQuality,
    transparentBg,
  });

  const { format: safeFormat, targetFps, totalFrames } = plan;
  // v8.1.10: AI確認用は上下の帯をステージの外に足す（動画の書き出しと同じ帯）。
  const animHudBands = aiDebugMode ? computeAiHudBands(plan.outWidth, getStageSize().width) : null;
  const outWidth = plan.outWidth;
  const outHeight = animHudBands ? plan.outHeight + animHudBands.top + animHudBands.bottom : plan.outHeight;

  // v7.0.9: extract lazily-restored videos before the frame loop.
  await ensureExportVideoFrames(clips, deckMap, rangeStart, rangeEnd, onProgress, null, null, onVideosMissing);

  const offCanvas = document.createElement('canvas');
  offCanvas.width = outWidth;
  offCanvas.height = outHeight;
  offCanvas.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(offCanvas);

  const offCtx = offCanvas.getContext('2d', {
    alpha: Boolean(transparentBg),
    willReadFrequently: true,
  });
  const animStage = animHudBands
    ? createAiStageSurface(plan.outWidth, plan.outHeight, transparentBg)
    : { canvas: offCanvas, ctx: offCtx, width: outWidth, height: outHeight };

  let wakeLock = null;
  try {
    if ('wakeLock' in navigator && navigator.wakeLock?.request) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch (_) {}

  const exportSession = createExportRenderSession(clips);
  const renderFrameIndex = (frameIndex) => {
    const outRelT = Math.min(totalExportDur, frameIndex / targetFps);
    if (introDur > 0 && outRelT < introDur) {
      renderCardSlideFrame({
        ctx: offCtx,
        width: outWidth,
        height: outHeight,
        cardConfig: introOutroConfig.intro,
        themeId: introOutroConfig.theme || 'cinema',
        progress: Math.max(0, Math.min(1, outRelT / introDur)),
        kind: 'intro',
      });
      return offCanvas;
    }
    if (outroDur > 0 && outRelT >= introDur + exportDur) {
      const oRel = outRelT - (introDur + exportDur);
      renderCardSlideFrame({
        ctx: offCtx,
        width: outWidth,
        height: outHeight,
        cardConfig: introOutroConfig.outro,
        themeId: introOutroConfig.theme || 'cinema',
        progress: Math.max(0, Math.min(1, oRel / outroDur)),
        kind: 'outro',
      });
      return offCanvas;
    }

    const absT = Math.min(fullDur, rangeStart + Math.max(0, outRelT - introDur));
    const energy = audioData ? getAudioEnergyAtTime(audioData, absT) : 0;
    renderStageFrame({
      exportSession,
      ctx: animStage.ctx,
      width: animStage.width,
      height: animStage.height,
      currentTime: absT,
      clips,
      deckMap,
      mutedLanes,
      soloLanes,
      soloGroupIds,
      selectedClipId: null,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel: energy,
      isExport: true,
      bpm, // v8.1.6: beatMod 用
      beatOffset, // v8.1.6: beatMod 用
      effectSets, // v8.1.7: エフェクトセット
      fastMode: Boolean(aiDebugMode),
      textOnly: Boolean(aiDebugMode && aiTextOnly),
      transparentBg: Boolean(transparentBg),
    });

    if (aiDebugMode) {
      if (animHudBands) {
        offCtx.clearRect(0, animHudBands.top, outWidth, plan.outHeight);
        offCtx.drawImage(animStage.canvas, 0, animHudBands.top);
      }
      renderAiDebugHud({
        ctx: offCtx,
        width: outWidth,
        height: outHeight,
        currentTime: absT,
        duration: fullDur,
        clips,
        deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        bpm,
        beatOffset,
        audioData,
        audioLevel: energy,
        textOnly: Boolean(aiDebugMode && aiTextOnly),
        bands: animHudBands,
        stateMark: aiStateMark,
      });
    }
    return offCanvas;
  };

  let result;
  const loopStartWall = performance.now();
  const fmtUpper = safeFormat.toUpperCase();

  // v6.18.17: 途中保存（ページが再読み込みされても、同じ内容・設定ならその続きから書き出す）
  const ckStore = createCheckpointStore(
    computeExportFingerprint({
      clips,
      deckMap,
      audioData,
      vocalTrack: null,
      params: {
        kind: 'anim', safeFormat, outWidth, outHeight, targetFps, totalFrames, loopCount, gifColors, gifDither, webpQuality,
        transparentBg, bgConfig, mutedLanes, soloLanes, soloGroupIds, rangeStart, rangeEnd, introDur, outroDur,
        introOutroConfig, aiDebugMode, aiTextOnly, bpm, beatOffset,
        ...(aiDebugMode ? { aiStateMark } : {}), // v8.1.10
      },
    })
  );
  let resumedFrom = 0;
  let lastCkWall = performance.now();
  const checkpoint = {
    async restore() {
      const saved = await ckStore.load(totalFrames);
      if (saved) {
        resumedFrom = saved.nextI;
        onProgress?.(0.04 + (saved.nextI / totalFrames) * 0.94, `前回の続き（${saved.nextI}/${totalFrames}f）から再開します`, {
          done: saved.nextI,
          total: totalFrames,
          elapsedSec: 0,
          etaSec: null,
          resumedFrom: saved.nextI,
        });
        return saved;
      }
      await ckStore.begin(totalFrames);
      return null;
    },
    maybeSave(nextI, snapshot) {
      if (!ckStore.enabled || nextI >= totalFrames) return;
      const now = performance.now();
      if (now - lastCkWall < 4000) return; // 4秒ごと
      lastCkWall = now;
      const { segment, state } = snapshot();
      ckStore.save(nextI, segment, state);
    },
  };

  const handleFrameProgress = (frac, doneCount, total) => {
    const elapsed = (performance.now() - loopStartWall) / 1000;
    const doneHere = doneCount - resumedFrom;
    const eta = doneHere > 3 ? Math.max(0, (elapsed / doneHere) * (total - doneCount)) : 0;
    const etaStr = doneHere > 3 ? ` | 残り約${eta.toFixed(0)}s` : '';
    onProgress?.(
      Math.min(0.98, 0.04 + frac * 0.94),
      `${fmtUpper} ${doneCount}/${total}f (${outWidth}×${outHeight} | 経過${elapsed.toFixed(1)}s${etaStr})`,
      { done: doneCount, total, elapsedSec: elapsed, etaSec: doneHere > 3 ? eta : null, resumedFrom: resumedFrom || null }
    );
  };

  try {
    onProgress?.(0.02, `${fmtUpper} レンダリング開始 (0/${totalFrames}f)...`);
    await yieldToUi();

    if (safeFormat === 'gif') {
      result = await encodeAnimatedGif({
        width: outWidth,
        height: outHeight,
        totalFrames,
        fps: targetFps,
        loopCount,
        maxColors: gifColors,
        dither: Boolean(gifDither),
        transparentBg: Boolean(transparentBg),
        renderFrameRgba: (i) => {
          renderFrameIndex(i);
          return offCtx.getImageData(0, 0, outWidth, outHeight).data;
        },
        onProgress: handleFrameProgress,
        signal,
        checkpoint,
      });
    } else if (safeFormat === 'apng') {
      result = await encodeAnimatedPng({
        width: outWidth,
        height: outHeight,
        totalFrames,
        fps: targetFps,
        loopCount,
        transparentBg: Boolean(transparentBg),
        renderFrameCanvas: (i) => {
          renderFrameIndex(i);
          const imgData = offCtx.getImageData(0, 0, outWidth, outHeight);
          return { canvas: offCanvas, rgba: imgData.data };
        },
        onProgress: handleFrameProgress,
        signal,
        checkpoint,
      });
    } else {
      result = await encodeAnimatedWebp({
        width: outWidth,
        height: outHeight,
        totalFrames,
        fps: targetFps,
        loopCount,
        quality: webpQuality,
        transparentBg: Boolean(transparentBg),
        bgHex: bgConfig?.c1 || '#09090b',
        renderFrameCanvas: (i) => {
          renderFrameIndex(i);
          const imageData = offCtx.getImageData(0, 0, outWidth, outHeight);
          return { canvas: offCanvas, rgba: imageData.data, imageData };
        },
        onProgress: handleFrameProgress,
        onStatus: (msg) => onProgress?.(0.03, msg),
        signal,
        checkpoint,
      });
    }
  } catch (err) {
    // 中止したときは途中保存も消す（エラー・再読み込みのときは残して次回に再開）
    if (err?.name === 'AbortError' || signal?.aborted) await ckStore.clear();
    else await ckStore.flush();
    throw err;
  } finally {
    if (wakeLock) {
      try {
        await wakeLock.release();
      } catch (_) {}
    }
    if (offCanvas.parentNode) {
      offCanvas.parentNode.removeChild(offCanvas);
    }
  }
  await ckStore.clear(); // 完了：途中保存は不要

  const elapsedSec = (performance.now() - tStartWall) / 1000;
  const extMap = { gif: 'gif', apng: 'png', webp: 'webp' };
  const mimeMap = { gif: 'image/gif', apng: 'image/png', webp: 'image/webp' };
  const ext = extMap[safeFormat] || 'gif';
  const mimeType = result.blob.type || mimeMap[safeFormat];
  const rangeTag = isSubRange ? `_${rangeStart.toFixed(1)}s-${rangeEnd.toFixed(1)}s` : '';
  const fmtTag = safeFormat === 'apng' ? '_apng' : '';
  const prefix = aiDebugMode
    ? `vermilion_ai_anim${isAiStateMarkLike(aiStateMark) ? `_st-${aiStateMark.hash}` : ''}`
    : 'vermilion_anim';
  const safeSuffix = fileNameSuffix ? `_${String(fileNameSuffix).replace(/[\\/:*?"<>|\s]+/g, '_')}` : '';
  const url = URL.createObjectURL(result.blob);
  const file = new File([result.blob], `${prefix}${safeSuffix}${rangeTag}${fmtTag}.${ext}`, { type: mimeType });

  return {
    url,
    file,
    engine: `${result.engineLabel} (${result.encodedFrames}f)`,
    elapsedSec,
    format: safeFormat,
    frameCount: result.encodedFrames,
    outWidth,
    outHeight,
  };
}
