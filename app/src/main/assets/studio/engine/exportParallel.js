/**
 * v6.18.15: 動画書き出しのフレーム描画をワーカーで並列化する。
 *
 * - 端末のCPUコア数に応じて最大4つのワーカーを起動し、先のフレームを先回りして描いておく
 * - 書き出し開始時に、数フレームをメインスレッドとワーカーの両方で描いて画素を比べ、
 *   一致しなければ並列化を使わない（OffscreenCanvas の filter 非対応ブラウザなど）。画質は変わらない
 * - 動画素材・AI確認用動画・ワーカー非対応の環境では使わない（従来どおりメインスレッドで描く）
 * - 途中でエラーが出たら並列化をやめて、そのフレームからメインスレッドで描く
 */

const isDrawable = (v) =>
  v &&
  typeof v === 'object' &&
  ((typeof HTMLCanvasElement !== 'undefined' && v instanceof HTMLCanvasElement) ||
    (typeof OffscreenCanvas !== 'undefined' && v instanceof OffscreenCanvas) ||
    (typeof HTMLImageElement !== 'undefined' && v instanceof HTMLImageElement) ||
    (typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap));

async function toBitmap(v) {
  if (typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap) return v;
  return createImageBitmap(v);
}

/** 素材をワーカーに送れる形にする（画像は ImageBitmap、送れない値は省く） */
async function serializeAsset(a) {
  const out = {};
  for (const [k, v] of Object.entries(a || {})) {
    if (v === null || v === undefined || typeof v === 'function') continue;
    if (isDrawable(v)) {
      out[k] = await toBitmap(v);
    } else if (Array.isArray(v) && v.length && isDrawable(v[0])) {
      out[k] = await Promise.all(v.map((x) => (isDrawable(x) ? toBitmap(x) : null)));
    } else if (typeof v !== 'object') {
      out[k] = v;
    } else if (typeof Blob !== 'undefined' && v instanceof Blob) {
      continue;
    } else if (typeof Node !== 'undefined' && v instanceof Node) {
      continue;
    } else {
      try {
        out[k] = structuredClone(v);
      } catch (_) {
        /* 送れない値は省く */
      }
    }
  }
  return out;
}

function diffImages(a, b) {
  let maxD = 0;
  let bad = 0;
  for (let p = 0; p < a.length; p += 4) {
    const d = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]));
    if (d > maxD) maxD = d;
    if (d > 2) bad++;
  }
  return { maxD, badRatio: bad / (a.length / 4) };
}

/** v6.18.19: 直近で並列描画を使わなかった理由（ベンチマーク表示用） */
export let lastParallelSkipReason = '';
function skip(reason) {
  lastParallelSkipReason = reason;
  return null;
}

/**
 * @returns {Promise<null | { getFrame(i): Promise<ImageBitmap|null>, workers: number, dispose(): void }>}
 *   null のときは並列化しない（メインで描く）
 */
export async function createParallelFrameRenderer({
  clips,
  deckMap,
  mutedLanes,
  soloLanes,
  soloGroupIds,
  bgConfig,
  width,
  height,
  stageWidth = null,
  stageHeight = null,
  bpm = null, // v8.1.6: beatMod 用
  beatOffset = null, // v8.1.6: beatMod 用
  effectSets = null, // v8.1.7: エフェクトセット
  totalFrames,
  frameInput, // (i) => null（メインで描くフレーム：イントロ等）| { t, energy, vocal }
  renderOnMain, // (i) => canvas（メインスレッドで描いた結果）
  onStatus,
}) {
  lastParallelSkipReason = '';
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function')
    return skip('このブラウザはワーカーでの描画（OffscreenCanvas）に未対応');
  const cores = Number(navigator.hardwareConcurrency) || 2;
  // iPhone/iPad はメモリが厳しく、ワーカーが落とされやすいので最大2つ
  const isIOS = /iPhone|iPad|iPod/.test(String(navigator.userAgent || '')) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // v6.18.21: iPhone の実測（4コア）で並列×2が並列なしの0.72倍と遅かった（ワーカー側の描画が
  // GPUを使えないためと考えられる）。iOS/iPadOS では使わない
  if (isIOS) return skip('iPhone・iPadでは並列の方が遅いため使わない');
  const n = Math.max(0, Math.min(4, cores - 1));
  if (n < 2) return skip(`CPUコアが少ない（${cores}）`); // 1つだけだとメインで描くのとほぼ変わらない
  const usedIds = new Set();
  const keyedAssetIds = new Set();
  for (const c of clips || []) {
    if (c?.assetId) usedIds.add(c.assetId);
    (c?.assetSwaps || []).forEach((sw) => sw?.assetId && usedIds.add(sw.assetId));
    (c?.flexBone?.alt || []).forEach((a) => a?.assetId && usedIds.add(a.assetId)); // v8.4.1
    if (Array.isArray(c?.colorKeys) && c.colorKeys.some((k) => k?.enabled) && c.assetId) keyedAssetIds.add(c.assetId);
  }
  // 動画素材（フレーム列でなく video 要素を使う物）があるときは使わない
  for (const id of usedIds) {
    const a = deckMap?.[id];
    if (a?.isVideo && !Array.isArray(a.frames)) return skip('動画素材を使っている');
  }

  let workers = [];
  const dispose = () => {
    workers.forEach((w) => {
      try {
        w.worker.terminate();
      } catch (_) {}
    });
    workers = [];
  };

  try {
    onStatus?.('並列描画の準備中...');
    const deck = {};
    for (const id of usedIds) if (deckMap?.[id]) deck[id] = await serializeAsset(deckMap[id]);
    const init = {
      type: 'init',
      clips: structuredClone(clips),
      deck,
      keyedAssetIds: [...keyedAssetIds],
      width,
      height,
      // v8.1.0: ワーカーは別レルムなので、論理ステージ寸法も渡して
      // ワーカー側の renderer 状態へ反映させる (width/height は出力px)。
      stageWidth,
      stageHeight,
      // v8.1.6: beatMod 用の拍コンテキストも渡す。
      bpm,
      beatOffset,
      effectSets: effectSets ? structuredClone(effectSets) : null,
      mutedLanes,
      soloLanes,
      soloGroupIds,
      bgConfig: structuredClone(bgConfig),
    };
    const url = new URL('./exportRenderWorker.js?ver=8.4.2', import.meta.url);
    for (let k = 0; k < n; k++) {
      const worker = new Worker(url, { type: 'module' });
      workers.push({ worker, busy: 0 });
    }
    await Promise.all(
      workers.map(
        (w) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('worker init timeout')), 15000);
            w.worker.onmessage = (e) => {
              if (e.data?.type === 'ready') {
                clearTimeout(timer);
                resolve();
              } else if (e.data?.type === 'initError') {
                clearTimeout(timer);
                reject(new Error(e.data.message));
              }
            };
            w.worker.onerror = (e) => {
              clearTimeout(timer);
              reject(new Error(e?.message || 'worker error'));
            };
            w.worker.postMessage(init);
          })
      )
    );
  } catch (err) {
    console.warn('[VERMILION] 並列描画を使えません（従来どおり描きます）:', err);
    dispose();
    return skip(`ワーカーの準備に失敗：${err?.message || err}`);
  }

  // ---- フレーム要求の管理 ----
  const results = new Map(); // i -> { promise, resolve, reject, bmp }
  let failed = null;
  let failReason = '';
  let avgMs = 0;
  const handle = (e) => {
    const m = e.data || {};
    const slot = results.get(m.i);
    const w = workers.find((x) => x.worker === e.target);
    if (w) w.busy = Math.max(0, w.busy - 1);
    if (m.type === 'frame') {
      if (slot) {
        slot.bmp = m.bmp;
        slot.resolve(m.bmp);
      } else {
        try {
          m.bmp.close();
        } catch (_) {}
      }
    } else if (m.type === 'error') {
      failed = new Error(m.message);
      if (slot) slot.reject(failed);
    }
  };
  workers.forEach((w) => {
    w.worker.onmessage = handle;
    w.worker.onmessageerror = () => {
      failed = new Error('worker messageerror');
      results.forEach((s) => !s.bmp && s.reject(failed));
    };
    w.worker.onerror = (e) => {
      failed = new Error(e?.message || 'worker error');
      results.forEach((s) => !s.bmp && s.reject(failed));
    };
  });

  const request = (i) => {
    if (results.has(i)) return results.get(i);
    const inp = frameInput(i);
    if (!inp) return null;
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => {});
    const slot = { promise, resolve, reject, bmp: null };
    results.set(i, slot);
    const w = workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    w.busy++;
    w.worker.postMessage({ type: 'render', i, t: inp.t, energy: inp.energy, vocal: inp.vocal });
    return slot;
  };
  const ahead = n * 2;
  const releaseBelow = (i) => {
    for (const [k, s] of results) {
      if (k < i || k > i + ahead * 4) {
        if (s.bmp) {
          try {
            s.bmp.close();
          } catch (_) {}
          results.delete(k);
        }
      }
    }
  };

  /** フレーム i の画像。メインで描くべきフレームや失敗時は null を返す（呼び出し側がメインで描く） */
  const getFrame = async (i) => {
    if (failed) return null;
    releaseBelow(i);
    for (let k = i; k < Math.min(totalFrames, i + ahead); k++) {
      if (!results.has(k) && frameInput(k)) request(k);
    }
    const slot = results.get(i);
    if (!slot) return null;
    // v6.18.19: ワーカーが黙って止まる（iOSでメモリ不足により落とされる等）と永遠に待つので、
    // 時間内に届かなければ並列描画をやめてメインで描く
    const limitMs = Math.max(8000, avgMs * 8);
    const t0 = performance.now();
    let timer = null;
    try {
      const bmp = await Promise.race([
        slot.promise,
        new Promise((_, rej) => {
          timer = setTimeout(() => rej(new Error(`並列描画の応答がありません（${Math.round(limitMs / 1000)}秒）`)), limitMs);
        }),
      ]);
      clearTimeout(timer);
      const dt = performance.now() - t0;
      avgMs = avgMs ? avgMs * 0.9 + dt * 0.1 : dt;
      results.delete(i);
      return bmp;
    } catch (err) {
      clearTimeout(timer);
      console.warn('[VERMILION] 並列描画でエラー（ここからメインで描きます）:', err);
      failed = failed || err;
      failReason = String(err?.message || err);
      results.delete(i);
      dispose();
      return null;
    }
  };

  // ---- 画素の一致チェック（数フレーム） ----
  try {
    onStatus?.('並列描画の結果を確認中...');
    const candidates = [];
    for (const f of [0.12, 0.37, 0.61, 0.86]) {
      const i = Math.min(totalFrames - 1, Math.max(0, Math.floor(totalFrames * f)));
      if (frameInput(i) && !candidates.includes(i)) candidates.push(i);
    }
    if (!candidates.length) {
      dispose();
      return skip('本編のフレームがない');
    }
    const cmp = new OffscreenCanvas(width, height);
    const cctx = cmp.getContext('2d', { willReadFrequently: true });
    for (const i of candidates) {
      const slot = request(i);
      let gateTimer = null;
      const bmp = await Promise.race([
        slot.promise,
        new Promise((_, rej) => {
          gateTimer = setTimeout(() => rej(new Error('並列描画の確認が時間切れ')), 20000);
        }),
      ]);
      clearTimeout(gateTimer);
      results.delete(i);
      cctx.clearRect(0, 0, width, height);
      cctx.drawImage(bmp, 0, 0);
      bmp.close();
      const w = cctx.getImageData(0, 0, width, height).data;
      const mainCanvas = renderOnMain(i);
      const m = mainCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
      const { maxD, badRatio } = diffImages(m, w);
      // 描画エンジンの丸め誤差程度（ほぼ全画素が一致）だけを許す
      if (badRatio > 0.0005 || maxD > 24) {
        console.warn(`[VERMILION] 並列描画の結果がメインと一致しないため使いません（frame ${i}: 差のある画素 ${(badRatio * 100).toFixed(3)}%, 最大差 ${maxD}）`);
        dispose();
        return skip(`ワーカーの描画結果がメインと一致しない（差のある画素 ${(badRatio * 100).toFixed(2)}%・最大差 ${maxD}）`);
      }
    }
  } catch (err) {
    console.warn('[VERMILION] 並列描画の確認に失敗（従来どおり描きます）:', err);
    dispose();
    return skip(`並列描画の確認に失敗：${err?.message || err}`);
  }

  return {
    workers: workers.length,
    getFrame,
    get failed() {
      return Boolean(failed);
    },
    get failReason() {
      return failReason;
    },
    dispose() {
      results.forEach((s) => {
        if (s.bmp) {
          try {
            s.bmp.close();
          } catch (_) {}
        }
      });
      results.clear();
      dispose();
    },
  };
}
