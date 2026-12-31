// ---------------------------------------------------------------------------
// Project split-for-AI-sharing (v7.0.22) — pure planning logic.
//
// Four cooperating pieces, all pure functions over plain project
// objects (node-testable, no DOM / ZIP work — the stateful ZIP
// writers live in projectArchive.js and consume these plans):
//
//   1. Time split planning (planTimeSplit): greedily cut the
//      timeline at clip boundaries so every part's ESTIMATED ZIP
//      size stays within a target budget (target x safety ratio).
//      Estimates count the assets the range's clips (and the
//      time-independent stills) reference, the main-audio slice for
//      the range, the serialized clips JSON, and fixed overhead
//      (LLM guide + payload skeleton + catalog). A part whose
//      minimal range already exceeds the budget is emitted with
//      `overflow: true` — the caller must surface it, never hide it.
//   2. Asset split planning (planAssetSplit): pack deck assets by
//      kind (video / audio / image) and/or by size fill. The packs
//      are written in the EXISTING asset-pack format.
//   3. Whole-project catalog (buildProjectCatalog): every split
//      artifact carries catalog.json describing ALL assets of the
//      project, each flagged included / not included in THIS
//      artifact, so a receiving AI sees the whole picture and can
//      ask for what is missing.
//   4. Asset requests (parseAssetRequest / buildAssetRequestPlan):
//      an AI answers with a small JSON (asset IDs, optional time
//      ranges, optional usage-video asset IDs). The studio turns it
//      into a visible execution plan (diff pack in the existing
//      patch-ZIP format + one usage video per asset) and only runs
//      it after the user confirms. Unknown IDs are reported in the
//      plan as "not found", never a hard error.
//   5. Usage ranges (collectUsageRanges): the timeline ranges where
//      one asset is used, merged and in time order — the input for
//      the "usage-only" AI review video.
// ---------------------------------------------------------------------------

import { sliceClipsForRange, planAudioRangeSlice, collectClipAssetIds } from './projectRelay.js?ver=8.4.2';
import { collectStillAssetIds } from './stillsModel.js?ver=8.4.2';

export const SPLIT_CATALOG_FORMAT = 'vermilion-studio-catalog';
export const SPLIT_CATALOG_VERSION = '1.0.0';
export const ASSET_REQUEST_FORMAT = 'vermilion-studio-asset-request';
export const ASSET_REQUEST_VERSION = '1.0.0';
/** Parts are planned against target x this ratio; the remainder is
 *  headroom for estimate error (ZIP local headers, payload drift). */
export const SPLIT_SAFETY_RATIO = 0.9;
export const SPLIT_TARGET_PRESETS_MB = [40, 20, 10];
export const SPLIT_DEFAULT_TARGET_MB = 40;

/**
 * v7.0.28: a cancellable debounce for the split dialog's target
 * input. The v7.0.27 dialog scheduled the refresh with a raw
 * setTimeout whose callback captured the render (and therefore
 * the target value) at keystroke time, and NO other control
 * cancelled the timer: typing a custom size and tapping a preset /
 * tab / split-method within the debounce window let the preset's
 * refresh land first, after which the stale timer fired and
 * installed a plan stamped for the OLD parameters — which the
 * dialog (correctly) refused to render, leaving it stuck on
 * "見積もりを計算中..." with the execute button disabled and no
 * further refresh ever scheduled (v7.0.27 independent audit, A).
 *
 * This debouncer makes the two halves of the fix explicit and
 * testable: every other control calls cancel(), and the callback
 * receives NO captured value — the caller wires it to read the
 * latest control state at fire time.
 */
export function createDebouncedCallback(delayMs, fn) {
  let timer = null;
  return {
    schedule() {
      this.cancel();
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, Math.max(0, Number(delayMs) || 0));
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    isPending() {
      return timer !== null;
    },
  };
}

const MIB = 1024 * 1024;
/** ZIP local-header + central-directory slack per stored file. */
const ZIP_ENTRY_OVERHEAD_BYTES = 128;
/** project.json manifest entry + catalog.json entry per asset. */
const PER_ASSET_META_BYTES = 360;
/** PCM (WAV) fallback rate used when a partial audio segment cannot
 *  be byte-sliced (48 kHz x 2 ch x 16 bit = 192,000 B/s, rounded up). */
const WAV_FALLBACK_BYTES_PER_SEC = 200_000;

function round3(num) {
  return Math.round((Number(num) || 0) * 1000) / 1000;
}
function round4(num) {
  return Math.round((Number(num) || 0) * 10000) / 10000;
}
function utf8Bytes(str) {
  return new TextEncoder().encode(String(str || '')).length;
}

// --- Naming ------------------------------------------------------------------

/** Same cleaning rule as projectArchive's sanitizeFileSegment. */
export function sanitizeSplitBaseName(name, fallback = 'project') {
  const cleaned = String(name || '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

// --- Project file-name base (v8.1.8) ----------------------------------------
// Optional per-project `fileNameBase`: when set, every save name starts
// with it (`{base}_{stamp}.zip` / `.json`, split parts keep their
// `_part{n}of{N}_{start}-{end}s` suffix). Unset/empty keeps the historic
// `vermilion_project_{stamp}` / `vermilion_modular_{stamp}` names, and the
// field is dropped from the saved JSON (byte-identity for non-users).
export const FILE_NAME_BASE_MAX = 64;

/**
 * Clean a user/AI-supplied file-name base. Path separators and
 * <>:"/\|?* plus control chars are removed/collapsed, whitespace becomes
 * underscores (same rule as sanitizeSplitBaseName), length is capped.
 * Japanese text is kept. Returns '' when nothing usable remains.
 */
export function sanitizeFileNameBase(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, FILE_NAME_BASE_MAX)
    .replace(/_+$/g, '');
  return cleaned;
}

/** Save file name for a whole-project save (ZIP / JSON / modular ZIP). */
export function projectSaveFileName(fileNameBase, stamp, ext, { modular = false } = {}) {
  const base = sanitizeFileNameBase(fileNameBase);
  if (base) return `${base}_${stamp}.${ext}`;
  return `${modular ? 'vermilion_modular' : 'vermilion_project'}_${stamp}.${ext}`;
}

/**
 * Seed a file-name base from an opened project file's name. Returns ''
 * for the historic vermilion_project_/vermilion_modular_ pattern (those
 * names carry no project identity) and when nothing usable remains.
 * Strips the extension, a trailing `_YYYYMMDD_HHMM` stamp, and a split
 * part suffix (`_part{n}of{N}_...`), in either order.
 */
export function seedFileNameBaseFromFileName(fileName) {
  let name = String(fileName || '').split(/[\\/]/).pop() || '';
  name = name.replace(/\.[^.]+$/, '');
  if (/^vermilion_(project|modular)(_|$)/i.test(name)) return '';
  name = name.replace(/_part\d+of\d+(_.*)?$/i, '');
  name = name.replace(/_\d{8}_\d{4}$/, '');
  name = name.replace(/_part\d+of\d+(_.*)?$/i, '');
  const base = sanitizeFileNameBase(name);
  if (!base || /^vermilion_(project|modular)$/i.test(base)) return '';
  return base;
}

/** Seconds for file names: one decimal, trailing ".0" dropped. */
export function formatSplitSec(sec) {
  const v = Math.round((Number(sec) || 0) * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function splitPartFileName(baseName, part, of, startSec, endSec) {
  const base = sanitizeSplitBaseName(baseName, 'project');
  return `${base}_part${part}of${of}_${formatSplitSec(startSec)}-${formatSplitSec(endSec)}s.zip`;
}

export function splitAssetPackFileName(baseName, pack, of) {
  const base = sanitizeSplitBaseName(baseName, 'project');
  const kindTag = pack?.kind && pack.kind !== 'mixed' ? `-${pack.kind}` : '';
  return `${base}_assets${kindTag}_part${pack?.index || 1}of${of}.zip`;
}

export function diffPackFileName(baseName) {
  return `${sanitizeSplitBaseName(baseName, 'project')}_diff.zip`;
}

/** File-name stem for a usage video: "{asset name}_使用箇所". */
export function usageVideoFileStem(assetName) {
  return `${sanitizeSplitBaseName(assetName, 'asset')}_使用箇所`;
}

export function formatBytesMB(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  return `${(b / MIB).toFixed(1)}MB`;
}

// --- Asset kinds ---------------------------------------------------------------

export function assetKindOf(item) {
  if (!item || typeof item !== 'object') return 'image';
  if (item.isVideo) return 'video';
  if (item.isAudio) return 'audio';
  return 'image';
}

// --- Main-audio byte estimation ------------------------------------------------

/**
 * Estimated bytes of the main-audio slice for [s, e) under the rules
 * buildRangeAudioData actually applies: whole segments ride as-is;
 * partial segments are MP3 byte-sliced when possible (proportional
 * bytes) and otherwise decoded to WAV (PCM rate). `audioModel` is
 * { duration, totalBytes, segments: [{ duration, bytes,
 * canByteSlice }] } with segments in chain order; a single-file
 * track is a one-segment model.
 */
export function estimateAudioRangeBytes(audioModel, startSec, endSec) {
  const model = audioModel && typeof audioModel === 'object' ? audioModel : null;
  if (!model) return 0;
  const duration = Math.max(0, Number(model.duration) || 0);
  const s = Math.max(0, Number(startSec) || 0);
  const e = Math.min(duration, Number(endSec) || 0);
  if (!(e > s) || duration <= 0) return 0;
  if (s <= 0.0001 && e >= duration - 0.0001) {
    return Math.max(0, Number(model.totalBytes) || 0);
  }
  const segments = Array.isArray(model.segments) && model.segments.length > 0 ? model.segments : [];
  if (segments.length === 0) {
    const total = Math.max(0, Number(model.totalBytes) || 0);
    return Math.ceil((total * (e - s)) / duration);
  }
  const pieces = planAudioRangeSlice(segments, s, e);
  let bytes = 0;
  for (const piece of pieces) {
    const seg = segments[piece.index];
    if (!seg) continue;
    const segBytes = Math.max(0, Number(seg.bytes) || 0);
    if (piece.mode === 'whole') {
      bytes += segBytes;
    } else if (seg.canByteSlice) {
      const segDur = Math.max(0.0001, Number(seg.duration) || 0);
      bytes += Math.ceil((segBytes * Math.max(0, piece.localTo - piece.localFrom)) / segDur);
    } else {
      bytes += Math.ceil(Math.max(0, piece.localTo - piece.localFrom) * WAV_FALLBACK_BYTES_PER_SEC);
    }
  }
  return bytes;
}

// --- Time split planning ---------------------------------------------------------

/**
 * Plan a time-based split. Inputs:
 *   clips, stills, duration, videoDurations (Map assetId -> sec),
 *   assetBytes (Map id -> bytes), audioModel (see above),
 *   referencesBytes (rides whole in every part), fixedOverheadBytes
 *   (LLM guide + payload skeleton + catalog base), targetBytes,
 *   safetyRatio (default SPLIT_SAFETY_RATIO).
 * Returns { parts: [{ index, start, end, clipCount, assetIds,
 * estimatedBytes, overflow }], targetBytes, budgetBytes }.
 * Ranges are [start, end) in seconds, contiguous, covering
 * [0, duration]; boundaries are clip start/end points.
 */
export function planTimeSplit({
  clips = [],
  stills = [],
  duration = 0,
  videoDurations = null,
  assetBytes = new Map(),
  audioModel = null,
  referencesBytes = 0,
  fixedOverheadBytes = 0,
  targetBytes = SPLIT_DEFAULT_TARGET_MB * MIB,
  safetyRatio = SPLIT_SAFETY_RATIO,
} = {}) {
  const totalDur = Math.max(0, Number(duration) || 0);
  const target = Math.max(1, Number(targetBytes) || SPLIT_DEFAULT_TARGET_MB * MIB);
  const ratio = Math.min(1, Math.max(0.1, Number(safetyRatio) || SPLIT_SAFETY_RATIO));
  const budget = Math.floor(target * ratio);
  const bytesOf = (id) => Math.max(0, Number(assetBytes.get(String(id))) || 0);

  // Stills are time-independent: they (and the assets they use) ride
  // in EVERY part, exactly like the range export does.
  const deckIds = new Set();
  for (const id of assetBytes.keys()) deckIds.add(String(id));
  const stillAssetIds = new Set();
  for (const id of collectStillAssetIds(stills)) {
    if (deckIds.has(String(id))) stillAssetIds.add(String(id));
  }
  let stillBytes = 0;
  for (const id of stillAssetIds) stillBytes += bytesOf(id);

  const boundarySet = new Set([0, round4(totalDur)]);
  for (const clip of Array.isArray(clips) ? clips : []) {
    if (!clip || typeof clip !== 'object') continue;
    const cs = Math.max(0, Math.min(totalDur, Number(clip.startTime) || 0));
    const ce = Math.max(0, Math.min(totalDur, Number(clip.endTime) || 0));
    if (ce > cs) {
      boundarySet.add(round4(cs));
      boundarySet.add(round4(ce));
    }
  }
  // Merge boundaries closer than 1 ms (rounding residue between the
  // raw duration and round4'd clip points would otherwise spawn a
  // degenerate micro-part at the tail).
  const boundaries = [];
  for (const b of [...boundarySet].sort((a, b) => a - b)) {
    if (boundaries.length > 0 && b - boundaries[boundaries.length - 1] < 0.001) {
      boundaries[boundaries.length - 1] = b;
      continue;
    }
    boundaries.push(b);
  }

  // v7.0.27: memoize per (start, end) inside one planning run. The
  // greedy scan and the tail fold can revisit the same range; the
  // memoized result is the identical object the uncached code would
  // recompute (same inputs, pure function), so the chosen
  // boundaries — the split semantics — are unchanged, only the
  // repeated slicing + serialization work is skipped.
  const estimateCache = new Map();
  const estimatePart = (s, e) => {
    const cacheKey = `${s}:${e}`;
    const hit = estimateCache.get(cacheKey);
    if (hit) return hit;
    const result = estimatePartUncached(s, e);
    estimateCache.set(cacheKey, result);
    return result;
  };
  const estimatePartUncached = (s, e) => {
    const { clips: sliced, usedAssetIds } = sliceClipsForRange(clips, s, e, { videoDurations });
    let assetTotal = stillBytes;
    let includedCount = stillAssetIds.size;
    for (const id of usedAssetIds) {
      if (stillAssetIds.has(String(id))) continue;
      assetTotal += bytesOf(id);
      includedCount++;
    }
    const audioBytes = estimateAudioRangeBytes(audioModel, s, e);
    const clipsJsonBytes = utf8Bytes(JSON.stringify(sliced));
    const audioPieces = audioModel && Array.isArray(audioModel.segments) ? audioModel.segments.length : 1;
    const estimated =
      Math.max(0, Number(fixedOverheadBytes) || 0) +
      Math.max(0, Number(referencesBytes) || 0) +
      assetTotal +
      audioBytes +
      clipsJsonBytes +
      includedCount * PER_ASSET_META_BYTES +
      (includedCount + audioPieces + 4) * ZIP_ENTRY_OVERHEAD_BYTES;
    return { estimatedBytes: estimated, sliced, usedAssetIds };
  };

  const parts = [];
  let startIdx = 0;
  while (startIdx < boundaries.length - 1) {
    const s = boundaries[startIdx];
    // A remaining tail shorter than the range export's 0.1 s
    // minimum cannot stand alone: fold it into the previous part.
    if (parts.length > 0 && boundaries[boundaries.length - 1] - s < 0.1) {
      const prev = parts[parts.length - 1];
      const est = estimatePart(prev.start, boundaries[boundaries.length - 1]);
      const assetIds = new Set(est.usedAssetIds);
      for (const id of stillAssetIds) assetIds.add(id);
      prev.end = boundaries[boundaries.length - 1];
      prev.clipCount = est.sliced.length;
      prev.assetIds = [...assetIds];
      prev.estimatedBytes = est.estimatedBytes;
      prev.overflow = est.estimatedBytes > budget;
      break;
    }
    let chosenIdx = -1;
    let chosen = null;
    for (let endIdx = startIdx + 1; endIdx < boundaries.length; endIdx++) {
      const e = boundaries[endIdx];
      if (e - s < 0.1 && endIdx < boundaries.length - 1) continue; // range export minimum
      const est = estimatePart(s, e);
      if (est.estimatedBytes <= budget) {
        chosenIdx = endIdx;
        chosen = est;
        if (endIdx === boundaries.length - 1) break;
        continue;
      }
      break; // estimates grow monotonically with the range end
    }
    if (chosenIdx < 0) {
      // Even the smallest representable range overflows: emit it
      // flagged, so the overage is explicit (report + sentinel).
      chosenIdx = startIdx + 1;
      while (chosenIdx < boundaries.length - 1 && boundaries[chosenIdx] - s < 0.1) chosenIdx++;
      chosen = estimatePart(s, boundaries[chosenIdx]);
      const assetIds = new Set(chosen.usedAssetIds);
      for (const id of stillAssetIds) assetIds.add(id);
      parts.push({
        index: parts.length + 1,
        start: s,
        end: boundaries[chosenIdx],
        clipCount: chosen.sliced.length,
        assetIds: [...assetIds],
        estimatedBytes: chosen.estimatedBytes,
        overflow: true,
      });
    } else {
      const assetIds = new Set(chosen.usedAssetIds);
      for (const id of stillAssetIds) assetIds.add(id);
      parts.push({
        index: parts.length + 1,
        start: s,
        end: boundaries[chosenIdx],
        clipCount: chosen.sliced.length,
        assetIds: [...assetIds],
        estimatedBytes: chosen.estimatedBytes,
        overflow: chosen.estimatedBytes > budget,
      });
    }
    startIdx = chosenIdx;
  }
  if (parts.length === 0) {
    parts.push({
      index: 1,
      start: 0,
      end: totalDur,
      clipCount: 0,
      assetIds: [...stillAssetIds],
      estimatedBytes: estimatePart(0, totalDur).estimatedBytes,
      overflow: false,
    });
  }
  // v7.0.27: surface the per-part fixed costs on the plan itself.
  // References ride WHOLE in every part (the range writer passes
  // them through by design, so each part stays self-contained), and
  // until now that recurring cost was invisible: with ~28 MB of
  // references the planner honestly produced ~36 MB parts for a
  // ~12 MB project and the user could not see why no boundary
  // choice could shrink them. The dialog shows this figure so the
  // floor under every part is explicit.
  return {
    parts,
    targetBytes: target,
    budgetBytes: budget,
    referencesBytes: Math.max(0, Number(referencesBytes) || 0),
    fixedOverheadBytes: Math.max(0, Number(fixedOverheadBytes) || 0),
  };
}

// --- Asset split planning --------------------------------------------------------

/**
 * Plan asset packs. mode 'byKind': assets are grouped video ->
 * audio -> image and each kind is size-filled separately;
 * mode 'fill': everything is size-filled in deck order regardless
 * of kind. A single asset larger than the budget gets its own pack
 * with overflow: true.
 * Returns { packs: [{ index, kind, assetIds, estimatedBytes,
 * overflow }], targetBytes, budgetBytes }.
 */
export function planAssetSplit({
  deck = [],
  assetBytes = new Map(),
  targetBytes = SPLIT_DEFAULT_TARGET_MB * MIB,
  safetyRatio = SPLIT_SAFETY_RATIO,
  mode = 'byKind',
  fixedOverheadBytes = 0,
} = {}) {
  const target = Math.max(1, Number(targetBytes) || SPLIT_DEFAULT_TARGET_MB * MIB);
  const ratio = Math.min(1, Math.max(0.1, Number(safetyRatio) || SPLIT_SAFETY_RATIO));
  const budget = Math.floor(target * ratio);
  const bytesOf = (id) => Math.max(0, Number(assetBytes.get(String(id))) || 0);
  const overhead = Math.max(0, Number(fixedOverheadBytes) || 0);

  const groups = [];
  if (mode === 'byKind') {
    for (const kind of ['video', 'audio', 'image']) {
      const items = (deck || []).filter((d) => assetKindOf(d) === kind);
      if (items.length > 0) groups.push({ kind, items });
    }
  } else {
    groups.push({ kind: 'mixed', items: [...(deck || [])] });
  }

  const packs = [];
  for (const group of groups) {
    let current = null;
    const flush = () => {
      if (current && current.assetIds.length > 0) packs.push(current);
      current = null;
    };
    for (const item of group.items) {
      const id = String(item.id);
      const size = bytesOf(id);
      const entryBytes = size + PER_ASSET_META_BYTES + ZIP_ENTRY_OVERHEAD_BYTES;
      if (current && current.estimatedBytes + entryBytes > budget && current.assetIds.length > 0) {
        flush();
      }
      if (!current) {
        current = {
          index: packs.length + 1,
          kind: group.kind,
          assetIds: [],
          estimatedBytes: overhead,
          overflow: false,
        };
      }
      current.assetIds.push(id);
      current.estimatedBytes += entryBytes;
      if (current.estimatedBytes > budget && current.assetIds.length === 1) {
        current.overflow = true;
        flush();
      }
    }
    flush();
  }
  packs.forEach((p, i) => {
    p.index = i + 1;
  });
  return { packs, targetBytes: target, budgetBytes: budget };
}

// --- Catalog ---------------------------------------------------------------------

/**
 * Build the whole-project catalog carried by every split artifact.
 * `includedAssetIds` (Set) flags what THIS artifact contains; pass
 * null to flag everything included. `split` describes the artifact:
 * { mode: 'time' | 'assets' | 'diff', part, of, range?, kind? }.
 */
export function buildProjectCatalog({
  projectName = '',
  generatedBy = '',
  deck = [],
  assetBytes = new Map(),
  clips = [],
  groupNames = {},
  stills = [],
  audioSummary = null,
  split = null,
  includedAssetIds = null,
} = {}) {
  const included = includedAssetIds ? new Set([...includedAssetIds].map(String)) : null;
  const assets = (deck || []).map((item) => ({
    id: String(item.id),
    name: item.name || String(item.id),
    kind: assetKindOf(item),
    size: Math.max(0, Number(assetBytes.get(String(item.id))) || 0),
    included: included ? included.has(String(item.id)) : true,
  }));
  const groupCounts = new Map();
  let minStart = null;
  let maxEnd = null;
  for (const clip of Array.isArray(clips) ? clips : []) {
    if (!clip || typeof clip !== 'object') continue;
    if (clip.groupId) {
      const gid = String(clip.groupId);
      groupCounts.set(gid, (groupCounts.get(gid) || 0) + 1);
    }
    const cs = Number(clip.startTime) || 0;
    const ce = Number(clip.endTime) || 0;
    if (minStart === null || cs < minStart) minStart = cs;
    if (maxEnd === null || ce > maxEnd) maxEnd = ce;
  }
  const groups = [...groupCounts.entries()].map(([id, clipCount]) => ({
    id,
    name: groupNames?.[id] || id,
    clipCount,
  }));
  return {
    format: SPLIT_CATALOG_FORMAT,
    version: SPLIT_CATALOG_VERSION,
    projectName: String(projectName || ''),
    generatedBy: String(generatedBy || ''),
    ...(split ? { split } : {}),
    audio: audioSummary
      ? {
          name: audioSummary.name || '',
          duration: round3(audioSummary.duration || 0),
          segments: Math.max(1, Number(audioSummary.segments) || 1),
          size: Math.max(0, Number(audioSummary.size) || 0),
        }
      : null,
    assets,
    clips: {
      total: Array.isArray(clips) ? clips.length : 0,
      timeRange:
        minStart !== null && maxEnd !== null ? { start: round3(minStart), end: round3(maxEnd) } : null,
      groups,
    },
    stills: { count: Array.isArray(stills) ? stills.length : 0 },
  };
}

// --- Usage ranges ------------------------------------------------------------------

/** Merge overlapping / touching ranges; input need not be sorted. */
export function mergeTimeRanges(ranges) {
  const sorted = (Array.isArray(ranges) ? ranges : [])
    .filter((r) => r && Number.isFinite(Number(r.start)) && Number.isFinite(Number(r.end)) && Number(r.end) > Number(r.start))
    .map((r) => ({ start: round4(r.start), end: round4(r.end) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 0.0001) {
      if (r.end > last.end) last.end = r.end;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/**
 * The ranges where one asset is used on the timeline (clips whose
 * assetId matches — the same set the asset manager's usage list
 * shows), merged into time order.
 * Returns { ranges: [{start, end}], clipCount, totalSec }.
 */
export function collectUsageRanges(clips, assetId) {
  const id = String(assetId || '');
  const raw = [];
  let clipCount = 0;
  for (const clip of Array.isArray(clips) ? clips : []) {
    if (!clip || typeof clip !== 'object') continue;
    if (String(clip.assetId || '') !== id) continue;
    const s = Number(clip.startTime) || 0;
    const e = Number(clip.endTime) || 0;
    if (!(e > s)) continue;
    clipCount++;
    raw.push({ start: s, end: e });
  }
  const ranges = mergeTimeRanges(raw);
  const totalSec = ranges.reduce((sum, r) => sum + (r.end - r.start), 0);
  return { ranges, clipCount, totalSec: round3(totalSec) };
}

// --- Asset requests ------------------------------------------------------------------

function normalizeRequestRanges(rawRanges) {
  if (!Array.isArray(rawRanges)) return { ranges: [], error: null };
  const ranges = [];
  for (const r of rawRanges) {
    const start = Number(r?.start);
    const end = Number(r?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start) || start < 0) {
      return { ranges: [], error: 'ranges には start < end（0以上）の数値を指定してください' };
    }
    ranges.push({ start: round4(start), end: round4(end) });
  }
  return { ranges, error: null };
}

function normalizeIdList(raw, label) {
  if (!Array.isArray(raw)) return { ids: [], error: `${label} は素材IDの配列で指定してください` };
  const ids = [];
  const seen = new Set();
  for (const v of raw) {
    const id = String(v || '').trim();
    if (!id) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length === 0) return { ids: [], error: `${label} に有効な素材IDがありません` };
  return { ids, error: null };
}

/**
 * Reconcile a planned catalog with what a writer ACTUALLY wrote
 * (v7.0.23, audit F3). `writtenAssetIds` is the set of asset IDs
 * whose entity (video bytes / audio bytes / image PNG) really
 * landed in the ZIP. An asset the plan claimed as included but
 * that could not be written (broken SE with no bytes, video with
 * no mediaBlob, image with no canvas) is flipped to
 * included:false and marked missing:true, so a receiving AI can
 * tell "not in this part" from "exists in no part". Returns a new
 * catalog object; the input is not mutated.
 */
export function reconcileCatalogIncluded(catalog, writtenAssetIds) {
  if (!catalog || !Array.isArray(catalog.assets)) return catalog;
  const written = new Set([...(writtenAssetIds || [])].map(String));
  return {
    ...catalog,
    assets: catalog.assets.map((entry) => {
      if (!entry?.included) return entry;
      if (written.has(String(entry.id))) return entry;
      return { ...entry, included: false, missing: true };
    }),
  };
}

/**
 * Extract candidate JSON objects from pasted AI text, the same way
 * the patch flow's extractJsonFromText does (v7.0.23, audit F2):
 * direct parse, then every ```json fenced block, then the
 * outermost { ... } span. Yields parsed objects in that order.
 */
function* extractJsonCandidates(text) {
  try {
    yield JSON.parse(text);
    return;
  } catch (_) {}
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let m;
  while ((m = fenceRe.exec(text)) !== null) {
    try {
      yield JSON.parse(m[1].trim());
    } catch (_) {}
  }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      yield JSON.parse(text.slice(firstBrace, lastBrace + 1));
    } catch (_) {}
  }
}

/**
 * Parse an AI asset-request JSON (string or object).
 * Returns null when the input is not an asset request at all (the
 * caller falls through to the normal patch flow), { ok: false,
 * error } when the format matches but the content is malformed, and
 * { ok: true, request } with the normalized request:
 *   { baseName, pack: { assetIds, ranges } | null,
 *     usageVideoAssetIds: [ids] }
 *
 * String input may carry a code fence and/or preamble/postamble
 * prose (the way AI chat answers actually arrive) — detection
 * extracts the JSON the same way the patch flow does. Text that
 * mentions the request format but cannot be parsed into a valid
 * request is an explicit error, NEVER null: falling through would
 * hand it to the patch flow, whose full project.json mode can wipe
 * the timeline (v7.0.22 audit F2).
 */
export function parseAssetRequest(input) {
  let obj = input;
  if (typeof input === 'string') {
    const text = input.trim();
    obj = null;
    for (const candidate of extractJsonCandidates(text)) {
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate) && candidate.format === ASSET_REQUEST_FORMAT) {
        obj = candidate;
        break;
      }
    }
    if (!obj) {
      if (text.includes(ASSET_REQUEST_FORMAT)) {
        return {
          ok: false,
          error: 'AIリクエストJSONを読み取れませんでした。JSON部分だけを貼り付けるか、形式を確認してください',
        };
      }
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (obj.format !== ASSET_REQUEST_FORMAT) return null;

  const baseName = typeof obj.baseName === 'string' && obj.baseName.trim() ? obj.baseName.trim() : null;

  let pack = null;
  const rawPack =
    obj.pack && typeof obj.pack === 'object'
      ? obj.pack
      : Array.isArray(obj.assetIds)
        ? { assetIds: obj.assetIds, ranges: obj.ranges }
        : null;
  if (rawPack) {
    const { ids, error } = normalizeIdList(rawPack.assetIds, 'pack.assetIds');
    if (error) return { ok: false, error };
    const { ranges, error: rangeError } = normalizeRequestRanges(rawPack.ranges);
    if (rangeError) return { ok: false, error: rangeError };
    pack = { assetIds: ids, ranges };
  }

  let usageVideoAssetIds = [];
  const rawUsage =
    obj.usageVideos && typeof obj.usageVideos === 'object' && !Array.isArray(obj.usageVideos)
      ? obj.usageVideos.assetIds
      : Array.isArray(obj.usageVideos)
        ? obj.usageVideos
        : null;
  if (rawUsage !== null && rawUsage !== undefined) {
    const { ids, error } = normalizeIdList(rawUsage, 'usageVideos.assetIds');
    if (error) return { ok: false, error };
    usageVideoAssetIds = ids;
  }

  if (!pack && usageVideoAssetIds.length === 0) {
    return {
      ok: false,
      error: '要求に pack（素材ID）も usageVideos（素材ID）も含まれていません',
    };
  }
  return { ok: true, request: { baseName, pack, usageVideoAssetIds } };
}

/**
 * Turn a normalized request into a visible execution plan.
 * `videoBytesPerSec` estimates usage-video file sizes.
 * Plan shape:
 *   { baseName,
 *     pack: null | { assetIds (found, request order), missingIds,
 *                    ranges (clamped), clipCount, estimatedBytes,
 *                    fileName },
 *     usageVideos: [{ assetId, found, name, clipCount, rangeCount,
 *                     ranges, totalSec, estimatedBytes,
 *                     fileNameStem }],
 *     missingAssetIds: [...] }
 */
export function buildAssetRequestPlan(request, {
  deck = [],
  clips = [],
  assetBytes = new Map(),
  duration = 0,
  projectName = '',
  videoBytesPerSec = (6_000_000 + 128_000) / 8,
  fixedOverheadBytes = 8192,
} = {}) {
  const deckById = new Map((deck || []).map((d) => [String(d.id), d]));
  const bytesOf = (id) => Math.max(0, Number(assetBytes.get(String(id))) || 0);
  const baseName = sanitizeSplitBaseName(request?.baseName || projectName || 'project', 'project');
  const totalDur = Math.max(0, Number(duration) || 0);
  const missing = new Set();

  let pack = null;
  if (request?.pack) {
    const foundIds = [];
    const missingIds = [];
    for (const id of request.pack.assetIds) {
      if (deckById.has(String(id))) foundIds.push(String(id));
      else {
        missingIds.push(String(id));
        missing.add(String(id));
      }
    }
    const ranges = mergeTimeRanges(
      (request.pack.ranges || []).map((r) => ({
        start: Math.max(0, Math.min(totalDur, r.start)),
        end: Math.max(0, Math.min(totalDur, r.end)),
      }))
    ).filter((r) => r.end - r.start >= 0.05);
    let clipJsonBytes = 0;
    let clipCount = 0;
    if (ranges.length > 0 && foundIds.length > 0) {
      const foundSet = new Set(foundIds);
      const kept = [];
      for (const range of ranges) {
        const { clips: sliced } = sliceClipsForRange(clips, range.start, range.end, {});
        for (const clip of sliced) {
          const uses = collectClipAssetIds(clip);
          let hit = false;
          for (const id of uses) {
            if (foundSet.has(String(id))) {
              hit = true;
              break;
            }
          }
          if (!hit) continue;
          // Keep ABSOLUTE timeline times: shift back by the range
          // start (sliceClipsForRange zero-based them).
          kept.push({
            ...clip,
            startTime: round4((Number(clip.startTime) || 0) + range.start),
            endTime: round4((Number(clip.endTime) || 0) + range.start),
          });
        }
      }
      clipCount = kept.length;
      clipJsonBytes = utf8Bytes(JSON.stringify(kept));
      pack = { ranges, clipCount, clips: kept };
    } else {
      pack = { ranges, clipCount: 0, clips: [] };
    }
    let estimated = Math.max(0, Number(fixedOverheadBytes) || 0) + clipJsonBytes;
    for (const id of foundIds) {
      estimated += bytesOf(id) + PER_ASSET_META_BYTES + ZIP_ENTRY_OVERHEAD_BYTES;
    }
    pack.assetIds = foundIds;
    pack.missingIds = missingIds;
    pack.estimatedBytes = estimated;
    pack.fileName = diffPackFileName(baseName);
  }

  const usageVideos = [];
  const usedStems = new Set();
  for (const rawId of request?.usageVideoAssetIds || []) {
    const id = String(rawId);
    const item = deckById.get(id);
    if (!item) {
      missing.add(id);
      usageVideos.push({
        assetId: id,
        found: false,
        name: '',
        clipCount: 0,
        rangeCount: 0,
        ranges: [],
        totalSec: 0,
        estimatedBytes: 0,
        fileNameStem: '',
      });
      continue;
    }
    const usage = collectUsageRanges(clips, id);
    let stem = usageVideoFileStem(item.name || id);
    if (usedStems.has(stem)) {
      let n = 2;
      while (usedStems.has(`${stem}_${n}`)) n++;
      stem = `${stem}_${n}`;
    }
    usedStems.add(stem);
    usageVideos.push({
      assetId: id,
      found: true,
      name: item.name || id,
      clipCount: usage.clipCount,
      rangeCount: usage.ranges.length,
      ranges: usage.ranges,
      totalSec: usage.totalSec,
      estimatedBytes: Math.ceil(usage.totalSec * Math.max(1, Number(videoBytesPerSec) || 1)),
      fileNameStem: stem,
    });
  }

  return { baseName, pack, usageVideos, missingAssetIds: [...missing] };
}
