// ---------------------------------------------------------------------------
// Split-part bulk open (v8.1.5) — validate a set of time-split part
// ZIPs and merge them back into ONE project.
//
// Background: the AI-sharing split save (projectSplit.js /
// exportProjectSplitZip) cuts a project into time parts, each a
// standalone project ZIP carrying the whole-project catalog.json
// and a splitInfo block in project.json. Until now the only way
// back was appending the parts one by one with "続きを連結する…".
// This module is the reverse door:
//
//   1. describeSplitPart / validateSplitPartSet (pure): read each
//      part's catalog + splitInfo, prove the files form ONE split
//      set (same catalog identity), order them by part number
//      WITHOUT trusting file names, and report what is missing or
//      foreign instead of silently opening a wrong timeline.
//   2. createSplitPartAccumulator / accumulateSplitPart (pure over
//      importProjectZip results): merge parts one at a time with
//      the append machinery (remapAppendedProject), with one
//      semantic difference from a relay append — the parts come
//      from the SAME project, so an asset / still / reference /
//      group ID that already exists is the SAME entity, not a
//      collision: duplicates are dropped (assets), stills and
//      references are kept once, groups reunite. Clip IDs keep
//      append semantics (a clip sliced at a part boundary exists
//      as two distinct clips that share an ID, so the later slice
//      is re-minted as usual).
//
// The stateful ZIP work (reading catalog.json / project.json,
// importing parts) lives in app.js / projectArchive.js; everything
// here is plain-object logic and node-testable.
// ---------------------------------------------------------------------------

import { remapAppendedProject } from './projectRelay.js?ver=8.4.2';
import { getMainSegments } from './mainSegments.js?ver=8.4.2';
import { referenceEntrySize } from './referencesModel.js?ver=8.4.2';

function round3(num) {
  return Math.round((Number(num) || 0) * 1000) / 1000;
}
function isObj(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

// --- Part descriptors ----------------------------------------------------------

/**
 * Fingerprint of the split set a catalog belongs to. Every part of
 * one split carries the SAME whole-project catalog (all assets, the
 * whole audio summary, the whole clip total), so the fingerprint is
 * built from exactly those shared fields — per-part fields (split
 * block, included flags) are excluded. `of` is included: parts from
 * a re-split of the same project into a different part count must
 * not mix.
 */
export function splitCatalogIdentity(catalog) {
  const c = isObj(catalog) ? catalog : {};
  const audio = isObj(c.audio)
    ? {
        name: String(c.audio.name || ''),
        duration: round3(c.audio.duration || 0),
        segments: Math.max(0, Number(c.audio.segments) || 0),
        size: Math.max(0, Number(c.audio.size) || 0),
      }
    : null;
  const assets = (Array.isArray(c.assets) ? c.assets : [])
    .map((a) => [String(a?.id ?? ''), String(a?.kind || ''), Math.max(0, Number(a?.size) || 0)])
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  return JSON.stringify({
    projectName: String(c.projectName || ''),
    of: Number(c.split?.of) || 0,
    audio,
    assets,
    clipsTotal: Number(c.clips?.total) || 0,
    stills: Number(c.stills?.count) || 0,
  });
}

function assetSignature(entry) {
  return `${String(entry?.kind || '')}:${Math.max(0, Number(entry?.size) || 0)}:${String(entry?.name || '')}`;
}

/**
 * Turn one file's parsed catalog.json (+ project.json, when the
 * caller read it) into a descriptor:
 *   { fileName, ok: true, part, of, projectName, range,
 *     audioDuration, identity, catalog }
 * or { fileName, ok: false, reason } when the file is not a usable
 * time-split part. Reasons are user-facing Japanese strings.
 */
export function describeSplitPart({ fileName = '', catalog = null, project = null } = {}) {
  const fail = (reason) => ({ fileName: String(fileName || ''), ok: false, reason });
  if (!isObj(catalog)) {
    return fail('catalog.json が無いため、分割パートとして扱えません');
  }
  if (catalog.format !== 'vermilion-studio-catalog') {
    return fail('catalog.json の形式が分割カタログではありません');
  }
  const split = catalog.split;
  if (!isObj(split)) {
    return fail('分割情報が無いため、分割パートではありません（通常のプロジェクトZIPです）');
  }
  if (split.mode !== 'time') {
    return fail(`時間分割のパートではありません（分割モード: ${String(split.mode || '不明')}）`);
  }
  const part = Number(split.part);
  const of = Number(split.of);
  if (!Number.isInteger(part) || !Number.isInteger(of) || part < 1 || of < 1 || part > of) {
    return fail(`パート番号が不正です（part=${String(split.part)} / of=${String(split.of)}）`);
  }
  const start = Number(split.range?.start);
  const end = Number(split.range?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start) || start < 0) {
    return fail('パートの時間範囲が不正です');
  }
  // project.json's splitInfo must agree with the catalog — the two
  // are written by the same export, so a disagreement means the
  // file was tampered with or mixed up.
  const si = isObj(project) ? project.splitInfo : null;
  if (si !== null && si !== undefined) {
    if (
      !isObj(si) ||
      si.mode !== 'time' ||
      Number(si.part) !== part ||
      Number(si.of) !== of ||
      Math.abs((Number(si.range?.start) || 0) - start) > 0.05 ||
      Math.abs((Number(si.range?.end) || 0) - end) > 0.05
    ) {
      return fail('project.json の splitInfo と catalog.json の分割情報が一致しません');
    }
  }
  return {
    fileName: String(fileName || ''),
    ok: true,
    part,
    of,
    projectName: String(catalog.projectName || ''),
    range: { start: round3(start), end: round3(end) },
    audioDuration: Math.max(0, Number(catalog.audio?.duration) || 0),
    identity: splitCatalogIdentity(catalog),
    catalog,
  };
}

// --- Set validation --------------------------------------------------------------

/**
 * Validate a list of descriptors into an open plan:
 *   { status: 'complete' | 'partial' | 'invalid', complete,
 *     projectName, of, totalDuration,
 *     ordered: [descriptors in part order — the parts to open],
 *     missingParts: [n], missingRuns: [{ parts: [n..], start, end }],
 *     problems: [{ fileName, reason }],   // excluded files
 *     warnings: [{ fileName, reason }] } // kept, but suspicious
 *
 * Files that are not split parts, parts of another project,
 * duplicate part numbers and catalog-inconsistent parts land in
 * `problems` and are NEVER opened. Missing part ranges are
 * inferred from the neighbours (first missing part starts at 0,
 * last missing part ends at the catalog's total duration).
 */
export function validateSplitPartSet(descriptors) {
  const problems = [];
  const warnings = [];
  const usable = [];
  for (const d of Array.isArray(descriptors) ? descriptors : []) {
    if (!d || !d.ok) {
      problems.push({
        fileName: String(d?.fileName || ''),
        reason: String(d?.reason || '分割パートとして読み取れませんでした'),
      });
      continue;
    }
    usable.push(d);
  }
  const empty = {
    status: 'invalid',
    complete: false,
    projectName: '',
    of: 0,
    totalDuration: 0,
    ordered: [],
    missingParts: [],
    missingRuns: [],
    problems,
    warnings,
  };
  if (usable.length === 0) return empty;

  // Group by catalog identity; the largest group is the set, every
  // other group is a foreign mix-in.
  const groups = new Map();
  for (const d of usable) {
    if (!groups.has(d.identity)) groups.set(d.identity, []);
    groups.get(d.identity).push(d);
  }
  let best = null;
  for (const members of groups.values()) {
    if (!best || members.length > best.length) best = members;
  }
  for (const members of groups.values()) {
    if (members === best) continue;
    for (const d of members) {
      problems.push({ fileName: d.fileName, reason: '別のプロジェクトのパートです（混入）' });
    }
  }

  // Cross-catalog asset consistency: the whole-project catalog is
  // identical in every part of a set, so a shared asset ID whose
  // kind/size/name differs marks the odd catalog out.
  const assetSig = new Map();
  const consistent = [];
  for (const d of best) {
    let mismatch = null;
    for (const entry of d.catalog.assets || []) {
      const id = String(entry?.id ?? '');
      if (!id) continue;
      const sig = assetSignature(entry);
      if (assetSig.has(id) && assetSig.get(id) !== sig) {
        mismatch = entry;
        break;
      }
    }
    if (mismatch) {
      problems.push({
        fileName: d.fileName,
        reason: `素材カタログが他のパートと一致しません（素材 ${String(mismatch.id)}）`,
      });
      continue;
    }
    for (const entry of d.catalog.assets || []) {
      const id = String(entry?.id ?? '');
      if (id) assetSig.set(id, assetSignature(entry));
    }
    consistent.push(d);
  }

  // Duplicate part numbers: keep the first file, flag the rest.
  const byPart = new Map();
  const ordered = [];
  for (const d of consistent) {
    if (byPart.has(d.part)) {
      problems.push({ fileName: d.fileName, reason: `パート${d.part}が重複しています` });
      continue;
    }
    byPart.set(d.part, d);
    ordered.push(d);
  }
  ordered.sort((a, b) => a.part - b.part);
  if (ordered.length === 0) return { ...empty, problems, warnings };

  // Adjacent present parts must have touching ranges (the planner
  // cuts contiguously). A mismatch is suspicious but not fatal —
  // keep the part and warn.
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1];
    const cur = ordered[i];
    if (cur.part === prev.part + 1 && Math.abs(cur.range.start - prev.range.end) > 0.05) {
      warnings.push({
        fileName: cur.fileName,
        reason: `パート${prev.part}との範囲が連続していません（${prev.range.end}秒 → ${cur.range.start}秒）`,
      });
    }
  }

  const of = ordered[0].of;
  const totalDuration = Math.max(
    ordered[0].audioDuration || 0,
    ordered[ordered.length - 1].range.end
  );
  const present = new Set(ordered.map((d) => d.part));
  const missingParts = [];
  for (let k = 1; k <= of; k++) {
    if (!present.has(k)) missingParts.push(k);
  }
  const missingRuns = [];
  let run = null;
  for (let k = 1; k <= of; k++) {
    if (!present.has(k)) {
      if (!run) {
        run = { parts: [], start: byPart.get(k - 1)?.range.end ?? 0, end: totalDuration };
      }
      run.parts.push(k);
    } else if (run) {
      run.end = byPart.get(k).range.start;
      missingRuns.push(run);
      run = null;
    }
  }
  if (run) missingRuns.push(run);

  const complete = missingParts.length === 0 && problems.length === 0;
  return {
    status: complete ? 'complete' : 'partial',
    complete,
    projectName: ordered[0].projectName,
    of,
    totalDuration: round3(totalDuration),
    ordered,
    missingParts,
    missingRuns,
    problems,
    warnings,
  };
}

// --- Merge -----------------------------------------------------------------------

/**
 * The main-audio segments of one imported part, in the shape the
 * append flow chains (getMainSegments, or the single-segment
 * fallback for legacy tracks). Mirrors app.js's append handler.
 */
export function extractMainAudioSegments(audioData) {
  const segs = getMainSegments(audioData);
  if (segs) return segs;
  if (!audioData) return [];
  return [
    {
      name: audioData.name,
      file: audioData.file || null,
      entryRef: audioData.entryRef || null,
      duration: audioData.duration,
      audioBuffer: audioData.audioBuffer || null,
      peaks: audioData.peaks || null,
      _decodePromise: null,
      _decodeError: null,
    },
  ];
}

export function createSplitPartAccumulator() {
  return {
    base: null, // first part's importProjectZip result (settings source)
    deck: [],
    clips: [],
    groupNames: {},
    effectSets: {},
    assetGroups: [],
    sceneGroups: [],
    stills: [],
    references: [],
    audioSegments: [],
    duration: 0,
    stats: {
      parts: 0,
      addedClips: 0,
      addedAssets: 0,
      dedupedAssets: 0,
      dedupedStills: 0,
      dedupedReferences: 0,
      remappedClips: 0,
      droppedReferences: 0,
    },
  };
}

function cloneGroups(groups, memberKey) {
  return (Array.isArray(groups) ? groups : []).map((g) => ({
    ...g,
    [memberKey]: [...(Array.isArray(g?.[memberKey]) ? g[memberKey] : [])],
  }));
}

function unionGroupsById(accGroups, incomingGroups, memberKey) {
  const byId = new Map(accGroups.map((g) => [String(g.id), g]));
  for (const g of Array.isArray(incomingGroups) ? incomingGroups : []) {
    if (!g || g.id === undefined || g.id === null) continue;
    const existing = byId.get(String(g.id));
    if (!existing) {
      const copy = { ...g, [memberKey]: [...(Array.isArray(g[memberKey]) ? g[memberKey] : [])] };
      accGroups.push(copy);
      byId.set(String(g.id), copy);
      continue;
    }
    const seen = new Set((existing[memberKey] || []).map(String));
    for (const member of Array.isArray(g[memberKey]) ? g[memberKey] : []) {
      if (!seen.has(String(member))) {
        seen.add(String(member));
        existing[memberKey].push(member);
      }
    }
  }
}

/**
 * Merge one imported part (an importProjectZip result) into the
 * accumulator. Parts must be accumulated in part order. The first
 * part seeds the accumulator (its import result is also kept as
 * `base`, the settings source); later parts go through
 * remapAppendedProject with split-set dedupe applied first:
 * assets / stills / references whose IDs already exist are the
 * same entities (every part carries the stills and references of
 * the whole project, and an asset used in two parts rides in
 * both), so the incoming copies are dropped instead of re-minted.
 */
export function accumulateSplitPart(acc, imported, audioSegments = null) {
  if (!acc || !imported) return acc;
  const segs = Array.isArray(audioSegments)
    ? audioSegments
    : extractMainAudioSegments(imported.audioData);
  const partDuration = Math.max(0, Number(imported.audioData?.duration) || 0);

  if (!acc.base) {
    acc.base = imported;
    acc.deck = [...(imported.deck || [])];
    acc.clips = [...(imported.clips || [])];
    acc.groupNames = { ...(imported.groupNames || {}) };
    acc.effectSets = { ...(imported.effectSets || {}) };
    acc.assetGroups = cloneGroups(imported.assetGroups, 'assetIds');
    acc.sceneGroups = cloneGroups(imported.sceneGroups, 'groupIds');
    acc.stills = [...(imported.stills || [])];
    acc.references = [...(imported.references || [])];
    acc.audioSegments = [...segs];
    acc.duration = partDuration;
    acc.stats.parts = 1;
    acc.stats.addedClips = acc.clips.length;
    acc.stats.addedAssets = acc.deck.length;
    return acc;
  }

  const accAssetIds = new Set(acc.deck.map((d) => String(d.id)));
  const inDeck = Array.isArray(imported.deck) ? imported.deck : [];
  const sharedAssetIds = new Set(
    inDeck.filter((d) => accAssetIds.has(String(d.id))).map((d) => String(d.id))
  );
  const dedupedDeck = inDeck.filter((d) => !sharedAssetIds.has(String(d.id)));

  const accStillIds = new Set(acc.stills.map((s) => String(s.id)));
  const inStills = Array.isArray(imported.stills) ? imported.stills : [];
  const dedupedStills = inStills.filter((s) => !accStillIds.has(String(s.id)));

  const accReferenceIds = new Set(acc.references.map((r) => String(r.id)));
  const inReferences = Array.isArray(imported.references) ? imported.references : [];
  const dedupedReferences = inReferences.filter((r) => !accReferenceIds.has(String(r.id)));

  // Groups reunite: a group ID present on both sides is one group.
  const accGroupIds = new Set([
    ...Object.keys(acc.groupNames || {}),
    ...acc.clips.map((c) => c.groupId).filter(Boolean).map(String),
  ]);
  const inGroupIds = new Set([
    ...Object.keys(imported.groupNames || {}),
    ...(Array.isArray(imported.clips) ? imported.clips : []).map((c) => c.groupId).filter(Boolean).map(String),
  ]);
  const sharedGroupIds = new Set([...inGroupIds].filter((id) => accGroupIds.has(id)));
  const dedupedGroupNames = {};
  for (const [gid, name] of Object.entries(imported.groupNames || {})) {
    if (!sharedGroupIds.has(String(gid))) dedupedGroupNames[gid] = name;
  }
  const existingGroupIds = new Set([...accGroupIds].filter((id) => !sharedGroupIds.has(id)));

  const existing = {
    assetIds: accAssetIds,
    clipIds: new Set(acc.clips.map((c) => String(c.id))),
    groupIds: existingGroupIds,
    kfIds: new Set(
      acc.clips.flatMap((c) => (c.keyframes || []).map((k) => k.id).filter(Boolean).map(String))
    ),
    // Asset/scene groups are union-merged below (identity), so the
    // remap step receives none.
    assetGroupIds: new Set(),
    sceneGroupIds: new Set(),
    stillIds: accStillIds,
    referenceIds: accReferenceIds,
    referenceCount: acc.references.length,
    referenceTotalBytes: acc.references.reduce((sum, r) => sum + referenceEntrySize(r), 0),
  };
  const incoming = {
    ...imported,
    deck: dedupedDeck,
    clips: Array.isArray(imported.clips) ? imported.clips : [],
    groupNames: dedupedGroupNames,
    assetGroups: [],
    sceneGroups: [],
    stills: dedupedStills,
    references: dedupedReferences,
  };
  const merged = remapAppendedProject({ incoming, existing, timeOffset: acc.duration });

  acc.deck.push(...merged.deck);
  acc.clips.push(...merged.clips);
  acc.stills.push(...merged.stills);
  acc.references.push(...merged.references);
  acc.groupNames = { ...acc.groupNames, ...merged.groupNames };
  acc.effectSets = { ...acc.effectSets, ...(imported.effectSets || {}) };
  unionGroupsById(acc.assetGroups, imported.assetGroups, 'assetIds');
  unionGroupsById(acc.sceneGroups, imported.sceneGroups, 'groupIds');
  acc.audioSegments.push(...segs);
  acc.duration += partDuration;

  acc.stats.parts += 1;
  acc.stats.addedClips += merged.stats.addedClips;
  acc.stats.addedAssets += merged.stats.addedAssets;
  acc.stats.dedupedAssets += sharedAssetIds.size;
  acc.stats.dedupedStills += inStills.length - dedupedStills.length;
  acc.stats.dedupedReferences += inReferences.length - dedupedReferences.length;
  acc.stats.remappedClips += merged.stats.remappedClips;
  acc.stats.droppedReferences += merged.stats.droppedReferences || 0;
  return acc;
}

/** Final merged collections + stats, for the caller to apply. */
export function finalizeSplitPartMerge(acc) {
  if (!acc || !acc.base) return null;
  return {
    base: acc.base,
    deck: acc.deck,
    clips: acc.clips,
    groupNames: acc.groupNames,
    effectSets: acc.effectSets,
    assetGroups: acc.assetGroups,
    sceneGroups: acc.sceneGroups,
    stills: acc.stills,
    references: acc.references,
    audioSegments: acc.audioSegments,
    duration: acc.duration,
    stats: { ...acc.stats },
  };
}
