// ---------------------------------------------------------------------------
// Main-audio segmentation (v6.20.27)
//
// Through v6.20.26 the main track (BGM) was a single file played from a
// single AudioBuffer: playback start ran decodeAudioData() over the WHOLE
// file (ensureMainAudioBuffer). For a very long track that one buffer is
// enormous — the onechan project's 2468 s mono MP3 expands to ~435 MB of
// PCM at a 44.1 kHz context rate — and the tab dies the moment the user
// presses play (v6.20.25 device record: the project opens and survives,
// playback start kills it instantly; a 180 s control project plays fine).
//
// This module is the pure-logic half of the fix: a main track becomes an
// ordered list of segments (each a file reference + duration), playback
// decodes only the current and next segment, and a single long MP3 is
// auto-split at import time WITHOUT decoding, by walking its frame
// headers and slicing the compressed bytes at frame boundaries.
//
// Everything here is dependency-free and node-testable: byte parsing,
// segment planning, global<->segment time mapping and peak composition.
// The stateful half (per-segment decode, full-buffer materialization for
// legacy consumers) lives in audio.js next to ensureMainAudioBuffer().
// ---------------------------------------------------------------------------

/** Target length of one auto-split segment, in seconds. */
export const MAIN_SEGMENT_TARGET_SEC = 150;

/**
 * A track is only worth segmenting when it is longer than one target
 * segment (splitting must yield at least two segments to change any
 * behavior); shorter tracks keep the exact legacy single-buffer path.
 */
export const MAIN_SEGMENT_MIN_TOTAL_SEC = MAIN_SEGMENT_TARGET_SEC;

/** Flat peak value used for not-yet-decoded segments (matches audio.js). */
const FLAT_PEAK = 0.05;

// --- MP3 frame parsing ------------------------------------------------------

const MP3_BITRATES_KBPS = {
  // MPEG1
  v1: {
    1: [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    2: [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    3: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  },
  // MPEG2 / MPEG2.5 share the low-bitrate tables.
  v2: {
    1: [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    2: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    3: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  },
};
const MP3_SAMPLE_RATES = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  '2.5': [11025, 12000, 8000],
};

function parseMp3FrameHeader(bytes, off) {
  if (off + 4 > bytes.length) return null;
  const b1 = bytes[off + 1];
  const b2 = bytes[off + 2];
  const b3 = bytes[off + 3];
  if (bytes[off] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const verBits = (b1 >> 3) & 0x3;
  if (verBits === 0x1) return null; // reserved
  const version = verBits === 0x3 ? '1' : verBits === 0x2 ? '2' : '2.5';
  const layerBits = (b1 >> 1) & 0x3;
  if (layerBits === 0x0) return null; // reserved
  const layer = 4 - layerBits; // bits 3->I, 2->II, 1->III
  const bitrateIdx = (b2 >> 4) & 0xf;
  if (bitrateIdx === 0x0 || bitrateIdx === 0xf) return null; // free format / bad
  const srIdx = (b2 >> 2) & 0x3;
  if (srIdx === 0x3) return null;
  const padding = (b2 >> 1) & 0x1;
  const channelMode = (b3 >> 6) & 0x3;
  const tableGroup = version === '1' ? 'v1' : 'v2';
  const bitrateBps = MP3_BITRATES_KBPS[tableGroup][layer][bitrateIdx - 1] * 1000;
  const sampleRate = MP3_SAMPLE_RATES[version][srIdx];
  const samplesPerFrame = layer === 1 ? 384 : layer === 2 ? 1152 : version === '1' ? 1152 : 576;
  let frameLength;
  if (layer === 1) {
    frameLength = Math.floor((12 * bitrateBps) / sampleRate + padding) * 4;
  } else if (layer === 2) {
    frameLength = Math.floor((144 * bitrateBps) / sampleRate) + padding;
  } else {
    frameLength = Math.floor(((version === '1' ? 144 : 72) * bitrateBps) / sampleRate) + padding;
  }
  if (frameLength < 4) return null;
  return {
    version,
    layer,
    bitrateBps,
    sampleRate,
    samplesPerFrame,
    frameLength,
    channels: channelMode === 0x3 ? 1 : 2,
  };
}

function skipId3v2(bytes) {
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    // "ID3" — size is a syncsafe integer in bytes 6..9; flag 0x10 = footer.
    const size =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    const footer = bytes[5] & 0x10 ? 10 : 0;
    return Math.min(bytes.length, 10 + size + footer);
  }
  return 0;
}

/**
 * Walk every MPEG audio frame in `bytes` (a Uint8Array). Returns
 * { version, layer, sampleRate, channels, frames: [{offset, length,
 * samples}], totalSamples, durationSec } or null when the bytes are not
 * a parseable MP3 stream. A frame sequence is accepted only when the
 * first two headers agree and at least 99% of the walked stream stays
 * in sync (isolated resyncs are tolerated for stray tags); a sample
 * rate / version change mid-stream is a hard failure.
 */
export function parseMp3Frames(bytes) {
  if (!bytes || bytes.length < 8) return null;
  const start = skipId3v2(bytes);
  // Find the first frame: scan a bounded window and require the frame
  // AFTER a candidate to parse too (kills false syncs inside tag data).
  let first = -1;
  let firstHeader = null;
  const scanLimit = Math.min(bytes.length - 4, start + 64 * 1024);
  for (let i = start; i <= scanLimit; i++) {
    const h = parseMp3FrameHeader(bytes, i);
    if (!h) continue;
    const next = parseMp3FrameHeader(bytes, i + h.frameLength);
    if (next && next.sampleRate === h.sampleRate && next.version === h.version && next.layer === h.layer) {
      first = i;
      firstHeader = h;
      break;
    }
  }
  if (first < 0) return null;

  const frames = [];
  let totalSamples = 0;
  let resyncs = 0;
  let pos = first;
  while (pos + 4 <= bytes.length) {
    let h = parseMp3FrameHeader(bytes, pos);
    if (!h || h.sampleRate !== firstHeader.sampleRate || h.version !== firstHeader.version || h.layer !== firstHeader.layer) {
      // Try to resync within a small window (stray tag / corrupt frame).
      let found = -1;
      const limit = Math.min(bytes.length - 4, pos + 2048);
      for (let i = pos + 1; i <= limit; i++) {
        const cand = parseMp3FrameHeader(bytes, i);
        if (cand && cand.sampleRate === firstHeader.sampleRate && cand.version === firstHeader.version && cand.layer === firstHeader.layer) {
          found = i;
          h = cand;
          break;
        }
      }
      if (found < 0) break;
      resyncs++;
      if (resyncs > Math.max(100, frames.length * 0.01)) return null;
      pos = found;
    }
    if (pos + h.frameLength > bytes.length) break; // truncated tail frame
    frames.push({ offset: pos, length: h.frameLength, samples: h.samplesPerFrame });
    totalSamples += h.samplesPerFrame;
    pos += h.frameLength;
  }
  if (frames.length < 2 || totalSamples <= 0) return null;
  return {
    version: firstHeader.version,
    layer: firstHeader.layer,
    sampleRate: firstHeader.sampleRate,
    channels: firstHeader.channels,
    frames,
    totalSamples,
    durationSec: totalSamples / firstHeader.sampleRate,
  };
}

/**
 * Group a parsed frame list into segments of about `targetSec` seconds.
 * Returns [{ startByte, endByte, durationSec, startSec, frameCount }]
 * with byte ranges that begin exactly on frame boundaries, so every
 * slice is an independently decodable MP3 stream.
 */
export function planMp3Segments(parsed, targetSec = MAIN_SEGMENT_TARGET_SEC) {
  if (!parsed || !Array.isArray(parsed.frames) || parsed.frames.length === 0) return [];
  const sr = parsed.sampleRate;
  const budget = Math.max(1, Math.round((Number(targetSec) || MAIN_SEGMENT_TARGET_SEC) * sr));
  const plans = [];
  let segStartFrame = 0;
  let segSamples = 0;
  let elapsedSamples = 0;
  const push = (endFrameIdx) => {
    const firstFrame = parsed.frames[segStartFrame];
    const lastFrame = parsed.frames[endFrameIdx - 1];
    if (!firstFrame || !lastFrame) return;
    plans.push({
      startByte: firstFrame.offset,
      endByte: lastFrame.offset + lastFrame.length,
      durationSec: segSamples / sr,
      startSec: elapsedSamples / sr,
      frameCount: endFrameIdx - segStartFrame,
    });
    elapsedSamples += segSamples;
    segSamples = 0;
    segStartFrame = endFrameIdx;
  };
  for (let i = 0; i < parsed.frames.length; i++) {
    const f = parsed.frames[i];
    if (segSamples > 0 && segSamples + f.samples > budget) push(i);
    segSamples += f.samples;
  }
  if (segSamples > 0) push(parsed.frames.length);
  return plans;
}

/**
 * Parse + plan a whole MP3 blob. Returns
 * { plans, totalDurationSec, sampleRate, channels, frameCount } or
 * null when the blob is not a parseable MP3. Byte ranges refer to the
 * blob itself; callers slice it (Blob.slice keeps the bytes shared).
 */
export async function analyzeMp3Blob(blob, targetSec = MAIN_SEGMENT_TARGET_SEC) {
  if (!blob || typeof blob.arrayBuffer !== 'function') return null;
  let bytes;
  try {
    bytes = new Uint8Array(await blob.arrayBuffer());
  } catch (_) {
    return null;
  }
  const parsed = parseMp3Frames(bytes);
  if (!parsed) return null;
  const plans = planMp3Segments(parsed, targetSec);
  if (plans.length === 0) return null;
  return {
    plans,
    totalDurationSec: parsed.durationSec,
    sampleRate: parsed.sampleRate,
    channels: parsed.channels,
    frameCount: parsed.frames.length,
  };
}

/**
 * v7.0.28: container sniffing over a head byte array (the first ~16
 * bytes of a file). This is the pure core of projectArchive's
 * sniffAudioContainer, shared by every "is this byte-sliceable MP3?"
 * determination site (segment registration, byte materialization,
 * the split planner's preparation step) so all of them judge by the
 * exact same ruler. Returns the same shape as sniffAudioContainer,
 * or null when the head matches nothing.
 */
export function sniffAudioContainerHead(bytes) {
  try {
    if (!bytes || bytes.length === 0) return null;
    const b = bytes;
    const str = (o, n) => String.fromCharCode(...b.slice(o, o + n));
    if (b.length >= 12 && str(0, 4) === 'RIFF' && str(8, 4) === 'WAVE') return { kind: 'wav', ext: 'wav', lossless: true };
    if (b.length >= 12 && str(0, 4) === 'FORM' && /AIF/.test(str(8, 4))) return { kind: 'aiff', ext: 'aiff', lossless: true };
    if (str(0, 4) === 'fLaC') return { kind: 'flac', ext: 'flac', lossless: true };
    if (b.length >= 8 && str(4, 4) === 'ftyp') return { kind: 'mp4', ext: 'm4a', brand: b.length >= 12 ? str(8, 4) : '', lossless: false };
    if (str(0, 4) === 'OggS') return { kind: 'ogg', ext: 'ogg', lossless: false };
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'webm', ext: 'webm', lossless: false };
    if (b.length >= 3 && str(0, 3) === 'ID3') return { kind: 'mp3', ext: 'mp3', lossless: false };
    if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) {
      // ADTS AAC は layer ビットが 00、MP3 はそれ以外
      return (b[1] & 0x06) === 0 ? { kind: 'aac', ext: 'aac', lossless: false } : { kind: 'mp3', ext: 'mp3', lossless: false };
    }
  } catch (_) {}
  return null;
}

// --- Segment runtime objects --------------------------------------------------

/**
 * One main-audio segment: an ordered piece of the main track.
 * - `file`: the segment's compressed bytes as a Blob/File, or null when
 *   the bytes live behind `entryRef` (retained project ZIP) and are
 *   materialized on first decode.
 * - `entryRef`: { store, name, crc32, compSize, rawSize,
 *   localHeaderOffset, method, flags } — the same directory record the
 *   deck assets and the container-form main audio use.
 * - `duration`: the segment's length in seconds. For MP3 auto-splits
 *   this is frame-exact (samples / sampleRate) and is the timeline
 *   truth; decoded buffers are always bounded to it at schedule time.
 * - `audioBuffer` / `peaks`: filled lazily by ensureSegmentBuffer().
 * - `canByteSlice`: v7.0.28 determined attribute — whether this
 *   segment's bytes are MP3 that the range writer can byte-slice.
 *   Determined ONCE at registration / preparation time
 *   (determineMainAudioByteModel in projectArchive.js, from the
 *   segment's head bytes) and read by the split planner's byte
 *   model; undefined until determined. Runtime-only: serializers
 *   pick their fields explicitly, so it never reaches project.json.
 */
export function createMainSegment({ name = 'audio', file = null, duration = 0, entryRef = null } = {}) {
  return {
    name: String(name || 'audio'),
    file: file instanceof Blob ? file : null,
    entryRef: entryRef || null,
    duration: Math.max(0, Number(duration) || 0),
    audioBuffer: null,
    peaks: null,
    canByteSlice: undefined,
    _decodePromise: null,
    _decodeError: null,
  };
}

/** Segments of a main-audio state object, or null for legacy tracks. */
export function getMainSegments(audioData) {
  const segs = audioData?.mainSegments;
  return Array.isArray(segs) && segs.length > 0 ? segs : null;
}

export function isSegmentedMainAudio(audioData) {
  return getMainSegments(audioData) !== null;
}

/** Cumulative start offsets (seconds) of each segment, in order. */
export function segmentStartOffsets(segments) {
  const starts = new Array(segments.length);
  let acc = 0;
  for (let i = 0; i < segments.length; i++) {
    starts[i] = acc;
    acc += Math.max(0, Number(segments[i]?.duration) || 0);
  }
  return starts;
}

export function mainSegmentsTotalDuration(segments) {
  let total = 0;
  for (const seg of segments || []) total += Math.max(0, Number(seg?.duration) || 0);
  return total;
}

/**
 * Map a global track time to { index, startSec, localSec }.
 * Times past the end clamp to the last segment's end.
 */
export function locateSegment(segments, globalSec) {
  if (!segments || segments.length === 0) return null;
  const starts = segmentStartOffsets(segments);
  const total = mainSegmentsTotalDuration(segments);
  const t = Math.max(0, Math.min(total, Number(globalSec) || 0));
  let idx = segments.length - 1;
  for (let i = 0; i < segments.length; i++) {
    const end = starts[i] + Math.max(0, Number(segments[i]?.duration) || 0);
    if (t < end || i === segments.length - 1) {
      idx = i;
      break;
    }
  }
  return { index: idx, startSec: starts[idx], localSec: Math.max(0, t - starts[idx]) };
}

/**
 * v6.20.29: the sub-ranges of `segments` that overlap the global
 * window [startSec, endSec), in segment order. Each entry is
 * { index, segmentStart, from, to } in global track seconds: the
 * segment's own start, and the clamped overlap window inside it.
 * Range-limited consumers that must decode only what they play
 * (the asset manager's usage preview) walk this list and decode /
 * schedule exactly these windows — never the whole track. The
 * windows tile the intersection of [startSec, endSec) with the
 * track contiguously. An empty or inverted window yields [].
 */
export function segmentRangesInWindow(segments, startSec, endSec) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const s = Math.max(0, Number(startSec) || 0);
  const e = Number(endSec) || 0;
  if (!(e > s)) return [];
  const starts = segmentStartOffsets(segments);
  const out = [];
  for (let i = 0; i < segments.length; i++) {
    const segStart = starts[i];
    const segEnd = segStart + Math.max(0, Number(segments[i]?.duration) || 0);
    if (segEnd <= s || segStart >= e) continue;
    const from = Math.max(s, segStart);
    const to = Math.min(e, segEnd);
    if (to > from) out.push({ index: i, segmentStart: segStart, from, to });
  }
  return out;
}

/**
 * Split a global peaks array of `totalCount` samples into one
 * [start, count) slice per segment, proportional to segment duration.
 * The counts always sum to exactly totalCount.
 */
export function peakSliceRanges(totalCount, segments) {
  const total = mainSegmentsTotalDuration(segments);
  const n = Math.max(0, Math.floor(Number(totalCount) || 0));
  const ranges = new Array(segments.length);
  let prevEnd = 0;
  let accDur = 0;
  for (let i = 0; i < segments.length; i++) {
    accDur += Math.max(0, Number(segments[i]?.duration) || 0);
    const frac = total > 0 ? accDur / total : (i + 1) / segments.length;
    const end = i === segments.length - 1 ? n : Math.round(frac * n);
    ranges[i] = { start: prevEnd, count: Math.max(0, end - prevEnd) };
    prevEnd = end;
  }
  return ranges;
}

/**
 * Compose the global peaks array from per-segment peaks. Segments
 * without decoded peaks contribute the flat placeholder (the same
 * value lazy tracks show today); decoded segment peaks are max-pool
 * resampled into their slice so the waveform shape stays honest.
 */
export function composeMainPeaks(totalCount, segments) {
  const n = Math.max(0, Math.floor(Number(totalCount) || 0));
  const out = new Array(n).fill(FLAT_PEAK);
  if (!segments || segments.length === 0 || n === 0) return out;
  const ranges = peakSliceRanges(n, segments);
  for (let i = 0; i < segments.length; i++) {
    const peaks = segments[i]?.peaks;
    const { start, count } = ranges[i];
    if (!Array.isArray(peaks) || peaks.length === 0 || count === 0) continue;
    for (let j = 0; j < count; j++) {
      // Max-pool: map the output slot back to a source span and take
      // the max, so narrow peaks survive downsampling.
      const srcStart = Math.floor((j / count) * peaks.length);
      const srcEnd = Math.max(srcStart + 1, Math.floor(((j + 1) / count) * peaks.length));
      let max = 0;
      for (let k = srcStart; k < srcEnd && k < peaks.length; k++) {
        if (peaks[k] > max) max = peaks[k];
      }
      out[start + j] = max;
    }
  }
  return out;
}

/** Rough decoded-PCM size of one segment, for logging (MB, 1 decimal). */
export function estimateSegmentDecodeMB(durationSec, channels = 2, decodeRate = 48000) {
  const mb = ((Number(durationSec) || 0) * decodeRate * Math.max(1, channels) * 4) / (1024 * 1024);
  return Math.round(mb * 10) / 10;
}

// --- Whole-track decode of single-file segment chains (v7.0.5) --------------
//
// Why this exists: decoding each segment on its own and concatenating
// the PCM corrupts EVERY boundary. Measured with a real decoder
// (ffmpeg, the family Chrome's decodeAudioData is built on) on a
// 165.56 s / 192 kbps fixture split at 150 s by planMp3Segments():
// the first segment's standalone decode came out 2,257 samples
// (51.2 ms) SHORTER than its declared duration — the decoder applied
// the whole file's gapless end-padding trim at the segment's own end,
// so the tail of its slot renders as silence — and the next segment
// started cold (no bit reservoir, no gapless tag): its first frame
// decoded as silence, the following frame was still distorted, and
// everything after the boundary sat 2,257 samples late. On device
// this was reported as the export "cutting out for an instant" at
// 150 s. Decoding the concatenated segment bytes ONCE reproduced the
// whole-file decode bit-exactly (max |diff| = 0), so for segments
// that provably came from ONE file the seam disappears by
// construction.
//
// The catch is the proof. Segments written by the import-time
// auto-split (or by the v7.0.4 repair) are exact contiguous slices of
// one MP3 stream; segments of a relay-joined track are independent
// files, and decoding THOSE as one stream would invent a new seam
// (the second file's own Xing header would decode as a silent frame,
// its gapless trim would never apply). planWholeFileDecode() below
// accepts a segment chain only when the bytes prove the slices are
// one stream:
//   - every segment parses as MP3, starts exactly on a frame (no
//     leading tag), and its frames tile its bytes exactly;
//   - all segments agree on version / layer / sample rate / channels
//     and the layer is III (the reservoir proof below needs it);
//   - no interior segment starts with a Xing/Info header frame;
//   - every interior segment's first frame has main_data_begin > 0,
//     i.e. its audio provably references reservoir bytes that only
//     exist in the PREVIOUS segment — an independently encoded file
//     always starts with main_data_begin = 0;
//   - the concatenation parses as one stream whose frame sequence is
//     exactly the segments' frame sequences joined in order.
// Anything unprovable falls back to the per-segment paths, unchanged.
//
// v7.0.39: the main_data_begin rule is EVIDENCE of single-file origin,
// not a precondition of decode correctness. Encoders that write every
// frame self-contained (stock lamejs — the in-app converter) can never
// produce that evidence, so their (structurally perfect) single-file
// slices were rejected on provenance grounds alone. When the caller
// has verified origin through the generation record instead
// (audio.js: the studio's own slicing record + per-segment CRC-32
// identity), it may pass { waiveMainDataBegin: true } to waive ONLY
// that one rule; every structural rule above still applies.

/**
 * PCM byte budget for the whole-track decode at EXPORT time
 * (v7.0.5). Export is a one-shot batch whose offline render buffer
 * is already full-duration, so this is deliberately generous: a
 * normal song (up to ~10 min of 48 kHz stereo ≈ 230 MB) always
 * qualifies. Only extreme lengths fall back to per-segment decoding
 * — the reference case is the 2468 s track whose PCM is ~435 MB,
 * which on top of the render buffer pressures phone memory.
 */
export const WHOLE_TRACK_EXPORT_MAX_PCM_BYTES = 256 * 1024 * 1024;

/**
 * PCM byte budget for the whole-track decode at PLAYBACK time
 * (v7.0.5). Playback runs on the live tab — the place the 2468 s
 * whole decode used to kill on play-start (v6.20.25) — so this is
 * tighter: ~128 MB is about 5.8 min of 48 kHz stereo, comfortably
 * covering normal songs (the 165.5 s device fixture is ~64 MB)
 * while long tracks keep the proven segment chain.
 */
export const WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES = 128 * 1024 * 1024;

/**
 * v8.1.12: 再生開始時に、区間ではなく全体を先にデコードするか。
 * 最初に要る区間の長さが全体の 1/1.5 以上なら、区間で始めても待ち時間は
 * ほとんど縮まらず、PCM だけが「区間＋全体」の二重になる。
 */
export const WHOLE_FIRST_MAX_RATIO = 1.5;
export function shouldDecodeWholeFirst(segmentSec, totalSec) {
  const seg = Number(segmentSec) || 0;
  const total = Number(totalSec) || 0;
  return seg > 0 && total > 0 && total <= seg * WHOLE_FIRST_MAX_RATIO;
}

/** Decoded-PCM size estimate at the (maximum) context rate, bytes. */
export function estimateWholeTrackPcmBytes(durationSec, channels = 2, decodeRate = 48000) {
  return Math.ceil((Number(durationSec) || 0) * decodeRate * Math.max(1, channels) * 4);
}

/**
 * Xing/Info presence and main_data_begin of the frame starting at
 * `frameOffset` in `bytes`. The Xing header sits right after the
 * Layer III side information: MPEG1 32 B (stereo) / 17 B (mono),
 * MPEG2/2.5 17 B / 9 B. main_data_begin is the first field of the
 * side information (9 bits for MPEG1, 8 bits for MPEG2/2.5).
 */
function mp3FrameStartInfo(bytes, frameOffset, version, channels) {
  const mono = channels === 1;
  const sideBytes = version === '1' ? (mono ? 17 : 32) : (mono ? 9 : 17);
  const tagAt = frameOffset + 4 + sideBytes;
  let xing = false;
  if (tagAt + 4 <= bytes.length) {
    const tag = String.fromCharCode(bytes[tagAt], bytes[tagAt + 1], bytes[tagAt + 2], bytes[tagAt + 3]);
    xing = tag === 'Xing' || tag === 'Info';
  }
  let mainDataBegin = 0;
  if (frameOffset + 6 <= bytes.length) {
    mainDataBegin =
      version === '1'
        ? ((bytes[frameOffset + 4] << 1) | (bytes[frameOffset + 5] >> 7)) & 0x1ff
        : bytes[frameOffset + 4];
  }
  return { xing, mainDataBegin };
}

function framesTileExactly(parsed, byteLength) {
  const frames = parsed?.frames;
  if (!Array.isArray(frames) || frames.length === 0) return false;
  let pos = 0;
  for (const f of frames) {
    if (f.offset !== pos) return false;
    pos += f.length;
  }
  return pos === byteLength;
}

/**
 * Decide whether an ordered list of segment byte strings is provably
 * one MP3 stream sliced at frame boundaries (see the section header
 * for the full rule set). `segmentBytes` is an array of Uint8Array in
 * segment order. Returns { ok: true, sampleRate, channels, version,
 * totalSamples, totalDurationSec, segmentSamples, wholeBytes } or
 * { ok: false, reason } with a human-readable (Japanese) reason.
 * Pure: no Blob / DOM / decode involved.
 */
export function planWholeFileDecode(segmentBytes, { waiveMainDataBegin = false } = {}) {
  const fail = (reason) => ({ ok: false, reason });
  if (!Array.isArray(segmentBytes) || segmentBytes.length < 2) {
    return fail('区間が2つ未満です');
  }
  const parsedList = [];
  for (const bytes of segmentBytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
      return fail('空の区間があります');
    }
    const parsed = parseMp3Frames(bytes);
    if (!parsed) return fail('MP3として解析できない区間があります');
    if (!framesTileExactly(parsed, bytes.length)) {
      return fail('フレームがバイト列を隙間なく埋めていない区間があります');
    }
    parsedList.push(parsed);
  }
  const head = parsedList[0];
  if (head.layer !== 3) return fail('Layer III 以外のMP3は対象外です');
  for (const p of parsedList) {
    if (
      p.version !== head.version ||
      p.layer !== head.layer ||
      p.sampleRate !== head.sampleRate ||
      p.channels !== head.channels
    ) {
      return fail('区間間でMP3の形式（バージョン／サンプルレート／チャンネル数）が一致しません');
    }
  }
  for (let i = 1; i < segmentBytes.length; i++) {
    const info = mp3FrameStartInfo(segmentBytes[i], 0, head.version, head.channels);
    if (info.xing) {
      return fail('途中の区間がXingヘッダを持っています（独立したファイルの連結と判断しました）');
    }
    // v7.0.39: waiveMainDataBegin は、出自がバイトの癖ではなく生成
    // 経路の記録（audio.mainProvenance）＋ CRC 照合で別途検証できた
    // 場合にだけ、この1条件（C6）を免除する。呼び出し側
    // （analyzeWholeTrackEligibility）が照合を通した時に限り指定し、
    // それ以外の構造条件（Xing・タイル・連結一致）は従来どおり全部
    // 残る。main_data_begin は出自の「証拠」であってデコードの正し
    // さの前提ではない、という切り分けに基づく（設計報告書
    // eligibility-proof-dissection.md §2/§8）。
    if (!waiveMainDataBegin && info.mainDataBegin <= 0) {
      return fail('途中の区間の先頭フレームが直前のバイト列を参照していません（単一ファイル由来と証明できません）');
    }
  }
  let total = 0;
  for (const b of segmentBytes) total += b.length;
  const wholeBytes = new Uint8Array(total);
  {
    let off = 0;
    for (const b of segmentBytes) {
      wholeBytes.set(b, off);
      off += b.length;
    }
  }
  const wholeParsed = parseMp3Frames(wholeBytes);
  if (!wholeParsed || !framesTileExactly(wholeParsed, wholeBytes.length)) {
    return fail('連結したバイト列が1つのMP3ストリームとして解析できません');
  }
  if (
    wholeParsed.version !== head.version ||
    wholeParsed.layer !== head.layer ||
    wholeParsed.sampleRate !== head.sampleRate ||
    wholeParsed.channels !== head.channels
  ) {
    return fail('連結後のMP3形式が区間と一致しません');
  }
  let frameTotal = 0;
  for (const p of parsedList) frameTotal += p.frames.length;
  if (wholeParsed.frames.length !== frameTotal) {
    return fail('連結後のフレーム数が区間の合計と一致しません');
  }
  let k = 0;
  for (const p of parsedList) {
    for (const f of p.frames) {
      if (wholeParsed.frames[k].length !== f.length) {
        return fail('連結後のフレーム列が区間のフレーム列と一致しません');
      }
      k++;
    }
  }
  return {
    ok: true,
    reason: null,
    sampleRate: head.sampleRate,
    channels: head.channels,
    version: head.version,
    totalSamples: wholeParsed.totalSamples,
    totalDurationSec: wholeParsed.durationSec,
    segmentSamples: parsedList.map((p) => p.totalSamples),
    wholeBytes,
  };
}

// --- v7.0.36: segmented start + background whole-decode switch ----------------
//
// Playback of a whole-decode-eligible segmented track used to WAIT for
// the whole-track decode before making any sound (startWholeMainAt was
// awaited first). Since v7.0.36 the order is reversed: the segmented
// chain starts immediately, the whole decode runs in the background,
// and when it lands the live chain is switched to the whole buffer
// mid-playback. The two pure helpers below carry the switch maths so
// the node suite can pin them: the position is read off the SEGMENT
// SCHEDULER's own clock (baseCtxTime / baseGlobalSec / rate — the same
// clock that scheduled the segment sources), so the switch position
// is exact in the scheduler's own terms, with no wall-clock drift.

/** Lead time (seconds of ctx time) given to a whole-buffer switch. */
export const WHOLE_SWITCH_LEAD_SEC = 0.06;

/**
 * Global track position a segment schedule has reached at ctx time
 * `ctxTimeSec`. Mirrors how scheduleSegmentSource placed the sources:
 * whenCtx = baseCtxTime + (globalSec - baseGlobalSec) / rate.
 */
export function segmentSchedPositionAt(sched, ctxTimeSec) {
  if (!sched) return 0;
  const rate = Number(sched.rate) || 1;
  return sched.baseGlobalSec + (Number(ctxTimeSec) - sched.baseCtxTime) * rate;
}

/**
 * Decide whether a finished background whole-decode may take over a
 * live segmented chain. Conservative by construction — any doubt
 * keeps the segmented chain playing:
 *   - runCurrent:  the play-run generation that started this chain is
 *     still current (a stop, a seek, or a newer start invalidates it;
 *     a seek starts a NEW run whose own background decode performs
 *     the switch at the new position instead);
 *   - schedIntact: the live scheduler is still the very object the
 *     segmented start created (a loop restart replaces it under the
 *     SAME run, so the generation check alone cannot see it);
 *   - live:        the playhead is still running;
 *   - the projected switch position must not sit at the track end.
 * Returns { action: 'switch', leadSec, projectedSec } or
 * { action: 'skip', reason } with a Japanese reason for the sentinel
 * record.
 */
export function planWholeTrackSwitch({
  runCurrent,
  schedIntact,
  live,
  positionSec,
  durationSec,
  rate = 1,
  leadSec = WHOLE_SWITCH_LEAD_SEC,
} = {}) {
  if (!runCurrent) {
    return { action: 'skip', reason: '停止または新しい開始が先行しました' };
  }
  if (!schedIntact) {
    return { action: 'skip', reason: 'ループ再始動または区間の再スケジュールが先行しました' };
  }
  if (!live) {
    return { action: 'skip', reason: '再生が終了しています' };
  }
  const projectedSec = (Number(positionSec) || 0) + leadSec * (Number(rate) || 1);
  if (Number(durationSec) > 0 && projectedSec >= Number(durationSec) - 0.02) {
    return { action: 'skip', reason: '終端間近のため' };
  }
  return { action: 'switch', leadSec, projectedSec };
}
