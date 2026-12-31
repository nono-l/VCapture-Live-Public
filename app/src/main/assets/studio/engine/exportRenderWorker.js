/**
 * v6.18.15: 動画書き出しのフレームを並列で描くワーカー（exportParallel.js から起動）。
 * メインスレッドと同じ renderer.js の renderStageFrame で描き、ImageBitmap にして返す。
 */
import { createExportRenderSession, renderStageFrame, setStageSize } from './renderer.js?ver=8.4.2';

let st = null;
let canvas = null;
let ctx = null;

function rehydrateDeck(deck, keyedAssetIds) {
  const out = {};
  for (const [id, a] of Object.entries(deck || {})) {
    const asset = { ...a };
    // クロマキーを使う素材は、メインと同じ処理（キャッシュ付き）になるよう OffscreenCanvas に戻す
    if (keyedAssetIds.has(id)) {
      const toCanvas = (bmp) => {
        if (!bmp || typeof bmp.width !== 'number') return bmp;
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext('2d').drawImage(bmp, 0, 0);
        return c;
      };
      if (asset.canvas) asset.canvas = toCanvas(asset.canvas);
      if (Array.isArray(asset.frames)) asset.frames = asset.frames.map(toCanvas);
    }
    out[id] = asset;
  }
  return out;
}

self.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === 'init') {
    try {
      // v8.1.0: 論理ステージ寸法をこのレルムの renderer 状態へ反映する。
      if (m.stageWidth && m.stageHeight) {
        setStageSize({ width: m.stageWidth, height: m.stageHeight });
      }
      st = {
        clips: m.clips,
        exportSession: createExportRenderSession(m.clips),
        deckMap: rehydrateDeck(m.deck, new Set(m.keyedAssetIds || [])),
        width: m.width,
        height: m.height,
        mutedLanes: m.mutedLanes,
        soloLanes: m.soloLanes,
        soloGroupIds: m.soloGroupIds,
        bgConfig: m.bgConfig,
        bpm: m.bpm ?? null, // v8.1.6: beatMod 用
        beatOffset: m.beatOffset ?? null, // v8.1.6: beatMod 用
        effectSets: m.effectSets ?? null, // v8.1.7: エフェクトセット
      };
      canvas = new OffscreenCanvas(m.width, m.height);
      ctx = canvas.getContext('2d', { alpha: false });
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'initError', message: String(err?.message || err) });
    }
    return;
  }
  if (m.type === 'render') {
    try {
      renderStageFrame({
        ctx,
        width: st.width,
        height: st.height,
        currentTime: m.t,
        clips: st.clips,
        exportSession: st.exportSession,
        deckMap: st.deckMap,
        mutedLanes: st.mutedLanes,
        soloLanes: st.soloLanes,
        soloGroupIds: st.soloGroupIds,
        selectedClipId: null,
        snapGuides: null,
        showSafeZone: false,
        bgConfig: st.bgConfig,
        audioLevel: m.energy,
        vocalAudioLevel: m.vocal,
        bpm: st.bpm, // v8.1.6: beatMod 用
        beatOffset: st.beatOffset, // v8.1.6: beatMod 用
        effectSets: st.effectSets, // v8.1.7: エフェクトセット
        isExport: true,
      });
      const bmp = canvas.transferToImageBitmap();
      self.postMessage({ type: 'frame', i: m.i, bmp }, [bmp]);
    } catch (err) {
      self.postMessage({ type: 'error', i: m.i, message: String(err?.message || err) });
    }
  }
};
