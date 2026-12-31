/**
 * v8.3.0: プレビュー再生のなめらかさを測る（短縮リンクのベンチマーク用）。
 *
 * スタジオの再生と同じ描き方をする: 毎回の画面更新（requestAnimationFrame）で、いまの再生時刻のコマを
 * renderer.js の renderStageFrame に描かせる。重いときに影を「軽量」へ落とす自動調整（appSettings.js）も同じ物を使う。
 * 違い: 端末どうしで比べられるよう、描く大きさは表示サイズに合わせず作品の原寸に固定し、音は鳴らさない。
 * 編集画面のほかの部品（タイムラインなど）の重さは入らない。
 */
import { getStageSize, renderStageFrame } from './renderer.js?ver=8.4.2';
import { getAudioEnergyAtTime } from './audio.js?ver=8.4.2';
import { previewSettings, resetShadowAuto, resolvePreviewShadow, reportPreviewFrameMs } from './appSettings.js?ver=8.4.2';

const WARMUP_SEC = 1; // 最初の1秒は画像の準備などで乱れるので数えない

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
const abortError = () => new DOMException('中止', 'AbortError');

/** 何も描かないときの画面の更新間隔から、画面の更新回数（Hz）を求める */
async function measureRefreshHz(signal) {
  const gaps = [];
  let prev = await nextFrame();
  const t0 = performance.now();
  while (gaps.length < 45 && performance.now() - t0 < 2000) {
    if (signal?.aborted) throw abortError();
    const now = await nextFrame();
    gaps.push(now - prev);
    prev = now;
  }
  gaps.sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)] || 16.7;
  return Math.max(1, Math.round(1000 / mid));
}

/**
 * @returns {Promise<{fps,hz,lowFps,droppedPct,frames,sec,drawMs,shadowLite,width,height}>}
 *   画面が隠れたら { hidden: true } で例外（呼び出し側が測り直す）
 */
export async function measurePreview({ canvas, project, deckMap, start, length, signal, onProgress }) {
  // この画面の間だけ、スタジオの既定の設定で描く。保存済みの設定（localStorage）は書き換えない
  previewSettings.fpsCap = 'auto';
  previewSettings.resolution = 'full';
  previewSettings.shadow = 'full';
  previewSettings.shadowAuto = true;
  resetShadowAuto();

  const { width, height } = getStageSize();
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const { audioData, clips } = project;
  const hz = await measureRefreshHz(signal);

  let hidden = document.visibilityState !== 'visible';
  const onVis = () => {
    if (document.visibilityState !== 'visible') hidden = true;
  };
  document.addEventListener('visibilitychange', onVis);
  try {
    const stamps = []; // 描いたコマの時刻（ならし運転の後）
    let drawMs = 0;
    let shadowLite = false;
    const draw = (t, quality) => {
      const d0 = performance.now();
      renderStageFrame({
        ctx,
        width,
        height,
        shadowQuality: quality,
        currentTime: t,
        clips,
        deckMap,
        mutedLanes: project.mutedLanes,
        soloLanes: project.soloLanes,
        soloGroupIds: null,
        selectedClipId: null,
        snapGuides: null,
        showSafeZone: false,
        bgConfig: project.bgConfig,
        audioLevel: getAudioEnergyAtTime(audioData, t),
        vocalAudioLevel: null,
        bpm: project.bpm,
        beatOffset: project.beatOffset,
        effectSets: project.effectSets,
        isExport: false,
      });
      return performance.now() - d0;
    };
    // 最初の1コマは素材の準備でとても重いことがあるので、時計を動かす前に描いておく
    draw(start, 'full');
    await nextFrame();
    const t0 = await nextFrame();
    let now = t0;
    for (;;) {
      if (signal?.aborted) throw abortError();
      if (hidden) throw Object.assign(new Error('hidden'), { hidden: true });
      const el = Math.max(0, (now - t0) / 1000);
      const counting = el >= WARMUP_SEC;
      if (counting) stamps.push(now);
      // とても遅い端末でも、少なくとも2コマ分の間隔は測る
      if (el >= WARMUP_SEC + length && stamps.length >= 3) break;
      const t = start + (el % length);
      const quality = resolvePreviewShadow(true);
      if (quality === 'lite') shadowLite = true;
      const ms = draw(t, quality);
      reportPreviewFrameMs(t, ms, true);
      if (counting) drawMs += ms;
      onProgress?.(Math.min(1, el / (WARMUP_SEC + length)));
      now = await nextFrame();
    }
    const frames = Math.max(0, stamps.length - 1);
    const sec = Math.max(0.001, (stamps[stamps.length - 1] - stamps[0]) / 1000);
    const fps = frames / sec;
    const gaps = stamps.slice(1).map((v, i) => v - stamps[i]).sort((a, b) => b - a);
    // 遅い所: 間隔の長いほうから数えて、合計時間の5%にあたる所の間隔
    let acc = 0;
    let slow = gaps[0] || 1000 / hz;
    for (const g of gaps) {
      acc += g;
      slow = g;
      if (acc >= sec * 1000 * 0.05) break;
    }
    return {
      fps: Number(fps.toFixed(1)),
      hz,
      lowFps: Number(Math.min(fps, 1000 / slow).toFixed(1)),
      droppedPct: Math.max(0, Math.round((1 - fps / hz) * 100)),
      frames,
      sec: Number(sec.toFixed(2)),
      drawMs: Number((drawMs / Math.max(1, frames)).toFixed(1)),
      shadowLite,
      width,
      height,
    };
  } finally {
    document.removeEventListener('visibilitychange', onVis);
    resetShadowAuto();
  }
}
