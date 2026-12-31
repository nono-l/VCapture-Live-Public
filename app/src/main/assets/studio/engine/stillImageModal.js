/**
 * stillImageModal.js — 静止画（サムネイル／壁紙）作成ビュー。
 *
 * v6.20.36: 動画の画面作りと同じ流儀（素材をレイヤーで配置・変形）で
 * 静止画を組み立て、任意解像度で PNG / JPEG 書き出しする専用ビュー。
 * データは stillsModel.js の `stills`（project.json のトップレベルに
 * 保存され、オートセーブにも含まれる）。タイムラインには載らない。
 *
 * メモリ安全:
 * - プレビューは表示倍率でのみ描く（実解像度キャンバスは保持しない）。
 * - 実解像度の描画は書き出しの瞬間に1枚だけ作り、終わったら破棄する。
 *   書き出し時のみ、参照素材の sourceBlob を原寸デコードして使う
 *   （デッキ取り込み時に 1280px へ縮小された canvas より高精細になる）。
 *   デコードした ImageBitmap は書き出し直後に全て close する。
 * v6.20.37: 監査で確定した不具合の修正。①早期リターンの後ろにあった
 * hooks（pickerAssets / pickerWindow effect）を前へ移し、モーダルを
 * 閉じても hooks 数が変わらないようにした（閉じると React が例外を
 * 投げて白画面になる問題）。②ドラッグ・連続入力（数値/文字/色/名前）
 * はモーダル内ドラフトに留め、pointerup / blur / Enter / 入力停止
 * （デバウンス）で1回だけ親へコミットする（pointermove ごとにアプリ
 * 全体が再描画される問題）。③素材ピッカーから音声素材を除外し、
 * スクロール窓の移動に rAF 絞り＋ヒステリシスを入れた。④読み込み中
 * （playbackBlocked）は書き出しを保留し、書き出しでは描画直後に
 * ImageBitmap を閉じてから toBlob する。
 *
 * - 素材ピッカーは padGridWindow.js の窓方式グリッド（プレースホルダ
 *   セル＋表示窓だけ実カード）で、大量素材でも開くのが重くならない。
 * v7.0.19: 文字レイヤーのプロパティに「幅で自動折り返し」「収まるよう
 * 自動縮小」の切り替えを追加した（モデルは stillsModel の wrap /
 * autoFit、新規作成時は両方ON。静止画の複製ボタンは v6.20.36 から
 * 既にあるもので、本体は duplicateStill（stillsModel）のまま）。
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import {
  STILL_SIZE_PRESETS,
  STILL_MIN_SIZE,
  STILL_MAX_SIZE,
  normalizeStills,
  createStill,
  createStillId,
  createImageLayer,
  createFrameLayer,
  createTextLayer,
  createShapeLayer,
  addStillLayer,
  updateStillLayer,
  removeStillLayer,
  duplicateStillLayer,
  moveStillLayerOrder,
  updateStill,
  duplicateStill,
  removeStill,
  resizeStill,
  layerCorners,
  layerRotateHandle,
  hitTestLayers,
  resizeLayerByCorner,
  rotationFromPointer,
  stillExportSize,
  stillPreviewScale,
} from './stillsModel.js?ver=8.4.2';
import { drawStill } from './stillsRender.js?ver=8.4.2';
import { getDeckItemCanvas, isTextCardItem, TEXT_CARD_WIDTH, TEXT_CARD_HEIGHT } from './audio.js?ver=8.4.2';
import {
  padGridInitialWindow,
  padGridWindowForVisible,
  padGridWindowNeedsShift,
  padGridIndexMounted,
} from './padGridWindow.js?ver=8.4.2';
import { guardDelete, DeleteModeSwitch } from './deleteGuard.js?ver=8.4.2';

const html = htm.bind(React.createElement);

const LAYER_TYPE_LABELS = { image: '画像', frame: 'コマ枠', text: '文字', shape: '図形' };

// ---------------------------------------------------------------------------
// 小さな入力部品（数値は編集中の文字列を保持し、確定値と喧嘩しない）
// ---------------------------------------------------------------------------

function NumField({ label, value, onCommit, step = 1, min, max, className = '' }) {
  const [draft, setDraft] = useState(null);
  const shown = draft !== null ? draft : String(Math.round((Number(value) || 0) * 100) / 100);
  return html`
    <label className=${`flex items-center gap-1 text-[11px] text-zinc-300 ${className}`}>
      <span className="shrink-0 w-7 text-zinc-400">${label}</span>
      <input
        type="number"
        value=${shown}
        step=${step}
        onChange=${(e) => {
          setDraft(e.target.value);
          const n = parseFloat(e.target.value);
          if (Number.isFinite(n)) {
            let v = n;
            if (min !== undefined) v = Math.max(min, v);
            if (max !== undefined) v = Math.min(max, v);
            onCommit(v);
          }
        }}
        onBlur=${() => setDraft(null)}
        className="w-full min-w-0 bg-zinc-800 border border-zinc-700 rounded px-1 py-0.5 text-zinc-100"
      />
    </label>
  `;
}

function ColorField({ label, value, onCommit, onCommitNow, nullable = false }) {
  const isNull = value === null || value === undefined || value === '';
  return html`
    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
      <span className="shrink-0 w-7 text-zinc-400">${label}</span>
      <input
        type="color"
        value=${isNull ? '#000000' : value}
        disabled=${isNull}
        onChange=${(e) => onCommit(e.target.value)}
        className="w-8 h-6 bg-zinc-800 border border-zinc-700 rounded disabled:opacity-30"
      />
      ${nullable &&
      html`<label className="flex items-center gap-0.5 text-zinc-400">
        <input
          type="checkbox"
          checked=${isNull}
          onChange=${(e) => (onCommitNow || onCommit)(e.target.checked ? null : '#ffffff')}
        />なし
      </label>`}
    </label>
  `;
}

// ---------------------------------------------------------------------------
// 本体
// ---------------------------------------------------------------------------

export function StillImageModal({
  isOpen,
  onClose,
  deck = [],
  stills = [],
  onStillsChange,
  loadBlocked = false,
  onLoadBlockedAttempt,
}) {
  const safeStills = useMemo(() => normalizeStills(stills), [stills]);
  const [selectedStillId, setSelectedStillId] = useState(null);
  const [selectedLayerId, setSelectedLayerId] = useState(null);
  const [picker, setPicker] = useState(null); // { mode, layerId }
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerWindow, setPickerWindow] = useState({ start: 0, end: 0 });
  const [customW, setCustomW] = useState('');
  const [customH, setCustomH] = useState('');
  const [keepAspect, setKeepAspect] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  // v6.20.37: continuous edits (drag / typing / color) live in this
  // modal-local draft and reach the app root only once, on
  // pointerup / blur / Enter / debounce-settle. Committing per
  // pointermove re-rendered the whole app (unvirtualized timeline +
  // deck pads) on every move event.
  const [draftStills, setDraftStills] = useState(null);
  const [notice, setNotice] = useState('');
  const [wrapSize, setWrapSize] = useState({ w: 640, h: 420 });

  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const pickerScrollRef = useRef(null);
  const dragRef = useRef(null);
  const thumbImgCacheRef = useRef(new Map());
  const draftRef = useRef(null);
  const draftBaseRef = useRef(null);
  const draftTimerRef = useRef(null);
  const onStillsChangeRef = useRef(onStillsChange);
  const pickerScrollRafRef = useRef(null);

  useEffect(() => {
    onStillsChangeRef.current = onStillsChange;
  });

  const clearDraftTimer = () => {
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  };
  // Commit a pending draft to the root exactly once. Refs only, so it
  // is safe from unmount / close handlers with stale closures.
  const flushDraft = useCallback(() => {
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    const next = draftRef.current;
    if (!next) return;
    draftRef.current = null;
    draftBaseRef.current = null;
    setDraftStills(null);
    if (onStillsChangeRef.current) onStillsChangeRef.current(next);
  }, []);
  // Closing (by any path) or unmounting must not lose the last edit.
  useEffect(() => {
    if (!isOpen) flushDraft();
  }, [isOpen, flushDraft]);
  useEffect(
    () => () => {
      flushDraft();
      if (pickerScrollRafRef.current) cancelAnimationFrame(pickerScrollRafRef.current);
    },
    [flushDraft]
  );
  // If stills are replaced from outside while a draft is pending
  // (project load / patch apply), the draft's base is gone: drop the
  // draft instead of overwriting the external change. Our own
  // commits clear the draft before calling onStillsChange, so the
  // echo never trips this.
  useEffect(() => {
    if (draftRef.current && draftBaseRef.current && safeStills !== draftBaseRef.current) {
      clearDraftTimer();
      draftRef.current = null;
      draftBaseRef.current = null;
      setDraftStills(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeStills]);

  const viewStills = draftStills ?? safeStills;
  const still = useMemo(
    () => viewStills.find((s) => s.id === selectedStillId) || viewStills[0] || null,
    [viewStills, selectedStillId]
  );
  const deckMap = useMemo(() => {
    const map = new Map();
    (deck || []).forEach((a) => map.set(a.id, a));
    return map;
  }, [deck]);
  const selectedLayer = still?.layers.find((l) => l.id === selectedLayerId) || null;

  // 開いたら先頭の静止画を選ぶ
  useEffect(() => {
    if (isOpen && viewStills.length > 0 && !viewStills.some((s) => s.id === selectedStillId)) {
      setSelectedStillId(viewStills[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, viewStills.length]);

  useEffect(() => {
    if (still) {
      setCustomW(String(still.width));
      setCustomH(String(still.height));
    }
  }, [still?.id]);

  // プレビュー領域の大きさを測る
  useEffect(() => {
    if (!isOpen || !wrapRef.current) return undefined;
    const el = wrapRef.current;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setWrapSize({ w: Math.max(120, r.width - 16), h: Math.max(120, r.height - 16) });
    };
    measure();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    } else {
      window.addEventListener('resize', measure);
    }
    return () => {
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', measure);
    };
  }, [isOpen]);

  const scale = still ? stillPreviewScale(still, wrapSize.w, wrapSize.h) : 1;

  const resolveDrawable = useCallback(
    (assetId) => {
      if (!assetId) return null;
      const asset = deckMap.get(assetId);
      if (!asset) return { source: null, width: 0, height: 0, label: '素材が見つかりません' };
      const canvas = getDeckItemCanvas(asset); // v8.1.12: 文字素材はここで描き起こす
      if (canvas) {
        return { source: canvas, width: canvas.width, height: canvas.height, label: asset.name };
      }
      if (asset.thumbUrl) {
        let img = thumbImgCacheRef.current.get(assetId);
        if (!img) {
          img = new Image();
          img.src = asset.thumbUrl;
          img.onload = () => drawPreview();
          thumbImgCacheRef.current.set(assetId, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          return { source: img, width: img.naturalWidth, height: img.naturalHeight, label: asset.name };
        }
        return { source: null, width: 0, height: 0, label: asset.name };
      }
      return { source: null, width: 0, height: 0, label: asset.name };
    },
    // drawPreview は下で定義するが、ref 経由の再描画で足りるため依存に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deckMap]
  );

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !still) return;
    const w = Math.max(1, Math.round(still.width * scale));
    const h = Math.max(1, Math.round(still.height * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawStill(ctx, still, resolveDrawable);
    // 選択レイヤーの枠とハンドル（デバイスピクセルで描く）
    if (selectedLayer) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const corners = layerCorners(selectedLayer).map((p) => ({ x: p.x * scale, y: p.y * scale }));
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      const rh = layerRotateHandle(selectedLayer, 26 / scale);
      const rhPx = { x: rh.x * scale, y: rh.y * scale };
      const topMid = {
        x: (corners[0].x + corners[1].x) / 2,
        y: (corners[0].y + corners[1].y) / 2,
      };
      ctx.strokeStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(topMid.x, topMid.y);
      ctx.lineTo(rhPx.x, rhPx.y);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#f43f5e';
      for (const p of corners) {
        ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
        ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
      }
      ctx.beginPath();
      ctx.arc(rhPx.x, rhPx.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [still, scale, resolveDrawable, selectedLayer]);

  useEffect(() => {
    if (isOpen) drawPreview();
  }, [isOpen, drawPreview]);

  // v6.20.37: ALL hooks must stay above the `if (!isOpen)` early
  // return below. pickerAssets / the pickerWindow effect used to sit
  // after it, so closing the modal dropped the hook count and React
  // threw (no ErrorBoundary -> white screen).
  const pickerAssets = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return (deck || []).filter((a) => {
      if (!a || a.isVideo) return false;
      // v6.20.37: audio assets carry a card thumbUrl (lazy SE assets
      // included), so the canvas/thumbUrl test alone let ~1098 SE
      // cards flood the picker. Exclude audio explicitly.
      if (a.isAudio || a.mediaType === 'audio') return false;
      if (!a.canvas && !a.thumbUrl) return false; // 未展開の素材は静止画に使えない
      if (q && !String(a.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [deck, pickerQuery]);

  useEffect(() => {
    setPickerWindow(padGridInitialWindow(pickerAssets.length));
  }, [pickerAssets.length]);

  if (!isOpen) return null;

  // -------------------------------------------------------------------------
  // 静止画 CRUD
  // -------------------------------------------------------------------------

  // Discrete actions commit to the root immediately (and absorb any
  // pending draft, since `next` is computed from viewStills).
  const commit = (next) => {
    clearDraftTimer();
    draftRef.current = null;
    draftBaseRef.current = null;
    setDraftStills(null);
    if (onStillsChange) onStillsChange(next);
  };
  // Continuous edits stay local; debounce-settle commits once.
  // Drags pass debounce:false and flush on pointerup instead, so a
  // whole drag is exactly one root commit however long it lasts.
  const commitDraft = (next, { debounce = true } = {}) => {
    if (!draftRef.current) draftBaseRef.current = safeStills;
    draftRef.current = next;
    setDraftStills(next);
    clearDraftTimer();
    if (debounce) {
      draftTimerRef.current = setTimeout(() => {
        draftTimerRef.current = null;
        flushDraft();
      }, 600);
    }
  };
  const handleClose = () => {
    flushDraft();
    if (onClose) onClose();
  };

  const handleAddStill = () => {
    const s = createStill({});
    commit([...viewStills, s]);
    setSelectedStillId(s.id);
    setSelectedLayerId(null);
  };

  const handleDuplicateStill = () => {
    if (!still) return;
    const { stills: next, newStillId } = duplicateStill(viewStills, still.id);
    commit(next);
    setSelectedStillId(newStillId);
    setSelectedLayerId(null);
  };

  const handleRemoveStill = () => {
    if (!still) return;
    const next = removeStill(viewStills, still.id);
    commit(next);
    setSelectedStillId(next[0]?.id || null);
    setSelectedLayerId(null);
  };

  const applySize = (w, h) => {
    if (!still) return;
    const next = resizeStill(still, w, h);
    if (next) commit(viewStills.map((s) => (s.id === still.id ? next : s)));
  };

  // -------------------------------------------------------------------------
  // レイヤー操作
  // -------------------------------------------------------------------------

  const patchLayer = (layerId, patch) => {
    if (!still) return;
    commit(updateStillLayer(viewStills, still.id, layerId, patch));
  };
  const patchLayerDraft = (layerId, patch, opts) => {
    if (!still) return;
    commitDraft(updateStillLayer(viewStills, still.id, layerId, patch), opts);
  };
  const patchStillNow = (patch) => {
    if (!still) return;
    commit(updateStill(viewStills, still.id, patch));
  };
  const patchStillDraft = (patch) => {
    if (!still) return;
    commitDraft(updateStill(viewStills, still.id, patch));
  };

  const openPicker = (mode, layerId = null) => {
    setPicker({ mode, layerId });
    setPickerQuery('');
    setPickerWindow(padGridInitialWindow(pickerAssets.length));
  };

  const handlePickAsset = (asset) => {
    if (!still || !picker) return;
    if (picker.mode === 'image-add') {
      const layer = createImageLayer(
        still,
        asset,
        asset.canvas?.width || (isTextCardItem(asset) ? TEXT_CARD_WIDTH : 0),
        asset.canvas?.height || (isTextCardItem(asset) ? TEXT_CARD_HEIGHT : 0)
      );
      commit(addStillLayer(viewStills, still.id, layer));
      setSelectedLayerId(layer.id);
    } else if (picker.mode === 'image-replace' && picker.layerId) {
      patchLayer(picker.layerId, { assetId: asset.id, name: asset.name || '' });
    } else if (picker.mode === 'frame-child' && picker.layerId) {
      patchLayer(picker.layerId, { childAssetId: asset.id });
    } else if (picker.mode === 'background') {
      commit(
        updateStill(viewStills, still.id, {
          background: { ...still.background, type: 'image', assetId: asset.id },
        })
      );
    }
    setPicker(null);
  };

  const handleAddLayer = (kind) => {
    if (!still) return;
    let layer = null;
    if (kind === 'frame') layer = createFrameLayer(still);
    else if (kind === 'text') layer = createTextLayer(still);
    else if (kind === 'rect') layer = createShapeLayer(still, 'rect');
    else if (kind === 'ellipse') layer = createShapeLayer(still, 'ellipse');
    if (!layer) return;
    commit(addStillLayer(viewStills, still.id, layer));
    setSelectedLayerId(layer.id);
  };

  // -------------------------------------------------------------------------
  // キャンバス上のドラッグ操作
  // -------------------------------------------------------------------------

  const canvasPos = (e) => {
    const canvas = canvasRef.current;
    if (!canvas || !still) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * still.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * still.height,
    };
  };

  const handlePointerDown = (e) => {
    if (!still) return;
    const pos = canvasPos(e);
    const tol = 16 / scale;
    if (selectedLayer) {
      const rh = layerRotateHandle(selectedLayer, 26 / scale);
      if (Math.hypot(pos.x - rh.x, pos.y - rh.y) <= tol) {
        dragRef.current = { mode: 'rotate', layerId: selectedLayer.id, orig: { ...selectedLayer } };
        canvasRef.current?.setPointerCapture?.(e.pointerId);
        return;
      }
      const corners = layerCorners(selectedLayer);
      for (let i = 0; i < 4; i++) {
        if (Math.hypot(pos.x - corners[i].x, pos.y - corners[i].y) <= tol) {
          dragRef.current = { mode: 'resize', layerId: selectedLayer.id, orig: { ...selectedLayer }, corner: i };
          canvasRef.current?.setPointerCapture?.(e.pointerId);
          return;
        }
      }
    }
    const hit = hitTestLayers(still.layers, pos.x, pos.y);
    if (hit) {
      setSelectedLayerId(hit.id);
      dragRef.current = {
        mode: 'move',
        layerId: hit.id,
        orig: { ...hit },
        startX: pos.x,
        startY: pos.y,
      };
      canvasRef.current?.setPointerCapture?.(e.pointerId);
    } else {
      setSelectedLayerId(null);
    }
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || !still) return;
    const pos = canvasPos(e);
    // v6.20.37: preview from the local draft; root commit on pointerup.
    if (drag.mode === 'move') {
      patchLayerDraft(
        drag.layerId,
        {
          x: drag.orig.x + (pos.x - drag.startX),
          y: drag.orig.y + (pos.y - drag.startY),
        },
        { debounce: false }
      );
    } else if (drag.mode === 'resize') {
      const next = resizeLayerByCorner(drag.orig, drag.corner, pos.x, pos.y, {
        keepAspect: keepAspect || e.shiftKey,
      });
      patchLayerDraft(
        drag.layerId,
        { x: next.x, y: next.y, width: next.width, height: next.height },
        { debounce: false }
      );
    } else if (drag.mode === 'rotate') {
      patchLayerDraft(
        drag.layerId,
        { rotation: rotationFromPointer(drag.orig, pos.x, pos.y, e.shiftKey ? 15 : 0) },
        { debounce: false }
      );
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    flushDraft();
  };

  // -------------------------------------------------------------------------
  // 書き出し（実解像度はこの瞬間だけ・1枚だけ）
  // -------------------------------------------------------------------------

  const handleExport = async (format) => {
    if (!still || exportBusy) return;
    // v6.20.37: full-res decode + up-to-4096x4096 canvas must not run
    // while a load / restore is still settling (same window the
    // v6.20.35 playback guard covers).
    if (loadBlocked) {
      if (onLoadBlockedAttempt) onLoadBlockedAttempt();
      setNotice('読み込み中は書き出しできません');
      return;
    }
    flushDraft();
    setExportBusy(true);
    setNotice('');
    const bitmaps = [];
    try {
      const { width, height } = stillExportSize(still);
      // 参照素材を集め、sourceBlob があれば原寸デコード（書き出し専用）
      const wanted = new Set();
      if (still.background?.type === 'image' && still.background.assetId) wanted.add(still.background.assetId);
      for (const l of still.layers) {
        if (l.type === 'image' && l.assetId) wanted.add(l.assetId);
        if (l.type === 'frame' && l.childAssetId) wanted.add(l.childAssetId);
      }
      const fullRes = new Map();
      for (const assetId of wanted) {
        const asset = deckMap.get(assetId);
        if (asset?.sourceBlob && typeof createImageBitmap === 'function') {
          try {
            const bmp = await createImageBitmap(asset.sourceBlob);
            bitmaps.push(bmp);
            fullRes.set(assetId, { source: bmp, width: bmp.width, height: bmp.height, label: asset.name });
          } catch (_) {
            // デコードできなければ通常の解決へフォールバック
          }
        }
      }
      const resolve = (assetId) => fullRes.get(assetId) || resolveDrawable(assetId);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('描画用キャンバスを作成できませんでした');
      drawStill(ctx, still, resolve);
      // v6.20.37: release the full-res bitmaps as soon as they are
      // drawn; holding them through toBlob kept every referenced
      // image decoded alongside the export canvas.
      bitmaps.forEach((b) => {
        try {
          b.close();
        } catch (_) {}
      });
      bitmaps.length = 0;
      const blob = await new Promise((res) =>
        canvas.toBlob(res, format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92)
      );
      if (!blob) throw new Error('画像の生成に失敗しました');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(still.name || 'thumbnail').replace(/[\\/:*?"<>|]/g, '_')}.${format === 'jpeg' ? 'jpg' : 'png'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNotice(`書き出しました（${width}×${height}）`);
    } catch (err) {
      setNotice(`書き出しに失敗しました: ${err?.message || err}`);
    } finally {
      bitmaps.forEach((b) => {
        try {
          b.close();
        } catch (_) {}
      });
      setExportBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // 素材ピッカーの窓方式グリッド
  // -------------------------------------------------------------------------

  const handlePickerScroll = () => {
    // v6.20.37: rAF-throttle scroll handling and only shift the
    // mounted window when the visible range nears an edge
    // (padGridWindowNeedsShift hysteresis, same as the deck grid),
    // instead of re-windowing on every scroll event.
    if (pickerScrollRafRef.current) return;
    pickerScrollRafRef.current = requestAnimationFrame(() => {
      pickerScrollRafRef.current = null;
      const el = pickerScrollRef.current;
      if (!el) return;
      const cols = 4;
      const cell = el.clientWidth / cols;
      if (!cell) return;
      const firstRow = Math.floor(el.scrollTop / cell);
      const lastRow = Math.ceil((el.scrollTop + el.clientHeight) / cell);
      const firstVisible = firstRow * cols;
      const lastVisible = lastRow * cols - 1;
      const win = padGridWindowForVisible({
        total: pickerAssets.length,
        firstVisible,
        lastVisible,
      });
      setPickerWindow((prev) =>
        padGridWindowNeedsShift(prev, firstVisible, lastVisible, pickerAssets.length) ? win : prev
      );
    });
  };

  const pickerTitle =
    picker?.mode === 'image-replace'
      ? '素材を変更'
      : picker?.mode === 'frame-child'
        ? 'コマ枠に入れる画像'
        : picker?.mode === 'background'
          ? '背景の画像'
          : '画像レイヤーの素材';

  // -------------------------------------------------------------------------
  // 描画
  // -------------------------------------------------------------------------

  const btnCls =
    'px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600/60 text-[11px] font-semibold text-zinc-100 disabled:opacity-40';
  const accentBtnCls =
    'px-2 py-1 rounded bg-rose-700 hover:bg-rose-600 border border-rose-400/60 text-[11px] font-bold text-white disabled:opacity-40';

  return html`
    <div
      className="fixed inset-0 z-[90] bg-zinc-950/[0.98] flex flex-col text-zinc-100"
      onBlur=${() => flushDraft()}
      onKeyDown=${(e) => {
        if (e.key === 'Enter' && e.target?.tagName === 'INPUT') flushDraft();
      }}
    >
      <!-- ヘッダー -->
      <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800 shrink-0">
        <span className="text-sm font-bold">🖼 サムネイル作成</span>
        <span className="text-[11px] text-zinc-400">${`静止画 ${viewStills.length}件`}</span>
        <div className="ml-auto flex items-center gap-2">
          <${DeleteModeSwitch} />
          <button type="button" onClick=${handleClose} className=${btnCls}>閉じる</button>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <!-- 左: 静止画リスト / サイズ / 背景 -->
        <div className="lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800 overflow-y-auto max-lg:max-h-52 p-2 space-y-3">
          <div>
            <div className="flex items-center gap-1 mb-1">
              <span className="text-xs font-bold">静止画</span>
              <button type="button" onClick=${handleAddStill} className=${`${accentBtnCls} ml-auto`}>
                ＋ 新規
              </button>
              <button type="button" onClick=${handleDuplicateStill} disabled=${!still} className=${btnCls}>
                複製
              </button>
              <button
                type="button"
                data-del-guard="1"
                onClick=${guardDelete(handleRemoveStill)}
                disabled=${!still}
                className=${btnCls}
              >
                削除
              </button>
            </div>
            <div className="space-y-1">
              ${viewStills.map(
                (s) => html`
                  <button
                    key=${s.id}
                    type="button"
                    onClick=${() => {
                      setSelectedStillId(s.id);
                      setSelectedLayerId(null);
                    }}
                    className=${`w-full text-left px-2 py-1.5 rounded border text-[11px] ${
                      still?.id === s.id
                        ? 'bg-rose-950/70 border-rose-500/70 text-rose-100'
                        : 'bg-zinc-900 border-zinc-700/60 text-zinc-300'
                    }`}
                  >
                    <span className="font-semibold block truncate">${s.name}</span>
                    <span className="text-zinc-400">${`${s.width}×${s.height} / レイヤー${s.layers.length}件`}</span>
                  </button>
                `
              )}
              ${viewStills.length === 0 &&
              html`<p className="text-[11px] text-zinc-500">まだ静止画がありません。「＋ 新規」から作れます。</p>`}
            </div>
            ${still &&
            html`
              <label className="flex items-center gap-1 mt-2 text-[11px] text-zinc-300">
                <span className="shrink-0 text-zinc-400">名前</span>
                <input
                  type="text"
                  value=${still.name}
                  onChange=${(e) => patchStillDraft({ name: e.target.value })}
                  className="w-full min-w-0 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-zinc-100"
                />
              </label>
            `}
          </div>

          ${still &&
          html`
            <div>
              <div className="text-xs font-bold mb-1">キャンバスサイズ</div>
              <div className="grid grid-cols-2 gap-1">
                ${STILL_SIZE_PRESETS.map(
                  (p) => html`
                    <button
                      key=${p.id}
                      type="button"
                      onClick=${() => applySize(p.width, p.height)}
                      className=${`px-1.5 py-1 rounded border text-[10px] text-left ${
                        still.width === p.width && still.height === p.height
                          ? 'bg-rose-950/70 border-rose-500/70 text-rose-100'
                          : 'bg-zinc-900 border-zinc-700/60 text-zinc-300'
                      }`}
                    >
                      <span className="font-semibold block">${p.label}</span>
                      <span className="text-zinc-400">${`${p.width}×${p.height}`}</span>
                    </button>
                  `
                )}
              </div>
              <div className="flex items-center gap-1 mt-1.5">
                <input
                  type="number"
                  value=${customW}
                  min=${STILL_MIN_SIZE}
                  max=${STILL_MAX_SIZE}
                  onChange=${(e) => setCustomW(e.target.value)}
                  className="w-full min-w-0 bg-zinc-800 border border-zinc-700 rounded px-1 py-1 text-[11px]"
                />
                <span className="text-zinc-500">×</span>
                <input
                  type="number"
                  value=${customH}
                  min=${STILL_MIN_SIZE}
                  max=${STILL_MAX_SIZE}
                  onChange=${(e) => setCustomH(e.target.value)}
                  className="w-full min-w-0 bg-zinc-800 border border-zinc-700 rounded px-1 py-1 text-[11px]"
                />
                <button
                  type="button"
                  onClick=${() => applySize(parseInt(customW, 10), parseInt(customH, 10))}
                  className=${btnCls}
                >
                  適用
                </button>
              </div>
              <p className="text-[10px] text-zinc-500 mt-1">
                ${`サイズ変更ではレイヤーは比率で追従します（${STILL_MIN_SIZE}〜${STILL_MAX_SIZE}px）。`}
              </p>
            </div>

            <div>
              <div className="text-xs font-bold mb-1">背景</div>
              <div className="space-y-1.5">
                <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                  <span className="shrink-0 w-10 text-zinc-400">種類</span>
                  <select
                    value=${still.background.type}
                    onChange=${(e) =>
                      patchStillNow({ background: { ...still.background, type: e.target.value } })}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded px-1 py-1"
                  >
                    <option value="color">単色</option>
                    <option value="gradient">グラデーション</option>
                    <option value="image">画像</option>
                  </select>
                </label>
                ${still.background.type !== 'image' &&
                html`<${ColorField}
                  label="色"
                  value=${still.background.color}
                  onCommit=${(v) => patchStillDraft({ background: { ...still.background, color: v } })}
                />`}
                ${still.background.type === 'gradient' &&
                html`
                  <${ColorField}
                    label="色2"
                    value=${still.background.color2}
                    onCommit=${(v) => patchStillDraft({ background: { ...still.background, color2: v } })}
                  />
                  <${NumField}
                    label="角度"
                    value=${still.background.angle}
                    min=${0}
                    max=${360}
                    onCommit=${(v) => patchStillDraft({ background: { ...still.background, angle: v } })}
                  />
                `}
                ${still.background.type === 'image' &&
                html`
                  <div className="flex items-center gap-1">
                    <button type="button" onClick=${() => openPicker('background')} className=${btnCls}>
                      画像を選ぶ
                    </button>
                    <span className="text-[10px] text-zinc-400 truncate">
                      ${still.background.assetId
                        ? deckMap.get(still.background.assetId)?.name || '（素材が見つかりません）'
                        : '未選択'}
                    </span>
                  </div>
                `}
              </div>
            </div>
          `}
        </div>

        <!-- 中央: プレビューキャンバス -->
        <div ref=${wrapRef} className="flex-1 min-h-[240px] flex items-center justify-center bg-zinc-900/60 overflow-hidden relative">
          ${still
            ? html`
                <canvas
                  ref=${canvasRef}
                  style=${{ width: `${Math.round(still.width * scale)}px`, height: `${Math.round(still.height * scale)}px`, touchAction: 'none' }}
                  className="shadow-2xl shadow-black/60 bg-zinc-800"
                  onPointerDown=${handlePointerDown}
                  onPointerMove=${handlePointerMove}
                  onPointerUp=${handlePointerUp}
                  onPointerCancel=${handlePointerUp}
                ></canvas>
              `
            : html`<p className="text-sm text-zinc-500">静止画がありません。「＋ 新規」から作成してください。</p>`}
        </div>

        <!-- 右: レイヤー / プロパティ / 書き出し -->
        <div className="lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-800 overflow-y-auto max-lg:max-h-72 p-2 space-y-3">
          ${still &&
          html`
            <div>
              <div className="text-xs font-bold mb-1">レイヤーを追加</div>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick=${() => openPicker('image-add')} className=${btnCls}>画像</button>
                <button type="button" onClick=${() => handleAddLayer('frame')} className=${btnCls}>コマ枠</button>
                <button type="button" onClick=${() => handleAddLayer('text')} className=${btnCls}>文字</button>
                <button type="button" onClick=${() => handleAddLayer('rect')} className=${btnCls}>図形（矩形）</button>
                <button type="button" onClick=${() => handleAddLayer('ellipse')} className=${btnCls}>図形（楕円）</button>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold mb-1">レイヤー（上が前面）</div>
              <div className="space-y-1">
                ${[...still.layers].reverse().map((layer) => {
                  const assetName =
                    layer.type === 'image'
                      ? deckMap.get(layer.assetId)?.name
                      : layer.type === 'frame'
                        ? deckMap.get(layer.childAssetId)?.name
                        : null;
                  const label =
                    layer.type === 'text'
                      ? String(layer.text || '').split('\n')[0] || '文字'
                      : assetName || layer.name || LAYER_TYPE_LABELS[layer.type];
                  return html`
                    <div
                      key=${layer.id}
                      className=${`flex items-center gap-1 px-1.5 py-1 rounded border text-[11px] ${
                        selectedLayerId === layer.id
                          ? 'bg-rose-950/70 border-rose-500/70'
                          : 'bg-zinc-900 border-zinc-700/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick=${() => setSelectedLayerId(layer.id)}
                        className="flex-1 min-w-0 text-left truncate"
                      >
                        <span className="text-zinc-400 mr-1">${LAYER_TYPE_LABELS[layer.type]}</span>${label}
                      </button>
                      <button
                        type="button"
                        title="表示/非表示"
                        onClick=${() => patchLayer(layer.id, { visible: layer.visible === false })}
                        className="px-1 text-zinc-300"
                      >
                        ${layer.visible === false ? '非表示' : '表示'}
                      </button>
                      <button
                        type="button"
                        title="前面へ"
                        onClick=${() => commit(moveStillLayerOrder(viewStills, still.id, layer.id, 1).stills)}
                        className="px-1 text-zinc-300"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        title="背面へ"
                        onClick=${() => commit(moveStillLayerOrder(viewStills, still.id, layer.id, -1).stills)}
                        className="px-1 text-zinc-300"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        title="複製"
                        onClick=${() => {
                          const r = duplicateStillLayer(viewStills, still.id, layer.id);
                          commit(r.stills);
                          if (r.newLayerId) setSelectedLayerId(r.newLayerId);
                        }}
                        className="px-1 text-zinc-300"
                      >
                        複製
                      </button>
                      <button
                        type="button"
                        data-del-guard="1"
                        title="削除"
                        onClick=${guardDelete(() => {
                          commit(removeStillLayer(viewStills, still.id, layer.id));
                          if (selectedLayerId === layer.id) setSelectedLayerId(null);
                        })}
                        className="px-1 text-rose-300"
                      >
                        削除
                      </button>
                    </div>
                  `;
                })}
                ${still.layers.length === 0 &&
                html`<p className="text-[11px] text-zinc-500">レイヤーがありません。上のボタンから追加できます。</p>`}
              </div>
            </div>

            ${selectedLayer &&
            html`
              <div>
                <div className="text-xs font-bold mb-1">
                  ${`プロパティ（${LAYER_TYPE_LABELS[selectedLayer.type]}）`}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <${NumField} label="X" value=${selectedLayer.x} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { x: v })} />
                  <${NumField} label="Y" value=${selectedLayer.y} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { y: v })} />
                  <${NumField} label="幅" value=${selectedLayer.width} min=${8} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { width: v })} />
                  <${NumField} label="高さ" value=${selectedLayer.height} min=${8} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { height: v })} />
                  <${NumField} label="回転" value=${selectedLayer.rotation} step=${1} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { rotation: v })} />
                  <${NumField}
                    label="透明"
                    value=${Math.round((1 - selectedLayer.opacity) * 100)}
                    min=${0}
                    max=${100}
                    onCommit=${(v) => patchLayerDraft(selectedLayer.id, { opacity: 1 - v / 100 })}
                  />
                </div>
                <label className="flex items-center gap-1 mt-1.5 text-[11px] text-zinc-300">
                  <input type="checkbox" checked=${keepAspect} onChange=${(e) => setKeepAspect(e.target.checked)} />
                  ハンドルの拡縮で縦横比を固定
                </label>

                ${selectedLayer.type === 'image' &&
                html`
                  <div className="mt-2 space-y-1.5">
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                      <span className="shrink-0 w-10 text-zinc-400">収め方</span>
                      <select
                        value=${selectedLayer.fit}
                        onChange=${(e) => patchLayer(selectedLayer.id, { fit: e.target.value })}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded px-1 py-1"
                      >
                        <option value="contain">全体表示</option>
                        <option value="cover">枠いっぱいに切り取り</option>
                        <option value="stretch">自由変形（引き伸ばし）</option>
                      </select>
                    </label>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick=${() => openPicker('image-replace', selectedLayer.id)} className=${btnCls}>
                        素材を変更
                      </button>
                      <span className="text-[10px] text-zinc-400 truncate">
                        ${deckMap.get(selectedLayer.assetId)?.name || '（素材が見つかりません）'}
                      </span>
                    </div>
                  </div>
                `}

                ${selectedLayer.type === 'frame' &&
                html`
                  <div className="mt-2 space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <${NumField} label="枠線" value=${selectedLayer.borderWidth} min=${0} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { borderWidth: v })} />
                    </div>
                    <${ColorField} label="枠色" value=${selectedLayer.borderColor} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { borderColor: v })} />
                    <${ColorField} label="塗り" value=${selectedLayer.fillColor} nullable=${true} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { fillColor: v })} onCommitNow=${(v) => patchLayer(selectedLayer.id, { fillColor: v })} />
                    <div className="flex items-center gap-1">
                      <button type="button" onClick=${() => openPicker('frame-child', selectedLayer.id)} className=${btnCls}>
                        ${selectedLayer.childAssetId ? '中の画像を変更' : '中に画像を入れる'}
                      </button>
                      ${selectedLayer.childAssetId &&
                      html`
                        <button
                          type="button"
                          onClick=${() => patchLayer(selectedLayer.id, { childAssetId: null })}
                          className=${btnCls}
                        >
                          画像を外す
                        </button>
                      `}
                    </div>
                    ${selectedLayer.childAssetId &&
                    html`
                      <div className="grid grid-cols-2 gap-1.5">
                        <${NumField} label="拡大" value=${selectedLayer.childScale} step=${0.05} min=${0.1} max=${10} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { childScale: v })} />
                        <${NumField} label="横位置" value=${selectedLayer.childPanX} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { childPanX: v })} />
                        <${NumField} label="縦位置" value=${selectedLayer.childPanY} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { childPanY: v })} />
                      </div>
                    `}
                  </div>
                `}

                ${selectedLayer.type === 'text' &&
                html`
                  <div className="mt-2 space-y-1.5">
                    <textarea
                      value=${selectedLayer.text}
                      rows=${3}
                      onChange=${(e) => patchLayerDraft(selectedLayer.id, { text: e.target.value })}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-[12px] text-zinc-100"
                    ></textarea>
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                      <span className="shrink-0 w-10 text-zinc-400">フォント</span>
                      <select
                        value=${selectedLayer.font}
                        onChange=${(e) => patchLayer(selectedLayer.id, { font: e.target.value })}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded px-1 py-1"
                      >
                        <option value="sans">ゴシック</option>
                        <option value="serif">明朝</option>
                        <option value="rounded">丸ゴシック</option>
                        <option value="mono">等幅</option>
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <${NumField} label="大きさ" value=${selectedLayer.fontSize} min=${4} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { fontSize: v })} />
                      <${NumField} label="太さ" value=${selectedLayer.fontWeight} step=${100} min=${100} max=${900} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { fontWeight: v })} />
                      <${NumField} label="行間" value=${selectedLayer.lineHeight} step=${0.05} min=${0.8} max=${3} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { lineHeight: v })} />
                      <${NumField} label="縁取り" value=${selectedLayer.strokeWidth} min=${0} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { strokeWidth: v })} />
                    </div>
                    <${ColorField} label="色" value=${selectedLayer.color} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { color: v })} />
                    <${ColorField} label="縁色" value=${selectedLayer.strokeColor} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { strokeColor: v })} />
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                      <span className="shrink-0 w-10 text-zinc-400">揃え</span>
                      <select
                        value=${selectedLayer.align}
                        onChange=${(e) => patchLayer(selectedLayer.id, { align: e.target.value })}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded px-1 py-1"
                      >
                        <option value="left">左揃え</option>
                        <option value="center">中央揃え</option>
                        <option value="right">右揃え</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked=${selectedLayer.wrap === true}
                        onChange=${(e) => patchLayer(selectedLayer.id, { wrap: e.target.checked })}
                      />
                      幅で自動折り返し
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked=${selectedLayer.autoFit === true}
                        onChange=${(e) => patchLayer(selectedLayer.id, { autoFit: e.target.checked })}
                      />
                      収まるよう自動縮小
                    </label>
                  </div>
                `}

                ${selectedLayer.type === 'shape' &&
                html`
                  <div className="mt-2 space-y-1.5">
                    <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                      <span className="shrink-0 w-10 text-zinc-400">形</span>
                      <select
                        value=${selectedLayer.shape}
                        onChange=${(e) => patchLayer(selectedLayer.id, { shape: e.target.value })}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded px-1 py-1"
                      >
                        <option value="rect">矩形</option>
                        <option value="ellipse">楕円</option>
                      </select>
                    </label>
                    <${ColorField} label="塗り" value=${selectedLayer.fillColor} nullable=${true} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { fillColor: v })} onCommitNow=${(v) => patchLayer(selectedLayer.id, { fillColor: v })} />
                    <div className="grid grid-cols-2 gap-1.5">
                      <${NumField} label="枠線" value=${selectedLayer.borderWidth} min=${0} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { borderWidth: v })} />
                    </div>
                    <${ColorField} label="枠色" value=${selectedLayer.borderColor} onCommit=${(v) => patchLayerDraft(selectedLayer.id, { borderColor: v })} />
                  </div>
                `}
              </div>
            `}

            <div>
              <div className="text-xs font-bold mb-1">書き出し（設定解像度ぴったり）</div>
              <div className="flex gap-1">
                <button type="button" disabled=${exportBusy} aria-disabled=${loadBlocked} onClick=${() => handleExport('png')} className=${`${accentBtnCls} ${loadBlocked ? 'opacity-40' : ''}`}>
                  PNGで書き出し
                </button>
                <button type="button" disabled=${exportBusy} aria-disabled=${loadBlocked} onClick=${() => handleExport('jpeg')} className=${`${btnCls} ${loadBlocked ? 'opacity-40' : ''}`}>
                  JPEGで書き出し
                </button>
              </div>
              ${notice && html`<p className="text-[11px] text-zinc-300 mt-1">${notice}</p>`}
            </div>
          `}
        </div>
      </div>

      <!-- 素材ピッカー -->
      ${picker &&
      html`
        <div className="absolute inset-0 z-10 bg-zinc-950/[0.98] flex flex-col">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800">
            <span className="text-sm font-bold">${pickerTitle}</span>
            <input
              type="text"
              value=${pickerQuery}
              placeholder="素材名で検索"
              onChange=${(e) => setPickerQuery(e.target.value)}
              className="ml-2 w-44 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-[12px]"
            />
            <span className="text-[11px] text-zinc-400">${`${pickerAssets.length}件`}</span>
            <button type="button" onClick=${() => setPicker(null)} className=${`${btnCls} ml-auto`}>
              閉じる
            </button>
          </div>
          <div ref=${pickerScrollRef} onScroll=${handlePickerScroll} className="flex-1 overflow-y-auto p-2">
            <div className="grid grid-cols-4 gap-1.5">
              ${pickerAssets.map((asset, idx) =>
                padGridIndexMounted(pickerWindow, idx, pickerAssets.length)
                  ? html`
                      <button
                        key=${asset.id}
                        type="button"
                        onClick=${() => handlePickAsset(asset)}
                        className="aspect-square bg-zinc-800 rounded overflow-hidden relative border border-zinc-700/60 hover:border-rose-400"
                      >
                        ${asset.thumbUrl &&
                        html`<img src=${asset.thumbUrl} alt=${asset.name} className="w-full h-full object-cover" />`}
                        <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[9px] text-zinc-200 truncate px-1 py-0.5 text-left">
                          ${asset.name}
                        </span>
                      </button>
                    `
                  : html`
                      <div key=${asset.id} className="aspect-square bg-zinc-900 rounded border border-zinc-800/60">
                        <span className="block text-[9px] text-zinc-600 truncate px-1 py-0.5">${asset.name}</span>
                      </div>
                    `
              )}
            </div>
            ${pickerAssets.length === 0 &&
            html`<p className="text-[11px] text-zinc-500 p-2">使える画像素材がありません（音声素材は静止画に使えません）。</p>`}
          </div>
        </div>
      `}
    </div>
  `;
}
