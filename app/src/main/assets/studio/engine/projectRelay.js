// ---------------------------------------------------------------------------
// Project range slice & append (v6.20.30) — relay co-production.
//
// Two operations that treat a project as relay batons:
//
//   1. Range slice ("区間の切り出し"): export the time range
//      [startSec, endSec) of the current project as a STANDALONE
//      project ZIP. Clips are shifted so the range starts at 0, clips
//      crossing a boundary are trimmed AT the boundary (start/end
//      clamped; keyframes and assetSwaps are shifted and out-of-range
//      entries dropped; the visual state at the cut point is kept by
//      evaluating it into a new first keyframe, the same approach as
//      the timeline's split-clip). Only assets referenced by the kept
//      clips are included. The main track carries only the range
//      (see planAudioRangeSlice + the ZIP builder in projectArchive.js:
//      MP3 segments are byte-sliced at frame boundaries, other formats
//      fall back to a PCM slice).
//
//   2. Append ("続きの連結"): import another project ZIP and append it
//      at the end of the current project. Its clips shift by the
//      current duration, its main-audio segments chain onto
//      audio.files[], and any asset / clip / group ID that collides
//      with an existing ID is re-minted on the INCOMING side with every
//      reference (assetId, groupId, parentId, assetSwaps, autoBlink /
//      autoLipSync, rig expressions / poses, jointCut) rewritten to
//      match — no dangling references. The incoming stills
//      (サムネイル作成, v6.20.36) ride along too (v6.20.38): still IDs
//      that collide are re-minted and their asset references
//      (background / image layer / frame child) follow the asset remap.
//
// Everything in this module is pure logic over plain project objects
// (the runtime clip / deck shapes), so it is node-testable without a
// DOM. The stateful ZIP work lives in projectArchive.js
// (exportProjectRangeZip) and app.js (append handler).
// ---------------------------------------------------------------------------

import {
  evaluateClipTransform,
  evaluateClipColorKeys,
  evaluateClipFlexLag,
  evaluateClipFilters,
  evaluateClipZIndex,
  evaluateClipZMode,
} from './renderer.js?ver=8.4.2';
import { carrySwapsAtCut } from './assetMorph.js?ver=8.4.2';
import { flexAltAssetIds, remapFlexAltAssets, sliceFlexBone } from './flexBone.js?ver=8.4.2';
import { parseMp3Frames, segmentRangesInWindow } from './mainSegments.js?ver=8.4.2';
import { normalizeStills } from './stillsModel.js?ver=8.4.2';
import { normalizeReferences, planReferenceImport, referenceEntrySize } from './referencesModel.js?ver=8.4.2';

function round4(num) {
  return Math.round((Number(num) || 0) * 10000) / 10000;
}
function round3(num) {
  return Math.round((Number(num) || 0) * 1000) / 1000;
}

/** Shortest clip the project format can represent (import clamps to it). */
export const RELAY_MIN_CLIP_SEC = 0.05;

// --- Asset reference collection ----------------------------------------------

/**
 * Every deck asset ID a runtime clip references: its own assetId,
 * assetSwaps targets, autoBlink / autoLipSync part IDs and rig
 * expression part values. (Expression part KEYS and pose transform
 * keys are clip IDs, not asset IDs.)
 */
export function collectClipAssetIds(clip) {
  const ids = new Set();
  if (!clip || typeof clip !== 'object') return ids;
  if (clip.assetId) ids.add(String(clip.assetId));
  if (Array.isArray(clip.assetSwaps)) {
    for (const sw of clip.assetSwaps) {
      if (sw?.assetId) ids.add(String(sw.assetId));
    }
  }
  for (const cfg of [clip.autoBlink, clip.autoLipSync]) {
    if (cfg && typeof cfg === 'object') {
      for (const key of ['openId', 'halfId', 'closedId']) {
        if (cfg[key]) ids.add(String(cfg[key]));
      }
    }
  }
  for (const id of flexAltAssetIds(clip)) ids.add(id); // v8.4.1: 曲がりに合わせて出す別の絵
  if (Array.isArray(clip.expressions)) {
    for (const ex of clip.expressions) {
      if (ex?.parts && typeof ex.parts === 'object') {
        for (const aid of Object.values(ex.parts)) {
          if (aid) ids.add(String(aid));
        }
      }
    }
  }
  return ids;
}

/**
 * v8.1.12: the same collection over a whole timeline — the single
 * source of truth for "is this deck asset used". Judging by
 * clip.assetId alone deleted expression / blink / lip-sync images
 * from the asset manager's 未使用削除. A new clip field that holds an
 * asset ID must be added to collectClipAssetIds() above.
 */
export function collectTimelineAssetIds(clips) {
  const ids = new Set();
  for (const clip of clips || []) for (const id of collectClipAssetIds(clip)) ids.add(id);
  return ids;
}

// --- Range slice ---------------------------------------------------------------

/**
 * The source-video time shown by a video clip at absolute time
 * `absTime`, replicating the split-clip math in app.js
 * (fit / hold / loop over [videoTrimStart, videoTrimEnd]).
 */
export function videoTimeAt(clip, assetDuration, absTime) {
  const vidDur = Math.max(0.05, Number(assetDuration) || 0);
  const tStart = Math.max(0, Math.min(vidDur - 0.02, Number(clip.videoTrimStart ?? 0) || 0));
  let tEnd = clip.videoTrimEnd !== undefined ? Number(clip.videoTrimEnd) : vidDur;
  if (!Number.isFinite(tEnd)) tEnd = vidDur;
  tEnd = Math.max(tStart + 0.02, Math.min(vidDur, tEnd));
  const segDur = Math.max(0.02, tEnd - tStart);
  const clipDur = Math.max(0.02, (Number(clip.endTime) || 0) - (Number(clip.startTime) || 0));
  const rel = (Number(absTime) || 0) - (Number(clip.startTime) || 0);
  const loopMode = clip.videoLoopMode || 'fit';
  let t;
  if (loopMode === 'hold') {
    t = Math.min(tEnd, tStart + rel);
  } else if (loopMode === 'loop') {
    t = tStart + (((rel % segDur) + segDur) % segDur);
  } else {
    t = tStart + (rel / clipDur) * segDur;
  }
  return Math.max(tStart, Math.min(tEnd, t));
}

function sliceKeyframes(clip, windowStartAbs, shift, newDur) {
  const kfs = (Array.isArray(clip.keyframes) ? clip.keyframes : [])
    .filter((k) => k && typeof k === 'object')
    .slice()
    .sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
  if (kfs.length === 0) return [];
  const kept = [];
  const hasBefore = kfs.some((k) => (Number(k.time) || 0) < shift - 0.0001);
  const hasAtStart = kfs.some((k) => Math.abs((Number(k.time) || 0) - shift) <= 0.0001);
  if (shift > 0.0001 && (hasBefore || !hasAtStart)) {
    // Preserve the evaluated state at the cut point as the new first
    // keyframe (same approach as the timeline split): without it the
    // trimmed clip would restart its animation from the base transform.
    const tr = evaluateClipTransform(clip, windowStartAbs);
    const boundary = {
      id: `${clip.id}-slice-k0`,
      time: 0,
      x: Math.round(tr.x ?? clip.x ?? 0),
      y: Math.round(tr.y ?? clip.y ?? 0),
      scale: round4(tr.scale ?? clip.scale ?? 1),
      scaleX: round4(tr.scaleX ?? clip.scaleX ?? 1),
      scaleY: round4(tr.scaleY ?? clip.scaleY ?? 1),
      rotation: round4(tr.rotation ?? clip.rotation ?? 0),
      skewX: round4(tr.skewX ?? clip.skewX ?? 0),
      skewY: round4(tr.skewY ?? clip.skewY ?? 0),
      opacity: round4(tr.opacity ?? clip.opacity ?? 1),
      easing: 'linear',
    };
    if (kfs.some((k) => k.zIndex !== undefined && k.zIndex !== null)) {
      boundary.zIndex = Math.round(evaluateClipZIndex(clip, windowStartAbs));
      boundary.zMode = evaluateClipZMode(clip, windowStartAbs);
    }
    if (kfs.some((k) => k.filters && typeof k.filters === 'object')) {
      boundary.filters = evaluateClipFilters(clip, windowStartAbs);
    }
    if (kfs.some((k) => Array.isArray(k.colorKeys))) {
      boundary.colorKeys = evaluateClipColorKeys(clip, windowStartAbs);
    }
    const firstKf = kfs[0];
    if (firstKf.mask && typeof firstKf.mask === 'object' && !boundary.mask) {
      boundary.mask = firstKf.mask;
    }
    kept.push(boundary);
  }
  for (const kf of kfs) {
    const t = (Number(kf.time) || 0) - shift;
    if (t <= 0.0001) continue; // at/before the window start: covered above
    if (t > newDur + 0.0001) continue; // past the window end
    kept.push({ ...kf, time: round4(Math.min(t, newDur)) });
  }
  return kept;
}

function sliceAssetSwaps(clip, shift, newDur) {
  const swaps = (Array.isArray(clip.assetSwaps) ? clip.assetSwaps : [])
    .filter((s) => s && typeof s === 'object')
    .slice()
    .sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
  if (swaps.length === 0) return [];
  // The swap active at the cut point becomes the time-0 swap (mirrors
  // the timeline split), later swaps shift by the cut amount.
  // v8.1.13: 途中の角度で止めている切替は、相手の絵も一緒に 0 秒へ置く（carrySwapsAtCut）
  const head = carrySwapsAtCut({ ...clip, assetSwaps: swaps }, shift);
  const rest = [];
  for (const sw of swaps) {
    const t = Number(sw.time) || 0;
    if (t > shift + 0.0001 && t - shift <= newDur + 0.0001) {
      rest.push({ ...sw, time: round4(Math.min(t - shift, newDur)) });
    }
  }
  return [...head, ...rest];
}

/**
 * Slice runtime clips to the range [startSec, endSec).
 * Returns { clips, usedAssetIds, groupIds }:
 *  - clips fully inside keep everything (times shift by -startSec);
 *  - clips crossing a boundary are trimmed at the boundary;
 *  - clips outside (or trimmed below the representable minimum) are
 *    dropped;
 *  - references to clips that did not survive (parentId, rig
 *    expression / pose keys, jointCut) are removed, never left
 *    dangling.
 * `videoDurations` is an optional Map(assetId -> seconds) used to
 * retarget videoTrimStart/End of trimmed video clips.
 */
export function sliceClipsForRange(clips, startSec, endSec, { videoDurations = null } = {}) {
  const s = Math.max(0, Number(startSec) || 0);
  const e = Number(endSec) || 0;
  const out = [];
  const keptIds = new Set();
  if (!(e > s)) return { clips: out, usedAssetIds: new Set(), groupIds: new Set() };
  const clipById = new Map((Array.isArray(clips) ? clips : []).filter((c) => c && typeof c === 'object').map((c) => [c.id, c]));

  for (const clip of Array.isArray(clips) ? clips : []) {
    if (!clip || typeof clip !== 'object') continue;
    const cs = Number(clip.startTime) || 0;
    const ce = Number(clip.endTime) || 0;
    if (ce <= s + 0.0001 || cs >= e - 0.0001) continue;
    const ns = Math.max(cs, s);
    const ne = Math.min(ce, e);
    const newDur = ne - ns;
    if (newDur < RELAY_MIN_CLIP_SEC - 1e-9) continue;
    const fullyInside = cs >= s - 0.0001 && ce <= e + 0.0001;
    const shift = ns - cs;
    const next = { ...clip, startTime: round4(ns - s), endTime: round4(ne - s) };

    if (fullyInside) {
      if (Array.isArray(clip.keyframes)) next.keyframes = clip.keyframes.slice();
      if (Array.isArray(clip.assetSwaps)) next.assetSwaps = clip.assetSwaps.slice();
    } else {
      next.keyframes = sliceKeyframes(clip, ns, shift, newDur);
      const swaps = sliceAssetSwaps(clip, shift, newDur);
      if (swaps.length > 0) next.assetSwaps = swaps;
      else delete next.assetSwaps;
      // v8.4.0: しなるボーンのキーをずらし、切れ目での先の遅れを引き継ぐ
      if (clip.flexBone && shift > 0.0001) next.flexBone = sliceFlexBone(clip, shift, (t) => evaluateClipFlexLag(clip, clipById, t));
      if (shift > 0.0001) {
        // The base transform follows the evaluated state at the cut,
        // and an entrance transition must not replay mid-clip.
        const tr = evaluateClipTransform(clip, ns);
        next.x = Math.round(tr.x ?? clip.x ?? 0);
        next.y = Math.round(tr.y ?? clip.y ?? 0);
        next.scale = round4(tr.scale ?? clip.scale ?? 1);
        next.scaleX = round4(tr.scaleX ?? clip.scaleX ?? 1);
        next.scaleY = round4(tr.scaleY ?? clip.scaleY ?? 1);
        next.rotation = round4(tr.rotation ?? clip.rotation ?? 0);
        next.skewX = round4(tr.skewX ?? clip.skewX ?? 0);
        next.skewY = round4(tr.skewY ?? clip.skewY ?? 0);
        next.opacity = round4(tr.opacity ?? clip.opacity ?? 1);
        next.transitionIn = 'cut';
      }
      const vidDur = videoDurations?.get?.(String(clip.assetId));
      if (vidDur !== undefined && (clip.videoTrimStart !== undefined || clip.videoTrimEnd !== undefined || clip.videoLoopMode)) {
        let ntStart = videoTimeAt(clip, vidDur, ns);
        let ntEnd = videoTimeAt(clip, vidDur, ne);
        if (ntEnd - ntStart < 0.02) ntEnd = Math.min(vidDur, ntStart + 0.02);
        next.videoTrimStart = round3(ntStart);
        next.videoTrimEnd = round3(ntEnd);
      }
    }
    keptIds.add(String(clip.id));
    out.push(next);
  }

  // Second pass: drop references to clips that did not survive.
  for (const clip of out) {
    if (clip.parentId && !keptIds.has(String(clip.parentId))) delete clip.parentId;
    if (clip.jointCut && clip.jointCut.childId && !keptIds.has(String(clip.jointCut.childId))) {
      delete clip.jointCut;
    }
    if (Array.isArray(clip.expressions)) {
      clip.expressions = clip.expressions.map((ex) => {
        if (!ex?.parts || typeof ex.parts !== 'object') return ex;
        const parts = {};
        for (const [cid, aid] of Object.entries(ex.parts)) {
          if (keptIds.has(String(cid))) parts[cid] = aid;
        }
        return { ...ex, parts };
      });
    }
    if (Array.isArray(clip.poses)) {
      clip.poses = clip.poses.map((pose) => {
        if (!pose?.transforms || typeof pose.transforms !== 'object') return pose;
        const transforms = {};
        for (const [cid, tr] of Object.entries(pose.transforms)) {
          if (keptIds.has(String(cid))) transforms[cid] = tr;
        }
        return { ...pose, transforms };
      });
    }
  }

  const usedAssetIds = new Set();
  const groupIds = new Set();
  for (const clip of out) {
    for (const id of collectClipAssetIds(clip)) usedAssetIds.add(id);
    if (clip.groupId) groupIds.add(String(clip.groupId));
  }
  return { clips: out, usedAssetIds, groupIds };
}

// --- Main-audio range planning -------------------------------------------------

/**
 * Plan how the main track's segments cover the range [startSec,
 * endSec): one entry per overlapped segment, in chain order.
 * mode 'whole' reuses the segment as-is; mode 'sub' covers only
 * [localFrom, localTo) of that segment.
 */
export function planAudioRangeSlice(segments, startSec, endSec) {
  const ranges = segmentRangesInWindow(segments, startSec, endSec);
  return ranges.map((r) => {
    const seg = segments[r.index];
    const dur = Math.max(0, Number(seg?.duration) || 0);
    const localFrom = r.from - r.segmentStart;
    const localTo = r.to - r.segmentStart;
    const whole = localFrom <= 0.0001 && localTo >= dur - 0.0001;
    return {
      index: r.index,
      mode: whole ? 'whole' : 'sub',
      localFrom: round4(Math.max(0, localFrom)),
      localTo: round4(Math.min(dur, localTo)),
    };
  });
}

/**
 * Byte-slice an MP3 segment to the local window [localFrom, localTo)
 * at frame boundaries, WITHOUT decoding. `segmentDuration` is the
 * timeline truth for the segment; frame selection maps the window
 * onto the parsed stream proportionally (for frame-planned segments
 * the two agree exactly). Returns { bytes, duration } — duration is
 * the frame-exact length of the slice (samples / sampleRate), which
 * can differ from the requested window by under one frame — or null
 * when the bytes are not a parseable MP3 stream.
 */
export function sliceMp3SegmentBytes(bytes, localFrom, localTo, segmentDuration) {
  if (!bytes || bytes.length < 8) return null;
  const parsed = parseMp3Frames(bytes);
  if (!parsed) return null;
  const dur = Number(segmentDuration) > 0 ? Number(segmentDuration) : parsed.durationSec;
  if (!(dur > 0)) return null;
  const totalSamples = parsed.totalSamples;
  const sampleStart = Math.max(0, Math.floor((Math.max(0, Number(localFrom) || 0) / dur) * totalSamples));
  const sampleEnd = Math.min(totalSamples, Math.ceil(((Number(localTo) || 0) / dur) * totalSamples));
  if (sampleEnd <= sampleStart) return null;
  let acc = 0;
  let first = -1;
  let last = -1;
  let selectedSamples = 0;
  for (let i = 0; i < parsed.frames.length; i++) {
    const f = parsed.frames[i];
    const fs = acc;
    const fe = acc + f.samples;
    acc = fe;
    if (fe > sampleStart && fs < sampleEnd) {
      if (first < 0) first = i;
      last = i;
      selectedSamples += f.samples;
    }
  }
  if (first < 0 || last < first) return null;
  const startByte = parsed.frames[first].offset;
  const endByte = parsed.frames[last].offset + parsed.frames[last].length;
  return {
    bytes: bytes.subarray(startByte, endByte),
    duration: selectedSamples / parsed.sampleRate,
    sampleRate: parsed.sampleRate,
  };
}

// --- Append (ID remap + time shift) --------------------------------------------

/**
 * Build the re-mint map for incoming IDs: IDs that collide with
 * `existingIds` (or with an earlier incoming ID) map to
 * `${id}-r2`, `${id}-r3`, ... Non-colliding IDs are absent from the
 * map (they keep their ID).
 */
export function buildIdRemap(existingIds, incomingIds) {
  const used = new Set(existingIds || []);
  const map = new Map();
  for (const rawId of incomingIds || []) {
    const id = String(rawId);
    if (!used.has(id)) {
      used.add(id);
      continue;
    }
    let n = 2;
    let candidate = `${id}-r${n}`;
    while (used.has(candidate)) {
      n++;
      candidate = `${id}-r${n}`;
    }
    map.set(id, candidate);
    used.add(candidate);
  }
  return map;
}

function remapCfgIds(cfg, assetMap) {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const next = { ...cfg };
  for (const key of ['openId', 'halfId', 'closedId']) {
    if (next[key] && assetMap.has(String(next[key]))) next[key] = assetMap.get(String(next[key]));
  }
  return next;
}

/**
 * Prepare an imported project for appending to the current one.
 *
 * `incoming` is the importProjectZip result shape ({ deck, clips,
 * groupNames, assetGroups, sceneGroups, stills, references }); `existing` carries
 * the current project's ID sets ({ assetIds, clipIds, groupIds, kfIds,
 * assetGroupIds, sceneGroupIds, stillIds, referenceIds }); `timeOffset` is the
 * current track duration. Returns remapped + shifted { deck, clips,
 * groupNames, assetGroups, sceneGroups, stills, references, stats } whose references are
 * internally consistent and collision-free against `existing`.
 * References pointing at clips that are not part of the appendage
 * (e.g. dropped at import) are removed rather than left dangling.
 */
export function remapAppendedProject({ incoming, existing, timeOffset }) {
  const offset = Math.max(0, Number(timeOffset) || 0);
  const inDeck = Array.isArray(incoming?.deck) ? incoming.deck : [];
  const inClips = Array.isArray(incoming?.clips) ? incoming.clips : [];
  const inGroupNames = incoming?.groupNames && typeof incoming.groupNames === 'object' ? incoming.groupNames : {};
  const inAssetGroups = Array.isArray(incoming?.assetGroups) ? incoming.assetGroups : [];
  const inSceneGroups = Array.isArray(incoming?.sceneGroups) ? incoming.sceneGroups : [];
  const inStills = normalizeStills(incoming?.stills);
  const inReferences = normalizeReferences(incoming?.references);

  const assetMap = buildIdRemap(existing?.assetIds, inDeck.map((d) => d.id));
  const clipMap = buildIdRemap(existing?.clipIds, inClips.map((c) => c.id));
  const incomingGroupIds = new Set(Object.keys(inGroupNames));
  for (const c of inClips) {
    if (c?.groupId) incomingGroupIds.add(String(c.groupId));
  }
  const groupMap = buildIdRemap(existing?.groupIds, [...incomingGroupIds]);
  const assetGroupMap = buildIdRemap(existing?.assetGroupIds, inAssetGroups.map((g) => g.id));
  const sceneGroupMap = buildIdRemap(existing?.sceneGroupIds, inSceneGroups.map((g) => g.id));
  const stillMap = buildIdRemap(existing?.stillIds, inStills.map((s) => s.id));
  const referenceMap = buildIdRemap(existing?.referenceIds, inReferences.map((r) => r.id));

  const mapAsset = (id) => (id && assetMap.has(String(id)) ? assetMap.get(String(id)) : id);
  const mapClip = (id) => (id && clipMap.has(String(id)) ? clipMap.get(String(id)) : id);
  const mapGroup = (id) => (id && groupMap.has(String(id)) ? groupMap.get(String(id)) : id);

  const deck = inDeck.map((item) =>
    item && assetMap.has(String(item.id)) ? { ...item, id: assetMap.get(String(item.id)) } : item
  );

  const finalClipIds = new Set(inClips.map((c) => String(mapClip(c.id))));
  const usedKfIds = new Set(existing?.kfIds || []);
  const clips = inClips.map((clip) => {
    if (!clip || typeof clip !== 'object') return clip;
    const out = { ...clip };
    out.id = mapClip(clip.id);
    out.assetId = mapAsset(clip.assetId);
    if (clip.groupId) out.groupId = mapGroup(clip.groupId);
    if (clip.parentId) {
      const mapped = mapClip(clip.parentId);
      if (finalClipIds.has(String(mapped))) out.parentId = mapped;
      else delete out.parentId;
    }
    out.startTime = round4((Number(clip.startTime) || 0) + offset);
    out.endTime = round4((Number(clip.endTime) || 0) + offset);
    if (Array.isArray(clip.keyframes)) {
      out.keyframes = clip.keyframes.map((kf, idx) => {
        if (!kf || typeof kf !== 'object') return kf;
        let kfId = kf.id;
        if (kfId && usedKfIds.has(String(kfId))) {
          kfId = `kf-${out.id}-${idx + 1}`;
          let n = 2;
          while (usedKfIds.has(kfId)) {
            kfId = `kf-${out.id}-${idx + 1}-${n}`;
            n++;
          }
        }
        if (kfId) usedKfIds.add(String(kfId));
        return kfId === kf.id ? kf : { ...kf, id: kfId };
      });
    }
    if (Array.isArray(clip.assetSwaps)) {
      out.assetSwaps = clip.assetSwaps.map((sw) =>
        sw && typeof sw === 'object' ? { ...sw, assetId: mapAsset(sw.assetId) } : sw
      );
    }
    if (clip.flexBone) out.flexBone = remapFlexAltAssets(clip.flexBone, mapAsset); // v8.4.1
    if (clip.autoBlink) out.autoBlink = remapCfgIds(clip.autoBlink, assetMap);
    if (clip.autoLipSync) out.autoLipSync = remapCfgIds(clip.autoLipSync, assetMap);
    if (clip.jointCut && clip.jointCut.childId) {
      const mapped = mapClip(clip.jointCut.childId);
      if (finalClipIds.has(String(mapped))) out.jointCut = { ...clip.jointCut, childId: mapped };
      else delete out.jointCut;
    }
    if (Array.isArray(clip.expressions)) {
      out.expressions = clip.expressions.map((ex) => {
        if (!ex?.parts || typeof ex.parts !== 'object') return ex;
        const parts = {};
        for (const [cid, aid] of Object.entries(ex.parts)) {
          const mappedCid = mapClip(cid);
          if (finalClipIds.has(String(mappedCid))) parts[mappedCid] = mapAsset(aid);
        }
        return { ...ex, parts };
      });
    }
    if (Array.isArray(clip.poses)) {
      out.poses = clip.poses.map((pose) => {
        if (!pose?.transforms || typeof pose.transforms !== 'object') return pose;
        const transforms = {};
        for (const [cid, tr] of Object.entries(pose.transforms)) {
          const mappedCid = mapClip(cid);
          if (finalClipIds.has(String(mappedCid))) transforms[mappedCid] = tr;
        }
        return { ...pose, transforms };
      });
    }
    return out;
  });

  const groupNames = {};
  for (const [gid, name] of Object.entries(inGroupNames)) {
    groupNames[mapGroup(gid)] = name;
  }
  // v8.1.7: プロジェクト定義エフェクトセットは名前で引くためID振り直し不要。
  // 連結時は相手側の定義をそのまま持ち込む（同名は相手側が勝つ）。
  const effectSets =
    incoming?.effectSets && typeof incoming.effectSets === 'object'
      ? { ...incoming.effectSets }
      : {};
  const assetGroups = inAssetGroups.map((g) => ({
    ...g,
    id: assetGroupMap.has(String(g.id)) ? assetGroupMap.get(String(g.id)) : g.id,
    assetIds: (Array.isArray(g.assetIds) ? g.assetIds : []).map((id) => mapAsset(id)),
  }));
  const sceneGroups = inSceneGroups.map((g) => ({
    ...g,
    id: sceneGroupMap.has(String(g.id)) ? sceneGroupMap.get(String(g.id)) : g.id,
    groupIds: (Array.isArray(g.groupIds) ? g.groupIds : []).map((id) => mapGroup(id)),
  }));

  // v6.20.38: stills are time-independent, so they append as-is apart
  // from ID re-minting and asset-reference remapping. Dropping them
  // here silently deleted the other project's thumbnails on append.
  const stills = inStills.map((still) => ({
    ...still,
    id: stillMap.has(String(still.id)) ? stillMap.get(String(still.id)) : still.id,
    background: still.background?.assetId
      ? { ...still.background, assetId: mapAsset(still.background.assetId) }
      : still.background,
    layers: still.layers.map((layer) => {
      if (layer.type === 'image' && layer.assetId) {
        return { ...layer, assetId: mapAsset(layer.assetId) };
      }
      if (layer.type === 'frame' && layer.childAssetId) {
        return { ...layer, childAssetId: mapAsset(layer.childAssetId) };
      }
      return layer;
    }),
  }));

  // v6.20.39: references are project-global documents (song info,
  // character sheets) with no internal cross-references, so they append
  // as-is apart from ID re-minting. Text bodies and image Blobs ride
  // along by reference — nothing is copied or re-encoded.
  // v7.0.1: the combined list must respect the reference caps
  // (50 items / 32MB total). Appending past the cap used to look fine
  // in the UI and then silently lose the overflow at the next save
  // (normalizeReferences on the save path). Truncate HERE, against the
  // existing side's count/bytes, and report the drop in stats so the
  // caller can tell the user. `existing.referenceCount` /
  // `existing.referenceTotalBytes` carry the current side's load; when
  // only the ID set is known, its size stands in for the count.
  const existingRefCount =
    existing?.referenceCount !== undefined && existing?.referenceCount !== null
      ? Math.max(0, Number(existing.referenceCount) || 0)
      : existing?.referenceIds
        ? existing.referenceIds.size
        : 0;
  const existingRefBytes = Math.max(0, Number(existing?.referenceTotalBytes) || 0);
  const refPlan = planReferenceImport(
    inReferences.map((ref) => ({ kind: ref.kind, size: referenceEntrySize(ref) })),
    { initialCount: existingRefCount, initialBytes: existingRefBytes }
  );
  const keptReferences = inReferences.filter((_, i) => refPlan[i].accept);
  const droppedReferences = inReferences.length - keptReferences.length;
  const references = keptReferences.map((ref) => ({
    ...ref,
    id: referenceMap.has(String(ref.id)) ? referenceMap.get(String(ref.id)) : ref.id,
  }));

  return {
    deck,
    clips,
    groupNames,
    effectSets,
    assetGroups,
    sceneGroups,
    stills,
    references,
    stats: {
      remappedAssets: assetMap.size,
      remappedClips: clipMap.size,
      remappedGroups: groupMap.size,
      remappedStills: stillMap.size,
      remappedReferences: keptReferences.filter((ref) => referenceMap.has(String(ref.id))).length,
      addedAssets: deck.length,
      addedClips: clips.length,
      addedStills: stills.length,
      addedReferences: references.length,
      droppedReferences,
    },
  };
}
