// ---------------------------------------------------------------------------
// Deferred ZIP entry extraction (v6.20.7)
//
// JSZip.loadAsync() only parses the central directory, but every
// entry.async('blob') call inflates that entry. A project with ~1000 small
// audio assets therefore spends minutes in per-entry extraction at import
// time (and a phone tab may die meanwhile). The ZIP format already stores
// everything needed to find an entry's bytes in the central directory
// (CRC-32, compressed/uncompressed sizes, local-header offset), so import
// can register audio assets from the directory alone and extract a single
// entry's bytes only when the asset is actually decoded or saved.
//
// This module is dependency-free: it parses the End-Of-Central-Directory
// (plus the ZIP64 locator/record when the plain fields overflow), walks the
// central directory into a manifest, and extracts individual entries from
// the retained raw bytes (stored entries are sliced; deflated entries go
// through DecompressionStream('deflate-raw')). Extracted bytes are verified
// against the directory's size and CRC-32 before they are handed out.
// Anything unexpected makes the parser return null / the extractor throw,
// and callers fall back to the classic JSZip per-entry flow.
// ---------------------------------------------------------------------------

const EOCD_SIG = 0x06054b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const ZIP64_EXTRA_ID = 0x0001;
const U32_MAX = 0xffffffff;
const U16_MAX = 0xffff;

// --- CRC-32 (IEEE, reflected, polynomial 0xEDB88320) ------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Update(crc, bytes, start, end) {
  for (let i = start; i < end; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc;
}

export function crc32(bytes) {
  return (crc32Update(0xffffffff, bytes, 0, bytes.length) ^ 0xffffffff) >>> 0;
}

/**
 * v6.20.31: incremental CRC-32 for streamed data (the streaming ZIP
 * installer verifies each entry while its bytes flow past, without ever
 * holding the whole entry — let alone the whole archive — in memory).
 * `update()` accepts a Uint8Array chunk; `digest()` returns exactly what
 * crc32() would return for the concatenation of all chunks.
 */
export function createCrc32Counter() {
  let crc = 0xffffffff;
  return {
    update(bytes) {
      if (bytes && bytes.length > 0) crc = crc32Update(crc, bytes, 0, bytes.length);
    },
    digest() {
      return (crc ^ 0xffffffff) >>> 0;
    },
  };
}

/**
 * v6.20.20: CRC-32 of a whole (possibly large) buffer, scanned in
 * chunk views over the SAME memory — no copy of the buffer is made,
 * however large it is. Accepts an ArrayBuffer or a Uint8Array and
 * returns exactly what crc32() would return for the same bytes.
 * Used to derive the auto-save container key from the ZIP's content.
 */
export function crc32OfBuffer(data, chunkSize = 1024 * 1024) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const step = Math.max(1, chunkSize | 0);
  let crc = 0xffffffff;
  for (let off = 0; off < bytes.length; off += step) {
    crc = crc32Update(crc, bytes, off, Math.min(bytes.length, off + step));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// --- Central directory parsing ----------------------------------------------

function readU64(view, offset) {
  // Entry counts/sizes far below 2^53 in practice; Number() is exact enough.
  return Number(view.getBigUint64(offset, true));
}

function findEocd(view, length) {
  // EOCD is 22 bytes plus an optional comment of up to 65535 bytes.
  const minPos = Math.max(0, length - 22 - 0xffff);
  for (let pos = length - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) !== EOCD_SIG) continue;
    const commentLen = view.getUint16(pos + 20, true);
    if (pos + 22 + commentLen === length) return pos;
  }
  return -1;
}

function parseZip64Extra(view, start, len, entry) {
  let p = start;
  const end = start + len;
  while (p + 4 <= end) {
    const id = view.getUint16(p, true);
    const size = view.getUint16(p + 2, true);
    const dataStart = p + 4;
    if (dataStart + size > end) return false;
    if (id === ZIP64_EXTRA_ID) {
      let q = dataStart;
      const qEnd = dataStart + size;
      // Values appear in a fixed order, only for fields that overflowed.
      if (entry.rawSize === U32_MAX) {
        if (q + 8 > qEnd) return false;
        entry.rawSize = readU64(view, q);
        q += 8;
      }
      if (entry.compSize === U32_MAX) {
        if (q + 8 > qEnd) return false;
        entry.compSize = readU64(view, q);
        q += 8;
      }
      if (entry.localHeaderOffset === U32_MAX) {
        if (q + 8 > qEnd) return false;
        entry.localHeaderOffset = readU64(view, q);
        q += 8;
      }
    }
    p = dataStart + size;
  }
  return true;
}

/**
 * Parse the central directory of a ZIP held in `data` (ArrayBuffer).
 * Returns a Map: entry name -> { name, crc32, compSize, rawSize,
 * localHeaderOffset, method, flags }, or null when the archive does not
 * parse cleanly (callers then fall back to the JSZip flow).
 */
export function parseZipCentralDirectory(data) {
  try {
    if (!data || data.byteLength < 22) return null;
    const view = new DataView(data);
    const length = data.byteLength;

    const eocdPos = findEocd(view, length);
    if (eocdPos < 0) return null;

    let totalEntries = view.getUint16(eocdPos + 10, true);
    let cdSize = view.getUint32(eocdPos + 12, true);
    let cdOffset = view.getUint32(eocdPos + 16, true);

    if (totalEntries === U16_MAX || cdSize === U32_MAX || cdOffset === U32_MAX) {
      // ZIP64: the locator sits immediately before the EOCD record.
      const locatorPos = eocdPos - 20;
      if (locatorPos < 0 || view.getUint32(locatorPos, true) !== ZIP64_LOCATOR_SIG) return null;
      const zip64Pos = readU64(view, locatorPos + 8);
      if (zip64Pos + 56 > length || view.getUint32(zip64Pos, true) !== ZIP64_EOCD_SIG) return null;
      totalEntries = readU64(view, zip64Pos + 32);
      cdSize = readU64(view, zip64Pos + 40);
      cdOffset = readU64(view, zip64Pos + 48);
    }

    if (!(totalEntries >= 0) || cdOffset + cdSize > length) return null;

    const decoder = new TextDecoder('utf-8');
    const entries = new Map();
    let pos = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (pos + 46 > length || view.getUint32(pos, true) !== CENTRAL_SIG) return null;
      const flags = view.getUint16(pos + 8, true);
      const method = view.getUint16(pos + 10, true);
      const entry = {
        name: '',
        crc32: view.getUint32(pos + 16, true),
        compSize: view.getUint32(pos + 20, true),
        rawSize: view.getUint32(pos + 24, true),
        localHeaderOffset: view.getUint32(pos + 42, true),
        method,
        flags,
      };
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const nameStart = pos + 46;
      const extraStart = nameStart + nameLen;
      const recordEnd = extraStart + extraLen + commentLen;
      if (recordEnd > length) return null;
      entry.name = decoder.decode(new Uint8Array(data, nameStart, nameLen));
      if (!entry.name) return null;
      if (
        entry.rawSize === U32_MAX ||
        entry.compSize === U32_MAX ||
        entry.localHeaderOffset === U32_MAX
      ) {
        if (!parseZip64Extra(view, extraStart, extraLen, entry)) return null;
      }
      if (!entry.name.endsWith('/')) entries.set(entry.name, entry);
      pos = recordEnd;
    }
    return entries;
  } catch {
    return null;
  }
}

/**
 * Build the per-import entry store: the retained raw ZIP bytes plus the
 * parsed manifest. `fallbackExtract(name)` (optional) must resolve to an
 * ArrayBuffer of the entry's raw bytes and is used when the fast path
 * cannot handle an entry (unknown method, no DecompressionStream, ...).
 * Returns null when the directory does not parse.
 */
export function createZipEntryStore(data, fallbackExtract = null) {
  const entries = parseZipCentralDirectory(data);
  if (!entries) return null;
  return { data, entries, fallbackExtract };
}

// --- On-demand single-entry extraction ---------------------------------------

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Response(stream).arrayBuffer();
}

/**
 * Extract one entry's raw bytes from the store and verify them against the
 * directory record (size + CRC-32). `entryRef` is the manifest record plus
 * a `store` property. Throws on any inconsistency; callers treat a throw
 * as "this asset cannot be materialized" and mark the asset errored.
 */
export async function extractZipEntryBytes(entryRef) {
  const store = entryRef?.store;
  if (!store) throw new Error('ZIPエントリの参照が無効です');

  let raw = null;
  // v6.20.31: installed store (streaming install, zipStreamInstall.js).
  // The entry's bytes were decompressed during the download and written
  // straight into IndexedDB; the store reads them back per entry. The
  // size + CRC-32 verification below applies exactly as for the
  // retained-bytes store, so a stale or mismatched record fails loudly
  // instead of handing out wrong bytes.
  if (typeof store.readEntryBytes === 'function') {
    raw = await store.readEntryBytes(entryRef);
  } else if (store.data) {
    const data = store.data;
    const view = new DataView(data);

    const encrypted = (entryRef.flags & 0x1) !== 0;
    if (!encrypted && entryRef.localHeaderOffset + 30 <= data.byteLength &&
        view.getUint32(entryRef.localHeaderOffset, true) === LOCAL_SIG) {
      const nameLen = view.getUint16(entryRef.localHeaderOffset + 26, true);
      const extraLen = view.getUint16(entryRef.localHeaderOffset + 28, true);
      const dataStart = entryRef.localHeaderOffset + 30 + nameLen + extraLen;
      if (dataStart + entryRef.compSize <= data.byteLength) {
        const comp = new Uint8Array(data, dataStart, entryRef.compSize);
        if (entryRef.method === 0) {
          raw = comp.slice().buffer;
        } else if (entryRef.method === 8 && typeof DecompressionStream !== 'undefined') {
          raw = await inflateRaw(comp);
        }
      }
    }
    if (raw === null) {
      if (typeof store.fallbackExtract !== 'function') {
        throw new Error(`ZIPエントリを展開できません: ${entryRef.name || ''}`);
      }
      raw = await store.fallbackExtract(entryRef.name);
    }
  }
  if (raw === null) {
    throw new Error('ZIPエントリの参照が無効です');
  }

  const bytes = new Uint8Array(raw);
  if (bytes.length !== entryRef.rawSize) {
    throw new Error(`ZIPエントリのサイズが目録と一致しません: ${entryRef.name || ''}`);
  }
  if (crc32(bytes) !== (entryRef.crc32 >>> 0)) {
    throw new Error(`ZIPエントリのCRCが目録と一致しません: ${entryRef.name || ''}`);
  }
  return raw;
}

/**
 * v7.0.28: read only the first `byteCount` bytes of an entry,
 * WITHOUT materializing the whole entry. Used to determine an
 * entryRef segment's container kind (MP3 or not) at registration
 * time, where the v7.0.27 flow instead extracted every segment in
 * full the first time the split dialog opened (and kept the bytes
 * resident on the segment).
 *
 * - Retained-bytes store: stored entries are a direct slice of the
 *   compressed range; deflated entries are inflated through a
 *   DecompressionStream that is cancelled as soon as enough head
 *   bytes have arrived — the rest of the entry is never inflated.
 * - Installed store (readEntryBytes): no random access exists, so
 *   the entry is read once and only its head is kept by the caller.
 * - Anything unexpected returns null; callers fall back to a full
 *   extraction (extractZipEntryBytes) if they still need the head.
 */
export async function readZipEntryHead(entryRef, byteCount = 16) {
  const store = entryRef?.store;
  if (!store) return null;
  const want = Math.max(1, Math.min(Number(byteCount) || 16, entryRef?.rawSize || 16));
  try {
    if (typeof store.readEntryBytes === 'function') {
      const raw = await store.readEntryBytes(entryRef);
      if (!raw) return null;
      return new Uint8Array(raw).slice(0, want);
    }
    if (!store.data) return null;
    const data = store.data;
    const view = new DataView(data);
    const encrypted = (entryRef.flags & 0x1) !== 0;
    if (
      encrypted ||
      entryRef.localHeaderOffset + 30 > data.byteLength ||
      view.getUint32(entryRef.localHeaderOffset, true) !== LOCAL_SIG
    ) {
      return null;
    }
    const nameLen = view.getUint16(entryRef.localHeaderOffset + 26, true);
    const extraLen = view.getUint16(entryRef.localHeaderOffset + 28, true);
    const dataStart = entryRef.localHeaderOffset + 30 + nameLen + extraLen;
    if (dataStart + entryRef.compSize > data.byteLength) return null;
    const comp = new Uint8Array(data, dataStart, entryRef.compSize);
    if (entryRef.method === 0) {
      return comp.slice(0, want);
    }
    if (entryRef.method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const reader = new Blob([comp]).stream().pipeThrough(ds).getReader();
      const chunks = [];
      let total = 0;
      try {
        while (total < want) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length > 0) {
            chunks.push(value);
            total += value.length;
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      if (total === 0) return null;
      const head = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        head.set(c, off);
        off += c.length;
      }
      return head.slice(0, want);
    }
  } catch (_) {
    return null;
  }
  return null;
}
