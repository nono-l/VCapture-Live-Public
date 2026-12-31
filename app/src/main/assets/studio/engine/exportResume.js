/**
 * v6.18.14: 動画書き出しの「途中保存」。ページが再読み込みされても、同じ内容・同じ設定で
 * もう一度書き出すと、保存済みのところから続きを書き出す。
 *
 * - WebCodecs 書き出しで mp4 に書き込んだ映像（キーフレーム単位＝GOP）を IndexedDB に順に保存する
 * - 書き出し内容の指紋（クリップ・素材・音源・書き出し設定・アプリのバージョン）が一致したときだけ再開する
 * - 保存しておくのは直近の1件だけ（新しい書き出しを始めると古いものは消す）
 * - 書き出し完了・ユーザーによる中止で消す。エラーや再読み込みのときは残す
 * - IndexedDB が使えない／容量不足などで失敗したら、途中保存なしで普通に書き出す
 */
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';

const DB_NAME = 'vermilion_export_resume';
const DB_VER = 1;
const JOBS = 'jobs';
const GOPS = 'gops';
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: 'fp' });
      if (!db.objectStoreNames.contains(GOPS)) db.createObjectStore(GOPS, { keyPath: ['fp', 'idx'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB tx error'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB tx aborted'));
  });
}
function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function deleteJobsWhere(pred) {
  const db = await openDb();
  const jobs = await reqP(db.transaction(JOBS).objectStore(JOBS).getAll());
  const doomed = jobs.filter(pred).map((j) => j.fp);
  if (!doomed.length) return;
  const tx = db.transaction([JOBS, GOPS], 'readwrite');
  for (const fp of doomed) {
    tx.objectStore(JOBS).delete(fp);
    tx.objectStore(GOPS).delete(IDBKeyRange.bound([fp, -Infinity], [fp, Infinity]));
  }
  await txDone(tx);
}

// ---- 指紋 ----
function hashString(str, seed = 0) {
  // cyrb53
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** 素材は blob URL や画像要素など再読み込みで変わるものを除き、中身を表す値だけを使う */
function summarizeAsset(a) {
  if (!a || typeof a !== 'object') return a;
  const out = {};
  for (const k of Object.keys(a).sort()) {
    const v = a[k];
    if (v === null || v === undefined || typeof v === 'function') continue;
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') {
      if (v.startsWith('blob:')) continue;
      out[k] = v.length > 200 ? `len${v.length}:${v.slice(0, 48)}…${v.slice(-48)}` : v;
    } else if (typeof Blob !== 'undefined' && v instanceof Blob) out[k] = `blob${v.size}`;
    else if (typeof v.width === 'number' && typeof v.height === 'number') out[k] = `${v.width}x${v.height}`;
    else if (Array.isArray(v) && v.length && typeof v[0] === 'object') out[k] = v.map(summarizeAsset);
    else if (Array.isArray(v)) out[k] = v.length > 64 ? `arr${v.length}` : v;
  }
  return out;
}

function summarizeAudioBuffer(buf) {
  if (!buf || typeof buf.getChannelData !== 'function') return null;
  const ch = buf.getChannelData(0);
  let s = 0;
  const step = Math.max(1, Math.floor(ch.length / 4096));
  for (let i = 0; i < ch.length; i += step) s += ch[i] * ((i % 7) + 1);
  return { sr: buf.sampleRate, len: buf.length, nch: buf.numberOfChannels, sum: Math.round(s * 1e5) };
}

/** 書き出し結果を決める情報から指紋を作る（どれか1つでも違えば別の書き出しとみなす） */
export function computeExportFingerprint({ clips, deckMap, audioData, vocalTrack, params }) {
  try {
    const used = new Set();
    (clips || []).forEach((c) => {
      if (c?.assetId) used.add(c.assetId);
      (c?.assetSwaps || []).forEach((sw) => sw?.assetId && used.add(sw.assetId));
      (c?.flexBone?.alt || []).forEach((a) => a?.assetId && used.add(a.assetId)); // v8.4.1
    });
    const deck = Object.keys(deckMap || {})
      .filter((id) => used.has(id) || !used.size)
      .sort()
      .map((id) => summarizeAsset(deckMap[id]));
    const payload = JSON.stringify({
      v: APP_VERSION,
      clips,
      deck,
      audio: { dur: audioData?.duration, buf: summarizeAudioBuffer(audioData?.audioBuffer) },
      vocal: vocalTrack ? { off: vocalTrack.startOffsetSec, buf: summarizeAudioBuffer(vocalTrack.audioBuffer) } : null,
      params,
    });
    return `${hashString(payload, 1)}-${hashString(payload, 2)}-${payload.length}`;
  } catch (e) {
    console.warn('[VERMILION] 書き出しの指紋を作れませんでした（途中保存なしで続行）:', e);
    return null;
  }
}

function plainColorSpace(cs) {
  if (!cs || cs.primaries == null || cs.transfer == null || cs.matrix == null) return undefined;
  return { primaries: cs.primaries, transfer: cs.transfer, matrix: cs.matrix, fullRange: Boolean(cs.fullRange) };
}
function copyDescription(d) {
  if (!d) return undefined;
  if (d instanceof ArrayBuffer) return d.slice(0);
  if (ArrayBuffer.isView(d)) return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
  return undefined;
}

/**
 * 1回の書き出し用の保存係。fp が null や IndexedDB が使えない場合は何もしない（disabled）。
 */
export function createExportResumeStore(fp) {
  let disabled = !fp;
  let chain = Promise.resolve();
  let nextIdx = 0;
  const enqueue = (fn) => {
    if (disabled) return chain;
    chain = chain.then(fn).catch((e) => {
      disabled = true;
      console.warn('[VERMILION] 書き出しの途中保存を止めました（書き出し自体は続行）:', e);
    });
    return chain;
  };

  return {
    get enabled() {
      return !disabled;
    },
    /** 再開できる保存があれば { totalFrames, committedEnd, decoderConfig, gops: [[{type,timestamp,duration,data}]] } */
    async load(totalFrames) {
      if (disabled) return null;
      try {
        const db = await openDb();
        const job = await reqP(db.transaction(JOBS).objectStore(JOBS).get(fp));
        if (!job || job.totalFrames !== totalFrames || !(job.committedEnd > 0) || !job.decoderConfig) return null;
        const gops = await reqP(
          db.transaction(GOPS).objectStore(GOPS).getAll(IDBKeyRange.bound([fp, 0], [fp, job.gopCount - 1]))
        );
        if (gops.length !== job.gopCount) return null;
        gops.sort((a, b) => a.idx - b.idx);
        nextIdx = job.gopCount;
        return { totalFrames: job.totalFrames, committedEnd: job.committedEnd, decoderConfig: job.decoderConfig, gops: gops.map((g) => g.chunks) };
      } catch (e) {
        disabled = true;
        console.warn('[VERMILION] 途中保存を読めませんでした（最初から書き出します）:', e);
        return null;
      }
    },
    /** 新しく始める：ほかの保存はすべて消してから、この書き出しの記録を作る */
    begin(totalFrames) {
      nextIdx = 0;
      return enqueue(async () => {
        await deleteJobsWhere(() => true);
        const db = await openDb();
        const tx = db.transaction(JOBS, 'readwrite');
        tx.objectStore(JOBS).put({ fp, totalFrames, committedEnd: 0, gopCount: 0, decoderConfig: null, createdAt: Date.now(), updatedAt: Date.now() });
        await txDone(tx);
      });
    },
    /** 続きから再開したときは、保存済みの記録をそのまま使う */
    continueFrom(gopCount) {
      nextIdx = gopCount;
    },
    /** mp4 に書き込んだGOPを保存する（chunk のデータはここで同期的にコピーする） */
    appendGop(entries, committedEnd) {
      if (disabled || !entries.length) return;
      const idx = nextIdx++;
      let decoderConfig = null;
      const chunks = entries.map(({ chunk, meta }) => {
        const data = new ArrayBuffer(chunk.byteLength);
        chunk.copyTo(new Uint8Array(data));
        if (!decoderConfig && meta?.decoderConfig) {
          const dc = meta.decoderConfig;
          decoderConfig = {
            codec: dc.codec,
            codedWidth: dc.codedWidth,
            codedHeight: dc.codedHeight,
            description: copyDescription(dc.description),
            colorSpace: plainColorSpace(dc.colorSpace),
          };
        }
        return { type: chunk.type, timestamp: chunk.timestamp, duration: chunk.duration ?? null, data };
      });
      enqueue(async () => {
        const db = await openDb();
        const tx = db.transaction([JOBS, GOPS], 'readwrite');
        const jobs = tx.objectStore(JOBS);
        const job = await reqP(jobs.get(fp));
        if (!job) throw new Error('job missing');
        tx.objectStore(GOPS).put({ fp, idx, chunks });
        job.gopCount = idx + 1;
        job.committedEnd = committedEnd;
        if (!job.decoderConfig && decoderConfig) job.decoderConfig = decoderConfig;
        job.updatedAt = Date.now();
        jobs.put(job);
        await txDone(tx);
      });
    },
    /** 書き出し完了・中止で消す */
    clear() {
      const p = chain.then(() => (fp ? deleteJobsWhere((j) => j.fp === fp) : null)).catch(() => {});
      disabled = true;
      return p;
    },
    /** 保存の書き込みが終わるのを待つ */
    flush() {
      return chain;
    },
  };
}

/** 途中で止まった書き出しがあるか（起動時のお知らせ用）。古いものはここで消す */
export async function getPendingExportInfo() {
  try {
    await deleteJobsWhere((j) => Date.now() - (j.updatedAt || 0) > MAX_AGE_MS);
    const db = await openDb();
    const jobs = await reqP(db.transaction(JOBS).objectStore(JOBS).getAll());
    const j = jobs.find((x) => x.committedEnd > 0);
    return j ? { done: j.committedEnd, total: j.totalFrames, updatedAt: j.updatedAt } : null;
  } catch (_) {
    return null;
  }
}

export async function discardPendingExports() {
  try {
    await deleteJobsWhere(() => true);
  } catch (_) {}
}

/**
 * v6.18.17: GIF・APNG・WebP 書き出しの途中保存。
 * エンコーダの状態（書き込み済みバイト列・フレーム列の追加分＝segment と、小さな状態＝state）を
 * 数秒ごとに保存し、同じ内容・設定なら次回その続きから書き出す。
 */
export function createCheckpointStore(fp) {
  let disabled = !fp;
  let chain = Promise.resolve();
  let nextIdx = 0;
  const enqueue = (fn) => {
    if (disabled) return chain;
    chain = chain.then(fn).catch((e) => {
      disabled = true;
      console.warn('[VERMILION] 書き出しの途中保存を止めました（書き出し自体は続行）:', e);
    });
    return chain;
  };
  return {
    get enabled() {
      return !disabled;
    },
    /** { nextI, state, segments: [] } または null */
    async load(totalFrames) {
      if (disabled) return null;
      try {
        const db = await openDb();
        const job = await reqP(db.transaction(JOBS).objectStore(JOBS).get(fp));
        if (!job || job.kind !== 'anim' || job.totalFrames !== totalFrames || !(job.committedEnd > 0) || !job.state) return null;
        const segs = job.gopCount
          ? await reqP(db.transaction(GOPS).objectStore(GOPS).getAll(IDBKeyRange.bound([fp, 0], [fp, job.gopCount - 1])))
          : [];
        if (segs.length !== job.gopCount) return null;
        segs.sort((a, b) => a.idx - b.idx);
        nextIdx = job.gopCount;
        return { nextI: job.committedEnd, state: job.state, segments: segs.map((s) => s.chunks) };
      } catch (e) {
        disabled = true;
        console.warn('[VERMILION] 途中保存を読めませんでした（最初から書き出します）:', e);
        return null;
      }
    },
    begin(totalFrames) {
      nextIdx = 0;
      return enqueue(async () => {
        await deleteJobsWhere(() => true);
        const db = await openDb();
        const tx = db.transaction(JOBS, 'readwrite');
        tx.objectStore(JOBS).put({ fp, kind: 'anim', totalFrames, committedEnd: 0, gopCount: 0, state: null, createdAt: Date.now(), updatedAt: Date.now() });
        await txDone(tx);
      });
    },
    /** nextI: 次に描くフレーム番号 / segment: 前回保存からの追加分（無ければ null）/ state: 復元に必要な状態 */
    save(nextI, segment, state) {
      if (disabled) return;
      const idx = segment != null ? nextIdx++ : null;
      enqueue(async () => {
        const db = await openDb();
        const tx = db.transaction([JOBS, GOPS], 'readwrite');
        const jobs = tx.objectStore(JOBS);
        const job = await reqP(jobs.get(fp));
        if (!job) throw new Error('job missing');
        if (idx !== null) {
          tx.objectStore(GOPS).put({ fp, idx, chunks: segment });
          job.gopCount = idx + 1;
        }
        job.committedEnd = nextI;
        job.state = state;
        job.updatedAt = Date.now();
        jobs.put(job);
        await txDone(tx);
      });
    },
    clear() {
      const p = chain.then(() => (fp ? deleteJobsWhere((j) => j.fp === fp) : null)).catch(() => {});
      disabled = true;
      return p;
    },
    flush() {
      return chain;
    },
  };
}
