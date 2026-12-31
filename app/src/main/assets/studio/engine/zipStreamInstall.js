// ---------------------------------------------------------------------------
// Streaming ZIP install (v6.20.31)
//
// The classic server-ZIP flow (app.js handleLoadRemoteProjectZip)
// fetched the whole archive into a Blob, let JSZip parse it, and then
// importProjectZip copied the whole ZIP AGAIN into an ArrayBuffer for
// the deferred-extraction store — the full archive sat in RAM twice
// (plus JSZip's own representation) before a single asset was usable.
//
// This module is the "download = install" alternative for that path:
// the response body is consumed as a stream, ZIP local headers are
// parsed sequentially from the head of the stream, and every entry is
// decompressed (DecompressionStream('deflate-raw')) and written
// straight into IndexedDB (the auto-save DB's blobs store, one record
// per entry) while the rest of the archive is still arriving. Nothing
// larger than one entry's bytes is ever held: the receive buffer only
// carries unconsumed stream chunks, and decompressed output is handed
// to IndexedDB entry by entry. The project then opens against an
// "installed store" (autoSaveDb.js createInstalledEntryStore) whose
// entryRefs resolve through IndexedDB — the same directory-record
// shape and the same size + CRC-32 verification as the retained-ZIP
// store (zipEntries.js), so playback, export and auto-save treat the
// two forms alike.
//
// Anything the sequential parser cannot handle is a FALLBACK, never a
// hard failure: data-descriptor entries (sizes unknown at the local
// header), encrypted entries, unknown compression methods, a preamble
// before the first local header, missing stream APIs, IndexedDB write
// failures. The caller then re-fetches through the classic path, which
// behaves exactly as before. (Studio-exported ZIPs — JSZip with plain
// inputs — carry CRC + sizes in their local headers and stream fine;
// the v6.20.31 tests confirm this against the real project fixture.)
// ---------------------------------------------------------------------------

import { createCrc32Counter } from './zipEntries.js?ver=8.4.2';
import {
  createInstalledEntryStore,
  putInstalledZipEntry,
  deleteInstalledZipEntries,
} from './autoSaveDb.js?ver=8.4.2';

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EXTRA_ID = 0x0001;
const U32_MAX = 0xffffffff;

/** Signal: this archive/environment cannot stream — use the classic path. */
export class StreamInstallFallbackError extends Error {
  constructor(reason) {
    super(`ストリーミング展開できないため通常の読み込みに切り替えます: ${reason}`);
    this.name = 'StreamInstallFallbackError';
    this.reason = reason;
  }
}

export function isStreamInstallFallback(err) {
  return err instanceof StreamInstallFallbackError;
}

export function isStreamInstallSupported() {
  return (
    typeof fetch !== 'undefined' &&
    typeof ReadableStream !== 'undefined' &&
    typeof DecompressionStream !== 'undefined' &&
    typeof indexedDB !== 'undefined'
  );
}

// --- Pull-based byte reader over the response stream -------------------------

class StreamByteReader {
  constructor(reader) {
    this.reader = reader;
    this.chunks = [];
    this.headOffset = 0;
    this.buffered = 0;
    this.received = 0;
    this.eof = false;
  }

  async fill(minBytes) {
    while (this.buffered < minBytes && !this.eof) {
      const { done, value } = await this.reader.read();
      if (done) {
        this.eof = true;
        break;
      }
      if (value && value.length > 0) {
        this.chunks.push(value);
        this.buffered += value.length;
        this.received += value.length;
      }
    }
  }

  /** Up to n bytes from the head, without consuming them. */
  async peek(n) {
    await this.fill(n);
    const out = new Uint8Array(Math.min(n, this.buffered));
    let written = 0;
    for (let i = 0; i < this.chunks.length && written < out.length; i++) {
      const chunk = this.chunks[i];
      const start = i === 0 ? this.headOffset : 0;
      const take = Math.min(chunk.length - start, out.length - written);
      out.set(chunk.subarray(start, start + take), written);
      written += take;
    }
    return out;
  }

  /** Consume and return exactly n bytes (assembled copy). */
  async readExact(n, what = 'データ') {
    await this.fill(n);
    if (this.buffered < n) {
      throw new Error(`ZIP${what}が途中で終わっています`);
    }
    const out = new Uint8Array(n);
    let written = 0;
    while (written < n) {
      const head = this.chunks[0];
      const avail = head.length - this.headOffset;
      const take = Math.min(avail, n - written);
      out.set(head.subarray(this.headOffset, this.headOffset + take), written);
      written += take;
      this.consume(take);
    }
    return out;
  }

  consume(n) {
    let rest = n;
    while (rest > 0 && this.chunks.length > 0) {
      const head = this.chunks[0];
      const avail = head.length - this.headOffset;
      if (rest < avail) {
        this.headOffset += rest;
        this.buffered -= rest;
        rest = 0;
      } else {
        rest -= avail;
        this.buffered -= avail;
        this.chunks.shift();
        this.headOffset = 0;
      }
    }
  }

  /**
   * Yield successive views totalling exactly `total` bytes, consuming
   * them. Views are subarrays of the network chunks (never mutated),
   * so entry data streams through without an assembled copy.
   */
  async *readChunks(total) {
    let remaining = total;
    while (remaining > 0) {
      await this.fill(1);
      if (this.buffered <= 0) {
        throw new Error('ZIPエントリデータが途中で終わっています');
      }
      const head = this.chunks[0];
      const avail = head.length - this.headOffset;
      const take = Math.min(avail, remaining);
      const view = head.subarray(this.headOffset, this.headOffset + take);
      this.consume(take);
      remaining -= take;
      yield view;
    }
  }

  async cancel() {
    try {
      await this.reader.cancel();
    } catch (_) {
      /* already closed */
    }
  }
}

// --- Entry data plumbing ------------------------------------------------------

// Coalesce small output chunks so a Blob is built from a bounded
// number of parts; the parts together never exceed one entry's bytes.
function makePartsCollector() {
  const parts = [];
  let pending = [];
  let pendingBytes = 0;
  const flush = () => {
    if (pending.length === 0) return;
    if (pending.length === 1) {
      parts.push(pending[0]);
    } else {
      const merged = new Uint8Array(pendingBytes);
      let off = 0;
      for (const p of pending) {
        merged.set(p, off);
        off += p.length;
      }
      parts.push(merged);
    }
    pending = [];
    pendingBytes = 0;
  };
  return {
    push(chunk) {
      if (!chunk || chunk.length === 0) return;
      pending.push(chunk);
      pendingBytes += chunk.length;
      if (pendingBytes >= 1024 * 1024) flush();
    },
    finish() {
      flush();
      return new Blob(parts);
    },
  };
}

/**
 * Stream exactly `compSize` bytes of one entry from the reader,
 * decompress (method 8) or pass through (method 0), verify the result
 * against the header's rawSize + CRC-32, and return the raw Blob.
 */
async function readEntryData(reader, { method, compSize, rawSize, crc32, name }) {
  const counter = createCrc32Counter();
  const collector = makePartsCollector();
  let rawCount = 0;
  const accept = (chunk) => {
    counter.update(chunk);
    rawCount += chunk.length;
    collector.push(chunk);
  };

  if (method === 0) {
    for await (const slice of reader.readChunks(compSize)) accept(slice);
  } else {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const outReader = ds.readable.getReader();
    const pump = (async () => {
      for await (const slice of reader.readChunks(compSize)) {
        await writer.write(slice);
      }
      await writer.close();
    })();
    const collect = (async () => {
      for (;;) {
        const { done, value } = await outReader.read();
        if (done) break;
        if (value) accept(value);
      }
    })();
    const [pumpRes, collectRes] = await Promise.allSettled([pump, collect]);
    if (pumpRes.status === 'rejected' || collectRes.status === 'rejected') {
      const reason = pumpRes.status === 'rejected' ? pumpRes.reason : collectRes.reason;
      throw new Error(`ZIPエントリを展開できません: ${name} (${reason?.message || reason})`);
    }
  }

  if (rawCount !== rawSize) {
    throw new Error(`ZIPエントリのサイズがヘッダーと一致しません: ${name}`);
  }
  if (counter.digest() !== (crc32 >>> 0)) {
    throw new Error(`ZIPエントリのCRCがヘッダーと一致しません: ${name}`);
  }
  return collector.finish();
}

// --- Local-header parsing ------------------------------------------------------

function parseZip64LocalExtra(extra, header) {
  // ZIP64 extra in a LOCAL header carries, in order, the values whose
  // fixed fields overflowed: uncompressed size first, then compressed.
  let p = 0;
  while (p + 4 <= extra.length) {
    const id = extra[p] | (extra[p + 1] << 8);
    const size = extra[p + 2] | (extra[p + 3] << 8);
    const start = p + 4;
    if (start + size > extra.length) return false;
    if (id === ZIP64_EXTRA_ID) {
      let q = start;
      const readU64 = () => {
        const lo = new DataView(extra.buffer, extra.byteOffset + q, 8).getUint32(0, true);
        const hi = new DataView(extra.buffer, extra.byteOffset + q + 4, 8).getUint32(0, true);
        q += 8;
        return hi * 0x100000000 + lo;
      };
      if (header.rawSize === U32_MAX) {
        if (q + 8 > start + size) return false;
        header.rawSize = readU64();
      }
      if (header.compSize === U32_MAX) {
        if (q + 8 > start + size) return false;
        header.compSize = readU64();
      }
    }
    p = start + size;
  }
  return true;
}

function deriveInstallId(url, res) {
  let h = 0x811c9dc5;
  const s = String(url || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const len = res.headers.get('content-length') || '';
  const etag = (res.headers.get('etag') || res.headers.get('last-modified') || '')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 40);
  let id = `inst-${h.toString(16).padStart(8, '0')}-${len || 'x'}-${etag || 'x'}`;
  if (!len && !etag) {
    // Nothing identifies the served bytes: never reuse an earlier
    // install's records under the same id.
    id += `-${Math.random().toString(36).slice(2, 8)}`;
  }
  return id;
}

/**
 * Fetch `url` and install its ZIP entries into IndexedDB as they
 * arrive. Resolves to { installId, store, entries, dirs, receivedBytes,
 * totalBytes } where `store` is the installed entry store for
 * entryRefs and `entries` is the manifest Map (name -> directory
 * record, the same shape zipEntries.js builds from a central
 * directory). Throws StreamInstallFallbackError for anything the
 * sequential parser cannot handle (the caller then uses the classic
 * path), and a plain Error for failures the classic path would hit
 * too (HTTP errors, corrupt or truncated archives).
 */
export async function streamInstallZipFromUrl(url, { onProgress, onEntryInstalled, onInstallStart } = {}) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    throw new StreamInstallFallbackError('レスポンスボディのストリームが使えません');
  }
  const totalBytes = Number(res.headers.get('content-length')) || 0;
  const installId = deriveInstallId(url, res);
  const byteReader = new StreamByteReader(res.body.getReader());
  const entries = new Map();
  const dirs = [];
  const writtenNames = [];
  let offset = 0;
  let lastProgressAt = 0;

  // v7.0.40: live source for early construction. The store is created
  // up front over the (still growing) manifest Map — the store keeps
  // the Map by reference, so entryRefs resolved through it see entries
  // installed later. `waitForEntry(name)` resolves with the directory
  // record when the entry lands, with null when the install finished
  // without it, and rejects when the install itself failed (including
  // a fallback to the classic path, which abandons this source).
  // Consumers treat everything built on a live source as speculative
  // until the install completes; an abandon discards it.
  const store = createInstalledEntryStore(installId, entries);
  const entryWaiters = new Map();
  let installSettled = false;
  let installError = null;
  let settledResolve;
  let settledReject;
  const settledPromise = new Promise((resolve, reject) => {
    settledResolve = resolve;
    settledReject = reject;
  });
  // The settled promise is consumed by importers that await it; keep
  // an un-awaited rejection from surfacing as an unhandled rejection
  // when nobody subscribed (plain editor loads never touch it).
  settledPromise.catch(() => {});
  const flushWaiters = (name, record, err) => {
    const set = entryWaiters.get(name);
    if (!set) return;
    entryWaiters.delete(name);
    for (const w of set) {
      if (err) w.reject(err);
      else w.resolve(record);
    }
  };
  const liveSource = {
    live: true,
    installId,
    entries,
    dirs,
    store,
    projectEntryName: null,
    isComplete: () => installSettled && !installError,
    settled: settledPromise,
    waitForEntry(name) {
      const rec = entries.get(name);
      if (rec) return Promise.resolve(rec);
      if (installError) return Promise.reject(installError);
      if (installSettled) return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        let set = entryWaiters.get(name);
        if (!set) {
          set = new Set();
          entryWaiters.set(name, set);
        }
        set.add({ resolve, reject });
      });
    },
  };
  const finishLive = () => {
    installSettled = true;
    settledResolve();
    for (const name of [...entryWaiters.keys()]) flushWaiters(name, null, null);
  };
  const abandonLive = (err) => {
    if (installSettled) return;
    installSettled = true;
    installError = err;
    settledReject(err);
    for (const name of [...entryWaiters.keys()]) flushWaiters(name, null, err);
  };
  if (onInstallStart) {
    try {
      onInstallStart(liveSource);
    } catch (err) {
      console.warn('[VERMILION] live source consumer failed at start:', err);
    }
  }
  const reportProgress = (force = false) => {
    if (!onProgress) return;
    const now = performance.now();
    if (!force && now - lastProgressAt < 150) return;
    lastProgressAt = now;
    onProgress({
      receivedBytes: byteReader.received,
      totalBytes,
      entryCount: entries.size,
    });
  };

  try {
    for (;;) {
      const sigBytes = await byteReader.peek(4);
      if (sigBytes.length < 4) {
        if (entries.size === 0) {
          throw new StreamInstallFallbackError('ZIPデータが空、または短すぎます');
        }
        throw new Error('ZIPデータが途中で終わっています');
      }
      const sig = new DataView(sigBytes.buffer, sigBytes.byteOffset, 4).getUint32(0, true);
      if (sig === CENTRAL_SIG || sig === EOCD_SIG || sig === ZIP64_EOCD_SIG || sig === ZIP64_LOCATOR_SIG) {
        break; // central directory reached — every entry is installed
      }
      if (sig !== LOCAL_SIG) {
        throw new StreamInstallFallbackError(`先頭がローカルヘッダーではありません (sig=0x${sig.toString(16)})`);
      }
      const localHeaderOffset = offset;
      const headerBytes = await byteReader.readExact(30, 'ローカルヘッダー');
      offset += 30;
      const hv = new DataView(headerBytes.buffer, headerBytes.byteOffset, 30);
      const flags = hv.getUint16(6, true);
      const method = hv.getUint16(8, true);
      const header = {
        crc32: hv.getUint32(14, true),
        compSize: hv.getUint32(18, true),
        rawSize: hv.getUint32(22, true),
      };
      const nameLen = hv.getUint16(26, true);
      const extraLen = hv.getUint16(28, true);
      const nameBytes = await byteReader.readExact(nameLen, 'エントリ名');
      const extraBytes = await byteReader.readExact(extraLen, '拡張フィールド');
      offset += nameLen + extraLen;
      const name = new TextDecoder('utf-8').decode(nameBytes);

      if (flags & 0x1) {
        throw new StreamInstallFallbackError(`暗号化エントリは扱えません: ${name}`);
      }
      if (flags & 0x8) {
        throw new StreamInstallFallbackError(`データディスクリプタ方式のエントリは扱えません: ${name}`);
      }
      if (method !== 0 && method !== 8) {
        throw new StreamInstallFallbackError(`未知の圧縮方式です (method=${method}): ${name}`);
      }
      if (header.compSize === U32_MAX || header.rawSize === U32_MAX) {
        if (!parseZip64LocalExtra(extraBytes, header)) {
          throw new StreamInstallFallbackError(`ZIP64拡張フィールドを解析できません: ${name}`);
        }
      }

      if (name.endsWith('/')) {
        // Directory entry: skip any payload, keep the name for the
        // package shim's file listing (mirrors JSZip's zip.files).
        if (header.compSize > 0) {
          for await (const _slice of byteReader.readChunks(header.compSize)) {
            /* discard */
          }
          offset += header.compSize;
        }
        dirs.push(name);
        continue;
      }

      const blob = await readEntryData(byteReader, { method, ...header, name });
      offset += header.compSize;
      try {
        await putInstalledZipEntry(installId, name, blob);
      } catch (err) {
        throw new StreamInstallFallbackError(`IndexedDBへの書き込みに失敗しました: ${err?.message || err}`);
      }
      writtenNames.push(name);
      const record = {
        name,
        crc32: header.crc32,
        compSize: header.compSize,
        rawSize: header.rawSize,
        localHeaderOffset,
        method,
        flags,
      };
      entries.set(name, record);
      // v7.0.40: wake live-source waiters for this entry and let the
      // consumer notice arrivals (the player flow starts its import
      // when project.json lands). Consumer failures never break the
      // install itself.
      if (/(^|\/)project\.json$/i.test(name) && !liveSource.projectEntryName) {
        liveSource.projectEntryName = name;
      }
      flushWaiters(name, record, null);
      if (onEntryInstalled) {
        try {
          onEntryInstalled(name, record);
        } catch (err) {
          console.warn('[VERMILION] live source consumer failed on entry:', name, err);
        }
      }
      reportProgress(true);
    }
  } catch (err) {
    abandonLive(err);
    await byteReader.cancel();
    if (writtenNames.length > 0) {
      await deleteInstalledZipEntries(installId, writtenNames).catch(() => {});
    }
    throw err;
  }
  await byteReader.cancel();

  if (entries.size === 0) {
    const err = new StreamInstallFallbackError('インストールできたエントリがありません');
    abandonLive(err);
    throw err;
  }
  reportProgress(true);
  finishLive();
  return {
    installId,
    store,
    entries,
    dirs,
    receivedBytes: byteReader.received,
    totalBytes: totalBytes || byteReader.received,
  };
}

/** Remove every entry record of a finished/abandoned install. */
export async function discardInstalledZip(installed) {
  if (!installed?.installId) return;
  const names = installed.entries ? [...installed.entries.keys()] : [];
  await deleteInstalledZipEntries(installed.installId, names).catch(() => {});
}

/**
 * Package-type detection over an installed archive, mirroring
 * projectArchive.js inspectZipPackageWithHandle (name checks first,
 * then a `format` sniff of the JSON entries). The remote-ZIP flow only
 * proceeds with 'project'; anything else is left to the classic path.
 */
export async function packageTypeFromInstalled(installed) {
  const fileNames = [...installed.entries.keys()];
  const has = (re) => fileNames.some((p) => re.test(p));
  if (has(/(^|\/)project\.json$/i)) return 'project';
  if (has(/(^|\/)rig_pack\.json$/i)) return 'rig-pack';
  if (has(/(^|\/)patch\.json$/i)) return 'patch-pack';
  if (has(/(^|\/)assets_manifest\.json$/i)) return 'assets-pack';
  if (has(/(^|\/)groups\/[^/]+\.json$/i) || has(/(^|\/)group_patch\.json$/i)) return 'group-patch';
  const jsonNames = fileNames.filter((p) => /\.json$/i.test(p));
  for (const jp of jsonNames) {
    try {
      const buf = await installed.store.readEntryBytes({ name: jp });
      const parsed = JSON.parse(new TextDecoder().decode(buf));
      if (parsed?.format === 'vermilion-studio-rig-pack') return 'rig-pack';
      if (parsed?.format === 'vermilion-studio-patch') return 'patch-pack';
      if (parsed?.format === 'vermilion-studio-assets-pack') return 'assets-pack';
      if (parsed?.format === 'vermilion-studio-group-patch') return 'group-patch';
    } catch (_) {
      /* not a JSON manifest — keep looking */
    }
  }
  if (has(/\.(png|jpe?g|webp|gif|mp4|webm|mov|m4v|wav|mp3|m4a|ogg|aac)$/i)) return 'assets-pack';
  return 'unknown';
}
