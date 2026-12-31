import React, { useState, useEffect, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete, DeleteModeSwitch } from './deleteGuard.js?ver=8.4.2';
import {
  LANE_NAMES,
  LANE_COLORS,
  TRANSITIONS,
  TEXT_ANIMATIONS,
  BLEND_MODES,
  BG_PRESETS,
  SHAPE_TYPES,
  normalizeShapeStyle,
  MAX_COLOR_KEYS,
  getClipZIndex,
  normalizeAssetSwaps,
  normalizeAutoBlink,
  normalizeAutoLipSync,
  normalizeSpringFollow,
  normalizeAutoEyeSaccade,
  normalizeRigLight,
  normalizeFrameStyle,
  FRAME_STYLE_DEFAULTS,
  normalizeBackdropBlur,
  normalizePosterizeFps,
  normalizeBeatMod,
  STAGE_PRESETS,
} from './renderer.js?ver=8.4.2';
import { quantizeTime, normalizeComputedTextStyle } from './audio.js?ver=8.4.2';
import {
  listEffectSetNames,
  normalizeEffectSets,
  normalizeEffectSetName,
  resolveEffectSet,
} from './effectSets.js?ver=8.4.2';
import { FlexBonePanel } from './flexBonePanel.js?ver=8.4.2';
import { SwapMorphPanel } from './swapMorphPanel.js?ver=8.4.2';
import { DyePanel } from './dyePanel.js?ver=8.4.2';
import { normalizeMidiSettings, midiGroupLabels } from './midiMain.js?ver=8.4.2';
import {
  PAD_GRID_PROGRESSIVE_THRESHOLD,
  padGridInitialWindow,
  padGridWindowForVisible,
  padGridWindowNeedsShift,
  padGridIndexMounted,
} from './padGridWindow.js?ver=8.4.2';
import {
  computeExportPlan,
  computeAnimatedImagePlan,
  ANIMATED_IMAGE_FORMATS,
  detectNativeWebpEncodeSupport,
} from './exporter.js?ver=8.4.2';

const html = htm.bind(React.createElement);

// Pad-grid mount window (v6.20.12 progressive mount, v6.20.24
// experiment cap, v6.20.26 production window) lives in
// padGridWindow.js (dependency-free, unit-tested). Decks above the
// threshold render a placeholder cell per item (scroll geometry is
// preserved) and fully mount only a sliding window of at most 360
// cards around the visible range, driven by IntersectionObserver —
// mounting all 1098 cards and decoding every thumbnail at once is
// what killed phone tabs 30-60s after opening a large project.

const BEAT_LENGTH_PRESETS = [
  { label: '1/4拍', mult: 0.25 },
  { label: '1/2拍', mult: 0.5 },
  { label: '1拍', mult: 1 },
  { label: '2拍', mult: 2 },
  { label: '4拍', mult: 4 },
];

const EASING_OPTIONS = [
  { id: 'easeOut', label: 'EaseOut' },
  { id: 'easeIn', label: 'EaseIn' },
  { id: 'easeInOut', label: 'InOut' },
  { id: 'linear', label: 'Linear' },
  { id: 'step', label: '到達で切替' },
  // v7.0.33: イージング拡張。cubicOut は easeOut と同一関数の別名のため
  // ここには出さない（パッチ等で名前が来た場合だけ受理される）。
  { id: 'expoOut', label: 'ExpoOut' },
  { id: 'backOut', label: 'BackOut' },
  { id: 'quartOut', label: 'QuartOut' },
];

const MOTION_PRESETS = [
  { id: 'zoomIn', label: 'ズームイン' },
  { id: 'zoomOut', label: 'ズームアウト' },
  { id: 'panLR', label: '左右パン' },
  { id: 'bounce', label: 'バウンス着地' },
  { id: 'float', label: 'ゆらゆら浮遊' },
];

const TEXT_COLOR_SWATCHES = ['#ffffff', '#f43f5e', '#38bdf8', '#facc15', '#a855f7', '#10b981', '#09090b'];

export function InspectorDeck({
  activeTab,
  setActiveTab,
  selectedClip,
  selectedClipIds,
  groupNames = {},
  effectSets = {},
  onUpdateEffectSets,
  assetGroups = [],
  onRenameGroup,
  onOpenModularModal,
  onLoadLogLine,
  onEnsureVideoFrames,
  onExportGroupPatch,
  onCreateRigClip,
  onApplyRigExpression,
  onApplyRigPose,
  onAutoLoopRigPoses,
  onAutoFitRigScale,
  onSetRigChildrenNativeFit,
  onApplyRigMotionPreset,
  onSyncRigChildrenDuration,
  onDuplicateRigSet,
  onSelectRigFamily,
  onGroupSelected,
  onUngroupSelected,
  onSelectGroupOrSameTime,
  onSelectFromPlayheadOnward,
  onShiftActiveSet,
  currentZIndex,
  currentZMode,
  onSetZIndex,
  onSpreadDye, // v8.2.0
  onSetZMode,
  onBringToFront,
  onSendToBack,
  onNormalizeAllZIndex,
  onDeleteClip,
  onDuplicateClip,
  onSplitClip,
  activeLane,
  padMode,
  setPadMode,
  clips = [],
  deck,
  deckMap,
  onDeleteDeckAsset,
  onDuplicateDeckAsset,
  onUploadShortVideos,
  onUploadShortAudios,
  onBatchSwapAsset,
  onReplaceDeckAssetWithFile,
  onUpdateMidiSettings,
  onUpdateMidiAsset,
  onCreateTextAsset,
  onAddTextClipToTimeline,
  onAddShapeClipToTimeline,
  handlePadDown,
  handlePadUp,
  addOrUpdateKeyframe,
  removeKeyframeAtPlayhead,
  onUpdateNearestKfEasing,
  onApplyMotionPreset,
  currentTransform,
  currentFilters,
  currentColorKeys,
  eyedropperSlotIndex,
  setEyedropperSlotIndex,
  updateSelectedClip,
  audioData,
  currentTime,
  setCurrentTime,
  bpm,
  beatOffset,
  quantizeEnabled,
  lockedLanes,
  bgConfig,
  setBgConfig,
  stageSize,
  onApplyStageSize,
  showSafeZone,
  setShowSafeZone,
  exportConfig,
  setExportConfig,
  exportRange,
  setExportRange,
  exportActive,
  onExportVideo,
  onExportAnimatedImage,
  onOpenAnimatedImageModal,
  onOpenAiLoopModal,
  onCaptureSnapshot,
  onAutoBeatFill,
  onClearAllClips,
}) {
  // Draft state when creating a new text clip
  const [draftText, setDraftText] = useState('DROP!');
  // v8.1.0: ステージサイズ変更の下書き。初期選択は基準点=中央 /
  // 絶対座標 (中心原点の設計と揃い、拡大縮小で絵が勝手に伸びない側)。
  const [stageDraftW, setStageDraftW] = useState(String(stageSize?.width || 720));
  const [stageDraftH, setStageDraftH] = useState(String(stageSize?.height || 1280));
  const [stageAnchor, setStageAnchor] = useState('center');
  const [stageMode, setStageMode] = useState('absolute');
  useEffect(() => {
    setStageDraftW(String(stageSize?.width || 720));
    setStageDraftH(String(stageSize?.height || 1280));
  }, [stageSize?.width, stageSize?.height]);
  // v8.2.2: 解像度の選択肢の寸法は、今の画面サイズ × 倍率で出す
  // （書き出しの実寸と同じ計算。720×1280 では従来の表示と同じ）。
  const stageDimsLabel = (factor) => {
    const even = (v) => Math.max(2, Math.round(v / 2) * 2);
    return `${even((stageSize?.width || 720) * factor)}×${even((stageSize?.height || 1280) * factor)}`;
  };
  const [swapPickerAssetId, setSwapPickerAssetId] = useState('');
  const [swapPaletteGroupId, setSwapPaletteGroupId] = useState('all');
  const [nativeWebpOk, setNativeWebpOk] = useState(null);
  useEffect(() => {
    let alive = true;
    detectNativeWebpEncodeSupport().then((ok) => {
      if (alive) setNativeWebpOk(Boolean(ok));
    });
    return () => {
      alive = false;
    };
  }, []);
  const [draftColor, setDraftColor] = useState('#ffffff');
  const [draftAccentColor, setDraftAccentColor] = useState('#f43f5e');
  const [draftStyle, setDraftStyle] = useState('neon');
  const [draftFont, setDraftFont] = useState('sans');
  const [draftFontSize, setDraftFontSize] = useState(88);
  const [draftExtrudeDepth, setDraftExtrudeDepth] = useState(10);
  const [draftVertical, setDraftVertical] = useState(false);
  // v8.1.7: 新規テキスト用エフェクトセット名の下書き。
  const [draftEffectSet, setDraftEffectSet] = useState('');
  const [effectSetsJsonError, setEffectSetsJsonError] = useState('');
  const [draftTextAnim, setDraftTextAnim] = useState('popChars');
  const [draftAnimSpeed, setDraftAnimSpeed] = useState(1);

  // Custom delta seconds for batch/group time shifting
  const [batchShiftSec, setBatchShiftSec] = useState('0.25');

  // Local state for Auto Beat-Sync Generator
  const [autoBeatStep, setAutoBeatStep] = useState(1);
  const [autoTransition, setAutoTransition] = useState('zoomIn');
  const [autoClearFirst, setAutoClearFirst] = useState(true);
  const [draftShape, setDraftShape] = useState({
    type: 'stripe',
    color: '#f43f5e',
    accentColor: '#38bdf8',
    strokeWidth: 6,
    fillOpacity: 0.85,
    speed: 1.2,
    density: 8,
    width: 720,
    height: 1280,
  });
  const [draftShapeTransform, setDraftShapeTransform] = useState({
    x: 0,
    y: 0,
    zIndex: 20,
    opacity: 1,
    skewX: 0,
    skewY: 0,
  });
  const [swapPanelOpen, setSwapPanelOpen] = useState(false);
  const [swapFromId, setSwapFromId] = useState('');
  const [swapToId, setSwapToId] = useState('');
  const [padAssetGroupFilter, setPadAssetGroupFilter] = useState('all');
  // v6.20.26: scroll-driven mount window for the pad grid (see
  // padGridWindow.js). Only decks above PAD_GRID_PROGRESSIVE_THRESHOLD
  // are windowed; smaller decks render in full immediately. The
  // window state is a {start, end} index range into padItems.
  const [padWindow, setPadWindow] = useState(() => padGridInitialWindow(0));
  const padWindowRef = useRef(padWindow);
  useEffect(() => {
    padWindowRef.current = padWindow;
  }, [padWindow]);
  // The pads tab unmounts the grid on tab switches, so the grid node
  // is tracked in state via a stable callback ref: whenever the grid
  // (re)appears, the IntersectionObserver effect below re-arms.
  const [padGridNode, setPadGridNode] = useState(null);
  const padGridRefCallback = useRef(null);
  if (!padGridRefCallback.current) {
    padGridRefCallback.current = (node) => setPadGridNode(node || null);
  }

  // Pad-grid items with the group filter applied, hoisted out of the
  // template so the window effects can track the total.
  const padItems = (() => {
    if (padAssetGroupFilter === 'all') return deck;
    const grp = (assetGroups || []).find((g) => g.id === padAssetGroupFilter);
    if (!grp) return deck;
    const idSet = new Set(grp.assetIds || []);
    return deck.filter((d) => idSet.has(d.id));
  })();
  const padTotal = Array.isArray(padItems) ? padItems.length : 0;
  const padProgressive = padTotal > PAD_GRID_PROGRESSIVE_THRESHOLD;

  // Restart the window from the top whenever the deck content or
  // the group filter changes (a freshly loaded project mounts its
  // first window instead of decoding everything in the first frame).
  // v7.0.10: a deck ARRAY IDENTITY change alone no longer resets
  // the window. Extraction completions publish by bumping the deck
  // identity with the same asset objects (app.js, batched), and
  // resetting on that yanked the scroll window back to the top
  // once per extracted video. Same length + same asset object at
  // every index = identity-only refresh, keep the window. Load /
  // restore / add / remove / reorder all change the objects or the
  // length, and a group-filter change always resets, so the
  // restart-from-top behaviour is otherwise unchanged.
  const padDeckSeenRef = useRef(null);
  const sameDeckContent = (prev, next) =>
    Array.isArray(prev) &&
    Array.isArray(next) &&
    prev.length === next.length &&
    prev.every((asset, idx) => asset === next[idx]);
  useEffect(() => {
    const seen = padDeckSeenRef.current;
    padDeckSeenRef.current = { deck, filter: padAssetGroupFilter };
    if (seen && seen.filter === padAssetGroupFilter && sameDeckContent(seen.deck, deck)) return;
    setPadWindow(padGridInitialWindow(padTotal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck, padAssetGroupFilter]);

  // v7.0.9: when a card for a lazily-restored video asset becomes a
  // real (mounted) card, start extracting its frames so the card's
  // placeholder thumbnail is replaced with the real first frame.
  // Extraction is promise-cached on the asset (app.js), so repeated
  // window shifts cost nothing; unmounted (placeholder) cards never
  // trigger it, which keeps huge decks cheap to scroll.
  useEffect(() => {
    if (typeof onEnsureVideoFrames !== 'function' || !Array.isArray(padItems)) return;
    const end = Math.min(padWindow.end, padItems.length);
    for (let idx = Math.max(0, padWindow.start); idx < end; idx++) {
      const item = padItems[idx];
      if (item?.isVideo && !Array.isArray(item.frames)) onEnsureVideoFrames(item);
    }
  }, [padWindow, padItems, onEnsureVideoFrames]);

  // v6.20.29: グリッド初期窓のマウント完了をセッション記録へ1行残す
  // （記録のみ）。窓リセットの commit が描画された後（rAF を2回通した
  // 後）に書く。受け手の appendLoadLogLine は、記録中の読み込み以外
  // ではバッファに溜まるだけで永続化されないため、通常の編集操作で
  // 記録が増えることはない。
  const padLogDeckSeenRef = useRef(null);
  useEffect(() => {
    const seen = padLogDeckSeenRef.current;
    padLogDeckSeenRef.current = { deck, filter: padAssetGroupFilter };
    if (seen && seen.filter === padAssetGroupFilter && sameDeckContent(seen.deck, deck)) return undefined;
    if (padTotal <= 0 || typeof onLoadLogLine !== 'function') return undefined;
    let cancelled = false;
    const win = padGridInitialWindow(padTotal);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (cancelled) return;
        onLoadLogLine(`[読込] グリッド初期窓マウント 完了 (初期窓 ${win.end - win.start}/${padTotal}件)`);
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck, padAssetGroupFilter]);

  // Slide the window with scrolling. Every grid cell (mounted card or
  // placeholder) carries data-pad-idx and is observed; the visible
  // index range is rebuilt from the observer entries, and the window
  // shifts only when that range nears a window edge (hysteresis in
  // padGridWindowNeedsShift), moving in chunk-sized steps. The
  // observer is recreated whenever the window moves so the freshly
  // rendered cells are the observed ones; the initial callbacks of a
  // fresh observer re-report the current visibility, and by then the
  // window already covers it with a buffer, so this settles.
  useEffect(() => {
    if (!padProgressive || !padGridNode || typeof IntersectionObserver !== 'function') return undefined;
    const visible = new Set();
    const observer = new IntersectionObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const idx = Number(entry.target?.dataset?.padIdx);
        if (!Number.isFinite(idx)) continue;
        if (entry.isIntersecting) {
          if (!visible.has(idx)) {
            visible.add(idx);
            changed = true;
          }
        } else if (visible.delete(idx)) {
          changed = true;
        }
      }
      if (!changed || visible.size === 0) return;
      let fv = Infinity;
      let lv = -Infinity;
      visible.forEach((i) => {
        if (i < fv) fv = i;
        if (i > lv) lv = i;
      });
      if (padGridWindowNeedsShift(padWindowRef.current, fv, lv, padTotal)) {
        const next = padGridWindowForVisible({ total: padTotal, firstVisible: fv, lastVisible: lv });
        const cur = padWindowRef.current;
        // Skip no-op shifts (a visible range wider than the cap can
        // never be fully covered; recomputing it must not loop).
        if (!cur || next.start !== cur.start || next.end !== cur.end) setPadWindow(next);
      }
    }, { threshold: 0 });
    padGridNode.querySelectorAll('[data-pad-idx]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [padProgressive, padGridNode, padTotal, padWindow]);

  const selectedAsset = selectedClip ? deckMap?.[selectedClip.assetId] : null;
  const selectedTextStyle = selectedClip?.textStyle || selectedAsset?.textStyle || null;
  const selectedShapeStyle = selectedClip?.shapeStyle || selectedAsset?.shapeStyle || null;
  const activeShapeStyle = selectedShapeStyle ? normalizeShapeStyle(selectedShapeStyle) : draftShape;
  const handleShapeFieldChange = (patch) => {
    if (selectedShapeStyle) {
      updateSelectedClip({ shapeStyle: normalizeShapeStyle({ ...selectedShapeStyle, ...patch }) });
    } else {
      setDraftShape((prev) => ({ ...prev, ...patch }));
    }
  };
  const isEditingExistingText = Boolean(selectedClip && selectedTextStyle);

  // Sync draft fields when user selects an existing text clip so switching to "new" keeps comfortable defaults
  useEffect(() => {
    if (selectedTextStyle) {
      setDraftText(selectedTextStyle.text || 'DROP!');
      setDraftColor(selectedTextStyle.color || '#ffffff');
      setDraftAccentColor(selectedTextStyle.accentColor || '#f43f5e');
      setDraftStyle(selectedTextStyle.style || 'neon');
      setDraftFont(selectedTextStyle.font || 'sans');
      setDraftFontSize(selectedTextStyle.fontSize || 88);
      setDraftExtrudeDepth(selectedTextStyle.extrudeDepth ?? 10);
      setDraftVertical(Boolean(selectedTextStyle.vertical));
      setDraftEffectSet(normalizeEffectSetName(selectedClip?.effectSet));
      setDraftTextAnim(selectedClip?.textAnim || 'none');
      setDraftAnimSpeed(selectedClip?.animSpeed || 1);
    }
  }, [selectedClip?.id]);

  const activeTextStyle = isEditingExistingText
    ? selectedTextStyle
    : {
        text: draftText,
        color: draftColor,
        accentColor: draftAccentColor,
        outlineColor: '#09090b',
        style: draftStyle,
        font: draftFont,
        fontSize: draftFontSize,
        vertical: draftVertical,
        extrudeDepth: draftExtrudeDepth,
      };

  const activeTextAnim = isEditingExistingText ? selectedClip.textAnim || 'none' : draftTextAnim;
  const activeAnimSpeed = isEditingExistingText ? selectedClip.animSpeed || 1 : draftAnimSpeed;

  const handleTextFieldChange = (patch) => {
    if (isEditingExistingText) {
      updateSelectedClip({
        textStyle: normalizeComputedTextStyle(
          { ...selectedTextStyle, ...patch },
          { hasEffectSet: Boolean(normalizeEffectSetName(selectedClip?.effectSet)) }
        ),
      });
    } else {
      if (patch.text !== undefined) setDraftText(patch.text);
      if (patch.color !== undefined) setDraftColor(patch.color);
      if (patch.accentColor !== undefined) setDraftAccentColor(patch.accentColor);
      if (patch.style !== undefined) setDraftStyle(patch.style);
      if (patch.font !== undefined) setDraftFont(patch.font);
      if (patch.fontSize !== undefined) setDraftFontSize(patch.fontSize);
      if (patch.vertical !== undefined) setDraftVertical(patch.vertical);
      if (patch.extrudeDepth !== undefined) setDraftExtrudeDepth(patch.extrudeDepth);
    }
  };

  const selectedClipKind = selectedTextStyle
    ? 'text'
    : selectedShapeStyle || selectedAsset?.mediaType === 'midi' || selectedAsset?.isAudio
    ? null
    : selectedAsset?.isVideo || selectedAsset?.mediaType === 'video'
    ? 'video'
    : selectedAsset
    ? 'image'
    : null;

  const handleEffectSetChange = (name) => {
    const clean = normalizeEffectSetName(name);
    if (isEditingExistingText || selectedClip) {
      const patch = { effectSet: clean || null };
      if (selectedTextStyle) {
        patch.textStyle = normalizeComputedTextStyle(selectedTextStyle, {
          hasEffectSet: Boolean(clean),
        });
      }
      updateSelectedClip(patch);
    }
    setDraftEffectSet(clean);
  };

  const renderEffectSetPicker = ({ value, kind, onChange, showJsonEditor = false }) => {
    const clean = normalizeEffectSetName(value);
    const names = listEffectSetNames(effectSets);
    const known = names.some((n) => n.name === clean);
    const resolved = clean ? resolveEffectSet(clean, effectSets, kind) : null;
    return html`
      <div className="bg-zinc-950 p-2 rounded border border-rose-800/50 space-y-1.5">
        <div className="text-[10px] font-bold text-rose-300">エフェクトセット</div>
        <select
          value=${clean}
          onChange=${(e) => onChange(e.target.value)}
          className="w-full px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px]"
        >
          <option value="">なし（通常描画）</option>
          ${clean && !known && html`<option value=${clean}>${clean}（見つかりません）</option>`}
          ${names.map(
            (n) => html`
              <option key=${n.name} value=${n.name}>
                ${n.name}（${n.source === 'project' ? 'プロジェクト' : '組み込み'}）
              </option>
            `
          )}
        </select>
        ${clean && resolved && !resolved.found && html`
          <div className="text-[9px] text-amber-300 leading-snug">
            セットが見つからないため、セットなしで描画されます
          </div>
        `}
        ${resolved?.inapplicable?.length > 0 && html`
          <div className="text-[9px] text-amber-300 leading-snug">
            このクリップ種別に合わないエフェクトは飛ばされます:
            ${resolved.inapplicable.map((fx) => fx.type).join(', ')}
          </div>
        `}
        <div className="text-[9px] text-zinc-500 leading-snug">
          名前付きの順序付きエフェクト列を1属性で適用します。プロジェクト定義は同名の組み込みより優先されます
        </div>
        ${showJsonEditor && html`
          <details className="pt-1">
            <summary className="text-[10px] text-zinc-300 cursor-pointer">プロジェクト定義をJSONで編集</summary>
            <textarea
              key=${JSON.stringify(effectSets || {})}
              id="effect-sets-json"
              defaultValue=${JSON.stringify(effectSets || {}, null, 2)}
              rows=${8}
              className="w-full mt-1 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono"
            ></textarea>
            ${effectSetsJsonError && html`
              <div className="text-[9px] text-amber-300 leading-snug">${effectSetsJsonError}</div>
            `}
            <button
              type="button"
              onClick=${() => {
                const el = document.getElementById('effect-sets-json');
                try {
                  const parsed = JSON.parse(el?.value || '{}');
                  const warnings = [];
                  const normalized = normalizeEffectSets(parsed, warnings);
                  onUpdateEffectSets?.(normalized);
                  setEffectSetsJsonError(warnings.join(' / '));
                } catch (err) {
                  setEffectSetsJsonError(`JSONエラー: ${err.message}`);
                }
              }}
              className="mt-1 px-2 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white text-[10px] font-bold"
            >
              プロジェクト定義を適用
            </button>
          </details>
        `}
      </div>
    `;
  };

  const handleTextAnimChange = (animId) => {
    if (isEditingExistingText) {
      updateSelectedClip({ textAnim: animId });
    } else {
      setDraftTextAnim(animId);
    }
  };

  const handleAnimSpeedChange = (spd) => {
    if (isEditingExistingText) {
      updateSelectedClip({ animSpeed: spd });
    } else {
      setDraftAnimSpeed(spd);
    }
  };


  const currentClipZ = selectedClip
    ? Math.round(currentZIndex !== undefined ? Number(currentZIndex) : getClipZIndex(selectedClip))
    : 0;
  const activeZMode = currentZMode === 'step' ? 'step' : 'linear';
  const zKfCount = Array.isArray(selectedClip?.keyframes)
    ? selectedClip.keyframes.filter((k) => k && k.zIndex !== undefined && k.zIndex !== null).length
    : 0;
  const multiTargetCount = Math.max(1, (selectedClipIds || []).length);

  const renderZIndexBar = (compact = false) => {
    if (!selectedClip) return null;
    return html`
      <div className="bg-zinc-950 p-2 rounded-lg border border-amber-500/40 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <${Icons.Layers} className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[11px] font-bold text-amber-200">
              表示優先度 (Z-index)
            </span>
            ${zKfCount > 0 && html`
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/50 text-[9px] font-mono text-sky-300">
                KF:${zKfCount}
              </span>
            `}
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick=${addOrUpdateKeyframe}
              className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold flex items-center gap-1"
              title="現在のZ-indexと変化方式をキーフレームに記録"
            >
              <${Icons.Diamond} className="w-2.5 h-2.5" />
              <span>Z-KF打刻</span>
            </button>
            <button
              onClick=${() => onSendToBack?.({ applyToSelection: false })}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300"
              title="全要素の中で一番後ろへ"
            >
              最背面へ
            </button>
            <button
              onClick=${() => onBringToFront?.({ applyToSelection: false })}
              className="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-[10px] font-bold text-white"
              title="全要素の中で一番手前へ"
            >
              最前面へ
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick=${() => onSetZIndex?.(currentClipZ - 10)}
            className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300"
          >
            -10
          </button>
          <button
            onClick=${() => onSetZIndex?.(currentClipZ - 1)}
            className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300"
          >
            -1
          </button>
          <input
            type="number"
            min="-999"
            max="9999"
            step="1"
            value=${currentClipZ}
            onChange=${(e) => onSetZIndex?.(Number(e.target.value))}
            className="w-16 px-1.5 py-1 rounded bg-zinc-900 border border-amber-500/50 text-center font-mono text-xs font-bold text-amber-200"
          />
          <button
            onClick=${() => onSetZIndex?.(currentClipZ + 1)}
            className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300"
          >
            +1
          </button>
          <button
            onClick=${() => onSetZIndex?.(currentClipZ + 10)}
            className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300"
          >
            +10
          </button>

          <!-- KF Interpolation Mode Toggle: Linear vs Step -->
          <div className="flex items-center gap-0.5 bg-zinc-900 p-0.5 rounded border border-zinc-800 ml-auto">
            <button
              onClick=${() => onSetZMode?.('linear', { applyToSelection: multiTargetCount > 1 })}
              className=${`px-2 py-0.5 rounded text-[10px] font-semibold ${
                activeZMode === 'linear'
                  ? 'bg-sky-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
              title="キーフレーム間でZ-indexをリニア（連続数値）に変化させます"
            >
              リニア変化
            </button>
            <button
              onClick=${() => onSetZMode?.('step', { applyToSelection: multiTargetCount > 1 })}
              className=${`px-2 py-0.5 rounded text-[10px] font-semibold ${
                activeZMode === 'step'
                  ? 'bg-amber-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
              title="キーフレーム到達の瞬間にパッとZ-indexを切り替えます"
            >
              到達で切替
            </button>
          </div>
        </div>

        ${multiTargetCount > 1 && html`
          <div className="flex justify-end">
            <button
              onClick=${() => onSetZIndex?.(currentClipZ, { applyToSelection: true })}
              className="px-2 py-0.5 rounded bg-violet-600 hover:bg-violet-500 text-[10px] font-bold text-white"
              title="複数選択・同グループ中の全クリップに同じZ-indexを適用"
            >
              選択${multiTargetCount}個に Z:${currentClipZ} を一括適用
            </button>
          </div>
        `}

        ${!compact && html`
          <div className="grid grid-cols-4 gap-1 pt-0.5">
            ${[
              { label: '背景 (0)', z: 0 },
              { label: '中景 (120)', z: 120 },
              { label: 'FX層 (200)', z: 200 },
              { label: '歌詞/最前 (310)', z: 310 },
            ].map((pr) => html`
              <button
                key=${pr.z}
                onClick=${() => onSetZIndex?.(pr.z, { applyToSelection: multiTargetCount > 1 })}
                className=${`py-1 rounded border text-[10px] font-semibold ${
                  currentClipZ === pr.z
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                ${pr.label}
              </button>
            `)}
          </div>
        `}
      </div>
    `;
  };

  const maxDuration = Math.max(0.1, audioData?.duration || 30);
  const beatDur = 60 / Math.max(40, bpm || 128);
  const sixteenthDur = beatDur / 4;

  const isClipLocked = selectedClip ? Boolean(lockedLanes?.[selectedClip.lane]) : false;
  const clipStart = selectedClip?.startTime ?? 0;
  const clipEnd = selectedClip?.endTime ?? 0;
  const clipDur = Math.max(0.05, clipEnd - clipStart);

  const nearestKf = (() => {
    if (!selectedClip?.keyframes?.length) return null;
    const relT = currentTime - selectedClip.startTime;
    let best = null;
    let bestDist = Infinity;
    for (const kf of selectedClip.keyframes) {
      const d = Math.abs(kf.time - relT);
      if (d < bestDist) {
        bestDist = d;
        best = kf;
      }
    }
    return best;
  })();

  const setClipStartPreserveDur = (rawStart) => {
    if (!selectedClip || isClipLocked) return;
    const clampedStart = Math.max(0, Math.min(maxDuration - 0.05, Number(rawStart) || 0));
    const nextEnd = Math.min(maxDuration, clampedStart + clipDur);
    const finalStart = nextEnd - clampedStart < 0.05 ? Math.max(0, maxDuration - 0.05) : clampedStart;
    updateSelectedClip({
      startTime: Number(finalStart.toFixed(4)),
      endTime: Number(Math.max(finalStart + 0.05, nextEnd).toFixed(4)),
    });
  };

  const setClipDuration = (rawDur) => {
    if (!selectedClip || isClipLocked) return;
    const maxAllowedDur = Math.max(0.05, maxDuration - clipStart);
    const clampedDur = Math.max(0.05, Math.min(maxAllowedDur, Number(rawDur) || 0.05));
    updateSelectedClip({
      endTime: Number((clipStart + clampedDur).toFixed(4)),
    });
  };

  const snapStartToPlayhead = () => {
    if (!selectedClip || isClipLocked) return;
    const target = quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled);
    setClipStartPreserveDur(target);
  };

  const snapEndToPlayhead = () => {
    if (!selectedClip || isClipLocked) return;
    const target = quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled);
    const nextEnd = Math.max(clipStart + 0.05, Math.min(maxDuration, target));
    updateSelectedClip({
      endTime: Number(nextEnd.toFixed(4)),
    });
  };

  const filters = currentFilters || selectedClip?.filters || {
    brightness: 100,
    contrast: 100,
    saturate: 100,
    hue: 0,
    blur: 0,
    rgbSplit: 0,
    glitch: 0,
    silhouetteColor: '#000000',
    silhouetteStrength: 0,
  };

  const updateFilter = (key, val) => {
    if (!selectedClip) return;
    updateSelectedClip({
      filters: {
        ...filters,
        [key]: val,
      },
    });
  };

  const audioReactive = selectedClip?.audioReactive || { zoom: 0, glow: 0, glitch: 0, shake: 0 };
  const updateReactive = (key, val) => {
    if (!selectedClip) return;
    updateSelectedClip({
      audioReactive: {
        ...audioReactive,
        [key]: val,
      },
    });
  };

  const colorKeys = Array.isArray(currentColorKeys) ? currentColorKeys : [];

  const handleAddColorKey = () => {
    if (!selectedClip || colorKeys.length >= MAX_COLOR_KEYS) return;
    const next = [
      ...colorKeys.map((ck) => ({ ...ck })),
      {
        id: `ck-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        enabled: true,
        color: '#00ff00',
        tolerance: 20,
        strength: 100,
      },
    ];
    updateSelectedClip({ colorKeys: next }, { saveUndo: true });
    setEyedropperSlotIndex?.(next.length - 1);
  };

  const handleUpdateColorKey = (idx, patch, opts = {}) => {
    if (!selectedClip) return;
    const next = colorKeys.map((ck, i) => (i === idx ? { ...ck, ...patch } : { ...ck }));
    updateSelectedClip({ colorKeys: next }, opts);
  };

  const handleRemoveColorKey = (idx) => {
    if (!selectedClip) return;
    const next = colorKeys.filter((_, i) => i !== idx).map((ck) => ({ ...ck }));
    if (eyedropperSlotIndex === idx) setEyedropperSlotIndex?.(null);
    else if (eyedropperSlotIndex !== null && eyedropperSlotIndex > idx) {
      setEyedropperSlotIndex?.(eyedropperSlotIndex - 1);
    }
    updateSelectedClip({ colorKeys: next }, { saveUndo: true });
  };

  return html`
    <div className="w-full max-w-3xl mx-auto px-2 pb-4">
      <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
        <!-- 6 Single-Line Tabs + Delete -->
        <div className="flex items-center justify-between gap-1 border-b border-zinc-800 pb-2 mb-2.5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              onClick=${() => setActiveTab('pads')}
              className=${`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'pads' ? 'bg-rose-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <${Icons.Zap} className="w-3.5 h-3.5 shrink-0" />
              <span>パッド</span>
            </button>
            <button
              onClick=${() => setActiveTab('text')}
              className=${`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'text' ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <${Icons.Type} className="w-3.5 h-3.5 shrink-0" />
              <span>文字</span>
            </button>
            <button
              onClick=${() => setActiveTab('timing')}
              className=${`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'timing' ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <${Icons.Clock} className="w-3.5 h-3.5 shrink-0" />
              <span>時間・長さ</span>
            </button>
            <button
              onClick=${() => setActiveTab('motion')}
              className=${`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'motion' ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <${Icons.Diamond} className="w-3.5 h-3.5 shrink-0" />
              <span>位置・KF</span>
            </button>
            <button
              onClick=${() => setActiveTab('fx')}
              className=${`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'fx' ? 'bg-amber-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <${Icons.Sparkles} className="w-3.5 h-3.5 shrink-0" />
              <span>繋ぎ・色調</span>
            </button>
            <button
              onClick=${() => setActiveTab('studio')}
              className=${`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'studio' ? 'bg-purple-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <${Icons.Wand2} className="w-3.5 h-3.5 shrink-0" />
              <span>生成・舞台</span>
            </button>
          </div>

          ${selectedClip && html`
            <${DeleteModeSwitch} />
            <button
              onClick=${guardDelete(onDeleteClip)}
              data-del-guard="1"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-rose-950 text-rose-400 shrink-0"
              title="選択クリップを削除"
            >
              <${Icons.Trash2} className="w-3.5 h-3.5" />
            </button>
          `}
        </div>

        <!-- TAB 1: PADS -->
        ${activeTab === 'pads' && html`
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-zinc-400">
                  入力先: <strong className="text-white">${LANE_NAMES[activeLane]}</strong>
                </span>
                <button
                  onClick=${() => setActiveTab('text')}
                  className="px-2 py-0.5 rounded border border-indigo-500/60 bg-indigo-950/60 hover:bg-indigo-900/70 text-[10px] font-semibold text-indigo-200 flex items-center gap-1"
                >
                  <${Icons.Type} className="w-3 h-3" />
                  <span>+文字</span>
                </button>
                <label className="px-2 py-0.5 rounded border border-fuchsia-500/60 bg-fuchsia-950/60 hover:bg-fuchsia-900/70 text-[10px] font-semibold text-fuchsia-200 flex items-center gap-1 cursor-pointer">
                  <${Icons.Film} className="w-3 h-3" />
                  <span>+動画≤10s</span>
                  <input type="file" accept="video/*" multiple onChange=${onUploadShortVideos} className="hidden" />
                </label>
                <label className="px-2 py-0.5 rounded border border-emerald-500/60 bg-emerald-950/60 hover:bg-emerald-900/70 text-[10px] font-semibold text-emerald-200 flex items-center gap-1 cursor-pointer">
                  <${Icons.Volume2} className="w-3 h-3" />
                  <span>+SE音≤3s</span>
                  <input type="file" accept="audio/*" multiple onChange=${onUploadShortAudios} className="hidden" />
                </label>
                <button
                  onClick=${() => {
                    setSwapPanelOpen((v) => {
                      const next = !v;
                      if (next) {
                        const defFrom = selectedClip?.assetId && deckMap?.[selectedClip.assetId] ? selectedClip.assetId : (deck[0]?.id || '');
                        setSwapFromId((cur) => cur || defFrom);
                        const defTo = deck.find((d) => d.id !== defFrom)?.id || defFrom;
                        setSwapToId((cur) => cur || defTo);
                      }
                      return next;
                    });
                  }}
                  className=${`px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 ${
                    swapPanelOpen
                      ? 'bg-amber-500 text-zinc-950 border-amber-300'
                      : 'bg-amber-950/60 hover:bg-amber-900/70 border-amber-500/60 text-amber-200'
                  }`}
                  title="既存クリップの素材をまとめて別の画像・動画に差し替え（例：猫→犬）"
                >
                  <${Icons.ArrowLeftRight} className="w-3 h-3" />
                  <span>一括差し替え</span>
                </button>
              </div>

              <div className="flex gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                <button
                  onClick=${() => setPadMode('switch')}
                  className=${`px-2 py-0.5 rounded text-[11px] ${
                    padMode === 'switch' ? 'bg-zinc-800 text-white font-semibold' : 'text-zinc-400'
                  }`}
                >
                  切替タップ
                </button>
                <button
                  onClick=${() => setPadMode('hold')}
                  className=${`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 ${
                    padMode === 'hold' ? 'bg-zinc-800 text-white font-semibold' : 'text-zinc-400'
                  }`}
                >
                  <${Icons.Hand} className="w-3 h-3" />
                  ホールド発光
                </button>
              </div>
            </div>

            <!-- v3.0.0 Batch Asset Swap Panel (e.g. 猫 -> 犬) -->
            ${swapPanelOpen && html`
              <div className="p-2.5 rounded-lg bg-zinc-950 border border-amber-500/60 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-amber-300 font-bold text-[11px]">
                    <${Icons.ArrowLeftRight} className="w-3.5 h-3.5" />
                    <span>既存クリップの素材まとめて差し替え（タイミング・KF・エフェクト維持）</span>
                  </div>
                  <button
                    onClick=${() => setSwapPanelOpen(false)}
                    className="p-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400"
                  >
                    <${Icons.X} className="w-3 h-3" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="text-[10px] text-zinc-400">差し替え元の素材（例: 猫）</div>
                    <select
                      value=${swapFromId}
                      onChange=${(e) => setSwapFromId(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white"
                    >
                      ${deck.map((d) => {
                        const cnt = clips.filter((c) => c.assetId === d.id).length;
                        return html`<option key=${d.id} value=${d.id}>${d.name} (${cnt}クリップ使用中)</option>`;
                      })}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] text-zinc-400">差し替え先の素材（例: 犬・10秒動画）</div>
                    <select
                      value=${swapToId}
                      onChange=${(e) => setSwapToId(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white"
                    >
                      ${deck.map((d) => html`
                        <option key=${d.id} value=${d.id}>
                          ${d.isVideo ? '🎬 ' : d.isAudio ? '♪ ' : ''}${d.name}
                        </option>
                      `)}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-zinc-800/80">
                  <label className="px-2.5 py-1 rounded bg-sky-950/80 hover:bg-sky-900 border border-sky-500/60 text-[10px] font-bold text-sky-200 cursor-pointer flex items-center gap-1">
                    <${Icons.FolderOpen} className="w-3 h-3" />
                    <span>差し替え元を新ファイルで直接置換</span>
                    <input
                      type="file"
                      accept="image/*,video/*,audio/*"
                      onChange=${(e) => {
                        const f = e.target.files?.[0];
                        if (f && swapFromId) onReplaceDeckAssetWithFile?.(swapFromId, f);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>

                  <div className="flex items-center gap-1.5 ml-auto">
                    ${selectedClip && html`
                      <button
                        disabled=${!swapToId}
                        onClick=${() => onBatchSwapAsset?.(selectedClip.assetId, swapToId, { onlySelected: true })}
                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-[10px] font-semibold text-zinc-200"
                      >
                        選択中(${Math.max(1, (selectedClipIds || []).length)}個)のみ置換
                      </button>
                    `}
                    <button
                      disabled=${!swapFromId || !swapToId || swapFromId === swapToId}
                      onClick=${() => onBatchSwapAsset?.(swapFromId, swapToId, { onlySelected: false })}
                      className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[11px] font-bold shadow"
                    >
                      全${clips.filter((c) => c.assetId === swapFromId).length}件を一括差し替え
                    </button>
                  </div>
                </div>
              </div>
            `}

            ${(assetGroups || []).length > 0 && html`
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick=${() => setPadAssetGroupFilter('all')}
                  className=${`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                    padAssetGroupFilter === 'all'
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  すべて (${deck.length})
                </button>
                ${(assetGroups || []).map((ag) => {
                  const cnt = (ag.assetIds || []).filter((id) => Boolean(deckMap?.[id])).length;
                  const active = padAssetGroupFilter === ag.id;
                  return html`
                    <button
                      key=${ag.id}
                      type="button"
                      onClick=${() => setPadAssetGroupFilter(ag.id)}
                      className=${`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-sky-600 border-sky-400 text-white'
                          : 'bg-zinc-950 border-zinc-800 text-sky-200 hover:bg-zinc-800'
                      }`}
                    >
                      ${ag.name} (${cnt})
                    </button>
                  `;
                })}
                <button
                  type="button"
                  onClick=${onOpenModularModal}
                  className="px-2 py-0.5 rounded-full border border-violet-700/60 bg-violet-950/60 hover:bg-violet-900 text-[10px] text-violet-200 whitespace-nowrap shrink-0 ml-auto"
                >
                  グループ整理
                </button>
              </div>
            `}

            <div ref=${padGridRefCallback.current} className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              ${padItems.map((item, idx) => {
                if (!padGridIndexMounted(padWindow, idx, padTotal)) {
                  // v6.20.26: items outside the mount window keep a
                  // same-geometry placeholder cell (no <img>, so no
                  // thumbnail decodes for them). The grid keeps its
                  // full scroll height, and the observer sees the
                  // cell coming so the window can slide to it.
                  return html`
                    <div
                      key=${item.id}
                      data-pad-idx=${idx}
                      className="relative aspect-[3/4] rounded-lg border-2 border-zinc-800/70 bg-zinc-950"
                    ></div>
                  `;
                }
                const usedCnt = clips.filter((c) => c.assetId === item.id).length;
                return html`
                  <div
                    key=${item.id}
                    data-pad-idx=${idx}
                    className=${`group relative aspect-[3/4] rounded-lg overflow-hidden border-2 bg-zinc-950 ${
                      swapPanelOpen && swapFromId === item.id
                        ? 'border-amber-400 ring-1 ring-amber-400'
                        : item.isVideo
                        ? 'border-fuchsia-600/80 hover:border-fuchsia-400'
                        : item.isAudio
                        ? 'border-emerald-600/80 hover:border-emerald-400'
                        : 'border-zinc-700 hover:border-zinc-500'
                    }`}
                  >
                    <button
                      onPointerDown=${() => handlePadDown(item)}
                      onPointerUp=${handlePadUp}
                      onPointerLeave=${handlePadUp}
                      className="w-full h-full block active:scale-95 transition-transform"
                    >
                      <img src=${item.thumbUrl} alt=${item.name} className="w-full h-full object-cover" />
                      ${(item.isVideo || item.isAudio) && html`
                        <span
                          className=${`absolute top-1 left-1 px-1 py-0.5 rounded text-[8px] font-mono font-bold ${
                            item.isVideo ? 'bg-fuchsia-600/90 text-white' : 'bg-emerald-600/90 text-white'
                          }`}
                        >
                          ${item.isVideo ? `🎬${Number(item.duration || 0).toFixed(1)}s` : `♪${Number(item.duration || 0).toFixed(1)}s`}
                        </span>
                      `}
                      ${item.mediaType === 'midi' && html`
                        <span className="absolute top-1 left-1 px-1 py-0.5 rounded text-[8px] font-mono font-bold bg-indigo-600/90 text-white">
                          🎹${Number(item.duration || 0).toFixed(1)}s
                        </span>
                      `}
                      ${usedCnt > 0 && html`
                        <span className="absolute bottom-5 right-1 px-1 rounded bg-black/75 text-[8px] font-mono text-amber-300">
                          ×${usedCnt}
                        </span>
                      `}
                      <div className="absolute inset-x-0 bottom-0 bg-black/75 px-1 py-0.5 text-[9px] font-medium truncate text-left flex items-center gap-0.5">
                        ${item.isText && html`<span className="text-indigo-300 font-bold">T:</span>`}
                        <span className="truncate">${item.name}</span>
                      </div>
                    </button>

                    <div className="absolute top-1 right-1 flex gap-0.5 opacity-90">
                      <button
                        onClick=${(e) => {
                          e.stopPropagation();
                          setSwapFromId(item.id);
                          const other = deck.find((d) => d.id !== item.id)?.id || item.id;
                          setSwapToId((cur) => (cur && cur !== item.id ? cur : other));
                          setSwapPanelOpen(true);
                        }}
                        className="p-0.5 rounded bg-black/75 text-amber-300 hover:bg-amber-600 hover:text-white"
                        title="この素材を使っているクリップをまとめて差し替え"
                      >
                        <${Icons.ArrowLeftRight} className="w-2.5 h-2.5" />
                      </button>
                      <button
                        onClick=${(e) => {
                          e.stopPropagation();
                          onDuplicateDeckAsset?.(item.id);
                        }}
                        className="p-0.5 rounded bg-black/75 text-sky-300 hover:bg-sky-600 hover:text-white"
                        title="カードを複製"
                      >
                        <${Icons.Copy} className="w-2.5 h-2.5" />
                      </button>
                      ${deck.length > 1 && html`
                        <button
                          onClick=${guardDelete((e) => {
                            e.stopPropagation();
                            onDeleteDeckAsset?.(item.id);
                          })}
                          data-del-guard="1"
                          className="p-0.5 rounded bg-black/75 text-rose-300 hover:bg-rose-600 hover:text-white"
                          title="カードをデッキから削除"
                        >
                          <${Icons.X} className="w-2.5 h-2.5" />
                        </button>
                      `}
                    </div>
                  </div>
                `;
              })}
            </div>
          </div>
        `}

        <!-- TAB 2: TEXT & SUBTITLE STUDIO (Create to Timeline + Live Edit Selected Text Clip + Text Animations) -->
        ${activeTab === 'text' && html`
          <div className="space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-1.5 bg-zinc-950 px-2.5 py-1.5 rounded-lg border border-indigo-700/40">
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                  ${isEditingExistingText ? '選択文字を編集中' : '新規テキスト作成'}
                </span>
                <span className="text-[11px] text-zinc-400">
                  配置先: <strong className="text-zinc-200">${LANE_NAMES[activeLane]}</strong>
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick=${() =>
                    onCreateTextAsset?.({
                      ...activeTextStyle,
                      effectSet: isEditingExistingText ? selectedClip?.effectSet : draftEffectSet,
                      effectSets,
                    })
                  }
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-semibold text-zinc-200"
                  title="音ハメパッドのデッキに保存"
                >
                  + パッド登録
                </button>
                <button
                  onClick=${() =>
                    onAddTextClipToTimeline?.({
                      textStyle: { ...activeTextStyle },
                      effectSet: isEditingExistingText ? selectedClip?.effectSet : draftEffectSet,
                      textAnim: activeTextAnim,
                      animSpeed: activeAnimSpeed,
                    })
                  }
                  className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 shadow"
                >
                  <${Icons.Plus} className="w-3.5 h-3.5" />
                  <span>タイムラインに配置</span>
                </button>
              </div>
            </div>

            <!-- Text Content Input + Orientation -->
            <div className="flex gap-2">
              <textarea
                rows="2"
                value=${activeTextStyle.text}
                onChange=${(e) => handleTextFieldChange({ text: e.target.value })}
                placeholder="表示する文字を入力（改行OK）..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 focus:border-indigo-500 outline-none text-white text-sm font-bold resize-none"
              />
              <div className="flex flex-col gap-1 shrink-0">
                <button
                  onClick=${() => handleTextFieldChange({ vertical: false })}
                  className=${`px-2.5 py-1 rounded border text-[10px] font-semibold ${
                    !activeTextStyle.vertical
                      ? 'bg-indigo-600 border-indigo-500 text-white'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                  }`}
                >
                  横書き
                </button>
                <button
                  onClick=${() => handleTextFieldChange({ vertical: true })}
                  className=${`px-2.5 py-1 rounded border text-[10px] font-semibold ${
                    activeTextStyle.vertical
                      ? 'bg-indigo-600 border-indigo-500 text-white'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                  }`}
                >
                  縦書き
                </button>
              </div>
            </div>

            <!-- v3.2.0 Partial Size Markup Helper -->
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-zinc-400 bg-zinc-950/70 px-2 py-1 rounded border border-zinc-800/80">
              <span>部分サイズ強弱: <code className="text-indigo-300">{倍率:文字}</code> 例: <code className="text-zinc-300">太陽系{0.55:の}</code></span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick=${() => handleTextFieldChange({ text: `${activeTextStyle.text || ''}{0.6:小さく}` })}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-indigo-200 font-mono"
                >
                  +小文字(0.6x)
                </button>
                <button
                  type="button"
                  onClick=${() => handleTextFieldChange({ text: `${activeTextStyle.text || ''}{1.4:大きく}` })}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-200 font-mono"
                >
                  +大文字(1.4x)
                </button>
                <button
                  type="button"
                  onClick=${() => handleTextFieldChange({ text: `${activeTextStyle.text || ''}{漢字|るび}` })}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-emerald-200 font-mono"
                >
                  +ルビ
                </button>
              </div>
            </div>

            <!-- v3.3.0 Tiling & Marquee Controls -->
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-zinc-950 p-1.5 rounded border border-zinc-800 text-[10px]">
              <label className="bg-zinc-900 px-2 py-1 rounded border border-zinc-800">
                <div className="flex justify-between text-zinc-400">
                  <span>横タイル</span>
                  <span className="font-mono text-indigo-300">${Math.max(1, Math.round(Number(activeTextStyle.repeatX ?? 1) || 1))}x</span>
                </div>
                <input
                  type="range"
                  min=${1}
                  max=${8}
                  step=${1}
                  value=${Math.max(1, Math.round(Number(activeTextStyle.repeatX ?? 1) || 1))}
                  onChange=${(e) => handleTextFieldChange({ repeatX: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </label>

              <label className="bg-zinc-900 px-2 py-1 rounded border border-zinc-800">
                <div className="flex justify-between text-zinc-400">
                  <span>縦タイル</span>
                  <span className="font-mono text-indigo-300">${Math.max(1, Math.round(Number(activeTextStyle.repeatY ?? 1) || 1))}y</span>
                </div>
                <input
                  type="range"
                  min=${1}
                  max=${10}
                  step=${1}
                  value=${Math.max(1, Math.round(Number(activeTextStyle.repeatY ?? 1) || 1))}
                  onChange=${(e) => handleTextFieldChange({ repeatY: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </label>

              <label className="bg-zinc-900 px-2 py-1 rounded border border-zinc-800">
                <div className="flex justify-between text-zinc-400">
                  <span>横流れ速度</span>
                  <span className="font-mono text-sky-300">${Math.round(Number(activeTextStyle.marqueeSpeed ?? 0) || 0)}</span>
                </div>
                <input
                  type="range"
                  min=${-300}
                  max=${300}
                  step=${10}
                  value=${Math.round(Number(activeTextStyle.marqueeSpeed ?? 0) || 0)}
                  onChange=${(e) => handleTextFieldChange({ marqueeSpeed: Number(e.target.value) })}
                  className="w-full accent-sky-500"
                />
              </label>

              <label className="bg-zinc-900 px-2 py-1 rounded border border-zinc-800 flex items-center justify-between gap-1 cursor-pointer">
                <span className="text-zinc-300">行交互反転</span>
                <input
                  type="checkbox"
                  checked=${Boolean(activeTextStyle.marqueeAlt)}
                  onChange=${(e) => handleTextFieldChange({ marqueeAlt: e.target.checked })}
                  className="accent-indigo-500"
                />
              </label>

              <label className="bg-zinc-900 px-2 py-1 rounded border border-zinc-800 col-span-2">
                <div className="flex justify-between text-zinc-400">
                  <span>自動折り返し幅 (maxWidth / 0=自動)</span>
                  <span className="font-mono text-emerald-300">${Math.round(Number(activeTextStyle.maxWidth ?? 0) || 0)}px</span>
                </div>
                <input
                  type="range"
                  min=${0}
                  max=${680}
                  step=${10}
                  value=${Math.round(Number(activeTextStyle.maxWidth ?? 0) || 0)}
                  onChange=${(e) => handleTextFieldChange({ maxWidth: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </label>

              <label className="bg-zinc-900 px-2 py-1 rounded border border-zinc-800 col-span-2">
                <div className="flex justify-between text-zinc-400">
                  <span>枠線太さ (strokeWidth / 0=標準)</span>
                  <span className="font-mono text-amber-300">${Number(activeTextStyle.strokeWidth ?? 0)}px</span>
                </div>
                <input
                  type="range"
                  min=${0}
                  max=${48}
                  step=${0.5}
                  value=${Number(activeTextStyle.strokeWidth ?? 0)}
                  disabled=${Boolean(normalizeEffectSetName(isEditingExistingText ? selectedClip?.effectSet : draftEffectSet))}
                  onChange=${(e) => handleTextFieldChange({ strokeWidth: Number(e.target.value) })}
                  className="w-full accent-amber-500 disabled:opacity-40"
                />
              </label>
            </div>

            <!-- Text Animation Selector (8 Real-time Animations) -->
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] text-indigo-300 font-semibold">文字アニメーション</span>
                <span className="text-[10px] text-zinc-400">
                  ※「位置・KF」や「繋ぎ・色調」と重ねがけ可能
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                ${TEXT_ANIMATIONS.map((ta) => html`
                  <button
                    key=${ta.id}
                    onClick=${() => handleTextAnimChange(ta.id)}
                    className=${`px-2 py-1 rounded border text-[10px] ${
                      activeTextAnim === ta.id
                        ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200 font-bold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    ${ta.label}
                  </button>
                `)}
              </div>
            </div>

            <!-- Font, Decoration Style, Size & Speed -->
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                <div className="text-[10px] text-zinc-400 mb-1">書体</div>
                <select
                  value=${activeTextStyle.font || 'sans'}
                  onChange=${(e) => handleTextFieldChange({ font: e.target.value })}
                  className="w-full px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px]"
                >
                  <option value="sans">ゴシック太字</option>
                  <option value="serif">明朝シネマ</option>
                  <option value="rounded">丸ゴシック</option>
                  <option value="mono">デジタル等幅</option>
                </select>
              </div>

              <div className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                <div className="text-[10px] text-zinc-400 mb-1">装飾スタイル</div>
                <select
                  value=${activeTextStyle.style || 'neon'}
                  onChange=${(e) => handleTextFieldChange({ style: e.target.value })}
                  className="w-full px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px]"
                >
                  <option value="neon">ネオン発光</option>
                  <option value="banner">黒帯ボックス</option>
                  <option value="badge">カラーバッジ</option>
                  <option value="outline">太縁取りのみ</option>
                  <option value="shadow">ドロップシャドウ</option>
                  <option value="hollow">完全中抜き (線のみ)</option>
                  <option value="flat">完全フラット (無装飾)</option>
                  <option value="extrude3d">立体押し出し 3D</option>
                </select>
              </div>

              <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>文字サイズ</span>
                  <span>${activeTextStyle.fontSize || 88}px</span>
                </div>
                <input
                  type="range"
                  min=${24}
                  max=${220}
                  value=${activeTextStyle.fontSize || 88}
                  onChange=${(e) => handleTextFieldChange({ fontSize: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </label>

              <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>アニメ速度</span>
                  <span>${Number(activeAnimSpeed).toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min=${0.5}
                  max=${2.5}
                  step=${0.1}
                  value=${activeAnimSpeed}
                  onChange=${(e) => handleAnimSpeedChange(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </label>
            </div>

            ${activeTextStyle.style === 'extrude3d' && html`
              <label className="block bg-zinc-950 p-1.5 rounded border border-indigo-700/50">
                <div className="flex justify-between text-[10px] text-indigo-300 mb-0.5">
                  <span>3D押し出しの厚み（側面色は下の「強調/帯色」を使用）</span>
                  <span className="font-mono">${Math.round(activeTextStyle.extrudeDepth ?? 10)}px</span>
                </div>
                <input
                  type="range"
                  min=${2}
                  max=${28}
                  step=${1}
                  value=${Math.round(activeTextStyle.extrudeDepth ?? 10)}
                  onChange=${(e) => handleTextFieldChange({ extrudeDepth: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </label>
            `}

            <!-- v8.1.6 Text Hard Shadow -->
            <div className="bg-zinc-950 p-2 rounded border border-zinc-800 space-y-1.5">
              <div className="text-[10px] font-bold text-zinc-300">ハードシャドウ（ぼかしなしのオフセット影）</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                    <span>影のずれ X</span>
                    <span className="font-mono">${Math.round(Number(activeTextStyle.shadowOffsetX ?? 0) || 0)}px</span>
                  </div>
                  <input type="range" min=${-256} max=${256} step=${1} disabled=${Boolean(normalizeEffectSetName(isEditingExistingText ? selectedClip?.effectSet : draftEffectSet))} value=${Math.round(Number(activeTextStyle.shadowOffsetX ?? 0) || 0)} onChange=${(e) => handleTextFieldChange({ shadowOffsetX: Number(e.target.value) })} className="w-full accent-zinc-400" />
                </label>
                <label className="block">
                  <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                    <span>影のずれ Y</span>
                    <span className="font-mono">${Math.round(Number(activeTextStyle.shadowOffsetY ?? 0) || 0)}px</span>
                  </div>
                  <input type="range" min=${-256} max=${256} step=${1} disabled=${Boolean(normalizeEffectSetName(isEditingExistingText ? selectedClip?.effectSet : draftEffectSet))} value=${Math.round(Number(activeTextStyle.shadowOffsetY ?? 0) || 0)} onChange=${(e) => handleTextFieldChange({ shadowOffsetY: Number(e.target.value) })} className="w-full accent-zinc-400" />
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-zinc-400">影の色:</span>
                <input
                  type="color"
                  disabled=${Boolean(normalizeEffectSetName(isEditingExistingText ? selectedClip?.effectSet : draftEffectSet))}
                  value=${/^#[0-9a-fA-F]{6}$/.test(String(activeTextStyle.shadowColor || '')) ? activeTextStyle.shadowColor : '#000000'}
                  onChange=${(e) => handleTextFieldChange({ shadowColor: e.target.value })}
                  className="w-6 h-6 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                />
                <span className="text-[9px] text-zinc-500">ずれが両方0でオフになります</span>
              </div>
            </div>


            <!-- v8.1.7 Effect Sets -->
            ${renderEffectSetPicker({
              value: isEditingExistingText ? selectedClip?.effectSet : draftEffectSet,
              kind: 'text',
              onChange: handleEffectSetChange,
            })}
            <label className="block bg-zinc-950 p-2 rounded border border-zinc-800">
              <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                <span>字間 (letterSpacing)</span>
                <span className="font-mono">${Math.round(Number(activeTextStyle.letterSpacing ?? 0) || 0)}px</span>
              </div>
              <input type="range" min=${-20} max=${60} step=${1} disabled=${Boolean(normalizeEffectSetName(isEditingExistingText ? selectedClip?.effectSet : draftEffectSet))} value=${Math.round(Number(activeTextStyle.letterSpacing ?? 0) || 0)} onChange=${(e) => handleTextFieldChange({ letterSpacing: Number(e.target.value) })} className="w-full accent-rose-400 disabled:opacity-40" />
              <div className="text-[9px] text-zinc-500">エフェクトセット適用中はセット側の字間が優先されます。縁取り太さは上の枠線太さ（最大48px）です</div>
            </label>

            ${isEditingExistingText && renderZIndexBar(true)}

            <!-- Colors (Text Color Swatches + Picker + Accent Color) -->
            <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 p-2 rounded border border-zinc-800">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">文字色:</span>
                ${TEXT_COLOR_SWATCHES.map((hex) => html`
                  <button
                    key=${hex}
                    onClick=${() => handleTextFieldChange({ color: hex })}
                    style=${{ backgroundColor: hex }}
                    className=${`w-5 h-5 rounded-full border ${
                      activeTextStyle.color?.toLowerCase() === hex
                        ? 'border-indigo-400 scale-110 ring-1 ring-white'
                        : 'border-zinc-600'
                    }`}
                  />
                `)}
                <input
                  type="color"
                  value=${activeTextStyle.color || '#ffffff'}
                  onChange=${(e) => handleTextFieldChange({ color: e.target.value })}
                  className="w-6 h-6 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                  title="カスタム文字色"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">強調/帯色:</span>
                <input
                  type="color"
                  value=${activeTextStyle.accentColor || '#f43f5e'}
                  onChange=${(e) => handleTextFieldChange({ accentColor: e.target.value })}
                  className="w-6 h-6 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                  title="カラオケ変化・バッジ背景色"
                />
              </div>
            </div>
          </div>
        `}

        <!-- TAB 3: TIMING & DURATION -->
        ${activeTab === 'timing' && html`
          <div className="space-y-2.5 text-xs">
            ${!selectedClip
              ? html`<p className="text-zinc-400 py-4 text-center">タイムライン上のクリップを選択してください</p>`
              : html`
                  <!-- Group & Batch Time Shift Bar -->
                  <div className="bg-violet-950/35 p-2 rounded-lg border border-violet-700/50 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <${Icons.Link2} className="w-3.5 h-3.5 text-violet-300" />
                        <span className="font-bold text-violet-200">
                          グループ・一括前後移動 (${Math.max(1, (selectedClipIds || []).length)}個対象)
                        </span>
                        ${selectedClip.groupId && html`
                          <span className="px-1.5 py-0.5 rounded bg-violet-600/40 text-violet-100 text-[10px] font-mono">
                            ${groupNames?.[selectedClip.groupId] || selectedClip.groupId}
                          </span>
                        `}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick=${onSelectGroupOrSameTime}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-amber-200 font-semibold"
                          title="同じグループ、または同じ開始時刻のルビ・歌詞・訳を一括選択"
                        >
                          同刻一括選択
                        </button>
                        <button
                          onClick=${onSelectFromPlayheadOnward}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-emerald-300 font-semibold"
                          title="再生ヘッド位置以降の全クリップを一括選択"
                        >
                          以降全選択
                        </button>
                        ${(selectedClipIds || []).length >= 2 && html`
                          <button
                            onClick=${onGroupSelected}
                            className="px-2 py-0.5 rounded bg-violet-600 hover:bg-violet-500 text-[10px] text-white font-bold"
                          >
                            グループ化
                          </button>
                        `}
                        ${selectedClip.groupId && html`
                          <button
                            onClick=${onUngroupSelected}
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-rose-950 text-[10px] text-violet-300"
                          >
                            解除
                          </button>
                        `}
                      </div>
                    </div>

                    ${selectedClip.groupId && html`
                      <div className="flex flex-wrap items-center gap-1.5 bg-zinc-950/80 p-1.5 rounded border border-violet-700/40">
                        <span className="text-[10px] text-violet-300 shrink-0">グループ名:</span>
                        <input
                          type="text"
                          value=${groupNames?.[selectedClip.groupId] || ''}
                          placeholder=${selectedClip.groupId}
                          onChange=${(e) => onRenameGroup?.(selectedClip.groupId, e.target.value)}
                          className="flex-1 min-w-[110px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 focus:border-violet-400 outline-none text-[11px] text-white font-semibold select-text"
                        />
                        <button
                          onClick=${() =>
                            onExportGroupPatch?.({
                              groupIds: [selectedClip.groupId],
                              asZip: true,
                              includeAssets: true,
                            })
                          }
                          className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-[10px] text-white font-bold shrink-0"
                          title="このグループだけをパッチZIPとして書き出し"
                        >
                          ZIP書出
                        </button>
                        <button
                          onClick=${onOpenModularModal}
                          className="px-2 py-0.5 rounded bg-violet-700 hover:bg-violet-600 text-[10px] text-white font-semibold shrink-0"
                        >
                          分割管理
                        </button>
                      </div>
                    `}

                    <div className="grid grid-cols-6 gap-1">
                      <button
                        onClick=${() => onShiftActiveSet?.(-beatDur * 4)}
                        className="py-1 rounded bg-zinc-900 hover:bg-violet-900/50 border border-violet-800/50 text-[10px] font-mono text-violet-100"
                      >
                        -1小節
                      </button>
                      <button
                        onClick=${() => onShiftActiveSet?.(-beatDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-violet-900/50 border border-violet-800/50 text-[10px] font-mono text-violet-100"
                      >
                        -1拍
                      </button>
                      <button
                        onClick=${() => onShiftActiveSet?.(-sixteenthDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-violet-900/50 border border-violet-800/50 text-[10px] font-mono text-violet-100"
                      >
                        -1/4拍
                      </button>
                      <button
                        onClick=${() => onShiftActiveSet?.(sixteenthDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-violet-900/50 border border-violet-800/50 text-[10px] font-mono text-violet-100"
                      >
                        +1/4拍
                      </button>
                      <button
                        onClick=${() => onShiftActiveSet?.(beatDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-violet-900/50 border border-violet-800/50 text-[10px] font-mono text-violet-100"
                      >
                        +1拍
                      </button>
                      <button
                        onClick=${() => onShiftActiveSet?.(beatDur * 4)}
                        className="py-1 rounded bg-zinc-900 hover:bg-violet-900/50 border border-violet-800/50 text-[10px] font-mono text-violet-100"
                      >
                        +1小節
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400 shrink-0">任意秒数シフト:</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value=${batchShiftSec}
                        onChange=${(e) => setBatchShiftSec(e.target.value)}
                        className="w-20 px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-center font-mono text-[11px] text-white"
                      />
                      <span className="text-[10px] text-zinc-400">秒</span>
                      <button
                        onClick=${() => {
                          const sec = Math.abs(Number(batchShiftSec) || 0);
                          if (sec > 0) onShiftActiveSet?.(-sec);
                        }}
                        className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-semibold text-amber-200"
                      >
                        ◀ 前へずらす
                      </button>
                      <button
                        onClick=${() => {
                          const sec = Math.abs(Number(batchShiftSec) || 0);
                          if (sec > 0) onShiftActiveSet?.(sec);
                        }}
                        className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-semibold text-sky-200"
                      >
                        後ろへずらす ▶
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 px-2.5 py-1.5 rounded-lg border border-zinc-800">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style=${{ backgroundColor: LANE_COLORS[selectedClip.lane] }}
                      />
                      <span className="font-semibold text-zinc-100 truncate">
                        ${selectedTextStyle?.text || deckMap?.[selectedClip.assetId]?.name || 'CLIP'}
                      </span>
                      ${isClipLocked && html`
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                          ロック中
                        </span>
                      `}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick=${onSplitClip}
                        disabled=${isClipLocked || !(currentTime > clipStart + 0.05 && currentTime < clipEnd - 0.05)}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[10px] text-amber-300 font-semibold"
                      >
                        分割
                      </button>
                      <button
                        onClick=${onDuplicateClip}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300 font-semibold mr-1"
                      >
                        複製
                      </button>
                      ${[0, 1, 2, 3].map((laneIdx) => {
                        const targetLocked = Boolean(lockedLanes?.[laneIdx]);
                        const isCurrentLane = selectedClip.lane === laneIdx;
                        return html`
                          <button
                            key=${laneIdx}
                            disabled=${isClipLocked || targetLocked}
                            onClick=${() => updateSelectedClip({ lane: laneIdx })}
                            className=${`px-1.5 py-0.5 rounded text-[10px] font-bold border disabled:opacity-40 ${
                              isCurrentLane
                                ? 'bg-zinc-800 text-white border-zinc-500'
                                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                            }`}
                          >
                            L${laneIdx + 1}
                          </button>
                        `;
                      })}
                    </div>
                  </div>

                  <div className="bg-zinc-950 p-2 rounded-lg border border-zinc-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] text-zinc-400">開始位置: </span>
                        <strong className="font-mono text-emerald-300">${clipStart.toFixed(2)}s</strong>
                        <span className="text-[10px] font-mono text-zinc-400 ml-1">
                          (${((clipStart - (beatOffset || 0)) / beatDur + 1).toFixed(2)}拍目)
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick=${() => setCurrentTime?.(clipStart)}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                        >
                          頭出し
                        </button>
                        <button
                          disabled=${isClipLocked}
                          onClick=${snapStartToPlayhead}
                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[10px] font-semibold text-white"
                        >
                          現在位置へ移動
                        </button>
                      </div>
                    </div>

                    <input
                      type="range"
                      min=${0}
                      max=${Math.max(0, Number((maxDuration - 0.05).toFixed(2)))}
                      step=${0.01}
                      disabled=${isClipLocked}
                      value=${Number(clipStart.toFixed(2))}
                      onChange=${(e) => setClipStartPreserveDur(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />

                    <div className="grid grid-cols-6 gap-1">
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipStartPreserveDur(clipStart - beatDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        -1拍
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipStartPreserveDur(clipStart - sixteenthDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        -1/4拍
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipStartPreserveDur(clipStart - 0.01)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        -0.01s
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipStartPreserveDur(clipStart + 0.01)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        +0.01s
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipStartPreserveDur(clipStart + sixteenthDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        +1/4拍
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipStartPreserveDur(clipStart + beatDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        +1拍
                      </button>
                    </div>
                  </div>

                  <div className="bg-zinc-950 p-2 rounded-lg border border-zinc-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] text-zinc-400">長さ: </span>
                        <strong className="font-mono text-emerald-300">${clipDur.toFixed(2)}s</strong>
                        <span className="text-[10px] font-mono text-zinc-400 ml-1">
                          (${(clipDur / beatDur).toFixed(2)}拍 / 終了:${clipEnd.toFixed(2)}s)
                        </span>
                      </div>
                      <button
                        disabled=${isClipLocked}
                        onClick=${snapEndToPlayhead}
                        className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[10px] font-semibold text-white"
                      >
                        再生位置まで伸縮
                      </button>
                    </div>

                    <div className="grid grid-cols-5 gap-1">
                      ${BEAT_LENGTH_PRESETS.map((preset) => {
                        const targetDur = beatDur * preset.mult;
                        const isMatched = Math.abs(clipDur - targetDur) < 0.015;
                        return html`
                          <button
                            key=${preset.label}
                            disabled=${isClipLocked}
                            onClick=${() => setClipDuration(targetDur)}
                            className=${`py-1 rounded border text-[10px] font-semibold disabled:opacity-40 ${
                              isMatched
                                ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            ${preset.label}
                          </button>
                        `;
                      })}
                    </div>

                    <input
                      type="range"
                      min=${0.05}
                      max=${Math.max(0.05, Number((maxDuration - clipStart).toFixed(2)))}
                      step=${0.01}
                      disabled=${isClipLocked}
                      value=${Number(clipDur.toFixed(2))}
                      onChange=${(e) => setClipDuration(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />

                    <div className="grid grid-cols-6 gap-1">
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipDuration(clipDur - sixteenthDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        -1/4拍
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipDuration(clipDur - 0.05)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        -0.05s
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipDuration(clipDur - 0.01)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        -0.01s
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipDuration(clipDur + 0.01)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        +0.01s
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipDuration(clipDur + 0.05)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        +0.05s
                      </button>
                      <button
                        disabled=${isClipLocked}
                        onClick=${() => setClipDuration(clipDur + sixteenthDur)}
                        className="py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 text-[10px] font-mono"
                      >
                        +1/4拍
                      </button>
                    </div>
                  </div>
                `}
          </div>
        `}

        <!-- TAB 4: MOTION & KEYFRAMES -->
        ${activeTab === 'motion' && html`
          <div className="space-y-2.5 text-xs">
            ${!selectedClip
              ? html`<p className="text-zinc-400 py-4 text-center">タイムライン上のクリップを選択してください</p>`
              : html`
                  ${renderZIndexBar(false)}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        onClick=${addOrUpdateKeyframe}
                        className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1"
                      >
                        <${Icons.Diamond} className="w-3 h-3" />
                        <span>KF打刻</span>
                      </button>
                      <button
                        onClick=${guardDelete(removeKeyframeAtPlayhead)}
                        data-del-guard="1"
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                      >
                        KF削除
                      </button>
                      <button
                        onClick=${() => updateSelectedClip({ flipX: !selectedClip.flipX })}
                        className=${`p-1.5 rounded border ${
                          selectedClip.flipX
                            ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                            : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                        }`}
                        title="左右反転"
                      >
                        <${Icons.FlipH} className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick=${() => updateSelectedClip({ flipY: !selectedClip.flipY })}
                        className=${`p-1.5 rounded border ${
                          selectedClip.flipY
                            ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                            : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                        }`}
                        title="上下反転"
                      >
                        <${Icons.FlipV} className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick=${() =>
                          updateSelectedClip({
                            x: 0,
                            y: 0,
                            scale: 1,
                            rotation: 0,
                            skewX: 0,
                            skewY: 0,
                            opacity: 1,
                            flipX: false,
                            flipY: false,
                            keyframes: [],
                          })
                        }
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300"
                        title="位置・拡大・回転・KFを初期化"
                      >
                        リセット
                      </button>
                    </div>
                    <span className="text-[11px] text-zinc-400">
                      KF: ${(selectedClip.keyframes || []).length}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    <span className="text-[10px] text-zinc-400 shrink-0">自動KF:</span>
                    ${MOTION_PRESETS.map((mp) => html`
                      <button
                        key=${mp.id}
                        onClick=${() => onApplyMotionPreset?.(mp.id)}
                        className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[10px] text-sky-300 whitespace-nowrap shrink-0"
                      >
                        ${mp.label}
                      </button>
                    `)}
                  </div>

                  ${nearestKf && html`
                    <div className="flex flex-wrap items-center justify-between gap-1.5 bg-zinc-950 px-2 py-1.5 rounded border border-zinc-800">
                      <span className="text-[10px] text-zinc-400">
                        KF補間 (${nearestKf.time.toFixed(2)}s):
                      </span>
                      <div className="flex flex-wrap gap-1">
                        ${EASING_OPTIONS.map((eo) => html`
                          <button
                            key=${eo.id}
                            onClick=${() => onUpdateNearestKfEasing?.(nearestKf.id, eo.id)}
                            className=${`px-1.5 py-0.5 rounded text-[10px] ${
                              (nearestKf.easing || 'easeOut') === eo.id
                                ? 'bg-sky-600 text-white font-semibold'
                                : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            ${eo.label}
                          </button>
                        `)}
                      </div>
                    </div>
                  `}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <label className="bg-zinc-950 p-2 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                        <span>X位置</span>
                        <span>${Math.round(currentTransform?.x || 0)}</span>
                      </div>
                      <input
                        type="range"
                        min=${-360}
                        max=${360}
                        value=${Math.round(currentTransform?.x || 0)}
                        onChange=${(e) => updateSelectedClip({ x: Number(e.target.value) })}
                        className="w-full accent-sky-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-2 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                        <span>Y位置</span>
                        <span>${Math.round(currentTransform?.y || 0)}</span>
                      </div>
                      <input
                        type="range"
                        min=${-640}
                        max=${640}
                        value=${Math.round(currentTransform?.y || 0)}
                        onChange=${(e) => updateSelectedClip({ y: Number(e.target.value) })}
                        className="w-full accent-sky-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-2 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                        <span>拡大率</span>
                        <span>${Math.round((currentTransform?.scale || 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${20}
                        max=${220}
                        value=${Math.round((currentTransform?.scale || 1) * 100)}
                        onChange=${(e) => updateSelectedClip({ scale: Number(e.target.value) / 100 })}
                        className="w-full accent-sky-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-2 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                        <span>回転</span>
                        <span>${Math.round(currentTransform?.rotation || 0)}°</span>
                      </div>
                      <input
                        type="range"
                        min=${-180}
                        max=${180}
                        value=${Math.round(currentTransform?.rotation || 0)}
                        onChange=${(e) => updateSelectedClip({ rotation: Number(e.target.value) })}
                        className="w-full accent-sky-500"
                      />
                    </label>
                  </div>

                  <!-- v3.3.0 Independent scaleX / scaleY -->
                  <div className="grid grid-cols-2 gap-2">
                    <label className="bg-zinc-950 p-2 rounded border border-cyan-800/40">
                      <div className="flex justify-between text-[10px] text-cyan-300 mb-1">
                        <span>横倍率 (scaleX / 長体・平体)</span>
                        <span>${Math.round((currentTransform?.scaleX ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${25}
                        max=${250}
                        value=${Math.round((currentTransform?.scaleX ?? 1) * 100)}
                        onChange=${(e) => updateSelectedClip({ scaleX: Number(e.target.value) / 100 })}
                        className="w-full accent-cyan-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-2 rounded border border-cyan-800/40">
                      <div className="flex justify-between text-[10px] text-cyan-300 mb-1">
                        <span>縦倍率 (scaleY / 長体・平体)</span>
                        <span>${Math.round((currentTransform?.scaleY ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${25}
                        max=${250}
                        value=${Math.round((currentTransform?.scaleY ?? 1) * 100)}
                        onChange=${(e) => updateSelectedClip({ scaleY: Number(e.target.value) / 100 })}
                        className="w-full accent-cyan-500"
                      />
                    </label>
                  </div>

                  <!-- v2.10.0 Shear / Skew Deformation -->
                  <div className="grid grid-cols-2 gap-2">
                    <label className="bg-zinc-950 p-2 rounded border border-fuchsia-800/40">
                      <div className="flex justify-between text-[10px] text-fuchsia-300 mb-1">
                        <span>傾きX (シアー横)</span>
                        <span>${Math.round(currentTransform?.skewX || 0)}°</span>
                      </div>
                      <input
                        type="range"
                        min=${-75}
                        max=${75}
                        value=${Math.round(currentTransform?.skewX || 0)}
                        onChange=${(e) => updateSelectedClip({ skewX: Number(e.target.value) })}
                        className="w-full accent-fuchsia-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-2 rounded border border-fuchsia-800/40">
                      <div className="flex justify-between text-[10px] text-fuchsia-300 mb-1">
                        <span>傾きY (シアー縦)</span>
                        <span>${Math.round(currentTransform?.skewY || 0)}°</span>
                      </div>
                      <input
                        type="range"
                        min=${-75}
                        max=${75}
                        value=${Math.round(currentTransform?.skewY || 0)}
                        onChange=${(e) => updateSelectedClip({ skewY: Number(e.target.value) })}
                        className="w-full accent-fuchsia-500"
                      />
                    </label>
                  </div>

                  <!-- v3.0.2 Opacity Slider (KF-interpolated) -->
                  <div className="bg-zinc-950 p-2 rounded border border-zinc-800">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-1">
                      <span>不透明度 (透明度・KF補間対応)</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick=${() => updateSelectedClip({ opacity: 0 })}
                          className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] text-zinc-300"
                        >
                          0%
                        </button>
                        <button
                          type="button"
                          onClick=${() => updateSelectedClip({ opacity: 0.5 })}
                          className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] text-zinc-300"
                        >
                          50%
                        </button>
                        <button
                          type="button"
                          onClick=${() => updateSelectedClip({ opacity: 1 })}
                          className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] text-zinc-300"
                        >
                          100%
                        </button>
                        <span className="font-mono text-sky-300 w-8 text-right">${Math.round((currentTransform?.opacity ?? 1) * 100)}%</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${100}
                      value=${Math.round((currentTransform?.opacity ?? 1) * 100)}
                      onChange=${(e) => updateSelectedClip({ opacity: Number(e.target.value) / 100 })}
                      className="w-full accent-sky-500"
                    />
                  </div>

                  <!-- v8.4.0: しなるボーン -->
                  <${FlexBonePanel}
                    key=${`flex-${selectedClip.id}`}
                    clip=${selectedClip}
                    deckMap=${deckMap}
                    currentTime=${currentTime}
                    updateClip=${updateSelectedClip}
                    setCurrentTime=${setCurrentTime}
                  />

                  <!-- v6.0.0: Parent Rig Hierarchy & Differential Asset Swaps / Auto-Blink / Auto-LipSync -->
                  <div className="p-2.5 rounded-lg bg-zinc-950/90 border border-cyan-700/50 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold text-cyan-200">親子リグ階層 ＆ 差分切替 (v6.0)</span>
                      <button
                        type="button"
                        onClick=${() => onCreateRigClip?.({ attachSelected: !selectedClip.isRig })}
                        className="px-2 py-0.5 rounded bg-cyan-700 hover:bg-cyan-600 text-[10px] font-bold text-white"
                        title="選択中クリップを子パーツとして束ねる親リグ（全体移動の基準点）を作成"
                      >
                        ${selectedClip.isRig ? '+ 新規親リグ作成' : '+ 選択パーツの親リグ作成'}
                      </button>
                    </div>

                    ${selectedClip.isRig && html`
                      <div className="space-y-1.5">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[10px] text-zinc-400 shrink-0">リグ名:</span>
                            <input
                              type="text"
                              value=${selectedClip.rigName || ''}
                              onChange=${(e) => updateSelectedClip({ rigName: e.target.value })}
                              placeholder="例: 顔リグ 1"
                              className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick=${() => onSyncRigChildrenDuration?.(selectedClip.id)}
                            className="px-2 py-1 rounded bg-emerald-800 hover:bg-emerald-700 text-[10px] font-bold text-emerald-100 shrink-0"
                            title="この親リグの開始/終了時刻に合わせて、全子パーツの長さを一括同期"
                          >
                            📏 子パーツ尺を同期
                          </button>
                          <button
                            type="button"
                            onClick=${() => onDuplicateRigSet?.(selectedClip.id)}
                            className="px-2 py-1 rounded bg-indigo-800 hover:bg-indigo-700 text-[10px] font-bold text-indigo-100 shrink-0"
                            title="親リグと配下の全子パーツ・表情プリセットを丸ごと別シーン用に複製"
                          >
                            🎭 リグ一式複製
                          </button>
                          <button
                            type="button"
                            onClick=${() => onSelectRigFamily?.(selectedClip.id)}
                            className="px-2 py-1 rounded bg-sky-800 hover:bg-sky-700 text-[10px] font-bold text-sky-100 shrink-0"
                            title="親リグと全子パーツをタイムライン上で一括選択"
                          >
                            🔗 親子一括選択
                          </button>
                          <button
                            type="button"
                            onClick=${() => {
                              const isOn = Number(selectedClip.audioReactive?.zoom || 0) > 0.05;
                              updateSelectedClip({
                                audioReactive: isOn
                                  ? { ...(selectedClip.audioReactive || {}), zoom: 0, shake: 0 }
                                  : { ...(selectedClip.audioReactive || {}), zoom: 0.28, shake: 0.1 },
                              });
                            }}
                            className=${`px-2 py-1 rounded text-[10px] font-bold shrink-0 border ${
                              Number(selectedClip.audioReactive?.zoom || 0) > 0.05
                                ? 'bg-rose-600 border-rose-400 text-white'
                                : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                            }`}
                            title="親リグ全体を楽曲の音圧に合わせてバウンス連動"
                          >
                            🎵 音圧バウンス
                          </button>
                          <button
                            type="button"
                            onClick=${() => onAutoFitRigScale?.(selectedClip.id)}
                            className="px-2 py-1 rounded bg-cyan-800 hover:bg-cyan-700 text-[10px] font-bold text-cyan-100 shrink-0"
                            title="リグ全体が大きすぎる/見切れている時に画面内へ自動縮小フィット"
                          >
                            📐 画面フィット
                          </button>
                          <button
                            type="button"
                            onClick=${() => onSetRigChildrenNativeFit?.(selectedClip.id, 'native')}
                            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-cyan-700/60 text-[10px] font-bold text-cyan-200 shrink-0"
                            title="小さいパーツ画像が強制拡大されないよう配下パーツを原寸(native)描画へ一括切替"
                          >
                            🧩 子を原寸化
                          </button>
                          </div>
                        </div>
                      </div>
                    `}

                    <!-- v6.3.0: BPM-Synced Rig Motion Presets -->
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-cyan-300">BPM同期リグモーション (1タップKF生成)</span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                        ${[
                          ['breath', '🫁 呼吸'],
                          ['nod', '🎵 ビート頷き'],
                          ['sway', '💃 リズム横揺れ'],
                          ['float', '☁ ふわふわ浮遊'],
                        ].map(([pid, plbl]) => html`
                          <button
                            key=${pid}
                            type="button"
                            onClick=${() => onApplyRigMotionPreset?.(selectedClip.id, pid)}
                            className="px-1.5 py-1 rounded bg-cyan-950/70 hover:bg-cyan-800 border border-cyan-700/60 text-[10px] font-bold text-cyan-100"
                          >
                            ${plbl}
                          </button>
                        `)}
                      </div>
                    </div>

                    <!-- v6.3.0: 1-Tap Rig Expression Preset Stamp (when Rig or its child is selected) -->
                    ${(() => {
                      // Walk up parentId chain to find the root Rig (supports multi-level bone trees)
                      let cur = selectedClip;
                      let targetRig = selectedClip.isRig ? selectedClip : null;
                      const seen = new Set([selectedClip.id]);
                      while (cur?.parentId && !seen.has(cur.parentId)) {
                        const parent = (clips || []).find((c) => c.id === cur.parentId);
                        if (!parent) break;
                        seen.add(parent.id);
                        if (parent.isRig) targetRig = parent;
                        cur = parent;
                      }
                      const hasExpr = Boolean(targetRig && Array.isArray(targetRig.expressions) && targetRig.expressions.length > 0);
                      const hasPose = Boolean(targetRig && Array.isArray(targetRig.poses) && targetRig.poses.length > 0);
                      if (!hasExpr && !hasPose) return null;
                      return html`
                        <div className="space-y-1.5">
                          ${hasExpr && html`
                            <div className="p-2 rounded bg-fuchsia-950/30 border border-fuchsia-700/50 space-y-1">
                              <div className="text-[10px] font-bold text-fuchsia-200">
                                😊 表情プリセット一括打刻（現在位置へ全パーツ同時切替）
                              </div>
                              <div className="flex flex-wrap gap-1">
                                ${targetRig.expressions.map((ex, idx) => html`
                                  <button
                                    key=${ex.id || idx}
                                    type="button"
                                    onClick=${() => onApplyRigExpression?.(targetRig.id, ex)}
                                    className="px-2 py-0.5 rounded bg-fuchsia-700 hover:bg-fuchsia-600 text-[10px] font-bold text-white"
                                  >
                                    ${ex.name}
                                  </button>
                                `)}
                              </div>
                            </div>
                          `}
                          ${hasPose && html`
                            <div className="p-2 rounded bg-emerald-950/30 border border-emerald-700/50 space-y-1">
                              <div className="text-[10px] font-bold text-emerald-200">
                                🕺 ポーズプリセット一括打刻（現在位置へ全ボーンKF同時打刻）
                              </div>
                              <div className="flex flex-wrap gap-1">
                                ${targetRig.poses.map((p, idx) => html`
                                  <button
                                    key=${p.id || idx}
                                    type="button"
                                    onClick=${() => onApplyRigPose?.(targetRig.id, p)}
                                    className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-[10px] font-bold text-white"
                                  >
                                    ${p.name}
                                  </button>
                                `)}
                              </div>
                              ${targetRig.poses.length >= 2 && html`
                                <div className="pt-1.5 mt-1 border-t border-emerald-800/50 flex flex-wrap items-center gap-1">
                                  <span className="text-[9px] font-bold text-emerald-300">🔁 BPM自動ポーズループ:</span>
                                  ${[1, 2, 4].map((b) => html`
                                    <button
                                      key=${b}
                                      type="button"
                                      onClick=${() => onAutoLoopRigPoses?.(targetRig.id, b)}
                                      className="px-1.5 py-0.5 rounded bg-emerald-900/90 hover:bg-emerald-700 border border-emerald-600/60 text-[9px] font-bold text-emerald-100"
                                      title=${`保存済みポーズ${targetRig.poses.length}種を${b}拍ごとに全尺ループ生成`}
                                    >
                                      ${b}拍ごと
                                    </button>
                                  `)}
                                </div>
                              `}
                            </div>
                          `}
                        </div>
                      `;
                    })()}

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400 shrink-0">親クリップ (追従先):</span>
                      <select
                        value=${selectedClip.parentId || ''}
                        onChange=${(e) => updateSelectedClip({ parentId: e.target.value || '' })}
                        className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-cyan-100"
                      >
                        <option value="">なし (ステージ基準)</option>
                        ${(clips || [])
                          .filter((c) => c.id !== selectedClip.id)
                          .map((c) => {
                            const lbl = c.isRig
                              ? `[RIG] ${c.rigName || c.id}`
                              : c.textStyle?.text
                              ? `[文字] ${c.textStyle.text.slice(0, 14)}`
                              : deckMap?.[c.assetId]?.name || c.id;
                            return html`<option key=${c.id} value=${c.id}>${lbl}</option>`;
                          })}
                      </select>
                    </div>

                    ${selectedClip.isRig && html`
                      <!-- v6.17.0: Rig-level draw order (rigZOrder) -->
                      <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1">
                        <label className="flex items-center justify-between text-[10px] font-bold text-amber-200 cursor-pointer">
                          <span>🧍 リグ単位で前後を決める（パーツは相対で追従）</span>
                          <input
                            type="checkbox"
                            checked=${Boolean(selectedClip.rigZOrder)}
                            onChange=${(e) => updateSelectedClip({ rigZOrder: e.target.checked ? true : undefined })}
                            className="accent-amber-400"
                          />
                        </label>
                        ${selectedClip.rigZOrder
                          ? html`
                              <div className="text-[9px] text-zinc-400 leading-snug">
                                このリグのパーツは、リグの <span className="font-mono text-amber-300">Z:${currentClipZ}</span> の位置にまとめて描かれます（リグ内の並びは各パーツのZ）。
                                前後の入れ替えは、このリグを選んだまま「モーション」タブの「表示優先度 (Z-index)」で値を変えて「Z-KF打刻」（到達で切替）。
                                別レーンの子（追従テロップ等）は対象外です。
                              </div>
                            `
                          : html`
                              <div className="text-[9px] text-zinc-500 leading-snug">
                                OFFのときはパーツごとのZで全体と並びます（複数キャラが重なると、パーツ同士が混ざって描かれます。擬似ライト影も、他のキャラのパーツが間に挟まるとそこで途切れ、ほとんど見えなくなります）。
                              </div>
                            `}
                      </div>
                      <!-- v6.15.0: Pseudo Light Shadow (rigLight) -->
                      <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                        <label className="flex items-center justify-between text-[10px] font-bold text-sky-200 cursor-pointer">
                          <span>💡 擬似ライト影（光の向きで影を落とす）</span>
                          <input
                            type="checkbox"
                            checked=${Boolean(selectedClip.rigLight?.enabled)}
                            onChange=${(e) =>
                              updateSelectedClip({
                                rigLight: normalizeRigLight({ ...(selectedClip.rigLight || {}), enabled: e.target.checked }),
                              })
                            }
                            className="accent-sky-400"
                          />
                        </label>
                        ${selectedClip.rigLight?.enabled && (() => {
                          const lt = normalizeRigLight(selectedClip.rigLight);
                          const setLt = (patch) => updateSelectedClip({ rigLight: normalizeRigLight({ ...lt, ...patch }) });
                          const row = (label, key, min, max, step, fmt) => html`
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0 w-16">${label}</span>
                              <input
                                type="range"
                                min=${min}
                                max=${max}
                                step=${step}
                                value=${lt[key]}
                                onChange=${(e) => setLt({ [key]: Number(e.target.value) })}
                                className="flex-1 min-w-0 accent-sky-400"
                              />
                              <span className="font-mono text-sky-300 w-12 text-right">${fmt(lt[key])}</span>
                            </div>
                          `;
                          return html`
                            ${row('光の向き', 'angle', 0, 359, 1, (v) => `${Math.round(v)}°`)}
                            <div className="text-[9px] text-zinc-500 leading-snug">0°=上から・90°=右から・180°=下から・270°=左から。影は反対側に落ちます</div>
                            ${row('影の距離', 'distance', 0, 80, 1, (v) => `${Math.round(v)}px`)}
                            ${row('影の濃さ', 'opacity', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
                            ${row('ぼかし', 'blur', 0, 30, 0.5, (v) => `${v.toFixed(1)}px`)}
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0 w-16">影の色</span>
                              <input type="color" value=${lt.color} onChange=${(e) => setLt({ color: e.target.value })} className="w-8 h-5 bg-transparent" />
                              <span className="text-[9px] text-zinc-500">影を落とすパーツは各パーツの「🌓 影を落とす」をON</span>
                            </div>
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0 w-16">影の合成</span>
                              <div className="flex items-center gap-1 flex-1">
                                <button
                                  type="button"
                                  onClick=${() => setLt({ blendMode: 'normal' })}
                                  className=${`flex-1 py-0.5 px-2 rounded border font-bold ${
                                    lt.blendMode !== 'multiply'
                                      ? 'bg-sky-700 border-sky-400 text-white'
                                      : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:bg-zinc-800'
                                  }`}
                                >
                                  通常
                                </button>
                                <button
                                  type="button"
                                  onClick=${() => setLt({ blendMode: 'multiply' })}
                                  className=${`flex-1 py-0.5 px-2 rounded border font-bold ${
                                    lt.blendMode === 'multiply'
                                      ? 'bg-violet-700 border-violet-400 text-white'
                                      : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:bg-zinc-800'
                                  }`}
                                  title="乗算合成：肌や白い服の上でくすみにくく、アニメ塗り風の自然な影になります"
                                >
                                  ✨ 乗算 (アニメ風)
                                </button>
                              </div>
                            </div>
                          `;
                        })()}
                      </div>
                    `}

                    ${!selectedClip.isRig && !selectedClip.textStyle && !selectedClip.shapeStyle && html`
                      <div className="space-y-2 pt-1.5 border-t border-zinc-800">
                        <!-- Asset Swaps (Manual Differential Image Switching) -->
                        <div className="space-y-1.5">
                          <!-- v6.2.0: Pivot / Rotation Center (anchorX / anchorY) -->
                          <div className="grid grid-cols-2 gap-1.5 pb-1.5 border-b border-zinc-800/80 text-[10px]">
                            <label className="space-y-0.5">
                              <div className="flex justify-between text-zinc-400">
                                <span>回転軸 X (ピボット)</span>
                                <span className="font-mono text-amber-300">${Math.round(selectedClip.anchorX || 0)}%</span>
                              </div>
                              <input
                                type="range"
                                min=${-50}
                                max=${50}
                                value=${Math.round(selectedClip.anchorX || 0)}
                                onChange=${(e) => updateSelectedClip({ anchorX: Number(e.target.value) })}
                                className="w-full accent-amber-400"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <div className="flex justify-between text-zinc-400">
                                <span>回転軸 Y (ピボット)</span>
                                <span className="font-mono text-amber-300">${Math.round(selectedClip.anchorY || 0)}%</span>
                              </div>
                              <input
                                type="range"
                                min=${-50}
                                max=${50}
                                value=${Math.round(selectedClip.anchorY || 0)}
                                onChange=${(e) => updateSelectedClip({ anchorY: Number(e.target.value) })}
                                className="w-full accent-amber-400"
                              />
                            </label>
                            <label className="space-y-0.5 col-span-2 pt-1">
                              <div className="flex justify-between text-zinc-400">
                                <span>🧊 2.5D 立体視差 (奥 -1.0 〜 手前 +1.0)</span>
                                <span className="font-mono text-cyan-300">
                                  ${(Number(selectedClip.parallaxDepth) || 0) >= 0 ? '+' : ''}${(Number(selectedClip.parallaxDepth) || 0).toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min=${-100}
                                max=${100}
                                value=${Math.round((Number(selectedClip.parallaxDepth) || 0) * 100)}
                                onChange=${(e) => updateSelectedClip({ parallaxDepth: Number(e.target.value) / 100 })}
                                className="w-full accent-cyan-400"
                              />
                            </label>
                          </div>

                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-bold text-fuchsia-300">差分画像切替 (1タップパレット＆打刻)</span>
                            ${Array.isArray(assetGroups) && assetGroups.length > 0 && html`
                              <select
                                value=${swapPaletteGroupId}
                                onChange=${(e) => setSwapPaletteGroupId(e.target.value)}
                                className="px-1.5 py-0.5 rounded bg-zinc-900 border border-fuchsia-700/50 text-[9px] text-fuchsia-200"
                              >
                                <option value="all">全素材</option>
                                ${assetGroups.map((ag) => html`<option key=${ag.id} value=${ag.id}>${ag.name}</option>`)}
                              </select>
                            `}
                          </div>
                          ${(() => {
                            const activeAg = (assetGroups || []).find((ag) => ag.id === swapPaletteGroupId);
                            const idSet = activeAg ? new Set(activeAg.assetIds || []) : null;
                            const paletteItems = (deck || []).filter((d) => !d.isAudio && !d.isText && (!idSet || idSet.has(d.id)));
                            if (paletteItems.length === 0) return null;
                            return html`
                              <div className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar">
                                ${paletteItems.slice(0, 16).map((d) => html`
                                  <button
                                    key=${d.id}
                                    type="button"
                                    onClick=${() => {
                                      const relT = Math.max(0, Number((currentTime - selectedClip.startTime).toFixed(3)));
                                      const nextSwaps = normalizeAssetSwaps([
                                        ...(selectedClip.assetSwaps || []).filter((s) => Math.abs(s.time - relT) > 0.02),
                                        { time: relT, assetId: d.id },
                                      ]);
                                      updateSelectedClip({ assetSwaps: nextSwaps });
                                      setSwapPickerAssetId(d.id);
                                    }}
                                    className="w-11 shrink-0 p-0.5 rounded bg-zinc-900 hover:bg-fuchsia-950/60 border border-zinc-700 hover:border-fuchsia-400 flex flex-col items-center gap-0.5"
                                    title=${`タップで現在位置に「${d.name}」を差分打刻`}
                                  >
                                    ${d.thumbUrl && html`<img src=${d.thumbUrl} alt="" className="w-9 h-9 object-contain rounded bg-black/50" />`}
                                    <span className="w-full text-[8px] text-zinc-300 truncate text-center">${d.name}</span>
                                  </button>
                                `)}
                              </div>
                            `;
                          })()}
                          <div className="flex items-center gap-1">
                            <select
                              value=${swapPickerAssetId || selectedClip.assetId || ''}
                              onChange=${(e) => setSwapPickerAssetId(e.target.value)}
                              className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] text-zinc-100"
                            >
                              ${(deck || [])
                                .filter((d) => !d.isAudio && !d.isText)
                                .map((d) => html`<option key=${d.id} value=${d.id}>${d.name}</option>`)}
                            </select>
                            <button
                              type="button"
                              onClick=${() => {
                                const aid = swapPickerAssetId || selectedClip.assetId;
                                if (!aid) return;
                                const relT = Math.max(0, Number((currentTime - selectedClip.startTime).toFixed(3)));
                                const nextSwaps = normalizeAssetSwaps([
                                  ...(selectedClip.assetSwaps || []).filter((s) => Math.abs(s.time - relT) > 0.02),
                                  { time: relT, assetId: aid },
                                ]);
                                updateSelectedClip({ assetSwaps: nextSwaps });
                              }}
                              className="px-2 py-1 rounded bg-fuchsia-700 hover:bg-fuchsia-600 text-[10px] font-bold text-white shrink-0"
                            >
                              + 現在位置に打刻
                            </button>
                          </div>

                          ${Array.isArray(selectedClip.assetSwaps) && selectedClip.assetSwaps.length > 0 && html`
                            <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                              ${selectedClip.assetSwaps.map((sw, idx) => html`
                                <span
                                  key=${`${sw.time}-${idx}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-fuchsia-950/70 border border-fuchsia-700/60 text-[9px] font-mono text-fuchsia-200"
                                >
                                  <button type="button" onClick=${() => setCurrentTime?.(selectedClip.startTime + sw.time)} title="この切替の時刻へ移動" className="bg-transparent border-0 p-0 text-left text-[9px] font-mono text-fuchsia-200 hover:text-white">
                                    ${`${sw.morph === 0 && selectedClip.swapMorph?.enabled ? '✂ ' : ''}+${sw.time.toFixed(2)}s: ${deckMap?.[sw.assetId]?.name || sw.assetId}${sw.morphTo < 1 ? ` ${Math.round(sw.morphTo * 100)}%` : ''}`}
                                  </button>
                                  <button
                                    type="button"
                                    onClick=${guardDelete(() => {
                                      const nextSwaps = selectedClip.assetSwaps.filter((_, i) => i !== idx);
                                      updateSelectedClip({ assetSwaps: nextSwaps });
                                    })}
                                    data-del-guard="1"
                                    className="text-rose-300 hover:text-white font-bold"
                                  >
                                    ×
                                  </button>
                                </span>
                              `)}
                            </div>
                          `}
                        </div>

                        <!-- v8.1.13: 切り替えを変形でつなぐ -->
                        <${SwapMorphPanel}
                          clip=${selectedClip}
                          clips=${clips}
                          deckMap=${deckMap}
                          currentTime=${currentTime}
                          updateClip=${updateSelectedClip}
                        />

                        <!-- Auto Blink -->
                        <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                          <label className="flex items-center justify-between text-[10px] font-bold text-sky-200 cursor-pointer">
                            <span>👁 自動瞬き (Auto-Blink)</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedClip.autoBlink?.enabled)}
                              onChange=${(e) =>
                                updateSelectedClip({
                                  autoBlink: normalizeAutoBlink({
                                    ...(selectedClip.autoBlink || {}),
                                    enabled: e.target.checked,
                                    openId: selectedClip.autoBlink?.openId || selectedClip.assetId || '',
                                  }),
                                })
                              }
                              className="accent-sky-400"
                            />
                          </label>
                          ${selectedClip.autoBlink?.enabled && html`
                            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                              <select
                                value=${selectedClip.autoBlink.halfId || ''}
                                onChange=${(e) =>
                                  updateSelectedClip({
                                    autoBlink: normalizeAutoBlink({ ...selectedClip.autoBlink, halfId: e.target.value }),
                                  })
                                }
                                className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-zinc-200"
                              >
                                <option value="">半目 (省略可)</option>
                                ${(deck || []).filter((d) => !d.isAudio && !d.isText).map((d) => html`<option key=${d.id} value=${d.id}>半目: ${d.name}</option>`)}
                              </select>
                              <select
                                value=${selectedClip.autoBlink.closedId || ''}
                                onChange=${(e) =>
                                  updateSelectedClip({
                                    autoBlink: normalizeAutoBlink({ ...selectedClip.autoBlink, closedId: e.target.value }),
                                  })
                                }
                                className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-zinc-200"
                              >
                                <option value="">閉じ目を選択</option>
                                ${(deck || []).filter((d) => !d.isAudio && !d.isText).map((d) => html`<option key=${d.id} value=${d.id}>閉目: ${d.name}</option>`)}
                              </select>
                            </div>
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0">瞬き間隔:</span>
                              <input
                                type="range"
                                min=${12}
                                max=${80}
                                value=${Math.round((selectedClip.autoBlink.intervalSec ?? 3.6) * 10)}
                                onChange=${(e) =>
                                  updateSelectedClip({
                                    autoBlink: normalizeAutoBlink({
                                      ...selectedClip.autoBlink,
                                      intervalSec: Number(e.target.value) / 10,
                                    }),
                                  })
                                }
                                className="flex-1 accent-sky-400"
                              />
                              <span className="font-mono text-sky-300 w-9 text-right">
                                ${(selectedClip.autoBlink.intervalSec ?? 3.6).toFixed(1)}s
                              </span>
                            </div>
                          `}
                        </div>

                        <!-- Auto LipSync -->
                        <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                          <label className="flex items-center justify-between text-[10px] font-bold text-rose-200 cursor-pointer">
                            <span>👄 音圧連動口パク (Auto-LipSync)</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedClip.autoLipSync?.enabled)}
                              onChange=${(e) =>
                                updateSelectedClip({
                                  autoLipSync: normalizeAutoLipSync({
                                    ...(selectedClip.autoLipSync || {}),
                                    enabled: e.target.checked,
                                    closedId: selectedClip.autoLipSync?.closedId || selectedClip.assetId || '',
                                  }),
                                })
                              }
                              className="accent-rose-400"
                            />
                          </label>
                          ${selectedClip.autoLipSync?.enabled && html`
                            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                              <select
                                value=${selectedClip.autoLipSync.halfId || ''}
                                onChange=${(e) =>
                                  updateSelectedClip({
                                    autoLipSync: normalizeAutoLipSync({ ...selectedClip.autoLipSync, halfId: e.target.value }),
                                  })
                                }
                                className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-zinc-200"
                              >
                                <option value="">半開き口 (省略可)</option>
                                ${(deck || []).filter((d) => !d.isAudio && !d.isText).map((d) => html`<option key=${d.id} value=${d.id}>半開: ${d.name}</option>`)}
                              </select>
                              <select
                                value=${selectedClip.autoLipSync.openId || ''}
                                onChange=${(e) =>
                                  updateSelectedClip({
                                    autoLipSync: normalizeAutoLipSync({ ...selectedClip.autoLipSync, openId: e.target.value }),
                                  })
                                }
                                className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-zinc-200"
                              >
                                <option value="">開き口を選択</option>
                                ${(deck || []).filter((d) => !d.isAudio && !d.isText).map((d) => html`<option key=${d.id} value=${d.id}>開口: ${d.name}</option>`)}
                              </select>
                            </div>
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0">口パク感度:</span>
                              <input
                                type="range"
                                min=${2}
                                max=${35}
                                value=${Math.round((0.37 - (selectedClip.autoLipSync.thresholdLow ?? 0.12)) * 100)}
                                onChange=${(e) => {
                                  const low = Math.max(0.02, Math.min(0.35, Number((0.37 - Number(e.target.value) / 100).toFixed(2))));
                                  const high = Math.min(0.85, Number((low + 0.22).toFixed(2)));
                                  updateSelectedClip({
                                    autoLipSync: normalizeAutoLipSync({
                                      ...selectedClip.autoLipSync,
                                      thresholdLow: low,
                                      thresholdHigh: high,
                                    }),
                                  });
                                }}
                                className="flex-1 accent-rose-400"
                              />
                              <span className="font-mono text-rose-300 w-10 text-right">
                                ${Math.round((0.37 - (selectedClip.autoLipSync.thresholdLow ?? 0.12)) * 100)}%
                              </span>
                            </div>
                          `}
                        </div>

                        <!-- v6.16.1: Pseudo Light Shadow per-part controls (castShadow / receiveShadow / shadowGroup) -->
                        <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                          <label className="flex items-center justify-between text-[10px] font-bold text-sky-200 cursor-pointer">
                            <span>🌓 影を落とす（下のパーツへ）</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedClip.castShadow)}
                              onChange=${(e) => updateSelectedClip({ castShadow: e.target.checked })}
                              className="accent-sky-400"
                            />
                          </label>
                          <label className="flex items-center justify-between text-[10px] font-bold text-emerald-200 cursor-pointer">
                            <span>🛡 影を受ける（上のパーツから）</span>
                            <input
                              type="checkbox"
                              checked=${selectedClip.receiveShadow !== false}
                              onChange=${(e) => updateSelectedClip({ receiveShadow: e.target.checked })}
                              className="accent-emerald-400"
                            />
                          </label>
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <span className="text-zinc-400 shrink-0">🏷 影グループ:</span>
                            <input
                              type="text"
                              maxLength=${32}
                              value=${selectedClip.shadowGroup || ''}
                              onChange=${(e) => updateSelectedClip({ shadowGroup: e.target.value })}
                              placeholder="例: hair / arm-L（同名は影なし）"
                              className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-100 text-[10px]"
                            />
                            ${selectedClip.shadowGroup && html`
                              <button
                                type="button"
                                onClick=${() => updateSelectedClip({ shadowGroup: '' })}
                                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[9px]"
                                title="影グループを解除"
                              >
                                ×
                              </button>
                            `}
                          </div>
                          <div className="text-[9px] text-zinc-500 leading-snug">目・口などは「影を受ける」OFF、前髪と横髪や上腕と前腕など分割パーツ同士の継ぎ目には同じ「影グループ名」を設定すると自然になります</div>
                        </div>

                        <!-- v6.4.0: Spring Follow (Secondary Physics Sway for Hair / Ribbons / Accessories) -->
                        <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                          <label className="flex items-center justify-between text-[10px] font-bold text-amber-200 cursor-pointer">
                            <span>🎀 揺れモノ物理追従 (髪・リボン)</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedClip.springFollow?.enabled)}
                              onChange=${(e) =>
                                updateSelectedClip({
                                  springFollow: normalizeSpringFollow({
                                    ...(selectedClip.springFollow || {}),
                                    enabled: e.target.checked,
                                  }),
                                })
                              }
                              className="accent-amber-400"
                            />
                          </label>
                          ${selectedClip.springFollow?.enabled && html`
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0">揺れ強さ:</span>
                              <input
                                type="range"
                                min=${20}
                                max=${250}
                                value=${Math.round((selectedClip.springFollow.intensity ?? 1) * 100)}
                                onChange=${(e) =>
                                  updateSelectedClip({
                                    springFollow: normalizeSpringFollow({
                                      ...selectedClip.springFollow,
                                      intensity: Number(e.target.value) / 100,
                                    }),
                                  })
                                }
                                className="flex-1 accent-amber-400"
                              />
                              <span className="font-mono text-amber-300 w-9 text-right">
                                ${(selectedClip.springFollow.intensity ?? 1).toFixed(1)}x
                              </span>
                            </div>
                          `}
                        </div>

                        <!-- v6.5.0: Auto Eye Saccade (Subtle Lifelike Gaze Movement) -->
                        <div className="p-2 rounded bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                          <label className="flex items-center justify-between text-[10px] font-bold text-teal-200 cursor-pointer">
                            <span>👀 瞳の自動視線 (キョロキョロ)</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedClip.autoEyeSaccade?.enabled)}
                              onChange=${(e) =>
                                updateSelectedClip({
                                  autoEyeSaccade: normalizeAutoEyeSaccade({
                                    ...(selectedClip.autoEyeSaccade || {}),
                                    enabled: e.target.checked,
                                  }),
                                })
                              }
                              className="accent-teal-400"
                            />
                          </label>
                          ${selectedClip.autoEyeSaccade?.enabled && html`
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-zinc-400 shrink-0">視線可動幅:</span>
                              <input
                                type="range"
                                min=${4}
                                max=${36}
                                value=${Math.round(selectedClip.autoEyeSaccade.rangeX ?? 12)}
                                onChange=${(e) => {
                                  const rx = Number(e.target.value);
                                  updateSelectedClip({
                                    autoEyeSaccade: normalizeAutoEyeSaccade({
                                      ...selectedClip.autoEyeSaccade,
                                      rangeX: rx,
                                      rangeY: Math.max(2, Math.round(rx * 0.5)),
                                    }),
                                  });
                                }}
                                className="flex-1 accent-teal-400"
                              />
                              <span className="font-mono text-teal-300 w-9 text-right">
                                ±${Math.round(selectedClip.autoEyeSaccade.rangeX ?? 12)}px
                              </span>
                            </div>
                          `}
                        </div>
                      </div>
                    `}
                  </div>
                `}
          </div>
        `}

        <!-- TAB 5: TRANSITIONS, BLEND, COLOR FILTERS & AUDIO REACTIVE -->
        ${activeTab === 'fx' && html`
          <div className="space-y-2.5 text-xs">
            ${!selectedClip
              ? html`<p className="text-zinc-400 py-4 text-center">タイムライン上のクリップを選択してください</p>`
              : html`
                  ${renderZIndexBar(true)}
                  ${selectedClipKind && renderEffectSetPicker({
                    value: selectedClip.effectSet,
                    kind: selectedClipKind,
                    onChange: handleEffectSetChange,
                    showJsonEditor: true,
                  })}
                  ${selectedClipKind === 'image' && html`
                    <${DyePanel}
                      key=${`dye-${selectedClip.id}`}
                      clip=${selectedClip}
                      asset=${deckMap?.[selectedClip.assetId]}
                      deckMap=${deckMap}
                      currentTime=${currentTime}
                      updateClip=${updateSelectedClip}
                      selectedCount=${(selectedClipIds || []).length}
                      onSpread=${onSpreadDye}
                    />
                  `}
                  ${(selectedAsset?.isVideo || selectedAsset?.isAudio) && html`
                    <div className="bg-zinc-950 p-2 rounded-lg border border-emerald-600/50 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-300">
                          ${selectedAsset.isVideo ? '🎬 動画クリップ設定（≤10s）' : '♪ SE音声クリップ設定'}
                          (${Number(selectedAsset.duration || 0).toFixed(2)}s)
                        </span>
                        ${selectedAsset.isVideo && html`
                          <div className="flex flex-wrap items-center gap-1">
                            ${[
                              { id: 'fit', label: '尺に伸縮(スロー/倍速)' },
                              { id: 'loop', label: 'ループ再生' },
                              { id: 'hold', label: '末尾静止' },
                            ].map((m) => html`
                              <button
                                key=${m.id}
                                onClick=${() => updateSelectedClip({ videoLoopMode: m.id })}
                                className=${`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                  (selectedClip.videoLoopMode || 'fit') === m.id
                                    ? 'bg-fuchsia-600 border-fuchsia-400 text-white'
                                    : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                                }`}
                              >
                                ${m.label}
                              </button>
                            `)}
                            <button
                              type="button"
                              onClick=${() => updateSelectedClip({ flipX: !selectedClip.flipX })}
                              className=${`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                selectedClip.flipX
                                  ? 'bg-sky-600 border-sky-400 text-white'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                              }`}
                            >
                              ↔ 左右反転
                            </button>
                            <button
                              type="button"
                              onClick=${() => updateSelectedClip({ flipY: !selectedClip.flipY })}
                              className=${`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                selectedClip.flipY
                                  ? 'bg-sky-600 border-sky-400 text-white'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                              }`}
                            >
                              ↕ 上下反転
                            </button>
                          </div>
                        `}
                      </div>
                      ${selectedAsset.isVideo && (() => {
                        const vidDur = Math.max(0.1, Number(selectedAsset.duration) || 1);
                        const tStart = Math.max(0, Math.min(vidDur - 0.05, Number(selectedClip.videoTrimStart ?? 0) || 0));
                        const tEnd = Math.max(
                          tStart + 0.05,
                          Math.min(vidDur, selectedClip.videoTrimEnd !== undefined ? Number(selectedClip.videoTrimEnd) : vidDur)
                        );
                        const segDur = Math.max(0.05, tEnd - tStart);
                        const clipDur = Math.max(0.05, selectedClip.endTime - selectedClip.startTime);
                        const speedRatio = segDur / clipDur;
                        const speedTag =
                          (selectedClip.videoLoopMode || 'fit') === 'fit'
                            ? `${speedRatio.toFixed(2)}x ${speedRatio < 0.95 ? '(スロー)' : speedRatio > 1.05 ? '(倍速)' : '(等速)'}`
                            : '1.00x';
                        return html`
                          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-800/80">
                            <label className="block">
                              <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                                <span>使用開始 (In)</span>
                                <span className="font-mono text-fuchsia-300">${tStart.toFixed(2)}s</span>
                              </div>
                              <input
                                type="range"
                                min=${0}
                                max=${Number((tEnd - 0.05).toFixed(2))}
                                step=${0.05}
                                value=${Number(tStart.toFixed(2))}
                                onChange=${(e) => updateSelectedClip({ videoTrimStart: Number(e.target.value) })}
                                className="w-full accent-fuchsia-500"
                              />
                            </label>
                            <label className="block">
                              <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                                <span>使用終了 (Out)</span>
                                <span className="font-mono text-fuchsia-300">${tEnd.toFixed(2)}s</span>
                              </div>
                              <input
                                type="range"
                                min=${Number((tStart + 0.05).toFixed(2))}
                                max=${Number(vidDur.toFixed(2))}
                                step=${0.05}
                                value=${Number(tEnd.toFixed(2))}
                                onChange=${(e) => updateSelectedClip({ videoTrimEnd: Number(e.target.value) })}
                                className="w-full accent-fuchsia-500"
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-zinc-400">
                            <span>再生区間: ${tStart.toFixed(2)}s〜${tEnd.toFixed(2)}s (${segDur.toFixed(2)}s) / 実効速度: <strong className="text-amber-300">${speedTag}</strong></span>
                            <span className="text-zinc-500">※タイムライン端の伸縮でスロー/倍速・分割で区間切出し</span>
                          </div>
                        `;
                      })()}
                      ${(selectedAsset.isAudio || selectedAsset.audioBuffer) && html`
                        <label className="block">
                          <div className="flex justify-between text-[10px] text-emerald-200 mb-0.5">
                            <span>クリップ音量（再生＆動画書き出し時にBGMへミックス）</span>
                            <span className="font-mono">${Math.round((selectedClip.volume ?? 1) * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min=${0}
                            max=${200}
                            step=${5}
                            value=${Math.round((selectedClip.volume ?? 1) * 100)}
                            onChange=${(e) => updateSelectedClip({ volume: Number(e.target.value) / 100 })}
                            className="w-full accent-emerald-500"
                          />
                        </label>
                      `}
                    </div>
                  `}
                  ${selectedAsset?.mediaType === 'midi' && (() => {
                    const ms = normalizeMidiSettings(selectedAsset.midiSettings);
                    const labels = midiGroupLabels();
                    const setGroup = (gi, patch) => {
                      const groups = ms.groups.map((g, i) => (i === gi ? { ...g, ...patch } : g));
                      onUpdateMidiSettings?.(selectedAsset.id, { ...ms, groups });
                    };
                    return html`
                      <div className="bg-zinc-950 p-2 rounded-lg border border-indigo-600/50 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-indigo-300">
                            🎹 MIDIステージ設定 (${Number(selectedAsset.duration || 0).toFixed(1)}s)
                          </span>
                          ${selectedAsset.isMainMidiMirror
                            ? html`<span className="px-1.5 py-0.5 rounded bg-indigo-950 border border-indigo-700/60 text-[9px] text-indigo-200">メイン音源と連動</span>`
                            : ''}
                        </div>
                        <div className="space-y-1">
                          ${ms.groups.map((g, gi) => html`
                            <div key=${gi} className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick=${() => setGroup(gi, { muted: !g.muted })}
                                className=${`px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 w-14 truncate ${
                                  g.muted
                                    ? 'bg-red-950 border-red-700/70 text-red-300'
                                    : 'bg-zinc-900 border-zinc-700 text-zinc-200'
                                }`}
                                title=${labels[gi]}
                              >
                                ${g.muted ? '🔇 ' : ''}${labels[gi]}
                              </button>
                              <input
                                type="range"
                                min=${0}
                                max=${150}
                                step=${5}
                                value=${Math.round(g.volume * 100)}
                                onChange=${(e) => setGroup(gi, { volume: Number(e.target.value) / 100 })}
                                className="flex-1 accent-indigo-500"
                              />
                              <span className="font-mono text-[9px] text-zinc-400 w-8 text-right">${Math.round(g.volume * 100)}%</span>
                            </div>
                          `)}
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-800/80">
                          <label className="block">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>先読み (ノートの落下)</span>
                              <span className="font-mono text-indigo-300">${ms.ahead.toFixed(2)}s</span>
                            </div>
                            <input
                              type="range"
                              min=${0.5}
                              max=${6}
                              step=${0.02}
                              value=${ms.ahead}
                              onChange=${(e) => onUpdateMidiSettings?.(selectedAsset.id, { ...ms, ahead: Number(e.target.value) })}
                              className="w-full accent-indigo-500"
                            />
                          </label>
                          <label className="block">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>曲時刻オフセット</span>
                              <span className="font-mono text-indigo-300">${(Number(selectedClip.midiStageOffset) || 0).toFixed(2)}s</span>
                            </div>
                            <input
                              type="range"
                              min=${-10}
                              max=${10}
                              step=${0.05}
                              value=${Number(selectedClip.midiStageOffset) || 0}
                              onChange=${(e) => updateSelectedClip({ midiStageOffset: Number(e.target.value) })}
                              className="w-full accent-indigo-500"
                            />
                          </label>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-zinc-400">背景:</span>
                          ${[
                            { id: 'night', label: '夜空' },
                            { id: 'none', label: 'なし' },
                          ].map((b) => html`
                            <button
                              key=${b.id}
                              type="button"
                              onClick=${() => onUpdateMidiAsset?.(selectedAsset.id, { midiBg: b.id })}
                              className=${`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                (selectedAsset.midiBg || 'night') === b.id
                                  ? 'bg-indigo-600 border-indigo-400 text-white'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                              }`}
                            >
                              ${b.label}
                            </button>
                          `)}
                          <span className="text-[9px] text-zinc-500 ml-auto">ミュート・音量は再生音にも反映されます</span>
                        </div>
                        <div className="text-[9px] text-zinc-500 leading-snug">
                          音源 TimGM6mb.sf2 © 2004 Tim Brechbill, 2010 David Bolton (GPL v2) / Nocturne MIDI Player の中核を搭載（音源は設定で端末に登録）
                        </div>
                      </div>
                    `;
                  })()}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-zinc-400">入口トランジション</span>
                      ${!selectedTextStyle && html`
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-zinc-400">配置:</span>
                          <button
                            onClick=${() => updateSelectedClip({ fitMode: 'contain' })}
                            className=${`px-1.5 py-0.5 rounded text-[10px] ${
                              (selectedClip.fitMode || 'contain') === 'contain'
                                ? 'bg-amber-600 text-white font-semibold'
                                : 'bg-zinc-800 text-zinc-300'
                            }`}
                          >
                            全体収め
                          </button>
                          <button
                            onClick=${() => updateSelectedClip({ fitMode: 'cover' })}
                            className=${`px-1.5 py-0.5 rounded text-[10px] ${
                              selectedClip.fitMode === 'cover'
                                ? 'bg-amber-600 text-white font-semibold'
                                : 'bg-zinc-800 text-zinc-300'
                            }`}
                          >
                            画面一杯
                          </button>
                          <button
                            onClick=${() => updateSelectedClip({ fitMode: 'native' })}
                            className=${`px-1.5 py-0.5 rounded text-[10px] ${
                              selectedClip.fitMode === 'native' || selectedClip.fitMode === 'none'
                                ? 'bg-cyan-600 text-white font-semibold'
                                : 'bg-zinc-800 text-zinc-300'
                            }`}
                            title="元画像のピクセルサイズそのまま（リグパーツの強制拡大を防止）"
                          >
                            原寸
                          </button>
                        </div>
                      `}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      ${TRANSITIONS.map((tr) => html`
                        <button
                          key=${tr.id}
                          onClick=${() => updateSelectedClip({ transitionIn: tr.id })}
                          className=${`px-2 py-0.5 rounded border text-[10px] ${
                            selectedClip.transitionIn === tr.id
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-semibold'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                          }`}
                        >
                          ${tr.label}
                        </button>
                      `)}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <label className="bg-zinc-950 p-2 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                        <span>演出時間</span>
                        <span>${(selectedClip.transitionDuration || 0.16).toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        min=${5}
                        max=${80}
                        value=${Math.round((selectedClip.transitionDuration || 0.16) * 100)}
                        onChange=${(e) => updateSelectedClip({ transitionDuration: Number(e.target.value) / 100 })}
                        className="w-full accent-amber-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-2 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-1">
                        <span>出口フェード</span>
                        <span>${(selectedClip.fadeOutDuration || 0).toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${60}
                        value=${Math.round((selectedClip.fadeOutDuration || 0) * 100)}
                        onChange=${(e) => updateSelectedClip({ fadeOutDuration: Number(e.target.value) / 100 })}
                        className="w-full accent-amber-500"
                      />
                    </label>

                    <div className="bg-zinc-950 p-2 rounded border border-zinc-800 col-span-2 sm:col-span-1">
                      <div className="text-[10px] text-zinc-400 mb-1">合成モード</div>
                      <div className="grid grid-cols-3 gap-1">
                        ${BLEND_MODES.map((bm) => html`
                          <button
                            key=${bm.id}
                            onClick=${() => updateSelectedClip({ blendMode: bm.id })}
                            className=${`py-0.5 rounded text-[10px] ${
                              (selectedClip.blendMode || 'source-over') === bm.id
                                ? 'bg-amber-600 text-white font-semibold'
                                : 'bg-zinc-800 text-zinc-300'
                            }`}
                          >
                            ${bm.label}
                          </button>
                        `)}
                      </div>
                    </div>
                  </div>

                  ${!selectedClip.isRig && !selectedClip.textStyle && !selectedClip.shapeStyle && (() => {
                    const fs = normalizeFrameStyle(selectedClip.frameStyle) || { ...FRAME_STYLE_DEFAULTS };
                    const setFs = (patch) => updateSelectedClip({ frameStyle: normalizeFrameStyle({ ...fs, ...patch }) });
                    const scMatch = String(fs.shadowColor).match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
                    const scRgb = scMatch
                      ? [Number(scMatch[1]), Number(scMatch[2]), Number(scMatch[3])]
                      : [0, 0, 0];
                    const scAlpha = scMatch && scMatch[4] !== undefined ? Number(scMatch[4]) : 1;
                    const scHex = `#${scRgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
                    const buildShadowColor = (rgb, a) =>
                      a >= 0.999
                        ? `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`
                        : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.round(a * 100) / 100})`;
                    const fsRow = (label, key, min, max, step = 1) => html`
                      <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>${label}</span>
                          <span className="font-mono text-amber-300">${Math.round(Number(fs[key]) || 0)}px</span>
                        </div>
                        <input
                          type="range"
                          min=${min}
                          max=${max}
                          step=${step}
                          value=${Number(fs[key]) || 0}
                          onChange=${(e) => setFs({ [key]: Number(e.target.value) })}
                          className="w-full accent-amber-500"
                        />
                      </label>
                    `;
                    return html`
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-zinc-400">枠線・影</span>
                          <span className="text-[9px] text-zinc-500">画像・動画・MIDIステージのクリップに枠線と影を付けます</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          ${fsRow('枠の太さ', 'borderWidth', 0, 64)}
                          ${fsRow('角丸', 'borderRadius', 0, 128)}
                          ${fsRow('影のぼかし', 'shadowBlur', 0, 128)}
                          <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>枠の色</span>
                            </div>
                            <input
                              type="color"
                              value=${/^#[0-9a-fA-F]{6}$/.test(fs.borderColor) ? fs.borderColor : '#ffffff'}
                              onChange=${(e) => setFs({ borderColor: e.target.value })}
                              className="w-full h-6 bg-transparent"
                            />
                          </label>
                          ${fsRow('影のずらし X', 'shadowOffsetX', -256, 256, 2)}
                          ${fsRow('影のずらし Y', 'shadowOffsetY', -256, 256, 2)}
                          <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>影の色</span>
                            </div>
                            <input
                              type="color"
                              value=${scHex}
                              onChange=${(e) => {
                                const hex = e.target.value;
                                const rgb = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
                                setFs({ shadowColor: buildShadowColor(rgb, scAlpha) });
                              }}
                              className="w-full h-6 bg-transparent"
                            />
                          </label>
                          <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>影の濃さ</span>
                              <span className="font-mono text-amber-300">${Math.round(scAlpha * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min=${0}
                              max=${100}
                              value=${Math.round(scAlpha * 100)}
                              onChange=${(e) => setFs({ shadowColor: buildShadowColor(scRgb, Number(e.target.value) / 100) })}
                              className="w-full accent-amber-500"
                            />
                          </label>
                        </div>
                      </div>
                    `;
                  })()}

                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-zinc-400">カラーフィルター（KF補間対応）</span>
                    <button
                      onClick=${addOrUpdateKeyframe}
                      className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold flex items-center gap-1"
                      title="現在の明るさ・コントラスト・彩度・色相・ぼかしをキーフレームに記録"
                    >
                      <${Icons.Diamond} className="w-2.5 h-2.5" />
                      <span>色調KF打刻</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>明るさ</span>
                        <span>${Math.round(filters.brightness)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${30}
                        max=${200}
                        value=${filters.brightness}
                        onChange=${(e) => updateFilter('brightness', Number(e.target.value))}
                        className="w-full accent-amber-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>コントラスト</span>
                        <span>${Math.round(filters.contrast)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${50}
                        max=${200}
                        value=${filters.contrast}
                        onChange=${(e) => updateFilter('contrast', Number(e.target.value))}
                        className="w-full accent-amber-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>彩度</span>
                        <span>${Math.round(filters.saturate)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${220}
                        value=${filters.saturate}
                        onChange=${(e) => updateFilter('saturate', Number(e.target.value))}
                        className="w-full accent-amber-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>色相 / ぼかし</span>
                        <span>${Math.round(filters.hue)}° / ${Number(filters.blur).toFixed(1)}px</span>
                      </div>
                      <div className="flex gap-1">
                        <input
                          type="range"
                          min=${-180}
                          max=${180}
                          value=${filters.hue}
                          onChange=${(e) => updateFilter('hue', Number(e.target.value))}
                          className="w-1/2 accent-amber-500"
                        />
                        <input
                          type="range"
                          min=${0}
                          max=${20}
                          value=${filters.blur}
                          onChange=${(e) => updateFilter('blur', Number(e.target.value))}
                          className="w-1/2 accent-amber-500"
                        />
                      </div>
                    </label>
                  </div>

                  <!-- v2.10.0 RGB Split & Glitch Sliders (KF Interpolated) -->
                  <div className="grid grid-cols-2 gap-2">
                    <label className="bg-zinc-950 p-1.5 rounded border border-fuchsia-800/40">
                      <div className="flex justify-between text-[10px] text-fuchsia-300 mb-0.5">
                        <span>RGB色収差 (ズレ)</span>
                        <span>${Number(filters.rgbSplit || 0).toFixed(1)}px</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${30}
                        step=${0.5}
                        value=${Number(filters.rgbSplit || 0)}
                        onChange=${(e) => updateFilter('rgbSplit', Number(e.target.value))}
                        className="w-full accent-fuchsia-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-fuchsia-800/40">
                      <div className="flex justify-between text-[10px] text-fuchsia-300 mb-0.5">
                        <span>グリッチ (横スライス)</span>
                        <span>${Math.round(filters.glitch || 0)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        step=${1}
                        value=${Math.round(filters.glitch || 0)}
                        onChange=${(e) => updateFilter('glitch', Number(e.target.value))}
                        className="w-full accent-fuchsia-500"
                      />
                    </label>
                  </div>

                  <!-- v3.3.0 Wave Distortion Filter -->
                  <div className="grid grid-cols-2 gap-2">
                    <label className="bg-zinc-950 p-1.5 rounded border border-cyan-800/40">
                      <div className="flex justify-between text-[10px] text-cyan-300 mb-0.5">
                        <span>波形歪み (うねり)</span>
                        <span>${Math.round(filters.waveDistort || 0)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        step=${1}
                        value=${Math.round(filters.waveDistort || 0)}
                        onChange=${(e) => updateFilter('waveDistort', Number(e.target.value))}
                        className="w-full accent-cyan-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-cyan-800/40">
                      <div className="flex justify-between text-[10px] text-cyan-300 mb-0.5">
                        <span>波の周波数</span>
                        <span>${Math.round(filters.waveFreq || 8)}</span>
                      </div>
                      <input
                        type="range"
                        min=${1}
                        max=${30}
                        step=${1}
                        value=${Math.round(filters.waveFreq || 8)}
                        onChange=${(e) => updateFilter('waveFreq', Number(e.target.value))}
                        className="w-full accent-cyan-500"
                      />
                    </label>
                  </div>

                  ${(() => {
                    // v6.18.50: 関節カット（親側 jointCut）の手動UI。子パーツ（parentId が自分）を持つパーツだけに出す
                    if (!selectedClip || selectedClip.isRig) return null;
                    const jcChildren = (clips || []).filter((c) => c && !c.isRig && c.parentId === selectedClip.id);
                    if (jcChildren.length === 0) return null;
                    const jc = selectedClip.jointCut && selectedClip.jointCut.childId ? selectedClip.jointCut : null;
                    const jcOn = Boolean(jc && jc.enabled !== false);
                    const childName = (c) => deckMap?.[c.assetId]?.name || c.id;
                    const jcChild = jc ? jcChildren.find((c) => c.id === jc.childId) : null;
                    const setJc = (p) => updateSelectedClip({ jointCut: { ...(jc || {}), ...p } });
                    const turnOn = () => {
                      const prefer = jcChildren.find((c) => /前腕|すね|forearm|shin/i.test(childName(c))) || jcChildren[0];
                      updateSelectedClip({
                        jointCut: { childId: (jc && jc.childId) || prefer.id, overlap: Number(jc?.overlap ?? 1.5), cap: jc?.cap ?? true, enabled: true, ...(jc?.feather ? { feather: jc.feather } : {}), ...(jc?.capScale ? { capScale: jc.capScale } : {}) },
                      }, { saveUndo: true });
                    };
                    const turnOff = () => updateSelectedClip({ jointCut: undefined }, { saveUndo: true });
                    const childHasBisector = Boolean(jcChild && jcChild.mask && jcChild.mask.shape === 'inset' && jcChild.mask.space === 'bisector');
                    const capOn = Boolean(jc && (jc.cap === true || Number(jc.cap) > 0));
                    return html`
                      <div className="bg-zinc-950 p-2 rounded border border-amber-800/50 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[10px] font-bold text-amber-300">関節カット（上腕・もも側）</span>
                          <div className="flex items-center gap-1 text-[9px]">
                            <button
                              type="button"
                              onClick=${turnOn}
                              className=${`px-1.5 py-0.5 rounded border ${jcOn ? 'bg-amber-600 border-amber-400 text-white font-bold' : 'bg-zinc-900 border-zinc-700 text-zinc-300'}`}
                            >ON</button>
                            <button
                              type="button"
                              onClick=${turnOff}
                              className=${`px-1.5 py-0.5 rounded border ${!jcOn ? 'bg-zinc-600 border-zinc-400 text-white font-bold' : 'bg-zinc-900 border-zinc-700 text-zinc-300'}`}
                            >OFF</button>
                          </div>
                        </div>
                        ${jcOn ? html`
                          ${jcChildren.length > 1 ? html`
                            <div className="flex flex-wrap items-center gap-1 text-[9px]">
                              <span className="text-zinc-400">子パーツ</span>
                              ${jcChildren.map((c) => html`
                                <button
                                  key=${c.id}
                                  type="button"
                                  onClick=${() => setJc({ childId: c.id })}
                                  className=${`px-1.5 py-0.5 rounded border ${jc.childId === c.id ? 'bg-amber-700 border-amber-400 text-white font-bold' : 'bg-zinc-900 border-zinc-700 text-zinc-300'}`}
                                >${childName(c)}</button>
                              `)}
                            </div>
                          ` : null}
                          <label className="flex items-center gap-2 bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800 text-[10px]">
                            <span className="text-zinc-400 whitespace-nowrap">重ね幅</span>
                            <input type="range" min=${-2} max=${6} step=${0.5}
                              value=${Number(jc.overlap ?? 1.5)}
                              onChange=${(e) => setJc({ overlap: Number(e.target.value) })}
                              className="flex-1 accent-amber-400" />
                            <span className="text-zinc-300 w-8 text-right">${Number(jc.overlap ?? 1.5).toFixed(1)}px</span>
                          </label>
                          <label className="flex items-center gap-2 bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800 text-[10px]">
                            <span className="text-zinc-400 whitespace-nowrap">切り口ぼかし</span>
                            <input type="range" min=${0} max=${8} step=${0.5}
                              value=${Number(jc.feather || 0)}
                              onChange=${(e) => setJc({ feather: Number(e.target.value) })}
                              className="flex-1 accent-amber-400" />
                            <span className="text-zinc-300 w-8 text-right">${Number(jc.feather || 0).toFixed(1)}px</span>
                          </label>
                          <label className="flex items-center gap-1.5 text-[10px] text-zinc-300 cursor-pointer">
                            <input type="checkbox" checked=${capOn}
                              onChange=${(e) => setJc({ cap: e.target.checked ? true : undefined })}
                              className="accent-amber-400" />
                            <span>関節キャップ（ひじ外側の欠けを埋める）</span>
                          </label>
                          ${capOn ? html`
                            <label className="flex items-center gap-2 bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800 text-[10px]">
                              <span className="text-zinc-400 whitespace-nowrap">キャップの大きさ</span>
                              <input type="range" min=${0.5} max=${2} step=${0.05}
                                value=${Number(jc.capScale || 1)}
                                onChange=${(e) => setJc({ capScale: Number(e.target.value) })}
                                className="flex-1 accent-amber-400" />
                              <span className="text-zinc-300 w-8 text-right">×${Number(jc.capScale || 1).toFixed(2)}</span>
                            </label>
                          ` : null}
                          <div className=${`text-[9px] ${childHasBisector ? 'text-emerald-400' : 'text-amber-400'}`}>
                            ${childHasBisector ? '子の二等分角マスク: あり' : '子の二等分角マスク: なし（子パーツを選んで「関節上カット」を押してください）'}
                          </div>
                        ` : html`
                          <div className="text-[9px] text-zinc-500">ONにすると、ひじ・ひざを曲げたときに、この絵の先が関節の外へはみ出さなくなります</div>
                        `}
                      </div>
                    `;
                  })()}

                  <!-- v3.3.0 Clipping Mask -->
                  <div className="bg-zinc-950 p-2 rounded border border-emerald-800/50 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold text-emerald-300">クリッピングマスク</span>
                      <div className="flex items-center gap-1">
                        ${[
                          { id: 'none', label: 'なし' },
                          { id: 'rect', label: '矩形' },
                          { id: 'circle', label: '円/楕円' },
                          { id: 'inset', label: '余白切抜' },
                        ].map((ms) => html`
                          <button
                            key=${ms.id}
                            type="button"
                            onClick=${() => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), shape: ms.id } })}
                            className=${`px-1.5 py-0.5 rounded border text-[9px] ${
                              (selectedClip.mask?.shape || 'none') === ms.id
                                ? 'bg-emerald-600 border-emerald-400 text-white font-bold'
                                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                            }`}
                          >
                            ${ms.label}
                          </button>
                        `)}
                        <label className="flex items-center gap-1 text-[9px] text-zinc-300 ml-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked=${Boolean(selectedClip.mask?.invert)}
                            onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), invert: e.target.checked } })}
                            className="accent-emerald-400"
                          />
                          <span>反転</span>
                        </label>
                      </div>
                    </div>
                    ${(selectedClip.mask?.shape && selectedClip.mask.shape !== 'none') && html`
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[9px]">
                          <div className="flex items-center gap-1">
                            <span className="text-zinc-400">基準空間</span>
                            ${[
                              { id: 'self', label: '自分' },
                              { id: 'parent', label: '親固定' },
                              { id: 'bisector', label: '二等分角' },
                            ].map((sp) => html`
                              <button
                                key=${sp.id}
                                type="button"
                                onClick=${() => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), space: sp.id } })}
                                className=${`px-1.5 py-0.5 rounded border ${
                                  (selectedClip.mask?.space || 'self') === sp.id
                                    ? 'bg-teal-600 border-teal-400 text-white font-bold'
                                    : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                                }`}
                              >
                                ${sp.label}
                              </button>
                            `)}
                          </div>
                          <button
                            type="button"
                            onClick=${() => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), shape: 'inset', space: 'bisector', top: 50, right: 0, bottom: 0, left: 0, angle: 0, invert: false, feather: 2 } })}
                            className="px-1.5 py-0.5 rounded border bg-emerald-950/70 border-emerald-600/70 text-emerald-300 hover:bg-emerald-900"
                          >
                            関節上カット
                          </button>
                        </div>
                        ${(selectedClip.mask?.shape === 'inset' && (selectedClip.mask?.space === 'parent' || selectedClip.mask?.space === 'bisector')) ? html`
                          <label className="flex items-center gap-2 bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800 text-[10px]">
                            <span className="text-zinc-400 whitespace-nowrap">切り口ぼかし</span>
                            <input
                              type="range"
                              min=${0}
                              max=${8}
                              step=${0.5}
                              value=${Number(selectedClip.mask?.feather || 0)}
                              onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), feather: Number(e.target.value) } })}
                              className="flex-1 accent-emerald-400"
                            />
                            <span className="text-zinc-300 w-8 text-right">${Number(selectedClip.mask?.feather || 0).toFixed(1)}px</span>
                          </label>
                        ` : null}
                        ${selectedClip.mask?.shape === 'inset' ? html`
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>上%</span>
                                <span>${Math.round(selectedClip.mask?.top ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${0}
                                max=${100}
                                value=${Math.round(selectedClip.mask?.top ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), top: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>下%</span>
                                <span>${Math.round(selectedClip.mask?.bottom ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${0}
                                max=${100}
                                value=${Math.round(selectedClip.mask?.bottom ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), bottom: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>左%</span>
                                <span>${Math.round(selectedClip.mask?.left ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${0}
                                max=${100}
                                value=${Math.round(selectedClip.mask?.left ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), left: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>右%</span>
                                <span>${Math.round(selectedClip.mask?.right ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${0}
                                max=${100}
                                value=${Math.round(selectedClip.mask?.right ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), right: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>角度°</span>
                                <span>${Math.round(selectedClip.mask?.angle ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${-180}
                                max=${180}
                                value=${Math.round(selectedClip.mask?.angle ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), angle: Number(e.target.value) } })}
                                className="w-full accent-teal-500"
                              />
                            </label>
                          </div>
                        ` : html`
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>X%</span>
                                <span>${Math.round(selectedClip.mask?.x ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${-60}
                                max=${60}
                                value=${Math.round(selectedClip.mask?.x ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), x: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>Y%</span>
                                <span>${Math.round(selectedClip.mask?.y ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${-60}
                                max=${60}
                                value=${Math.round(selectedClip.mask?.y ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), y: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>幅%</span>
                                <span>${Math.round(selectedClip.mask?.w ?? 100)}</span>
                              </div>
                              <input
                                type="range"
                                min=${5}
                                max=${100}
                                value=${Math.round(selectedClip.mask?.w ?? 100)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), w: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>高%</span>
                                <span>${Math.round(selectedClip.mask?.h ?? 100)}</span>
                              </div>
                              <input
                                type="range"
                                min=${5}
                                max=${100}
                                value=${Math.round(selectedClip.mask?.h ?? 100)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), h: Number(e.target.value) } })}
                                className="w-full accent-emerald-500"
                              />
                            </label>
                            <label className="bg-zinc-900 px-1.5 py-1 rounded border border-zinc-800">
                              <div className="flex justify-between text-zinc-400">
                                <span>角度°</span>
                                <span>${Math.round(selectedClip.mask?.angle ?? 0)}</span>
                              </div>
                              <input
                                type="range"
                                min=${-180}
                                max=${180}
                                value=${Math.round(selectedClip.mask?.angle ?? 0)}
                                onChange=${(e) => updateSelectedClip({ mask: { ...(selectedClip.mask || {}), angle: Number(e.target.value) } })}
                                className="w-full accent-teal-500"
                              />
                            </label>
                          </div>
                        `}
                      </div>
                    `}
                  </div>

                  <!-- v3.2.0 Monochrome Silhouette Filter (KF Interpolated) -->
                  <div className="bg-zinc-950 p-2 rounded border border-violet-700/50 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold text-violet-300">単色シルエット化（KF補間対応）</span>
                      <div className="flex items-center gap-1">
                        ${['#000000', '#ffffff', '#f43f5e', '#38bdf8', '#facc15', '#10b981'].map((hex) => html`
                          <button
                            key=${hex}
                            type="button"
                            onClick=${() => updateFilter('silhouetteColor', hex)}
                            style=${{ backgroundColor: hex }}
                            className=${`w-4 h-4 rounded-full border ${
                              (filters.silhouetteColor || '#000000').toLowerCase() === hex
                                ? 'border-violet-300 scale-110 ring-1 ring-white'
                                : 'border-zinc-600'
                            }`}
                            title=${`シルエット色: ${hex}`}
                          />
                        `)}
                        <input
                          type="color"
                          value=${filters.silhouetteColor || '#000000'}
                          onChange=${(e) => updateFilter('silhouetteColor', e.target.value)}
                          className="w-6 h-5 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                          title="シルエット単色を選択"
                        />
                      </div>
                    </div>
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>シルエット強度 (0%=元画像 / 100%=完全単色)</span>
                        <span className="font-mono text-violet-300">${Math.round(filters.silhouetteStrength || 0)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        step=${1}
                        value=${Math.round(filters.silhouetteStrength || 0)}
                        onChange=${(e) => updateFilter('silhouetteStrength', Number(e.target.value))}
                        className="w-full accent-violet-500"
                      />
                    </label>
                  </div>

                  <!-- v8.1.3 Pixel Filters (Safari-safe, KF Interpolated) -->
                  <div className="bg-zinc-950 p-2 rounded border border-amber-700/50 space-y-1.5">
                    <div className="text-[10px] font-bold text-amber-300">ピクセルフィルター（KF補間対応・iPhoneでも有効）</div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>グレースケール</span>
                          <span>${Math.round(filters.grayscale || 0)}%</span>
                        </div>
                        <input type="range" min=${0} max=${100} step=${1} value=${Math.round(filters.grayscale || 0)} onChange=${(e) => updateFilter('grayscale', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>セピア</span>
                          <span>${Math.round(filters.sepia || 0)}%</span>
                        </div>
                        <input type="range" min=${0} max=${100} step=${1} value=${Math.round(filters.sepia || 0)} onChange=${(e) => updateFilter('sepia', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>色反転</span>
                          <span>${Math.round(filters.invert || 0)}%</span>
                        </div>
                        <input type="range" min=${0} max=${100} step=${1} value=${Math.round(filters.invert || 0)} onChange=${(e) => updateFilter('invert', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>色温度</span>
                          <span>${Math.round(filters.temperature || 0)}</span>
                        </div>
                        <input type="range" min=${-100} max=${100} step=${1} value=${Math.round(filters.temperature || 0)} onChange=${(e) => updateFilter('temperature', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>ビネット（周辺減光）</span>
                          <span>${Math.round(filters.vignette || 0)}%</span>
                        </div>
                        <input type="range" min=${0} max=${100} step=${1} value=${Math.round(filters.vignette || 0)} onChange=${(e) => updateFilter('vignette', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>モザイク</span>
                          <span>${Math.round(filters.pixelate || 0)}px</span>
                        </div>
                        <input type="range" min=${0} max=${40} step=${1} value=${Math.round(filters.pixelate || 0)} onChange=${(e) => updateFilter('pixelate', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>発光（グロー）</span>
                          <span>${Math.round(filters.glow || 0)}%</span>
                        </div>
                        <input type="range" min=${0} max=${100} step=${1} value=${Math.round(filters.glow || 0)} onChange=${(e) => updateFilter('glow', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>階調（ポスタリゼーション）</span>
                          <span>${(filters.posterize || 0) >= 2 ? `${Math.round(filters.posterize)}階調` : 'オフ'}</span>
                        </div>
                        <input type="range" min=${0} max=${16} step=${1} value=${Math.round(filters.posterize || 0)} onChange=${(e) => updateFilter('posterize', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                      <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                          <span>フィルムグレイン</span>
                          <span>${Math.round(filters.grain || 0)}%</span>
                        </div>
                        <input type="range" min=${0} max=${100} step=${1} value=${Math.round(filters.grain || 0)} onChange=${(e) => updateFilter('grain', Number(e.target.value))} className="w-full accent-amber-500" />
                      </label>
                    </div>
                  </div>

                  <!-- v8.1.3 Frosted Glass (backdropBlur) -->
                  ${(() => {
                    const bb = normalizeBackdropBlur(selectedClip.backdropBlur) || { px: 0, tint: 40 };
                    const setBb = (patch) => updateSelectedClip({ backdropBlur: { ...bb, ...patch } });
                    return html`
                      <div className="bg-zinc-950 p-2 rounded border border-sky-700/50 space-y-1.5">
                        <div className="text-[10px] font-bold text-sky-300">すりガラス（背景ぼかし）</div>
                        <label className="block">
                          <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                            <span>背景のぼかし</span>
                            <span className="font-mono text-sky-300">${Number(bb.px).toFixed(1)}px</span>
                          </div>
                          <input type="range" min=${0} max=${40} step=${0.5} value=${bb.px} onChange=${(e) => setBb({ px: Number(e.target.value) })} className="w-full accent-sky-500" />
                        </label>
                        <label className="block">
                          <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                            <span>乳白ティント</span>
                            <span className="font-mono text-sky-300">${Math.round(bb.tint)}%</span>
                          </div>
                          <input type="range" min=${0} max=${100} step=${1} value=${bb.tint} onChange=${(e) => setBb({ tint: Number(e.target.value) })} className="w-full accent-sky-500" />
                        </label>
                        <div className="text-[9px] text-zinc-500 leading-snug">クリップの背後に映っているものをぼかして、すりガラス風のパネルにします</div>
                      </div>
                    `;
                  })()}

                  <!-- v8.1.6 Posterize Time (posterizeFps) -->
                  ${(() => {
                    const pf = normalizePosterizeFps(selectedClip.posterizeFps);
                    return html`
                      <div className="bg-zinc-950 p-2 rounded border border-zinc-700/60 space-y-1.5">
                        <div className="text-[10px] font-bold text-zinc-200">コマ落とし（ポスタリゼーション・タイム）</div>
                        <div className="flex flex-wrap gap-1">
                          ${[null, 8, 12, 15, 24, 30].map((v) => html`
                            <button
                              key=${String(v)}
                              onClick=${() => updateSelectedClip({ posterizeFps: v })}
                              className=${`px-2 py-1 rounded border text-[10px] ${
                                pf === v
                                  ? 'bg-zinc-100 text-zinc-900 border-zinc-100 font-bold'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              ${v === null ? 'オフ' : `${v}fps`}
                            </button>
                          `)}
                        </div>
                        <div className="text-[9px] text-zinc-500 leading-snug">動きと入り演出を階段状に止めて、コマ落としの質感にします</div>
                      </div>
                    `;
                  })()}

                  <!-- v8.1.6 Beat Modifier (beatMod) -->
                  ${(() => {
                    const bm = normalizeBeatMod(selectedClip.beatMod);
                    const setBm = (patch) => updateSelectedClip({ beatMod: normalizeBeatMod({ ...(bm || { type: 'bounce' }), ...patch }) });
                    const amountMin = bm?.type === 'spin' ? -720 : 0;
                    const amountMax = bm?.type === 'bounce' ? 400 : bm?.type === 'spin' ? 720 : 200;
                    return html`
                      <div className="bg-zinc-950 p-2 rounded border border-rose-800/50 space-y-1.5">
                        <div className="text-[10px] font-bold text-rose-300">拍連動（BPM同期）</div>
                        <div className="flex flex-wrap gap-1">
                          ${[
                            { id: null, label: 'オフ' },
                            { id: 'bounce', label: 'バウンス' },
                            { id: 'pulse', label: 'パルス' },
                            { id: 'spin', label: 'スピン' },
                          ].map((o) => html`
                            <button
                              key=${String(o.id)}
                              onClick=${() => (o.id === null ? updateSelectedClip({ beatMod: null }) : setBm({ type: o.id }))}
                              className=${`px-2 py-1 rounded border text-[10px] ${
                                (bm?.type || null) === o.id
                                  ? 'bg-rose-500/30 border-rose-400 text-rose-100 font-bold'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              ${o.label}
                            </button>
                          `)}
                        </div>
                        ${bm ? html`
                          <label className="block">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>${bm.type === 'bounce' ? '跳ね幅 (px)' : bm.type === 'pulse' ? '拡縮量 (%)' : '回転量 (度/拍)'}</span>
                              <span className="font-mono text-rose-300">${bm.amount}</span>
                            </div>
                            <input type="range" min=${amountMin} max=${amountMax} step=${1} value=${bm.amount} onChange=${(e) => setBm({ amount: Number(e.target.value) })} className="w-full accent-rose-500" />
                          </label>
                          <label className="block">
                            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                              <span>周期（拍）</span>
                              <span className="font-mono text-rose-300">${bm.perBeat}</span>
                            </div>
                            <input type="range" min=${1} max=${8} step=${1} value=${bm.perBeat} onChange=${(e) => setBm({ perBeat: Number(e.target.value) })} className="w-full accent-rose-500" />
                          </label>
                        ` : ''}
                        <div className="text-[9px] text-zinc-500 leading-snug">プロジェクトのBPMと拍オフセットに同期してクリップを揺らします</div>
                      </div>
                    `;
                  })()}

                  <div className="grid grid-cols-2 gap-2">
                    <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-rose-300 mb-0.5">
                        <span>音圧バウンス連動</span>
                        <span>${Math.round((audioReactive.zoom || 0) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        value=${Math.round((audioReactive.zoom || 0) * 100)}
                        onChange=${(e) => updateReactive('zoom', Number(e.target.value) / 100)}
                        className="w-full accent-rose-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-zinc-800">
                      <div className="flex justify-between text-[10px] text-rose-300 mb-0.5">
                        <span>音圧フラッシュ連動</span>
                        <span>${Math.round((audioReactive.glow || 0) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        value=${Math.round((audioReactive.glow || 0) * 100)}
                        onChange=${(e) => updateReactive('glow', Number(e.target.value) / 100)}
                        className="w-full accent-rose-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-fuchsia-800/40">
                      <div className="flex justify-between text-[10px] text-fuchsia-300 mb-0.5">
                        <span>音圧グリッチ連動</span>
                        <span>${Math.round((audioReactive.glitch || 0) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        value=${Math.round((audioReactive.glitch || 0) * 100)}
                        onChange=${(e) => updateReactive('glitch', Number(e.target.value) / 100)}
                        className="w-full accent-fuchsia-500"
                      />
                    </label>

                    <label className="bg-zinc-950 p-1.5 rounded border border-fuchsia-800/40">
                      <div className="flex justify-between text-[10px] text-fuchsia-300 mb-0.5">
                        <span>音圧シェイク連動</span>
                        <span>${Math.round((audioReactive.shake || 0) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min=${0}
                        max=${100}
                        value=${Math.round((audioReactive.shake || 0) * 100)}
                        onChange=${(e) => updateReactive('shake', Number(e.target.value) / 100)}
                        className="w-full accent-fuchsia-500"
                      />
                    </label>
                  </div>

                  ${selectedShapeStyle && html`
                    <div className="bg-zinc-950 p-2 rounded-lg border border-fuchsia-700/50 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-fuchsia-300">図形・パターン設定（編集中）</span>
                        <span className="text-[10px] font-mono text-zinc-400">${activeShapeStyle.type}</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        ${SHAPE_TYPES.map((st) => html`
                          <button
                            key=${st.id}
                            onClick=${() => handleShapeFieldChange({ type: st.id })}
                            className=${`px-2 py-0.5 rounded border text-[10px] ${
                              activeShapeStyle.type === st.id
                                ? 'bg-fuchsia-600 border-fuchsia-400 text-white font-bold'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                            }`}
                          >
                            ${st.label}
                          </button>
                        `)}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800 flex items-center justify-between">
                          <span className="text-[10px] text-zinc-400">主色</span>
                          <input
                            type="color"
                            value=${activeShapeStyle.color}
                            onChange=${(e) => handleShapeFieldChange({ color: e.target.value })}
                            className="w-6 h-5 rounded bg-zinc-950 border border-zinc-700 cursor-pointer"
                          />
                        </label>
                        <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800 flex items-center justify-between">
                          <span className="text-[10px] text-zinc-400">副色</span>
                          <input
                            type="color"
                            value=${activeShapeStyle.accentColor}
                            onChange=${(e) => handleShapeFieldChange({ accentColor: e.target.value })}
                            className="w-6 h-5 rounded bg-zinc-950 border border-zinc-700 cursor-pointer"
                          />
                        </label>
                        <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>密度</span>
                            <span>${activeShapeStyle.density}</span>
                          </div>
                          <input
                            type="range"
                            min=${2}
                            max=${24}
                            value=${activeShapeStyle.density}
                            onChange=${(e) => handleShapeFieldChange({ density: Number(e.target.value) })}
                            className="w-full accent-fuchsia-500"
                          />
                        </label>
                        <label className="bg-zinc-900 p-1.5 rounded border border-zinc-800">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>速度</span>
                            <span>${Number(activeShapeStyle.speed).toFixed(1)}</span>
                          </div>
                          <input
                            type="range"
                            min=${-3}
                            max=${3}
                            step=${0.2}
                            value=${activeShapeStyle.speed}
                            onChange=${(e) => handleShapeFieldChange({ speed: Number(e.target.value) })}
                            className="w-full accent-fuchsia-500"
                          />
                        </label>
                      </div>
                    </div>
                  `}
                  ${!selectedTextStyle && html`
                    <div className="bg-zinc-950 p-2 rounded-lg border border-cyan-800/50 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <${Icons.Pipette} className="w-3.5 h-3.5 text-cyan-400" />
                          <span className="text-[11px] font-semibold text-cyan-300">
                            指定色の透明化 (${colorKeys.length}/${MAX_COLOR_KEYS})
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick=${addOrUpdateKeyframe}
                            className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold flex items-center gap-1"
                            title="現在の透過設定をキーフレームに記録（KF間リニア補間）"
                          >
                            <${Icons.Diamond} className="w-2.5 h-2.5" />
                            <span>KF打刻</span>
                          </button>
                          <button
                            onClick=${handleAddColorKey}
                            disabled=${colorKeys.length >= MAX_COLOR_KEYS}
                            className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-[10px] font-semibold flex items-center gap-0.5"
                          >
                            <${Icons.Plus} className="w-3 h-3" />
                            <span>色追加</span>
                          </button>
                        </div>
                      </div>

                      ${colorKeys.length === 0
                        ? html`
                            <p className="text-[10px] text-zinc-400">
                              「+ 色追加」を押してキャンバスから透明にしたい色をスポイト指定できます（最大5セット・キーフレームでリニア変化対応）。
                            </p>
                          `
                        : html`
                            <div className="space-y-1.5">
                              ${colorKeys.map((ck, idx) => {
                                const isPicking = eyedropperSlotIndex === idx;
                                return html`
                                  <div
                                    key=${ck.id || idx}
                                    className=${`p-1.5 rounded border space-y-1.5 ${
                                      isPicking
                                        ? 'bg-cyan-950/50 border-cyan-400'
                                        : 'bg-zinc-900/90 border-zinc-800'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1.5">
                                      <div className="flex items-center gap-1.5">
                                        <input
                                          type="checkbox"
                                          checked=${Boolean(ck.enabled)}
                                          onChange=${(e) => handleUpdateColorKey(idx, { enabled: e.target.checked }, { saveUndo: true })}
                                          className="accent-cyan-500 cursor-pointer"
                                          title="このセットを有効/無効"
                                        />
                                        <span className="text-[10px] font-mono text-zinc-400">#${idx + 1}</span>
                                        <input
                                          type="color"
                                          value=${ck.color}
                                          onChange=${(e) => handleUpdateColorKey(idx, { color: e.target.value, enabled: true })}
                                          className="w-6 h-5 rounded bg-zinc-950 border border-zinc-700 cursor-pointer"
                                        />
                                        <span className="text-[10px] font-mono text-zinc-300 uppercase">
                                          ${ck.color}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-1">
                                        <button
                                          onClick=${() => setEyedropperSlotIndex?.(isPicking ? null : idx)}
                                          className=${`px-2 py-0.5 rounded border text-[10px] font-semibold flex items-center gap-1 ${
                                            isPicking
                                              ? 'bg-cyan-500 text-zinc-950 border-cyan-300'
                                              : 'bg-zinc-800 hover:bg-zinc-700 text-cyan-300 border-zinc-700'
                                          }`}
                                          title="キャンバスをタップして色を採取"
                                        >
                                          <${Icons.Pipette} className="w-3 h-3" />
                                          <span>${isPicking ? '採取中...' : 'スポイト'}</span>
                                        </button>
                                        <button
                                          onClick=${guardDelete(() => handleRemoveColorKey(idx))}
                                          data-del-guard="1"
                                          className="p-1 rounded bg-zinc-800 hover:bg-rose-950 text-rose-400"
                                          title="このセットを削除"
                                        >
                                          <${Icons.X} className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2">
                                      <label className="block">
                                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                                          <span>色誤差</span>
                                          <span className="font-mono text-cyan-300">${Math.round(ck.tolerance)}%</span>
                                        </div>
                                        <input
                                          type="range"
                                          min=${0}
                                          max=${100}
                                          step=${1}
                                          value=${Math.round(ck.tolerance)}
                                          onChange=${(e) => handleUpdateColorKey(idx, { tolerance: Number(e.target.value) })}
                                          className="w-full accent-cyan-500"
                                        />
                                      </label>

                                      <label className="block">
                                        <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
                                          <span>透明化強度</span>
                                          <span className="font-mono text-cyan-300">${Math.round(ck.strength)}%</span>
                                        </div>
                                        <input
                                          type="range"
                                          min=${0}
                                          max=${100}
                                          step=${1}
                                          value=${Math.round(ck.strength)}
                                          onChange=${(e) => handleUpdateColorKey(idx, { strength: Number(e.target.value) })}
                                          className="w-full accent-cyan-500"
                                        />
                                      </label>
                                    </div>
                                  </div>
                                `;
                              })}
                            </div>
                          `}

                      ${(selectedClip.keyframes || []).length > 0 && html`
                        <div className="text-[10px] text-sky-300/90">
                          ※キーフレーム間は色・色誤差・透明化強度がリニア補間されます（KF位置で変更すると自動反映）
                        </div>
                      `}
                    </div>
                  `}
                `}
          </div>
        `}

        <!-- TAB 6: AUTO BEAT-SYNC GENERATOR, STAGE & EXPORT SETTINGS -->
        ${activeTab === 'studio' && html`
          <div className="space-y-2.5 text-xs">
            <!-- v2.10.0 Procedural Shape / Pattern Clip Creator -->
            <div className="bg-zinc-950 p-2 rounded-lg border border-fuchsia-700/50 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-semibold text-fuchsia-300 flex items-center gap-1">
                  <${Icons.Sparkles} className="w-3.5 h-3.5" />
                  <span>図形・背景パターン追加（画像不要・${LANE_NAMES[activeLane]}）</span>
                </span>
                <button
                  onClick=${() => onAddShapeClipToTimeline?.({ shapeStyle: { ...draftShape }, transform: { ...draftShapeTransform } })}
                  className="px-2.5 py-1 rounded bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-[11px] flex items-center gap-1 shadow"
                >
                  <${Icons.Plus} className="w-3 h-3" />
                  <span>タイムラインに追加</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                ${SHAPE_TYPES.map((st) => html`
                  <button
                    key=${st.id}
                    onClick=${() => setDraftShape((p) => ({ ...p, type: st.id }))}
                    className=${`px-2 py-0.5 rounded border text-[10px] ${
                      draftShape.type === st.id
                        ? 'bg-fuchsia-600 border-fuchsia-400 text-white font-bold'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    ${st.label}
                  </button>
                `)}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <label className="flex items-center gap-1 text-zinc-400">
                  <span>主色</span>
                  <input
                    type="color"
                    value=${draftShape.color}
                    onChange=${(e) => setDraftShape((p) => ({ ...p, color: e.target.value }))}
                    className="w-6 h-5 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-1 text-zinc-400">
                  <span>副色</span>
                  <input
                    type="color"
                    value=${draftShape.accentColor}
                    onChange=${(e) => setDraftShape((p) => ({ ...p, accentColor: e.target.value }))}
                    className="w-6 h-5 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-1 text-zinc-400">
                  <span>密度:${draftShape.density}</span>
                  <input
                    type="range"
                    min=${2}
                    max=${24}
                    value=${draftShape.density}
                    onChange=${(e) => setDraftShape((p) => ({ ...p, density: Number(e.target.value) }))}
                    className="w-16 accent-fuchsia-500"
                  />
                </label>
                <label className="flex items-center gap-1 text-zinc-400">
                  <span>速度:${Number(draftShape.speed).toFixed(1)}</span>
                  <input
                    type="range"
                    min=${-3}
                    max=${3}
                    step=${0.2}
                    value=${draftShape.speed}
                    onChange=${(e) => setDraftShape((p) => ({ ...p, speed: Number(e.target.value) }))}
                    className="w-16 accent-fuchsia-500"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1.5 border-t border-fuchsia-900/40 text-[10px]">
                <label className="bg-zinc-900/80 px-2 py-1 rounded border border-zinc-800">
                  <div className="flex justify-between text-zinc-400 mb-0.5">
                    <span>不透明度</span>
                    <span className="font-mono text-sky-300">${Math.round((draftShapeTransform.opacity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min=${0}
                    max=${100}
                    value=${Math.round((draftShapeTransform.opacity ?? 1) * 100)}
                    onChange=${(e) => setDraftShapeTransform((p) => ({ ...p, opacity: Number(e.target.value) / 100 }))}
                    className="w-full accent-sky-500"
                  />
                </label>
                <label className="bg-zinc-900/80 px-2 py-1 rounded border border-zinc-800">
                  <div className="flex justify-between text-zinc-400 mb-0.5">
                    <span>X位置</span>
                    <span className="font-mono text-zinc-200">${draftShapeTransform.x}</span>
                  </div>
                  <input
                    type="range"
                    min=${-360}
                    max=${360}
                    value=${draftShapeTransform.x}
                    onChange=${(e) => setDraftShapeTransform((p) => ({ ...p, x: Number(e.target.value) }))}
                    className="w-full accent-sky-500"
                  />
                </label>
                <label className="bg-zinc-900/80 px-2 py-1 rounded border border-zinc-800">
                  <div className="flex justify-between text-zinc-400 mb-0.5">
                    <span>Y位置</span>
                    <span className="font-mono text-zinc-200">${draftShapeTransform.y}</span>
                  </div>
                  <input
                    type="range"
                    min=${-640}
                    max=${640}
                    value=${draftShapeTransform.y}
                    onChange=${(e) => setDraftShapeTransform((p) => ({ ...p, y: Number(e.target.value) }))}
                    className="w-full accent-sky-500"
                  />
                </label>
                <label className="bg-zinc-900/80 px-2 py-1 rounded border border-fuchsia-800/40">
                  <div className="flex justify-between text-fuchsia-300 mb-0.5">
                    <span>傾きX (シアー横)</span>
                    <span className="font-mono">${draftShapeTransform.skewX}°</span>
                  </div>
                  <input
                    type="range"
                    min=${-75}
                    max=${75}
                    value=${draftShapeTransform.skewX}
                    onChange=${(e) => setDraftShapeTransform((p) => ({ ...p, skewX: Number(e.target.value) }))}
                    className="w-full accent-fuchsia-500"
                  />
                </label>
                <label className="bg-zinc-900/80 px-2 py-1 rounded border border-fuchsia-800/40">
                  <div className="flex justify-between text-fuchsia-300 mb-0.5">
                    <span>傾きY (シアー縦)</span>
                    <span className="font-mono">${draftShapeTransform.skewY}°</span>
                  </div>
                  <input
                    type="range"
                    min=${-75}
                    max=${75}
                    value=${draftShapeTransform.skewY}
                    onChange=${(e) => setDraftShapeTransform((p) => ({ ...p, skewY: Number(e.target.value) }))}
                    className="w-full accent-fuchsia-500"
                  />
                </label>
                <label className="bg-zinc-900/80 px-2 py-1 rounded border border-amber-700/40">
                  <div className="flex justify-between text-amber-300 mb-0.5">
                    <span>Z位置 (優先度)</span>
                    <span className="font-mono">${draftShapeTransform.zIndex}</span>
                  </div>
                  <input
                    type="range"
                    min=${0}
                    max=${400}
                    step=${10}
                    value=${Math.max(0, Math.min(400, Number(draftShapeTransform.zIndex) || 0))}
                    onChange=${(e) => setDraftShapeTransform((p) => ({ ...p, zIndex: Number(e.target.value) }))}
                    className="w-full accent-amber-500"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-zinc-500">Zプリセット:</span>
                  ${[
                    { label: '背景(20)', val: 20 },
                    { label: '中景(120)', val: 120 },
                    { label: 'FX(220)', val: 220 },
                    { label: '最前(310)', val: 310 },
                  ].map((zp) => html`
                    <button
                      key=${zp.val}
                      type="button"
                      onClick=${() => setDraftShapeTransform((p) => ({ ...p, zIndex: zp.val }))}
                      className=${`px-1.5 py-0.5 rounded border text-[9px] ${
                        Number(draftShapeTransform.zIndex) === zp.val
                          ? 'bg-amber-600 border-amber-400 text-white font-bold'
                          : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      ${zp.label}
                    </button>
                  `)}
                </div>
                <button
                  type="button"
                  onClick=${() => {
                    const defZ = ['stripe', 'checker', 'halftone', 'burst'].includes(draftShape.type) ? 20 : 220;
                    setDraftShapeTransform({ x: 0, y: 0, zIndex: defZ, opacity: 1, skewX: 0, skewY: 0 });
                  }}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-[10px]"
                >
                  位置/Z/傾きリセット
                </button>
              </div>
            </div>
            <div className="bg-zinc-950 p-2 rounded-lg border border-purple-700/40 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-purple-300 flex items-center gap-1">
                  <${Icons.Wand2} className="w-3.5 h-3.5" />
                  <span>クイック自動音ハメ生成（${LANE_NAMES[activeLane]}）</span>
                </span>
                <label className="flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked=${autoClearFirst}
                    onChange=${(e) => setAutoClearFirst(e.target.checked)}
                    className="accent-purple-500"
                  />
                  <span>既存を置換</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value=${autoBeatStep}
                  onChange=${(e) => setAutoBeatStep(Number(e.target.value))}
                  className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px]"
                >
                  <option value=${0.5}>1/2拍ごと（高速連打）</option>
                  <option value=${1}>1拍ごと（4つ打ち）</option>
                  <option value=${2}>2拍ごと（標準）</option>
                  <option value=${4}>4拍ごと（1小節）</option>
                </select>

                <select
                  value=${autoTransition}
                  onChange=${(e) => setAutoTransition(e.target.value)}
                  className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px]"
                >
                  ${TRANSITIONS.map((tr) => html`
                    <option key=${tr.id} value=${tr.id}>演出: ${tr.label}</option>
                  `)}
                </select>

                <button
                  onClick=${() =>
                    onAutoBeatFill?.({
                      beatStep: autoBeatStep,
                      transitionIn: autoTransition,
                      replaceLane: autoClearFirst,
                    })
                  }
                  className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white font-semibold text-[11px] ml-auto"
                >
                  自動配置を実行
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="bg-zinc-950 p-2 rounded-lg border border-zinc-800 space-y-1.5">
                <div className="text-[11px] text-zinc-400">ステージ背景カラー</div>
                <div className="flex flex-wrap items-center gap-1">
                  ${BG_PRESETS.map((bg) => html`
                    <button
                      key=${bg.id}
                      onClick=${() => setBgConfig({ c1: bg.c1, c2: bg.c2 })}
                      className=${`px-2 py-0.5 rounded border text-[10px] ${
                        bgConfig?.c1 === bg.c1 && bgConfig?.c2 === bg.c2
                          ? 'border-purple-400 text-white font-semibold bg-zinc-800'
                          : 'border-zinc-800 text-zinc-400 bg-zinc-900'
                      }`}
                    >
                      ${bg.label}
                    </button>
                  `)}
                  <input
                    type="color"
                    value=${bgConfig?.c1 || '#09090b'}
                    onChange=${(e) => setBgConfig((prev) => ({ ...prev, c1: e.target.value }))}
                    className="w-6 h-6 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                    title="上部背景色"
                  />
                  <input
                    type="color"
                    value=${bgConfig?.c2 || '#09090b'}
                    onChange=${(e) => setBgConfig((prev) => ({ ...prev, c2: e.target.value }))}
                    className="w-6 h-6 rounded bg-zinc-900 border border-zinc-700 cursor-pointer"
                    title="下部背景色"
                  />
                </div>
              </div>

              <div className="bg-zinc-950 p-2 rounded-lg border border-zinc-800 space-y-1.5">
                <div className="text-[11px] text-zinc-400">ステージサイズ（座標系）</div>
                <div className="text-[10px] text-zinc-500 leading-snug">
                  現在: ${stageSize?.width || 720}×${stageSize?.height || 1280}。ステージは座標系（論理座標）で、書き出し解像度はステージに対する倍率です。
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  ${STAGE_PRESETS.map((p) => html`
                    <button
                      key=${p.id}
                      type="button"
                      onClick=${() => { setStageDraftW(String(p.width)); setStageDraftH(String(p.height)); }}
                      className=${`px-2 py-0.5 rounded border text-[10px] ${
                        Number(stageDraftW) === p.width && Number(stageDraftH) === p.height
                          ? 'border-purple-400 text-white font-semibold bg-zinc-800'
                          : 'border-zinc-800 text-zinc-400 bg-zinc-900'
                      }`}
                    >
                      ${p.label}
                    </button>
                  `)}
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min="16"
                    max="4096"
                    value=${stageDraftW}
                    onChange=${(e) => setStageDraftW(e.target.value)}
                    className="w-16 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-100"
                    title="幅"
                  />
                  <span className="text-[10px] text-zinc-500">×</span>
                  <input
                    type="number"
                    min="16"
                    max="4096"
                    value=${stageDraftH}
                    onChange=${(e) => setStageDraftH(e.target.value)}
                    className="w-16 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-100"
                    title="高さ"
                  />
                </div>
                <div className="text-[10px] text-zinc-500">基準点（旧キャンバスの置き場所）</div>
                <div className="grid grid-cols-3 gap-1 w-32">
                  ${[
                    ['top-left', '左上'], ['top', '上'], ['top-right', '右上'],
                    ['left', '左'], ['center', '中央'], ['right', '右'],
                    ['bottom-left', '左下'], ['bottom', '下'], ['bottom-right', '右下'],
                  ].map(([id, label]) => html`
                    <button
                      key=${id}
                      type="button"
                      onClick=${() => setStageAnchor(id)}
                      className=${`px-1 py-0.5 rounded border text-[10px] ${
                        stageAnchor === id
                          ? 'border-purple-400 text-white font-semibold bg-zinc-800'
                          : 'border-zinc-800 text-zinc-400 bg-zinc-900'
                      }`}
                    >
                      ${label}
                    </button>
                  `)}
                </div>
                <div className="flex items-center gap-1">
                  ${[
                    ['absolute', '絶対座標（移動のみ）'],
                    ['ratio', '比率（拡縮する）'],
                  ].map(([id, label]) => html`
                    <button
                      key=${id}
                      type="button"
                      onClick=${() => setStageMode(id)}
                      className=${`px-2 py-0.5 rounded border text-[10px] ${
                        stageMode === id
                          ? 'border-purple-400 text-white font-semibold bg-zinc-800'
                          : 'border-zinc-800 text-zinc-400 bg-zinc-900'
                      }`}
                    >
                      ${label}
                    </button>
                  `)}
                </div>
                <button
                  type="button"
                  disabled=${!onApplyStageSize || (Number(stageDraftW) === (stageSize?.width || 720) && Number(stageDraftH) === (stageSize?.height || 1280))}
                  onClick=${() => {
                    const w = Math.round(Number(stageDraftW) || 0);
                    const h = Math.round(Number(stageDraftH) || 0);
                    if (w >= 16 && h >= 16 && w <= 4096 && h <= 4096) {
                      onApplyStageSize?.({ size: { width: w, height: h }, anchor: stageAnchor, mode: stageMode });
                    }
                  }}
                  className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-semibold text-[11px]"
                >
                  サイズを変更（座標も変換）
                </button>
              </div>

              <div className="bg-zinc-950 p-2 rounded-lg border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-300">書き出し設定 ＆ 指定範囲 / AI調整用出力</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick=${() => setExportRange?.((r) => ({ ...r, enabled: false }))}
                      className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        !exportRange?.enabled
                          ? 'bg-rose-600 border-rose-500 text-white'
                          : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                      }`}
                    >
                      フル尺
                    </button>
                    <button
                      onClick=${() => setExportRange?.((r) => ({ ...r, enabled: true }))}
                      className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        exportRange?.enabled
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                      }`}
                    >
                      指定範囲のみ
                    </button>
                  </div>
                </div>

                ${exportRange?.enabled && html`
                  <div className="p-2 rounded bg-zinc-900/90 border border-emerald-700/50 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="text-zinc-400">開始(秒):</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max=${Math.max(0, Number((maxDuration - 0.1).toFixed(2)))}
                        value=${Number(exportRange.start ?? 0)}
                        onChange=${(e) => {
                          const s = Math.max(0, Math.min(maxDuration - 0.1, Number(e.target.value) || 0));
                          setExportRange((r) => ({
                            ...r,
                            start: s,
                            end: Math.max(Number((s + 0.1).toFixed(2)), r.end),
                          }));
                        }}
                        className="w-16 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 font-mono text-white text-center"
                      />
                      <span className="text-zinc-400">〜 終了(秒):</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        max=${Number(maxDuration.toFixed(2))}
                        value=${Number(exportRange.end ?? maxDuration)}
                        onChange=${(e) => {
                          const en = Math.max(0.1, Math.min(maxDuration, Number(e.target.value) || maxDuration));
                          setExportRange((r) => ({
                            ...r,
                            end: Math.max(Number((r.start + 0.1).toFixed(2)), en),
                          }));
                        }}
                        className="w-16 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 font-mono text-white text-center"
                      />
                      <span className="font-mono text-emerald-300 ml-auto">
                        (${Math.max(0.1, (Number(exportRange.end) || 0) - (Number(exportRange.start) || 0)).toFixed(1)}秒間)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        onClick=${() => {
                          const s = Number(currentTime.toFixed(2));
                          setExportRange((r) => ({
                            ...r,
                            enabled: true,
                            start: s,
                            end: Math.min(maxDuration, Math.max(Number((s + 0.5).toFixed(2)), r.end)),
                          }));
                        }}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                      >
                        現在位置を開始に
                      </button>
                      <button
                        onClick=${() => {
                          const en = Number(currentTime.toFixed(2));
                          setExportRange((r) => ({
                            ...r,
                            enabled: true,
                            end: Math.max(Number((r.start + 0.2).toFixed(2)), en),
                          }));
                        }}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                      >
                        現在位置を終了に
                      </button>
                      ${selectedClip && html`
                        <button
                          onClick=${() =>
                            setExportRange({
                              enabled: true,
                              start: Number(selectedClip.startTime.toFixed(2)),
                              end: Number(selectedClip.endTime.toFixed(2)),
                            })
                          }
                          className="px-2 py-0.5 rounded bg-emerald-900/60 hover:bg-emerald-800/70 border border-emerald-600/50 text-[10px] text-emerald-200"
                        >
                          選択クリップ区間
                        </button>
                      `}
                    </div>
                  </div>
                `}

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick=${() => onExportVideo?.({ aiDebugMode: false })}
                    disabled=${exportActive}
                    className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-[10px] font-bold text-white flex items-center gap-1"
                  >
                    <${Icons.Download} className="w-3 h-3" />
                    <span>${exportRange?.enabled ? '指定範囲を通常出力' : 'フル尺を通常出力'}</span>
                  </button>

                  <button
                    onClick=${() => onExportVideo?.({ aiDebugMode: true })}
                    disabled=${exportActive}
                    className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-[10px] font-bold text-white flex items-center gap-1"
                    title="絶対秒数・クリップID・波形HUDを焼き込んだAI調整用軽量動画を出力"
                  >
                    <${Icons.Sparkles} className="w-3 h-3" />
                    <span>${exportRange?.enabled ? '指定範囲をAI調整用出力' : 'AI調整用出力 (HUD付)'}</span>
                  </button>

                  <button
                    onClick=${onOpenAiLoopModal}
                    className="px-2.5 py-1 rounded bg-cyan-950/90 hover:bg-cyan-900 border border-cyan-500/70 text-[10px] font-bold text-cyan-200 flex items-center gap-1"
                    title="AI確認用出力・プロンプトコピー・JSON即リロードをまとめた専用画面を開く"
                  >
                    <${Icons.Sparkles} className="w-3 h-3 text-cyan-300" />
                    <span>AIループ専用画面</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/80">
                  <select
                    value=${exportConfig?.exportEngine || 'auto'}
                    onChange=${(e) => setExportConfig((p) => ({ ...p, exportEngine: e.target.value }))}
                    title="書き出しエンジン切替"
                    className="px-2 py-1 rounded bg-zinc-900 border border-cyan-800/70 text-[10px] font-semibold text-cyan-200"
                  >
                    <option value="auto">自動高速 (WebCodecs)</option>
                    <option value="realtime">互換リアルタイム録画</option>
                  </select>

                  <select
                    value=${exportConfig?.aiDebugFps || 10}
                    onChange=${(e) => setExportConfig((p) => ({ ...p, aiDebugFps: Number(e.target.value) }))}
                    title="AI調整用動画のフレームレート"
                    className="px-2 py-1 rounded bg-zinc-900 border border-cyan-800/70 text-[10px] font-mono text-cyan-200"
                  >
                    <option value=${8}>AI用: 8fps (最速・最軽量)</option>
                    <option value=${10}>AI用: 10fps (推奨・バランス)</option>
                    <option value=${12}>AI用: 12fps (標準)</option>
                    <option value=${15}>AI用: 15fps (高精細)</option>
                  </select>

                  <label
                    className=${`px-2 py-1 rounded border text-[10px] flex items-center gap-1 cursor-pointer ${
                      exportConfig?.aiTextOnly
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-semibold'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                    }`}
                    title="ONにするとAI調整用出力で背景画像やFXを省き、黒背景＋文字＋HUDのみ高速出力します"
                  >
                    <input
                      type="checkbox"
                      checked=${Boolean(exportConfig?.aiTextOnly)}
                      onChange=${(e) => setExportConfig((p) => ({ ...p, aiTextOnly: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>AI用:文字特化(背景省略)</span>
                  </label>
                </div>

                ${(() => {
                  const targetDur = exportRange?.enabled
                    ? Math.max(0.1, (Number(exportRange.end) || maxDuration) - (Number(exportRange.start) || 0))
                    : maxDuration;
                  const plan = computeExportPlan({
                    durationSec: targetDur,
                    sizeLimitEnabled: Boolean(exportConfig?.sizeLimitEnabled),
                    targetSizeMb: Number(exportConfig?.targetSizeMb) || 50,
                    fixedBitrate: Number(exportConfig?.bitrate) || 6_000_000,
                    exportResolution: exportConfig?.exportResolution || 'auto',
                    fps: Number(exportConfig?.fps) || 30,
                    aiDebugMode: false,
                  });
                  const vMbps = (plan.videoBitrate / 1_000_000).toFixed(2);
                  const aKbps = Math.round(plan.audioBitrate / 1000);
                  return html`
                    <div className="p-2 rounded bg-zinc-900/90 border border-rose-800/40 space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-semibold text-rose-200">容量・ビットレート制御</span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick=${() => setExportConfig((p) => ({ ...p, sizeLimitEnabled: true }))}
                            className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              exportConfig?.sizeLimitEnabled
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                            }`}
                          >
                            目標サイズ(MB)
                          </button>
                          <button
                            onClick=${() => setExportConfig((p) => ({ ...p, sizeLimitEnabled: false }))}
                            className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              !exportConfig?.sizeLimitEnabled
                                ? 'bg-amber-600 border-amber-500 text-white'
                                : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                            }`}
                          >
                            固定画質(Mbps)
                          </button>
                        </div>
                      </div>

                      ${exportConfig?.sizeLimitEnabled
                        ? html`
                            <div className="flex flex-wrap items-center gap-1 text-[10px]">
                              ${[10, 25, 50, 100].map((mb) => html`
                                <button
                                  key=${mb}
                                  onClick=${() => setExportConfig((p) => ({ ...p, sizeLimitEnabled: true, targetSizeMb: mb }))}
                                  className=${`px-2 py-0.5 rounded border font-mono ${
                                    Number(exportConfig?.targetSizeMb) === mb
                                      ? 'bg-rose-500/25 border-rose-400 text-rose-200 font-bold'
                                      : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                                  }`}
                                >
                                  ${mb === 50 ? '50MB(Discord)' : `${mb}MB`}
                                </button>
                              `)}
                              <div className="flex items-center gap-1 ml-auto">
                                <input
                                  type="number"
                                  min="2"
                                  max="2000"
                                  step="1"
                                  value=${Number(exportConfig?.targetSizeMb) || 50}
                                  onChange=${(e) => {
                                    const v = Math.max(2, Math.min(2000, Number(e.target.value) || 50));
                                    setExportConfig((p) => ({ ...p, sizeLimitEnabled: true, targetSizeMb: v }));
                                  }}
                                  className="w-14 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 font-mono text-white text-center"
                                />
                                <span className="text-zinc-400 font-mono">MB</span>
                              </div>
                            </div>
                          `
                        : html`
                            <div className="flex items-center gap-1.5">
                              <select
                                value=${exportConfig?.bitrate || 6000000}
                                onChange=${(e) => setExportConfig((p) => ({ ...p, bitrate: Number(e.target.value) }))}
                                className="flex-1 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[10px] font-mono text-amber-200"
                              >
                                <option value=${2500000}>軽量 2.5Mbps</option>
                                <option value=${6000000}>標準 6.0Mbps</option>
                                <option value=${12000000}>高画質 12.0Mbps</option>
                              </select>
                            </div>
                          `}

                      <div className="text-[10px] font-mono text-zinc-300 bg-zinc-950/90 px-2 py-1 rounded border border-zinc-800 flex flex-wrap items-center justify-between gap-1">
                        <span>映像 ${vMbps}Mbps + 音声 ${aKbps}kbps (${plan.resolutionLabel})</span>
                        <span className="text-emerald-300 font-bold">予測: 約${plan.estimatedMb.toFixed(1)}MB</span>
                      </div>
                    </div>
                  `;
                })()}

                ${(() => {
                  const targetDur = exportRange?.enabled
                    ? Math.max(0.1, (Number(exportRange.end) || maxDuration) - (Number(exportRange.start) || 0))
                    : maxDuration;
                  const animFmt = exportConfig?.animFormat || 'gif';
                  const animFmtMeta = ANIMATED_IMAGE_FORMATS.find((f) => f.id === animFmt) || ANIMATED_IMAGE_FORMATS[0];
                  const animPlan = computeAnimatedImagePlan({
                    format: animFmt,
                    durationSec: targetDur,
                    resolution: exportConfig?.animResolution || '360p',
                    fps: Number(exportConfig?.animFps) || 12,
                    gifColors: Number(exportConfig?.gifColors) || 256,
                    gifDither: exportConfig?.gifDither !== false,
                    webpQuality: Number(exportConfig?.webpQuality) || 80,
                    transparentBg: Boolean(exportConfig?.animTransparentBg),
                  });
                  return html`
                    <div className="p-2.5 rounded-lg bg-fuchsia-950/25 border border-fuchsia-700/50 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-fuchsia-600 text-white text-[9px] font-bold">v5.0 NEW</span>
                          <span className="text-[11px] font-bold text-fuchsia-200">アニメーション画像書き出し</span>
                        </div>
                        <span className="text-[9px] text-fuchsia-300/80">GIF / APNG / WebP (iPhone Safari対応)</span>
                      </div>

                      <div className="grid grid-cols-3 gap-1">
                        ${ANIMATED_IMAGE_FORMATS.map((f) => html`
                          <button
                            key=${f.id}
                            type="button"
                            onClick=${() => setExportConfig((p) => ({ ...p, animFormat: f.id }))}
                            className=${`px-2 py-1.5 rounded border text-left transition ${
                              animFmt === f.id
                                ? 'bg-fuchsia-600/35 border-fuchsia-400 text-white shadow'
                                : 'bg-zinc-950/90 border-zinc-800 text-zinc-300 hover:bg-zinc-900'
                            }`}
                          >
                            <div className="text-[11px] font-bold flex items-center justify-between">
                              <span>${f.label}</span>
                              <span className="text-[9px] font-mono opacity-75">.${f.ext}</span>
                            </div>
                            <div className="text-[9px] text-fuchsia-200/80 truncate">${f.badge}</div>
                          </button>
                        `)}
                      </div>

                      <div className="text-[10px] text-zinc-300 bg-zinc-950/75 px-2 py-1 rounded border border-zinc-800/80">
                        ${animFmtMeta.description}
                        ${animFmt === 'webp' && nativeWebpOk === false && html`
                          <div className="text-[9px] text-amber-300 mt-0.5">
                            ※ Safari環境を検知しました。WebP書出時は初回のみ軽量WASMエンコーダを自動読込して生成します（完全オフラインならAPNG/GIF推奨）。
                          </div>
                        `}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value=${exportConfig?.animResolution || '360p'}
                          onChange=${(e) => setExportConfig((p) => ({ ...p, animResolution: e.target.value }))}
                          title="アニメーション画像の解像度"
                          className="px-2 py-1 rounded bg-zinc-900 border border-fuchsia-800/70 text-[10px] font-mono text-fuchsia-100"
                        >
                          <option value="180p">${`${stageDimsLabel(0.25)} (超軽量)`}</option>
                          <option value="270p">${`${stageDimsLabel(0.375)} (軽量)`}</option>
                          <option value="360p">${`${stageDimsLabel(0.5)} (標準・推奨)`}</option>
                          <option value="480p">${`${stageDimsLabel(2 / 3)} (高画質)`}</option>
                          <option value="720p">${`${stageDimsLabel(1)} (原寸HD)`}</option>
                        </select>

                        <select
                          value=${Number(exportConfig?.animFps) || 12}
                          onChange=${(e) => setExportConfig((p) => ({ ...p, animFps: Number(e.target.value) }))}
                          title="アニメーション画像のフレームレート"
                          className="px-2 py-1 rounded bg-zinc-900 border border-fuchsia-800/70 text-[10px] font-mono text-fuchsia-100"
                        >
                          <option value=${5}>5 FPS (コマ送り)</option>
                          <option value=${8}>8 FPS (超軽量)</option>
                          <option value=${10}>10 FPS (軽量)</option>
                          <option value=${12}>12 FPS (推奨)</option>
                          <option value=${15}>15 FPS (滑らか)</option>
                          <option value=${20}>20 FPS (高滑らか)</option>
                          <option value=${24}>24 FPS (シネマ)</option>
                        </select>

                        <select
                          value=${Number(exportConfig?.animLoopCount ?? 0)}
                          onChange=${(e) => setExportConfig((p) => ({ ...p, animLoopCount: Number(e.target.value) }))}
                          title="ループ再生回数"
                          className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-200"
                        >
                          <option value=${0}>ループ: 無限</option>
                          <option value=${1}>ループ: 1回のみ</option>
                          <option value=${3}>ループ: 3回</option>
                        </select>

                        <label
                          className=${`px-2 py-1 rounded border text-[10px] flex items-center gap-1 cursor-pointer ${
                            exportConfig?.animTransparentBg
                              ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100 font-semibold'
                              : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                          }`}
                          title="ステージ背景色を塗らず透明背景で書き出します（スタンプや切り抜きアニメ向け・APNG/WebPは半透明α対応）"
                        >
                          <input
                            type="checkbox"
                            checked=${Boolean(exportConfig?.animTransparentBg)}
                            onChange=${(e) => setExportConfig((p) => ({ ...p, animTransparentBg: e.target.checked }))}
                            className="accent-fuchsia-400"
                          />
                          <span>背景透過</span>
                        </label>
                      </div>

                      ${animFmt === 'gif' && html`
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="text-zinc-400">GIF色数:</span>
                          ${[64, 128, 256].map((c) => html`
                            <button
                              key=${c}
                              type="button"
                              onClick=${() => setExportConfig((p) => ({ ...p, gifColors: c }))}
                              className=${`px-2 py-0.5 rounded border font-mono ${
                                (Number(exportConfig?.gifColors) || 256) === c
                                  ? 'bg-fuchsia-500/30 border-fuchsia-400 text-fuchsia-100 font-bold'
                                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                              }`}
                            >
                              ${c}色
                            </button>
                          `)}
                          <label
                            className=${`px-2 py-0.5 rounded border flex items-center gap-1 cursor-pointer ml-auto ${
                              exportConfig?.gifDither !== false
                                ? 'bg-fuchsia-500/20 border-fuchsia-500/70 text-fuchsia-100'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                            }`}
                            title="ON: グラデーション滑らか（Floyd-Steinberg） / OFF: 文字くっきり＆ファイル軽量"
                          >
                            <input
                              type="checkbox"
                              checked=${exportConfig?.gifDither !== false}
                              onChange=${(e) => setExportConfig((p) => ({ ...p, gifDither: e.target.checked }))}
                              className="accent-fuchsia-400"
                            />
                            <span>ディザリング</span>
                          </label>
                        </div>
                      `}

                      ${animFmt === 'webp' && html`
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="text-zinc-400 whitespace-nowrap">WebP画質:</span>
                          <input
                            type="range"
                            min="40"
                            max="100"
                            step="5"
                            value=${Number(exportConfig?.webpQuality) || 80}
                            onChange=${(e) => setExportConfig((p) => ({ ...p, webpQuality: Number(e.target.value) }))}
                            className="flex-1 accent-fuchsia-400"
                          />
                          <span className="font-mono text-fuchsia-200 font-bold w-9 text-right">
                            ${Number(exportConfig?.webpQuality) || 80}%
                          </span>
                        </div>
                      `}

                      <div className="text-[10px] font-mono bg-zinc-950/90 px-2 py-1 rounded border border-zinc-800 flex flex-wrap items-center justify-between gap-1">
                        <span className="text-zinc-300">
                          ${animPlan.resolutionLabel} / ${animPlan.targetFps}fps / 全${animPlan.totalFrames}f (${targetDur.toFixed(1)}s)
                        </span>
                        <span className=${animPlan.heavyWarning ? 'text-amber-300 font-bold' : 'text-fuchsia-300 font-bold'}>
                          目安: 約${animPlan.estimatedMb.toFixed(1)}MB
                        </span>
                      </div>

                      ${animPlan.heavyWarning && html`
                        <div className="text-[10px] text-amber-200 bg-amber-950/50 border border-amber-600/50 rounded px-2 py-1 flex flex-wrap items-center justify-between gap-1.5">
                          <span>フレーム数が多めです（${animPlan.totalFrames}f）。スマホでは「指定範囲」で3〜15秒に絞ると高速＆軽量です。</span>
                          ${!exportRange?.enabled && html`
                            <button
                              type="button"
                              onClick=${() => {
                                const s = Number(currentTime.toFixed(2));
                                const e = Math.min(maxDuration, Number((s + 5).toFixed(2)));
                                setExportRange({ enabled: true, start: s, end: Math.max(s + 0.5, e) });
                              }}
                              className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold whitespace-nowrap"
                            >
                              現在位置から5秒指定
                            </button>
                          `}
                        </div>
                      `}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick=${() => onOpenAnimatedImageModal?.()}
                          disabled=${!audioData}
                          className="py-1.5 px-3 rounded-lg bg-fuchsia-950/90 hover:bg-fuchsia-900 border border-fuchsia-500/70 disabled:opacity-50 text-[11px] font-bold text-fuchsia-200 flex items-center justify-center gap-1"
                          title="範囲・解像度・FPS・プレビューをまとめた専用小窓を開く"
                        >
                          <${Icons.Maximize2} className="w-3 h-3" />
                          <span>書き出し小窓</span>
                        </button>
                        <button
                          type="button"
                          onClick=${() => onExportAnimatedImage?.({ format: animFmt })}
                          disabled=${exportActive || !audioData}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 text-[11px] font-bold text-white flex items-center justify-center gap-1.5 shadow"
                        >
                          <${Icons.Image} className="w-3.5 h-3.5" />
                          <span>
                            ${exportRange?.enabled
                              ? `指定範囲を ${animFmtMeta.label} (.${animFmtMeta.ext}) 出力`
                              : `フル尺を ${animFmtMeta.label} (.${animFmtMeta.ext}) 出力`}
                          </span>
                        </button>
                      </div>
                    </div>
                  `;
                })()}

                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/80">
                  <select
                    value=${exportConfig?.fps || 30}
                    onChange=${(e) => setExportConfig((p) => ({ ...p, fps: Number(e.target.value) }))}
                    title="通常出力フレームレート (FPS)"
                    className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono"
                  >
                    ${[12, 15, 24, 30, 60].includes(Number(exportConfig?.fps || 30))
                      ? null
                      : html`<option value=${Number(exportConfig?.fps)}>${Number(exportConfig?.fps)} FPS (カスタム)</option>`}
                    <option value=${12}>通常: 12 FPS</option>
                    <option value=${15}>通常: 15 FPS</option>
                    <option value=${24}>通常: 24 FPS</option>
                    <option value=${30}>通常: 30 FPS (標準)</option>
                    <option value=${60}>通常: 60 FPS (滑らか)</option>
                  </select>

                  <select
                    value=${exportConfig?.exportResolution || 'auto'}
                    onChange=${(e) => setExportConfig((p) => ({ ...p, exportResolution: e.target.value }))}
                    title="通常動画の出力解像度"
                    className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono"
                  >
                    <option value="auto">解像度: 自動(サイズ最適)</option>
                    <option value="720p">${`${stageDimsLabel(1)} (HD)`}</option>
                    <option value="540p">${`${stageDimsLabel(0.75)} (軽量)`}</option>
                    <option value="360p">${`${stageDimsLabel(0.5)} (超軽量)`}</option>
                  </select>

                  <button
                    onClick=${() => setShowSafeZone((v) => !v)}
                    className=${`px-2 py-1 rounded border text-[10px] flex items-center gap-1 ${
                      showSafeZone
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    <${Icons.Frame} className="w-3 h-3" />
                    <span>SNS枠</span>
                  </button>

                  <button
                    onClick=${onCaptureSnapshot}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300 flex items-center gap-1"
                    title="現在のフレームをPNG画像として保存"
                  >
                    <${Icons.Camera} className="w-3 h-3" />
                    <span>静止画PNG</span>
                  </button>

                  <label
                    className=${`px-2 py-1 rounded border text-[10px] flex items-center gap-1 cursor-pointer ${
                      exportConfig?.compressAudioToAac !== false
                        ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-200 font-semibold'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}
                    title="ONにするとZIP保存時に重いWAV音源をブラウザ上で軽量なAAC (.m4a / 160kbps) に自動圧縮してZIPを大幅に軽くします"
                  >
                    <input
                      type="checkbox"
                      checked=${exportConfig?.compressAudioToAac !== false}
                      onChange=${(e) => setExportConfig((p) => ({ ...p, compressAudioToAac: e.target.checked }))}
                      className="accent-emerald-400"
                    />
                    <span>ZIP保存:WAV→AAC軽量化</span>
                  </label>

                  <button
                    onClick=${onNormalizeAllZIndex}
                    className="px-2 py-1 rounded bg-amber-950/80 hover:bg-amber-900 border border-amber-700 text-[10px] text-amber-200 font-semibold"
                    title="全文字をZ:310(最前面)、全FXをZ:200(文字の後ろ)に一括整理"
                  >
                    全文字Z最前面整理
                  </button>

                  <button
                    onClick=${guardDelete(() => {
                      if (window.confirm('タイムラインの全クリップを消去します。よろしいですか？（元に戻すで戻せます）')) onClearAllClips?.();
                    })}
                    data-del-guard="1"
                    className="px-2 py-1 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-[10px] text-rose-200 ml-auto"
                  >
                    全クリップ消去
                  </button>
                </div>
              </div>
            </div>
          </div>
        `}
      </div>
    </div>
  `;
}
