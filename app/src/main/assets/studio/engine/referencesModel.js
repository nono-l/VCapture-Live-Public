/**
 * referencesModel.js — リファレンス（プロジェクト同梱ドキュメント）のデータモデル。
 *
 * v6.20.39: 楽曲情報・歌詞メモ・登場キャラクターのリファレンスシートなど、
 * プロジェクトに付随するドキュメントをプロジェクトZIPへ同梱できるように
 * した。発端は「使うだけのAI」からの要望で、AI が project.json を生成・
 * 編集するときに同梱／参照できることが主目的なので、形式は単純に保つ。
 *
 * データの置き場所:
 * - project.json トップレベルの `references` 配列は参照のみ
 *   （{ id, name, kind, file }）。実ファイルはZIP内の `references/`
 *   フォルダに格納し、バイナリをJSONへ埋め込まない。
 * - アプリ内 state では内容まで持つ形
 *   （{ id, name, kind, ext, text | blob, size }）が正規形。
 *   テキストは文字列、画像は Blob のまま保持し、表示時にだけ
 *   オブジェクトURLを作る（一括デコードしない）。
 * - オートセーブではテキストはスナップショット内に文字列で、
 *   画像は blobs ストアに分離して保存する（autoSaveDb.js）。
 *
 * このモジュールは DOM に一切触らない純粋関数のみで構成し、単体テスト
 * （tests/references.test.mjs）から直接検証できるようにしてある。
 * UI は referencesModal.js が担当する。
 */

// ---------------------------------------------------------------------------
// 対応形式と上限
// ---------------------------------------------------------------------------

export const REFERENCE_TEXT_EXTS = ['md', 'txt'];
export const REFERENCE_IMAGE_EXTS = ['png', 'jpg', 'webp', 'gif'];
export const REFERENCE_IMAGE_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

// 根拠: リファレンスは「読めればよい」付随ドキュメントであり、
// プロジェクト本体（音源・素材）の足を引っ張らないことが前提。
// - 件数 50: 楽曲情報＋キャラ数名分＋制作メモでも十分な余裕があり、
//   一覧UIと project.json の肥大化を防げる。
// - テキスト 1件 256KB: 歌詞・設定資料は通常数KB〜数十KB。256KB は
//   長編設定資料でも足りる上限で、JSON貼り付け（パッチ）でも扱える。
// - 画像 1件 8MB: キャラのリファレンスシート（PNG・高解像度）で
//   1〜5MB 程度が実勢。8MB あれば足り、スマホのメモリ圧迫を避けられる。
// - 総量 32MB: オートセーブ（IndexedDB）とプロジェクトZIPの両方に
//   乗るため、端末ストレージと保存時間を bounded に保つ上限。
export const REFERENCE_MAX_COUNT = 50;
export const REFERENCE_MAX_TEXT_BYTES = 256 * 1024;
export const REFERENCE_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const REFERENCE_MAX_TOTAL_BYTES = 32 * 1024 * 1024;

// ---------------------------------------------------------------------------
// 小物
// ---------------------------------------------------------------------------

let referenceIdCounter = 0;
export function createReferenceId() {
  referenceIdCounter += 1;
  return `ref-${Date.now().toString(36)}-${referenceIdCounter.toString(36)}${Math.floor(
    Math.random() * 1296
  ).toString(36)}`;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function referenceTextBytes(text) {
  const s = typeof text === 'string' ? text : '';
  if (textEncoder) return textEncoder.encode(s).length;
  return s.length;
}

/** 拡張子を正規化する（ドット除去・小文字化・jpeg→jpg）。未知は '' を返す。 */
export function normalizeReferenceExt(ext) {
  const e = String(ext || '')
    .trim()
    .replace(/^\./, '')
    .toLowerCase();
  if (e === 'jpeg') return 'jpg';
  if (REFERENCE_TEXT_EXTS.includes(e) || REFERENCE_IMAGE_EXTS.includes(e)) return e;
  return '';
}

export function referenceKindForExt(ext) {
  const e = normalizeReferenceExt(ext);
  if (!e) return null;
  return REFERENCE_TEXT_EXTS.includes(e) ? 'text' : 'image';
}

export function referenceExtFromFileName(fileName) {
  const m = String(fileName || '').match(/\.([a-zA-Z0-9]+)$/);
  return m ? normalizeReferenceExt(m[1]) : '';
}

export function referenceMimeForExt(ext) {
  const e = normalizeReferenceExt(ext);
  if (e === 'md') return 'text/markdown';
  if (e === 'txt') return 'text/plain';
  return REFERENCE_IMAGE_MIME[e] || 'application/octet-stream';
}

function sanitizeReferenceFileSegment(str, fallback = 'reference') {
  const cleaned = String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

/**
 * ZIP内の格納パス（`references/NN_<名前>.<ext>`。素材と同じ流儀）。
 * index は配列内の位置（0始まり）。名前変更に影響されないよう
 * 安定したパスが必要な場合は project.json の `file` が正である
 * （読込は常に `file` を辿るため、この関数は書出時の命名専用）。
 */
export function referenceFilePath(entry, index = 0) {
  const ext = normalizeReferenceExt(entry?.ext) || 'txt';
  // v7.0.1: 名前が既に同じ拡張子で終わっている場合（「歌詞メモ.md」等）は
  // 剥がしてから付ける。「01_歌詞メモ.md.md」の二重拡張子を避ける。
  // jpeg→jpg 正規化後の名前（「写真.jpeg」＋ext=jpg）も対象にする。
  let rawName = String(entry?.name || '').trim();
  const nameExt = referenceExtFromFileName(rawName);
  if (nameExt && nameExt === ext) rawName = rawName.replace(/\.[a-zA-Z0-9]+$/, '');
  const base = sanitizeReferenceFileSegment(rawName, 'reference');
  return `references/${String(index + 1).padStart(2, '0')}_${base}.${ext}`;
}

/** 1件の実バイト数（テキストはUTF-8バイト数、画像はBlobサイズ）。 */
export function referenceEntrySize(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  if (entry.kind === 'text') return referenceTextBytes(entry.text);
  if (entry.blob instanceof Blob) return entry.blob.size || 0;
  return Math.max(0, Number(entry.size) || 0);
}

export function referencesTotalBytes(list) {
  return (Array.isArray(list) ? list : []).reduce((sum, e) => sum + referenceEntrySize(e), 0);
}

export function formatReferenceBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

// ---------------------------------------------------------------------------
// 正規化（保存・読込の境界で必ず通す）
// ---------------------------------------------------------------------------

/**
 * state 正規形へ寄せる。壊れた項目・対応外形式・上限超過分は落とす
 * （読込境界では「開けること」優先で黙って落とし、呼び出し側が
 * 件数の差分で警告できるようにする）。Blob は複製せず参照を保つ。
 */
export function normalizeReference(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ext = normalizeReferenceExt(raw.ext) || referenceExtFromFileName(raw.file || raw.name);
  const kind = referenceKindForExt(ext);
  if (!kind) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : createReferenceId();
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : `reference.${ext}`;
  if (kind === 'text') {
    const text = typeof raw.text === 'string' ? raw.text : '';
    if (referenceTextBytes(text) > REFERENCE_MAX_TEXT_BYTES) return null;
    return { id, name, kind, ext, text, blob: null, size: referenceTextBytes(text) };
  }
  const blob = raw.blob instanceof Blob ? raw.blob : null;
  const size = blob ? blob.size || 0 : Math.max(0, Number(raw.size) || 0);
  if (size > REFERENCE_MAX_IMAGE_BYTES) return null;
  return { id, name, kind, ext, text: null, blob, size };
}

export function normalizeReferences(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  let total = 0;
  for (const raw of list) {
    if (out.length >= REFERENCE_MAX_COUNT) break;
    const entry = normalizeReference(raw);
    if (!entry || seen.has(entry.id)) continue;
    const size = referenceEntrySize(entry);
    if (total + size > REFERENCE_MAX_TOTAL_BYTES) continue;
    total += size;
    entry.size = size;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

/** project.json 側の参照メタ（内容を持たない形）へ寄せる。 */
export function normalizeReferenceMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ext = normalizeReferenceExt(raw.ext) || referenceExtFromFileName(raw.file || raw.name);
  const kind = referenceKindForExt(ext);
  if (!kind) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createReferenceId(),
    name:
      typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `reference.${ext}`,
    kind,
    file: typeof raw.file === 'string' ? raw.file : '',
  };
}

/**
 * state → project.json の `references` 配列を作る。
 * `fileById`（Map: id → ZIP内パス）があればそれを使い、無ければ
 * 命名規則から生成する（重複は _2, _3… で避ける）。
 */
export function serializeReferencesForProjectJson(list, fileById = null) {
  const refs = normalizeReferences(list);
  const used = new Set();
  const out = [];
  for (let i = 0; i < refs.length; i++) {
    const entry = refs[i];
    let file = fileById?.get(entry.id) || '';
    if (!file && fileById) {
      // manifest が渡されたのに載っていない項目は、実ファイルが
      // ZIP内に無い（内容を持たない壊れた項目）ため参照を作らない。
      continue;
    }
    if (!file) {
      file = referenceFilePath(entry, i);
      let dup = 2;
      while (used.has(file)) {
        file = referenceFilePath(entry, i).replace(/(\.[^.]+)$/, `_${dup}$1`);
        dup++;
      }
    }
    used.add(file);
    out.push({ id: entry.id, name: entry.name, kind: entry.kind, file });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 追加時の上限チェック（UI向け。理由を日本語で返す）
// ---------------------------------------------------------------------------

/**
 * `candidate`（{ kind, size }）を `list` へ追加できるか。
 * 問題なければ null、あれば理由文字列を返す。
 */
export function checkReferenceAddition(list, candidate) {
  const refs = Array.isArray(list) ? list : [];
  if (refs.length >= REFERENCE_MAX_COUNT) {
    return `リファレンスは最大${REFERENCE_MAX_COUNT}件までです`;
  }
  const size = Math.max(0, Number(candidate?.size) || 0);
  if (candidate?.kind === 'text' && size > REFERENCE_MAX_TEXT_BYTES) {
    return `テキストは1件${formatReferenceBytes(REFERENCE_MAX_TEXT_BYTES)}までです`;
  }
  if (candidate?.kind === 'image' && size > REFERENCE_MAX_IMAGE_BYTES) {
    return `画像は1件${formatReferenceBytes(REFERENCE_MAX_IMAGE_BYTES)}までです`;
  }
  if (referencesTotalBytes(refs) + size > REFERENCE_MAX_TOTAL_BYTES) {
    return `リファレンス全体で${formatReferenceBytes(REFERENCE_MAX_TOTAL_BYTES)}までです`;
  }
  return null;
}

/** 内容の差し替え（編集）時の上限チェック。件数は変わらない前提。 */
export function checkReferenceReplacement(list, id, size) {
  const refs = Array.isArray(list) ? list : [];
  const target = refs.find((r) => r.id === id);
  if (!target) return '対象のリファレンスが見つかりません';
  const n = Math.max(0, Number(size) || 0);
  if (target.kind === 'text' && n > REFERENCE_MAX_TEXT_BYTES) {
    return `テキストは1件${formatReferenceBytes(REFERENCE_MAX_TEXT_BYTES)}までです`;
  }
  if (target.kind === 'image' && n > REFERENCE_MAX_IMAGE_BYTES) {
    return `画像は1件${formatReferenceBytes(REFERENCE_MAX_IMAGE_BYTES)}までです`;
  }
  if (referencesTotalBytes(refs) - referenceEntrySize(target) + n > REFERENCE_MAX_TOTAL_BYTES) {
    return `リファレンス全体で${formatReferenceBytes(REFERENCE_MAX_TOTAL_BYTES)}までです`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 生成・CRUD（state 配列に対する純粋操作。常に対象を正規化して返す）
// ---------------------------------------------------------------------------

export function createTextReference(name, text, ext = 'md') {
  const e = normalizeReferenceExt(ext) || 'md';
  return normalizeReference({
    id: createReferenceId(),
    name: name || `reference.${e}`,
    kind: 'text',
    ext: e,
    text: typeof text === 'string' ? text : '',
  });
}

export function createImageReference(name, blob) {
  if (!(blob instanceof Blob)) return null;
  const ext = referenceExtFromFileName(name) || normalizeReferenceExt(blob.type?.split('/')[1]);
  if (referenceKindForExt(ext) !== 'image') return null;
  return normalizeReference({
    id: createReferenceId(),
    name: name || `reference.${ext}`,
    kind: 'image',
    ext,
    blob,
  });
}

export function addReference(list, entry) {
  const refs = normalizeReferences(list);
  const normalized = normalizeReference(entry);
  if (!normalized) return refs;
  return normalizeReferences([...refs, normalized]);
}

export function updateReference(list, id, patch) {
  const refs = normalizeReferences(list);
  return normalizeReferences(
    refs.map((r) => {
      if (r.id !== id) return r;
      // 正規化で落ちる変更（上限超過など）は元の項目を保つ。
      // 呼び出し側は事前に checkReferenceReplacement で理由を表示する。
      return normalizeReference({ ...r, ...(patch || {}), id: r.id }) || r;
    })
  );
}

export function removeReference(list, id) {
  return normalizeReferences(list).filter((r) => r.id !== id);
}

// ---------------------------------------------------------------------------
// 読込・連結時の上限プラン（v7.0.1）
// ---------------------------------------------------------------------------

/**
 * 展開・取り込みの「前」に、件数・1件サイズ・累計の上限で候補を選別する。
 * `candidates` は `{ kind, size }` の配列で、size は ZIP目録の宣言サイズ等
 * 展開せずに分かるバイト数（不明なら null）。戻り値は候補と同順の判定配列
 * `[{ accept, reason }]`（reason は 'count' | 'size' | 'total' | null）。
 *
 * - 1件上限を超える候補は 'size' で落とす（展開しない）。
 * - 件数上限に達したら以降は 'count' で落とす。
 * - 累計上限を超える候補は 'total' で落とすが、後ろの小さい候補は
 *   入る余地があるため走査は続ける（normalizeReferences と同じ流儀）。
 * - size 不明（null）の候補は件数だけ判定して通す。呼び出し側が展開後の
 *   実サイズで再判定し、累計へ実サイズを積むこと（目録が取れる経路では
 *   size は常に分かるため、これは想定外経路向けの保険）。
 */
export function planReferenceImport(candidates, { initialCount = 0, initialBytes = 0 } = {}) {
  let count = Math.max(0, Number(initialCount) || 0);
  let total = Math.max(0, Number(initialBytes) || 0);
  return (Array.isArray(candidates) ? candidates : []).map((candidate) => {
    const kind = candidate?.kind;
    const size =
      candidate && candidate.size !== null && candidate.size !== undefined
        ? Math.max(0, Number(candidate.size) || 0)
        : null;
    if (kind === 'text' && size !== null && size > REFERENCE_MAX_TEXT_BYTES) {
      return { accept: false, reason: 'size' };
    }
    if (kind === 'image' && size !== null && size > REFERENCE_MAX_IMAGE_BYTES) {
      return { accept: false, reason: 'size' };
    }
    if (count >= REFERENCE_MAX_COUNT) return { accept: false, reason: 'count' };
    if (size !== null && total + size > REFERENCE_MAX_TOTAL_BYTES) {
      return { accept: false, reason: 'total' };
    }
    count += 1;
    if (size !== null) total += size;
    return { accept: true, reason: null };
  });
}

/**
 * 既存リストへ相手側リストを上限内で連結する（リレー連結用）。
 * 既存分を優先して残し、上限（件数・総量）を超えた相手側分は切り捨てる。
 * 切り捨て件数を返すので、呼び出し側が無言で消さず通知できる。
 */
export function mergeReferencesWithinLimit(existing, incoming) {
  const base = Array.isArray(existing) ? existing : [];
  const add = Array.isArray(incoming) ? incoming : [];
  const references = normalizeReferences([...base, ...add]);
  // 既存分は先に処理されるため全て残り、切り捨ては相手側分だけに起きる。
  const keptBase = normalizeReferences(base).length;
  const dropped = add.length - Math.max(0, references.length - keptBase);
  return { references, dropped };
}
