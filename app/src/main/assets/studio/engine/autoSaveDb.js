import {
  extractPeaks,
  peakSamplesForDuration,
  audioBufferToWavBlob,
  createTextDeckItem,
  isTextCardItem,
  createLightweightThumbUrl,
  createLazyAudioClipAsset,
  ensureAudioBlob,
  createLazyVideoClipAsset,
  createLazyMainAudioData,
  createSegmentedMainAudioData,
  normalizeMainProvenance,
} from './audio.js?ver=8.4.2';
import { registerCanvasSource, reusableSourceBlob, encodeCanvasPng } from './canvasGuard.js?ver=8.4.2';
import { createMainSegment, getMainSegments } from './mainSegments.js?ver=8.4.2';
import {
  createMidiMainAudioData,
  createMidiStageAsset,
  parseMidiSong,
  normalizeMidiSettings,
} from './midiMain.js?ver=8.4.2';
import { createZipEntryStore, extractZipEntryBytes, crc32OfBuffer } from './zipEntries.js?ver=8.4.2';
import { normalizeStills } from './stillsModel.js?ver=8.4.2';
import { normalizeReferences } from './referencesModel.js?ver=8.4.2';
import { normalizeEffectSets } from './effectSets.js?ver=8.4.2';
import { sanitizeFileNameBase } from './projectSplit.js?ver=8.4.2';
import { normalizeStageSize } from './renderer.js?ver=8.4.2';

const DB_NAME = 'vermilion_studio_autosave_v1';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_BLOBS = 'blobs';
const SNAPSHOT_KEY = 'latest_snapshot';

// Track exact object references already written to IndexedDB in this session
// so clip/KF edits NEVER re-encode or re-write heavy image/video/audio blobs.
const persistedObjectKeys = new WeakMap();

// v7.0.3: companion to persistedObjectKeys for deck items — the Blob
// object whose bytes were actually written under the item's key.
// ensureAudioBuffer (audio.js) trims long audio assets IN PLACE,
// swapping mediaBlob after the original bytes were persisted; a bare
// key hit then kept pointing the snapshot at the pre-trim blob
// (audit scenario H). The save loop compares the item's current byte
// source against this record and rewrites when it is a different
// Blob object. Items whose bytes are generated per save (WAV encode,
// canvas PNG) record the generated blob; their source check simply
// never fires, exactly as before.
const persistedObjectBlobs = new WeakMap();

// v6.20.39: image reference Blobs already written to the blobs store in
// this session (Blob object -> `reference:<id>` key). Reference entries
// are replaced as fresh objects on every edit, so — like deck items —
// the Blob's identity is the stable signal that its bytes are stored.
const persistedReferenceBlobKeys = new WeakMap();
// v7.0.29: AAC キャッシュ (書き出し音声の派生データ) の blob は固定キー
// 1件だけを持つ。プロジェクトが変わればキー照合で使われなくなり、
// キャッシュ無しの保存が来れば prune で落ちる。
const AUDIO_CACHE_BLOB_KEY = 'audio-cache:export-audio';
const persistedAudioCacheBlobKeys = new WeakMap();
// v8.0.0: MIDI ベイク済み PCM (WAV 化した派生データ) も固定キー1件で
// 保持する。失効はキー (MIDI バイト CRC + パート設定) の照合で判定し、
// 合わなければ通常のベイクへ倒れるだけ (AAC キャッシュと同じ作法)。
const MIDI_BAKE_BLOB_KEY = 'midi-bake:pcm-wav';
const persistedMidiBakeBlobKeys = new WeakMap();

// v6.20.14: ZIP containers already written to IndexedDB in this session.
// Maps a zip entry store (zipEntries.js) to { key, size } of its container
// record in the blobs store, so repeated auto-saves never rewrite the same
// container and never extract its entries one by one.
// v6.20.20: the key itself is now derived from the ZIP's content (see
// containerContentKey below), so this map is only a per-store cache of
// the computed key — a store rebuilt from an older snapshot may still
// be registered under its legacy per-session key (see
// ensureContainerRecorded).
const persistedContainers = new WeakMap();

// v6.20.20: container keys are content-derived and deterministic:
// `container:<byteLength>:<whole-buffer CRC32, 8 hex digits>:<entry
// count>`. The same ZIP bytes produce the same key in every session,
// so a container written by ANY earlier session is recognized as
// already recorded and never rewritten. (Through v6.20.19 the key was
// minted per session — `container:<size>:<timestamp>_<random>` — so
// every session rewrote the same ~34 MB and the previous copy only
// disappeared at the next prune; the v6.20.19 device run died inside
// exactly such a redundant write.) Keys in the legacy format are
// recognized by NOT matching this shape.
const CONTAINER_CONTENT_KEY_RE = /^container:\d+:[0-9a-f]{8}:\d+$/;

function containerContentKey(store) {
  const data = store.data;
  const crc = crc32OfBuffer(data);
  const entryCount = store.entries ? store.entries.size : 0;
  return `container:${data.byteLength}:${crc.toString(16).padStart(8, '0')}:${entryCount}`;
}

// v6.20.20: the container written/reused event pair is reported at
// most once per container per save. ensureContainerRecorded runs once
// per deferred asset (1000+ times per save), so without this gate the
// reuse report would flood the session watchdog's milestone list.
// The per-save key set (existingBlobKeys, created fresh by every
// saveAutoSaveSnapshot call) identifies "this save"; the WeakMap
// entry dies with it.
const containerEventClaims = new WeakMap();

function claimContainerEvent(existingBlobKeys, key) {
  let claimed = containerEventClaims.get(existingBlobKeys);
  if (!claimed) {
    claimed = new Set();
    containerEventClaims.set(existingBlobKeys, claimed);
  }
  if (claimed.has(key)) return false;
  claimed.add(key);
  return true;
}

// v6.20.18: main-audio persistence bookkeeping. When the main track is
// saved by container reference (see saveAutoSaveSnapshot step 1), the
// snapshot needs the container key + entry directory record instead of
// a blob key; this maps the audioData object to that pair so later
// saves of the same reference reuse it (and keep writing it into every
// snapshot). persistedAudioForms remembers which form each audioData
// was persisted in ('container' | 'blob' | 'wav') purely so the
// session-watchdog completion event can name it, including on the
// reuse path where nothing is written.
const persistedAudioContainers = new WeakMap();
const persistedAudioForms = new WeakMap();

// v6.20.19: orphan-prune delete batch size. The prune deletes in
// small per-batch transactions, yielding to the event loop between
// batches, instead of one transaction holding every stale key.
const PRUNE_DELETE_BATCH_SIZE = 20;

// v6.20.22: upper bound for content-keying the main audio's file
// form (see the audio step in saveAutoSaveSnapshot). At or below
// this size the file's bytes are materialized once to compute the
// CRC32 key; above it the legacy per-save random key is kept, so a
// huge file is never copied just to name its record.
const AUDIO_CONTENT_KEY_MAX_BYTES = 64 * 1024 * 1024;

function openAutoSaveDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function idbGet(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbGetAllKeys(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAllKeys();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function idbDeleteKeys(db, storeName, keys) {
  if (!keys || keys.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    keys.forEach((k) => store.delete(k));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * v6.20.15: The single predicate behind the container decision, shared
 * by the save loop and the breakdown pre-count so the two can never
 * disagree. Returns the asset's entryRef when its bytes can be
 * persisted by reference to the retained project ZIP (the store still
 * holds the raw bytes and the asset was not trimmed — trimmed bytes no
 * longer match the ZIP entry), otherwise null.
 */
function containerRefFor(item) {
  const ref = item?.entryRef;
  if (
    !ref ||
    item.wasTrimmed ||
    !ref.store ||
    !ref.store.data ||
    typeof ref.store.data.byteLength !== 'number' ||
    !ref.name
  ) {
    return null;
  }
  return ref;
}

/**
 * v6.20.14: Persist a retained project ZIP (the raw bytes behind a zip
 * entry store) as ONE container record in the blobs store, instead of
 * extracting every deferred entry. Deferred assets then reference the
 * container plus their directory record, and a restore rebuilds the entry
 * store from the container bytes. Within a session the same store object
 * maps to the same container key.
 * v6.20.16: the existence check no longer fetches the record once per
 * asset. Through v6.20.15 this function was called for every deferred
 * asset and issued an `idbGet` of the container record each time —
 * measured at 1098 gets per save, every one returning the full ~36 MB
 * record — which made the asset loop a long, silent, churning phase.
 * The caller now lists the blobs store's keys ONCE per save and passes
 * them as `existingBlobKeys`; this function only consults (and, after
 * writing, updates) that set. When no set is supplied the legacy
 * per-call get remains as a fallback. The semantics are unchanged
 * either way: a container that pruning or clearing removed is written
 * again, and a container already in the store is never rewritten.
 * (v6.20.22: the prune no longer removes content-format containers
 * at all — see the prune step — so for content keys only clearing
 * can make a record disappear.)
 * Returns the container key, or null when the store holds no raw bytes.
 * v6.20.15: `emitSaveEvent` (optional) reports the write itself as a
 * session-watchdog sub-milestone; it fires only when bytes are
 * actually written, never for the existence-check path.
 * v6.20.20: the key is content-derived (containerContentKey), so the
 * existence check now also hits containers written by EARLIER
 * sessions: the same project ZIP is never written twice, across
 * sessions too. The completion event's detail names the outcome
 * ('written' / 'reused', after the byte count) and a reuse reports a
 * 「コンテナ保存 省略」 line — at most once per container per save
 * (see containerEventClaims), because this function runs once per
 * deferred asset. A store rebuilt from a pre-6.20.20 snapshot is
 * registered under that snapshot's legacy per-session key; while that
 * record still exists the legacy key keeps being used (rewriting the
 * same bytes under the content key would repeat the very write this
 * change removes), and only if the legacy record is gone does the
 * store fall through to its content key.
 * v6.20.22: content-format container records are exempt from the
 * orphan prune (see the prune step), so a content key's record is
 * removed only by an explicit discard (clearAutoSaveSnapshot) —
 * the fall-through above now effectively applies to legacy keys
 * pruned by an intervening save of a different state.
 */
async function ensureContainerRecorded(db, store, activeBlobKeys, emitSaveEvent = null, existingBlobKeys = null) {
  const data = store?.data;
  if (!data || typeof data.byteLength !== 'number') return null;
  const recordExists = async (key) =>
    existingBlobKeys ? existingBlobKeys.has(key) : Boolean(await idbGet(db, STORE_BLOBS, key));
  let info = persistedContainers.get(store);
  if (info && !CONTAINER_CONTENT_KEY_RE.test(info.key)) {
    // Legacy registration (a store rebuilt from an older snapshot):
    // keep the legacy key while its record exists; if pruning or
    // clearing removed it, fall through and re-register this store
    // under its content key below.
    if (!(await recordExists(info.key))) info = null;
  }
  if (!info) {
    info = { key: containerContentKey(store), size: data.byteLength };
    persistedContainers.set(store, info);
  }
  const alreadyRecorded = await recordExists(info.key);
  const sizeMb = (info.size / (1024 * 1024)).toFixed(1);
  // At most one written/reused report per container per save (see
  // containerEventClaims). Without a per-save key set (the legacy
  // fallback path) only actual writes are reported, as before.
  const reportOutcome = existingBlobKeys
    ? claimContainerEvent(existingBlobKeys, info.key)
    : !alreadyRecorded;
  if (!alreadyRecorded) {
    if (reportOutcome) {
      emitSaveEvent?.('autosave-container-start', {
        detail: `bytes=${info.size}`,
        line: `[保存] コンテナ保存 開始 (${sizeMb} MB)`,
        lineOnceKey: 'autosave-container-start',
      });
    }
    await idbPut(db, STORE_BLOBS, {
      key: info.key,
      blob: new Blob([data], { type: 'application/zip' }),
      name: 'project.zip',
      container: true,
      size: info.size,
    });
    if (existingBlobKeys) existingBlobKeys.add(info.key);
    if (reportOutcome) {
      emitSaveEvent?.('autosave-container-done', {
        detail: `bytes=${info.size} written`,
        line: `[保存] コンテナ保存 完了 (${sizeMb} MB)`,
        lineOnceKey: 'autosave-container-done',
      });
    }
  } else if (reportOutcome) {
    emitSaveEvent?.('autosave-container-done', {
      detail: `bytes=${info.size} reused`,
      line: `[保存] コンテナ保存 省略 (既存 ${sizeMb} MB)`,
      lineOnceKey: 'autosave-container-done',
    });
  }
  if (activeBlobKeys) activeBlobKeys.add(info.key);
  return info.key;
}

// v6.20.27: per-segment persistence bookkeeping for segmented main
// audio, mirroring persistedObjectKeys / persistedAudioContainers:
// segment object -> the blob key or container reference it was last
// persisted under, so repeat saves skip the writes entirely.
const persistedSegmentKeys = new WeakMap();
const persistedSegmentContainers = new WeakMap();
// v6.20.31: same bookkeeping for segments whose bytes live in a
// streaming install (the snapshot points at the install record).
const persistedSegmentInstalls = new WeakMap();

/**
 * v6.20.27: Persist every segment of a segmented main track, in the
 * same two forms the single-track path uses: (a) a reference into the
 * retained project ZIP when the segment carries a live entryRef (no
 * bytes copied — the shared container record is written once), or
 * (b) the segment's own bytes under a content-derived key when small
 * enough (random key otherwise), skipping the write when the record
 * already exists. Returns the snapshot metadata array, or null when
 * any segment has no persistable byte source — the caller then falls
 * back to the legacy single-track persistence for this save.
 */
async function persistMainSegments(db, segments, activeBlobKeys, existingBlobKeys, emitSaveEvent = null) {
  const meta = [];
  for (const seg of segments) {
    const name = seg.name || 'audio';
    const duration = Number(seg.duration) || 0;
    let container = persistedSegmentContainers.get(seg) || null;
    if (container && !existingBlobKeys.has(container.containerKey)) {
      // v7.0.3: the frozen reference only proves the container was
      // written at some point in this session — a discard
      // (clearAutoSaveSnapshot) or another tab's prune can have
      // removed the record since, and reusing it wrote a snapshot
      // pointing at a container that no longer exists (restore then
      // failed outright). Drop the frozen record and re-derive
      // below: a live entryRef re-records the container under the
      // same key via ensureContainerRecorded, which performs this
      // same existence check. (Same fix v7.0.1 applied to reference
      // images; the audit found the pattern in every audio form.)
      persistedSegmentContainers.delete(seg);
      container = null;
    }
    if (!container) {
      const ref = containerRefFor(seg);
      // Same staleness guard as the track-level container path: the
      // reference wins only when there is no file, or the file is
      // exactly the entry's bytes.
      if (ref && (!(seg.file instanceof Blob) || seg.file.size === ref.rawSize)) {
        const containerKey = await ensureContainerRecorded(db, ref.store, activeBlobKeys, emitSaveEvent, existingBlobKeys);
        if (containerKey) {
          container = {
            containerKey,
            entryRef: {
              name: ref.name,
              crc32: ref.crc32 >>> 0,
              compSize: ref.compSize,
              rawSize: ref.rawSize,
              localHeaderOffset: ref.localHeaderOffset,
              method: ref.method,
              flags: ref.flags,
            },
          };
          persistedSegmentContainers.set(seg, container);
        }
      }
    }
    if (container) {
      if (activeBlobKeys) activeBlobKeys.add(container.containerKey);
      meta.push({ name, duration, containerKey: container.containerKey, entryRef: container.entryRef });
      continue;
    }
    // v6.20.31: a segment installed by the streaming installer is
    // persisted by reference too — its bytes already sit in the blobs
    // store as an install record, so the snapshot keeps only the
    // install id + directory record and the prune keep-set gains the
    // record's key. Same staleness guard as the container form.
    let installed = persistedSegmentInstalls.get(seg) || null;
    if (
      installed &&
      !existingBlobKeys.has(installedEntryKey(installed.installId, installed.entryRef.name))
    ) {
      // v7.0.3: the install record behind a frozen reference can be
      // gone (discard / another tab's prune). Pointing the snapshot
      // at it anyway left a project that opened fine but failed at
      // decode time (segment-switch failure -> silence). Drop the
      // frozen record and fall through: the blob form below rewrites
      // from seg.file when the bytes are in memory, and returns null
      // (legacy single-track fallback) when they are not — either
      // way the snapshot never references a missing install record.
      persistedSegmentInstalls.delete(seg);
      installed = null;
    }
    if (!installed) {
      const iref = installedRefFor(seg);
      // v7.0.3: the first derivation verifies the record too — the
      // reference is only worth keeping while the bytes are actually
      // in the store this save.
      if (
        iref &&
        (!(seg.file instanceof Blob) || seg.file.size === iref.rawSize) &&
        existingBlobKeys.has(installedEntryKey(iref.store.installId, iref.name))
      ) {
        installed = { installId: iref.store.installId, entryRef: entryRefMetaOf(iref) };
        persistedSegmentInstalls.set(seg, installed);
      }
    }
    if (installed) {
      if (activeBlobKeys) activeBlobKeys.add(installedEntryKey(installed.installId, installed.entryRef.name));
      meta.push({ name, duration, installId: installed.installId, entryRef: installed.entryRef });
      continue;
    }
    let blobKey = persistedSegmentKeys.get(seg) || null;
    if (blobKey && !existingBlobKeys.has(blobKey)) {
      // v7.0.3: frozen key, missing record (discard / another tab's
      // prune) — drop it and re-derive from seg.file below instead
      // of writing a snapshot that points at nothing.
      persistedSegmentKeys.delete(seg);
      blobKey = null;
    }
    if (!blobKey) {
      const blob = seg.file instanceof Blob ? seg.file : null;
      if (!blob) return null;
      let contentKey = null;
      if (blob.size <= AUDIO_CONTENT_KEY_MAX_BYTES) {
        try {
          const buf = await blob.arrayBuffer();
          contentKey = `audio:${blob.size}:${crc32OfBuffer(buf).toString(16).padStart(8, '0')}`;
        } catch (_) {
          contentKey = null;
        }
      }
      if (contentKey && existingBlobKeys.has(contentKey)) {
        blobKey = contentKey;
      } else {
        blobKey = contentKey || `audio:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await idbPut(db, STORE_BLOBS, { key: blobKey, blob, name });
        existingBlobKeys.add(blobKey);
      }
      persistedSegmentKeys.set(seg, blobKey);
    }
    if (activeBlobKeys) activeBlobKeys.add(blobKey);
    meta.push({ name, duration, blobKey });
  }
  return meta;
}

/**
 * v6.20.14: Rebuild a zip entry store from a persisted container record.
 * Results (including failures) are cached per restore run so 1000+ assets
 * sharing one container read and parse it exactly once. A store rebuilt
 * here is registered in persistedContainers, so a later auto-save reuses
 * the same container key instead of writing the bytes again.
 */
async function loadContainerStore(db, containerKey, cache) {
  if (cache.has(containerKey)) return cache.get(containerKey);
  let store = null;
  try {
    const rec = await idbGet(db, STORE_BLOBS, containerKey);
    if (rec && rec.blob instanceof Blob) {
      const data = await rec.blob.arrayBuffer();
      store = createZipEntryStore(data, null);
      if (store) {
        persistedContainers.set(store, { key: containerKey, size: data.byteLength });
      }
    }
  } catch (err) {
    console.warn('[VERMILION] Auto-save container restore failed:', containerKey, err);
    store = null;
  }
  cache.set(containerKey, store);
  return store;
}

// ---------------------------------------------------------------------------
// v6.20.31: streaming-installed ZIP entries.
//
// The streaming installer (zipStreamInstall.js) decompresses each ZIP
// entry while the download is still in flight and writes the bytes
// straight into this DB's blobs store, one record per entry, under
// `zipentry:<installId>:<entry name>`. Projects opened from such an
// install carry entryRefs whose store is an "installed store" (below):
// it holds NO archive bytes — extraction reads the entry's record back
// from IndexedDB and zipEntries.js verifies size + CRC-32 exactly as
// for the retained-bytes store. Auto-save persists such references by
// pointing the snapshot at the install record (the bytes are already
// in the DB, so nothing is copied or re-extracted), and the prune
// treats the records like any other blob: referenced keys are kept,
// unreferenced ones are pruned. A re-install of the same URL derives
// the same installId and overwrites the same records.
// ---------------------------------------------------------------------------

const INSTALLED_ENTRY_KEY_PREFIX = 'zipentry:';

export function installedEntryKey(installId, name) {
  return `${INSTALLED_ENTRY_KEY_PREFIX}${installId}:${name}`;
}

/**
 * The single predicate for "this object's bytes already live in
 * IndexedDB as a streaming-installed entry": an entryRef into an
 * installed store, not trimmed (trimmed bytes no longer match the
 * installed entry). Mirrors containerRefFor for the retained-ZIP form.
 * Returns the entryRef, or null.
 */
export function installedRefFor(item) {
  const ref = item?.entryRef;
  if (
    !ref ||
    item.wasTrimmed ||
    !ref.store ||
    ref.store.kind !== 'idb' ||
    !ref.store.installId ||
    !ref.name
  ) {
    return null;
  }
  return ref;
}

/** The plain directory record of an entryRef, as stored in snapshots. */
function entryRefMetaOf(ref) {
  return {
    name: ref.name,
    crc32: ref.crc32 >>> 0,
    compSize: ref.compSize,
    rawSize: ref.rawSize,
    localHeaderOffset: ref.localHeaderOffset,
    method: ref.method,
    flags: ref.flags,
  };
}

/** Write one decompressed entry into the blobs store (installer use). */
export async function putInstalledZipEntry(installId, name, blob) {
  const db = await openAutoSaveDb();
  try {
    await idbPut(db, STORE_BLOBS, {
      key: installedEntryKey(installId, name),
      blob,
      name,
      installedEntry: true,
    });
  } finally {
    db.close();
  }
}

/** Read one installed entry's Blob back, or null when absent. */
export async function readInstalledZipEntryBlob(installId, name) {
  const db = await openAutoSaveDb();
  try {
    const rec = await idbGet(db, STORE_BLOBS, installedEntryKey(installId, name));
    return rec && rec.blob instanceof Blob ? rec.blob : null;
  } finally {
    db.close();
  }
}

/** Delete some (or all known) entry records of one install. */
export async function deleteInstalledZipEntries(installId, names) {
  if (!Array.isArray(names) || names.length === 0) return;
  const db = await openAutoSaveDb();
  try {
    await idbDeleteKeys(
      db,
      STORE_BLOBS,
      names.map((n) => installedEntryKey(installId, n))
    );
  } finally {
    db.close();
  }
}

/**
 * Build the entry store object for a streaming install. `entries` is
 * the manifest Map (name -> directory record) when the caller has it
 * (fresh install); restores pass null and rely on the per-asset
 * directory records stored in the snapshot. `readEntryBytes` is the
 * hook zipEntries.js extractZipEntryBytes() calls for this store kind.
 * Each call opens the DB briefly — extraction is per-asset and
 * user-driven (first play / decode / save), never a hot loop.
 */
export function createInstalledEntryStore(installId, entries = null) {
  const store = {
    kind: 'idb',
    installId,
    entries: entries instanceof Map ? entries : new Map(),
    fallbackExtract: null,
    async readEntryBytes(entryRef) {
      const blob = await readInstalledZipEntryBlob(installId, entryRef?.name);
      if (!blob) {
        throw new Error(`インストール済みエントリが見つかりません: ${entryRef?.name || ''}`);
      }
      return blob.arrayBuffer();
    },
  };
  return store;
}

// v6.20.18: MIME type for a File rebuilt from raw audio bytes (the
// container-form main-audio restore has no stored Blob type to reuse).
const AUDIO_MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  wave: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};

function audioMimeFromName(name) {
  const m = String(name || '').match(/\.([a-zA-Z0-9]+)$/);
  return (m && AUDIO_MIME_BY_EXT[m[1].toLowerCase()]) || 'audio/wav';
}

async function blobToImageDeckAsset(blob, { id, name, isText = false, textStyle = null }, maxDim = 1280) {
  if (isTextCardItem({ isText, textStyle })) return createTextDeckItem({ id, name, textStyle }); // v8.1.12
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  // v8.1.12: 寸法は close() の前に控える（close() の後は 0 になる）
  const sourceDims = { width: bitmap.width, height: bitmap.height };
  await registerCanvasSource(canvas, blob, sourceDims.width, sourceDims.height);
  bitmap.close();
  return {
    id,
    name: name || id,
    isText: Boolean(isText),
    textStyle,
    canvas,
    sourceBlob: blob instanceof Blob ? blob : null,
    thumbUrl: createLightweightThumbUrl(canvas, 180),
    // v7.0.28: source bitmap dimensions (see blobToDeckAsset in
    // projectArchive.js) — lets the restore loop attach the stored
    // blob's size as the asset's entry-bytes hint when the canvas
    // is an unmodified decode of it.
    __vsSourceDims: sourceDims,
  };
}

function sanitizeClipsForStorage(clips) {
  return (clips || []).map((c) => ({
    ...c,
    textStyle: c.textStyle ? { ...c.textStyle } : undefined,
    shapeStyle: c.shapeStyle ? { ...c.shapeStyle } : undefined,
    filters: c.filters ? { ...c.filters } : undefined,
    mask: c.mask ? { ...c.mask } : undefined,
    audioReactive: c.audioReactive ? { ...c.audioReactive } : undefined,
    colorKeys: Array.isArray(c.colorKeys) ? c.colorKeys.map((ck) => ({ ...ck })) : [],
    keyframes: Array.isArray(c.keyframes)
      ? c.keyframes.map((k) => ({
          ...k,
          filters: k.filters ? { ...k.filters } : undefined,
          mask: k.mask ? { ...k.mask } : undefined,
          colorKeys: Array.isArray(k.colorKeys) ? k.colorKeys.map((ck) => ({ ...ck })) : undefined,
        }))
      : [],
  }));
}

/**
 * Mark loaded/restored objects as already persisted in IndexedDB so we don't rewrite them unnecessarily.
 */
// v6.18.2: 保存済みblobのキーを、名前だけ変えた新しいオブジェクトへ引き継ぐ（音源を再保存しない）
export function carryPersistedKey(fromObj, toObj) {
  const key = fromObj ? persistedObjectKeys.get(fromObj) : null;
  if (key && toObj) {
    persistedObjectKeys.set(toObj, key);
    // v7.0.3: carry the written-blob record too, so the deck stale
    // check keeps working across the rename/replace that uses this.
    const blob = persistedObjectBlobs.get(fromObj);
    if (blob) persistedObjectBlobs.set(toObj, blob);
  }
}

export function markObjectPersisted(obj, blobKey) {
  if (obj && typeof obj === 'object' && blobKey) {
    persistedObjectKeys.set(obj, blobKey);
  }
}

/**
 * Check if a saved autosave snapshot exists and return its lightweight summary.
 */
export async function getAutoSaveSummary() {
  try {
    const db = await openAutoSaveDb();
    try {
      const snap = await idbGet(db, STORE_META, SNAPSHOT_KEY);
      if (!snap || !snap.savedAt) return null;
      return {
        savedAt: snap.savedAt,
        audioName: snap.audioName || '無題プロジェクト',
        audioDuration: Number(snap.audioDuration) || 0,
        clipCount: Array.isArray(snap.clips) ? snap.clips.length : 0,
        assetCount: Array.isArray(snap.assets) ? snap.assets.length : 0,
      };
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('[VERMILION] getAutoSaveSummary failed:', err);
    return null;
  }
}

/**
 * Tier 2 + Tier 1 Auto-Save:
 * Only encodes & writes blobs for audioData / deck items whose JS object reference
 * has not yet been written to IndexedDB. Lightweight state (clips, KF, settings)
 * is always updated in the `meta` store.
 */
export async function saveAutoSaveSnapshot(state, { onSaveEvent } = {}) {
  // v6.20.15: optional observational callback. Events describe the
  // save's internal waypoints (asset breakdown, container write,
  // per-asset progress, serialization, snapshot write, prune) and are
  // forwarded by the caller to the session watchdog (loadLogStore),
  // whose recorder persists each one synchronously — so if the tab
  // dies mid-save, the last event names the step it died in. Events
  // never influence the save itself, and a throwing listener is
  // swallowed for the same reason.
  // v6.20.16: the caller additionally writes each event's `line`
  // through the recorder's line channel (once per save and phase),
  // so the waypoints appear in the record's line log as well as in
  // its milestones — on device the popup otherwise surfaces only the
  // single last milestone.
  const emitSaveEvent = (stage, opts = {}) => {
    if (typeof onSaveEvent !== 'function') return;
    try {
      onSaveEvent({ stage, ...opts });
    } catch (_) {
      /* logging must never break a save */
    }
  };

  const {
    audioData,
    deck = [],
    clips = [],
    bpm = 128,
    beatOffset = 0,
    quantizeEnabled = true,
    mutedLanes = [false, false, false, false],
    soloLanes = [false, false, false, false],
    lockedLanes = [false, false, false, false],
    bgConfig = { c1: '#09090b', c2: '#09090b' },
    exportConfig = {},
    groupNames = {},
    effectSets = {},
    fileNameBase = '',
    loadedFileName = '', // v8.1.10: 状態の印に出す「開いたファイル」
    assetGroups = [],
    sceneGroups = [],
    stills = [],
    references = [],
    // v8.2.2: 画面サイズ（ステージ）。null は「まだ利用者に確かめて
    // いない」で、その間はスナップショットに書かない。
    stageSize = null,
    aiEditHistory = [], // v8.2.2
    audioCache = null,
    midiBakeCache = null,
    selectedClipId = null,
  } = state || {};

  if (!audioData) return null;

  // v6.20.17: prologue waypoints. Through v6.20.16 the first save
  // event was the breakdown, so everything between the caller's
  // 'autosave-start' and the breakdown — DB open, the one-time key
  // listing, the main-audio write — was a silent window, and the
  // v6.20.15/16 device records (last milestone 'stable', nothing of
  // the save itself) show the tab dying inside exactly that window.
  // Each prologue step now reports start/completion through the same
  // observational callback; the save's behavior is unchanged.
  emitSaveEvent('autosave-db-open-start', {
    line: '[保存] DBオープン 開始',
    lineOnceKey: 'autosave-db-open-start',
  });
  const db = await openAutoSaveDb();
  emitSaveEvent('autosave-db-open-done', {
    line: '[保存] DBオープン 完了',
    lineOnceKey: 'autosave-db-open-done',
  });
  try {
    const activeBlobKeys = new Set();

    // v6.20.16: list the blobs store's keys ONCE for the whole save.
    // ensureContainerRecorded consults this set instead of fetching
    // the container record (tens of MB on device) once per deferred
    // asset — v6.20.15 measured 1098 such value gets per save. Keys
    // written during this save are added to the set as they are
    // written, so the set always reflects "known to be in the store".
    const existingBlobKeys = new Set(await idbGetAllKeys(db, STORE_BLOBS));
    // v6.20.17: prologue waypoint — the key listing itself is a step
    // of the formerly silent window (see the DB-open note above).
    emitSaveEvent('autosave-keys-done', {
      detail: `keys=${existingBlobKeys.size}`,
      line: `[保存] 既存キー取得 完了 (${existingBlobKeys.size}件)`,
      lineOnceKey: 'autosave-keys-done',
    });

    // 1. Persist the main audio in the cheapest faithful form, ONLY if
    // this audioData reference hasn't been saved yet.
    // v6.20.18: the form is chosen by priority — (a) a reference into
    // the retained project ZIP (entryRef + live container), exactly
    // like deferred deck assets; (b) the original file bytes as-is;
    // (c) a WAV re-encode of the decoded PCM buffer, ONLY when neither
    // byte source exists (recorded / edited audio that lives purely as
    // PCM). Through v6.20.17, a main track whose original bytes were
    // not at hand fell through to the synchronous WAV encode, and for a
    // very long track (41 min ≈ 870 MB of float32 PCM, ≈435 MB as a
    // 16-bit WAV) that encode is what killed phone tabs mid-save
    // (v6.20.17 device record: last milestone 'autosave-audio-start',
    // no completion). The completion event's detail names the form
    // used (container / blob / wav) so a device record shows which
    // path a save actually took.
    // v6.20.27: a segmented main track is persisted per segment (see
    // persistMainSegments) and the snapshot carries audioSegments[]
    // instead of the single-track fields. When a segment cannot be
    // persisted at all, this stays null and the legacy single-track
    // path below runs for this save (it persists the first segment's
    // bytes via audioData.file — degraded, but never a hard failure).
    const mainSegmentsForSave = getMainSegments(audioData);
    let audioSegmentsMeta = null;
    if (mainSegmentsForSave) {
      emitSaveEvent('autosave-audio-start', {
        line: '[保存] メイン音源 書き込み 開始',
        lineOnceKey: 'autosave-audio-start',
      });
      audioSegmentsMeta = await persistMainSegments(db, mainSegmentsForSave, activeBlobKeys, existingBlobKeys, emitSaveEvent);
      if (audioSegmentsMeta) {
        emitSaveEvent('autosave-audio-done', {
          detail: 'segments',
          line: `[保存] メイン音源 書き込み 完了 (区間 ${audioSegmentsMeta.length}件)`,
          lineOnceKey: 'autosave-audio-done',
        });
      }
    }
    let audioBlobKey = persistedObjectKeys.get(audioData) || null;
    let audioContainer = persistedAudioContainers.get(audioData) || null;
    // v7.0.3: the two frozen records above only prove this audioData
    // was persisted at some point in this session. A discard
    // (clearAutoSaveSnapshot) or another tab's prune can have
    // removed the records since, and reusing the frozen values then
    // wrote a snapshot pointing at blobs that no longer exist —
    // restore failed outright, and beside a segmented track the
    // carried blob key survived as a first-segment-only legacy
    // fallback under the total-duration metadata (audit scenario I).
    // Verify both against this save's key listing, exactly like the
    // reference images since v7.0.1: a missing container is
    // re-recorded from a live entryRef when there is one (the
    // segmented path needs no healing — its own per-segment records
    // were verified in persistMainSegments), anything else is
    // dropped and the normal derivation below runs.
    if (audioContainer && !existingBlobKeys.has(audioContainer.containerKey)) {
      let healed = null;
      if (!audioSegmentsMeta) {
        const audioRef = containerRefFor(audioData);
        if (
          audioRef &&
          (!(audioData.file instanceof Blob) || audioData.file.size === audioRef.rawSize)
        ) {
          const containerKey = await ensureContainerRecorded(db, audioRef.store, activeBlobKeys, emitSaveEvent, existingBlobKeys);
          if (containerKey) {
            healed = { containerKey, entryRef: entryRefMetaOf(audioRef) };
            persistedAudioContainers.set(audioData, healed);
          }
        }
      }
      if (!healed) persistedAudioContainers.delete(audioData);
      audioContainer = healed;
    }
    if (audioBlobKey && !existingBlobKeys.has(audioBlobKey)) {
      persistedObjectKeys.delete(audioData);
      audioBlobKey = null;
    }
    if (!audioSegmentsMeta && !audioBlobKey && !audioContainer) {
      // v6.20.17: prologue waypoint — the write branch also covers
      // the synchronous WAV encode of a decoded buffer, so the start
      // event fires before the blob is built.
      emitSaveEvent('autosave-audio-start', {
        line: '[保存] メイン音源 書き込み 開始',
        lineOnceKey: 'autosave-audio-start',
      });
      // (a) Container reference: no bytes are copied or re-encoded;
      // the shared container record is written once by
      // ensureContainerRecorded and the snapshot keeps only the
      // entry's directory record. The guard keeps a stale reference
      // from winning over a replaced file: after a project save
      // converts the track (AAC), audioData.file holds DIFFERENT bytes
      // than the ZIP entry, and those must be what gets persisted —
      // so the reference is used only when there is no file, or the
      // file is exactly the entry's bytes (the shape a container-form
      // restore produces).
      const audioRef = containerRefFor(audioData);
      if (
        audioRef &&
        (!(audioData.file instanceof Blob) || audioData.file.size === audioRef.rawSize)
      ) {
        const containerKey = await ensureContainerRecorded(db, audioRef.store, activeBlobKeys, emitSaveEvent, existingBlobKeys);
        if (containerKey) {
          audioContainer = {
            containerKey,
            entryRef: {
              name: audioRef.name,
              crc32: audioRef.crc32 >>> 0,
              compSize: audioRef.compSize,
              rawSize: audioRef.rawSize,
              localHeaderOffset: audioRef.localHeaderOffset,
              method: audioRef.method,
              flags: audioRef.flags,
            },
          };
          persistedAudioContainers.set(audioData, audioContainer);
          persistedAudioForms.set(audioData, 'container');
          emitSaveEvent('autosave-audio-done', {
            detail: 'container',
            line: '[保存] メイン音源 書き込み 完了 (コンテナ参照)',
            lineOnceKey: 'autosave-audio-done',
          });
        }
      }
      // (b)/(c) Byte form: the original file as-is when present,
      // otherwise the WAV re-encode of the decoded buffer (unchanged
      // fallback semantics for PCM-only sources).
      // v6.20.22: the file form ALSO gets a content-derived key
      // (`audio:<size>:<CRC32 hex>`), so a main track whose bytes an
      // earlier session already recorded is not rewritten either —
      // through v6.20.21 every import created a fresh audioData
      // object (the persistence bookkeeping is per-runtime), so the
      // same file was written under a new random key on every save
      // (the device records show 「元ファイル 4.7 MB」 written every
      // session). The key is computed only when it is cheap and
      // safe: the file form at or below AUDIO_CONTENT_KEY_MAX_BYTES,
      // scanned with crc32OfBuffer over the file's ArrayBuffer. The
      // WAV form keeps the legacy random key — its blob only exists
      // after the (memory-critical) encode, and keying it would need
      // a second full pass over up to ~435 MB — and so do oversize
      // files, whose bytes an IndexedDB put never has to
      // materialize. A content-key hit reports through the same
      // 「書き込み省略」 line as the in-session reuse path.
      if (!audioContainer) {
        let audioBlob = audioData.file instanceof Blob ? audioData.file : null;
        let audioForm = audioBlob ? 'blob' : null;
        if (!audioBlob && audioData.audioBuffer) {
          audioBlob = audioBufferToWavBlob(audioData.audioBuffer);
          audioForm = 'wav';
        }
        if (audioBlob) {
          let contentKey = null;
          if (audioForm === 'blob' && audioBlob.size <= AUDIO_CONTENT_KEY_MAX_BYTES) {
            try {
              const buf = await audioBlob.arrayBuffer();
              contentKey = `audio:${audioBlob.size}:${crc32OfBuffer(buf).toString(16).padStart(8, '0')}`;
            } catch (_) {
              contentKey = null;
            }
          }
          if (contentKey && existingBlobKeys.has(contentKey)) {
            audioBlobKey = contentKey;
            persistedObjectKeys.set(audioData, audioBlobKey);
            persistedAudioForms.set(audioData, audioForm);
            emitSaveEvent('autosave-audio-done', {
              detail: audioForm,
              line: '[保存] メイン音源は保存済み（書き込み省略）',
              lineOnceKey: 'autosave-audio-done',
            });
          } else {
            audioBlobKey = contentKey || `audio:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            await idbPut(db, STORE_BLOBS, {
              key: audioBlobKey,
              blob: audioBlob,
              name: audioData.name || 'audio.wav',
            });
            existingBlobKeys.add(audioBlobKey);
            persistedObjectKeys.set(audioData, audioBlobKey);
            persistedAudioForms.set(audioData, audioForm);
            emitSaveEvent('autosave-audio-done', {
              detail: audioForm,
              line:
                audioForm === 'wav'
                  ? `[保存] メイン音源 書き込み 完了 (WAV変換 ${(audioBlob.size / (1024 * 1024)).toFixed(1)} MB)`
                  : `[保存] メイン音源 書き込み 完了 (元ファイル ${(audioBlob.size / (1024 * 1024)).toFixed(1)} MB)`,
              lineOnceKey: 'autosave-audio-done',
            });
          }
        } else {
          audioBlobKey = null;
        }
      }
    } else if (!audioSegmentsMeta) {
      // v6.20.17: prologue waypoint — this save reuses the audio
      // record written by an earlier save; say so explicitly so the
      // trace has no unexplained gap between the key listing and the
      // breakdown. v6.20.18: the detail still names the persisted
      // form when it is known.
      emitSaveEvent('autosave-audio-done', {
        detail: persistedAudioForms.get(audioData) || 'reused',
        line: '[保存] メイン音源は保存済み（書き込み省略）',
        lineOnceKey: 'autosave-audio-done',
      });
    }
    if (audioBlobKey) activeBlobKeys.add(audioBlobKey);
    if (audioContainer) activeBlobKeys.add(audioContainer.containerKey);

    // 2. Persist deck asset blobs ONLY for new/replaced deck item references
    // v6.20.15: breakdown pre-count, using the exact predicate the loop
    // below will apply (containerRefFor), so the logged split is the
    // split the save will actually take: entryRef assets that can be
    // persisted by container reference, entryRef assets that will fall
    // back to per-asset extraction, and assets with no entryRef.
    let deferrableCount = 0;
    let fallbackCount = 0;
    let normalCount = 0;
    for (const item of deck) {
      if (!item) continue;
      if (item.entryRef) {
        // v6.20.31: streaming-installed references also persist by
        // reference (bytes already in the DB), so they count as
        // deferrable alongside container references.
        if (containerRefFor(item) || installedRefFor(item)) deferrableCount++;
        else fallbackCount++;
      } else {
        normalCount++;
      }
    }
    emitSaveEvent('autosave-breakdown', {
      detail: `defer=${deferrableCount} fallback=${fallbackCount} normal=${normalCount}`,
      // v6.20.16: compact key=value style, so the line stays readable
      // in the popup's line log next to the other [保存] waypoints.
      line: `[保存] 内訳 entryRef=${deferrableCount + fallbackCount} コンテナ可=${deferrableCount} 個別=${fallbackCount} 通常=${normalCount}`,
      lineOnceKey: 'autosave-breakdown',
    });

    const assetsMeta = [];
    let deferredSaved = 0;
    let individualSaved = 0;
    for (let i = 0; i < deck.length; i++) {
      const item = deck[i];
      if (!item) continue;

      let blobKey = persistedObjectKeys.get(item) || null;
      if (blobKey && !existingBlobKeys.has(blobKey)) {
        // v7.0.3: the record behind a session-frozen key can be gone
        // (discard / another tab's prune) — the same dangling-record
        // guard as the reference images (v7.0.1). Drop the mapping
        // and let the normal write path below store the bytes again;
        // through v7.0.2 the snapshot kept pointing at the missing
        // record and the asset silently vanished on restore.
        persistedObjectKeys.delete(item);
        persistedObjectBlobs.delete(item);
        blobKey = null;
      } else if (blobKey) {
        // v7.0.3: stale-entity guard (audit scenario H).
        // ensureAudioBuffer (audio.js) trims long audio assets IN
        // PLACE, swapping mediaBlob after the original bytes were
        // already persisted under this key; a bare key hit then kept
        // the snapshot pointing at the pre-trim blob next to the
        // trimmed metadata. When the blob that was written is known
        // and the item's current byte source is a different Blob
        // object, rewrite from the current source. (Restored items
        // register their source at restore; see the restore loop.)
        const writtenBlob = persistedObjectBlobs.get(item);
        const sourceBlob = item.isVideo || item.isAudio ? item.mediaBlob : item.sourceBlob;
        if (writtenBlob && sourceBlob instanceof Blob && writtenBlob !== sourceBlob) {
          persistedObjectKeys.delete(item);
          persistedObjectBlobs.delete(item);
          blobKey = null;
        }
      }
      let containerKey = null;
      let entryRefMeta = null;
      // v6.20.31: install id when this asset persists as a streaming
      // install reference (entryRefMeta then carries its record).
      let installId = null;
      // v6.20.14: a deferred asset (entryRef into a retained project ZIP)
      // is persisted by reference: the ZIP container is stored once and
      // the asset keeps only its directory record. Extracting all ~1000
      // entries during auto-save (the pre-6.20.14 flow) spiked memory
      // enough to kill phone tabs seconds after a large project opened.
      // Trimmed assets are excluded: their bytes no longer match the ZIP
      // entry, so they keep the per-asset blob path below.
      const ref = item.entryRef;
      const canDeferToContainer = Boolean(containerRefFor(item));
      if (item.isText && item.textStyle && !item.isVideo && !item.isAudio) {
        // Text cards can be regenerated instantly from textStyle without storing a PNG blob
        blobKey = null;
      } else if (canDeferToContainer) {
        containerKey = await ensureContainerRecorded(db, ref.store, activeBlobKeys, emitSaveEvent, existingBlobKeys);
        if (containerKey) {
          deferredSaved++;
          entryRefMeta = {
            name: ref.name,
            crc32: ref.crc32 >>> 0,
            compSize: ref.compSize,
            rawSize: ref.rawSize,
            localHeaderOffset: ref.localHeaderOffset,
            method: ref.method,
            flags: ref.flags,
          };
          blobKey = null;
          // Any per-asset blob written for this item earlier is now
          // unreferenced; drop the mapping so it gets pruned below.
          persistedObjectKeys.delete(item);
        }
      }
      // v6.20.31: a streaming-installed asset persists by reference as
      // well: its decompressed bytes already sit in the blobs store as
      // an install record, so the snapshot keeps only the install id +
      // directory record and the record's key joins the prune
      // keep-set. Nothing is read or written for the asset itself.
      if (!containerKey && !(item.isText && item.textStyle && !item.isVideo && !item.isAudio)) {
        const iref = installedRefFor(item);
        // v7.0.3: persist by install reference only while the
        // install record is actually in the store this save (the
        // same existence check as every other form). When it is
        // gone, fall through to the per-asset blob path below:
        // ensureAudioBlob re-materializes the bytes when it still
        // can, and the snapshot never points at a missing record.
        if (iref && existingBlobKeys.has(installedEntryKey(iref.store.installId, iref.name))) {
          installId = iref.store.installId;
          entryRefMeta = entryRefMetaOf(iref);
          deferredSaved++;
          blobKey = null;
          activeBlobKeys.add(installedEntryKey(installId, iref.name));
          persistedObjectKeys.delete(item);
        }
      }
      if (!containerKey && !installId && !blobKey && !(item.isText && item.textStyle && !item.isVideo && !item.isAudio)) {
        blobKey = `asset:${item.id}:${Date.now()}_${i}`;
        let blob = null;
        if (item.mediaType === 'midi' && !item.isMainMidiMirror && item.midiBytes) {
          // v8.0.0: MIDI ステージ素材の実体は .mid バイト列
          // (ミラーはメイン音源の blob と共有するため書かない)。
          blob = new Blob([item.midiBytes], { type: 'audio/midi' });
        } else if (item.isVideo && item.mediaBlob instanceof Blob) {
          blob = item.mediaBlob;
        } else if (item.isAudio) {
          blob =
            item.mediaBlob instanceof Blob
              ? item.mediaBlob
              : item.audioBuffer
              ? audioBufferToWavBlob(item.audioBuffer)
              : item.entryRef
              ? // Fallback (no retained container): deferred assets must
                // materialize their ZIP entry before persisting; the
                // entry store does not survive a restore, so the
                // snapshot needs the real bytes.
                await ensureAudioBlob(item)
              : null;
        } else if (item.sourceBlob instanceof Blob) {
          blob = item.sourceBlob;
        } else if (item.canvas) {
          // v8.1.12: 中身が空になっていれば、元の画像から入れ直してから保存する
          blob = (await encodeCanvasPng(item)).blob;
        }
        if (blob) {
          await idbPut(db, STORE_BLOBS, {
            key: blobKey,
            blob,
            name: item.name || item.id,
          });
          persistedObjectKeys.set(item, blobKey);
          // v7.0.3: remember WHICH blob was written (stale guard).
          persistedObjectBlobs.set(item, blob);
          // v6.20.15: per-asset (fallback) saves leave chunked progress
          // in the session log — the only place a long extraction loop
          // can still hide. Container-referenced assets never get here.
          individualSaved++;
          if (individualSaved % 250 === 0) {
            emitSaveEvent('autosave-assets-progress', {
              detail: `individual=${individualSaved}`,
              line: `[保存] 素材の個別保存 進捗 (${individualSaved}件)`,
              lineOnceKey: `autosave-assets-progress-${individualSaved}`,
            });
          }
        } else {
          blobKey = null;
        }
      }

      if (blobKey) activeBlobKeys.add(blobKey);

      assetsMeta.push({
        id: item.id,
        name: item.name || item.id,
        isText: Boolean(item.isText),
        textStyle: item.textStyle ? { ...item.textStyle } : null,
        isVideo: Boolean(item.isVideo),
        isAudio: Boolean(item.isAudio),
        duration: Number(item.duration) || 0,
        mediaExt: item.mediaExt || '',
        blobKey,
        ...(item.mediaType === 'midi'
          ? {
              mediaType: 'midi',
              isMainMidi: Boolean(item.isMainMidiMirror),
              midiSettings: normalizeMidiSettings(item.midiSettings),
              ...(item.midiBg && item.midiBg !== 'night' ? { midiBg: item.midiBg } : {}),
            }
          : {}),
        ...(containerKey && entryRefMeta ? { containerKey, entryRef: entryRefMeta } : {}),
        ...(installId && entryRefMeta ? { installId, entryRef: entryRefMeta } : {}),
      });
    }

    // v6.20.15: the loop's actual outcome (the breakdown above is the
    // forecast; this is what really happened, e.g. when a container
    // write failed and an asset fell back to the per-asset path).
    emitSaveEvent('autosave-assets-done', {
      detail: `deferred=${deferredSaved} individual=${individualSaved}`,
      line: `[保存] 素材保存 完了 (コンテナ参照 ${deferredSaved}件 / 個別 ${individualSaved}件)`,
      lineOnceKey: 'autosave-assets-done',
    });

    // 2.5 v6.20.39: persist references. Text bodies are small and ride
    // inside the snapshot itself; image bytes follow the deck-asset
    // blob pattern — written once per Blob object under a deterministic
    // `reference:<id>` key, with the key joining the prune keep-set.
    const referencesMeta = [];
    for (const ref of normalizeReferences(references)) {
      if (ref.kind === 'text') {
        referencesMeta.push({ id: ref.id, name: ref.name, kind: 'text', ext: ref.ext, text: ref.text });
        continue;
      }
      if (!(ref.blob instanceof Blob)) continue;
      let blobKey = persistedReferenceBlobKeys.get(ref.blob) || null;
      // v7.0.1: the WeakMap only proves this Blob was written at some
      // point in this session — not that the record still exists. A
      // discard (clearAutoSaveSnapshot) or another tab's prune can
      // remove it while the WeakMap entry lives on, and skipping the
      // write then left the snapshot pointing at a missing blob (the
      // reference vanished on the next restore). Verify against this
      // save's existing-key listing and rewrite when it is gone.
      if (!blobKey || !existingBlobKeys.has(blobKey)) {
        blobKey = blobKey || `reference:${ref.id}`;
        await idbPut(db, STORE_BLOBS, { key: blobKey, blob: ref.blob, name: ref.name || ref.id });
        existingBlobKeys.add(blobKey);
        persistedReferenceBlobKeys.set(ref.blob, blobKey);
      }
      activeBlobKeys.add(blobKey);
      referencesMeta.push({ id: ref.id, name: ref.name, kind: 'image', ext: ref.ext, blobKey, size: ref.blob.size || 0 });
    }

    // 2.6 v7.0.29: persist the AAC export-audio cache (derived data).
    // The descriptor rides inside the snapshot; the ADTS bytes follow
    // the reference-image blob pattern under one fixed key. A save
    // without a cache simply omits the field and the prune below drops
    // the blob — losing it costs nothing but a re-encode.
    let audioCacheMeta = null;
    if (audioCache && audioCache.descriptor) {
      if (audioCache.blob instanceof Blob) {
        let blobKey = persistedAudioCacheBlobKeys.get(audioCache.blob) || null;
        if (!blobKey || !existingBlobKeys.has(blobKey)) {
          blobKey = AUDIO_CACHE_BLOB_KEY;
          await idbPut(db, STORE_BLOBS, { key: blobKey, blob: audioCache.blob, name: 'export-audio.aac' });
          existingBlobKeys.add(blobKey);
          persistedAudioCacheBlobKeys.set(audioCache.blob, blobKey);
        }
        activeBlobKeys.add(blobKey);
        audioCacheMeta = { descriptor: audioCache.descriptor, blobKey };
      } else if (audioCache.blobKey && existingBlobKeys.has(audioCache.blobKey)) {
        // Holder restored from a previous snapshot (bytes not loaded
        // into memory yet): keep the existing record alive instead of
        // letting the prune drop it.
        activeBlobKeys.add(audioCache.blobKey);
        audioCacheMeta = { descriptor: audioCache.descriptor, blobKey: audioCache.blobKey };
      }
    }

    // 2.7 v8.0.0: persist the MIDI bake cache (derived PCM as WAV).
    // Same fixed-key pattern as the AAC cache: the bake key rides in
    // the snapshot, bytes under one fixed blob key; a save without a
    // cache omits the field and the prune drops the blob.
    let midiBakeMeta = null;
    if (midiBakeCache && midiBakeCache.key) {
      if (midiBakeCache.blob instanceof Blob) {
        let blobKey = persistedMidiBakeBlobKeys.get(midiBakeCache.blob) || null;
        if (!blobKey || !existingBlobKeys.has(blobKey)) {
          blobKey = MIDI_BAKE_BLOB_KEY;
          await idbPut(db, STORE_BLOBS, { key: blobKey, blob: midiBakeCache.blob, name: 'midi-bake.wav' });
          existingBlobKeys.add(blobKey);
          persistedMidiBakeBlobKeys.set(midiBakeCache.blob, blobKey);
        }
        activeBlobKeys.add(blobKey);
        midiBakeMeta = { key: midiBakeCache.key, blobKey };
      } else if (midiBakeCache.blobKey && existingBlobKeys.has(midiBakeCache.blobKey)) {
        activeBlobKeys.add(midiBakeCache.blobKey);
        midiBakeMeta = { key: midiBakeCache.key, blobKey: midiBakeCache.blobKey };
      }
    }

    // 3. Write lightweight snapshot metadata
    const savedAt = Date.now();
    const snapshot = {
      key: SNAPSHOT_KEY,
      savedAt,
      audioName: audioData.name || 'audio.wav',
      ...(Array.isArray(audioData.previousNames) && audioData.previousNames.length > 0
        ? { audioPreviousNames: audioData.previousNames.slice(-10) }
        : {}),
      // v7.0.36: MP3変換ダイアログの抑止フラグ（立てたときだけ書く。
      // project.json 側の audio.mp3ConvertPromptSuppressed と対）。
      ...(audioData.mp3ConvertPromptSuppressed
        ? { audioMp3ConvertPromptSuppressed: true }
        : {}),
      // v7.0.39: 単一ファイル出自の記録（立てたときだけ書く。
      // project.json 側の audio.provenance と対）。通さないと復元で
      // 消えて適格の近道を失う（安全側だが、変換音源の復元で毎回
      // 近道が消えるのは本末転倒なので明示的に通す）。
      ...(normalizeMainProvenance(audioData.mainProvenance)
        ? { audioMainProvenance: normalizeMainProvenance(audioData.mainProvenance) }
        : {}),
      // v8.0.0: メイン種別 MIDI とパート設定 (立てたときだけ書く。
      // project.json 側の audio.kind / audio.midi と対)。
      ...(audioData.kind === 'midi'
        ? { audioKind: 'midi', audioMidi: normalizeMidiSettings(audioData.midiSettings) }
        : {}),
      // v8.0.0: MIDI ベイクキャッシュのキー + blob キー (2.7で構築)。
      ...(midiBakeMeta ? { midiBakeCache: midiBakeMeta } : {}),
      audioDuration: Number(audioData.duration) || 0,
      audioBlobKey,
      // v6.20.18: container-form main audio — the snapshot references
      // the shared ZIP container record plus the entry's directory
      // record instead of a per-audio blob. Older snapshots simply
      // lack these fields and restore through the blob path.
      ...(audioContainer
        ? { audioContainerKey: audioContainer.containerKey, audioEntryRef: audioContainer.entryRef }
        : {}),
      // v6.20.27: segmented main audio — per-segment persistence
      // records. Snapshots without this field restore as a single
      // track (one segment), exactly as before.
      ...(audioSegmentsMeta ? { audioSegments: audioSegmentsMeta } : {}),
      bpm,
      beatOffset,
      quantizeEnabled: Boolean(quantizeEnabled),
      mutedLanes: [...mutedLanes],
      soloLanes: [...soloLanes],
      lockedLanes: [...lockedLanes],
      bgConfig: { ...(bgConfig || { c1: '#09090b', c2: '#09090b' }) },
      // v8.2.2: 画面サイズ（project.json の stage.width/height と対）。
      // v8.2.1 まで書いておらず、復元すると横長の作品も 720x1280 に
      // なっていた。
      ...(normalizeStageSize(stageSize) ? { stageSize: normalizeStageSize(stageSize) } : {}),
      exportConfig: { ...(exportConfig || {}) },
      groupNames: { ...(groupNames || {}) },
      effectSets: normalizeEffectSets(effectSets),
      fileNameBase: sanitizeFileNameBase(fileNameBase),
      ...(loadedFileName ? { loadedFileName: String(loadedFileName).slice(0, 160) } : {}), // v8.1.10
      assetGroups: Array.isArray(assetGroups)
        ? assetGroups.map((g) => ({ ...g, assetIds: [...(g.assetIds || [])] }))
        : [],
      sceneGroups: Array.isArray(sceneGroups)
        ? sceneGroups.map((g) => ({ ...g, groupIds: [...(g.groupIds || [])] }))
        : [],
      // v6.20.36: 静止画（サムネイル）もオートセーブ対象。正規化した
      // ディープコピーを保存し、復元時にそのまま state へ戻す。
      stills: normalizeStills(stills),
      // v6.20.39: リファレンスもオートセーブ対象。テキストは本文を
      // 含み、画像は blobs ストアのキーだけを持つ形（2.5で構築）。
      references: referencesMeta,
      // v8.2.2: AI編集の履歴（project.json の aiEditHistory と対。
      // あるときだけ書く）。
      ...(Array.isArray(aiEditHistory) && aiEditHistory.length > 0
        ? { aiEditHistory: aiEditHistory.slice(-50).map((h) => ({ ...h })) }
        : {}),
      // v7.0.29: AAC キャッシュの記述子 + blob キー (2.6で構築)。
      ...(audioCacheMeta ? { audioCache: audioCacheMeta } : {}),
      selectedClipId,
      assets: assetsMeta,
      clips: sanitizeClipsForStorage(clips),
    };

    // v6.20.15: serialization (incl. sanitizeClipsForStorage over every
    // clip) is a distinct step from the write — with thousands of clips
    // the structured clone is large enough to matter on a phone.
    emitSaveEvent('autosave-serialize-done', {
      detail: `clips=${snapshot.clips.length} assets=${snapshot.assets.length}`,
      line: `[保存] 状態シリアライズ 完了 (クリップ${snapshot.clips.length}件)`,
      lineOnceKey: 'autosave-serialize-done',
    });

    await idbPut(db, STORE_META, snapshot);

    emitSaveEvent('autosave-meta-written', {
      line: '[保存] スナップショット書き込み 完了',
      lineOnceKey: 'autosave-meta-written',
    });

    // 4. Prune orphaned blobs so storage never bloats over long sessions.
    // v6.20.19: audited and lightened. The audit of the pre-6.20.19
    // prune: the DECISION was already keys-only (a getAllKeys listing
    // filtered against activeBlobKeys in memory — no record value is
    // ever read), and what it deletes is every blobs key the fresh
    // snapshot does not reference: orphaned `audio:` blobs, per-asset
    // `asset:` blobs, and `container:` records — container keys are
    // minted per session/store object, so each of this morning's
    // crashed sessions (v6.20.13–17, which died before ever reaching
    // the prune) could leave a ~34 MB container behind (the v6.20.18
    // device run listed 38 keys at save start, most of them stale).
    // The problem was the SHAPE: all deletes ran inside ONE readwrite
    // transaction with no yield, and the only event fired after that
    // transaction committed — making the prune the one long silent
    // step after 'autosave-meta-written', exactly where the v6.20.18
    // device record ends (meta-written 9:15:32, last heartbeat
    // 9:15:34, no prune event). The prune now reports its start
    // (target count) and per-batch progress, and deletes in small
    // batches (PRUNE_DELETE_BATCH_SIZE keys per transaction),
    // yielding to the event loop between batches. The key set it
    // keeps is unchanged: anything in activeBlobKeys — including the
    // container this session is using — is never deleted.
    // v6.20.20: container keys are content-derived now, so a session
    // no longer leaves a fresh ~34 MB container behind each time; the
    // legacy per-session containers from before the change are
    // unreferenced and pruned here exactly as before.
    // v6.20.22: audit of the v6.20.21 device record (the content-keyed
    // container written by v6.20.20 was MISSING at the next session's
    // save, which rewrote all 34.3 MB and then died inside the prune).
    // The keep-set above is built per save from exactly what the fresh
    // snapshot references — the main-audio key, every asset's blob
    // key, and the container keys ensureContainerRecorded adds for
    // both the written and the reused path — so THIS save's prune can
    // never delete the container this save is using (the v6.20.20
    // arithmetic confirms it: 41 keys in, 2 written, 41 pruned, and
    // the 2 survivors were that save's audio blob + content
    // container). The content key itself is a pure function of the
    // ZIP bytes (containerContentKey over the raw file bytes the
    // import retained — no repacking), so a different key is not the
    // explanation either. What the prune DOES do is global: it
    // deletes every blobs key the LATEST snapshot does not reference,
    // whoever wrote it. Between the v6.20.20 save (09:40:49, DB left
    // with exactly 2 keys) and the v6.20.21 save's key listing (23
    // keys, neither of the 2 among them), an intervening save of a
    // DIFFERENT state — or a discard (clearAutoSaveSnapshot) followed
    // by a save — must have run: its prune removed both records and
    // its own 23 blob records (a different project's audio + per-asset
    // blobs; the boot demo project would account for only 5) are what
    // the v6.20.21 save then listed and targeted. A content-addressed
    // container's usefulness is NOT scoped to the latest snapshot —
    // any future import of the same ZIP, in any session, reuses it —
    // so the prune now EXEMPTS content-format container keys
    // outright: once written, a content container survives every
    // later prune and is removed only by an explicit discard
    // (clearAutoSaveSnapshot). Legacy per-session containers, audio:
    // and asset: blobs and anything else keep the existing
    // referenced-or-pruned rule. The cost is one retained record per
    // distinct imported ZIP (bounded by the set of projects actually
    // opened, and visible in the prune-start breakdown below).
    // v6.20.22 (measurement): the prune-start event now also breaks
    // the targets down by key kind (container: with the total MB
    // parsed from the size embedded in the key, audio:, asset:,
    // other) and reports how many content containers were exempted,
    // so the next device record shows WHAT an intervening save left
    // behind instead of just a count.
    const allKeys = await idbGetAllKeys(db, STORE_BLOBS);
    const staleKeys = [];
    let exemptContainers = 0;
    const pruneKinds = { container: 0, containerBytes: 0, audio: 0, asset: 0, other: 0 };
    for (const k of allKeys) {
      if (activeBlobKeys.has(k)) continue;
      if (CONTAINER_CONTENT_KEY_RE.test(k)) {
        exemptContainers++;
        continue;
      }
      staleKeys.push(k);
      if (k.startsWith('container:')) {
        pruneKinds.container++;
        const sizePart = Number(k.split(':')[1]);
        if (Number.isFinite(sizePart) && sizePart > 0) pruneKinds.containerBytes += sizePart;
      } else if (k.startsWith('audio:')) {
        pruneKinds.audio++;
      } else if (k.startsWith('asset:')) {
        pruneKinds.asset++;
      } else {
        pruneKinds.other++;
      }
    }
    const pruneContainerMb = (pruneKinds.containerBytes / (1024 * 1024)).toFixed(1);
    emitSaveEvent('autosave-prune-start', {
      detail:
        `targets=${staleKeys.length} container=${pruneKinds.container} containerBytes=${pruneKinds.containerBytes} ` +
        `audio=${pruneKinds.audio} asset=${pruneKinds.asset} other=${pruneKinds.other} exemptContainers=${exemptContainers}`,
      line:
        `[保存] 剪定 開始 (対象 ${staleKeys.length}件 / 内訳 container ${pruneKinds.container}件 ${pruneContainerMb}MB・audio ${pruneKinds.audio}件・asset ${pruneKinds.asset}件・他 ${pruneKinds.other}件` +
        (exemptContainers > 0 ? ` / 内容キーcontainer保持 ${exemptContainers}件` : '') +
        ')',
      lineOnceKey: 'autosave-prune-start',
    });
    let prunedCount = 0;
    for (let i = 0; i < staleKeys.length; i += PRUNE_DELETE_BATCH_SIZE) {
      const batch = staleKeys.slice(i, i + PRUNE_DELETE_BATCH_SIZE);
      await idbDeleteKeys(db, STORE_BLOBS, batch);
      prunedCount += batch.length;
      emitSaveEvent('autosave-prune-progress', {
        detail: `deleted=${prunedCount}/${staleKeys.length}`,
        line: `[保存] 剪定 進捗 (削除 ${prunedCount}/${staleKeys.length}件)`,
        lineOnceKey: `autosave-prune-progress-${prunedCount}`,
      });
      if (i + PRUNE_DELETE_BATCH_SIZE < staleKeys.length) {
        // Yield between batches so a long prune never holds the main
        // thread (same idiom as restoreAutoSaveSnapshot's report()).
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    emitSaveEvent('autosave-pruned', {
      detail: `deleted=${prunedCount}`,
      line: `[保存] 旧blob剪定 完了 (削除 ${prunedCount}件)`,
      lineOnceKey: 'autosave-pruned',
    });

    return { savedAt };
  } finally {
    db.close();
  }
}

/**
 * v8.2.2: 画面サイズの記録が無い自動保存（v8.2.1 以前）のための手がかり。
 * スナップショットが参照しているプロジェクトZIPの project.json から
 * stage.width/height を読む。読み込んだ時点の値であって、その後に
 * アプリで変えた分は分からないため、自動では適用せず候補として返す。
 * 画面サイズは連結しても先頭側のものが残るので、メイン音源のZIPを先に見る。
 * 複数のZIPで値が食い違う・読めない場合は null（手がかりなし）。
 */
async function findStageSizeHint(snap, loadStore) {
  const readSize = async (containerKey) => {
    try {
      const store = await loadStore(containerKey);
      if (!store) return null;
      const names = [...store.entries.keys()]
        .filter((n) => /(^|\/)project\.json$/i.test(n))
        .sort((a, b) => a.length - b.length);
      if (names.length === 0) return null;
      const bytes = await extractZipEntryBytes({ store, ...store.entries.get(names[0]) });
      const stage = JSON.parse(new TextDecoder().decode(bytes))?.stage;
      return normalizeStageSize({ width: stage?.width, height: stage?.height });
    } catch (err) {
      console.warn('[VERMILION] Stage-size hint read failed:', containerKey, err);
      return null;
    }
  };
  const mainKey = snap.audioContainerKey || snap.audioSegments?.[0]?.containerKey || null;
  if (mainKey) {
    const size = await readSize(mainKey);
    if (size) return size;
  }
  const keys = new Set((Array.isArray(snap.assets) ? snap.assets : []).map((a) => a?.containerKey).filter(Boolean));
  let found = null;
  for (const key of keys) {
    const size = await readSize(key);
    if (!size) continue;
    if (found && (found.width !== size.width || found.height !== size.height)) return null;
    found = size;
  }
  return found;
}

/**
 * Restore the full project (audio + deck + clips + settings) from IndexedDB.
 */
export async function restoreAutoSaveSnapshot({ onProgress } = {}) {
  // v6.20.29: フェーズ所要の計測（記録のみ。復元の処理内容・順序は
  // 変えない）。新規読み込みと同名の [読込] フェーズ行を復元経路でも
  // 残すための起点と、行だけを送る reportPhase（進捗の現在値をそのまま
  // 再送するため、進捗表示は変わらない）。
  const phaseT0 = performance.now();
  const phaseMs = () => Math.round(performance.now() - phaseT0);
  let lastReport = { progress: 0, step: '', detail: '' };
  const report = async (progress, step, detail = '', log = null) => {
    lastReport = { progress, step, detail };
    onProgress?.({ progress, step, detail, ...(log ? { log } : {}) });
    await new Promise((r) => setTimeout(r, 0));
  };
  const reportPhase = (line) => {
    onProgress?.({ ...lastReport, log: line });
  };

  await report(0.05, '自動保存データを読み込み中...');
  const db = await openAutoSaveDb();
  try {
    const snap = await idbGet(db, STORE_META, SNAPSHOT_KEY);
    if (!snap) {
      throw new Error('自動保存データが見つかりませんでした。');
    }

    // 1. Restore main audio
    await report(0.15, '音源データを復元中...', snap.audioName || 'audio');
    // v6.20.14: containers shared by many assets are read/parsed once.
    // (Declared here because the main-audio restore below may already
    // need it — v6.20.18.)
    const containerStoreCache = new Map();
    // v6.20.31: installed stores (streaming install) shared per install
    // id across the segment and deck restores below. The store object
    // itself is stateless (reads go to IndexedDB per extraction), so
    // one instance per install id is all the sharing needed.
    const installedStoreCache = new Map();
    const loadInstalledStore = (installId) => {
      if (!installedStoreCache.has(installId)) {
        installedStoreCache.set(installId, createInstalledEntryStore(installId, null));
      }
      return installedStoreCache.get(installId);
    };
    // v6.20.29: コンテナstore構築のフェーズ行（初回構築時のみ・記録のみ）。
    // loadContainerStore のキャッシュ挙動はそのままに、最初に実構築が
    // 終わった時点でサイズと所要を1行残す。
    let containerPhaseLogged = false;
    const loadContainerStoreTimed = async (key) => {
      const storeT0 = performance.now();
      const store = await loadContainerStore(db, key, containerStoreCache);
      if (store && !containerPhaseLogged) {
        containerPhaseLogged = true;
        const size = persistedContainers.get(store)?.size;
        const mb = typeof size === 'number' ? size / (1024 * 1024) : 0;
        reportPhase(`[読込] コンテナstore構築 完了 (${mb.toFixed(1)} MB, ${Math.round(performance.now() - storeT0)}ms)`);
      }
      return store;
    };
    // v6.20.27: segmented snapshot — rebuild the track segment by
    // segment. Container-form segments re-attach to the rebuilt ZIP
    // store (no bytes extracted, exactly like deferred deck assets);
    // blob-form segments read their own record. Any missing piece
    // leaves audioData null, and the legacy path below then reports
    // the missing audio exactly as it does for older snapshots.
    let audioData = null;
    if (Array.isArray(snap.audioSegments) && snap.audioSegments.length > 0) {
      const segments = [];
      let segmentsOk = true;
      for (const meta of snap.audioSegments) {
        if (meta?.installId && meta?.entryRef) {
          // v6.20.31: streaming-installed segment. Re-attach to the
          // install store; no bytes are read here — extraction (with
          // size + CRC verification) happens on first decode, exactly
          // like the container form.
          const store = loadInstalledStore(meta.installId);
          const seg = createMainSegment({
            name: meta.name || 'audio',
            duration: meta.duration,
            entryRef: { store, ...meta.entryRef },
          });
          persistedSegmentInstalls.set(seg, {
            installId: meta.installId,
            entryRef: entryRefMetaOf(meta.entryRef),
          });
          segments.push(seg);
        } else if (meta?.containerKey && meta?.entryRef) {
          const store = await loadContainerStoreTimed(meta.containerKey);
          const entryInfo = store ? store.entries.get(meta.entryRef.name) || meta.entryRef : null;
          if (!store || !entryInfo) {
            segmentsOk = false;
            break;
          }
          const seg = createMainSegment({
            name: meta.name || 'audio',
            duration: meta.duration,
            entryRef: { store, ...entryInfo },
          });
          persistedSegmentContainers.set(seg, {
            containerKey: meta.containerKey,
            entryRef: {
              name: meta.entryRef.name,
              crc32: meta.entryRef.crc32 >>> 0,
              compSize: meta.entryRef.compSize,
              rawSize: meta.entryRef.rawSize,
              localHeaderOffset: meta.entryRef.localHeaderOffset,
              method: meta.entryRef.method,
              flags: meta.entryRef.flags,
            },
          });
          segments.push(seg);
        } else if (meta?.blobKey) {
          const rec = await idbGet(db, STORE_BLOBS, meta.blobKey);
          if (!rec || !(rec.blob instanceof Blob)) {
            segmentsOk = false;
            break;
          }
          const seg = createMainSegment({
            name: meta.name || 'audio',
            duration: meta.duration,
            file: new File([rec.blob], meta.name || 'audio', { type: rec.blob.type || 'audio/mpeg' }),
          });
          persistedSegmentKeys.set(seg, meta.blobKey);
          segments.push(seg);
        } else {
          segmentsOk = false;
          break;
        }
      }
      if (segmentsOk && segments.length > 0) {
        await report(0.32, '音源を登録中（デコードは再生時）...', snap.audioName || '');
        audioData = createSegmentedMainAudioData({
          segments,
          name: snap.audioName || 'audio.wav',
          previousNames: Array.isArray(snap.audioPreviousNames) ? snap.audioPreviousNames : null,
          provenance: snap.audioMainProvenance || null,
        });
      }
    }
    if (!audioData) {
    let restoredFile = null;
    let restoredAudioEntryRef = null;
    let restoredAudioEntryMeta = null;
    if (snap.audioContainerKey && snap.audioEntryRef) {
      // v6.20.18: container-form main audio. The entry's bytes are
      // materialized ONCE here (size + CRC verified by
      // extractZipEntryBytes) into a File — the same shape a project
      // import produces — so playback, waveform and export consumers
      // behave exactly as with the blob form. The entry reference is
      // re-attached to the restored audioData (and registered in the
      // persistence bookkeeping) so later auto-saves keep using the
      // container form instead of writing the bytes out again.
      const store = await loadContainerStoreTimed(snap.audioContainerKey);
      const entryInfo = store ? store.entries.get(snap.audioEntryRef.name) || snap.audioEntryRef : null;
      if (store && entryInfo) {
        try {
          const audioBytes = await extractZipEntryBytes({ store, ...entryInfo });
          restoredFile = new File([audioBytes], snap.audioName || 'audio.wav', {
            type: audioMimeFromName(snap.audioName || entryInfo.name),
          });
          restoredAudioEntryRef = { store, ...entryInfo };
          restoredAudioEntryMeta = {
            name: entryInfo.name,
            crc32: entryInfo.crc32 >>> 0,
            compSize: entryInfo.compSize,
            rawSize: entryInfo.rawSize,
            localHeaderOffset: entryInfo.localHeaderOffset,
            method: entryInfo.method,
            flags: entryInfo.flags,
          };
        } catch (err) {
          console.warn('[VERMILION] Auto-save main-audio container extraction failed:', err);
          restoredFile = null;
          restoredAudioEntryRef = null;
          restoredAudioEntryMeta = null;
        }
      }
    }
    if (!restoredFile) {
      // Blob form (all snapshots through v6.20.17, and the fallback if
      // a container-form snapshot also carried a blob).
      const audioRec = snap.audioBlobKey ? await idbGet(db, STORE_BLOBS, snap.audioBlobKey) : null;
      if (!audioRec || !(audioRec.blob instanceof Blob)) {
        throw new Error('自動保存された音源データが見つかりませんでした。');
      }
      restoredFile = new File([audioRec.blob], snap.audioName || 'audio.wav', {
        type: audioRec.blob.type || 'audio/wav',
      });
    }
    const metaDuration = Number(snap.audioDuration) || 0;
    if (snap.audioKind === 'midi') {
      // v8.0.0: MIDI メインの復元。バイト列をパースして曲モデルで
      // 登録する (PCM ベイクは初回再生時。ベイクキャッシュが生きて
      // いれば app 側がキー照合のうえで復元する)。
      const midiBuf = await restoredFile.arrayBuffer();
      const song = parseMidiSong(midiBuf.slice(0), snap.audioName || 'song.mid');
      audioData = createMidiMainAudioData({
        file: restoredFile,
        name: snap.audioName || 'song.mid',
        bytes: new Uint8Array(midiBuf),
        song,
        settings: snap.audioMidi,
      });
      if (Array.isArray(snap.audioPreviousNames) && snap.audioPreviousNames.length > 0) {
        audioData.previousNames = snap.audioPreviousNames.map(String).slice(-10);
      }
    } else if (metaDuration > 0) {
      // v6.20.6: 尺メタデータがある場合はデコードせず遅延登録する。
      // 実デコードは再生・書き出し時の ensureMainAudioBuffer() で行う。
      await report(0.32, '音源を登録中（デコードは再生時）...', snap.audioName || '');
      audioData = createLazyMainAudioData({
        file: restoredFile,
        name: snap.audioName || 'audio.wav',
        duration: metaDuration,
        previousNames: Array.isArray(snap.audioPreviousNames) ? snap.audioPreviousNames : null,
      });
    } else {
      const audioArrayBuf = await restoredFile.arrayBuffer();
      await report(0.32, '音声データをデコード中...', snap.audioName || '');
      const actx = new (window.AudioContext || window.webkitAudioContext)();
      let decodedAudio;
      try {
        decodedAudio = await actx.decodeAudioData(audioArrayBuf.slice(0));
      } finally {
        await actx.close().catch(() => {});
      }

      await report(0.46, '音声波形を生成中...', `${decodedAudio.duration.toFixed(1)}秒`);
      const peaks = extractPeaks(decodedAudio, peakSamplesForDuration(decodedAudio.duration));
      audioData = {
        audioBuffer: decodedAudio,
        peaks,
        duration: decodedAudio.duration,
        file: restoredFile,
        name: snap.audioName || 'audio.wav',
        ...(Array.isArray(snap.audioPreviousNames) && snap.audioPreviousNames.length > 0
          ? { previousNames: snap.audioPreviousNames.map(String) }
          : {}),
      };
    }
    if (restoredAudioEntryRef) {
      // v6.20.18: keep the restored main track in container form for
      // later saves (see the container branch above).
      audioData.entryRef = restoredAudioEntryRef;
      persistedAudioContainers.set(audioData, {
        containerKey: snap.audioContainerKey,
        entryRef: restoredAudioEntryMeta,
      });
      persistedAudioForms.set(audioData, 'container');
    } else {
      markObjectPersisted(audioData, snap.audioBlobKey);
      if (snap.audioBlobKey) persistedAudioForms.set(audioData, 'blob');
    }
    }

    // v7.0.36: MP3変換ダイアログの抑止フラグを引き継ぐ（立てていない
    // スナップショットでは何も付けない）。
    if (audioData && snap.audioMp3ConvertPromptSuppressed === true) {
      audioData.mp3ConvertPromptSuppressed = true;
    }

    // v6.20.29: 音源登録の完了フェーズ行（新規読み込みと同名・記録のみ）。
    reportPhase(`[読込] 音源登録 完了 (${phaseMs()}ms)`);

    // 2. Restore deck assets
    const rawAssets = Array.isArray(snap.assets) ? snap.assets : [];
    const restoredDeck = [];
    const total = Math.max(1, rawAssets.length);

    // v6.20.29: 素材ループの開始フェーズ行と所要の計測（記録のみ）。
    reportPhase('[読込] 素材ループ 開始');
    const deckPhaseT0 = performance.now();
    // v7.0.9: 進捗 report は新規読み込み側と同じ 100ms 間引きにする
    // （従来は素材1件ごとに await して再描画と譲歩が走っていた）。
    // 250件ごとのフェーズ行は間引きに引っかかった回でも落とさない
    // よう reportPhase で直接記録し、最終件は必ず report する。
    let lastAssetReportAt = -Infinity;
    for (let i = 0; i < rawAssets.length; i++) {
      const meta = rawAssets[i];
      if (!meta) continue;
      const phaseLog = (i + 1) % 250 === 0 ? `[読込] 素材ループ 進捗 (${i + 1}/${rawAssets.length})` : null;
      const nowMs = performance.now();
      if (i === rawAssets.length - 1 || nowMs - lastAssetReportAt >= 100) {
        lastAssetReportAt = nowMs;
        await report(
          0.50 + ((i + 1) / total) * 0.42,
          `素材を復元中 (${i + 1}/${rawAssets.length})...`,
          meta.name || meta.id,
          phaseLog
        );
      } else if (phaseLog) {
        reportPhase(phaseLog);
      }

      if (meta.isAudio && meta.installId && meta.entryRef) {
        // v6.20.31: rebuild the deferred asset against the streaming
        // install store. No bytes are read here; ensureAudioBlob()
        // pulls (and CRC-verifies) the entry from IndexedDB on first
        // use, exactly like a fresh streaming install.
        const store = loadInstalledStore(meta.installId);
        const item = createLazyAudioClipAsset(null, {
          id: meta.id,
          name: meta.name,
          duration: meta.duration,
          mediaExt: meta.mediaExt || 'wav',
          entryRef: { store, ...meta.entryRef },
        });
        restoredDeck.push(item);
        continue;
      }

      if (meta.isAudio && meta.containerKey && meta.entryRef) {
        // v6.20.14: rebuild the deferred asset against the restored ZIP
        // container. No bytes are extracted here; ensureAudioBlob() pulls
        // (and CRC-verifies) the entry on first use, exactly like a fresh
        // project import.
        const store = await loadContainerStoreTimed(meta.containerKey);
        const entryInfo = store ? store.entries.get(meta.entryRef.name) || meta.entryRef : null;
        if (store && entryInfo) {
          const item = createLazyAudioClipAsset(null, {
            id: meta.id,
            name: meta.name,
            duration: meta.duration,
            mediaExt: meta.mediaExt || 'wav',
            entryRef: { store, ...entryInfo },
          });
          restoredDeck.push(item);
        }
        continue;
      }

      if (meta.isText && meta.textStyle && !meta.blobKey) {
        restoredDeck.push(createTextDeckItem({ id: meta.id, name: meta.name || meta.id, textStyle: meta.textStyle }));
        continue;
      }

      if (meta.mediaType === 'midi') {
        // v8.0.0: MIDI ステージ素材の復元。ミラーはメイン音源の曲
        // モデルとパート設定オブジェクトをそのまま共有する。
        if (meta.isMainMidi && audioData?.kind === 'midi') {
          const item = createMidiStageAsset({
            id: meta.id,
            name: meta.name,
            bytes: audioData.midiBytes,
            song: audioData.midiSong,
            settings: audioData.midiSettings,
            isMainMirror: true,
          });
          item.midiSettings = audioData.midiSettings;
          if (meta.midiBg) item.midiBg = meta.midiBg;
          audioData.midiStageAssetId = meta.id;
          restoredDeck.push(item);
        } else if (meta.blobKey) {
          const mrec = await idbGet(db, STORE_BLOBS, meta.blobKey);
          if (mrec && mrec.blob instanceof Blob) {
            try {
              const mbuf = await mrec.blob.arrayBuffer();
              const song = parseMidiSong(mbuf.slice(0), meta.name || 'song.mid');
              const item = createMidiStageAsset({
                id: meta.id,
                name: meta.name,
                bytes: new Uint8Array(mbuf),
                song,
                settings: meta.midiSettings,
              });
              if (meta.midiBg) item.midiBg = meta.midiBg;
              markObjectPersisted(item, meta.blobKey);
              restoredDeck.push(item);
            } catch (err) {
              console.warn('[VERMILION] Auto-save MIDI stage asset restore failed:', meta.name || meta.id, err);
            }
          }
        }
        continue;
      }

      const rec = meta.blobKey ? await idbGet(db, STORE_BLOBS, meta.blobKey) : null;
      if (!rec || !(rec.blob instanceof Blob)) continue;

      let item = null;
      if (meta.isVideo) {
        // v7.0.9: register videos lazily — NO frame extraction here.
        // createVideoClipAsset's strip extraction (video load + up
        // to 120 seeks + per-frame JPEG encodes + embedded-audio
        // decode) was the dominant cost of this loop (~170 assets /
        // ~39 s on device). The asset keeps only the blob and the
        // archive metadata; ensureVideoFrames() (audio.js) extracts
        // on first use (deck card mount, preview, playback, export).
        item = createLazyVideoClipAsset(rec.blob, {
          id: meta.id,
          name: meta.name,
          duration: meta.duration,
          mediaExt: meta.mediaExt || 'mp4',
        });
      } else if (meta.isAudio) {
        // Lazy restore: keep the compressed blob, decode on first use.
        item = createLazyAudioClipAsset(rec.blob, { id: meta.id, name: meta.name, duration: meta.duration, mediaExt: meta.mediaExt || 'wav' });
      } else {
        item = await blobToImageDeckAsset(
          rec.blob,
          { id: meta.id, name: meta.name, isText: meta.isText, textStyle: meta.textStyle || null },
          1280
        );
        // v7.0.28: when the restored canvas is an unmodified decode
        // of the stored blob, the blob's size is the asset's
        // determined byte size for split planning (the hint shape
        // projectArchive's determination reads). A downscaled
        // canvas gets no hint and is determined by measurement.
        if (
          reusableSourceBlob(item.canvas) && // v8.1.12: 保存で元のバイト列を使える PNG だけ
          item.__vsSourceDims &&
          item.__vsSourceDims.width === item.canvas.width &&
          item.__vsSourceDims.height === item.canvas.height
        ) {
          item.__vsEntryBytes = {
            canvas: item.canvas,
            width: item.canvas.width,
            height: item.canvas.height,
            bytes: rec.blob.size,
          };
        }
      }

      if (item) {
        markObjectPersisted(item, meta.blobKey);
        // v7.0.3: register the blob this key was restored from, so
        // the save loop's stale guard can spot an in-place swap
        // (the decode-time trim) on restored items too.
        const restoredSource = item.mediaBlob instanceof Blob ? item.mediaBlob : item.sourceBlob;
        if (restoredSource instanceof Blob) persistedObjectBlobs.set(item, restoredSource);
        restoredDeck.push(item);
      }
    }

    await report(0.96, 'タイムラインを復元中...', '', [
      `[読込] 素材ループ 完了 (${restoredDeck.length}件, ${Math.round(performance.now() - deckPhaseT0)}ms)`,
      // 復元のクリップは保存時の形のまま（正規化なし）— 同名行でその旨を残す。
      `[読込] クリップ準備 完了 (${Array.isArray(snap.clips) ? snap.clips.length : 0}件, 素通し)`,
    ]);

    // 3. v6.20.39: restore references. Text bodies ride in the
    // snapshot; image bytes come back from the blobs store. A missing
    // blob drops just that reference (the project itself still opens).
    const restoredReferences = [];
    for (const meta of Array.isArray(snap.references) ? snap.references : []) {
      if (!meta || typeof meta !== 'object') continue;
      if (meta.kind === 'text') {
        restoredReferences.push({ id: meta.id, name: meta.name, kind: 'text', ext: meta.ext, text: typeof meta.text === 'string' ? meta.text : '' });
      } else if (meta.kind === 'image' && meta.blobKey) {
        const rec = await idbGet(db, STORE_BLOBS, meta.blobKey);
        if (rec && rec.blob instanceof Blob) {
          restoredReferences.push({ id: meta.id, name: meta.name, kind: 'image', ext: meta.ext, blob: rec.blob });
          // Re-saving this session must not rewrite the same bytes.
          persistedReferenceBlobKeys.set(rec.blob, meta.blobKey);
        }
      }
    }

    // v8.2.2: 画面サイズ。記録の無い古い自動保存では推測で決めず、
    // 手がかり（元のプロジェクトZIPの project.json）があればそれを
    // 添えて呼び出し側へ返し、利用者に選んでもらう。
    const restoredStageSize = normalizeStageSize(snap.stageSize);
    const stageSizeHint = restoredStageSize
      ? null
      : await findStageSizeHint(snap, loadContainerStoreTimed);

    return {
      savedAt: snap.savedAt,
      stageSize: restoredStageSize, // null = 記録なし（v8.2.1 以前の自動保存）
      stageSizeHint,
      aiEditHistory: Array.isArray(snap.aiEditHistory) ? snap.aiEditHistory : [],
      audioData,
      deck: restoredDeck,
      clips: Array.isArray(snap.clips) ? snap.clips : [],
      bpm: Number(snap.bpm) || 128,
      beatOffset: Number(snap.beatOffset) || 0,
      quantizeEnabled: snap.quantizeEnabled !== undefined ? Boolean(snap.quantizeEnabled) : true,
      mutedLanes: Array.isArray(snap.mutedLanes) ? snap.mutedLanes : [false, false, false, false],
      soloLanes: Array.isArray(snap.soloLanes) ? snap.soloLanes : [false, false, false, false],
      lockedLanes: Array.isArray(snap.lockedLanes) ? snap.lockedLanes : [false, false, false, false],
      bgConfig: snap.bgConfig || { c1: '#09090b', c2: '#09090b' },
      exportConfig: snap.exportConfig || {},
      groupNames: snap.groupNames || {},
      effectSets: normalizeEffectSets(snap.effectSets || snap.textEffectSets),
      fileNameBase: sanitizeFileNameBase(snap.fileNameBase),
      loadedFileName: typeof snap.loadedFileName === 'string' ? snap.loadedFileName : '', // v8.1.10
      assetGroups: Array.isArray(snap.assetGroups) ? snap.assetGroups : [],
      sceneGroups: Array.isArray(snap.sceneGroups) ? snap.sceneGroups : [],
      stills: normalizeStills(snap.stills),
      references: normalizeReferences(restoredReferences),
      // v7.0.29: AAC キャッシュは記述子 + blob キーだけを返す (バイトは
      // 書き出し時にキーが一致した場合のみ readAutoSaveBlobRecord で
      // 遅延読みする)。blob が prune 等で消えていれば読み出しが null に
      // なり、通常経路へ倒れるだけ。
      audioCache:
        snap.audioCache && snap.audioCache.descriptor && snap.audioCache.blobKey
          ? { descriptor: snap.audioCache.descriptor, blobKey: snap.audioCache.blobKey }
          : null,
      // v8.0.0: MIDI ベイクキャッシュもキー + blob キーだけを返す
      // (バイトは app 側がキー照合に成功したときだけ読み出す)。
      midiBakeCache:
        snap.midiBakeCache && snap.midiBakeCache.key && snap.midiBakeCache.blobKey
          ? { key: snap.midiBakeCache.key, blobKey: snap.midiBakeCache.blobKey }
          : null,
      selectedClipId: snap.selectedClipId || (snap.clips?.[0]?.id ?? null),
    };
  } finally {
    db.close();
  }
}

/**
 * v7.0.29: read one blob record from the autosave store (used to load
 * the AAC cache bytes lazily, only when an export's key matched).
 * Returns the Blob or null.
 */
export async function readAutoSaveBlobRecord(key) {
  if (!key) return null;
  try {
    const db = await openAutoSaveDb();
    try {
      const rec = await idbGet(db, STORE_BLOBS, key);
      return rec && rec.blob instanceof Blob ? rec.blob : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/**
 * Clear all autosaved data from IndexedDB.
 */
export async function clearAutoSaveSnapshot() {
  try {
    const db = await openAutoSaveDb();
    try {
      const tx = db.transaction([STORE_META, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_BLOBS).clear();
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('[VERMILION] clearAutoSaveSnapshot failed:', err);
  }
}
