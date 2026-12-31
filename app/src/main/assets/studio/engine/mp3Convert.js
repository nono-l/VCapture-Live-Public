// VERMILION STUDIO — in-app MP3 conversion of the main audio (v7.0.36).
//
// Why this exists (see vst-decode-investigation): a main track that is
// not MP3 (M4A / WAV / …) can never be auto-segmented — the segmenter
// is an MP3 frame parser — so after every project open / autosave
// restore, the first play runs the legacy path: one full-track
// decodeAudioData behind the 「音源をデコード中...」 notice (a 289 s
// track is ~100 MB of PCM, seconds-to-tens-of-seconds on a phone, and
// it happens EVERY time because decoded PCM is never persisted).
// When a project is opened with such a track, app.js offers a
// one-time conversion: this module re-encodes the track to MP3 in
// the app, replaces the in-session main audio with the result, and
// the normal import-time auto-segmentation takes it from there.
// Nothing here touches saved data — the caller applies the returned
// audioData object to the session, and only a later user save (or
// the regular autosave of the changed state) persists it.
//
// Encoder: lamejs, vendored under ./vendor/lamejs.js (LGPL-3.0,
// stock published build — a one-token patch that enabled the bit
// reservoir in v7.0.36 produced corrupted MP3s and was reverted in
// v7.0.38; see the header of that file, and never re-apply it). It is
// loaded LAZILY via dynamic import() on first use, so
// projects that never convert pay nothing. Encode settings are
// music-grade: stereo/mono as decoded, 256 kbps CBR, sample rate
// preserved (no deliberate down-sampling; rates lamejs cannot encode
// — e.g. 96 kHz — are resampled to 48 kHz first, the only exception).
// At MPEG-2 sample rates (<= 24000 Hz) Layer III itself caps at
// 160 kbps, so LAME clamps the 256 kbps request to the format
// maximum there (64 kbps at MPEG-2.5 rates); the sample rate is
// still the source's.
//
// Encoding runs in chunks of PCM with a macrotask yield between
// chunks, so a 289 s-class track converts without freezing the tab,
// reports progress, and honours an AbortSignal: on cancel the
// partially encoded bytes are dropped and the caller's original
// audioData is exactly as it was (this module never mutates it).

import {
  getMainSegments,
  sniffAudioContainerHead,
  analyzeMp3Blob,
} from './mainSegments.js?ver=8.4.2';
import {
  buildAutoSegmentsFromFile,
  createSegmentedMainAudioData,
  createLazyMainAudioData,
} from './audio.js?ver=8.4.2';

export const MP3_CONVERT_BITRATE_KBPS = 256;

/** Sample rates the vendored lamejs build can encode (MPEG1/2/2.5). */
export const MP3_ENCODABLE_SAMPLE_RATES = [
  48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000,
];

/** PCM samples encoded per chunk before yielding to the event loop. */
export const MP3_ENCODE_CHUNK_SAMPLES = 1152 * 24;

let encoderModulePromise = null;

/** Lazy-load the vendored lamejs module (first conversion only). */
export function loadMp3EncoderModule() {
  if (!encoderModulePromise) {
    encoderModulePromise = import('./vendor/lamejs.js?ver=8.4.2');
  }
  return encoderModulePromise;
}

const CONTAINER_KIND_LABELS = {
  mp4: 'M4A',
  wav: 'WAV',
  flac: 'FLAC',
  ogg: 'Ogg',
  aac: 'AAC',
  webm: 'WebM',
  aiff: 'AIFF',
  mp3: 'MP3',
};

/** Human label for a sniffed container kind ('mp4' -> 'M4A'). */
export function containerKindLabel(kind) {
  return CONTAINER_KIND_LABELS[kind] || '';
}

/**
 * Decide whether a freshly loaded / restored main track should be
 * offered the MP3 conversion: it must be a single (non-segmented)
 * track whose bytes are provably NOT MP3, and the per-project
 * suppression flag must be unset. Format judgement uses the shared
 * container sniffer (the v7.0.28 ruler); when the head matches
 * nothing, the MP3 frame parser itself is the tie-breaker.
 * Returns { candidate: false, reason } or
 * { candidate: true, kind, label }.
 */
export async function detectMp3ConvertCandidate(audioData) {
  if (!audioData) return { candidate: false, reason: 'no-audio' };
  // v8.0.0: MIDI メインは変換対象外 (ベイクで全体バッファ化される)。
  if (audioData.kind === 'midi') return { candidate: false, reason: 'midi' };
  if (audioData.mp3ConvertPromptSuppressed) {
    return { candidate: false, reason: 'suppressed' };
  }
  if (getMainSegments(audioData)) return { candidate: false, reason: 'segmented' };
  const file = audioData.file instanceof Blob ? audioData.file : null;
  if (!file) return { candidate: false, reason: 'no-file' };
  let head = new Uint8Array(0);
  try {
    head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  } catch (_) {}
  const sniff = sniffAudioContainerHead(head);
  if (sniff?.kind === 'mp3') return { candidate: false, reason: 'mp3' };
  if (sniff) {
    return { candidate: true, kind: sniff.kind, label: containerKindLabel(sniff.kind) };
  }
  const analysis = await analyzeMp3Blob(file);
  if (analysis) return { candidate: false, reason: 'mp3' };
  return { candidate: true, kind: 'unknown', label: '' };
}

/**
 * v7.0.37: save-time counterpart of detectMp3ConvertCandidate, used by
 * the manual-save preflight (project ZIP / modular ZIP). A save is
 * worth interrupting BEFORE it starts when the main track would be
 * persisted in a form that can never be segmented — either kept as-is
 * in a non-MP3 container, or re-encoded to AAC (.m4a) by the save
 * pipeline itself. The candidate judgement is exactly the load-time
 * one (same function, same suppression flag); this wrapper only adds
 * the save-outcome prediction, mirroring exportProjectZip's keepAsIs
 * rule (projectArchive.js) with the head-sniffed kind:
 *
 * - willReencodeToM4a: this save would run the AAC re-encode
 *   (compressAudioToAac on, not keepAsIs, decoded buffer in hand).
 * - savedAsM4a: the persisted file is an .m4a either way (the above,
 *   or an MP4-container source that is kept as-is).
 *
 * Returns { candidate: false, reason } or
 * { candidate: true, kind, label, willReencodeToM4a, savedAsM4a }.
 */
export async function detectSaveMp3Preflight(audioData, { compressAudioToAac = true } = {}) {
  const verdict = await detectMp3ConvertCandidate(audioData);
  if (!verdict.candidate) return { candidate: false, reason: verdict.reason };
  const file = audioData.file instanceof Blob ? audioData.file : null;
  const mimeLower = String(file?.type || '').toLowerCase();
  const bytesPerSec = (file?.size || 0) / Math.max(1, Number(audioData.duration) || 1);
  const kind = verdict.kind || 'unknown';
  let keepAsIs;
  if (kind !== 'unknown') {
    keepAsIs =
      !mimeLower.startsWith('video/') &&
      (kind === 'mp3' || kind === 'aac' || (kind === 'mp4' && bytesPerSec <= 48_000));
  } else {
    // Head matched nothing: exportProjectZip falls back to the
    // extension / MIME not looking uncompressed.
    const nameForExt = String(audioData.name || file?.name || '');
    const ext = nameForExt.includes('.') ? nameForExt.split('.').pop().toLowerCase() : '';
    keepAsIs =
      !mimeLower.startsWith('video/') &&
      !['wav', 'wave', 'aif', 'aiff', 'pcm', 'flac', 'bin'].includes(ext) &&
      !/wav|aiff|pcm|flac/.test(mimeLower);
  }
  const willReencodeToM4a =
    Boolean(compressAudioToAac) && !keepAsIs && Boolean(audioData.audioBuffer);
  return {
    candidate: true,
    kind,
    label: verdict.label || '',
    willReencodeToM4a,
    savedAsM4a: willReencodeToM4a || kind === 'mp4',
  };
}

function floatTo16BitPcm(floatChunk) {
  const out = new Int16Array(floatChunk.length);
  for (let i = 0; i < floatChunk.length; i++) {
    const v = Math.max(-1, Math.min(1, floatChunk[i] || 0));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

function abortError() {
  try {
    return new DOMException('変換がキャンセルされました', 'AbortError');
  } catch (_) {
    const err = new Error('変換がキャンセルされました');
    err.name = 'AbortError';
    return err;
  }
}

const yieldToEventLoop = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Encode PCM channel data (Float32Array, values in [-1, 1]) to an
 * MP3 Blob. Pure apart from the encoder itself — the node test suite
 * drives this directly with the vendored encoder and feeds the
 * result through the studio's own segment analysis.
 *
 * - `right === null` encodes mono.
 * - Throws when `sampleRate` is not encodable by lamejs (callers
 *   resample first), and an AbortError when `signal` aborts; on
 *   abort the partial output is discarded with the exception.
 * - `onProgress(ratio)` fires per chunk (0..1).
 * - `_encoderModule` is a test seam: a preloaded lamejs module.
 */
export async function encodePcmToMp3Blob({
  left,
  right = null,
  sampleRate,
  bitRateKbps = MP3_CONVERT_BITRATE_KBPS,
  signal = null,
  onProgress = null,
  _encoderModule = null,
} = {}) {
  if (!left || typeof left.length !== 'number' || left.length === 0) {
    throw new Error('エンコードするPCMがありません');
  }
  if (!MP3_ENCODABLE_SAMPLE_RATES.includes(sampleRate)) {
    throw new Error(`MP3エンコーダが対応していないサンプルレートです: ${sampleRate} Hz`);
  }
  const mod = _encoderModule || (await loadMp3EncoderModule());
  const Mp3Encoder = mod?.Mp3Encoder || mod?.default?.Mp3Encoder;
  if (typeof Mp3Encoder !== 'function') {
    throw new Error('MP3エンコーダの読み込みに失敗しました');
  }
  const channels = right ? 2 : 1;
  const encoder = new Mp3Encoder(channels, sampleRate, bitRateKbps);
  const total = left.length;
  const parts = [];
  for (let i = 0; i < total; i += MP3_ENCODE_CHUNK_SAMPLES) {
    if (signal?.aborted) throw abortError();
    const end = Math.min(total, i + MP3_ENCODE_CHUNK_SAMPLES);
    const left16 = floatTo16BitPcm(left.subarray(i, end));
    const out = right
      ? encoder.encodeBuffer(left16, floatTo16BitPcm(right.subarray(i, end)))
      : encoder.encodeBuffer(left16);
    if (out && out.length > 0) parts.push(new Uint8Array(out));
    if (onProgress) onProgress(end / total);
    if (end < total) await yieldToEventLoop();
  }
  if (signal?.aborted) throw abortError();
  const tail = encoder.flush();
  if (tail && tail.length > 0) parts.push(new Uint8Array(tail));
  if (onProgress) onProgress(1);
  return new Blob(parts, { type: 'audio/mpeg' });
}

/** Resample a decoded buffer to `targetRate` (OfflineAudioContext). */
async function resampleAudioBuffer(buffer, targetRate) {
  const offline = new OfflineAudioContext(
    Math.min(2, Math.max(1, buffer.numberOfChannels)),
    Math.max(1, Math.ceil(buffer.duration * targetRate)),
    targetRate
  );
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

/**
 * Convert a session's main audio to MP3 and build the replacement
 * audioData object (segmented when the MP3 is long enough for the
 * auto-split — the normal case — otherwise a lazy single MP3 file).
 * The input audioData is NEVER mutated; on any failure or abort the
 * caller simply keeps using it.
 *
 * Progress phases via `onPhase('decode' | 'encode')`; encode ratio
 * via `onProgress(0..1)`. Name/duration carry over the way the
 * existing audio-replacement flows do it: same base name with an
 * .mp3 extension, the previous name recorded in previousNames, and
 * the frame-exact MP3 duration becoming the track duration when the
 * auto-split applies.
 */
export async function convertMainAudioToMp3(audioData, { signal = null, onProgress = null, onPhase = null } = {}) {
  const srcBlob = audioData?.file instanceof Blob ? audioData.file : null;
  if (!srcBlob) throw new Error('変換元の音源データがありません');
  if (onPhase) onPhase('decode');
  let buffer = audioData.audioBuffer || null;
  if (!buffer) {
    const actx = new (window.AudioContext || window.webkitAudioContext)();
    try {
      buffer = await actx.decodeAudioData(await srcBlob.arrayBuffer());
    } finally {
      await actx.close().catch(() => {});
    }
  }
  if (signal?.aborted) throw abortError();
  if (!MP3_ENCODABLE_SAMPLE_RATES.includes(buffer.sampleRate)) {
    buffer = await resampleAudioBuffer(buffer, 48000);
  }
  if (onPhase) onPhase('encode');
  const channels = Math.max(1, buffer.numberOfChannels);
  const left = buffer.getChannelData(0);
  // Sources with more than 2 channels keep their first two (main
  // tracks are music: mono/stereo in practice); a mono source stays
  // mono so the MP3 keeps the source's channel count.
  const right = channels >= 2 ? buffer.getChannelData(1) : null;
  const mp3Blob = await encodePcmToMp3Blob({
    left,
    right,
    sampleRate: buffer.sampleRate,
    signal,
    onProgress,
  });
  const baseName = String(audioData.name || 'audio').replace(/\.[^.]+$/, '');
  const mp3Name = `${baseName}.mp3`;
  const mp3File = new File([mp3Blob], mp3Name, { type: 'audio/mpeg' });
  const previousNames = [
    ...(Array.isArray(audioData.previousNames) ? audioData.previousNames : []),
    ...(audioData.name && audioData.name !== mp3Name ? [String(audioData.name)] : []),
  ];
  const autoSeg = await buildAutoSegmentsFromFile(mp3File);
  if (autoSeg) {
    return {
      audioData: createSegmentedMainAudioData({
        segments: autoSeg.segments,
        name: mp3Name,
        previousNames,
        // v7.0.39: the conversion re-slices ONE produced file, so the
        // record is written here — this is what makes converted tracks
        // whole-track eligible without touching the encoder.
        provenance: autoSeg.provenance,
      }),
      file: mp3File,
      segmented: true,
      segmentCount: autoSeg.segments.length,
      durationSec: autoSeg.totalDuration,
      sampleRate: buffer.sampleRate,
      channels: right ? 2 : 1,
    };
  }
  return {
    audioData: createLazyMainAudioData({
      file: mp3File,
      name: mp3Name,
      duration: buffer.duration,
      previousNames,
    }),
    file: mp3File,
    segmented: false,
    segmentCount: 1,
    durationSec: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: right ? 2 : 1,
  };
}
