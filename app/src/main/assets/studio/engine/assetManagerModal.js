import React, { useState, useEffect, useRef, useMemo, useCallback } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import {
  STAGE_WIDTH,
  STAGE_HEIGHT,
  LANE_NAMES,
  LANE_COLORS,
  getClipZIndex,
  renderStageFrame,
  renderProceduralShapeToContext,
  resolveClipAssetId,
  evaluateClipColorKeys,
  evaluateClipTransform,
  getTextBitmapCacheStats,
  getDownscaleCacheStats,
} from './renderer.js?ver=8.4.2';
import { getAudioEnergyAtTime, renderStyledTextToContext, ensureAudioBuffer, ensureMainAudioBuffer, decodeMainSegmentWindow, ensureVideoFrames, isVideoFramesPending, getDeckItemCanvas } from './audio.js?ver=8.4.2';
import { VideoLoadPanel, useVideoLoadTick, isVideoMissing, videoLoadShortLabel } from './videoLoadUi.js?ver=8.4.2';
import { ensureAudioContextRunning } from './audioSession.js?ver=8.4.2';
import { collectTimelineAssetIds } from './projectRelay.js?ver=8.4.2';
import { getMainSegments } from './mainSegments.js?ver=8.4.2';
import { collectStillAssetIds } from './stillsModel.js?ver=8.4.2';
import { mergeTimeRanges, usageVideoFileStem } from './projectSplit.js?ver=8.4.2';

const html = htm.bind(React.createElement);

function formatSecRange(start, end) {
  return `${Number(start || 0).toFixed(2)}s 〜 ${Number(end || 0).toFixed(2)}s`;
}

// ---------------------------------------------------------------------------
// v7.0.14: preview diagnostics + playback UI throttle.
//
// (1) 「アセット管理のプレビューで画像が見えない」報告（v7.0.13 実機）の
// 監査では、モーダルとメイン画面は同じ renderStageFrame・同じ deckMap・
// 同じクリップ列を使っており、記録モック／ピクセル実体モックの両ハーネス
// で両経路の描画は一致した（キーフレーム・カラーキー・キーフレーム付き
// カラーキー含む）。サンドボックスでは再現できないため、実機の次回
// セッションで「素材キャンバス自体が空か／解決先・カラーキー等の
// データ側か／ステージへ描かれたか」を切り分けられるよう、軽い診断を
// セッション記録（センチネル）へ残す。画素サンプルは素材選択時と
// 再生開始時に各1回だけ（毎フレームは読まない）。
//
// (2) モーダル内の再生は setState 経由でモーダル全体（素材グリッド
// 含む）を再描画するため、時刻 state の更新を約30fpsへ間引く。
// 音声の予約・再生そのものは従来どおり rAF 間隔で進む。
// ---------------------------------------------------------------------------
export const MODAL_UI_TICK_MS = 33;

// ---------------------------------------------------------------------------
// v7.0.21: アセット管理モーダル操作中のタブ終了（2026-12-15 .13 /
// 2026-12-16 .20 で2回）への負荷軽減と、次回確定のための計測。
// 監査（asset-manager-crash-audit.md）の結論は「差し替え select を
// 開く操作自体に新規確保はなく、圧迫済み WebKit プロセスへの最後の
// 一押しだった可能性が高い」。常駐負荷の削減（テキストビットマップ
// キャッシュ上限は renderer.js 側）とあわせて、ここでは:
//  (1) 使用箇所ステージ canvas の内部解像度を 720×1280 → 360×640
//      に下げる（表示は幅140px。全面描画コストと保持が約1/4）。
//      renderStageFrame は width/height から内部スケールする
//      （app.js 本体ステージと同じ方式）ため、論理座標は不変。
//  (2) 差し替えパネルを開いたら使用箇所プレビューを止める。再生中
//      は約30fps のモーダル全体再レンダリング＋全面描画が裏で
//      続くため、ネイティブ UI を開く最も繊細な瞬間から外す。
//  (3) プレビュー開始の非同期レースを世代トークンで解消する
//      （デコード待ちの間に停止されても後から再生が始まらない）。
//  (4) [アセット管理] の計測行: 開いた時／パネル開／select
//      フォーカス時に、描画キャッシュ統計・素材 canvas 合計・
//      デコード済み音声 PCM・プレビュー再生中フラグを1行残す。
//      次に同じ事故が起きても、記録だけで各要因の貯量と最後の
//      操作が確定できるようにする。
// ---------------------------------------------------------------------------
export const MODAL_STAGE_CANVAS_WIDTH = 360;
export const MODAL_STAGE_CANVAS_HEIGHT = 640;
// v8.2.2: 画面サイズに合わせた寸法（既定の 720×1280 では上の値と同じ）。
// 縦長の固定寸法のままだと、横長の作品が縦に押しつぶされて見える。
const modalStageCanvasSize = () => {
  const k = Math.min(0.5, 640 / Math.max(STAGE_WIDTH, STAGE_HEIGHT));
  return { width: Math.max(2, Math.round(STAGE_WIDTH * k)), height: Math.max(2, Math.round(STAGE_HEIGHT * k)) };
};

/**
 * 計測行の整形（純関数）。pixels は RGBA 8bit 前提で MiB 換算する。
 * textBitmap / downscale は renderer の get*CacheStats() の戻り
 * （{ entries, pixels }）、deckPixels は素材 canvas の総画素数、
 * pcmBytes はデコード済みメイン音声区間の合計バイト数。
 */
export function formatModalLoadStats({ textBitmap, downscale, deckPixels = 0, pcmBytes = 0 } = {}) {
  const mibFromPx = (px) => ((Math.max(0, Number(px) || 0) * 4) / 1048576).toFixed(1);
  const tb = textBitmap || { entries: 0, pixels: 0 };
  const ds = downscale || { entries: 0, pixels: 0 };
  return (
    `文字bitmap ${tb.entries}件/${mibFromPx(tb.pixels)}MiB` +
    `, 縮小 ${ds.entries}件/${mibFromPx(ds.pixels)}MiB` +
    `, 素材canvas ${mibFromPx(deckPixels)}MiB` +
    `, 音声PCM ${(Math.max(0, Number(pcmBytes) || 0) / 1048576).toFixed(1)}MiB`
  );
}

/** 素材キャンバスを 8x8 へ縮小描画して不透明ピクセルの割合を返す。 */
export function sampleCanvasOpaqueRatio(sourceCanvas, size = 8) {
  if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) return null;
  try {
    const scratch = document.createElement('canvas');
    scratch.width = size;
    scratch.height = size;
    const sctx = scratch.getContext('2d');
    if (!sctx) return null;
    sctx.clearRect(0, 0, size, size);
    sctx.drawImage(sourceCanvas, 0, 0, size, size);
    const data = sctx.getImageData(0, 0, size, size).data;
    let opaque = 0;
    const total = size * size;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 10) opaque++;
    }
    return opaque / total;
  } catch (_) {
    return null;
  }
}

/**
 * ステージキャンバスの (cx, cy) 中心・一辺 2*half の領域について、
 * 不透明ピクセルの割合と色数（5bit/成分へ丸めたバケット数）を返す。
 */
export function sampleStageRegionStats(stageCanvas, cx, cy, half = 12) {
  if (!stageCanvas || !stageCanvas.width || !stageCanvas.height) return null;
  try {
    const ctx = stageCanvas.getContext('2d');
    if (!ctx) return null;
    const x0 = Math.max(0, Math.min(stageCanvas.width - 1, Math.round(cx - half)));
    const y0 = Math.max(0, Math.min(stageCanvas.height - 1, Math.round(cy - half)));
    const w = Math.max(1, Math.min(stageCanvas.width - x0, half * 2));
    const h = Math.max(1, Math.min(stageCanvas.height - y0, half * 2));
    const data = ctx.getImageData(x0, y0, w, h).data;
    let opaque = 0;
    let total = 0;
    const buckets = new Set();
    for (let i = 0; i < data.length; i += 4) {
      total++;
      if (data[i + 3] > 10) {
        opaque++;
        buckets.add(((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5));
      }
    }
    if (total === 0) return null;
    return { opaqueRatio: opaque / total, colorBuckets: buckets.size };
  } catch (_) {
    return null;
  }
}

export function AssetManagerModal({
  isOpen,
  onClose,
  audioData,
  deck = [],
  deckMap = {},
  clips = [],
  stills = [],
  assetGroups = [],
  groupNames = {},
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  onUploadImages,
  onUploadShortVideos,
  onUploadShortAudios,
  onOpenAssetAdd,
  onRenameDeckAsset,
  onDuplicateDeckAsset,
  onDeleteDeckAsset,
  onDeleteUnusedAssets,
  onReplaceDeckAssetWithFile,
  onBatchSwapAsset,
  onSwapUsageAsset,
  // v7.0.22: 使用箇所だけを繋げたAI確認用動画の書き出し（app.js側で実行）
  onExportUsageVideo,
  exportBusy = false,
  onUpdateAssetGroup,
  onUpdateInlineClipText,
  onDeleteClipById,
  onJumpToClip,
  onPlayClipOnMain,
  // v6.20.35: app-wide playback-start guard (load / restore settling)
  guardPlaybackStart,
  // v7.0.14: session-record (sentinel) line writer, supplied by app.js.
  // Optional — every diagnostic / milestone below is a no-op without it.
  recordLogLine,
  onEnsureVideoFrames,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'image' | 'video' | 'audio' | 'text' | 'shape' | 'unused'
  const [groupFilterId, setGroupFilterId] = useState('all');
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [swapTargetId, setSwapTargetId] = useState('');
  // v7.0.12: 使用箇所ごとの単独差し替え（パネルを開いている行のクリップIDと、その行専用の置換先）
  const [usageSwapClipId, setUsageSwapClipId] = useState(null);
  const [usageSwapTargetId, setUsageSwapTargetId] = useState('');
  // v7.0.22: 使用箇所動画の書き出し確認パネルを開いている素材ID
  const [usageExportConfirmFor, setUsageExportConfirmFor] = useState(null);
  const [notice, setNotice] = useState(null);

  // --- Floating Asset Picker Window State (小窓PV方式) ---
  const [floatingPickerMode, setFloatingPickerMode] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth < 768;
  });
  const [pickerDockedSide, setPickerDockedSide] = useState(null); // null | 'left' | 'right'
  const [pickerCollapsed, setPickerCollapsed] = useState(false);
  const [pickerGeom, setPickerGeom] = useState(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const w = Math.min(368, Math.max(270, vw - 16));
    const h = Math.min(300, Math.max(210, Math.round(vh * 0.36)));
    return {
      x: Math.max(8, Math.round((vw - w) / 2)),
      y: Math.max(120, vh - h - 14),
      w,
      h,
    };
  });
  const pickerDragRef = useRef(null);

  // --- Preview Mode: 'asset' (単体確認) | 'usage' (使用箇所プレビュー) ---
  const [previewTab, setPreviewTab] = useState('asset');

  // --- Asset Single Player State (for Video / Audio assets) ---
  const [assetPlaying, setAssetPlaying] = useState(false);
  const [assetPlayTime, setAssetPlayTime] = useState(0);
  const [assetLoop, setAssetLoop] = useState(true);
  const [assetSpeed, setAssetSpeed] = useState(1);

  // --- Usage Playback State (Play ONLY clips using this asset!) ---
  const [usagePlaying, setUsagePlaying] = useState(false);
  const [usagePlayTime, setUsagePlayTime] = useState(0);
  const [usageSoloOnly, setUsageSoloOnly] = useState(false); // false: 本番(全層), true: このアセットのみ(ソロ)
  const [usagePlayQueueIdx, setUsagePlayQueueIdx] = useState(-1); // >=0 when digest-playing all usages
  const [activeUsageClipId, setActiveUsageClipId] = useState(null);

  const videoCanvasRef = useRef(null);
  const inlinePreviewCanvasRef = useRef(null);
  const stageCanvasRef = useRef(null);
  const actxRef = useRef(null);
  const activeAudioNodesRef = useRef([]);
  const rafRef = useRef(null);
  const wallStartRef = useRef(0);
  const offsetStartRef = useRef(0);

  // v7.0.14: sentinel line helper for this modal. Consecutive duplicate
  // lines are collapsed so repeated taps don't flood the session record;
  // a broken writer must never break the modal.
  const amLogLastRef = useRef('');
  const amLog = useCallback(
    (text) => {
      if (typeof recordLogLine !== 'function' || !text) return;
      if (amLogLastRef.current === text) return;
      amLogLastRef.current = text;
      try {
        recordLogLine(text);
      } catch (_) {}
    },
    [recordLogLine]
  );
  // v7.0.21: load stats for the [アセット管理] measurement lines.
  // Plain closure (not a hook) over the current props; measurement
  // must never break the modal, so failures return ''.
  const collectLoadStats = () => {
    try {
      let deckPixels = 0;
      for (const d of deck || []) {
        if (d?.canvas) deckPixels += (d.canvas.width || 0) * (d.canvas.height || 0);
      }
      let pcmBytes = 0;
      const segs = getMainSegments(audioData);
      if (segs) {
        for (const s of segs) {
          const b = s?.audioBuffer;
          if (b) pcmBytes += (b.length || 0) * (b.numberOfChannels || 0) * 4;
        }
        const whole = audioData?._wholeTrackBuffer; // v8.1.12: 全体デコードの分も数える
        if (whole) pcmBytes += (whole.length || 0) * (whole.numberOfChannels || 0) * 4;
      }
      return formatModalLoadStats({
        textBitmap: getTextBitmapCacheStats(),
        downscale: getDownscaleCacheStats(),
        deckPixels,
        pcmBytes,
      });
    } catch (_) {
      return '';
    }
  };
  // v7.0.14: UI-time throttle shared by both players (they never run at
  // the same time — stopAllPlayers guarantees exclusivity).
  const lastUiTickRef = useRef(0);
  // v7.0.14: token that invalidates a pending stage-probe when playback
  // moves on or stops before the probe fires.
  const usageProbeTokenRef = useRef(0);
  // v7.0.21: generation token for preview starts. stopAllPlayers bumps
  // it; an async start (decode waits) captures it and aborts if it
  // moved — previously a stop that landed during the decode await
  // could not cancel the rAF loop that had not been registered yet,
  // so playback started after the user had already stopped it.
  const playGenRef = useRef(0);
  // v7.0.14: asset ids whose preview diagnostic was already recorded
  // during this modal mount (once per asset is enough evidence).
  const diagnosedAssetsRef = useRef(new Set());
  // v7.0.14: the open single-usage swap panel element, scrolled into
  // view when it opens (it used to open off-screen inside the
  // scrollable usage list / inspector pane, unnoticed).
  const swapPanelRef = useRef(null);

  const stopAllPlayers = useCallback(() => {
    usageProbeTokenRef.current++;
    playGenRef.current++;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeAudioNodesRef.current.length > 0) {
      activeAudioNodesRef.current.forEach((n) => {
        try { n.stop?.(); } catch (_) {}
        try { n.disconnect?.(); } catch (_) {}
      });
      activeAudioNodesRef.current = [];
    }
    setAssetPlaying(false);
    setUsagePlaying(false);
    setUsagePlayQueueIdx(-1);
  }, []);

  // v4.12.3: Build unified catalog combining Deck assets + Inline Text Clips + Inline Shape Clips!
  const { unifiedCatalog, catalogMap, usageMap } = useMemo(() => {
    const uMap = new Map();
    const cMap = {};
    const list = [];

    // 1. Add all Deck assets
    (deck || []).forEach((d) => {
      if (!d) return;
      cMap[d.id] = d;
      list.push(d);
    });

    // 2. Map clips to Deck assets OR create lightweight Virtual entries for Inline Text / Shape clips
    const inlineTextEntries = [];
    const inlineShapeEntries = [];

    (clips || []).forEach((c) => {
      if (!c) return;
      const hasDeckAsset = Boolean(c.assetId && cMap[c.assetId]);
      if (hasDeckAsset) {
        if (!uMap.has(c.assetId)) uMap.set(c.assetId, []);
        uMap.get(c.assetId).push(c);
        return;
      }

      if (c.textStyle) {
        const vid = `__inline_text__:${c.id}`;
        const rawText = String(c.textStyle.text || '').trim();
        const firstLine = rawText.split(/\r?\n/)[0] || c.id;
        const vItem = {
          id: vid,
          name: firstLine,
          fullText: rawText,
          isText: true,
          isInline: true,
          inlineClipId: c.id,
          inlineClip: c,
          textStyle: c.textStyle,
          textAnim: c.textAnim || 'none',
          animSpeed: c.animSpeed ?? 1,
          duration: Math.max(0.05, (Number(c.endTime) || 0) - (Number(c.startTime) || 0)),
        };
        cMap[vid] = vItem;
        uMap.set(vid, [c]);
        inlineTextEntries.push(vItem);
      } else if (c.shapeStyle) {
        const vid = `__inline_shape__:${c.id}`;
        const vItem = {
          id: vid,
          name: `図形:${c.shapeStyle.type || 'shape'}`,
          isShape: true,
          isInline: true,
          inlineClipId: c.id,
          inlineClip: c,
          shapeStyle: c.shapeStyle,
          duration: Math.max(0.05, (Number(c.endTime) || 0) - (Number(c.startTime) || 0)),
        };
        cMap[vid] = vItem;
        uMap.set(vid, [c]);
        inlineShapeEntries.push(vItem);
      }
    });

    // Sort inline entries chronologically so lyrics/captions appear in song order
    inlineTextEntries.sort((a, b) => (a.inlineClip?.startTime || 0) - (b.inlineClip?.startTime || 0));
    inlineShapeEntries.sort((a, b) => (a.inlineClip?.startTime || 0) - (b.inlineClip?.startTime || 0));
    list.push(...inlineTextEntries, ...inlineShapeEntries);

    uMap.forEach((clipList) => {
      clipList.sort((a, b) => a.startTime - b.startTime || a.lane - b.lane);
    });

    return { unifiedCatalog: list, catalogMap: cMap, usageMap: uMap };
  }, [deck, clips]);

  // v6.20.38: サムネイル作成（静止画）で使う素材は「未使用」ではない。
  // 件数・フィルタ・削除本体（app.js handleDeleteUnusedAssets）で
  // 同じ判定を使う。
  const stillUsedIds = useMemo(() => collectStillAssetIds(stills), [stills]);
  // v8.1.12: 表情の差分（assetSwaps）・リグの表情登録・自動まばたき・自動口パクだけで
  // 使う絵も「使用中」。usageMap は assetId の配置だけを数えるので、別に集める。
  const timelineAssetIds = useMemo(() => collectTimelineAssetIds(clips), [clips]);
  const isAssetInUse = (id) =>
    (usageMap.get(id)?.length || 0) > 0 || timelineAssetIds.has(String(id)) || stillUsedIds.has(id);

  const countsByType = useMemo(() => {
    let image = 0;
    let video = 0;
    let audio = 0;
    let text = 0;
    let shape = 0;
    let unused = 0;
    unifiedCatalog.forEach((d) => {
      if (d.isVideo) video++;
      else if (d.isAudio) audio++;
      else if (d.isText) text++;
      else if (d.isShape) shape++;
      else image++;
      if (!d.isInline && !isAssetInUse(d.id)) unused++;
    });
    return { all: unifiedCatalog.length, image, video, audio, text, shape, unused };
  }, [unifiedCatalog, usageMap, stillUsedIds, timelineAssetIds]);

  const filteredDeck = useMemo(() => {
    const q = search.trim().toLowerCase();
    const grpObj = groupFilterId !== 'all' ? (assetGroups || []).find((g) => g.id === groupFilterId) : null;
    const grpSet = grpObj ? new Set(grpObj.assetIds || []) : null;

    return unifiedCatalog.filter((d) => {
      if (grpSet && !grpSet.has(d.id)) return false;
      if (typeFilter === 'video' && !d.isVideo) return false;
      if (typeFilter === 'audio' && !d.isAudio) return false;
      if (typeFilter === 'text' && !d.isText) return false;
      if (typeFilter === 'shape' && !d.isShape) return false;
      if (typeFilter === 'image' && (d.isVideo || d.isAudio || d.isText || d.isShape)) return false;
      if (typeFilter === 'unused' && (d.isInline || isAssetInUse(d.id))) return false;
      if (q) {
        const nameMatch = String(d.name || '').toLowerCase().includes(q);
        const textMatch = String(d.fullText || d.textStyle?.text || '').toLowerCase().includes(q);
        const idMatch = String(d.id || '').toLowerCase().includes(q);
        const grpMatch = d.inlineClip?.groupId
          ? String(groupNames?.[d.inlineClip.groupId] || d.inlineClip.groupId).toLowerCase().includes(q)
          : false;
        if (!nameMatch && !textMatch && !idMatch && !grpMatch) return false;
      }
      return true;
    });
  }, [unifiedCatalog, search, typeFilter, groupFilterId, assetGroups, usageMap, groupNames, stillUsedIds, timelineAssetIds]);

  const selectedAsset = useMemo(() => {
    if (selectedAssetId && catalogMap[selectedAssetId]) return catalogMap[selectedAssetId];
    return filteredDeck[0] || unifiedCatalog[0] || null;
  }, [selectedAssetId, catalogMap, filteredDeck, unifiedCatalog]);

  // v7.0.15 (audit fix of v7.0.14): the single-asset preview <img>
  // data URL. v7.0.14 memoized it, but placed the useMemo BELOW the
  // `if (!isOpen) return null;` early return — the modal stays mounted
  // while closed (lazyModal keeps it in the tree after first open),
  // so closing it dropped a hook and React threw ("Rendered fewer
  // hooks than expected"), the same deterministic crash class as the
  // v6.20.36 stills modal. The memo also keyed on the asset OBJECT,
  // so a rename (app.js spreads the asset, same canvas) re-encoded
  // the full PNG per keystroke, and it encoded eagerly on every
  // selection even in the usage tab where the <img> is not shown.
  // Now: above the early return, keyed on the canvas itself, and
  // only encoded while the single-asset tab actually shows it.
  // v8.1.12: 文字素材は表示するときだけカードを描き起こす
  const selectedAssetCanvas = selectedAsset?.canvas || (isOpen && previewTab === 'asset' && !selectedAsset?.isInline ? getDeckItemCanvas(selectedAsset) : null);
  const selectedAssetThumbUrl = selectedAsset?.thumbUrl || '';
  const selectedAssetDataUrl = useMemo(() => {
    if (!isOpen || previewTab !== 'asset') return '';
    if (!selectedAsset || selectedAsset.isInline || selectedAsset.isVideo || selectedAsset.isAudio) return '';
    try {
      return selectedAssetCanvas ? selectedAssetCanvas.toDataURL('image/png') : selectedAssetThumbUrl;
    } catch (_) {
      return selectedAssetThumbUrl;
    }
    // selectedAsset identity is deliberately NOT a dep: rename/group
    // edits spread the asset object while the canvas is unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, previewTab, selectedAssetCanvas, selectedAssetThumbUrl, selectedAsset?.isInline, selectedAsset?.isVideo, selectedAsset?.isAudio]);

  // v7.0.9: a lazily-restored video has no frames to preview until
  // they are extracted — start extraction when it becomes the
  // selection, and bump a tick when it lands so the preview draw
  // effect below re-runs (the asset object itself is mutated in
  // place, so its identity does not change).
  // v8.2.1: 完了・失敗・進み具合は読み込み状態の通知で受け取る（一覧の
  // カードも同じ通知で更新される）。選んだときと開いたときは、前に失敗した
  // 動画も読み直す。deps を素材の id にしているのは、完了後のデッキ更新で
  // この effect がもう一度走って読み直しを繰り返さないため。
  const videoFramesTick = useVideoLoadTick();
  useEffect(() => {
    if (!isOpen || !isVideoFramesPending(selectedAsset)) return;
    onEnsureVideoFrames?.(selectedAsset, { retry: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedAsset?.id]);
  // 名前変更などで素材オブジェクトが替わったときは、結果の受け取りだけ行う
  useEffect(() => {
    if (isOpen && isVideoFramesPending(selectedAsset)) onEnsureVideoFrames?.(selectedAsset);
  }, [isOpen, selectedAsset]);

  const selectedUsages = useMemo(() => {
    if (!selectedAsset) return [];
    return usageMap.get(selectedAsset.id) || [];
  }, [selectedAsset, usageMap]);

  // v7.0.22: 使用箇所動画の対象範囲（重なりは1区間にまとめる）と合計尺
  const usageExportRanges = useMemo(
    () => mergeTimeRanges(selectedUsages.map((c) => ({ start: c.startTime, end: c.endTime }))),
    [selectedUsages]
  );
  const usageExportTotalSec = usageExportRanges.reduce((sum, r) => sum + (r.end - r.start), 0);

  const currentFilteredIndex = useMemo(() => {
    if (!selectedAsset) return -1;
    return filteredDeck.findIndex((d) => d.id === selectedAsset.id);
  }, [filteredDeck, selectedAsset]);

  // Reset players when closing or switching asset
  useEffect(() => {
    if (!isOpen) {
      stopAllPlayers();
    } else {
      setNotice(null);
      if (!selectedAssetId && unifiedCatalog[0]) {
        setSelectedAssetId(unifiedCatalog[0].id);
      }
      if (typeof window !== 'undefined') {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        setPickerGeom((g) => {
          const w = Math.min(g.w, Math.max(250, vw - 16));
          const h = Math.min(g.h, Math.max(180, vh - 120));
          return {
            x: Math.max(8, Math.min(vw - w - 8, g.x)),
            y: Math.max(52, Math.min(vh - h - 12, g.y)),
            w,
            h,
          };
        });
      }
    }
  }, [isOpen, stopAllPlayers]);

  // v7.0.14: sentinel milestone for opening the modal. The v7.0.13
  // device session died while this modal was being operated, with no
  // milestone at the death point (last trace: an autosave survival
  // checkpoint). User-paced operations in this modal now leave string
  // lines in the session record so the next death point is visible.
  const amOpenLoggedRef = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      amOpenLoggedRef.current = false;
      return;
    }
    if (amOpenLoggedRef.current) return;
    amOpenLoggedRef.current = true;
    amLog(`[アセット管理] 開いた (素材${deck.length}点/クリップ${clips.length}件)`);
    // v7.0.21: measurement line (see the v7.0.21 note at the top).
    // Players are always stopped while the modal is closed, so the
    // preview flag is factually いいえ at this point.
    const openStats = collectLoadStats();
    if (openStats) amLog(`[アセット管理] 計測(開いた): ${openStats} / プレビュー再生中=いいえ`);
  }, [isOpen, amLog, deck.length, clips.length]);

  useEffect(() => {
    stopAllPlayers();
    setAssetPlayTime(0);
    setActiveUsageClipId(selectedUsages[0]?.id || null);
    setUsagePlayTime(selectedUsages[0]?.startTime || 0);
    const other = deck.find((d) => d.id !== selectedAsset?.id);
    setSwapTargetId(other?.id || '');
    setUsageSwapClipId(null);
    setUsageSwapTargetId('');
    // v7.0.14: sentinel milestone for asset selection (see above).
    if (selectedAsset) {
      const kind = selectedAsset.isVideo
        ? '動画'
        : selectedAsset.isAudio
        ? '音声'
        : selectedAsset.isText
        ? '文字'
        : selectedAsset.isShape
        ? '図形'
        : '画像';
      amLog(`[アセット管理] 選択: ${selectedAsset.name} (${kind}, 使用${selectedUsages.length}件)`);
    }
  }, [selectedAsset?.id]);

  useEffect(() => {
    return () => stopAllPlayers();
  }, [stopAllPlayers]);

  // Draw Video Asset Frame to Single-Asset Preview Canvas
  useEffect(() => {
    if (!isOpen || previewTab !== 'asset' || !selectedAsset?.isVideo || !videoCanvasRef.current) return;
    const canvas = videoCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const frames = selectedAsset.frames || [];
    const dur = Math.max(0.05, Number(selectedAsset.duration) || 1);
    const idx = frames.length > 0
      ? Math.min(frames.length - 1, Math.max(0, Math.floor((assetPlayTime / dur) * frames.length)))
      : 0;
    const frame = frames[idx] || selectedAsset.canvas;
    if (!frame) return;

    const fw = frame.naturalWidth || frame.width || STAGE_WIDTH;
    const fh = frame.naturalHeight || frame.height || STAGE_HEIGHT;
    if (canvas.width !== fw || canvas.height !== fh) {
      canvas.width = fw;
      canvas.height = fh;
    }
    ctx.clearRect(0, 0, fw, fh);
    ctx.drawImage(frame, 0, 0, fw, fh);
  }, [isOpen, previewTab, selectedAsset, assetPlayTime, videoFramesTick]);

  // Draw Inline Text / Shape Single Preview Canvas
  useEffect(() => {
    if (!isOpen || previewTab !== 'asset' || !selectedAsset?.isInline || !inlinePreviewCanvasRef.current) return;
    const canvas = inlinePreviewCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const W = STAGE_WIDTH;
    const H = 640;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, W, H);

    if (selectedAsset.isText && selectedAsset.textStyle) {
      renderStyledTextToContext(ctx, W, H, selectedAsset.textStyle, {
        progress: 1,
        elapsed: 0.5,
        textAnim: 'none',
        animSpeed: 1,
      });
    } else if (selectedAsset.isShape && selectedAsset.shapeStyle) {
      ctx.save();
      ctx.translate(W / 2, H / 2);
      renderProceduralShapeToContext(ctx, W * 0.85, H * 0.85, selectedAsset.shapeStyle, {
        elapsed: 0.5,
        clipProgress: 0.5,
        audioLevel: 0.4,
      });
      ctx.restore();
    }
  }, [isOpen, previewTab, selectedAsset]);

  // Draw 9:16 Stage Frame in Usage Preview Tab
  useEffect(() => {
    if (!isOpen || previewTab !== 'usage' || !stageCanvasRef.current || !selectedAsset) return;
    const canvas = stageCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const filteredClips = usageSoloOnly
      ? selectedAsset.isInline
        ? clips.filter((c) => c.id === selectedAsset.inlineClipId)
        : clips.filter((c) => c.assetId === selectedAsset.id)
      : clips;
    const energy = audioData ? getAudioEnergyAtTime(audioData, usagePlayTime) : 0;
    // v7.0.21: the canvas backing is now MODAL_STAGE_CANVAS_WIDTH x
    // HEIGHT (360x640); renderStageFrame scales internally from
    // width/height exactly like the main stage (app.js), so the
    // logical stage coordinates are unchanged.
    renderStageFrame({
      ctx,
      width: canvas.width || MODAL_STAGE_CANVAS_WIDTH,
      height: canvas.height || MODAL_STAGE_CANVAS_HEIGHT,
      currentTime: usagePlayTime,
      clips: filteredClips,
      deckMap,
      mutedLanes: usageSoloOnly ? [false, false, false, false] : mutedLanes,
      soloLanes: usageSoloOnly ? [false, false, false, false] : soloLanes,
      selectedClipId: activeUsageClipId,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel: energy,
      isExport: false,
    });
  }, [
    isOpen,
    previewTab,
    selectedAsset,
    usagePlayTime,
    usageSoloOnly,
    clips,
    deckMap,
    mutedLanes,
    soloLanes,
    bgConfig,
    audioData,
    activeUsageClipId,
  ]);

  // v7.0.14: when a usage-row swap panel opens, scroll it into view
  // inside the modal's scroll areas. block:'nearest' moves the
  // minimum amount (and nothing at all when the panel is already
  // visible). Deferred one frame so the panel is laid out first.
  useEffect(() => {
    if (!usageSwapClipId) return;
    const el = swapPanelRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const raf = requestAnimationFrame(() => {
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      } catch (_) {}
    });
    return () => cancelAnimationFrame(raf);
  }, [usageSwapClipId]);

  // v7.0.14: one-shot preview diagnostic per image asset (see the note
  // at sampleCanvasOpaqueRatio). Runs when the usage tab shows an
  // image asset: (a) is the asset's own canvas actually holding
  // pixels? (b) for the first usage clip, what does the renderer
  // resolve at its start — target asset, canvas, opacity, color
  // keys? Together with the stage probe in playUsageSegmentAt this
  // splits "blank canvas" / "data-side wipe" / "drawn but not
  // composited" on the next device session.
  useEffect(() => {
    if (!isOpen || previewTab !== 'usage' || !selectedAsset || selectedAsset.isInline) return;
    if (selectedAsset.isVideo || selectedAsset.isAudio || selectedAsset.isText || selectedAsset.isShape) return;
    if (diagnosedAssetsRef.current.has(selectedAsset.id)) return;
    diagnosedAssetsRef.current.add(selectedAsset.id);
    // v7.0.15: diagnostics must never break the modal — a throw from
    // clip resolution / transform evaluation here would surface as a
    // React effect error and take the whole modal (or app) down.
    try {
    const ratio = selectedAsset.canvas ? sampleCanvasOpaqueRatio(selectedAsset.canvas) : null;
    amLog(
      `[アセット管理] 素材診断 ${selectedAsset.name}: canvas ${
        selectedAsset.canvas ? `${selectedAsset.canvas.width}x${selectedAsset.canvas.height}` : 'なし'
      } 不透明率 ${ratio == null ? '判定不能' : ratio.toFixed(2)}`
    );
    const clip = selectedUsages[0];
    if (clip) {
      const t = Math.max(clip.startTime, Math.min(clip.endTime - 0.01, clip.startTime + 0.05));
      const resolvedId = resolveClipAssetId(clip, t, 0);
      const ra = deckMap[resolvedId] || deckMap[clip.assetId];
      const keys = evaluateClipColorKeys(clip, t).filter((k) => k.enabled && k.strength > 0.01);
      const tr = evaluateClipTransform(clip, t);
      const keyInfo =
        keys.length > 0
          ? ` (最大許容${Math.max(...keys.map((k) => Number(k.tolerance) || 0))}/強さ${Math.max(
              ...keys.map((k) => Number(k.strength) || 0)
            )})`
          : '';
      amLog(
        `[アセット管理] 描画診断 #1: 解決先 ${ra ? ra.name : 'なし'} canvas ${
          ra?.canvas ? `${ra.canvas.width}x${ra.canvas.height}` : 'なし'
        } 不透明度 ${Number(tr.opacity ?? 1).toFixed(2)} カラーキー ${keys.length}件${keyInfo}`
      );
    }
    } catch (_) {}
  }, [isOpen, previewTab, selectedAsset, selectedUsages, deckMap, amLog]);

  // v6.18.5: Escキーで閉じる
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      stopAllPlayers();
      amLog('[アセット管理] 閉じた');
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, stopAllPlayers]);

  if (!isOpen) return null;

  // --- Floating Picker Drag & Resize Handlers ---
  const handlePickerMoveDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pickerDragRef.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      origX: pickerGeom.x,
      origY: pickerGeom.y,
    };
  };

  const handlePickerResizeDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pickerDragRef.current = {
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      origW: pickerGeom.w,
      origH: pickerGeom.h,
    };
  };

  const handlePickerPointerMove = (e) => {
    const d = pickerDragRef.current;
    if (!d) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    if (d.mode === 'move') {
      const nextX = d.origX + (e.clientX - d.startX);
      const nextY = Math.max(44, Math.min(vh - 64, d.origY + (e.clientY - d.startY)));
      setPickerGeom((g) => ({ ...g, x: nextX, y: nextY }));
    } else if (d.mode === 'resize') {
      const nextW = Math.max(240, Math.min(vw - 16, Math.round(d.origW + (e.clientX - d.startX))));
      const nextH = Math.max(160, Math.min(vh - 96, Math.round(d.origH + (e.clientY - d.startY))));
      setPickerGeom((g) => ({
        ...g,
        w: nextW,
        h: nextH,
        x: Math.max(6, Math.min(vw - nextW - 6, g.x)),
        y: Math.max(44, Math.min(vh - nextH - 10, g.y)),
      }));
    }
  };

  const handlePickerPointerUp = () => {
    const d = pickerDragRef.current;
    if (!d) return;
    pickerDragRef.current = null;
    if (d.mode === 'move') {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
      if (pickerGeom.x < -pickerGeom.w * 0.25) {
        setPickerDockedSide('left');
        setPickerGeom((g) => ({ ...g, x: 8, y: Math.max(64, Math.min(vh - 110, g.y)) }));
      } else if (pickerGeom.x + pickerGeom.w > vw + pickerGeom.w * 0.25) {
        setPickerDockedSide('right');
        setPickerGeom((g) => ({ ...g, x: Math.max(8, vw - g.w - 8), y: Math.max(64, Math.min(vh - 110, g.y)) }));
      } else {
        setPickerGeom((g) => ({
          ...g,
          x: Math.max(6, Math.min(vw - g.w - 6, g.x)),
          y: Math.max(44, Math.min(vh - 80, g.y)),
        }));
      }
    }
  };

  const stepPickerHeight = (deltaH) => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    setPickerGeom((g) => {
      const nextH = Math.max(160, Math.min(vh - 110, g.h + deltaH));
      return { ...g, h: nextH, y: Math.max(44, Math.min(vh - nextH - 10, g.y)) };
    });
  };

  const handleStepAsset = (dir) => {
    if (filteredDeck.length === 0) return;
    const idx = currentFilteredIndex >= 0 ? currentFilteredIndex : 0;
    const nextIdx = (idx + dir + filteredDeck.length) % filteredDeck.length;
    setSelectedAssetId(filteredDeck[nextIdx].id);
  };

  const ensureAudioCtx = async () => {
    if (!actxRef.current) {
      actxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    }
    // v8.1.13: 着信後の 'interrupted' でも resume し、宣言も置き直す。
    await ensureAudioContextRunning(actxRef.current);
    return actxRef.current;
  };

  // --- Play Single Video or Audio Asset ---
  const startAssetPlayback = async (startFromSec = assetPlayTime) => {
    if (!selectedAsset || (!selectedAsset.isVideo && !selectedAsset.isAudio)) return;
    // v6.20.35: no previews while a load / restore is settling.
    if (guardPlaybackStart && !guardPlaybackStart('アセット管理の素材プレビュー')) return;
    stopAllPlayers();
    // v7.0.21: capture the playback generation after stopping; any
    // stop that lands during the decode awaits below invalidates
    // this start (see playGenRef).
    const playGen = playGenRef.current;
    setPreviewTab('asset');

    // v8.2.1: 動画がまだ読めていなければ、このタップで読み直し、読めてから
    // 再生する（読めないまま時間だけ進めて黒い画面を見せない）。
    if (isVideoFramesPending(selectedAsset)) {
      amLog(`[アセット管理] 動画の読み込みを待って再生: ${selectedAsset.name}`);
      const ready = await ensureVideoFrames(selectedAsset, { priority: true, retry: 'user' });
      if (playGenRef.current !== playGen || !ready) return;
    }

    const dur = Math.max(0.05, Number(selectedAsset.duration) || 1);
    const startSec = startFromSec >= dur - 0.04 ? 0 : Math.max(0, startFromSec);
    setAssetPlayTime(startSec);
    setAssetPlaying(true);
    // v7.0.14: sentinel milestone (modal operation trace).
    amLog(`[アセット管理] 素材単体再生開始: ${selectedAsset.name}`);

    const startAudioIfAny = async (offsetSec) => {
      if (selectedAsset.isAudio) await ensureAudioBuffer(selectedAsset);
      if (!selectedAsset.audioBuffer) return;
      const actx = await ensureAudioCtx();
      // v7.0.21: a stop during the awaits above must not let this
      // (re)start create nodes afterwards (loop restart included).
      if (playGenRef.current !== playGen) return;
      const src = actx.createBufferSource();
      src.buffer = selectedAsset.audioBuffer;
      src.playbackRate.value = assetSpeed;
      src.connect(actx.destination);
      const remain = Math.max(0.02, selectedAsset.audioBuffer.duration - offsetSec);
      src.start(0, offsetSec, remain);
      activeAudioNodesRef.current = [src];
    };

    await startAudioIfAny(startSec);
    // v7.0.21: stopped while decoding — drop any node that slipped
    // in and do not register the rAF loop.
    if (playGenRef.current !== playGen) {
      activeAudioNodesRef.current.forEach((n) => {
        try { n.stop?.(); } catch (_) {}
        try { n.disconnect?.(); } catch (_) {}
      });
      activeAudioNodesRef.current = [];
      return;
    }
    wallStartRef.current = performance.now();
    offsetStartRef.current = startSec;

    const tick = () => {
      const elapsed = ((performance.now() - wallStartRef.current) / 1000) * assetSpeed;
      const nextT = offsetStartRef.current + elapsed;
      if (nextT >= dur) {
        if (assetLoop) {
          activeAudioNodesRef.current.forEach((n) => {
            try { n.stop?.(); n.disconnect?.(); } catch (_) {}
          });
          activeAudioNodesRef.current = [];
          startAudioIfAny(0);
          wallStartRef.current = performance.now();
          offsetStartRef.current = 0;
          setAssetPlayTime(0);
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        setAssetPlayTime(dur);
        stopAllPlayers();
        return;
      }
      // v7.0.14: throttle the UI-time state to ~30fps (see
      // MODAL_UI_TICK_MS note). The rAF loop itself still runs at
      // full rate; only the whole-modal re-render is throttled.
      const nowMs = performance.now();
      if (nowMs - lastUiTickRef.current >= MODAL_UI_TICK_MS) {
        lastUiTickRef.current = nowMs;
        setAssetPlayTime(nextT);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleToggleAssetPlay = () => {
    if (assetPlaying) {
      stopAllPlayers();
    } else {
      startAssetPlayback(assetPlayTime);
    }
  };

  // --- Play a Single Usage Clip OR Digest Sequence of All Usages ---
  const playUsageSegmentAt = async (usageList, index, { chainAll = false } = {}) => {
    // v6.20.35: no previews while a load / restore is settling
    // (the chain continuation re-enters here, so a load that
    // begins mid-chain also stops the chain at its next link).
    if (guardPlaybackStart && !guardPlaybackStart('アセット管理の使用箇所プレビュー')) return;
    const clip = usageList[index];
    if (!clip) {
      stopAllPlayers();
      return;
    }
    stopAllPlayers();
    // v7.0.21: capture the playback generation after stopping; any
    // stop that lands during the decode awaits below invalidates
    // this start (see playGenRef).
    const playGen = playGenRef.current;
    setPreviewTab('usage');
    setActiveUsageClipId(clip.id);
    setUsagePlayQueueIdx(chainAll ? index : -1);

    const s = Math.max(0, Number(clip.startTime) || 0);
    const e = Math.max(s + 0.05, Number(clip.endTime) || s + 0.5);
    const span = e - s;
    setUsagePlayTime(s);

    // v8.2.1: この区間で映る動画が読めていなければ、このタップで読み直して
    // から再生する。待つのは最長8秒で、間に合わない分は読めしだい映る。
    const pendingVideos = clips
      .filter((c) => c && c.startTime < e && c.endTime > s)
      .map((c) => deckMap[c.assetId])
      .filter((a, i, list) => isVideoFramesPending(a) && list.indexOf(a) === i);
    if (pendingVideos.length > 0) {
      await Promise.race([
        Promise.all(pendingVideos.map((a) => ensureVideoFrames(a, { priority: true, retry: a === selectedAsset ? 'user' : true }))),
        new Promise((resolve) => setTimeout(resolve, 8000)),
      ]);
      if (playGenRef.current !== playGen) return;
    }
    setUsagePlaying(true);

    const nodes = [];
    // v7.0.21: abort path for a start invalidated mid-await — stop
    // and disconnect whatever this start already scheduled, and
    // leave the (stopped) player state exactly as the stop left it.
    const abortStart = () => {
      nodes.forEach((n) => {
        try { n.stop?.(); } catch (_) {}
        try { n.disconnect?.(); } catch (_) {}
      });
    };
    // v6.20.29: 区間形式のメイン音源では全体デコード＋連結バッファの保持
    // （ensureMainAudioBuffer）をせず、使用範囲 [s, e) に重なる区間だけを
    // デコードして順に予約する。連結バッファは作らないため、
    // audioData.audioBuffer は null のまま残る。従来形式（単一バッファ）の
    // 遅延登録は従来通り全体デコードする（v6.20.6）。
    // v7.0.6: 自前の区間ループは共通ヘルパー decodeMainSegmentWindow に
    // 寄せた（プロMIX試聴・ボーカル録音と同一経路）。単一ファイル由来の
    // 区間列ではヘルパーが全体デコード（再生予算内）を先に試し、窓1件で
    // 返すため、境界の音切れと境界以降の約51msずれもここで解消する。
    // 連結・予算超過の場合は従来通り区間ごとの窓が返る。
    const usageSegments = getMainSegments(audioData);
    let actx = null;
    let mainReady = false;
    if (usageSegments) {
      actx = await ensureAudioCtx();
      const bgmGain = actx.createGain();
      bgmGain.gain.value = 0.85;
      bgmGain.connect(actx.destination);
      const t0 = actx.currentTime + 0.05;
      let scheduled = 0;
      const wins = (await decodeMainSegmentWindow(audioData, s, e)) || [];
      // v7.0.21: stopped while the window was decoding — do not
      // schedule anything (the gain node is not in `nodes` yet).
      if (playGenRef.current !== playGen) {
        try { bgmGain.disconnect(); } catch (_) {}
        return;
      }
      for (const w of wins) {
        const src = actx.createBufferSource();
        src.buffer = w.buffer;
        src.connect(bgmGain);
        src.start(t0 + (w.from - s), w.from - w.segmentStart, w.to - w.from);
        nodes.push(src);
        scheduled += 1;
      }
      if (scheduled > 0) {
        nodes.push(bgmGain);
        mainReady = true;
      } else {
        try { bgmGain.disconnect(); } catch (_) {}
      }
    } else if (audioData) {
      // v6.20.6: メイン音源が遅延登録なら使用箇所プレビューの前にデコードする
      if (!audioData.audioBuffer) await ensureMainAudioBuffer(audioData);
      // v7.0.21: stopped while the main buffer was decoding.
      if (playGenRef.current !== playGen) return;
      if (audioData.audioBuffer) {
        actx = await ensureAudioCtx();
        const bgmSrc = actx.createBufferSource();
        bgmSrc.buffer = audioData.audioBuffer;
        const bgmGain = actx.createGain();
        bgmGain.gain.value = 0.85;
        bgmSrc.connect(bgmGain);
        bgmGain.connect(actx.destination);
        bgmSrc.start(0, s, Math.min(span, Math.max(0.05, audioData.audioBuffer.duration - s)));
        nodes.push(bgmSrc, bgmGain);
        mainReady = true;
      }
    }
    if (mainReady && actx) {
      if (selectedAsset?.isAudio) await ensureAudioBuffer(selectedAsset);
      // v7.0.21: stopped while the SE buffer was decoding — the
      // BGM sources are already started, so stop them explicitly.
      if (playGenRef.current !== playGen) {
        abortStart();
        return;
      }
      if (selectedAsset?.audioBuffer) {
        const sfxSrc = actx.createBufferSource();
        sfxSrc.buffer = selectedAsset.audioBuffer;
        const sfxGain = actx.createGain();
        sfxGain.gain.value = clip.volume !== undefined ? Math.max(0, Math.min(2, Number(clip.volume))) : 1;
        sfxSrc.connect(sfxGain);
        sfxGain.connect(actx.destination);
        sfxSrc.start(0, 0, Math.min(span, selectedAsset.audioBuffer.duration));
        nodes.push(sfxSrc, sfxGain);
      }
    }
    activeAudioNodesRef.current = nodes;
    wallStartRef.current = performance.now();
    offsetStartRef.current = s;

    const tick = () => {
      const elapsed = (performance.now() - wallStartRef.current) / 1000;
      const curT = offsetStartRef.current + elapsed;
      if (curT >= e) {
        if (chainAll && index + 1 < usageList.length) {
          playUsageSegmentAt(usageList, index + 1, { chainAll: true });
          return;
        }
        setUsagePlayTime(e);
        stopAllPlayers();
        return;
      }
      // v7.0.14: throttle the UI-time state to ~30fps (see
      // MODAL_UI_TICK_MS note). The stage draw effect follows this
      // state, so the modal preview now renders at ~30fps instead of
      // re-rendering the whole modal (asset grid included) per rAF.
      const nowMs = performance.now();
      if (nowMs - lastUiTickRef.current >= MODAL_UI_TICK_MS) {
        lastUiTickRef.current = nowMs;
        setUsagePlayTime(curT);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    // v7.0.14: sentinel milestone + one stage probe per segment
    // start. The probe samples a small region at the clip's evaluated
    // center shortly after the first frames draw: if the asset-side
    // diagnostic says the canvas has pixels but this region stays at
    // background-only, the loss is in compositing, not in the data.
    amLog(
      `[アセット管理] 使用箇所再生開始 #${index + 1}${chainAll ? ' (連続)' : ''} t=${s.toFixed(2)}s ${
        usageSoloOnly ? 'ソロ' : '全層'
      }`
    );
    if (typeof recordLogLine === 'function') {
      const probeToken = ++usageProbeTokenRef.current;
      const probeClip = clip;
      const probeIndex = index;
      setTimeout(() => {
        // v7.0.15: probe failures stay silent (see diagnostic effect).
        try {
        if (usageProbeTokenRef.current !== probeToken) return;
        const canvas = stageCanvasRef.current;
        if (!canvas) return;
        const pt = Math.max(s, Math.min(e - 0.01, s + 0.15));
        const tr = evaluateClipTransform(probeClip, pt);
        // v7.0.21: the stage canvas backing is 360x640 now — convert
        // the stage-logical center into canvas pixels before sampling.
        const stats = sampleStageRegionStats(
          canvas,
          (STAGE_WIDTH / 2 + (Number(tr.x) || 0)) * (canvas.width / STAGE_WIDTH),
          (STAGE_HEIGHT / 2 + (Number(tr.y) || 0)) * (canvas.height / STAGE_HEIGHT)
        );
        if (stats) {
          amLog(
            `[アセット管理] ステージ診断 #${probeIndex + 1}: 中心領域 不透明率 ${stats.opaqueRatio.toFixed(
              2
            )} 色数 ${stats.colorBuckets}`
          );
        }
        } catch (_) {}
      }, 180);
    }
  };

  const handleToggleDigestPlayAllUsages = () => {
    if (usagePlaying && usagePlayQueueIdx >= 0) {
      stopAllPlayers();
      return;
    }
    if (selectedUsages.length === 0) return;
    playUsageSegmentAt(selectedUsages, 0, { chainAll: true });
  };

  const handleToggleSingleUsagePlay = (idx) => {
    const clip = selectedUsages[idx];
    if (!clip) return;
    if (usagePlaying && activeUsageClipId === clip.id && usagePlayQueueIdx < 0) {
      stopAllPlayers();
      return;
    }
    playUsageSegmentAt(selectedUsages, idx, { chainAll: false });
  };

  const handleToggleGroupMembership = (grp, assetId) => {
    const cur = Array.isArray(grp.assetIds) ? grp.assetIds : [];
    const nextIds = cur.includes(assetId) ? cur.filter((id) => id !== assetId) : [...cur, assetId];
    onUpdateAssetGroup?.(grp.id, { assetIds: nextIds });
  };

  const selectedDuration = Math.max(0.05, Number(selectedAsset?.duration) || 1);
  const selectedDims = selectedAsset?.canvas
    ? `${selectedAsset.canvas.width}×${selectedAsset.canvas.height}`
    : selectedAsset?.isText
    ? `${selectedAsset.textStyle?.fontSize || 88}px`
    : selectedAsset?.isShape
    ? `${selectedAsset.shapeStyle?.type || 'shape'}`
    : '';

  // Reusable Asset Picker Content (used inside Floating Window OR Left Split Pane)
  const renderAssetPickerBody = (compact = false) => html`
    <div className="flex flex-col h-full min-h-0">
      <!-- Search & Filter Controls -->
      <div className=${`${compact ? 'p-2 space-y-1.5' : 'p-2.5 space-y-2'} bg-zinc-950/90 border-b border-zinc-800 shrink-0`}>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value=${search}
            onChange=${(e) => setSearch(e.target.value)}
            placeholder="アセット名・歌詞テキストで検索..."
            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 focus:border-sky-500 outline-none text-[11px] text-white select-text"
          />
          ${(assetGroups || []).length > 0 && html`
            <select
              value=${groupFilterId}
              onChange=${(e) => setGroupFilterId(e.target.value)}
              className="max-w-[115px] px-1.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] text-sky-200 font-semibold"
            >
              <option value="all">全グループ</option>
              ${(assetGroups || []).map((ag) => html`
                <option key=${ag.id} value=${ag.id}>${ag.name}</option>
              `)}
            </select>
          `}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          ${[
            { id: 'all', label: `全(${countsByType.all})` },
            { id: 'image', label: `画(${countsByType.image})` },
            { id: 'video', label: `🎬動(${countsByType.video})` },
            { id: 'audio', label: `♪SE(${countsByType.audio})` },
            { id: 'text', label: `T(${countsByType.text})` },
            ...(countsByType.shape > 0 ? [{ id: 'shape', label: `S図(${countsByType.shape})` }] : []),
            { id: 'unused', label: `未(${countsByType.unused})` },
          ].map((f) => html`
            <button
              key=${f.id}
              type="button"
              onClick=${() => setTypeFilter(f.id)}
              className=${`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap shrink-0 ${
                typeFilter === f.id
                  ? 'bg-sky-600 border-sky-400 text-white shadow'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              ${f.label}
            </button>
          `)}
        </div>
      </div>

      <!-- Scrollable Asset Grid -->
      <div className="flex-1 overflow-y-auto p-2">
        ${filteredDeck.length === 0
          ? html`
              <div className="p-5 rounded-xl bg-zinc-950 border border-zinc-800 text-center text-[11px] text-zinc-400">
                条件に一致するアセットがありません
              </div>
            `
          : html`
              <div className=${`grid gap-1.5 ${compact ? 'grid-cols-4' : 'grid-cols-3'}`}>
                ${filteredDeck.map((item) => {
                  const isSel = selectedAsset?.id === item.id;
                  const useCnt = usageMap.get(item.id)?.length || 0;
                  return html`
                    <button
                      key=${item.id}
                      type="button"
                      onClick=${() => setSelectedAssetId(item.id)}
                      className=${`relative aspect-[3/4] rounded-lg overflow-hidden border-2 bg-zinc-950 text-left transition-all ${
                        isSel
                          ? 'border-sky-400 ring-2 ring-sky-400/60 scale-[1.02] z-10'
                          : item.isVideo
                          ? 'border-fuchsia-700/70 hover:border-fuchsia-400'
                          : item.isAudio
                          ? 'border-emerald-700/70 hover:border-emerald-400'
                          : item.isText
                          ? 'border-indigo-700/70 hover:border-indigo-400'
                          : item.isShape
                          ? 'border-pink-700/70 hover:border-pink-400'
                          : 'border-zinc-800 hover:border-zinc-600'
                      }`}
                    >
                      ${item.thumbUrl
                        ? html`<img src=${item.thumbUrl} alt=${item.name} className="w-full h-full object-cover" />`
                        : item.isText
                        ? html`
                            <div
                              style=${{
                                background: 'linear-gradient(155deg, #1e1b4b 0%, #09090b 100%)',
                              }}
                              className="w-full h-full p-1.5 pt-4 pb-5 flex items-center justify-center text-center"
                            >
                              <span
                                style=${{ color: item.textStyle?.color || '#ffffff' }}
                                className="text-[10px] font-black leading-tight line-clamp-3 break-all"
                              >
                                ${item.fullText || item.name}
                              </span>
                            </div>
                          `
                        : html`
                            <div
                              style=${{
                                background: `linear-gradient(135deg, ${item.shapeStyle?.color || '#ec4899'}55, ${item.shapeStyle?.accentColor || '#38bdf8'}44)`,
                              }}
                              className="w-full h-full p-1.5 flex items-center justify-center text-center"
                            >
                              <span className="text-[10px] font-mono font-bold text-white">
                                ${item.shapeStyle?.type || 'SHAPE'}
                              </span>
                            </div>
                          `}

                      <span
                        className=${`absolute top-0.5 left-0.5 px-1 py-0.2 rounded text-[7px] font-mono font-bold ${
                          item.isVideo
                            ? 'bg-fuchsia-600/95 text-white'
                            : item.isAudio
                            ? 'bg-emerald-600/95 text-white'
                            : item.isText
                            ? 'bg-indigo-600/95 text-white'
                            : item.isShape
                            ? 'bg-pink-600/95 text-white'
                            : 'bg-black/75 text-zinc-200'
                        }`}
                      >
                        ${item.isVideo
                          ? `🎬${Number(item.duration || 0).toFixed(1)}s`
                          : item.isAudio
                          ? `♪${Number(item.duration || 0).toFixed(1)}s`
                          : item.isText
                          ? item.isInline
                            ? `T ${Number(item.inlineClip?.startTime || 0).toFixed(1)}s`
                            : 'T'
                          : item.isShape
                          ? `S ${Number(item.inlineClip?.startTime || 0).toFixed(1)}s`
                          : 'IMG'}
                      </span>

                      ${isVideoMissing(item) && html`
                        <span
                          className=${`absolute top-1/2 left-0.5 right-0.5 mt-3 px-1 rounded text-[8px] font-bold text-center ${
                            videoLoadShortLabel(item).startsWith('読込') ? 'bg-black/75 text-fuchsia-200' : 'bg-amber-500 text-zinc-950'
                          }`}
                        >
                          ${videoLoadShortLabel(item)}
                        </span>
                      `}

                      <span
                        className=${`absolute top-0.5 right-0.5 px-1 rounded text-[7px] font-mono font-bold ${
                          useCnt > 0
                            ? 'bg-amber-500/90 text-zinc-950'
                            : 'bg-zinc-900/90 text-zinc-400 border border-zinc-700'
                        }`}
                      >
                        ${useCnt > 0 ? `×${useCnt}` : '未'}
                      </span>

                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-1 pt-2.5 pb-0.5">
                        <div className="text-[9px] font-bold text-white truncate">${item.name}</div>
                      </div>
                    </button>
                  `;
                })}
              </div>
            `}
      </div>
    </div>
  `;

  return html`
    <div className="fixed inset-0 z-[100082] bg-black/90 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-4xl max-h-[94dvh] rounded-2xl bg-zinc-900 border border-sky-500/60 shadow-2xl flex flex-col overflow-hidden">

        <!-- Header -->
        <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex flex-col gap-1.5 shrink-0">
          <!-- v6.18.5: 1行目（タイトル＋常に見える閉じるボタン） -->
          <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white text-[10px] font-black whitespace-nowrap shrink-0 flex items-center gap-1">
              <${Icons.Image} className="w-3 h-3" />
              <span>アセット管理</span>
            </span>
            <span className="text-[11px] font-mono text-zinc-300 truncate">
              全${countsByType.all}点 (T:${countsByType.text} / 未:${countsByType.unused})
            </span>
          </div>
            <button
              type="button"
              onClick=${() => {
                stopAllPlayers();
                amLog('[アセット管理] 閉じた');
                onClose?.();
              }}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 whitespace-nowrap flex items-center gap-1"
              title="閉じる (Esc)"
            >
              <${Icons.X} className="w-3.5 h-3.5" />
              <span>閉じる</span>
            </button>
          </div>

          <!-- 2行目（操作ボタン。狭い画面では折り返す） -->
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <!-- Toggle Floating Picker vs Split Pane -->
            <button
              type="button"
              onClick=${() => {
                setFloatingPickerMode((v) => !v);
                setPickerDockedSide(null);
                setPickerCollapsed(false);
              }}
              className=${`px-2 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap ${
                floatingPickerMode
                  ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                  : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
              }`}
              title="アセット選択一覧を小窓PVのようにフローティング分離するか、固定表示にするか切替"
            >
              ${floatingPickerMode ? '✥ 小窓分離中' : '◫ 左右固定中'}
            </button>

            ${onOpenAssetAdd && html`
              <button
                type="button"
                onClick=${onOpenAssetAdd}
                className="px-2 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 border border-sky-400/70 text-[10px] font-bold text-white whitespace-nowrap"
                title="素材追加の専用画面（まとめて・名前を付けて追加）"
              >
                ＋素材追加
              </button>
            `}
            <label className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-bold text-sky-300 cursor-pointer whitespace-nowrap">
              +画
              <input type="file" accept="image/*" multiple onChange=${onUploadImages} className="hidden" />
            </label>
            <label className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-bold text-fuchsia-300 cursor-pointer whitespace-nowrap">
              +動
              <input type="file" accept="video/*" multiple onChange=${onUploadShortVideos} className="hidden" />
            </label>
            <label className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-bold text-emerald-300 cursor-pointer whitespace-nowrap">
              +SE
              <input type="file" accept="audio/*" multiple onChange=${onUploadShortAudios} className="hidden" />
            </label>
            ${countsByType.unused > 0 && html`
              <button
                type="button"
                onClick=${() => {
                  // v6.18.5: 誤操作防止の確認
                  if (!window.confirm(`タイムラインとサムネイル作成のどちらでも使われていない素材 ${countsByType.unused} 点を削除します。よろしいですか？（元に戻せません）`)) return;
                  const removed = onDeleteUnusedAssets?.() || 0;
                  if (removed > 0) {
                    amLog(`[アセット管理] 未使用削除実行: ${removed}点`);
                    setNotice({ type: 'success', text: `未使用アセット ${removed} 点を一括削除しました` });
                  }
                }}
                className="ml-auto px-2 py-1 rounded-lg bg-zinc-900 hover:bg-rose-950 border border-rose-800/60 text-[10px] font-bold text-rose-300/90 whitespace-nowrap"
                title="タイムラインとサムネイル作成のどちらでも使われていないアセットをまとめて削除"
              >
                未使用削除(${countsByType.unused})
              </button>
            `}
          </div>
        </div>

        ${notice && html`
          <div
            className=${`px-3.5 py-1.5 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
              notice.type === 'error'
                ? 'bg-rose-950/90 border-rose-700/60 text-rose-200'
                : 'bg-emerald-950/90 border-emerald-700/60 text-emerald-200'
            }`}
          >
            <span className="truncate">${notice.text}</span>
            <button type="button" onClick=${() => setNotice(null)} className="px-2 py-0.5 rounded bg-black/30 text-[10px]">
              閉じる
            </button>
          </div>
        `}

        <!-- Main Body -->
        <div
          className=${`flex-1 min-h-0 overflow-hidden ${
            floatingPickerMode
              ? 'flex flex-col'
              : 'grid grid-cols-1 md:grid-cols-[1fr_1.15fr] divide-y md:divide-y-0 md:divide-x divide-zinc-800'
          }`}
        >
          ${!floatingPickerMode && html`
            <div className="min-h-0 overflow-hidden flex flex-col">
              ${renderAssetPickerBody(false)}
            </div>
          `}

          <!-- MAIN INSPECTOR / PREVIEW / USAGE PLAYER PANE -->
          <div
            className=${`flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs bg-zinc-900/60 ${
              floatingPickerMode && !pickerDockedSide && !pickerCollapsed ? 'pb-[320px]' : 'pb-6'
            }`}
          >
            ${!selectedAsset
              ? html`
                  <div className="p-8 text-center text-zinc-400">
                    アセット選択小窓からアセットをタップしてください
                  </div>
                `
              : html`
                  <!-- Quick Prev/Next Stepper + Selected Asset Name / Inline Text Direct Edit -->
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled=${filteredDeck.length <= 1}
                        onClick=${() => handleStepAsset(-1)}
                        className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 border border-zinc-700 text-zinc-200 shrink-0"
                        title="前のアセットへ"
                      >
                        <${Icons.ChevronLeft} className="w-3.5 h-3.5" />
                      </button>

                      ${selectedAsset.isInline && selectedAsset.isText
                        ? html`
                            <input
                              type="text"
                              value=${selectedAsset.fullText || ''}
                              onChange=${(e) => onUpdateInlineClipText?.(selectedAsset.inlineClipId, e.target.value)}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-indigo-600/70 focus:border-indigo-400 outline-none text-white font-bold text-xs select-text"
                              title="テキストクリップの文字列を直接編集"
                            />
                          `
                        : selectedAsset.isInline
                        ? html`
                            <div className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-white font-bold text-xs truncate">
                              ${selectedAsset.name}
                            </div>
                          `
                        : html`
                            <input
                              type="text"
                              value=${selectedAsset.name || ''}
                              onChange=${(e) => onRenameDeckAsset?.(selectedAsset.id, e.target.value)}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 focus:border-sky-400 outline-none text-white font-bold text-xs select-text"
                              title="アセット名を直接編集"
                            />
                          `}

                      <button
                        type="button"
                        disabled=${filteredDeck.length <= 1}
                        onClick=${() => handleStepAsset(1)}
                        className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 border border-zinc-700 text-zinc-200 shrink-0"
                        title="次のアセットへ"
                      >
                        <${Icons.ChevronRight} className="w-3.5 h-3.5" />
                      </button>

                      <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap shrink-0">
                        ${selectedAsset.isVideo
                          ? `🎬 ${selectedDuration.toFixed(1)}s`
                          : selectedAsset.isAudio
                          ? `♪ ${selectedDuration.toFixed(1)}s`
                          : selectedDims}
                      </span>
                    </div>

                    <!-- Preview Mode Tabs -->
                    <div className="grid grid-cols-2 gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                      <button
                        type="button"
                        onClick=${() => {
                          stopAllPlayers();
                          setPreviewTab('asset');
                        }}
                        className=${`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                          previewTab === 'asset'
                            ? 'bg-sky-600 text-white shadow'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        ${selectedAsset.isVideo
                          ? '🎬 動画アセット単体再生'
                          : selectedAsset.isAudio
                          ? '♪ SE音声単体再生'
                          : selectedAsset.isText
                          ? 'T テキスト単体確認'
                          : selectedAsset.isShape
                          ? 'S 図形単体確認'
                          : '🖼 アセット単体確認'}
                      </button>
                      <button
                        type="button"
                        onClick=${() => {
                          stopAllPlayers();
                          setPreviewTab('usage');
                          amLog('[アセット管理] 使用箇所タブ表示');
                        }}
                        className=${`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                          previewTab === 'usage'
                            ? 'bg-amber-500 text-zinc-950 shadow'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        ▶ 使用箇所プレビュー (${selectedUsages.length}箇所)
                      </button>
                    </div>
                  </div>

                  <!-- PREVIEW BOX A: SINGLE ASSET PLAYER / PREVIEW -->
                  ${previewTab === 'asset' && html`
                    <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                      ${selectedAsset.isVideo
                        ? html`
                            <div className="relative mx-auto w-full max-w-[230px] max-h-[250px] rounded-xl overflow-hidden border border-fuchsia-700/60 bg-black flex items-center justify-center">
                              <canvas
                                ref=${videoCanvasRef}
                                className=${`max-w-full max-h-[250px] object-contain ${isVideoMissing(selectedAsset) ? 'hidden' : 'block'}`}
                              />
                              <${VideoLoadPanel}
                                asset=${selectedAsset}
                                onRetry=${(a) => onEnsureVideoFrames?.(a, { priority: true, retry: 'user' })}
                              />
                              <div className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded bg-black/75 font-mono text-[10px] text-fuchsia-200">
                                ${assetPlayTime.toFixed(2)}s / ${selectedDuration.toFixed(2)}s
                              </div>
                            </div>

                            <input
                              type="range"
                              min=${0}
                              max=${Number(selectedDuration.toFixed(2))}
                              step=${0.02}
                              value=${Math.min(selectedDuration, assetPlayTime)}
                              onChange=${(e) => {
                                if (assetPlaying) stopAllPlayers();
                                setAssetPlayTime(Number(e.target.value));
                              }}
                              className="w-full accent-fuchsia-500 cursor-pointer"
                            />

                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <button
                                type="button"
                                onClick=${handleToggleAssetPlay}
                                className=${`px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow ${
                                  assetPlaying
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white'
                                }`}
                              >
                                ${assetPlaying
                                  ? html`<${Icons.Pause} className="w-3.5 h-3.5" />`
                                  : html`<${Icons.Play} className="w-3.5 h-3.5" />`}
                                <span>${assetPlaying ? '停止' : '動画を再生確認'}</span>
                              </button>

                              <div className="flex items-center gap-1.5">
                                <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked=${assetLoop}
                                    onChange=${(e) => setAssetLoop(e.target.checked)}
                                    className="accent-fuchsia-400"
                                  />
                                  <span>ループ</span>
                                </label>
                                <select
                                  value=${assetSpeed}
                                  onChange=${(e) => {
                                    stopAllPlayers();
                                    setAssetSpeed(Number(e.target.value));
                                  }}
                                  className="px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 font-mono text-[10px] text-zinc-200"
                                >
                                  <option value=${0.5}>0.5x</option>
                                  <option value=${1}>1.0x</option>
                                  <option value=${1.5}>1.5x</option>
                                </select>
                              </div>
                            </div>
                          `
                        : selectedAsset.isAudio
                        ? html`
                            <div className="space-y-2 py-2">
                              <div className="relative h-16 rounded-lg bg-zinc-900 border border-emerald-700/50 overflow-hidden flex items-center gap-[2px] px-1">
                                ${(selectedAsset.peaks || []).slice(0, 100).map((p, i) => html`
                                  <div
                                    key=${i}
                                    style=${{ height: `${Math.max(12, Math.round(p * 90))}%` }}
                                    className="flex-1 bg-emerald-400/75 rounded-sm"
                                  />
                                `)}
                                <div
                                  style=${{ left: `${Math.max(0, Math.min(100, (assetPlayTime / selectedDuration) * 100))}%` }}
                                  className="absolute inset-y-0 w-0.5 bg-amber-300 pointer-events-none"
                                />
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick=${handleToggleAssetPlay}
                                  className=${`px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 ${
                                    assetPlaying
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                  }`}
                                >
                                  ${assetPlaying
                                    ? html`<${Icons.Pause} className="w-3.5 h-3.5" />`
                                    : html`<${Icons.Play} className="w-3.5 h-3.5" />`}
                                  <span>${assetPlaying ? '停止' : 'SE音声を再生確認'}</span>
                                </button>
                                <span className="font-mono text-[11px] text-emerald-300">
                                  ${assetPlayTime.toFixed(2)}s / ${selectedDuration.toFixed(2)}s
                                </span>
                              </div>
                            </div>
                          `
                        : selectedAsset.isInline
                        ? html`
                            <div className="mx-auto w-full max-h-[230px] rounded-xl border border-indigo-700/50 bg-black flex items-center justify-center overflow-hidden p-1">
                              <canvas
                                ref=${inlinePreviewCanvasRef}
                                className="max-w-full max-h-[215px] object-contain block"
                              />
                            </div>
                          `
                        : html`
                            <div
                              style=${{
                                backgroundImage:
                                  'linear-gradient(45deg, #18181b 25%, transparent 25%), linear-gradient(-45deg, #18181b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #18181b 75%), linear-gradient(-45deg, transparent 75%, #18181b 75%)',
                                backgroundSize: '16px 16px',
                                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                              }}
                              className="mx-auto w-full max-h-[230px] rounded-xl border border-zinc-800 bg-zinc-900 flex items-center justify-center overflow-hidden p-2"
                            >
                              <img
                                src=${selectedAssetDataUrl}
                                alt=${selectedAsset.name}
                                className="max-w-full max-h-[210px] object-contain block"
                              />
                            </div>
                          `}
                    </div>
                  `}

                  <!-- PREVIEW BOX B: STAGE PREVIEW FOR USAGES ONLY -->
                  ${previewTab === 'usage' && html`
                    <div className="p-2.5 rounded-xl bg-zinc-950 border border-amber-500/40 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                          <button
                            type="button"
                            onClick=${() => setUsageSoloOnly(false)}
                            className=${`px-2 py-0.5 rounded text-[10px] font-bold ${
                              !usageSoloOnly ? 'bg-rose-600 text-white' : 'text-zinc-400'
                            }`}
                          >
                            本番(全層)
                          </button>
                          <button
                            type="button"
                            onClick=${() => setUsageSoloOnly(true)}
                            className=${`px-2 py-0.5 rounded text-[10px] font-bold ${
                              usageSoloOnly ? 'bg-sky-600 text-white' : 'text-zinc-400'
                            }`}
                          >
                            このアセットのみ
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled=${selectedUsages.length === 0}
                          onClick=${handleToggleDigestPlayAllUsages}
                          className=${`px-3 py-1 rounded-lg font-bold text-[11px] flex items-center gap-1 shadow ${
                            usagePlaying && usagePlayQueueIdx >= 0
                              ? 'bg-rose-600 text-white'
                              : 'bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950'
                          }`}
                          title="このアセットが使われている箇所だけを最初から最後まで連続再生します"
                        >
                          ${usagePlaying && usagePlayQueueIdx >= 0
                            ? html`<${Icons.Pause} className="w-3.5 h-3.5" />`
                            : html`<${Icons.Play} className="w-3.5 h-3.5" />`}
                          <span>
                            ${usagePlaying && usagePlayQueueIdx >= 0
                              ? `連続再生中 (${usagePlayQueueIdx + 1}/${selectedUsages.length}) 停止`
                              : `使用箇所だけ連続再生 (${selectedUsages.length}箇所)`}
                          </span>
                        </button>
                      </div>

                      <div
                        style=${{ width: STAGE_WIDTH > STAGE_HEIGHT ? '240px' : '140px', aspectRatio: `${STAGE_WIDTH} / ${STAGE_HEIGHT}` }}
                        className="relative mx-auto max-w-full rounded-xl overflow-hidden border border-zinc-700 bg-black shadow-xl">
                        <canvas
                          ref=${stageCanvasRef}
                          width=${modalStageCanvasSize().width}
                          height=${modalStageCanvasSize().height}
                          className="w-full h-full block"
                        />
                        <div className="absolute bottom-1 left-1 right-1 px-1.5 py-0.5 rounded bg-black/75 font-mono text-[9px] text-amber-200 flex justify-between pointer-events-none">
                          <span>${usagePlayTime.toFixed(2)}s</span>
                          <span>${usageSoloOnly ? 'SOLO' : 'FULL'}</span>
                        </div>
                      </div>
                    </div>
                  `}

                  <!-- USAGES LIST -->
                  <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-amber-200">
                        タイムライン上の使用箇所 (${selectedUsages.length}件)
                      </span>
                      ${selectedUsages.length > 0 && previewTab !== 'usage' && html`
                        <button
                          type="button"
                          onClick=${handleToggleDigestPlayAllUsages}
                          className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-[10px] flex items-center gap-1"
                        >
                          <${Icons.Play} className="w-3 h-3" />
                          <span>使用箇所だけ連続再生</span>
                        </button>
                      `}
                    </div>

                    <!-- v7.0.22: 使用箇所だけを繋げたAI確認用動画の書き出し -->
                    ${selectedAsset && html`
                      <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 p-2 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled=${selectedUsages.length === 0 || exportBusy || !onExportUsageVideo}
                            onClick=${() => setUsageExportConfirmFor(selectedAsset.id)}
                            className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-[10px] flex items-center gap-1"
                            title="この素材が使われている箇所だけを時系列順に繋げた動画を書き出します（本編と同じ描画・音声ミックス）"
                          >
                            <${Icons.Film} className="w-3 h-3" />
                            <span>使用箇所だけのAI確認用動画を書き出す</span>
                          </button>
                          ${exportBusy && html`<span className="text-[10px] text-zinc-400">書き出し中は実行できません</span>`}
                          ${selectedUsages.length === 0 && html`<span className="text-[10px] text-zinc-400">使用箇所がないため書き出せません</span>`}
                        </div>
                        ${usageExportConfirmFor === selectedAsset.id && selectedUsages.length > 0 && html`
                          <div className="rounded bg-zinc-950 border border-sky-800/60 p-2 space-y-1.5">
                            <div className="text-[10px] text-zinc-200 leading-snug">
                              ${`使用箇所 ${selectedUsages.length}件（重なりをまとめて ${usageExportRanges.length}区間）・合計 ${usageExportTotalSec.toFixed(1)}秒を、本編と同じ見た目・音声ミックスで繋げて書き出します。`}
                            </div>
                            <div className="font-mono text-[10px] text-zinc-400 truncate">${usageVideoFileStem(selectedAsset.name || selectedAsset.id)}.mp4</div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick=${() => {
                                  stopAllPlayers();
                                  recordLogLine?.(`[アセット管理] 使用箇所動画の書き出しを開始 (${selectedAsset.name || selectedAsset.id}: ${usageExportRanges.length}区間 / 合計 ${usageExportTotalSec.toFixed(1)}秒)`);
                                  setUsageExportConfirmFor(null);
                                  onExportUsageVideo?.(selectedAsset.id);
                                }}
                                className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px]"
                              >書き出す</button>
                              <button
                                type="button"
                                onClick=${() => setUsageExportConfirmFor(null)}
                                className="px-3 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px]"
                              >やめる</button>
                            </div>
                          </div>
                        `}
                      </div>
                    `}

                    ${selectedUsages.length === 0
                      ? html`
                          <div className="p-3 rounded-lg bg-zinc-900/70 border border-zinc-800 text-center text-[11px] text-zinc-400">
                            ${selectedAsset && timelineAssetIds.has(String(selectedAsset.id))
                              ? 'このアセットは表情の切り替え（差分・まばたき・口パク）で使われています'
                              : selectedAsset && stillUsedIds.has(selectedAsset.id)
                              ? 'このアセットはタイムラインでは使われていませんが、サムネイル作成で使われています'
                              : 'このアセットは現在タイムライン上で使われていません（未使用）'}
                          </div>
                        `
                      : html`
                          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                            ${selectedUsages.map((clip, idx) => {
                              const isThisPlaying = usagePlaying && activeUsageClipId === clip.id;
                              const grpLabel = clip.groupId ? groupNames?.[clip.groupId] || clip.groupId : '';
                              return html`
                                <div
                                  key=${clip.id}
                                  className=${`p-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-1.5 ${
                                    isThisPlaying
                                      ? 'bg-amber-950/40 border-amber-400'
                                      : 'bg-zinc-900/90 border-zinc-800'
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono text-[10px] text-zinc-500 shrink-0">#${idx + 1}</span>
                                    <span
                                      style=${{ backgroundColor: LANE_COLORS[clip.lane] }}
                                      className="px-1 py-0.5 rounded text-[8px] font-bold text-zinc-950 shrink-0"
                                    >
                                      ${LANE_NAMES[clip.lane]}
                                    </span>
                                    <span className="font-mono text-[10px] text-zinc-100 whitespace-nowrap">
                                      ${formatSecRange(clip.startTime, clip.endTime)}
                                    </span>
                                    <span className="font-mono text-[9px] text-amber-300/90 whitespace-nowrap">
                                      Z:${getClipZIndex(clip)}
                                    </span>
                                    ${grpLabel && html`
                                      <span className="px-1 py-0.5 rounded bg-violet-950 border border-violet-700/60 text-[9px] text-violet-200 truncate max-w-[90px]">
                                        ${grpLabel}
                                      </span>
                                    `}
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0 ml-auto">
                                    <button
                                      type="button"
                                      onClick=${() => handleToggleSingleUsagePlay(idx)}
                                      className=${`px-2 py-0.5 rounded font-bold text-[10px] flex items-center gap-0.5 ${
                                        isThisPlaying
                                          ? 'bg-rose-600 text-white'
                                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                      }`}
                                      title="この使用箇所だけをここで再生確認"
                                    >
                                      ${isThisPlaying
                                        ? html`<${Icons.Pause} className="w-2.5 h-2.5" />`
                                        : html`<${Icons.Play} className="w-2.5 h-2.5" />`}
                                      <span>${isThisPlaying ? '停止' : 'この箇所再生'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick=${() => {
                                        stopAllPlayers();
                                        onPlayClipOnMain?.(clip);
                                        onClose?.();
                                      }}
                                      className="px-2 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold text-[10px] whitespace-nowrap"
                                      title="メイン編集画面で選択してその区間を再生"
                                    >
                                      メイン再生
                                    </button>
                                    <button
                                      type="button"
                                      onClick=${() => {
                                        stopAllPlayers();
                                        onJumpToClip?.(clip);
                                        onClose?.();
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] whitespace-nowrap"
                                      title="メイン編集画面でこのクリップを選択して開く"
                                    >
                                      編集
                                    </button>
                                    ${!selectedAsset.isInline && deck.length > 1 && html`
                                      <button
                                        type="button"
                                        onClick=${() => {
                                          if (usageSwapClipId === clip.id) {
                                            setUsageSwapClipId(null);
                                          } else {
                                            // v7.0.21: stop the usage preview BEFORE the
                                            // panel opens. While it plays, the whole
                                            // modal re-renders at ~30fps and the stage
                                            // keeps drawing behind the panel — the
                                            // heaviest background load at the exact
                                            // moment the user opens native UI (the
                                            // select). Restarting is one tap on the
                                            // row's play button. The stop also bumps
                                            // the playback generation, so a start
                                            // still decoding aborts instead of
                                            // beginning behind the panel.
                                            const wasPreviewPlaying = usagePlaying || assetPlaying;
                                            stopAllPlayers();
                                            setUsageSwapClipId(clip.id);
                                            // v7.0.14: sentinel milestone (panel open was
                                            // part of the operations in the crashed session).
                                            amLog(`[アセット管理] 差し替えパネル開: #${idx + 1}`);
                                            // v7.0.21: measurement line — the preview
                                            // flag records whether it WAS playing
                                            // (it has just been stopped above).
                                            const panelStats = collectLoadStats();
                                            if (panelStats) {
                                              amLog(
                                                `[アセット管理] 計測(パネル開): ${panelStats} / プレビュー再生中=${
                                                  wasPreviewPlaying ? 'はい→停止' : 'いいえ'
                                                }`
                                              );
                                            }
                                            const fallback = deck.find((d) => d.id !== selectedAsset.id);
                                            setUsageSwapTargetId(
                                              swapTargetId && swapTargetId !== selectedAsset.id
                                                ? swapTargetId
                                                : fallback?.id || ''
                                            );
                                          }
                                        }}
                                        className=${`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                                          usageSwapClipId === clip.id
                                            ? 'bg-amber-600 text-white'
                                            : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                                        }`}
                                        title="この使用箇所だけ別の素材に差し替える"
                                      >
                                        差し替え
                                      </button>
                                    `}
                                  </div>

                                  ${usageSwapClipId === clip.id && !selectedAsset.isInline && html`
                                    <div
                                      ref=${swapPanelRef}
                                      className="w-full flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-zinc-800/80"
                                    >
                                      <span className="text-[10px] text-amber-300 font-semibold whitespace-nowrap">この箇所の置換先:</span>
                                      <select
                                        value=${usageSwapTargetId}
                                        onFocus=${() => {
                                          // v7.0.21: the crashed sessions ended right
                                          // at this select being opened, but opening
                                          // it was never recorded — the record only
                                          // reached "panel opened". Record the
                                          // focus (with load stats) and the
                                          // confirmed selection so the last user
                                          // operation is pinned either way.
                                          const focusStats = collectLoadStats();
                                          amLog(
                                            `[アセット管理] 差し替えselectフォーカス: #${idx + 1}${
                                              focusStats ? ` / ${focusStats}` : ''
                                            } / プレビュー再生中=${usagePlaying || assetPlaying ? 'はい' : 'いいえ'}`
                                          );
                                        }}
                                        onChange=${(e) => {
                                          setUsageSwapTargetId(e.target.value);
                                          const picked = deck.find((d) => d.id === e.target.value);
                                          amLog(
                                            `[アセット管理] 差し替え置換先選択: #${idx + 1} → ${
                                              picked ? picked.name : e.target.value
                                            }`
                                          );
                                        }}
                                        className="flex-1 min-w-[120px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] text-white"
                                      >
                                        ${deck
                                          .filter((d) => d.id !== selectedAsset.id)
                                          .map((d) => html`
                                            <option key=${d.id} value=${d.id}>
                                              ${d.isVideo ? '🎬 ' : d.isAudio ? '♪ ' : d.isText ? 'T ' : ''}${d.name}
                                            </option>
                                          `)}
                                      </select>
                                      <button
                                        type="button"
                                        disabled=${!usageSwapTargetId}
                                        onClick=${() => {
                                          const target = deck.find((d) => d.id === usageSwapTargetId);
                                          // v7.0.13: パネルを開いている間に置換先が
                                          // 削除されていた場合（未使用削除等）は、
                                          // 無言で閉じずに知らせて選び直せるようにする。
                                          if (!target) {
                                            setNotice({
                                              type: 'error',
                                              text: '置換先の素材が見つかりません。選び直してください',
                                            });
                                            return;
                                          }
                                          onSwapUsageAsset?.(clip.id, usageSwapTargetId);
                                          amLog(`[アセット管理] 1箇所差し替え実行: #${idx + 1} → ${target.name}`);
                                          setUsageSwapClipId(null);
                                          setNotice({
                                            type: 'success',
                                            text: `使用箇所 #${idx + 1} を「${target.name}」に差し替えました`,
                                          });
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap"
                                      >
                                        この箇所だけ置換
                                      </button>
                                    </div>
                                  `}
                                </div>
                              `;
                            })}
                          </div>
                        `}
                  </div>

                  <!-- ASSET MANAGEMENT ACTIONS -->
                  ${selectedAsset.isInline
                    ? html`
                        <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] text-zinc-400">
                            タイムライン直接配置クリップ (${selectedAsset.inlineClipId})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick=${() => {
                                stopAllPlayers();
                                onJumpToClip?.(selectedAsset.inlineClip);
                                onClose?.();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold"
                            >
                              メイン画面で詳細編集
                            </button>
                            <button
                              type="button"
                              onClick=${() => {
                                const ok = window.confirm(`クリップ「${selectedAsset.name}」をタイムラインから削除しますか？`);
                                if (!ok) return;
                                stopAllPlayers();
                                onDeleteClipById?.(selectedAsset.inlineClipId);
                                setNotice({ type: 'success', text: `クリップ「${selectedAsset.name}」を削除しました` });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-rose-950 border border-rose-800/60 text-rose-300 text-[10px] font-bold flex items-center gap-1"
                            >
                              <${Icons.Trash2} className="w-3 h-3" />
                              <span>削除</span>
                            </button>
                          </div>
                        </div>
                      `
                    : html`
                        <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                          <div className="text-[11px] font-bold text-zinc-300">管理操作</div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <label className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-[10px] font-bold cursor-pointer flex items-center gap-1 whitespace-nowrap">
                              <${Icons.FolderOpen} className="w-3 h-3" />
                              <span>別ファイルで差し替え</span>
                              <input
                                type="file"
                                accept="image/*,video/*,audio/*"
                                onChange=${(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) onReplaceDeckAssetWithFile?.(selectedAsset.id, f);
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>

                            <button
                              type="button"
                              onClick=${() => {
                                onDuplicateDeckAsset?.(selectedAsset.id);
                                setNotice({ type: 'success', text: `「${selectedAsset.name}」を複製しました` });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[10px] font-bold flex items-center gap-1"
                            >
                              <${Icons.Copy} className="w-3 h-3" />
                              <span>複製</span>
                            </button>

                            <button
                              type="button"
                              disabled=${deck.length <= 1}
                              onClick=${() => {
                                if (isAssetInUse(selectedAsset.id)) {
                                  const where = [
                                    selectedUsages.length > 0
                                      ? `タイムライン上で ${selectedUsages.length} 箇所`
                                      : timelineAssetIds.has(String(selectedAsset.id))
                                      ? '表情の切り替えで'
                                      : '',
                                    stillUsedIds.has(selectedAsset.id) ? 'サムネイル作成で' : '',
                                  ]
                                    .filter(Boolean)
                                    .join('・');
                                  const ok = window.confirm(
                                    `「${selectedAsset.name}」は${where}使用されています。本当にデッキから削除しますか？`
                                  );
                                  if (!ok) return;
                                }
                                stopAllPlayers();
                                const removedName = selectedAsset.name;
                                onDeleteDeckAsset?.(selectedAsset.id);
                                setNotice({ type: 'success', text: `「${removedName}」を削除しました` });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-rose-950 disabled:opacity-40 border border-rose-800/60 text-rose-300 text-[10px] font-bold flex items-center gap-1 ml-auto"
                            >
                              <${Icons.Trash2} className="w-3 h-3" />
                              <span>削除</span>
                            </button>
                          </div>

                          ${selectedUsages.length > 0 && deck.length > 1 && html`
                            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-zinc-800/80">
                              <span className="text-[10px] text-amber-300 font-semibold whitespace-nowrap">一括置換先:</span>
                              <select
                                value=${swapTargetId}
                                onFocus=${() => {
                                  // v7.0.21: same focus/selection recording as
                                  // the per-usage swap select (see there).
                                  const bulkFocusStats = collectLoadStats();
                                  amLog(
                                    `[アセット管理] 一括置換selectフォーカス${bulkFocusStats ? ` / ${bulkFocusStats}` : ''} / プレビュー再生中=${
                                      usagePlaying || assetPlaying ? 'はい' : 'いいえ'
                                    }`
                                  );
                                }}
                                onChange=${(e) => {
                                  setSwapTargetId(e.target.value);
                                  const picked = deck.find((d) => d.id === e.target.value);
                                  amLog(
                                    `[アセット管理] 一括置換先選択: → ${picked ? picked.name : e.target.value}`
                                  );
                                }}
                                className="flex-1 min-w-[120px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] text-white"
                              >
                                ${deck
                                  .filter((d) => d.id !== selectedAsset.id)
                                  .map((d) => html`
                                    <option key=${d.id} value=${d.id}>
                                      ${d.isVideo ? '🎬 ' : d.isAudio ? '♪ ' : d.isText ? 'T ' : ''}${d.name}
                                    </option>
                                  `)}
                              </select>
                              <button
                                type="button"
                                disabled=${!swapTargetId}
                                onClick=${() => {
                                  onBatchSwapAsset?.(selectedAsset.id, swapTargetId, { onlySelected: false });
                                  amLog(
                                    `[アセット管理] 一括置換実行: 全${selectedUsages.length}箇所 → ${
                                      deck.find((d) => d.id === swapTargetId)?.name || swapTargetId
                                    }`
                                  );
                                  setNotice({ type: 'success', text: `全${selectedUsages.length}箇所の使用クリップを一括置換しました` });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap"
                              >
                                全${selectedUsages.length}箇所を置換
                              </button>
                            </div>
                          `}

                          ${(assetGroups || []).length > 0 && html`
                            <div className="pt-1.5 border-t border-zinc-800/80 space-y-1">
                              <div className="text-[10px] text-zinc-400">所属アセットグループ（タップでON/OFF）:</div>
                              <div className="flex flex-wrap gap-1">
                                ${(assetGroups || []).map((ag) => {
                                  const inGrp = (ag.assetIds || []).includes(selectedAsset.id);
                                  return html`
                                    <button
                                      key=${ag.id}
                                      type="button"
                                      onClick=${() => handleToggleGroupMembership(ag, selectedAsset.id)}
                                      className=${`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                                        inGrp
                                          ? 'bg-sky-600 border-sky-400 text-white'
                                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                                      }`}
                                    >
                                      ${inGrp ? '✓ ' : '+ '}${ag.name}
                                    </button>
                                  `;
                                })}
                              </div>
                            </div>
                          `}
                        </div>
                      `}
                `}
          </div>
        </div>
      </div>

      <!-- FLOATING DETACHED ASSET PICKER WINDOW (小窓PV方式) -->
      ${floatingPickerMode && (
        pickerDockedSide
          ? html`
              <div
                style=${{
                  top: `${pickerGeom.y}px`,
                  ...(pickerDockedSide === 'left' ? { left: 0 } : { right: 0 }),
                }}
                className=${`fixed z-[88] bg-zinc-900/95 border border-sky-400/80 shadow-2xl backdrop-blur-md flex flex-col items-center gap-1.5 py-2 px-1.5 ${
                  pickerDockedSide === 'left' ? 'rounded-r-2xl border-l-0' : 'rounded-l-2xl border-r-0'
                }`}
              >
                <button
                  type="button"
                  onClick=${() => {
                    setPickerDockedSide(null);
                    setPickerCollapsed(false);
                  }}
                  className="px-1.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold flex flex-col items-center gap-0.5 shadow"
                  title="アセット選択小窓を展開"
                >
                  ${pickerDockedSide === 'left'
                    ? html`<${Icons.ChevronRight} className="w-3.5 h-3.5" />`
                    : html`<${Icons.ChevronLeft} className="w-3.5 h-3.5" />`}
                  <span>アセット</span>
                  <span className="font-mono text-[9px] text-sky-100">(${filteredDeck.length})</span>
                </button>
              </div>
            `
          : html`
              <div
                style=${{
                  left: `${pickerGeom.x}px`,
                  top: `${pickerGeom.y}px`,
                  width: `${pickerGeom.w}px`,
                  height: pickerCollapsed ? 'auto' : `${pickerGeom.h}px`,
                }}
                className="fixed z-[88] rounded-2xl overflow-hidden bg-zinc-950/96 border-2 border-sky-500/85 shadow-[0_14px_40px_rgba(0,0,0,0.92)] backdrop-blur-md flex flex-col select-none"
              >
                <!-- Draggable Header Bar -->
                <div
                  onPointerDown=${handlePickerMoveDown}
                  onPointerMove=${handlePickerPointerMove}
                  onPointerUp=${handlePickerPointerUp}
                  className="px-2.5 py-1.5 bg-sky-950/90 border-b border-sky-700/60 flex items-center justify-between gap-1.5 cursor-move touch-none shrink-0"
                  title="ドラッグで自由移動（左右の画面端へ押し込むと最小化）"
                >
                  <div className="flex items-center gap-1.5 min-w-0 pointer-events-none">
                    <span className="text-[10px] font-black text-sky-200 whitespace-nowrap">✥ アセット選択</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-sky-600 text-white font-mono text-[9px] font-bold whitespace-nowrap">
                      ${filteredDeck.length}点
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onPointerDown=${(e) => e.stopPropagation()}>
                    ${!pickerCollapsed && html`
                      <button
                        type="button"
                        onClick=${() => stepPickerHeight(-50)}
                        className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-zinc-200 flex items-center justify-center"
                        title="小窓を低くする"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick=${() => stepPickerHeight(50)}
                        className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-zinc-200 flex items-center justify-center"
                        title="小窓を高くする"
                      >
                        +
                      </button>
                    `}
                    <button
                      type="button"
                      onClick=${() => setPickerCollapsed((v) => !v)}
                      className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-amber-300 flex items-center justify-center"
                      title=${pickerCollapsed ? '展開する' : '折りたたむ'}
                    >
                      ${pickerCollapsed ? '▼' : '▲'}
                    </button>
                    <button
                      type="button"
                      onClick=${() => {
                        const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
                        setPickerDockedSide(pickerGeom.x + pickerGeom.w / 2 < vw / 2 ? 'left' : 'right');
                      }}
                      className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-sky-300 flex items-center justify-center"
                      title="画面端に最小化"
                    >
                      _
                    </button>
                  </div>
                </div>

                <!-- Picker Body -->
                ${!pickerCollapsed && html`
                  <div className="flex-1 min-h-0 relative flex flex-col">
                    ${renderAssetPickerBody(true)}

                    <!-- Bottom-Right Drag Resize Grip -->
                    <div
                      onPointerDown=${handlePickerResizeDown}
                      onPointerMove=${handlePickerPointerMove}
                      onPointerUp=${handlePickerPointerUp}
                      className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize flex items-end justify-end p-0.5 bg-gradient-to-tl from-sky-900/90 via-transparent to-transparent touch-none"
                      title="ドラッグで自由リサイズ"
                    >
                      <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-sky-400 rounded-br-[2px]" />
                    </div>
                  </div>
                `}
              </div>
            `
      )}
    </div>
  `;
}
