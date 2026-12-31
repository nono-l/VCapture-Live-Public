/**
 * canvasGuard.js（v8.1.12）— 画像素材の「中身が空になったキャンバス」を見つけて、元の画像から入れ直す。
 *
 * iPhone Safari はメモリが足りなくなると、キャンバスの大きさはそのままで画素だけを手放すことがある
 * （描いても保存しても完全な透明になる）。v8.1.11 までの保存は素材キャンバスを確かめずに PNG へ変換して
 * いたため、その状態で保存すると全部の絵が透明な ZIP が出来た（2026-12-24 の実ファイルで確認）。
 *
 * - 画像を読み込んだときに registerCanvasSource() で「このキャンバスは、この画像ファイルから作った」を覚える。
 * - 保存は encodeCanvasPng() を通す。元の PNG をそのまま使えるなら元のバイト列を返し、変換が要るなら
 *   中身があることを確かめてから変換する。空なら元の画像から入れ直し、直せなければ 'lost' と報告する。
 * - もともと透明な画像は 'transparent' として普通に保存する（元の画像も透明かどうかで見分ける）。
 *
 * このモジュールは他のモジュールを import しない（audio.js / projectArchive.js / autoSaveDb.js から使うため）。
 */

const sourceByCanvas = new WeakMap(); // canvas -> { blob, exact, png, version }
const knownTransparent = new WeakMap(); // canvas -> 確認した時点の版数
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const TILE = 256;
const CELL = 32;

let scratch = null;
function scratchContext(size) {
  if (!scratch) {
    scratch = typeof document !== 'undefined' && document.createElement ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
  }
  // 毎回大きさを入れ直す。作業キャンバス自身の中身が手放されていても、ここで作り直される
  scratch.width = size;
  scratch.height = size;
  return scratch.getContext('2d', { willReadFrequently: true });
}
function releaseScratch() {
  if (!scratch) return;
  scratch.width = 1;
  scratch.height = 1;
}
function anyAlpha(data) {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
  return false;
}
const versionOf = (canvas) => canvas?.__vsContentVersion || 0;

function hasPixels(drawable) {
  const w = drawable?.width || 0;
  const h = drawable?.height || 0;
  if (!w || !h) return false;
  let ctx = scratchContext(TILE);
  // 確かめられない環境では「中身がある」として通す。確認の失敗で保存そのものを落とさない
  if (!ctx) return true;
  ctx.drawImage(drawable, 0, 0, TILE, TILE);
  const head = ctx.getImageData(0, 0, TILE, TILE)?.data;
  if (!head) return true;
  if (anyAlpha(head)) return true;
  // 縮めると消えるほど小さい・薄い絵もあるので、等倍でも確かめてから「空」と言う
  for (let y = 0; y < h; y += TILE) {
    for (let x = 0; x < w; x += TILE) {
      const tw = Math.min(TILE, w - x);
      const th = Math.min(TILE, h - y);
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(drawable, x, y, tw, th, 0, 0, tw, th);
      const tile = ctx.getImageData(0, 0, tw, th)?.data;
      if (!tile) return true;
      if (anyAlpha(tile)) return true;
    }
  }
  return false;
}

/** キャンバスが完全な透明か（空の寸法も true）。 */
export function isCanvasBlank(canvas) {
  try {
    return !hasPixels(canvas);
  } catch (_) {
    return false; // 確かめられないときは空と断定しない
  } finally {
    releaseScratch();
  }
}

/** このキャンバスが、どの画像ファイルから作られたかを覚える。srcW / srcH は縮小前の寸法。 */
export async function registerCanvasSource(canvas, blob, srcW, srcH) {
  if (!canvas || !(blob instanceof Blob)) return;
  let png = false;
  try {
    const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    png = PNG_SIGNATURE.every((b, i) => head[i] === b);
  } catch (_) {}
  sourceByCanvas.set(canvas, {
    blob,
    png,
    exact: srcW === canvas.width && srcH === canvas.height,
    version: versionOf(canvas),
  });
}

function currentSource(canvas) {
  const src = canvas ? sourceByCanvas.get(canvas) : null;
  return src && src.version === versionOf(canvas) ? src : null;
}

/** 複製したキャンバスに、同じ元画像を引き継ぐ。 */
export function copyCanvasSource(from, to) {
  const src = currentSource(from);
  if (src && to && to.width === from.width && to.height === from.height) {
    sourceByCanvas.set(to, { ...src, version: versionOf(to) });
  }
}

/** 保存で元のファイルのバイト列をそのまま使えるなら、その Blob を返す（使えなければ null）。 */
export function reusableSourceBlob(canvas) {
  const src = currentSource(canvas);
  return src && src.png && src.exact ? src.blob : null;
}

/**
 * 空になったキャンバスへ元の画像を入れ直す（同じキャンバスのまま）。
 * 'restored' 直した / 'transparent' 元から透明 / 'lost' 直せない
 */
async function restoreCanvas(canvas) {
  const src = currentSource(canvas);
  if (!src) return 'lost';
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(src.blob);
    if (!hasPixels(bitmap)) {
      knownTransparent.set(canvas, versionOf(canvas));
      return 'transparent';
    }
    const { width, height } = canvas;
    canvas.width = width; // 手放された画素メモリを取り直す
    canvas.height = height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    // 縮小・色抜きの写しが古いまま使われないよう版数を進める（AI_MAINTENANCE_GUIDE の __vsContentVersion の作法）
    canvas.__vsContentVersion = versionOf(canvas) + 1;
    src.version = canvas.__vsContentVersion;
    return hasPixels(canvas) ? 'restored' : 'lost';
  } catch (_) {
    return 'lost';
  } finally {
    bitmap?.close?.();
    releaseScratch();
  }
}

// 元画像の記録が無い素材は、読み込み・作成時に作ったサムネイルに絵があるかで見分ける
async function thumbHasPixels(thumbUrl) {
  if (typeof thumbUrl !== 'string' || !thumbUrl.startsWith('data:image/')) return false;
  let bitmap = null;
  try {
    const raw = atob(thumbUrl.slice(thumbUrl.indexOf(',') + 1));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    return hasPixels(bitmap);
  } catch (_) {
    return false;
  } finally {
    bitmap?.close?.();
    releaseScratch();
  }
}

async function repairItem(item) {
  const canvas = item.canvas;
  if (currentSource(canvas)) return restoreCanvas(canvas);
  if (await thumbHasPixels(item.thumbUrl)) return 'lost';
  knownTransparent.set(canvas, versionOf(canvas));
  return 'transparent';
}

function toPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('画像のPNG変換に失敗しました'));
    }, 'image/png');
  });
}

/**
 * 素材1点を保存用の PNG にする。
 * state: 'source' 元のバイト列 / 'canvas' 変換した / 'restored' 入れ直して変換した /
 *        'transparent' 元から透明 / 'lost' 中身が失われていて直せない（空のまま変換した）
 */
export async function encodeCanvasPng(item) {
  const canvas = item?.canvas;
  if (!canvas) return { blob: null, state: 'none' };
  const source = reusableSourceBlob(canvas);
  if (source) {
    try {
      // 端末内の保存領域から来た Blob は後から読めなくなることがあるため、ここで実際に読んで確かめる
      const bytes = await source.arrayBuffer();
      if (bytes.byteLength > 0) return { blob: new Blob([bytes], { type: 'image/png' }), state: 'source' };
    } catch (_) {}
  }
  let state = 'canvas';
  if (isCanvasBlank(canvas)) state = await repairItem(item);
  return { blob: await toPngBlob(canvas), state };
}

const isImageItem = (item) => Boolean(item?.canvas) && !item.isVideo && !item.isAudio && item.mediaType !== 'midi';

/**
 * デッキ全体から空になった画像を探して入れ直す。1枚の小さな作業キャンバスへまとめて写して読むので、
 * 正常なときの負担は読み取り1回（64点ごと）だけ。
 * 戻り値: { images, restored, transparent, lost }（restored 以降は素材の配列）
 */
export async function repairBlankDeckImages(deck) {
  const items = (deck || []).filter((item) => isImageItem(item) && item.canvas.width > 0 && item.canvas.height > 0);
  const out = { images: items.length, restored: [], transparent: [], lost: [] };
  const perRow = TILE / CELL;
  const perBatch = perRow * perRow;
  const suspects = [];
  try {
    for (let start = 0; start < items.length; start += perBatch) {
      const batch = items.slice(start, start + perBatch);
      const ctx = scratchContext(TILE);
      if (!ctx) return out;
      batch.forEach((item, i) => ctx.drawImage(item.canvas, (i % perRow) * CELL, Math.floor(i / perRow) * CELL, CELL, CELL));
      const data = ctx.getImageData(0, 0, TILE, TILE)?.data;
      if (!data) return out; // 確かめられない環境では何もしない
      batch.forEach((item, i) => {
        const x0 = (i % perRow) * CELL;
        const y0 = Math.floor(i / perRow) * CELL;
        for (let y = y0; y < y0 + CELL; y++) {
          for (let x = x0; x < x0 + CELL; x++) if (data[(y * TILE + x) * 4 + 3] !== 0) return;
        }
        suspects.push(item);
      });
    }
  } finally {
    releaseScratch();
  }
  for (const item of suspects) {
    if (knownTransparent.get(item.canvas) === versionOf(item.canvas)) {
      out.transparent.push(item);
      continue;
    }
    if (!isCanvasBlank(item.canvas)) continue;
    out[await repairItem(item)].push(item);
  }
  return out;
}
