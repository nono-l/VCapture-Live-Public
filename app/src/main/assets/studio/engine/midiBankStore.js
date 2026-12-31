/**
 * midiBankStore.js — v8.1.1: 端末ローカルのファイル置き場。
 *
 * MIDI 音源バンク (SF2) と MIDI ステージ背景画は、v8.1.0 まではプラグイン
 * 同梱 (assets/nocturne/) をサーバーから fetch する方式だったが、実サーバー
 * へ同梱フォルダが展開されず 404 になり MIDI が鳴らなかった。v8.1.1 からは
 * 「ユーザーが一度ファイルを選んだら端末内に保持し、それを使う」方式に
 * 移行し、バンクと背景画はこのモジュールが IndexedDB に保持する。
 *
 * 置き場所はオートセーブ (vermilion_studio_autosave_v1) とは別の DB
 * (vermilion_studio_device_v1) に分ける。理由:
 *  - オートセーブ側は「保存データを削除」で両ストアを全消去する設計で、
 *    バンク登録まで消えると利用者の再登録負担が跳ね上がる。
 *  - オートセーブ DB のバージョン引き上げは復元の要に触るため避ける。
 * ここにあるのは端末ローカルの状態であり、プロジェクト ZIP には一切
 * 含まれない。別端末で開けばその端末で登録を求める。
 *
 * 読み取り (get) は「無い」を null で表すため、IndexedDB が使えない環境
 * やレコード消失 (Safari の保存領域 eviction 等) でも例外を投げない。
 * 書き込み (put) の失敗だけは呼び出し側が利用者へ伝えるべきものなので
 * 例外を投げる。
 */

const DB_NAME = 'vermilion_studio_device_v1';
const STORE_FILES = 'files';

export const DEVICE_FILE_KEYS = {
  MIDI_BANK: 'midi-bank-sf2',
  MIDI_STAGE_BG: 'midi-stage-bg',
};

// テスト用: IndexedDB バックエンドの差し替え ({ get, put, del } を持つ
// オブジェクト。レコード形式は { key, blob, name, size, registeredAt })。
let backendOverride = null;
export function setDeviceFileStoreBackendForTest(backend) {
  backendOverride = backend || null;
}

function openDeviceDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function idbGet(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const req = tx.objectStore(STORE_FILES).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const req = tx.objectStore(STORE_FILES).put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbDelete(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const req = tx.objectStore(STORE_FILES).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbBackend() {
  const db = await openDeviceDb();
  return {
    get: (key) => idbGet(db, key),
    put: (record) => idbPut(db, record),
    del: (key) => idbDelete(db, key),
  };
}

async function backend() {
  return backendOverride || idbBackend();
}

/** 登録レコード (blob 込み) を返す。無い・読めない場合は null。 */
export async function getDeviceFile(key) {
  try {
    const b = await backend();
    const rec = await b.get(key);
    if (!rec || !(rec.blob instanceof Blob)) return null;
    return rec;
  } catch (_) {
    return null;
  }
}

/** メタ情報だけを返す (状態表示用)。無い・読めない場合は null。 */
export async function getDeviceFileMeta(key) {
  const rec = await getDeviceFile(key);
  if (!rec) return null;
  return {
    name: rec.name || '',
    size: Number(rec.size) || rec.blob.size || 0,
    registeredAt: Number(rec.registeredAt) || 0,
  };
}

/** ファイルを登録する。失敗時は例外 (呼び出し側が利用者へ伝える)。 */
export async function putDeviceFile(key, blob, name) {
  if (!(blob instanceof Blob)) throw new Error('保存するファイルがありません');
  const record = {
    key,
    blob,
    name: String(name || ''),
    size: blob.size,
    registeredAt: Date.now(),
  };
  const b = await backend();
  await b.put(record);
  // 保存領域の eviction を受けにくくする (ブラウザの判断次第のベストエフォート)。
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist();
    }
  } catch (_) {}
  return { name: record.name, size: record.size, registeredAt: record.registeredAt };
}

/** 登録を削除する。失敗しても利用者影響は小さいので飲み込む。 */
export async function deleteDeviceFile(key) {
  try {
    const b = await backend();
    await b.del(key);
  } catch (_) {}
}
