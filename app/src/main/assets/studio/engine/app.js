import {SampleSources,SampleMeter,sampleSnapshot,sampleFailure} from './sampleSources.js';
import React, { useState, useEffect, useRef, useCallback, useMemo } from '/runtime/react.js';
import { createRoot } from '/runtime/client.js';
import htm from '/runtime/htm.js';
import { carrySwapsAtCut, clipUsesSwapMorph, getMorphCacheStats } from './assetMorph.js?ver=8.4.2';
import { getFlexCacheStats, normalizeFlexShape, sliceFlexBone, stampFlexKey } from './flexBone.js?ver=8.4.2';
import { clipUsesDye, fitDyeToImage, getDyeCacheStats, mergeDye } from './partDye.js?ver=8.4.2';
import { Icons } from './icons.js?ver=8.4.2';
import { DeleteGuardOverlay, guardDelete } from './deleteGuard.js?ver=8.4.2';
import { SUPPORTED_LOCALES, TRANSLATION_FEEDBACK_DISCORD_URL, initLocale, setLocale, installAutoDomTranslator, t as translateJa } from './i18n.js?ver=8.4.2';
import {
  quantizeTime,
  extractPeaks,
  peakSamplesForDuration,
  getAudioEnergyAtTime,
  playMetronomeClick,
  createDemoAudio,
  createDemoDeck,
  MAX_SHORT_MEDIA_SEC,
  createTextCardAsset,
  downsampleImageFile,
  createAudioClipAsset,
  createVideoClipAsset,
  renderAudioCardCanvas,
  ensureAudioBuffer,
  ensureVideoFrames,
  isVideoFramesPending,
  predecodeAudioAssets,
  isSeDecodeCandidate,
  summarizeSeDecodeResults,
  ensureMainAudioBuffer,
  setMainAudioEventSink,
  audioBufferToWavBlob,
  ensureSegmentBuffer,
  ensureWholeTrackBuffer,
  analyzeWholeTrackEligibility,
  createSegmentedMainAudioData,
  buildAutoSegmentsFromFile,
  repairDegenerateMainSegments,
  refreshMainAudioPeaks,
  evictMainSegmentBuffers,
  releaseMainSegmentBuffers,
  getDeckItemCanvas,
  clearTextCardCache,
} from './audio.js?ver=8.4.2';
import {
  createMainSegment,
  getMainSegments,
  isSegmentedMainAudio,
  locateSegment,
  segmentStartOffsets,
  estimateSegmentDecodeMB,
  estimateWholeTrackPcmBytes,
  WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES,
  shouldDecodeWholeFirst,
  segmentSchedPositionAt,
  planWholeTrackSwitch,
} from './mainSegments.js?ver=8.4.2';
import {
  detectMp3ConvertCandidate,
  detectSaveMp3Preflight,
  convertMainAudioToMp3,
} from './mp3Convert.js?ver=8.4.2';
import {
  STAGE_WIDTH,
  STAGE_HEIGHT,
  getStageSize,
  setStageSize as setStageSizeModule,
  normalizeStageSize,
  DEFAULT_STAGE_SIZE,
  EXPORT_FPS,
  LANE_COUNT,
  LANE_NAMES,
  MAX_COLOR_KEYS,
  getClipZIndex,
  evaluateClipZIndex,
  makeRenderOrderComparator,
  evaluateClipZMode,
  normalizeZMode,
  getDefaultZIndexForLane,
  evaluateClipTransform,
  evaluateClipFlexLag,
  evaluateClipColorKeys,
  evaluateClipFilters,
  normalizeShapeStyle,
  normalizeFilters,
  normalizeColorKeys,
  rgbToHex,
  sampleClipColorAtStagePoint,
  clearRendererImageCaches,
  prewarmMorphFields,
  prewarmDyedImages, // v8.2.0
  getDownscaleCacheStats,
  getTextBitmapCacheStats,
  renderStageFrame,
  setRenderEffectSets,
} from './renderer.js?ver=8.4.2';
import { TimelinePanel } from './timeline.js?ver=8.4.2';
import { subscribeVideoLoad } from './videoFrames.js?ver=8.4.2';
import { VideoLoadBanner } from './videoLoadUi.js?ver=8.4.2';
import { playheadBus, PLAYBACK_UI_INTERVAL_MS, PLAYBACK_UI_INTERVAL_LIGHT_MS, createPlayRunGuard } from './playheadBus.js?ver=8.4.2';
import { usePreviewSettings, createFrameGate, useCanvasRenderSize, appSettings, useAppSettings, resolvePreviewShadow, reportPreviewFrameMs } from './appSettings.js?ver=8.4.2';
import { parseLyricsText } from './lyricsImport.js?ver=8.4.2';
import { formatClock, ExportProgressOverlay } from './exportProgress.js?ver=8.4.2';
import { InspectorDeck } from './inspector.js?ver=8.4.2';
import {
  createStageSizeConverter,
  countStageConvertTargets,
  isStageRootClip,
} from './stageResize.js?ver=8.4.2';
import { FloatingPreviewWindow } from './floatingPreview.js?ver=8.4.2';
import { buildSectionsFromCutPoints } from './vocalSections.js?ver=8.4.2';
import {
  createMidiMainAudioData,
  createMidiStageAsset,
  parseMidiSong,
  normalizeMidiSettings,
  isMidiFileName,
  midiBakeKey,
  ensureNightBackground,
  getMidiBankStatus,
  getMidiStageBgStatus,
  registerMidiBank,
  registerMidiStageBackground,
  removeMidiBank,
  removeMidiStageBackground,
} from './midiMain.js?ver=8.4.2';
import { DEFAULT_VOCAL_MIX_CONFIG } from './vocalMix.js?ver=8.4.2';
import { DEFAULT_INTRO_OUTRO_CONFIG } from './introOutro.js?ver=8.4.2';
import { APP_VERSION, DISMISS_STORAGE_KEY, AI_FULL_SPEC_TEXT } from './releaseNotes.js?ver=8.4.2';
import { buildAiStateMark, sanitizeLoadedFileName } from './aiStateMark.js?ver=8.4.2';
import { defaultHubBase, fetchHubSamples, resolveSampleUrl, formatSampleSize, formatSampleUpdated } from './hubSamples.js?ver=8.4.2';
import {
  describeSplitPart,
  validateSplitPartSet,
  createSplitPartAccumulator,
  accumulateSplitPart,
  finalizeSplitPartMerge,
} from './splitMerge.js?ver=8.4.2';
import {
  getAutoSaveSummary,
  saveAutoSaveSnapshot,
  restoreAutoSaveSnapshot,
  clearAutoSaveSnapshot,
  carryPersistedKey,
  readAutoSaveBlobRecord,
} from './autoSaveDb.js?ver=8.4.2';
import {
  createLoadLogRecorder,
  shouldAutoRecordLoadLog,
  readLoadLogRecord,
  evaluatePreviousSessionLog,
  lastLoadLogMilestone,
  LOAD_LOG_MILESTONE_LABELS,
  acknowledgeLoadLog,
  scheduleAutosaveSurvivalCheckpoints,
  createSentinelStatusTracker,
  createSentinelBadgeVisibility,
  applySentinelBadgeDom,
  formatSessionRecordLines,
} from './loadLogStore.js?ver=8.4.2';
import { createHeaderMenuController, applyHeaderMenuDom } from './headerUi.js?ver=8.4.2';
import {
  exportProjectZip,
  setCanvasGuardEventSink,
  exportProjectRangeZip,
  importProjectZip,
  exportProjectJson,
  buildAiLoopPromptPackage,
  applyProjectOrPatchJson,
  inspectZipPackageWithHandle,
  exportAssetPackZip,
  importAssetPackZip,
  exportGroupPatchPackage,
  importGroupPatchFile,
  importPatchPackZip,
  buildAiIntroSpecPackage,
  buildVermilionBhsScenario,
  exportAiSampleZip,
  exportRigPackZip,
  importRigPackZip,
  measureDeckAssetBytes,
  buildMainAudioByteModel,
  ensureDeckAssetBytesDetermined,
  determineMainAudioByteModel,
  estimateSplitFixedOverheadBytes,
  measureReferencesBytes,
  exportProjectSplitZip,
  exportSplitAssetPacks,
  exportDiffPackZip,
} from './projectArchive.js?ver=8.4.2';
import { remapAppendedProject, collectTimelineAssetIds } from './projectRelay.js?ver=8.4.2';
import {
  planTimeSplit,
  planAssetSplit,
  buildProjectCatalog,
  parseAssetRequest,
  buildAssetRequestPlan,
  collectUsageRanges,
  sanitizeSplitBaseName,
  sanitizeFileNameBase,
  projectSaveFileName,
  seedFileNameBaseFromFileName,
  splitPartFileName,
  splitAssetPackFileName,
  createDebouncedCallback,
  formatBytesMB,
  SPLIT_TARGET_PRESETS_MB,
  SPLIT_DEFAULT_TARGET_MB,
} from './projectSplit.js?ver=8.4.2';
import { applyClipAssetSwap } from './clipAssetSwap.js?ver=8.4.2';
import { repairBlankDeckImages, copyCanvasSource } from './canvasGuard.js?ver=8.4.2';
import { ensureAudioContextRunning, resetPlaybackAudioSession } from './audioSession.js?ver=8.4.2';
import { collectStillAssetIds } from './stillsModel.js?ver=8.4.2';
import {
  mergeReferencesWithinLimit,
  referencesTotalBytes,
} from './referencesModel.js?ver=8.4.2';
import {
  isStreamInstallSupported,
  isStreamInstallFallback,
  streamInstallZipFromUrl,
  packageTypeFromInstalled,
  discardInstalledZip,
} from './zipStreamInstall.js?ver=8.4.2';

const html = htm.bind(React.createElement);

// v6.20.5: SE assets are decoded lazily; playback keeps this many seconds
// of upcoming SE clips decoded ahead of the playhead.
const SE_PREDECODE_WINDOW_SEC = 12;
// v6.20.27: 区間連結メイン音源で、再生ヘッドがこの秒数以内に近づいた
// 未スケジュール区間を先読みデコード＋予約する（区間境界の無音化防止）。
const MAIN_SEGMENT_PRELOAD_SEC = 20;

// v6.18.43: 起動画面（vermilion-studio.php の boot_screen_html）へ進み具合を知らせる
const bootLog = (text) => {
  try {
    window.__vstBoot?.log?.(text);
  } catch (_) {}
};
bootLog('app modules OK');

/**
 * v6.16.0: 重いモーダル画面は初めて開いたときに読み込む（起動時の読み込み・解析を軽くする）。
 * 一度開いた後は従来どおり常に表示ツリーに残すので、閉じた後の状態の扱いは変わらない。
 */
function lazyModal(loader, exportName) {
  let loaded = null;
  let pending = null;
  const load = () => {
    if (!pending) {
      pending = loader().then((mod) => {
        loaded = mod[exportName];
        return loaded;
      });
    }
    return pending;
  };
  function LazyModal(props) {
    const [Comp, setComp] = useState(() => loaded);
    const [wanted, setWanted] = useState(Boolean(props.isOpen) || Boolean(loaded));
    useEffect(() => {
      if (props.isOpen && !wanted) setWanted(true);
    }, [props.isOpen, wanted]);
    useEffect(() => {
      if (!wanted || Comp) return undefined;
      let alive = true;
      load()
        .then((c) => {
          if (alive) setComp(() => c);
        })
        .catch((err) => console.error(`[VERMILION] ${exportName} の読み込みに失敗しました:`, err));
      return () => {
        alive = false;
      };
    }, [wanted, Comp]);
    if (!Comp) return null;
    return html`<${Comp} ...${props} />`;
  }
  LazyModal.displayName = `Lazy(${exportName})`;
  LazyModal.preload = load;
  return LazyModal;
}

const TimingSyncModal = lazyModal(() => import('./timingModal.js?ver=8.4.2'), 'TimingSyncModal');
const AiLoopModal = lazyModal(() => import('./aiLoopModal.js?ver=8.4.2'), 'AiLoopModal');
const SpecHistoryModal = lazyModal(() => import('./specHistoryModal.js?ver=8.4.2'), 'SpecHistoryModal');
const ModularProjectModal = lazyModal(() => import('./modularModal.js?ver=8.4.2'), 'ModularProjectModal');
const RigAssemblyModal = lazyModal(() => import('./rigAssemblyModal.js?ver=8.4.2'), 'RigAssemblyModal');
const AssetManagerModal = lazyModal(() => import('./assetManagerModal.js?ver=8.4.2'), 'AssetManagerModal');
const VocalRecModal = lazyModal(() => import('./vocalRecModal.js?ver=8.4.2'), 'VocalRecModal');
const AnimatedImageExportModal = lazyModal(() => import('./animatedImageModal.js?ver=8.4.2'), 'AnimatedImageExportModal');
const ProExportModal = lazyModal(() => import('./proExportModal.js?ver=8.4.2'), 'ProExportModal');
const ProMixModal = lazyModal(() => import('./proMixModal.js?ver=8.4.2'), 'ProMixModal');
const AssetAddModal = lazyModal(() => import('./assetAddModal.js?ver=8.4.2'), 'AssetAddModal'); // v6.18.0
const SettingsModal = lazyModal(() => import('./settingsModal.js?ver=8.4.2'), 'SettingsModal'); // v6.18.0
const BenchmarkModal = lazyModal(() => import('./benchmarkModal.js?ver=8.4.2'), 'BenchmarkModal'); // v6.18.18
const DebugModal = lazyModal(() => import('./debugModal.js?ver=8.4.2'), 'DebugModal'); // v6.18.33
const StillImageModal = lazyModal(() => import('./stillImageModal.js?ver=8.4.2'), 'StillImageModal'); // v6.20.36
const ReferencesModal = lazyModal(() => import('./referencesModal.js?ver=8.4.2'), 'ReferencesModal'); // v6.20.39
const EffectSetMakerModal = lazyModal(() => import('./effectSetMakerModal.js?ver=8.4.2'), 'EffectSetMakerModal'); // v8.1.9
const CompareCanvasModal = lazyModal(() => import('./compareCanvasModal.js?ver=8.4.2'), 'CompareCanvasModal'); // v8.1.15

function cloneClips(list) {
  return list.map((c) => ({
    ...c,
    textStyle: c.textStyle ? { ...c.textStyle } : undefined,
    shapeStyle: c.shapeStyle ? { ...c.shapeStyle } : undefined,
    filters: c.filters ? { ...c.filters } : undefined,
    audioReactive: c.audioReactive ? { ...c.audioReactive } : undefined,
    assetSwaps: Array.isArray(c.assetSwaps) ? c.assetSwaps.map((s) => ({ ...s })) : undefined,
    swapMorph: c.swapMorph ? { ...c.swapMorph } : undefined, // v8.1.13
    flexBone: c.flexBone ? { ...c.flexBone } : undefined, // v8.4.0
    autoBlink: c.autoBlink ? { ...c.autoBlink } : undefined,
    autoLipSync: c.autoLipSync ? { ...c.autoLipSync } : undefined,
    springFollow: c.springFollow ? { ...c.springFollow } : undefined,
    rigLight: c.rigLight ? { ...c.rigLight } : undefined,
    autoEyeSaccade: c.autoEyeSaccade ? { ...c.autoEyeSaccade } : undefined,
    expressions: Array.isArray(c.expressions)
      ? c.expressions.map((ex) => ({ ...ex, parts: { ...(ex.parts || {}) } }))
      : undefined,
    poses: Array.isArray(c.poses)
      ? c.poses.map((p) => {
          const tr = {};
          Object.entries(p.transforms || {}).forEach(([k, v]) => {
            tr[k] = { ...v };
          });
          return { ...p, transforms: tr };
        })
      : undefined,
    colorKeys: Array.isArray(c.colorKeys) ? c.colorKeys.map((ck) => ({ ...ck })) : [],
    keyframes: Array.isArray(c.keyframes)
      ? c.keyframes.map((k) => ({
          ...k,
          filters: k.filters ? { ...k.filters } : undefined,
          colorKeys: Array.isArray(k.colorKeys) ? k.colorKeys.map((ck) => ({ ...ck })) : undefined,
        }))
      : [],
  }));
}

// v6.16.0: 再生中も滑らかに進む時刻表示（Reactは空のspanだけを描き、中身は直接更新）
function LiveTimeText({ currentTime, digits = 2 }) {
  const ref = useRef(null);
  const write = (t) => {
    if (ref.current) ref.current.textContent = (Number(t) || 0).toFixed(digits);
  };
  useEffect(() => {
    write(playheadBus.live ? playheadBus.t : currentTime);
  });
  useEffect(() => playheadBus.subscribe((t) => write(t)), [digits]);
  return html`<span ref=${ref} />`;
}

// v8.2.2: 画面サイズの確認カードに並べる答え。元のファイルのサイズが
// 分かるときはそれを先頭に置き、分からないときは横長と縦長を並べる。
function stageSizeAskChoices(hint, current) {
  const same = (a, b) => a.width === b.width && a.height === b.height;
  const shape = (s) => (s.width > s.height ? '横長' : s.width < s.height ? '縦長' : '正方形');
  const label = (s) =>
    same(s, current)
      ? `${shape(s)} ${s.width}×${s.height} のまま`
      : `${shape(s)} ${s.width}×${s.height} にする`;
  const list = [];
  const add = (s, recommended = false) => {
    if (!list.some((x) => same(x, s))) list.push({ ...s, recommended, label: label(s) });
  };
  if (hint) add(hint, true);
  if (!hint || same(hint, current)) add({ width: 1280, height: 720 });
  add(current);
  return list;
}

// v8.2.1: 読めずに書き出しへ写らなかった動画の知らせ（黙って抜けたままにしない）
const missingVideoText = (names) =>
  names.length > 0 ? `⚠ 読めなかった動画は写っていません: ${names.join('、')}` : '';

function VermilionStudio({ isEmbed = false, initialProjectZipUrl = '', initialProjectZipName = '', initialProjectAutoLoad = false, initialLang = '', playerMode = false }) {
  const [locale, setLocaleState] = useState(() => initLocale(initialLang));
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    return installAutoDomTranslator(document.body);
  }, []);
  const handleChangeLocale = useCallback((nextLang) => {
    const resolved = setLocale(nextLang);
    setLocaleState(resolved);
  }, []);

  const [audioData, setAudioData] = useState(null);
  // v7.0.36: 非同期処理（MP3変換の完了適用など）が「今の音源が、
  // 処理を開始したときの音源のままか」を同一性で確認するための鏡。
  const audioDataRef = useRef(null);
  useEffect(() => {
    audioDataRef.current = audioData;
  }, [audioData]);
  const [deck, setDeck] = useState([]);
  const [clips, setClips] = useState([]);
  const [selectedClipId, setSelectedClipId] = useState(null);
  const [selectedClipIds, setSelectedClipIds] = useState([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [timingModalOpen, setTimingModalOpen] = useState(false);
  // v6.18.9: 再生中に画面全体を細かく更新する必要がある画面（音ズレ調整）を開いているか
  const playbackUiFastRef = useRef(false);
  playbackUiFastRef.current = timingModalOpen;
  const [aiLoopModalOpen, setAiLoopModalOpen] = useState(false);
  const [modularModalOpen, setModularModalOpen] = useState(false);
  const [rigModalOpen, setRigModalOpen] = useState(false);
  const [assetManagerOpen, setAssetManagerOpen] = useState(false);
  const [assetAddOpen, setAssetAddOpen] = useState(false); // v6.18.0: 素材追加の専用画面
  const [settingsOpen, setSettingsOpen] = useState(false); // v6.18.0: 設定画面
  const [benchmarkOpen, setBenchmarkOpen] = useState(false); // v6.18.18: 書き出しベンチマーク
  const [benchmarkAutoRecipe, setBenchmarkAutoRecipe] = useState(null); // v6.18.32: { text, nonce } 開いたらすぐ計測
  const [debugOpen, setDebugOpen] = useState(false); // v6.18.33: デバッグコマンド
  const [stillModalOpen, setStillModalOpen] = useState(false); // v6.20.36: サムネイル作成
  const [referencesModalOpen, setReferencesModalOpen] = useState(false); // v6.20.39: リファレンス
  const [effectMakerOpen, setEffectMakerOpen] = useState(false); // v8.1.9: エフェクト制作
  const [compareCanvasOpen, setCompareCanvasOpen] = useState(false); // v8.1.15: 比較キャンバス
  const [debugAutoPaste, setDebugAutoPaste] = useState(null); // { text, nonce }
  const appPrefs = useAppSettings();
  // v6.18.43: 画面が出たら起動画面を閉じる
  useEffect(() => {
    bootLog('UI mounted');
    try {
      window.__vstBoot?.done?.();
    } catch (_) {}
  }, []);
  // v6.18.33: デバッグモードの ON/OFF に合わせて、実験フラグの反映とログ記録を切り替える
  useEffect(() => {
    let alive = true;
    import('./debugCommands.js?ver=8.4.2')
      .then((m) => {
        if (!alive) return;
        m.applyDebugFlags(appPrefs.debugMode);
        if (appPrefs.debugMode) m.installDebugLog();
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [appPrefs.debugMode]);
  // v6.18.1: 読込メニュー・音源差し替え警告
  const [loadMenuOpen, setLoadMenuOpen] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false); // v6.18.4: 保存メニュー
  const saveMenuRef = useRef(null);
  const [audioReplaceWarnOpen, setAudioReplaceWarnOpen] = useState(false);
  const [audioRenameDraft, setAudioRenameDraft] = useState(null); // v6.18.2: 音源名の変更（null=閉じている）
  const [audioSegmentsOpen, setAudioSegmentsOpen] = useState(false); // v6.20.27: 音源の連結モーダル
  const [rangeExportOpen, setRangeExportOpen] = useState(false); // v6.20.30: 区間の切り出しモーダル
  // v7.0.22: AI共有用の分割保存モーダル（時間区切り／素材区切り＋全体カタログ同梱）
  const [splitSaveOpen, setSplitSaveOpen] = useState(false);
  const [splitSaveMode, setSplitSaveMode] = useState('time'); // 'time' | 'assets'
  const [splitSaveTargetMb, setSplitSaveTargetMb] = useState(String(SPLIT_DEFAULT_TARGET_MB));
  const [splitSaveBaseName, setSplitSaveBaseName] = useState('');
  const [splitAssetMode, setSplitAssetMode] = useState('byKind'); // 'byKind' | 'fill'
  const [splitPlanState, setSplitPlanState] = useState(null); // { mode, targetMb, assetMode, plan, assetBytes, audioModel } | { error }
  // v7.0.27: generation guard for split-plan refreshes (same class
  // as the v7.0.25 play-run guard). Through v7.0.26 refreshSplitPlan
  // had NO ordering guard: every tab switch / preset tap / target
  // keystroke started an async measurement + planning run, and the
  // runs installed their results in COMPLETION order — a slow time
  // plan could land after the user had already switched to the
  // asset tab, so the dialog showed one mode's plan list under the
  // other mode's labels and description (device recording
  // 2026-12-16: a time-style row "0.0〜165.6秒 / クリップ366件・
  // 素材149点 約31.3MB" inside the asset tab, an overflow badge
  // computed against a stale 10 MB target shown next to the 40 MB
  // setting), and 実行 could run a plan whose mode differed from
  // the one on screen. Each refresh now takes a generation number;
  // only the latest generation may install its result, and the
  // installed state is stamped with the parameters it was computed
  // for so the dialog can refuse to present (or execute) a plan
  // whose parameters no longer match the UI.
  const splitPlanGenRef = useRef(0);
  // v7.0.28: the target-input debounce is a CANCELLABLE debouncer
  // (projectSplit.createDebouncedCallback). Through v7.0.27 the raw
  // timer was never cancelled by the preset / tab / split-method /
  // open / close handlers, and its callback captured the target
  // value at keystroke time: type a custom size, tap a preset
  // within 300 ms, and the preset's plan landed first — then the
  // stale timer fired, installed a plan stamped for the old value,
  // and the dialog stuck on "見積もりを計算中..." with execute
  // disabled (the stamp guard refused to show it, and nothing ever
  // scheduled another refresh; v7.0.27 independent audit A). Now
  // every other control cancels the debouncer, and its callback
  // calls the LATEST refreshSplitPlan through splitRefreshRef, so
  // even an uncancelled late fire recomputes for the controls as
  // they are at fire time.
  const splitRefreshRef = useRef(null);
  const splitTargetDebouncerRef = useRef(null);
  if (!splitTargetDebouncerRef.current) {
    splitTargetDebouncerRef.current = createDebouncedCallback(300, () => {
      splitRefreshRef.current?.();
    });
  }
  const [rangeExportStart, setRangeExportStart] = useState('0');
  const [rangeExportEnd, setRangeExportEnd] = useState('0');
  const loadMenuRef = useRef(null);
  const projectFileInputRef = useRef(null);
  const appendProjectInputRef = useRef(null); // v6.20.30: 続きの連結用プロジェクトZIP入力
  const splitPartsInputRef = useRef(null); // v8.1.5: 分割ZIP一括オープン用（複数選択）
  const splitOpenFilesRef = useRef(new Map()); // v8.1.5: パート番号 -> File（照合済み）
  const splitOpenCancelRef = useRef(false); // v8.1.5: 一括オープンのキャンセル要求
  const loadCancelHandlerRef = useRef(null); // v8.1.5: 読込オーバーレイのキャンセルボタンの受け口
  const audioFileInputRef = useRef(null);
  const audioAppendInputRef = useRef(null); // v6.20.27: 連結へのファイル追加用
  const imageFileInputRef = useRef(null);
  const videoFileInputRef = useRef(null);
  const seFileInputRef = useRef(null);
  const lyricsFileInputRef = useRef(null);
  const midiBankFileInputRef = useRef(null); // v8.1.1: MIDI音源バンク (.sf2) 登録用
  const midiBgFileInputRef = useRef(null); // v8.1.1: MIDIステージ背景画の登録用
  const [midiBankStatus, setMidiBankStatus] = useState(null); // v8.1.1: { bank, bg }
  const [modularModalTab, setModularModalTab] = useState('assetGroups');
  const [groupNames, setGroupNames] = useState({});
  // v8.1.7: プロジェクト定義テキストエフェクトセット（名前 -> 順序付き列）
  const [effectSets, setEffectSets] = useState({});
  // v8.1.8: 保存ファイル名のベース（空なら従来の vermilion_project_日時）。
  // 保存メニューで見える形で編集でき、プロジェクトJSON・自動保存に残る。
  const [fileNameBase, setFileNameBase] = useState('');
  // v8.1.10: 最後に開いたプロジェクトのファイル名（AI確認用動画・引き継ぎテキストの「状態の印」に出す）
  const [loadedFileName, setLoadedFileName] = useState('');
  const effectSetsRef = useRef({});
  useEffect(() => {
    effectSetsRef.current = effectSets;
    setRenderEffectSets(effectSets);
  }, [effectSets]);
  const [assetGroups, setAssetGroups] = useState([]);
  const [sceneGroups, setSceneGroups] = useState([]);
  const [stills, setStills] = useState([]); // v6.20.36: 静止画（サムネイル／壁紙）
  const [references, setReferences] = useState([]); // v6.20.39: リファレンス（同梱ドキュメント）
  const [aiEditHistory, setAiEditHistory] = useState([]);
  const [soloGroupIds, setSoloGroupIds] = useState(null);
  const [activeGroupPreview, setActiveGroupPreview] = useState(null);
  const [autoSaveBanner, setAutoSaveBanner] = useState(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState({ saving: false, savedAt: null });
  const autoSaveReadyRef = useRef(false);
  const autoSaveBannerRef = useRef(null);
  const autoSaveTimerRef = useRef(null);
  const autoSaveInFlightRef = useRef(false);
  const latestAutoSaveStateRef = useRef(null);
  // v7.0.8: while an export runs, auto-save must not START — the
  // v7.0.7 device record shows a full auto-save (main-audio write,
  // asset save, snapshot write, prune) running alongside the export
  // that died inside the join at F≈144 MB. Timings that arrive
  // during the hold are remembered and flushed once when the last
  // export ends. Manual saves (force) are NOT held.
  const autoSaveExportHoldRef = useRef(0);
  const autoSaveHeldPendingRef = useRef(false);
  const autoSaveHeldLineRef = useRef(false);
  const flushAutoSaveNowRef = useRef(null);
  // v7.0.29: AAC キャッシュの保持者 { descriptor, blob, entryRef,
  // blobKey }。読み込み・復元・書き出し捕捉で差し替わるだけの参照で、
  // 信用はしない — 使う側 (書き出し・ZIP同梱) が毎回キー照合で検証する。
  // state ではないため再描画もオートセーブの依存配列も発火しない。
  const audioCacheHolderRef = useRef(null);
  // v8.0.0: MIDI ベイクキャッシュの保持者 { key, blob, blobKey }。
  // AAC キャッシュと同じ作法 (信用せず、使う側がキー照合で検証)。
  const midiBakeCacheHolderRef = useRef(null);
  const [floatingPreviewOpen, setFloatingPreviewOpen] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenHudVisible, setFullscreenHudVisible] = useState(true);
  // v7.0.40: プレイヤーモード (player="1")。再生確認ダイアログ・
  // 早期適用・開始済み・失敗表示の状態。playerStartedRef /
  // playerEarlyAppliedRef は非同期の読み込みコールバックから参照する
  // ため ref と state を併用する。
  const [playerPromptOpen, setPlayerPromptOpen] = useState(false);
  const [playerStarted, setPlayerStarted] = useState(false);
  const [playerLoadError, setPlayerLoadError] = useState('');
  const playerStartedRef = useRef(false);
  const playerEarlyAppliedRef = useRef(false);
  const playerPromptDismissedRef = useRef(false);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [vocalModalOpen, setVocalModalOpen] = useState(false);
  const [proMixModalOpen, setProMixModalOpen] = useState(false);
  const [recordedVocal, setRecordedVocal] = useState(null);
  const [vocalTakes, setVocalTakes] = useState([]);
  const [vocalSections, setVocalSections] = useState([]);
  // v6.18.45: AIからの確認依頼（プロMIXの確認画面に出す場面と候補値）。{ items, nonce }
  const [vocalReview, setVocalReview] = useState({ items: [], nonce: 0 });
  const [vocalSectionTarget, setVocalSectionTarget] = useState(null);
  const [vocalMixConfig, setVocalMixConfig] = useState(() => ({ ...DEFAULT_VOCAL_MIX_CONFIG }));
  const [introOutroConfig, setIntroOutroConfig] = useState(() => ({
    theme: DEFAULT_INTRO_OUTRO_CONFIG.theme,
    intro: { ...DEFAULT_INTRO_OUTRO_CONFIG.intro },
    outro: { ...DEFAULT_INTRO_OUTRO_CONFIG.outro },
  }));
  const [specModalState, setSpecModalState] = useState(() => {
    try {
      const dismissed = localStorage.getItem(DISMISS_STORAGE_KEY);
      // v6.18.0: 設定画面で「新バージョンのお知らせ：表示しない」のときは自動で開かない
      if (dismissed !== APP_VERSION && appSettings.whatsNewPopup) {
        return { open: true, tab: 'whatsnew', isAutoPopup: true };
      }
    } catch (_) {}
    return { open: false, tab: 'whatsnew', isAutoPopup: false };
  });

  // Undo / Redo History
  const [historyPast, setHistoryPast] = useState([]);
  const [historyFuture, setHistoryFuture] = useState([]);
  const dragHistorySavedRef = useRef(false);

  // Playback & Rhythm Controls
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [bpm, setBpm] = useState(128);
  const [beatOffset, setBeatOffset] = useState(0);
  const [quantizeEnabled, setQuantizeEnabled] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loopClipEnabled, setLoopClipEnabled] = useState(false);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const [vocalCancelEnabled, setVocalCancelEnabled] = useState(false);
  const vocalCancelRef = useRef(false);
  const audioGraphRef = useRef(null);

  // Pad & Lane Controls
  const [padMode, setPadMode] = useState('switch');
  const [activeLane, setActiveLane] = useState(0);
  const [mutedLanes, setMutedLanes] = useState([false, false, false, false]);
  const [soloLanes, setSoloLanes] = useState([false, false, false, false]);
  const [lockedLanes, setLockedLanes] = useState([false, false, false, false]);

  // Stage, Timeline & Export Settings
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [activeTab, setActiveTab] = useState('pads');
  const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [bgConfig, setBgConfig] = useState({ c1: '#09090b', c2: '#09090b' });
  // v8.1.0: ステージサイズ (プロジェクト属性)。React state と renderer の
  // モジュール状態は applyStageSize で常に揃える (描画・書き出し・各
  // モーダルはモジュール状態を読む)。
  const [stageSize, setStageSizeState] = useState({ width: 720, height: 1280 });
  // v8.2.2: 画面サイズの記録が無い自動保存（v8.2.1 以前）を復元した後、
  // 利用者が選ぶまで立てておく。{ hint: {width,height} | null } か null。
  // 立っている間の自動保存にはサイズを書かない（未確認の 720x1280 を
  // 正しい値として残さず、次の復元でももう一度たずねるため）。
  const [stageSizeAsk, setStageSizeAsk] = useState(null);
  // explicit: 読み込み・利用者の操作など、サイズが確かに決まった場面。
  // 差分パッチのように現在値を渡し直すだけの経路は false にする。
  const applyStageSize = useCallback((next, { explicit = true } = {}) => {
    const norm = normalizeStageSize(next);
    if (!norm) return;
    const before = getStageSize();
    if (explicit || before.width !== norm.width || before.height !== norm.height) setStageSizeAsk(null);
    setStageSizeModule(norm);
    setStageSizeState((prev) =>
      prev.width === norm.width && prev.height === norm.height ? prev : norm
    );
  }, []);
  // ステージサイズ変更の進捗 (チャンク変換中だけ立つ)。変換は作業配列の
  // 中だけで行い、完了時に一括で差し替えるので途中状態は保存に乗らない。
  const [stageResizeProgress, setStageResizeProgress] = useState(null);
  const stageResizeAbortRef = useRef(false);
  const [exportConfig, setExportConfig] = useState({
    fps: EXPORT_FPS,
    bitrate: 6_000_000,
    sizeLimitEnabled: true,
    targetSizeMb: 50,
    exportResolution: 'auto',
    aiDebugFps: 12,
    aiDebugQuality: 'high',
    aiTextOnly: false,
    exportEngine: 'auto',
    compressAudioToAac: true,
    animFormat: 'gif',
    animResolution: '360p',
    animFps: 12,
    animLoopCount: 0,
    gifColors: 256,
    gifDither: true,
    webpQuality: 80,
    animTransparentBg: false,
    proContainer: 'mp4',
    proVideoCodec: 'avc',
    proH264Profile: 'auto',
    proBitrateMode: 'variable',
    proKeyFrameIntervalSec: 2,
    proHardwareAcceleration: 'no-preference',
    proAudioCodec: 'aac',
    proAudioBitrate: 128_000,
    proAudioSampleRate: 48000,
    proAudioChannels: 2,
  });
  const [exportRange, setExportRange] = useState({ enabled: false, start: 0, end: 15 });
  const [exportState, setExportState] = useState({ active: false, progress: 0, label: '', url: null, file: null, meta: '', format: '' });
  const [exportPreviewModalOpen, setExportPreviewModalOpen] = useState(false);
  const [animExportModalState, setAnimExportModalState] = useState({ open: false, presetScope: null });
  const [proExportModalOpen, setProExportModalOpen] = useState(false);
  const [remoteZipPrompt, setRemoteZipPrompt] = useState(null);
  // v8.1.4: 公式サンプル一覧モーダルの状態。null=閉 / {status:'loading'} /
  // {status:'ready', samples} / {status:'empty'} / {status:'error', message}。
  const activeList=useRef(null), hubRequest=useRef(0);
  const [sampleTicket,setSampleTicket]=useState(null);
  const [hubSamplesModal, setHubSamplesModal] = useState(null);
  // v8.1.5: 分割ZIP一括オープンの照合結果モーダル。null=閉 /
  // { plan } = validateSplitPartSet の結果（不足・混入がある時だけ出す）。
  const [splitOpenConfirm, setSplitOpenConfirm] = useState(null);
  const hubBaseRef = useRef('');
  const remoteZipInitRef = useRef(false);
  const [debugLogs, setDebugLogs] = useState([]);
  const [debugLogOpen, setDebugLogOpen] = useState(false);
  const pushDebugLog = useCallback((level, message, detail = '') => {
    const ts = new Date().toLocaleTimeString('ja-JP', { hour12: false });
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts,
      level: level || 'info',
      message: String(message || ''),
      detail: detail ? String(detail) : '',
    };
    setDebugLogs((prev) => [...prev.slice(-199), entry]);
  }, []);

  useEffect(() => {
    const onWinErr = (ev) => {
      pushDebugLog('error', ev?.message || 'Window Error', ev?.error?.stack || `${ev?.filename || ''}:${ev?.lineno || ''}`);
    };
    const onRej = (ev) => {
      const reason = ev?.reason;
      pushDebugLog('error', reason?.message || String(reason || 'Unhandled Rejection'), reason?.stack || '');
    };
    window.addEventListener('error', onWinErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onWinErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, [pushDebugLog]);
  const [loadState, setLoadState] = useState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0, logLines: [], recordLog: false });
  // v6.20.8: crash-surviving load log (loadLogStore.js). The recorder is
  // created lazily on the first phase-log line of a project import, so
  // other package types (which emit no phase log) never persist anything.
  const [loadCrashLog, setLoadCrashLog] = useState(null);
  // v6.20.13: which popup the stored record calls for — 'load' (the
  // classic interrupted-load popup) or 'session' (the load finished
  // but the session ended without a clean pagehide).
  const [loadCrashLogKind, setLoadCrashLogKind] = useState('load');
  const [loadCrashLogShowAll, setLoadCrashLogShowAll] = useState(false);
  // v7.0.2: sentinel record viewer (opened by tapping the header
  // sentinel badge). null = closed; otherwise { record } holding a
  // snapshot of the CURRENT session's record taken at tap time
  // (record itself is null when no recording exists, so the viewer
  // can say so). Until now the current session's record could not
  // be read on the spot at all: the boot popup only ever shows the
  // PREVIOUS session after an abnormal end, and the debug bar's
  // log is a different log.
  const [sentinelViewer, setSentinelViewer] = useState(null);
  // v6.20.25: header sentinel status (display only). Mirrors the
  // session watchdog's milestones as a short fixed-size text next
  // to the auto-save badge, so a session that SURVIVES — survival
  // checkpoints and all — is visible on screen; until v6.20.24 the
  // record only ever surfaced as the next boot's popup when the
  // session had died, so a completed measurement looked exactly
  // like no measurement. Fed by recorder.subscribe (loadLogStore),
  // no new timers. Inactive (no record on this device) renders
  // nothing.
  // v6.20.33: the badge is no longer resident in the header. It is
  // an overlay that appears only when the status changes and fades
  // after a fixed window (createSentinelBadgeVisibility in
  // loadLogStore.js: 5 s, 15 s for the 完走 state), so the slim
  // resident bar stays one row tall. The text and the recording
  // behind it are unchanged.
  // v7.0.3: the setting 「センチネル常時表示」 (default OFF) can
  // switch the badge back to always-visible; see the machine's
  // setAlwaysVisible and the wiring effect below.
  const [sentinelStatus, setSentinelStatus] = useState({ text: '', complete: false });
  const sentinelTrackerRef = useRef(null);
  if (!sentinelTrackerRef.current) sentinelTrackerRef.current = createSentinelStatusTracker();
  const sentinelUnsubscribeRef = useRef(null);
  // v6.20.33: hover header menu (display only). The resident bar
  // holds just the logo and a handle; the whole button cluster
  // lives in an overlay driven by this controller (auto-close after
  // a quiet window, held open while a child dropdown / modal is
  // up). flashHeaderMenu() is the event entry point (load complete,
  // restore banner shown, save error).
  // v6.20.34: open/close and badge show/hide are written straight
  // to the DOM through the refs below (applyHeaderMenuDom /
  // applySentinelBadgeDom). In v6.20.33 they were React state, so
  // every toggle re-rendered the whole app and mounted /
  // unmounted the header cluster — at the outside tap that starts
  // playback (it closes the flashed-open menu) and at the badge
  // fade a few seconds after each sentinel checkpoint, both inside
  // the load / play / autosave window where a memory-edge session
  // can least afford a full render. The controller, the badge
  // machine and their timing are unchanged; only the last step
  // (state -> DOM write) moved out of React, and the overlay and
  // badge stay mounted like they were until v6.20.32.
  const headerMenuBlockedRef = useRef(false);
  const headerRootRef = useRef(null);
  const headerOverlayRef = useRef(null);
  const headerCaretRef = useRef(null);
  const headerHandleRef = useRef(null);
  const headerMenuControllerRef = useRef(null);
  if (!headerMenuControllerRef.current) {
    headerMenuControllerRef.current = createHeaderMenuController({
      onOpenChange: (open) =>
        applyHeaderMenuDom(
          {
            overlay: headerOverlayRef.current,
            caret: headerCaretRef.current,
            handle: headerHandleRef.current,
          },
          open
        ),
      isAutoCloseBlocked: () => headerMenuBlockedRef.current,
    });
  }
  const sentinelBadgeRef = useRef(null);
  const sentinelBadgeElRef = useRef(null);
  if (!sentinelBadgeRef.current) {
    sentinelBadgeRef.current = createSentinelBadgeVisibility({
      onChange: (v) => applySentinelBadgeDom(sentinelBadgeElRef.current, v),
      // v7.0.3: 設定「センチネル常時表示」（既定OFF）。ON の間は
      // バッジが常駐する（v6.20.32 以前と同等）。切替の反映は下の
      // useEffect から setAlwaysVisible で行い、表示の実書き込みは
      // 従来どおり applySentinelBadgeDom（DOM 直接操作）のみ。
      alwaysVisible: appSettings.sentinelAlwaysVisible,
    });
  }
  const flashHeaderMenu = () => {
    headerMenuControllerRef.current?.flash();
  };
  const loadLogRecorderRef = useRef(null);
  const loadLogEnabledRef = useRef(false);
  const loadLogUserSetRef = useRef(false);
  const loadLogLinesRef = useRef([]);
  // v6.20.13: true while the load currently running is the one being
  // recorded. The recorder may exist purely as a session watchdog;
  // load-phase writes (lines / stages / finish) must not touch the
  // record for a load that is not being recorded.
  const loadLogLoadActiveRef = useRef(false);
  // v6.20.13: session watchdog heartbeat interval.
  const LOAD_LOG_HEARTBEAT_MS = 10000;
  // v6.20.12: finish() of the load log is deferred until the project
  // has been open and stable for this long after the first render,
  // so a crash in the apply / first-render window is not lost.
  const LOAD_LOG_STABLE_DELAY_MS = 5000;
  const loadLogFinishTimerRef = useRef(null);
  const clearLoadLogFinishTimer = () => {
    if (loadLogFinishTimerRef.current) {
      clearTimeout(loadLogFinishTimerRef.current);
      loadLogFinishTimerRef.current = null;
    }
  };
  useEffect(() => {
    // v6.20.13: classify what the previous session left behind. An
    // unfinished load keeps the classic popup; a finished load whose
    // session ended without a clean pagehide gets the new
    // abnormal-end popup; a clean end stays silent.
    const prev = evaluatePreviousSessionLog();
    if (prev && prev.kind !== 'clean') {
      setLoadCrashLog(prev.record);
      setLoadCrashLogKind(prev.kind);
    }
    // Session watchdog rollover: a stored record means recording has
    // been used on this device, so keep watching this session too —
    // even if it never loads a project. No record at all means the
    // feature was never enabled (or was discarded by the user):
    // do not start recording behind their back.
    if (readLoadLogRecord()) {
      const recorder = createLoadLogRecorder();
      recorder.startSession({ version: APP_VERSION });
      loadLogRecorderRef.current = recorder;
      bindSentinelStatus(recorder);
    }
  }, []);
  // v6.20.13: session watchdog heartbeat + clean-end marking. Both
  // are registered once and simply no-op while no recorder exists.
  // pagehide with persisted=true means the page went into the
  // back/forward cache (still alive), so only a non-persisted
  // pagehide counts as a normal end; a crash / jetsam kill fires
  // neither and leaves cleanEnd false.
  // v8.1.12: 再生中は10秒ごとに「再生位置とメモリの使用量」を1行残す。落ちたときに、
  // 何秒目で何がどれだけ載っていたかを次の起動の画面で確かめられるようにするため。
  const playbackVitalsLineRef = useRef(null);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!loadLogRecorderRef.current) return;
      const line = playbackVitalsLineRef.current?.();
      if (line) loadLogRecorderRef.current.line(line); // 生存時刻も一緒に更新される
      else loadLogRecorderRef.current.heartbeat();
    }, LOAD_LOG_HEARTBEAT_MS);
    const onPageHide = (e) => {
      if (e && e.persisted) return;
      if (loadLogRecorderRef.current) loadLogRecorderRef.current.markCleanEnd();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);
  // v6.20.25: bind the header sentinel status to a recorder: seed
  // from its current record (replaying its milestones), then follow
  // live milestone events. Passing null unbinds and hides the badge
  // (recording discarded). Display only — recording is untouched.
  const bindSentinelStatus = (recorder) => {
    if (sentinelUnsubscribeRef.current) {
      sentinelUnsubscribeRef.current();
      sentinelUnsubscribeRef.current = null;
    }
    const tracker = sentinelTrackerRef.current;
    if (!recorder) {
      tracker.reset();
      setSentinelStatus({ text: '', complete: false });
      return;
    }
    setSentinelStatus({ ...tracker.syncFromRecord(recorder.record) });
    sentinelUnsubscribeRef.current = recorder.subscribe((event) => {
      const next = tracker.applyEvent(event);
      setSentinelStatus((prev) =>
        prev.text === next.text && prev.complete === next.complete
          ? prev
          : { text: next.text, complete: next.complete }
      );
    });
  };
  // v6.20.33: feed every sentinel status change into the badge
  // visibility timer — the badge pops on change and fades after its
  // window; an empty text (recording discarded) hides it at once.
  useEffect(() => {
    sentinelBadgeRef.current?.update(sentinelStatus);
  }, [sentinelStatus]);
  // v7.0.3: reflect the 「センチネル常時表示」 setting in the badge
  // machine. The setting lives in appSettings (localStorage); the
  // machine only flips its mode — the visible result still reaches
  // the screen exclusively through applySentinelBadgeDom, never
  // through React state (v6.20.34's rule).
  useEffect(() => {
    sentinelBadgeRef.current?.setAlwaysVisible?.(appPrefs.sentinelAlwaysVisible);
  }, [appPrefs.sentinelAlwaysVisible]);
  // v6.20.33: Esc closes the hover header menu, unless a dropdown /
  // modal opened from it is up (those handle their own keys).
  // v6.20.34: the listener is attached once and the controller's
  // isOpen guards the work — open/close no longer re-subscribes
  // (and no longer re-renders anything; see the refs above).
  useEffect(() => {
    const onKey = (ev) => {
      if (ev.key !== 'Escape') return;
      if (!headerMenuControllerRef.current?.isOpen) return;
      if (headerMenuBlockedRef.current) return;
      headerMenuControllerRef.current.close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  // v6.20.33: an outside tap closes the hover header menu (same
  // document-listener pattern as the load/save menus). The tap is
  // NOT consumed — whatever was tapped still receives it. While a
  // child dropdown / modal is up, outside taps leave the menu open.
  useEffect(() => {
    const onDown = (ev) => {
      if (!headerMenuControllerRef.current?.isOpen) return;
      if (headerMenuBlockedRef.current) return;
      if (headerRootRef.current && !headerRootRef.current.contains(ev.target)) {
        headerMenuControllerRef.current?.close();
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);
  useEffect(
    () => () => {
      headerMenuControllerRef.current?.dispose();
      sentinelBadgeRef.current?.dispose();
    },
    []
  );
  const startLoadLogRecorder = (projectName) => {
    // v6.20.13: when a session watchdog already exists, transition
    // its record into this load (session identity and milestones are
    // carried over); otherwise create the recorder with the load.
    loadLogLoadActiveRef.current = true;
    if (loadLogRecorderRef.current) {
      loadLogRecorderRef.current.start({ projectName: projectName || '', backfillLines: loadLogLinesRef.current, version: APP_VERSION });
      bindSentinelStatus(loadLogRecorderRef.current);
      return;
    }
    const recorder = createLoadLogRecorder();
    recorder.start({ projectName: projectName || '', backfillLines: loadLogLinesRef.current, version: APP_VERSION });
    loadLogRecorderRef.current = recorder;
    bindSentinelStatus(recorder);
  };
  const finishLoadLogRecorder = (elapsedSec) => {
    clearLoadLogFinishTimer();
    if (!loadLogRecorderRef.current) return;
    loadLogRecorderRef.current.finish(elapsedSec);
    // v6.20.13: finish() completes only the load phase. The recorder
    // stays alive as the session watchdog (heartbeat / milestones /
    // clean end) instead of being dropped here.
    loadLogLoadActiveRef.current = false;
  };
  // v6.20.12: schedule the deferred finish. Any new load, discard or
  // manual finish cancels a pending timer first, so it can never
  // finish a later load's record.
  const scheduleLoadLogFinish = (elapsedSec) => {
    clearLoadLogFinishTimer();
    // v6.20.13: only the recorded load may finish its record — a
    // session watchdog record must not be marked done by an
    // unrecorded load passing through here.
    if (!loadLogLoadActiveRef.current || !loadLogRecorderRef.current) return;
    loadLogFinishTimerRef.current = setTimeout(() => {
      loadLogFinishTimerRef.current = null;
      finishLoadLogRecorder(elapsedSec);
    }, LOAD_LOG_STABLE_DELAY_MS);
  };
  const discardLoadLogRecorder = () => {
    clearLoadLogFinishTimer();
    // v6.20.21: the record is gone, so pending post-autosave survival
    // checkpoints have nothing to write to — disarm them (and allow
    // a future recorded session to arm again).
    disarmAutoSaveSurvivalCheckpoints();
    // v6.20.25: the record is gone, so the sentinel badge goes too.
    bindSentinelStatus(null);
    loadLogLoadActiveRef.current = false;
    if (!loadLogRecorderRef.current) return;
    loadLogRecorderRef.current.cancel();
    loadLogRecorderRef.current = null;
  };
  // v6.20.11: append a boundary line to the session load log from the
  // app side, through the same path onProgress uses (backfill buffer +
  // recorder.line). No-op when this load is not being recorded.
  const appendLoadLogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogLoadActiveRef.current && loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  // v6.20.34: playback ([再生]) lines must survive in the session
  // record for the WHOLE session. appendLoadLogLine is gated on
  // the load being active, so once finishLoadLogRecorder ran,
  // every [再生] line used to stay memory-only — a session that
  // died during playback left no playback evidence at all (the
  // v6.20.33 device record ends at the +10 s checkpoint with zero
  // [再生] lines, so the record could not even say whether play
  // was ever pressed). Playback lines therefore go through the
  // recorder whenever one exists, like milestones do. The
  // recorder's own line() already persists immediately and is
  // not gated on the load phase.
  const appendPlaybackLogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  // v7.0.6: export ([書き出し]) lines, same treatment as playback
  // lines: they must survive in the session record for the WHOLE
  // session. The export phases were previously the only long job
  // with no record at all — when v7.0.5 died inside the export's
  // final join, Safari itself went down and not even the phase (let
  // alone the settings) could be recovered afterwards. exporter.js
  // reports phase boundaries + survival checkpoints through the
  // onPhase callback wired to this function.
  const appendExportLogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  // v7.0.29: [保存] 行 (AAC キャッシュの同梱/除外)。書き出し行と同じく
  // セッション全体で記録に残す。
  const appendSaveCacheLogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  // v7.0.37: [音源] MP3変換の判定行。再生行と同じ扱いで、読み込み
  // フェーズが終わっていてもレコーダがあればセッション記録に残す。
  // v7.0.36 では判定の棄却経路に記録が一切なく、「候補でなかった」
  // のか「競合で棄却された」のか実機記録から判別できなかったため、
  // 判定結果は理由つきで必ずここを通す。
  const appendMp3LogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  // v8.1.0 (v8.0.2 と同じ堅牢化): MIDI ベイクの開始・完了・失敗 (理由つき)
  // をセンチネルへ残す。audio.js 側のイベントシンクをセッション記録へ繋ぐ。
  useEffect(() => {
    setMainAudioEventSink((text) => {
      loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
      if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
      // v8.1.3: [音源] 行はバナー横「ログ」ボタン（デバッグログ）にも流す。
      // v8.1.2 ではベイクの証拠がセンチネル側にしか残らず、利用者が自然に
      // 開くログが空のまま固まる盲点があった。
      pushDebugLog('info', text);
    });
    return () => setMainAudioEventSink(null);
  }, [pushDebugLog]);
  // v8.1.1: MIDI 音源バンク／ステージ背景は端末内登録 (midiBankStore)。
  // 状態はマウント時と設定を開くたびに読み直す。背景画は先読みを開始し、
  // 読み込めたらステージ描画側のリビジョンが進んで差し替わる。
  const refreshMidiBankStatus = useCallback(async () => {
    try {
      const [bank, bg] = await Promise.all([getMidiBankStatus(), getMidiStageBgStatus()]);
      setMidiBankStatus({ bank, bg });
    } catch (_) {}
  }, []);
  useEffect(() => {
    void refreshMidiBankStatus();
    void ensureNightBackground();
  }, [refreshMidiBankStatus]);
  useEffect(() => {
    if (settingsOpen) void refreshMidiBankStatus();
  }, [settingsOpen, refreshMidiBankStatus]);
  const handleMidiBankFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await registerMidiBank(file, file.name);
      appendPlaybackLogLine(`[音源] MIDI音源バンクを端末に登録: ${file.name}`);
      setProjectNotice({ type: 'success', text: `MIDI音源バンクを登録しました: ${file.name}` });
      void refreshMidiBankStatus();
      // ベイク待ち・失敗中の MIDI メインがあれば、その場で焼き直す。
      if (audioData?.kind === 'midi') void ensureMainAudioBuffer(audioData, { retry: true }).catch(() => {});
    } catch (err) {
      setProjectNotice({ type: 'error', text: `MIDI音源バンクを登録できませんでした: ${err?.message || err}` });
    }
  };
  const handleMidiBgFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await registerMidiStageBackground(file, file.name);
      appendPlaybackLogLine(`[音源] MIDIステージ背景画を端末に登録: ${file.name}`);
      setProjectNotice({ type: 'success', text: `MIDIステージ背景画を登録しました: ${file.name}` });
      void refreshMidiBankStatus();
    } catch (err) {
      setProjectNotice({ type: 'error', text: `MIDIステージ背景画を登録できませんでした: ${err?.message || err}` });
    }
  };
  const handleRemoveMidiBank = async () => {
    await removeMidiBank();
    appendPlaybackLogLine('[音源] MIDI音源バンクの登録を削除');
    setProjectNotice({ type: 'info', text: 'MIDI音源バンクの登録を削除しました' });
    void refreshMidiBankStatus();
  };
  const handleRemoveMidiBg = async () => {
    await removeMidiStageBackground();
    appendPlaybackLogLine('[音源] MIDIステージ背景画の登録を削除');
    setProjectNotice({ type: 'info', text: 'MIDIステージ背景画の登録を削除しました' });
    void refreshMidiBankStatus();
  };
  // v7.0.29: AAC キャッシュ保持者から ADTS バイトを取り出す。保持形態
  // (メモリ内 blob / ZIP entryRef / オートセーブ blob) ごとに読み方が
  // 違うだけで、失敗はすべて null = キャッシュ無しに倒す。
  const loadAudioCacheFrames = async (holder) => {
    if (!holder) return null;
    try {
      if (holder.blob instanceof Blob) {
        return new Uint8Array(await holder.blob.arrayBuffer());
      }
      if (holder.entryRef) {
        const { extractZipEntryBytes } = await import('./zipEntries.js?ver=8.4.2');
        const raw = await extractZipEntryBytes(holder.entryRef);
        return raw ? new Uint8Array(raw) : null;
      }
      if (holder.blobKey) {
        const blob = await readAutoSaveBlobRecord(holder.blobKey);
        return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
      }
    } catch {
      return null;
    }
    return null;
  };
  // v8.0.0: メイン MIDI のミラー素材 (MIDI ステージ) をデッキに保証
  // する。既にあれば曲モデルとパート設定をメイン側へ結び直し、
  // 無ければ作る。パート設定はメインと「同じオブジェクト」を共有
  // させる (インスペクタの音量・ミュートがベイクと表示の両方へ効く
  // 連動の要)。呼び出しは読み込み・復元・差し替えの完了時点だけ。
  const syncMidiMirrorAsset = (ad) => {
    if (!ad || ad.kind !== 'midi') return;
    setDeck((prev) => {
      const idx = prev.findIndex(
        (d) => d?.isMainMidiMirror || (ad.midiStageAssetId && d?.id === ad.midiStageAssetId)
      );
      if (idx >= 0) {
        const cur = prev[idx];
        ad.midiStageAssetId = cur.id;
        if (cur.midiSettings === ad.midiSettings && cur.midiSong === ad.midiSong) return prev;
        const next = [...prev];
        next[idx] = {
          ...cur,
          midiSong: ad.midiSong,
          midiSettings: ad.midiSettings,
          midiBytes: ad.midiBytes,
          duration: ad.duration,
        };
        return next;
      }
      const asset = createMidiStageAsset({
        id: ad.midiStageAssetId || 'midi-main-stage',
        name: ad.midiSong?.title || ad.name || 'MIDIステージ',
        bytes: ad.midiBytes,
        song: ad.midiSong,
        settings: ad.midiSettings,
        isMainMirror: true,
      });
      asset.midiSettings = ad.midiSettings;
      ad.midiStageAssetId = asset.id;
      return [...prev, asset];
    });
  };

  // v8.0.0: MIDI パート設定の更新 (インスペクタから)。ミラー素材では
  // メイン音源側にも同じ設定オブジェクトを載せ替え、ベイクキーを
  // 変えることで次回の ensureMainAudioBuffer で焼き直させる。
  const handleUpdateMidiSettings = (assetId, nextSettings) => {
    const norm = normalizeMidiSettings(nextSettings);
    const target = deckMap[assetId];
    if (!target) return;
    if (target.isMainMidiMirror && audioData?.kind === 'midi') {
      const nextAudio = { ...audioData, midiSettings: norm };
      carryPersistedKey(audioData, nextAudio);
      setAudioData(nextAudio);
      setDeck((prev) =>
        prev.map((d) => (d?.id === assetId ? { ...d, midiSettings: norm } : d))
      );
      if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
      // 焼き直しを先行させる (失敗しても再生・書き出し時に再試行)。
      void ensureMainAudioBuffer(nextAudio, { retry: true }).catch(() => {});
    } else {
      setDeck((prev) =>
        prev.map((d) => (d?.id === assetId ? { ...d, midiSettings: norm } : d))
      );
      if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
    }
  };

  // v8.0.0: MIDI ステージ素材の表示設定 (背景など) の更新。
  const handleUpdateMidiAsset = (assetId, patch) => {
    setDeck((prev) => prev.map((d) => (d?.id === assetId ? { ...d, ...patch, _stageCanvas: null, _stageDraw: null } : d)));
    if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
  };

  // v7.0.14: asset-manager ([アセット管理]) lines, same treatment as
  // playback / export lines. The v7.0.13 device session died while
  // the asset manager was being operated (hunting for the swap UI)
  // and the record held no milestone anywhere near the death — the
  // modal's user-paced operations and its preview diagnostics now
  // leave string lines through this writer.
  const appendAssetManagerLogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  // v7.0.16: user-operation ([操作]) lines, same treatment as the
  // playback / export / asset-manager lines. The v7.0.15 device
  // session died during playback right after some tap, and the
  // record held nothing about what was tapped — the last [再生]
  // line was a successful start and the milestones just stopped.
  // The watcher effect below and the stage-tap hook in
  // handleStagePointerDown leave one short string line per major
  // surface transition, so next time the last [操作] line in the
  // record names the operation right before the death.
  const appendInteractionLogLine = (text) => {
    loadLogLinesRef.current = [...loadLogLinesRef.current, text].slice(-50);
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(text);
  };
  const modalOpenWatchRef = useRef(null);
  useEffect(() => {
    const watched = [
      ['フルスクリーン確認', fullscreenOpen],
      ['サムネイル作成', stillModalOpen],
      ['書き出しプレビュー', exportPreviewModalOpen],
      ['プロ書き出し', proExportModalOpen],
      ['アニメ書き出し', animExportModalState.open],
      ['歌って動画', vocalModalOpen],
      ['プロMIX', proMixModalOpen],
      ['タイミング調整', timingModalOpen],
      ['AIループ', aiLoopModalOpen],
      ['モジュラー', modularModalOpen],
      ['リグ組立', rigModalOpen],
      ['リファレンス', referencesModalOpen],
      ['エフェクト制作', effectMakerOpen],
      ['比較キャンバス', compareCanvasOpen],
      ['素材追加', assetAddOpen],
      ['設定', settingsOpen],
      ['仕様/履歴', specModalState.open],
    ];
    const prev = modalOpenWatchRef.current;
    modalOpenWatchRef.current = Object.fromEntries(watched);
    if (!prev) return;
    for (const [name, open] of watched) {
      if (open && !prev[name]) {
        appendInteractionLogLine(`[操作] ${name}を開いた${isPlaying ? ' (再生中)' : ''}`);
      } else if (!open && prev[name] && name === 'フルスクリーン確認') {
        appendInteractionLogLine('[操作] フルスクリーン確認を閉じた');
      }
    }
  }, [
    fullscreenOpen,
    stillModalOpen,
    exportPreviewModalOpen,
    proExportModalOpen,
    animExportModalState.open,
    vocalModalOpen,
    proMixModalOpen,
    timingModalOpen,
    aiLoopModalOpen,
    modularModalOpen,
    rigModalOpen,
    referencesModalOpen,
    effectMakerOpen,
    compareCanvasOpen,
    assetAddOpen,
    settingsOpen,
    specModalState.open,
    isPlaying,
  ]);
  // v7.0.2: open the sentinel record viewer with a snapshot of the
  // current session's record. The live recorder's record is the
  // freshest source; the stored record is the fallback (same data —
  // the recorder persists every write). The snapshot freezes the
  // milestones / lines arrays so the open viewer shows the record
  // as of the tap, not a moving target.
  const openSentinelViewer = () => {
    const rec = loadLogRecorderRef.current?.record || readLoadLogRecord();
    setSentinelViewer({
      record: rec
        ? {
            ...rec,
            milestones: Array.isArray(rec.milestones) ? [...rec.milestones] : [],
            lines: Array.isArray(rec.lines) ? [...rec.lines] : [],
          }
        : null,
    });
  };
  // v6.20.35: playback must not start while a load / restore is
  // still settling. The v6.20.34 device record shows the fatal
  // sequence: the restore was still in progress (the record's
  // progress label stuck at 「タイムラインを復元中」), the
  // post-restore auto-save ran alongside it, and play was pressed
  // in the middle — SE predecode succeeded, playback started, the
  // first segment decode began, and the tab died in the same
  // second the auto-save completed. The guard window mirrors the
  // session load log's own notion of a finished load: from the
  // moment a load / restore starts until LOAD_LOG_STABLE_DELAY_MS
  // after its state was applied (the deferred finish() that
  // records the 'stable' milestone). The ref is the source of
  // truth for handlers (buttons, keyboard, modal previews); the
  // state mirror only drives the play button's disabled look.
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const playbackBlockedRef = useRef(false);
  const playbackUnblockTimerRef = useRef(null);
  const clearPlaybackUnblockTimer = () => {
    if (playbackUnblockTimerRef.current) {
      clearTimeout(playbackUnblockTimerRef.current);
      playbackUnblockTimerRef.current = null;
    }
  };
  const beginPlaybackBlock = () => {
    clearPlaybackUnblockTimer();
    playbackBlockedRef.current = true;
    setPlaybackBlocked(true);
  };
  const schedulePlaybackUnblock = () => {
    clearPlaybackUnblockTimer();
    playbackUnblockTimerRef.current = setTimeout(() => {
      playbackUnblockTimerRef.current = null;
      playbackBlockedRef.current = false;
      setPlaybackBlocked(false);
    }, LOAD_LOG_STABLE_DELAY_MS);
  };
  // A failed load / restore applied nothing, so the project that
  // was open before it stays untouched and playable; the block is
  // lifted at once instead of waiting for a 'stable' that never
  // comes. (If nothing was loaded at all, audioData is null and
  // every playback entry returns before reaching the guard.)
  const cancelPlaybackBlock = () => {
    clearPlaybackUnblockTimer();
    playbackBlockedRef.current = false;
    setPlaybackBlocked(false);
  };
  // Central start guard for EVERY playback entry point (transport
  // button, keyboard, range preview, and the modal previews via
  // the guardPlaybackStart prop). Returns true when the start may
  // proceed. A blocked attempt leaves exactly one line in the
  // session record, so the next device check can see that play
  // was pressed and held back.
  const guardPlaybackStart = (via = '') => {
    if (!playbackBlockedRef.current) return true;
    appendPlaybackLogLine(`[再生] 読込中のため再生を保留${via ? ` (${via})` : ''}`);
    setProjectNotice({ type: 'info', text: '読み込み中は再生できません' });
    return false;
  };
  // v6.20.12: advance the persisted load stage at the post-import
  // boundaries. No-op when this load is not being recorded.
  const setLoadLogStage = (stage) => {
    if (loadLogLoadActiveRef.current && loadLogRecorderRef.current) loadLogRecorderRef.current.setStage(stage);
  };
  // v6.20.13: record a session milestone at a boundary. Unlike the
  // line/stage helpers this is NOT gated on the recorded load: the
  // watchdog also tracks load-free sessions (e.g. auto-save).
  const markLoadLogMilestone = (stage, opts) => {
    if (loadLogRecorderRef.current) loadLogRecorderRef.current.milestone(stage, opts);
  };
  // v6.20.13: milestones that belong to the load phase itself are
  // gated like lines/stages, so an unrecorded load leaves no trace.
  const markLoadPhaseMilestone = (stage, opts) => {
    if (loadLogLoadActiveRef.current) markLoadLogMilestone(stage, opts);
  };
  // v6.20.29: 初回描画の完了は、状態反映の直後に同期的に書くのでは
  // なく、requestAnimationFrame を2回通した後（初回描画が実際に画面へ
  // 出た後）に記録する。新規・復元の両経路で同じ定義にするための
  // 共通処理で、行には読み込み開始からの累計 ms を入れる（記録のみ）。
  const markLoadFirstRenderDone = (startedAt) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        appendLoadLogLine(`[読込] 初回描画 完了 (${Math.round(performance.now() - startedAt)}ms)`);
        markLoadPhaseMilestone('first-render');
      });
    });
  };
  // v6.20.21: post-autosave survival checkpoints (measurement only).
  // The v6.20.20 device record reached 'autosave-done' yet the tab
  // died in the same second, before the next heartbeat — the window
  // AFTER the save, which no existing waypoint bisects. The FIRST
  // completed auto-save of a session arms one-shot checkpoints at
  // +2/+5/+10/+20/+40/+80 s (loadLogStore.scheduleAutosaveSurvival-
  // Checkpoints); each is a small localStorage write through the
  // recorder, and the last one reached shows how long the tab lived
  // after the save. Arming happens once per session: a later save's
  // own 'autosave-start'/'autosave-done' milestones already mark it,
  // and re-arming would only duplicate the offsets.
  const autoSaveSurvivalArmedRef = useRef(false);
  const autoSaveSurvivalCancelRef = useRef(null);
  const armAutoSaveSurvivalCheckpoints = () => {
    if (autoSaveSurvivalArmedRef.current) return;
    if (!loadLogRecorderRef.current) return;
    autoSaveSurvivalArmedRef.current = true;
    autoSaveSurvivalCancelRef.current = scheduleAutosaveSurvivalCheckpoints(loadLogRecorderRef.current);
  };
  const disarmAutoSaveSurvivalCheckpoints = () => {
    if (autoSaveSurvivalCancelRef.current) {
      autoSaveSurvivalCancelRef.current();
      autoSaveSurvivalCancelRef.current = null;
    }
    autoSaveSurvivalArmedRef.current = false;
  };
  // v6.20.13: timestamp display for the session-end popup.
  const formatLogTimestamp = (iso) => {
    if (!iso) return '不明';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('ja-JP');
  };
  const handleToggleLoadLog = (checked) => {
    loadLogUserSetRef.current = true;
    loadLogEnabledRef.current = checked;
    setLoadState((s) => ({ ...s, recordLog: checked }));
    if (checked) {
      startLoadLogRecorder(loadState.fileName);
    } else {
      discardLoadLogRecorder();
    }
  };
  const [projectNotice, setProjectNotice] = useState(null);
  const [eyedropperSlotIndex, setEyedropperSlotIndex] = useState(null);
  // v7.0.36: MP3でないメイン音源の変換ダイアログ。読み込み／復元完了
  // 時に maybePromptMp3Convert が候補と判定したときだけ開く。
  // v7.0.37: 手動保存の開始前プリフライトでも同じダイアログを使う
  // （mp3ConvertPrompt.context: 'load' | 'save' で文面と選択肢が変わる）。
  // mp3ConvertProgress は変換中の { phase, ratio }（ratio は encode
  // フェーズのみ 0..1、decode 中は null）。
  const [mp3ConvertPrompt, setMp3ConvertPrompt] = useState(null);
  const [mp3ConvertProgress, setMp3ConvertProgress] = useState(null);
  const mp3ConvertTargetRef = useRef(null);
  const mp3ConvertAbortRef = useRef(null);
  // v7.0.37: 読み込み時ダイアログを表示済みの音源オブジェクト（同一
  // 音源への二重表示だけを防ぐ。同一性の担保は変換開始時点に寄せた）。
  const mp3PromptedRef = useRef(new WeakSet());
  // v7.0.37: 保存プリフライトで「このまま保存」を選んだ音源オブジェ
  // クト。同一セッション・同一音源では保存のたびに聞き直さない。
  const mp3SaveAskedRef = useRef(new WeakSet());
  // v7.0.37: 保存プリフライトの決定待ち resolver。ダイアログのボタン
  // が { proceed, audioData? } で解決する（audioData は変換した場合の
  // 新しい音源。保存側はクロージャの古い音源ではなくこちらを使う）。
  const mp3SaveDecisionRef = useRef(null);

  const canvasRef = useRef(null);
  // v6.17.2: プレビューのfps上限と描画解像度（表示サイズに合わせて描く）
  const previewPrefs = usePreviewSettings();
  const previewSize = useCanvasRenderSize(canvasRef, previewPrefs.resolution);
  const frameGateRef = useRef(null);
  if (!frameGateRef.current) frameGateRef.current = createFrameGate();
  const fullscreenCanvasRef = useRef(null);
  const fullscreenContainerRef = useRef(null);
  const timelineRef = useRef(null);
  const audioCtxRef = useRef(null);
  // v8.1.13: 着信などで AudioContext が 'interrupted' になったことを
  // 覚えておく。次の再生開始で「音を鳴らすタブだ」という宣言
  // (navigator.audioSession.type) だけをリセットし、状態名によらず
  // resume する。プロジェクト・再生位置には触らない。
  const audioInterruptedRef = useRef(false);
  const ensureMainAudioContextRunning = async (reason) => {
    if (!audioCtxRef.current) {
      const ctx = new AudioContext({sampleRate:48000});
      audioCtxRef.current = ctx;
      try {
        ctx.addEventListener?.('statechange', () => {
          appendPlaybackLogLine(`[音源] AudioContext state=${ctx.state}`);
          if (ctx.state === 'interrupted') audioInterruptedRef.current = true;
        });
      } catch (_) {}
    }
    const wasInterrupted = audioInterruptedRef.current;
    const result = await ensureAudioContextRunning(audioCtxRef.current, {
      interrupted: wasInterrupted,
    });
    if (result.after === 'running') audioInterruptedRef.current = false;
    if (wasInterrupted || result.before !== 'running' || result.session.changed || result.session.reset) {
      appendPlaybackLogLine(
        `[音源] 音声セッション確認 (${reason}): state ${result.before}→${result.after}` +
          `, 宣言 ${result.session.before ?? 'なし'}→${result.session.after ?? 'なし'}` +
          `${result.session.reset ? ' (宣言リセット)' : ''}${result.cycled ? ' (出力作り直し)' : ''}`
      );
    }
    return audioCtxRef.current;
  };
  // 画面へ戻ったときは、割り込みを観測していた場合だけ宣言を
  // リセットする。再生の開始・停止・位置には一切触らない
  // （resume は次の再生タップのジェスチャの中で行う）。
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (!audioInterruptedRef.current) return;
      const session = resetPlaybackAudioSession();
      appendPlaybackLogLine(
        `[音源] 画面復帰で音声セッション宣言だけリセット: ${session.before ?? 'なし'}→${session.after ?? 'なし'}`
      );
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onReturn);
    };
  }, []);
  const sourceNodeRef = useRef(null);
  const sfxNodesRef = useRef([]);
  // v6.20.27: 区間連結メイン音源の再生中ソースとスケジュール状態。
  const mainSegNodesRef = useRef([]);
  const mainSegSchedRef = useRef(null);
  // v7.0.25: 再生開始の世代ガード（playheadBus.createPlayRunGuard）。
  // 開始処理の重なり・開始中の停止で tick チェーンが生き残る不具合
  // （止めても時刻と映像だけ進む）の対策。stopAudioPlayback が
  // invalidate し、各開始は begin した世代が現行の間だけ完了できる。
  const playRunGuardRef = useRef(null);
  if (!playRunGuardRef.current) playRunGuardRef.current = createPlayRunGuard();
  // Lazy SE decode: ids of clips already given a buffer source in the
  // current playback session, plus the covered predecode horizon.
  const sfxScheduledIdsRef = useRef(new Set());
  const sfxTopUpRef = useRef({ actx: null, rate: 1, solo: undefined, until: 0 });
  const playStartWallRef = useRef(0);
  const playStartOffsetRef = useRef(0);
  const rafRef = useRef(null);
  const holdClipRef = useRef(null);
  const dragInfoRef = useRef(null);
  const tapTimesRef = useRef([]);
  const lastMetronomeBeatRef = useRef(null);
  const exportAbortRef = useRef(null);
  const handleExportVideoRef = useRef(null);
  const handleExportAnimatedImageRef = useRef(null);

  const deckMap = useMemo(() => {
    const map = {};
    deck.forEach((item) => {
      map[item.id] = item;
    });
    return map;
  }, [deck]);

  useEffect(() => {
    setEyedropperSlotIndex(null);
  }, [selectedClipId]);

  useEffect(() => {
    if (!audioData?.duration) return;
    const maxD = Number(audioData.duration.toFixed(2));
    setExportRange((prev) => {
      const nextStart = Math.max(0, Math.min(maxD - 0.1, prev.start));
      const nextEnd = prev.end > maxD || prev.end <= nextStart ? Math.min(maxD, Number((nextStart + 15).toFixed(2))) : prev.end;
      return { ...prev, start: nextStart, end: Math.max(nextStart + 0.1, nextEnd) };
    });
  }, [audioData?.duration]);

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || null,
    [clips, selectedClipId]
  );

  // Push current clips snapshot before mutating.
  // v8.1.9: エフェクトセット定義も同じ履歴に載せる（制作画面での
  // 作成・編集・削除・改名を Undo / Redo で戻せるように）。
  const cloneEffectSetsForHistory = (sets) =>
    Object.fromEntries(
      Object.entries(sets || {}).map(([name, list]) => [
        name,
        Array.isArray(list) ? list.map((fx) => ({ ...fx })) : [],
      ])
    );
  const makeHistorySnapshot = useCallback(
    // v8.2.2: 画面サイズも履歴に載せる（サイズ変更は座標も変えるので、
    // 片方だけ戻すと絵がずれる）。
    (currentList, size) => ({
      clips: cloneClips(currentList),
      effectSets: cloneEffectSetsForHistory(effectSetsRef.current),
      stageSize: size,
    }),
    []
  );
  const pushUndoSnapshot = useCallback(
    (currentList) => {
      // 更新関数は後から走ることがあるので、サイズはここで控える
      const size = getStageSize();
      setHistoryPast((prev) => [...prev.slice(-39), makeHistorySnapshot(currentList, size)]);
      setHistoryFuture([]);
    },
    [makeHistorySnapshot]
  );

  const commitClips = useCallback(
    (updater) => {
      if (!autoSaveBannerRef.current) {
        autoSaveReadyRef.current = true;
      }
      setClips((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (next !== prev) {
          pushUndoSnapshot(prev);
        }
        return next;
      });
    },
    [pushUndoSnapshot]
  );

  // v8.2.2: 履歴の画面サイズを戻す。書き出し中は描画中のサイズが
  // 変わってしまうため、サイズが違う履歴へは移らない（変更そのものを
  // 書き出し中に止めているのと同じ扱い）。
  const canApplyHistorySize = (entry, current) => {
    const size = normalizeStageSize(entry?.stageSize);
    if (!size || (size.width === current.width && size.height === current.height)) return true;
    if (autoSaveExportHoldRef.current <= 0) return true;
    setProjectNotice({ type: 'error', text: '書き出し中はステージサイズを変更できません' });
    return false;
  };

  const handleUndo = useCallback(() => {
    const curSize = getStageSize();
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      if (!canApplyHistorySize(previous, curSize)) return past;
      const prevClips = Array.isArray(previous) ? previous : previous.clips;
      setClips((cur) => {
        setHistoryFuture((f) => [makeHistorySnapshot(cur, curSize), ...f.slice(0, 39)]);
        return prevClips;
      });
      if (!Array.isArray(previous) && previous.effectSets) {
        setEffectSets(cloneEffectSetsForHistory(previous.effectSets));
      }
      applyStageSize(previous.stageSize, { explicit: false });
      if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
      return past.slice(0, -1);
    });
  }, [makeHistorySnapshot, applyStageSize]);

  const handleRedo = useCallback(() => {
    const curSize = getStageSize();
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      if (!canApplyHistorySize(next, curSize)) return future;
      const nextClips = Array.isArray(next) ? next : next.clips;
      setClips((cur) => {
        setHistoryPast((p) => [...p.slice(-39), makeHistorySnapshot(cur, curSize)]);
        return nextClips;
      });
      if (!Array.isArray(next) && next.effectSets) {
        setEffectSets(cloneEffectSetsForHistory(next.effectSets));
      }
      applyStageSize(next.stageSize, { explicit: false });
      if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
      return future.slice(1);
    });
  }, [makeHistorySnapshot, applyStageSize]);

  // v8.1.9: エフェクト制作画面の確定（作成・保存・複製・削除）。
  // 履歴へ積んでからセット定義と参照クリップを原子的に差し替える。
  const handleCommitEffectSets = useCallback(
    (nextSets, nextClips) => {
      pushUndoSnapshot(clips);
      setEffectSets(nextSets || {});
      if (Array.isArray(nextClips) && nextClips !== clips) setClips(nextClips);
      if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
    },
    [clips, pushUndoSnapshot]
  );

  // v6.18.9: 再生中に画面を触ったら、その瞬間の再生位置を画面全体へ反映する
  // （「ここで分割」「現在位置を開始に」などのボタンが、0.5秒前の位置を使わないように）
  useEffect(() => {
    const syncLiveTime = () => {
      const lp = livePlayheadRef.current;
      if (!lp.live) return;
      lp.lastCommit = performance.now();
      setCurrentTime(lp.t);
    };
    window.addEventListener('pointerdown', syncLiveTime, true);
    window.addEventListener('keydown', syncLiveTime, true);
    return () => {
      window.removeEventListener('pointerdown', syncLiveTime, true);
      window.removeEventListener('keydown', syncLiveTime, true);
    };
  }, []);

  // Keyboard Undo / Redo
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  // Initial Demo Project
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const demoAudio = await createDemoAudio(128, 4);
      const demoCards = createDemoDeck();
      if (cancelled) return;

      const beat = 60 / 128;
      const initialClips = [
        {
          id: 'c-1',
          assetId: demoCards[0].id,
          lane: 0,
          startTime: 0,
          endTime: beat * 4,
          fitMode: 'contain',
          transitionIn: 'zoomIn',
          transitionDuration: 0.18,
          fadeOutDuration: 0,
          blendMode: 'source-over',
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          opacity: 1,
          flipX: false,
          flipY: false,
          filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
          audioReactive: { zoom: 0.25, glow: 0 },
          keyframes: [
            { id: 'kf-1', time: 0, x: -90, y: 0, scale: 0.92, rotation: -4, opacity: 1, easing: 'easeOut' },
            { id: 'kf-2', time: beat * 3.5, x: 90, y: 0, scale: 1.05, rotation: 4, opacity: 1, easing: 'easeInOut' },
          ],
        },
        {
          id: 'c-2',
          assetId: demoCards[1].id,
          lane: 1,
          startTime: beat * 4,
          endTime: beat * 8,
          fitMode: 'contain',
          transitionIn: 'slideUp',
          transitionDuration: 0.16,
          fadeOutDuration: 0.1,
          blendMode: 'source-over',
          x: 0,
          y: 0,
          scale: 0.95,
          rotation: 0,
          opacity: 1,
          flipX: false,
          flipY: false,
          filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
          audioReactive: { zoom: 0, glow: 0 },
          keyframes: [],
        },
        {
          id: 'c-3',
          assetId: demoCards[2].id,
          lane: 2,
          startTime: beat * 8,
          endTime: beat * 12,
          fitMode: 'contain',
          transitionIn: 'flash',
          transitionDuration: 0.2,
          fadeOutDuration: 0,
          blendMode: 'screen',
          x: 0,
          y: -40,
          scale: 0.9,
          rotation: 0,
          opacity: 0.95,
          flipX: false,
          flipY: false,
          filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
          audioReactive: { zoom: 0, glow: 0.3 },
          keyframes: [],
        },
        {
          id: 'c-4',
          assetId: demoCards[3].id,
          lane: 3,
          startTime: beat * 12,
          endTime: beat * 16,
          fitMode: 'contain',
          transitionIn: 'shake',
          transitionDuration: 0.25,
          fadeOutDuration: 0.15,
          blendMode: 'source-over',
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          opacity: 1,
          flipX: false,
          flipY: false,
          filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
          audioReactive: { zoom: 0.2, glow: 0.2 },
          keyframes: [],
        },
      ];

      setAudioData(demoAudio);
      setDeck(demoCards);
      setClips(initialClips);
      setSelectedClipId('c-1');
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const connectMainAudioSource = useCallback((actx, sourceNode, audioBuffer) => {
    if (!actx || !sourceNode) return;
    if (!audioGraphRef.current || audioGraphRef.current.ctx !== actx) {
      const input = actx.createGain();
      const dryGain = actx.createGain();
      const wetGain = actx.createGain();

      // Stereo Vocal Cancel branch: (L - R) high-passed above 165Hz + original low-passed below 175Hz (preserves kick & bass)
      const stereoBranchGain = actx.createGain();
      const splitter = actx.createChannelSplitter(2);
      const gainL = actx.createGain();
      gainL.gain.value = 0.9;
      const gainR = actx.createGain();
      gainR.gain.value = -0.9;
      const sideSum = actx.createGain();
      const sideHp = actx.createBiquadFilter();
      sideHp.type = 'highpass';
      sideHp.frequency.value = 165;
      sideHp.Q.value = 0.7;

      const bassLp = actx.createBiquadFilter();
      bassLp.type = 'lowpass';
      bassLp.frequency.value = 175;
      bassLp.Q.value = 0.7;
      const bassGain = actx.createGain();
      bassGain.gain.value = 0.9;

      input.connect(splitter);
      splitter.connect(gainL, 0);
      splitter.connect(gainR, 1);
      gainL.connect(sideSum);
      gainR.connect(sideSum);
      sideSum.connect(sideHp);
      sideHp.connect(stereoBranchGain);

      input.connect(bassLp);
      bassLp.connect(bassGain);
      bassGain.connect(stereoBranchGain);
      stereoBranchGain.connect(wetGain);

      // Mono fallback branch: deep vocal-band attenuation (300Hz-3.2kHz) so mono tracks never go silent
      const monoBranchGain = actx.createGain();
      const monoEq1 = actx.createBiquadFilter();
      monoEq1.type = 'peaking';
      monoEq1.frequency.value = 1150;
      monoEq1.Q.value = 0.65;
      monoEq1.gain.value = -18;
      const monoEq2 = actx.createBiquadFilter();
      monoEq2.type = 'peaking';
      monoEq2.frequency.value = 2800;
      monoEq2.Q.value = 1.0;
      monoEq2.gain.value = -10;

      input.connect(monoEq1);
      monoEq1.connect(monoEq2);
      monoEq2.connect(monoBranchGain);
      monoBranchGain.connect(wetGain);

      input.connect(dryGain);
      dryGain.connect(window.vcBus(actx));
      wetGain.connect(window.vcBus(actx));

      audioGraphRef.current = {
        ctx: actx,
        input,
        dryGain,
        wetGain,
        stereoBranchGain,
        monoBranchGain,
      };
    }

    const g = audioGraphRef.current;
    const isStereo = (audioBuffer?.numberOfChannels || 1) >= 2;
    const now = actx.currentTime;
    g.stereoBranchGain.gain.setValueAtTime(isStereo ? 1 : 0, now);
    g.monoBranchGain.gain.setValueAtTime(isStereo ? 0 : 1, now);
    g.dryGain.gain.setValueAtTime(vocalCancelRef.current ? 0 : 1, now);
    g.wetGain.gain.setValueAtTime(vocalCancelRef.current ? 1 : 0, now);
    sourceNode.connect(g.input);
  }, []);

  // Seamless real-time crossfade when toggling Vocal Cancel ON/OFF mid-playback
  useEffect(() => {
    vocalCancelRef.current = vocalCancelEnabled;
    const g = audioGraphRef.current;
    if (g && g.ctx) {
      const now = g.ctx.currentTime;
      g.dryGain.gain.setTargetAtTime(vocalCancelEnabled ? 0 : 1, now, 0.03);
      g.wetGain.gain.setTargetAtTime(vocalCancelEnabled ? 1 : 0, now, 0.03);
    }
  }, [vocalCancelEnabled]);

  const stopScheduledSfxNodes = useCallback(() => {
    if (sfxNodesRef.current.length > 0) {
      sfxNodesRef.current.forEach((node) => {
        try {
          node.stop();
          node.disconnect();
        } catch (_) {}
      });
      sfxNodesRef.current = [];
    }
    sfxScheduledIdsRef.current = new Set();
    sfxTopUpRef.current.until = 0;
  }, []);

  const scheduleSfxClipsFrom = useCallback(
    (actx, offsetSec, rate, overrideSoloGroupIds = undefined) => {
      stopScheduledSfxNodes();
      if (!actx) return;
      const now = actx.currentTime;
      const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
      const effSoloGroups = overrideSoloGroupIds !== undefined ? overrideSoloGroupIds : soloGroupIds;
      const soloGroupSet = Array.isArray(effSoloGroups) && effSoloGroups.length > 0 ? new Set(effSoloGroups) : null;
      const safeRate = Math.max(0.1, Number(rate) || 1);
      const created = [];
      const scheduledIds = new Set();

      for (const clip of clips) {
        if (soloGroupSet && !soloGroupSet.has(clip.groupId)) continue;
        if (hasSolo) {
          if (!soloLanes[clip.lane]) continue;
        } else if (mutedLanes[clip.lane]) {
          continue;
        }
        const asset = deckMap[clip.assetId];
        if (!asset?.audioBuffer) continue;
        const vol = clip.volume !== undefined ? Math.max(0, Math.min(2, Number(clip.volume))) : 1;
        if (vol <= 0.001) continue;
        if (clip.endTime <= offsetSec + 0.01) continue;

        const bufDur = Math.max(0.02, asset.audioBuffer.duration);
        const startRel = Math.max(0, clip.startTime - offsetSec);
        const clipOffset = Math.max(0, offsetSec - clip.startTime);
        const remainClip = clip.endTime - Math.max(offsetSec, clip.startTime);
        const playDur = Math.min(remainClip, bufDur - clipOffset);
        if (playDur <= 0.01) continue;

        try {
          const sfxSrc = actx.createBufferSource();
          sfxSrc.buffer = asset.audioBuffer;
          sfxSrc.playbackRate.value = safeRate;
          const gain = actx.createGain();
          gain.gain.value = vol;
          sfxSrc.connect(gain);
          gain.connect(window.vcBus(actx));
          sfxSrc.start(now + startRel / safeRate, clipOffset, playDur);
          created.push(sfxSrc);
          scheduledIds.add(clip.id);
        } catch (_) {}
      }
      sfxNodesRef.current = created;
      sfxScheduledIdsRef.current = scheduledIds;
      sfxTopUpRef.current = {
        actx,
        rate: safeRate,
        solo: overrideSoloGroupIds,
        until: offsetSec + SE_PREDECODE_WINDOW_SEC,
      };
      // v6.20.28: how many SE clips actually got a source. Together
      // with the SE先読み line this separates "never decoded" from
      // "decoded but not scheduled".
      appendPlaybackLogLine(`[再生] SEスケジュール (${created.length}件)`);
    },
    [clips, deckMap, mutedLanes, soloLanes, soloGroupIds, stopScheduledSfxNodes]
  );

  // v6.16.0: 再生中は毎フレームstateを更新せず、プレビュー等を直接描画（UI state は約15回/秒）
  const livePlayheadRef = useRef({ t: 0, live: false, lastCommit: 0 });
  const renderPreviewAtRef = useRef(null);
  const publishPlayhead = useCallback((t) => {
    const lp = livePlayheadRef.current;
    lp.t = t;
    lp.live = true;
    // v6.17.2: fps上限（'auto' は従来どおり毎フレーム）。時刻は常に最新を保持し、描画だけ間引く
    if ((window.vcGate && !window.vcGate(performance.now())) || (frameGateRef.current && !frameGateRef.current(performance.now()))) return;
    if (renderPreviewAtRef.current) renderPreviewAtRef.current(t);
    playheadBus.publish(t, true);
    const now = performance.now();
    const uiInterval = playbackUiFastRef.current ? PLAYBACK_UI_INTERVAL_MS : PLAYBACK_UI_INTERVAL_LIGHT_MS;
    if (now - lp.lastCommit >= uiInterval) {
      lp.lastCommit = now;
      setCurrentTime(t);
    }
  }, []);
  const commitPlayhead = useCallback((t) => {
    const lp = livePlayheadRef.current;
    lp.t = t;
    lp.live = false;
    lp.lastCommit = performance.now();
    playheadBus.publish(t, false);
    setCurrentTime(t);
  }, []);

  // v6.20.27: 区間連結メイン音源のソースを全て止め、スケジュール状態を
  // 破棄する。ref だけに触るので再生系のどこからでも呼べる。
  const stopMainSegmentNodes = useCallback(() => {
    mainSegSchedRef.current = null;
    for (const node of mainSegNodesRef.current) {
      try {
        node.stop();
      } catch (_) {}
      try {
        node.disconnect();
      } catch (_) {}
    }
    mainSegNodesRef.current = [];
  }, []);

  // v6.20.27: デコード済み区間を1つ、指定した ctx 時刻に予約する。
  // source.start の duration で区間の尺に必ず制限する（MP3 の
  // エンコーダ遅延でバッファが区間尺より長くても次区間に被らない）。
  const scheduleSegmentSource = (actx, segments, segIdx, whenCtx, offsetInSeg, rate) => {
    const seg = segments?.[segIdx];
    if (!seg?.audioBuffer) return false;
    const remain = Math.max(0, seg.duration - offsetInSeg);
    if (remain <= 0.005) return false;
    const source = actx.createBufferSource();
    source.buffer = seg.audioBuffer;
    source.playbackRate.value = rate;
    connectMainAudioSource(actx, source, seg.audioBuffer);
    source.start(Math.max(whenCtx, actx.currentTime + 0.01), offsetInSeg, remain);
    mainSegNodesRef.current.push(source);
    source.onended = () => {
      mainSegNodesRef.current = mainSegNodesRef.current.filter((n) => n !== source);
      // v7.0.2: leave the end of each segment source in the session
      // record (natural end at a boundary AND stop() both land
      // here). At a healthy switch this line appears next to the
      // [再生] 区間切替 reservation for the following segment; if a
      // segment ends and no reservation follows, the record shows
      // the gap instead of silence about it.
      appendPlaybackLogLine(`[再生] 区間ソース終了 (区間 ${segIdx + 1}/${segments.length})`);
    };
    return true;
  };

  const stopAudioPlayback = useCallback(() => {
    // v7.0.25: 停止は進行中の再生開始と走行中の tick チェーンの
    // 世代も失効させる。cancelAnimationFrame は rafRef の1本しか
    // 殺せないため、重なった開始が作ったもう1本のチェーンは
    // 世代チェックで自滅させる（「止めても動く」対策の要）。
    playRunGuardRef.current?.invalidate();
    if (livePlayheadRef.current.live) commitPlayhead(livePlayheadRef.current.t);
    stopScheduledSfxNodes();
    stopMainSegmentNodes();
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch (_) {}
      sourceNodeRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastMetronomeBeatRef.current = null;
    setIsPlaying(false);
  }, [stopScheduledSfxNodes, stopMainSegmentNodes]);

  // --- Lazy SE decode: lookahead predecoding + incremental scheduling ---
  // Deck SE assets restored from a ZIP keep only compressed bytes; buffers
  // are decoded just ahead of the playhead and scheduled incrementally, so
  // playback of SE-heavy projects never needs every buffer in memory.
  const collectSfxAssetsInWindow = useCallback(
    (fromSec, toSec, overrideSoloGroupIds = undefined) => {
      const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
      const effSoloGroups = overrideSoloGroupIds !== undefined ? overrideSoloGroupIds : soloGroupIds;
      const soloGroupSet = Array.isArray(effSoloGroups) && effSoloGroups.length > 0 ? new Set(effSoloGroups) : null;
      const found = new Map();
      for (const clip of clips) {
        if (soloGroupSet && !soloGroupSet.has(clip.groupId)) continue;
        if (hasSolo) {
          if (!soloLanes[clip.lane]) continue;
        } else if (mutedLanes[clip.lane]) {
          continue;
        }
        if (clip.endTime <= fromSec || clip.startTime >= toSec) continue;
        const vol = clip.volume !== undefined ? Math.max(0, Math.min(2, Number(clip.volume))) : 1;
        if (vol <= 0.001) continue;
        const asset = deckMap[clip.assetId];
        // v6.20.28: deferred assets (entryRef only, mediaBlob === null)
        // are decode candidates too. Requiring mediaBlob here — as this
        // collector did until v6.20.27 — meant ZIP-imported / restored
        // SE assets were never predecoded, and the scheduler below then
        // skipped every one of their clips: total SE silence.
        if (isSeDecodeCandidate(asset)) found.set(asset.id, asset);
      }
      return [...found.values()];
    },
    [clips, deckMap, mutedLanes, soloLanes, soloGroupIds]
  );

  // --- Lazy video frames: first-use extraction (v7.0.9) ---
  const VIDEO_REFRESH_BATCH_MS = 250;
  const VIDEO_PLAY_WAIT_MS = 12000;
  // Deck videos restored from an auto-save snapshot keep only their
  // bytes (see createLazyVideoClipAsset in audio.js); the frame strip
  // is extracted the first time something actually needs it. Every
  // trigger funnels through ensureVideoFramesAndRefresh: extraction
  // is promise-cached on the asset, and completion bumps the deck
  // array identity so deckMap (and every view keyed off it) picks up
  // the extracted frames / thumbnail / duration.
  // v7.0.10: completion refreshes are batched. v7.0.9 bumped the
  // deck array identity on EVERY extraction completion, so a deck
  // full of restored videos re-rendered the whole app (timeline
  // included) once per video — the same React-state re-render churn
  // that crashed playback in v6.20.33 — and each identity bump also
  // reset the inspector's pad window to the top. Now completions
  // only arm a short timer; one identity bump per batch window
  // publishes every thumbnail/frame extracted in the meantime (the
  // results live on the asset objects themselves, so the bump is
  // purely a re-render signal). The last completion cannot be lost:
  // a completion that finds the timer already armed is covered by
  // that timer's later bump, and one that finds no timer arms it.
  const videoRefreshTimerRef = useRef(null);
  useEffect(
    () => () => {
      if (videoRefreshTimerRef.current) clearTimeout(videoRefreshTimerRef.current);
      videoRefreshTimerRef.current = null;
    },
    []
  );
  const scheduleVideoDeckRefresh = useCallback(() => {
    if (videoRefreshTimerRef.current) return;
    videoRefreshTimerRef.current = setTimeout(() => {
      videoRefreshTimerRef.current = null;
      setDeck((prev) => prev.slice());
    }, VIDEO_REFRESH_BATCH_MS);
  }, []);
  // v8.2.1: 画面の更新は、どこから始まった読み取りでも（アセット管理の
  // 選択・タップ待ちからの再開・書き出しなど）完了と失敗の通知から行う。
  // v8.2.0 までは、この関数が最初に呼んだ1回分の完了だけを見ていたため、
  // 中身がまだ届いていない素材や、名前変更で複製された素材は、読めた後も
  // 画面に出てこないことがあった。
  const ensureVideoFramesAndRefresh = useCallback(
    (asset, options = undefined) => {
      if (!isVideoFramesPending(asset)) return;
      const hadResult = Boolean(asset._videoLoad?.result);
      void ensureVideoFrames(asset, options);
      if (hadResult) scheduleVideoDeckRefresh();
    },
    [scheduleVideoDeckRefresh]
  );
  useEffect(
    () =>
      subscribeVideoLoad((asset, load) => {
        if (!load || (load.status !== 'ready' && load.status !== 'failed')) return;
        scheduleVideoDeckRefresh();
        const name = asset?.name || asset?.id || '動画';
        if (load.status === 'ready') {
          pushDebugLog('info', `動画を読み込みました: ${name}（${load.via}）`, load.detail);
          return;
        }
        const line = `[動画] 読み込めませんでした: ${name} / ${load.message} / ${load.detail}`;
        pushDebugLog(load.code === 'gesture' ? 'warn' : 'error', `動画を読み込めませんでした: ${name}（${load.message}）`, load.detail);
        appendLoadLogLine(line);
        appendPlaybackLogLine(line);
        setProjectNotice({ type: 'error', text: `動画「${name}」: ${load.message}` });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scheduleVideoDeckRefresh, pushDebugLog]
  );

  // Same window/lane filtering as collectSfxAssetsInWindow, but for
  // video assets still awaiting frame extraction. Volume is NOT a
  // filter here: a muted-volume video clip still shows its frames.
  const collectVideoAssetsInWindow = useCallback(
    (fromSec, toSec, overrideSoloGroupIds = undefined) => {
      const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
      const effSoloGroups = overrideSoloGroupIds !== undefined ? overrideSoloGroupIds : soloGroupIds;
      const soloGroupSet = Array.isArray(effSoloGroups) && effSoloGroups.length > 0 ? new Set(effSoloGroups) : null;
      const found = new Map();
      const consider = (asset) => {
        if (isVideoFramesPending(asset)) found.set(asset.id, asset);
      };
      for (const clip of clips) {
        if (soloGroupSet && !soloGroupSet.has(clip.groupId)) continue;
        if (hasSolo) {
          if (!soloLanes[clip.lane]) continue;
        } else if (mutedLanes[clip.lane]) {
          continue;
        }
        if (clip.endTime <= fromSec || clip.startTime >= toSec) continue;
        consider(deckMap[clip.assetId]);
        // A swap can switch the visible asset mid-clip; extract every
        // swap target in the window up front so the switch never
        // lands on an un-extracted asset.
        if (Array.isArray(clip.assetSwaps)) {
          for (const swap of clip.assetSwaps) consider(deckMap[swap?.assetId]);
        }
      }
      return [...found.values()];
    },
    [clips, deckMap, mutedLanes, soloLanes, soloGroupIds]
  );

  const predecodeSfxWindow = useCallback(
    async (fromSec, overrideSoloGroupIds = undefined) => {
      const assets = collectSfxAssetsInWindow(fromSec - 0.05, fromSec + SE_PREDECODE_WINDOW_SEC, overrideSoloGroupIds);
      // v7.0.9: lazily-restored videos in the window extract their
      // frames (and embedded audio) alongside the SE predecode, so
      // playback never starts on an un-extracted video. v7.0.10:
      // priority lane, so playback never queues behind background
      // deck-card thumbnail extractions. Extraction
      // failures resolve to null inside ensureVideoFrames; the
      // renderer then skips the clip instead of breaking playback.
      const videoAssets = collectVideoAssetsInWindow(fromSec - 0.05, fromSec + SE_PREDECODE_WINDOW_SEC, overrideSoloGroupIds);
      // v8.2.1: 一度失敗した動画も再生のたびに読み直す（端末が読めない形式
      // と分かったものは除く）。待つのは最長 VIDEO_PLAY_WAIT_MS まで。間に
      // 合わなければ先に再生を始め、読めしだい絵が出る（完了通知で更新）。
      const videoJobs = videoAssets.map((a) => ensureVideoFrames(a, { priority: true, retry: true }));
      const waitVideos = async () => {
        if (videoJobs.length === 0) return [];
        let timer = null;
        const settled = await Promise.race([
          Promise.all(videoJobs),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), VIDEO_PLAY_WAIT_MS);
          }),
        ]);
        clearTimeout(timer);
        return settled || videoAssets.map((a) => (isVideoFramesPending(a) ? null : a));
      };
      const [, videoResults] = await Promise.all([predecodeAudioAssets(assets), waitVideos()]);
      if (videoAssets.length > 0) {
        const videoOk = videoResults.filter(Boolean).length;
        appendPlaybackLogLine(
          `[再生] 動画先読み (対象 ${videoAssets.length}件, 成功 ${videoOk}件, 失敗 ${videoAssets.length - videoOk}件)`
        );
        setDeck((prev) => prev.slice());
      }
      // v6.20.28: leave the outcome in the sentinel log so a silent
      // playback can be told apart afterwards: nothing collected
      // (対象 0件), extraction failures, decode failures, or decoded
      // but unscheduled (compare with the SEスケジュール line).
      const s = summarizeSeDecodeResults(assets);
      let line = `[再生] SE先読み (対象 ${s.total}件, 成功 ${s.ok}件, 失敗 ${s.failed}件)`;
      if (s.failed > 0) {
        line += ` [失敗内訳: 展開 ${s.extractFailed}件 / デコード ${s.decodeFailed}件 / その他 ${s.otherFailed}件]`;
      }
      appendPlaybackLogLine(line);
    },
    [collectSfxAssetsInWindow, collectVideoAssetsInWindow]
  );

  const scheduleSfxWindowIncremental = useCallback(
    (actx, fromSec, toSec, rate, overrideSoloGroupIds = undefined) => {
      if (!actx) return;
      const playhead = livePlayheadRef.current.t;
      const now = actx.currentTime;
      const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
      const effSoloGroups = overrideSoloGroupIds !== undefined ? overrideSoloGroupIds : soloGroupIds;
      const soloGroupSet = Array.isArray(effSoloGroups) && effSoloGroups.length > 0 ? new Set(effSoloGroups) : null;
      const safeRate = Math.max(0.1, Number(rate) || 1);

      for (const clip of clips) {
        if (sfxScheduledIdsRef.current.has(clip.id)) continue;
        if (soloGroupSet && !soloGroupSet.has(clip.groupId)) continue;
        if (hasSolo) {
          if (!soloLanes[clip.lane]) continue;
        } else if (mutedLanes[clip.lane]) {
          continue;
        }
        if (clip.startTime < fromSec || clip.startTime >= toSec) continue;
        const asset = deckMap[clip.assetId];
        if (!asset?.audioBuffer) continue;
        const vol = clip.volume !== undefined ? Math.max(0, Math.min(2, Number(clip.volume))) : 1;
        if (vol <= 0.001) continue;

        const startRel = clip.startTime - playhead;
        if (startRel < -0.05) continue;
        const bufDur = Math.max(0.02, asset.audioBuffer.duration);
        const playDur = Math.min(clip.endTime - clip.startTime, bufDur);
        if (playDur <= 0.01) continue;

        try {
          const sfxSrc = actx.createBufferSource();
          sfxSrc.buffer = asset.audioBuffer;
          sfxSrc.playbackRate.value = safeRate;
          const gain = actx.createGain();
          gain.gain.value = vol;
          sfxSrc.connect(gain);
          gain.connect(window.vcBus(actx));
          sfxSrc.start(now + startRel / safeRate, 0, playDur);
          sfxNodesRef.current.push(sfxSrc);
          sfxScheduledIdsRef.current.add(clip.id);
        } catch (_) {}
      }
    },
    [clips, deckMap, mutedLanes, soloLanes, soloGroupIds]
  );

  const topUpSfxSchedule = useCallback(async () => {
    const state = sfxTopUpRef.current;
    const actx = state.actx || audioCtxRef.current;
    if (!actx || !livePlayheadRef.current.live) return;
    const playhead = livePlayheadRef.current.t;
    if (state.until - playhead > SE_PREDECODE_WINDOW_SEC / 2) return;
    const target = playhead + SE_PREDECODE_WINDOW_SEC;
    const assets = collectSfxAssetsInWindow(playhead - 0.1, target, state.solo);
    // v7.0.9: kick off frame extraction for videos entering the
    // lookahead window WITHOUT blocking the scheduler — frames pop
    // in via the render loop, and a later top-up schedules the
    // embedded audio once its buffer exists.
    for (const videoAsset of collectVideoAssetsInWindow(playhead - 0.1, target, state.solo)) {
      ensureVideoFramesAndRefresh(videoAsset);
    }
    await predecodeAudioAssets(assets);
    // v6.20.28: top-up runs every 500ms, so only failures are logged
    // (successes are covered by the play-start SE先読み line).
    const s = summarizeSeDecodeResults(assets);
    if (s.failed > 0) {
      appendPlaybackLogLine(
        `[再生] SE先読み(追加) (対象 ${s.total}件, 成功 ${s.ok}件, 失敗 ${s.failed}件) [失敗内訳: 展開 ${s.extractFailed}件 / デコード ${s.decodeFailed}件 / その他 ${s.otherFailed}件]`
      );
    }
    if (!livePlayheadRef.current.live) return;
    scheduleSfxWindowIncremental(actx, playhead - 0.05, target, state.rate, state.solo);
    state.until = Math.max(state.until, target);
  }, [collectSfxAssetsInWindow, scheduleSfxWindowIncremental, collectVideoAssetsInWindow, ensureVideoFramesAndRefresh]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      void topUpSfxSchedule();
    }, 500);
    return () => clearInterval(timer);
  }, [isPlaying, topUpSfxSchedule]);

  // Active loop range (selected clip range when loopClipEnabled is ON)
  const loopRange = useMemo(() => {
    if (!loopClipEnabled || !selectedClip) return null;
    return { start: selectedClip.startTime, end: selectedClip.endTime };
  }, [loopClipEnabled, selectedClip]);

  // v6.20.27: 区間連結メイン音源の先読み。再生ヘッドが
  // MAIN_SEGMENT_PRELOAD_SEC 以内に近づいた未予約区間を、デコードして
  // 境界時刻に予約する（SFX の topUp と同じ方式）。デコード開始行は
  // デコード処理の前に同期的にセンチネルへ書く（落ちても証拠が残る）。
  // 通り過ぎた区間のデコード済みバッファは捨て、PCM の滞留を防ぐ。
  const topUpMainSegments = useCallback(async () => {
    const sched = mainSegSchedRef.current;
    if (!sched || sched.toppingUp || !livePlayheadRef.current.live) return;
    const segments = getMainSegments(audioData);
    if (!segments) return;
    const starts = segmentStartOffsets(segments);
    const horizon = livePlayheadRef.current.t + MAIN_SEGMENT_PRELOAD_SEC;
    sched.toppingUp = true;
    try {
      while (
        mainSegSchedRef.current === sched &&
        livePlayheadRef.current.live &&
        sched.nextIndex < segments.length &&
        starts[sched.nextIndex] <= horizon
      ) {
        const idx = sched.nextIndex;
        const seg = segments[idx];
        if (!seg.audioBuffer && !seg._decodeError) {
          appendPlaybackLogLine(
            `[再生] 区間デコード 開始 (区間 ${idx + 1}/${segments.length}, ${seg.duration.toFixed(1)}s, 約${estimateSegmentDecodeMB(seg.duration, 2)} MB)`
          );
          const buf = await ensureSegmentBuffer(seg);
          appendPlaybackLogLine(
            buf
              ? `[再生] 区間デコード 完了 (区間 ${idx + 1}/${segments.length}, バッファ ${buf.duration.toFixed(1)}s, 指紋 ${seg._bufferTag || 'none'})`
              : `[再生] 区間デコード 失敗 (区間 ${idx + 1}/${segments.length})`
          );
          if (buf) refreshMainAudioPeaks(audioData);
        }
        if (mainSegSchedRef.current !== sched || !livePlayheadRef.current.live) return;
        if (seg.audioBuffer) {
          const whenCtx = sched.baseCtxTime + (starts[idx] - sched.baseGlobalSec) / sched.rate;
          if (scheduleSegmentSource(sched.actx, segments, idx, whenCtx, 0, sched.rate)) {
            // v7.0.2: the switch line now carries the global position
            // of the boundary and the fingerprint of the buffer that
            // was actually scheduled for the next segment, so a
            // "restarted from the top" report can be told apart from
            // a wrong-buffer schedule after the fact.
            appendPlaybackLogLine(
              `[再生] 区間切替 (区間 ${idx}/${segments.length} → ${idx + 1}/${segments.length} を予約, 位置 ${starts[idx].toFixed(1)}s, バッファ ${seg.audioBuffer.duration.toFixed(1)}s, 指紋 ${seg._bufferTag || 'none'})`
            );
          } else {
            appendPlaybackLogLine(
              `[再生] 区間切替 失敗 (区間 ${idx}/${segments.length} → ${idx + 1}/${segments.length}, 位置 ${starts[idx].toFixed(1)}s, 理由: 予約できませんでした)`
            );
          }
        } else {
          // v7.0.2: a segment that could not be decoded used to be
          // skipped in silence (nextIndex simply advanced). Name it.
          appendPlaybackLogLine(
            `[再生] 区間切替 失敗 (区間 ${idx}/${segments.length} → ${idx + 1}/${segments.length}, 位置 ${starts[idx].toFixed(1)}s, 理由: ${seg._decodeError ? 'デコード失敗' : 'バッファなし'})`
          );
        }
        sched.nextIndex = idx + 1;
      }
    } finally {
      if (mainSegSchedRef.current === sched) sched.toppingUp = false;
    }
    const current = locateSegment(segments, livePlayheadRef.current.t);
    if (current) evictMainSegmentBuffers(audioData, current.index);
  }, [audioData]);

  // v6.20.27: 区間連結メイン音源の再生開始。全体時刻 offsetSec を
  // 区間＋区間内オフセットへ写像し、その区間だけをデコードして鳴らす。
  // 次区間のデコードは topUp が即座に開始する（現在＋次の区間だけが
  // デコード済みになる）。成功で true、区間デコード失敗で false。
  const startSegmentedMainAt = useCallback(
    async (offsetSec, rate, soloOverride = undefined, run = null) => {
      // v7.0.25: 世代が渡された開始では、入口とデコード後に現行
      // 世代かを確認する。失効していたら既存の再生には触らず
      // （入口チェックはノード停止より前）静かに諦める。
      if (run !== null && !playRunGuardRef.current?.isCurrent(run)) return false;
      const segments = getMainSegments(audioData);
      if (!segments || !audioCtxRef.current) return false;
      const actx = audioCtxRef.current;
      stopMainSegmentNodes();
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch (_) {}
        sourceNodeRef.current = null;
      }
      const located = locateSegment(segments, offsetSec);
      if (!located) return false;
      const { index, localSec } = located;
      const seg = segments[index];
      appendPlaybackLogLine(`[再生] 再生開始 (区間 ${index + 1}/${segments.length}, 位置 ${offsetSec.toFixed(1)}s)`);
      // v7.0.2: dump the segment table this play start is working
      // with (per-segment duration + where its bytes live). After a
      // restore this is the fastest way to see whether the rebuilt
      // table still points each segment at its own bytes — two
      // segments naming the same entry would stand out at a glance.
      appendPlaybackLogLine(
        `[再生] 区間表 (${segments
          .map(
            (s, i) =>
              `${i + 1}:${s.duration.toFixed(1)}s/${
                s.entryRef ? `entry=${s.entryRef.name || '?'}` : s.file instanceof Blob ? `blob=${s.file.size}B` : 'なし'
              }`
          )
          .join(', ')})`
      );
      if (!seg.audioBuffer && !seg._decodeError) {
        appendPlaybackLogLine(
          `[再生] 区間デコード 開始 (区間 ${index + 1}/${segments.length}, ${seg.duration.toFixed(1)}s, 約${estimateSegmentDecodeMB(seg.duration, 2)} MB)`
        );
        const buf = await ensureSegmentBuffer(seg);
        appendPlaybackLogLine(
          buf
            ? `[再生] 区間デコード 完了 (区間 ${index + 1}/${segments.length}, バッファ ${buf.duration.toFixed(1)}s, 指紋 ${seg._bufferTag || 'none'})`
            : `[再生] 区間デコード 失敗 (区間 ${index + 1}/${segments.length})`
        );
        if (buf) refreshMainAudioPeaks(audioData);
      }
      // v7.0.25: デコード待ちの間に停止されていたら予約しない。
      if (run !== null && !playRunGuardRef.current?.isCurrent(run)) return false;
      if (!seg.audioBuffer) return false;
      const sched = {
        actx,
        rate,
        baseCtxTime: actx.currentTime + 0.08,
        baseGlobalSec: offsetSec,
        nextIndex: index + 1,
        toppingUp: false,
      };
      mainSegSchedRef.current = sched;
      scheduleSegmentSource(actx, segments, index, sched.baseCtxTime, localSec, rate);
      scheduleSfxClipsFrom(actx, offsetSec, rate, soloOverride);
      playStartWallRef.current = performance.now();
      playStartOffsetRef.current = offsetSec;
      lastMetronomeBeatRef.current = null;
      void topUpMainSegments();
      return true;
    },
    [audioData, stopMainSegmentNodes, scheduleSfxClipsFrom, topUpMainSegments]
  );

  // v7.0.5: 区間トラックでも、単一ファイル由来と証明できて再生側の
  // PCM予算（WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES）に収まる場合は、
  // 区間チェーンではなく全体を1回デコードしたバッファから鳴らす。
  // 区間切替そのものが発生しないため、境界の継ぎ目も切替点の失敗も
  // 起きようがない。連結トラック・予算超過・デコード失敗では false
  // を返し、呼び出し側は従来の startSegmentedMainAt にそのまま
  // フォールバックする。どちらの方式で鳴らしたかは、開始前に
  // センチネル記録へ残す（落ちても証拠が残る従来の作法どおり）。
  const startWholeMainAt = useCallback(
    async (offsetSec, rate, soloOverride = undefined, run = null) => {
      // v7.0.25: startSegmentedMainAt と同じ世代チェック（入口／
      // 適格判定後／全体デコード後）。失効した開始は予約しない。
      if (run !== null && !playRunGuardRef.current?.isCurrent(run)) return false;
      const segments = getMainSegments(audioData);
      if (!segments || !audioCtxRef.current) return false;
      const actx = audioCtxRef.current;
      if (!audioData._wholeTrackBuffer) {
        const plan = await analyzeWholeTrackEligibility(audioData);
        if (run !== null && !playRunGuardRef.current?.isCurrent(run)) return false;
        if (!plan) return false;
        if (estimateWholeTrackPcmBytes(plan.totalDurationSec, plan.channels) > WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES) {
          return false;
        }
        appendPlaybackLogLine(
          `[再生] 全体デコード 開始 (単一ファイル由来, 約${estimateSegmentDecodeMB(plan.totalDurationSec, plan.channels)} MB)`
        );
        const buf = await ensureWholeTrackBuffer(audioData, { maxPcmBytes: WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES });
        if (run !== null && !playRunGuardRef.current?.isCurrent(run)) return false;
        if (!buf) {
          appendPlaybackLogLine('[再生] 全体デコード 失敗 (区間再生へフォールバック)');
          return false;
        }
        appendPlaybackLogLine(
          `[再生] 全体デコード 完了 (バッファ ${buf.duration.toFixed(1)}s, 指紋 ${audioData._wholeTrackTag || 'none'})`
        );
      }
      const wholeBuffer = audioData._wholeTrackBuffer;
      if (!wholeBuffer) return false;
      stopMainSegmentNodes();
      releaseMainSegmentBuffers(audioData); // v8.1.12: 全体で鳴らす間は区間の PCM を持たない
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch (_) {}
        sourceNodeRef.current = null;
      }
      appendPlaybackLogLine(`[再生] 再生開始 (全体デコード, 位置 ${offsetSec.toFixed(1)}s)`);
      const source = actx.createBufferSource();
      source.buffer = wholeBuffer;
      source.playbackRate.value = rate;
      connectMainAudioSource(actx, source, wholeBuffer);
      source.start(0, offsetSec);
      sourceNodeRef.current = source;
      scheduleSfxClipsFrom(actx, offsetSec, rate, soloOverride);
      playStartWallRef.current = performance.now();
      playStartOffsetRef.current = offsetSec;
      lastMetronomeBeatRef.current = null;
      return true;
    },
    [audioData, stopMainSegmentNodes, scheduleSfxClipsFrom, connectMainAudioSource]
  );

  // v7.0.36: 全体デコード適格な区間トラックの再生開始順序の変更。
  // 従来は startWholeMainAt（全体デコード完了まで待つ）を先に試し、
  // 終わるまで再生が始まらなかった。新しい順序は:
  //   1. 全体バッファが既にあれば従来どおり全体デコード再生。
  //   2. 無ければ区間再生で即開始し、全体デコードは裏で進める。
  //      完了したら再生中のまま全体バッファへ切り替える
  //      (kickBackgroundWholeSwitch)。適格でないトラックは従来
  //      どおり区間再生のみ（裏デコード自体が走らない）。
  // 戻り値は開始できた方式 ('whole' | 'segmented')、失敗時は null。
  // 切り替えが起きたら onSwitchToWhole が呼ばれ、呼び出し側は
  // ループ再始動の方式選択 (wholeMode) を全体側へ倒す。
  const startMainSmartAt = useCallback(
    async (offsetSec, rate, soloOverride = undefined, run = null, onSwitchToWhole = null) => {
      if (audioData?._wholeTrackBuffer) {
        const whole = await startWholeMainAt(offsetSec, rate, soloOverride, run);
        if (whole) return 'whole';
        const okSeg = await startSegmentedMainAt(offsetSec, rate, soloOverride, run);
        return okSeg ? 'segmented' : null;
      }
      // v8.1.12: 最初の区間がほぼ全曲の長さなら、区間と全体で2回デコードせず
      // 全体を1回だけデコードして始める（PCM の二重持ちを作らない）。
      // 適格でない・失敗した場合は従来の「区間で開始→裏で全体」へ進む。
      const segs = getMainSegments(audioData);
      const at = segs ? locateSegment(segs, offsetSec) : null;
      const firstSeg = at ? segs[at.index] : null;
      if (
        firstSeg &&
        !firstSeg.audioBuffer &&
        shouldDecodeWholeFirst(firstSeg.duration, audioData.duration)
      ) {
        const whole = await startWholeMainAt(offsetSec, rate, soloOverride, run);
        if (whole) return 'whole';
        if (run !== null && !playRunGuardRef.current?.isCurrent(run)) return null;
      }
      const ok = await startSegmentedMainAt(offsetSec, rate, soloOverride, run);
      if (!ok) return null;
      kickBackgroundWholeSwitch(run, onSwitchToWhole);
      return 'segmented';
    },
    [audioData, startWholeMainAt, startSegmentedMainAt]
  );

  // v7.0.36: 区間再生で開始した直後に呼ばれる、裏の全体デコードと
  // 完了時の切り替え。切り替え可否は planWholeTrackSwitch が決める
  // （世代・スケジューラ同一性・再生中・終端余地）。見送り・失敗は
  // すべてセンチネル記録に残し、区間再生はそのまま続く（ユーザー
  // 向けエラーにはしない）。定義は startMainSmartAt より後だが、
  // 実行時にのみ参照されるため宣言順は問題ない（const の TDZ は
  // 初回レンダー完了までに解消する）。
  const kickBackgroundWholeSwitch = (run, onSwitchToWhole) => {
    const targetAudio = audioData;
    const sched = mainSegSchedRef.current;
    if (!targetAudio || !sched) return;
    void (async () => {
      let plan = null;
      try {
        plan = await analyzeWholeTrackEligibility(targetAudio);
      } catch (_) {
        plan = null;
      }
      // 適格でない（連結トラック等）・予算超過は従来どおり区間再生
      // のみ。裏デコード自体を始めないので記録にも残さない。
      if (!plan) return;
      if (
        estimateWholeTrackPcmBytes(plan.totalDurationSec, plan.channels) >
        WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES
      ) {
        return;
      }
      appendPlaybackLogLine(
        `[再生] 全体デコード 開始 (単一ファイル由来, 裏で継続, 約${estimateSegmentDecodeMB(plan.totalDurationSec, plan.channels)} MB)`
      );
      let buf = null;
      try {
        buf = await ensureWholeTrackBuffer(targetAudio, {
          maxPcmBytes: WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES,
        });
      } catch (_) {
        buf = null;
      }
      if (!buf) {
        appendPlaybackLogLine('[再生] 全体デコード 失敗 (区間再生のまま継続)');
        return;
      }
      appendPlaybackLogLine(
        `[再生] 全体デコード 完了 (バッファ ${buf.duration.toFixed(1)}s, 指紋 ${targetAudio._wholeTrackTag || 'none'})`
      );
      const actx = sched.actx;
      const decision = planWholeTrackSwitch({
        runCurrent: run === null || !!playRunGuardRef.current?.isCurrent(run),
        schedIntact: mainSegSchedRef.current === sched,
        live: !!livePlayheadRef.current?.live,
        positionSec: segmentSchedPositionAt(sched, actx.currentTime),
        durationSec: targetAudio.duration,
        rate: sched.rate,
      });
      if (decision.action !== 'switch') {
        appendPlaybackLogLine(`[再生] 全体デコード切替 見送り (理由: ${decision.reason})`);
        // v8.1.12: 待つ間に止められていた場合。次は全体から始まるので区間は手放す
        if (!mainSegSchedRef.current) releaseMainSegmentBuffers(targetAudio);
        return;
      }
      // 切り替え位置はスケジューラ自身の時計から、実際に予約する
      // ctx 時刻でもう一度読む（判定時点との差はリード時間ぶんだけ）。
      const whenCtx = actx.currentTime + decision.leadSec;
      const atSec = segmentSchedPositionAt(sched, whenCtx);
      if (!(atSec < (Number(targetAudio.duration) || 0) - 0.02)) {
        appendPlaybackLogLine('[再生] 全体デコード切替 見送り (理由: 終端間近のため)');
        return;
      }
      const source = actx.createBufferSource();
      source.buffer = buf;
      source.playbackRate.value = sched.rate;
      connectMainAudioSource(actx, source, buf);
      source.start(whenCtx, atSec);
      // 区間チェーンは切替時刻で止める（二重に鳴らさない）。予約済み
      // ソースの onended が [再生] 区間ソース終了 行を残す。
      mainSegSchedRef.current = null;
      for (const node of mainSegNodesRef.current) {
        try {
          node.stop(whenCtx);
        } catch (_) {}
      }
      mainSegNodesRef.current = [];
      sourceNodeRef.current = source;
      // v8.1.12: 切り替えた後は区間の PCM をもう使わない。放っておくと全体の
      // PCM と二重に残り続けるので手放す（鳴っている間のソースは自分で参照を
      // 持つため音は切れない。後で区間が要れば必要な分だけ読み直す）。
      releaseMainSegmentBuffers(targetAudio);
      // tick の再生位置時計を切替点へ rebasing する（位置が飛ばない）。
      playStartOffsetRef.current = atSec;
      playStartWallRef.current = performance.now() + (whenCtx - actx.currentTime) * 1000;
      if (onSwitchToWhole) onSwitchToWhole();
      appendPlaybackLogLine(`[再生] 全体デコードへ切替 (位置 ${atSec.toFixed(2)}s)`);
    })();
  };

  // v6.20.27: 再生中は 500ms ごとに区間の先読みを回す（SFX topUp と同じ周期）。
  useEffect(() => {
    if (!isPlaying || !getMainSegments(audioData)) return undefined;
    const timer = setInterval(() => {
      void topUpMainSegments();
    }, 500);
    return () => clearInterval(timer);
  }, [isPlaying, audioData, topUpMainSegments]);

  // v6.20.6: メイン音源が遅延登録（未デコード）の場合、再生開始前にデコードする。
  // デコード完了後は peaks が差し替わるため、波形再描画用に state を更新する。
  const ensureMainAudioDecoded = useCallback(async () => {
    if (!audioData || audioData.audioBuffer) return;
    setProjectNotice({ type: 'info', text: '音源をデコード中...' });
    // v8.1.0: 再生開始は明示操作なので、過去の失敗ラッチがあっても再試行する。
    const buf = await ensureMainAudioBuffer(audioData, { retry: true });
    if (buf) {
      setProjectNotice((prev) => (prev?.text === '音源をデコード中...' ? null : prev));
      setAudioData((prev) => {
        if (!prev) return prev;
        const next = { ...prev };
        carryPersistedKey(prev, next); // 自動保存で音源データを保存し直さない
        return next;
      });
    } else {
      // v8.1.0: 失敗理由を通知文にも出す (センチネルにも [音源] 行が残る)。
      const reason = audioData._mainDecodeError?.message || '';
      setProjectNotice({
        type: 'error',
        text: reason ? `音源のデコードに失敗しました: ${reason}` : '音源のデコードに失敗しました',
      });
    }
  }, [audioData]);

  // v8.1.0: ステージサイズ変更 (インスペクタの「ステージサイズ」から)。
  // 変換は React state の外の作業配列でチャンク実行し、完了時に
  // setClips + applyStageSize を一括で差し替える (原子コミット)。
  // 途中状態は state に入らないので保存・オートセーブには乗らない。
  // 中断したら作業配列を捨てるだけ = プロジェクトは完全に元のまま。
  const handleApplyStageSize = useCallback(
    async (request) => {
      const to = normalizeStageSize(request?.size);
      if (!to) return;
      const from = getStageSize();
      if (to.width === from.width && to.height === from.height) return;
      if (exportState.active) {
        setProjectNotice({ type: 'error', text: '書き出し中はステージサイズを変更できません' });
        return;
      }
      if (stageResizeProgress) return;
      const mode = request?.mode === 'ratio' ? 'ratio' : 'absolute';
      const anchor = request?.anchor || 'center';
      const converter = createStageSizeConverter(from, to, { anchor, mode });
      if (!converter) {
        pushUndoSnapshot(clips);
        applyStageSize(to);
        return;
      }
      const source = clips;
      const total = countStageConvertTargets(source);
      appendInteractionLogLine(
        `[操作] ステージサイズ変更 開始: ${from.width}x${from.height} → ${to.width}x${to.height} (基準点: ${anchor} / ${mode === 'ratio' ? '比率' : '絶対座標'} / 対象 ${total}件)`
      );
      const ids = new Set(source.map((c) => c?.id).filter(Boolean));
      const CHUNK = 200;
      const work = new Array(source.length);
      stageResizeAbortRef.current = false;
      const useProgress = total > 400;
      if (useProgress) setStageResizeProgress({ done: 0, total });
      let done = 0;
      try {
        for (let i = 0; i < source.length; i += CHUNK) {
          if (stageResizeAbortRef.current) {
            appendInteractionLogLine(
              '[操作] ステージサイズ変更 中断: プロジェクトは変更されていません'
            );
            return;
          }
          const end = Math.min(source.length, i + CHUNK);
          for (let j = i; j < end; j++) {
            work[j] = converter.convertClip(source[j], ids);
            if (isStageRootClip(source[j], ids)) {
              done += 1 + (Array.isArray(source[j]?.keyframes) ? source[j].keyframes.length : 0);
            }
          }
          if (useProgress) {
            setStageResizeProgress({ done, total });
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      } finally {
        if (useProgress) setStageResizeProgress(null);
      }
      // 原子コミット: Undo スナップショット → クリップ一括差し替え → サイズ適用。
      pushUndoSnapshot(source);
      setClips(work);
      applyStageSize(to);
      appendInteractionLogLine(
        `[操作] ステージサイズ変更 完了: ${to.width}x${to.height} (変換 ${total}件)`
      );
      setProjectNotice({
        type: 'success',
        text: `ステージサイズを ${to.width}×${to.height} に変更しました`,
      });
    },
    [clips, exportState.active, stageResizeProgress, applyStageSize, pushUndoSnapshot]
  );

  // v7.0.36: 読み込み／復元が完了したメイン音源が「MP3でなく、区間化
  // もされていない」場合に変換ダイアログを出す。判定は
  // mp3Convert.detectMp3ConvertCandidate（形式判定は既存のコンテナ
  // スニファと同じ物差し、抑止フラグ・区間化済み・MP3は対象外）。
  // 呼び出しは読み込み経路（ZIP読み込み・自動保存の復元）の完了地点
  // だけに置き、手動の音源差し替えでは出ない。
  // v7.0.37: v7.0.36 には競合があった。判定直後の同一性チェック
  // （audioDataRef.current !== targetAudio で無言棄却）が、重いプロ
  // ジェクトでは ref の useEffect 同期より先に判定が終わり、起動時の
  // null を見て棄却していた（実機: 素材108点の復元で発火せず、棄却に
  // ログも残らなかった）。発火側の同一性チェックは外し、同一性の担
  // 保は変換開始時点（runMp3Conversion の入口と適用直前）に寄せる。
  // 二重表示だけは判定済み WeakSet で防ぐ。判定結果は理由つきで必ず
  // ログに残す（無言の return / catch を無くした）。
  const maybePromptMp3Convert = useCallback(async (targetAudio) => {
    if (!targetAudio) {
      appendMp3LogLine('[音源] MP3変換ダイアログ判定: 対象の音源がありません');
      return;
    }
    try {
      const verdict = await detectMp3ConvertCandidate(targetAudio);
      if (!verdict.candidate) {
        appendMp3LogLine(
          `[音源] MP3変換ダイアログ判定: 候補外のため表示しません (理由: ${verdict.reason || 'unknown'})`
        );
        return;
      }
      if (mp3PromptedRef.current.has(targetAudio)) {
        appendMp3LogLine('[音源] MP3変換ダイアログ判定: 候補ですが、この音源では表示済みのため再表示しません');
        return;
      }
      mp3PromptedRef.current.add(targetAudio);
      mp3ConvertTargetRef.current = targetAudio;
      appendMp3LogLine(
        `[音源] MP3変換ダイアログを表示します: ${targetAudio.name || 'audio'}${verdict.label ? ` (${verdict.label})` : ''}`
      );
      setMp3ConvertPrompt({
        context: 'load',
        name: targetAudio.name || 'audio',
        kindLabel: verdict.label || '',
        duration: Number(targetAudio.duration) || 0,
      });
    } catch (err) {
      // 判定の失敗で読み込み完了の流れは止めないが、無言にはしない。
      appendMp3LogLine(`[音源] MP3変換ダイアログ判定に失敗しました: ${err?.message || err}`);
    }
  }, []);

  const handleMp3ConvertUseAsIs = () => {
    mp3ConvertTargetRef.current = null;
    setMp3ConvertPrompt(null);
  };

  const handleMp3ConvertSuppress = () => {
    const target = mp3ConvertTargetRef.current;
    mp3ConvertTargetRef.current = null;
    setMp3ConvertPrompt(null);
    if (!target) return;
    // 抑止は project.json の任意フィールドとして、立てたときだけ
    // 保存される（buildProjectPayload と autoSaveDb が対で読み書き
    // する）。音源バイト自体は変わらないので永続化キーを引き継ぎ、
    // 自動保存が音源を書き直さないようにする。
    setAudioData((prev) => {
      if (!prev || prev !== target) return prev;
      const next = { ...prev, mp3ConvertPromptSuppressed: true };
      carryPersistedKey(prev, next);
      return next;
    });
    appendMp3LogLine('[音源] MP3変換ダイアログを今後このプロジェクトでは表示しない設定にしました');
  };

  const handleMp3ConvertCancel = () => {
    mp3ConvertAbortRef.current?.abort();
  };

  // v7.0.37: 変換の実行本体。読み込み時ダイアログと保存プリフライト
  // で共用する。同一性の担保はここに寄せた: 開始時点で「今の音源が
  // 対象そのものか」を確認し、適用直前にも再確認する（変換中にプロ
  // ジェクトが切り替わっていたら結果は適用しない。対象の音源にも
  // 保存済みデータにも一切触れていない）。
  // 戻り値: { outcome: 'applied', audioData } |
  //         { outcome: 'cancelled' | 'failed' | 'stale' | 'busy' }
  const runMp3Conversion = async (target) => {
    if (!target) return { outcome: 'stale' };
    if (mp3ConvertProgress) return { outcome: 'busy' };
    if (audioDataRef.current !== target) {
      appendMp3LogLine('[音源] MP3変換を開始しませんでした: 対象の音源が現在の音源と異なるため');
      setProjectNotice({
        type: 'info',
        text: 'プロジェクトが切り替わったため、MP3変換の結果は適用されませんでした',
      });
      return { outcome: 'stale' };
    }
    stopAudioPlayback();
    const abort = new AbortController();
    mp3ConvertAbortRef.current = abort;
    setMp3ConvertProgress({ phase: 'decode', ratio: null });
    try {
      const result = await convertMainAudioToMp3(target, {
        signal: abort.signal,
        onPhase: (phase) =>
          setMp3ConvertProgress({ phase, ratio: phase === 'encode' ? 0 : null }),
        onProgress: (ratio) => setMp3ConvertProgress({ phase: 'encode', ratio }),
      });
      // 変換中にプロジェクトが切り替わっていたら結果は適用しない
      // （対象の音源にも保存済みデータにも一切触れていない）。
      if (audioDataRef.current !== target) {
        appendMp3LogLine('[音源] MP3変換の結果を適用しませんでした: 変換中にプロジェクトが切り替わったため');
        setProjectNotice({
          type: 'info',
          text: 'プロジェクトが切り替わったため、MP3変換の結果は適用されませんでした',
        });
        return { outcome: 'stale' };
      }
      setAudioData(result.audioData);
      if (currentTime > result.audioData.duration) setCurrentTime(0);
      appendMp3LogLine(
        `[音源] MP3へ変換しました (${result.file.name}, ${result.durationSec.toFixed(1)}s${
          result.segmented ? `, ${result.segmentCount}区間に分割` : ''
        })`
      );
      setProjectNotice({
        type: 'success',
        text:
          `音源をMP3に変換しました: ${result.file.name}（${result.durationSec.toFixed(1)}s${
            result.segmented ? ` / ${result.segmentCount}区間に分割` : ''
          }）。` + '保存するまでは保存済みのデータは変わりません。',
      });
      return { outcome: 'applied', audioData: result.audioData };
    } catch (err) {
      if (err?.name === 'AbortError') {
        // キャンセル: 変換は破棄され、元の音源は無傷。
        appendMp3LogLine('[音源] MP3変換をキャンセルしました（音源は元のままです）');
        setProjectNotice({ type: 'info', text: 'MP3への変換をキャンセルしました（音源は元のままです）' });
        return { outcome: 'cancelled' };
      }
      console.warn('[VERMILION] MP3 convert failed:', err);
      appendMp3LogLine(`[音源] MP3変換に失敗しました: ${err?.message || err}`);
      setProjectNotice({ type: 'error', text: `MP3への変換に失敗しました: ${err?.message || err}` });
      return { outcome: 'failed' };
    } finally {
      mp3ConvertAbortRef.current = null;
      setMp3ConvertProgress(null);
    }
  };

  const handleMp3ConvertStart = async () => {
    const target = mp3ConvertTargetRef.current;
    if (!target || mp3ConvertProgress) return;
    const { outcome } = await runMp3Conversion(target);
    if (outcome === 'applied' || outcome === 'stale') {
      mp3ConvertTargetRef.current = null;
      setMp3ConvertPrompt(null);
    }
    // キャンセル／失敗: ダイアログは開いたままにして、残りの選択肢
    // を選べるようにする（v7.0.36 と同じ）。
  };

  // v7.0.37: 手動保存の開始前プリフライト。対象は通常のプロジェク
  // トZIP保存と分割保存の2経路だけで、オートセーブには付けない
  // （無人実行中にモーダルで保存を止めると復元可能性を損なう）。
  // 保存パイプラインの途中には割り込まず、開始前に一度だけ聞く。
  // 判定・抑止フラグは読み込み時ダイアログと共通
  // （detectSaveMp3Preflight → detectMp3ConvertCandidate）。
  // 戻り値: { proceed: boolean, audioData?: 変換後の新しい音源 }。
  // 保存側はクロージャに残る変換前の音源ではなく、変換した場合は
  // ここで返る新しい音源を保存しなければならない。
  const runMp3SavePreflight = async () => {
    const target = audioDataRef.current || audioData;
    if (!target) return { proceed: true };
    let verdict;
    try {
      verdict = await detectSaveMp3Preflight(target, {
        compressAudioToAac: exportConfig.compressAudioToAac !== false,
      });
    } catch (err) {
      // 判定の失敗で保存自体は止めないが、無言にはしない。
      appendMp3LogLine(`[音源] 保存前MP3判定に失敗しました（このまま保存します）: ${err?.message || err}`);
      return { proceed: true };
    }
    if (!verdict.candidate) {
      appendMp3LogLine(
        `[音源] 保存前MP3判定: 候補外のためプリフライトを表示しません (理由: ${verdict.reason || 'unknown'})`
      );
      return { proceed: true };
    }
    if (mp3SaveAskedRef.current.has(target)) {
      appendMp3LogLine('[音源] 保存前MP3判定: 候補ですが、このセッションで確認済みのためプリフライトを表示しません');
      return { proceed: true };
    }
    appendMp3LogLine(
      `[音源] 保存前プリフライトを表示します: ${target.name || 'audio'}${verdict.label ? ` (${verdict.label})` : ''}${
        verdict.willReencodeToM4a ? ' / この保存でAAC (.m4a) 化します' : ' / 非MP3のまま保存されます'
      }`
    );
    return await new Promise((resolve) => {
      mp3SaveDecisionRef.current = resolve;
      mp3ConvertTargetRef.current = target;
      setMp3ConvertPrompt({
        context: 'save',
        name: target.name || 'audio',
        kindLabel: verdict.label || '',
        duration: Number(target.duration) || 0,
        willReencodeToM4a: Boolean(verdict.willReencodeToM4a),
        savedAsM4a: Boolean(verdict.savedAsM4a),
      });
    });
  };

  const settleMp3SaveDecision = (decision) => {
    const resolve = mp3SaveDecisionRef.current;
    mp3SaveDecisionRef.current = null;
    mp3ConvertTargetRef.current = null;
    setMp3ConvertPrompt(null);
    if (resolve) resolve(decision);
  };

  // 保存プリフライト: 「このまま保存」。同一セッション・同一音源で
  // は聞き直さない（次に開いたときは読み込み時ダイアログ側の判定に
  // 戻る。抑止フラグを立てればそちらも止まる）。
  const handleMp3SaveAsIs = () => {
    const target = mp3ConvertTargetRef.current;
    if (target) mp3SaveAskedRef.current.add(target);
    appendMp3LogLine('[音源] 保存前プリフライト: このまま保存が選ばれました');
    settleMp3SaveDecision({ proceed: true });
  };

  // 保存プリフライト: 「やめる」。保存自体を中止する。聞き直し可。
  const handleMp3SaveAbort = () => {
    appendMp3LogLine('[音源] 保存前プリフライト: 保存が中止されました');
    setProjectNotice({ type: 'info', text: '保存を中止しました' });
    settleMp3SaveDecision({ proceed: false });
  };

  // 保存プリフライト: 「MP3に変換してから保存」。変換をそのまま
  // 保存に載せる。変換のキャンセル・失敗時は保存も中止し、元の
  // 音源は無傷のままにする（runMp3Conversion が保証する）。
  const handleMp3SaveConvert = async () => {
    const target = mp3ConvertTargetRef.current;
    if (!target || mp3ConvertProgress) return;
    const { outcome, audioData: converted } = await runMp3Conversion(target);
    if (outcome === 'applied' && converted) {
      appendMp3LogLine('[音源] 保存前プリフライト: 変換が完了したため、変換後の音源で保存を続けます');
      settleMp3SaveDecision({ proceed: true, audioData: converted });
    } else {
      appendMp3LogLine(
        `[音源] 保存前プリフライト: 変換が完了しなかったため保存を中止しました (結果: ${outcome})`
      );
      setProjectNotice({ type: 'info', text: 'MP3変換が完了しなかったため、保存を中止しました（音源は元のままです）' });
      settleMp3SaveDecision({ proceed: false });
    }
  };

  const togglePlay = useCallback(async () => {
    if (!audioData) return;
    if (isPlaying) {
      stopAudioPlayback();
      return;
    }
    // v6.20.35: never start while a load / restore is settling.
    if (!guardPlaybackStart('togglePlay')) return;
    // v6.20.34: mark the play request synchronously, before the
    // first await (context resume / SE predecode / segment
    // decode), so a death anywhere in the start sequence leaves
    // its trace in the session record.
    appendPlaybackLogLine(`[再生] 再生開始要求 (位置 ${currentTime.toFixed(1)}s)`);
    // v7.0.25: この開始の世代トークン。開始は長い await を含むため、
    // 完了までの間に停止や別の開始が割り込んだら、この開始は
    // setIsPlaying も tick 起動もせず静かに終わる（「止めても動く」
    // ＝重なった開始の tick チェーン生き残り対策）。
    const run = playRunGuardRef.current.begin();

    // v8.1.13: 'interrupted' でも resume し、宣言も置き直す。
    await ensureMainAudioContextRunning('togglePlay');
    if (!playRunGuardRef.current.isCurrent(run)) return;

    let startOffset = currentTime >= audioData.duration - 0.05 ? 0 : currentTime;
    if (loopRange && (startOffset < loopRange.start || startOffset >= loopRange.end - 0.02)) {
      startOffset = loopRange.start;
      setCurrentTime(startOffset);
    }

    const startSourceAt = (offsetSec) => {
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch (_) {}
      }
      const source = audioCtxRef.current.createBufferSource();
      source.buffer = audioData.audioBuffer;
      source.playbackRate.value = playbackRate;
      connectMainAudioSource(audioCtxRef.current, source, audioData.audioBuffer);
      source.start(0, offsetSec);
      sourceNodeRef.current = source;
      scheduleSfxClipsFrom(audioCtxRef.current, offsetSec, playbackRate);
      playStartWallRef.current = performance.now();
      playStartOffsetRef.current = offsetSec;
      lastMetronomeBeatRef.current = null;
    };

    let wholeMode = false;
    if (getMainSegments(audioData)) {
      // v6.20.27: 区間連結トラックは全体をデコードせず、再生位置の
      // 区間だけをデコードして開始する（長尺音源の再生即落ち対策）。
      // v7.0.5: 単一ファイル由来＋予算内なら全体デコード再生を先に試す。
      // v7.0.36: 開始順序を変更。区間再生で即開始し、全体デコードは
      // 裏で進めて完了時に切り替える (startMainSmartAt)。切り替えが
      // 起きたら wholeMode を全体側へ倒し、ループ再始動も全体から
      // 始める。
      await predecodeSfxWindow(startOffset);
      if (!playRunGuardRef.current.isCurrent(run)) return;
      const mode = await startMainSmartAt(startOffset, playbackRate, undefined, run, () => {
        wholeMode = true;
      });
      if (!mode) return;
      wholeMode = mode === 'whole';
    } else {
      await ensureMainAudioDecoded();
      if (!audioData.audioBuffer) return;
      await predecodeSfxWindow(startOffset);
      if (!playRunGuardRef.current.isCurrent(run)) return;
      startSourceAt(startOffset);
    }
    // v7.0.25: 開始の最終確認。await の合間に停止が先行していたら
    // 復活させない。掃除は「新しい開始が既に鳴っている」場合は
    // しない（そちらを巻き込まない）。失効した開始側の予約は
    // ヘルパー内の世代チェックで既に抑止され、失効前に予約された
    // 分は停止処理が止めているため、ここで止め直すのは
    // どの開始も鳴っていないときの取りこぼし回収に限る。
    if (!playRunGuardRef.current.isCurrent(run)) {
      appendPlaybackLogLine('[再生] 再生開始を破棄 (停止または新しい開始が先行)');
      if (!livePlayheadRef.current.live) stopAudioPlayback();
      return;
    }
    setIsPlaying(true);

    const tick = () => {
      // v7.0.25: 失効した世代のチェーンは再生ヘッドを出さず自滅する。
      // rafRef は単一参照のため、重なったチェーン同士では
      // cancelAnimationFrame が片方しか届かないことへの備え。
      if (!playRunGuardRef.current.isCurrent(run)) return;
      const elapsed = ((performance.now() - playStartWallRef.current) / 1000) * playbackRate;
      const nextT = playStartOffsetRef.current + elapsed;

      // Metronome click check
      if (metronomeEnabled && bpm > 0) {
        const beatDur = 60 / bpm;
        const beatIndex = Math.floor((nextT - beatOffset) / beatDur);
        if (beatIndex !== lastMetronomeBeatRef.current && nextT >= beatOffset) {
          lastMetronomeBeatRef.current = beatIndex;
          playMetronomeClick(audioCtxRef.current, ((beatIndex % 4) + 4) % 4 === 0);
        }
      }

      // Loop Range check
      if (loopRange && nextT >= loopRange.end) {
        commitPlayhead(loopRange.start);
        // v7.0.26: rebase the playhead clock SYNCHRONOUSLY before the
        // async restart helper. The helper only rebases after its
        // decode await, so without this every tick during the decode
        // still computed nextT >= loop end and re-fired the helper
        // (same run — the generation guard cannot tell them apart):
        // an evicted loop-start segment meant ~60 helper entries per
        // second of decode, each scheduling its own main source when
        // the shared decode resolved. With the rebase, the next tick
        // computes from the loop start and cannot re-fire until the
        // loop end comes round again; the helper rebases once more
        // when it actually schedules. A failed restart (decode
        // failure) stops playback honestly instead of advancing
        // silently — but only while this run is still current, so a
        // superseded restart never kills its successor.
        playStartWallRef.current = performance.now();
        playStartOffsetRef.current = loopRange.start;
        // v7.0.36: 裏デコードが完了済み（全体バッファ保持）なら、
        // 切替コールバックより先にループが回っても全体から再始動する。
        const restart = wholeMode || audioData._wholeTrackBuffer
          ? startWholeMainAt(loopRange.start, playbackRate, undefined, run)
          : getMainSegments(audioData)
            ? startSegmentedMainAt(loopRange.start, playbackRate, undefined, run)
            : null;
        if (restart) {
          void restart.then(
            (ok) => {
              if (!ok && playRunGuardRef.current.isCurrent(run)) stopAudioPlayback();
            },
            () => {
              if (playRunGuardRef.current.isCurrent(run)) stopAudioPlayback();
            }
          );
        } else {
          startSourceAt(loopRange.start);
        }
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      if (nextT >= audioData.duration) {
        if (window.vcEnded) window.vcEnded();
        commitPlayhead(0);
        stopAudioPlayback();
        return;
      }
      publishPlayhead(nextT);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [audioData, isPlaying, currentTime, stopAudioPlayback, playbackRate, loopRange, metronomeEnabled, bpm, beatOffset, predecodeSfxWindow, ensureMainAudioDecoded, startSegmentedMainAt, startWholeMainAt, startMainSmartAt]);
  window.vcPlay = () => { if (!isPlaying) void togglePlay(); };

  // Immediately start or jump playback from an exact timestamp (used by TimingSyncModal on every move)
  const playFromTime = useCallback(async (targetSec) => {
    if (!audioData) return;
    // v6.20.35: same load-settling guard as togglePlay.
    if (!guardPlaybackStart('playFromTime')) return;
    const clampedSec = Math.max(0, Math.min(audioData.duration - 0.05, Number(targetSec) || 0));
    setCurrentTime(clampedSec);
    // v6.20.34: same synchronous play-request marker as togglePlay.
    appendPlaybackLogLine(`[再生] 再生開始要求 (位置 ${clampedSec.toFixed(1)}s, playFromTime)`);
    // v7.0.25: togglePlay と同じ世代トークン（開始の重なり・開始中の
    // 停止で tick チェーンが生き残らないように）。
    const run = playRunGuardRef.current.begin();

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch (_) {}
      sourceNodeRef.current = null;
    }
    stopMainSegmentNodes();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    // v8.1.13: 'interrupted' でも resume し、宣言も置き直す。
    await ensureMainAudioContextRunning('playFromTime');

    const startSourceAt = (offsetSec) => {
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch (_) {}
      }
      const source = audioCtxRef.current.createBufferSource();
      source.buffer = audioData.audioBuffer;
      source.playbackRate.value = playbackRate;
      connectMainAudioSource(audioCtxRef.current, source, audioData.audioBuffer);
      source.start(0, offsetSec);
      sourceNodeRef.current = source;
      scheduleSfxClipsFrom(audioCtxRef.current, offsetSec, playbackRate);
      playStartWallRef.current = performance.now();
      playStartOffsetRef.current = offsetSec;
      lastMetronomeBeatRef.current = null;
    };

    if (getMainSegments(audioData)) {
      // v6.20.27: 区間連結トラックは区間単位でデコードして開始する。
      // v7.0.5: 単一ファイル由来＋予算内なら全体デコード再生を先に試す。
      // v7.0.36: togglePlay と同じ開始順序（区間で即開始→裏デコード
      // →完了時に切替）。この経路の tick にはループ再始動が無いため
      // 方式フラグは持たない。シークとして呼ばれた場合は新しい世代
      // の開始になるので、切替は新しい位置でこの開始自身の裏デコード
      // が行う（旧世代側は世代チェックで見送る）。
      await predecodeSfxWindow(clampedSec);
      if (!playRunGuardRef.current.isCurrent(run)) return;
      const mode = await startMainSmartAt(clampedSec, playbackRate, undefined, run, null);
      if (!mode) return;
    } else {
      await ensureMainAudioDecoded();
      if (!audioData.audioBuffer) return;
      await predecodeSfxWindow(clampedSec);
      if (!playRunGuardRef.current.isCurrent(run)) return;
      startSourceAt(clampedSec);
    }
    // v7.0.25: togglePlay と同じ最終確認（復活防止・巻き込み防止）。
    if (!playRunGuardRef.current.isCurrent(run)) {
      appendPlaybackLogLine('[再生] 再生開始を破棄 (停止または新しい開始が先行)');
      if (!livePlayheadRef.current.live) stopAudioPlayback();
      return;
    }
    setIsPlaying(true);

    const tick = () => {
      // v7.0.25: 失効した世代のチェーンは自滅する（togglePlay と同じ）。
      if (!playRunGuardRef.current.isCurrent(run)) return;
      const elapsed = ((performance.now() - playStartWallRef.current) / 1000) * playbackRate;
      const nextT = playStartOffsetRef.current + elapsed;

      if (metronomeEnabled && bpm > 0) {
        const beatDur = 60 / bpm;
        const beatIndex = Math.floor((nextT - beatOffset) / beatDur);
        if (beatIndex !== lastMetronomeBeatRef.current && nextT >= beatOffset) {
          lastMetronomeBeatRef.current = beatIndex;
          playMetronomeClick(audioCtxRef.current, ((beatIndex % 4) + 4) % 4 === 0);
        }
      }

      if (nextT >= audioData.duration) {
        if (window.vcEnded) window.vcEnded();
        commitPlayhead(0);
        stopAudioPlayback();
        return;
      }
      publishPlayhead(nextT);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [audioData, playbackRate, metronomeEnabled, bpm, beatOffset, stopAudioPlayback, predecodeSfxWindow, ensureMainAudioDecoded, startSegmentedMainAt, startWholeMainAt, stopMainSegmentNodes, startMainSmartAt]);

  // Play an exact time range [startSec..endSec] with optional group-only (solo) filter
  const playRange = useCallback(
    async (startSec, endSec, { soloGroupIds: nextSoloGroups = null, label = '', groupIds = [], sourceTab = 'groups' } = {}) => {
      if (!audioData) return;
      // v6.20.35: same load-settling guard as togglePlay.
      if (!guardPlaybackStart('playRange')) return;
      const clampedStart = Math.max(0, Math.min(audioData.duration - 0.05, Number(startSec) || 0));
      const clampedEnd = Math.max(clampedStart + 0.05, Math.min(audioData.duration, Number(endSec) || audioData.duration));
      const normalizedSolo = Array.isArray(nextSoloGroups) && nextSoloGroups.length > 0 ? [...nextSoloGroups] : null;

      setSoloGroupIds(normalizedSolo);
      setActiveGroupPreview({
        groupIds: Array.isArray(groupIds) ? [...groupIds] : [],
        start: clampedStart,
        end: clampedEnd,
        label: label || `${clampedStart.toFixed(1)}s〜${clampedEnd.toFixed(1)}s`,
        isSolo: Boolean(normalizedSolo),
        sourceTab: sourceTab === 'scenes' ? 'scenes' : 'groups',
      });
      setCurrentTime(clampedStart);
      // v7.0.25: togglePlay と同じ世代トークン（開始の重なり・開始中の
      // 停止で tick チェーンが生き残らないように）。
      const run = playRunGuardRef.current.begin();

      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch (_) {}
        sourceNodeRef.current = null;
      }
      stopMainSegmentNodes();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      // v8.1.13: 'interrupted' でも resume し、宣言も置き直す。
      await ensureMainAudioContextRunning('playRange');
      if (!playRunGuardRef.current.isCurrent(run)) return;

      const startSourceAt = (offsetSec) => {
        if (sourceNodeRef.current) {
          try {
            sourceNodeRef.current.stop();
            sourceNodeRef.current.disconnect();
          } catch (_) {}
        }
        const source = audioCtxRef.current.createBufferSource();
        source.buffer = audioData.audioBuffer;
        source.playbackRate.value = playbackRate;
        connectMainAudioSource(audioCtxRef.current, source, audioData.audioBuffer);
        source.start(0, offsetSec);
        sourceNodeRef.current = source;
        scheduleSfxClipsFrom(audioCtxRef.current, offsetSec, playbackRate, normalizedSolo);
        playStartWallRef.current = performance.now();
        playStartOffsetRef.current = offsetSec;
        lastMetronomeBeatRef.current = null;
      };

      let wholeMode = false;
      if (getMainSegments(audioData)) {
        // v6.20.27: 区間連結トラックは区間単位でデコードして開始する。
        // v7.0.5: 単一ファイル由来＋予算内なら全体デコード再生を先に試す。
        // v7.0.36: togglePlay と同じ開始順序（区間で即開始→裏デコード
        // →完了時に切替、wholeMode は切替時に全体側へ倒れる）。
        await predecodeSfxWindow(clampedStart, normalizedSolo);
        if (!playRunGuardRef.current.isCurrent(run)) return;
        const mode = await startMainSmartAt(clampedStart, playbackRate, normalizedSolo, run, () => {
          wholeMode = true;
        });
        if (!mode) return;
        wholeMode = mode === 'whole';
      } else {
        await ensureMainAudioDecoded();
        if (!audioData.audioBuffer) return;
        await predecodeSfxWindow(clampedStart, normalizedSolo);
        if (!playRunGuardRef.current.isCurrent(run)) return;
        startSourceAt(clampedStart);
      }
      // v7.0.25: togglePlay と同じ最終確認（復活防止・巻き込み防止）。
      if (!playRunGuardRef.current.isCurrent(run)) {
        appendPlaybackLogLine('[再生] 再生開始を破棄 (停止または新しい開始が先行)');
        if (!livePlayheadRef.current.live) stopAudioPlayback();
        return;
      }
      setIsPlaying(true);

      const tick = () => {
        // v7.0.25: 失効した世代のチェーンは自滅する（togglePlay と同じ）。
        if (!playRunGuardRef.current.isCurrent(run)) return;
        const elapsed = ((performance.now() - playStartWallRef.current) / 1000) * playbackRate;
        const nextT = playStartOffsetRef.current + elapsed;

        if (metronomeEnabled && bpm > 0) {
          const beatDur = 60 / bpm;
          const beatIndex = Math.floor((nextT - beatOffset) / beatDur);
          if (beatIndex !== lastMetronomeBeatRef.current && nextT >= beatOffset) {
            lastMetronomeBeatRef.current = beatIndex;
            playMetronomeClick(audioCtxRef.current, ((beatIndex % 4) + 4) % 4 === 0);
          }
        }

        if (nextT >= clampedEnd) {
          if (loopClipEnabled) {
            commitPlayhead(clampedStart);
            // v7.0.26: same synchronous clock rebase as togglePlay's
            // loop branch — without it, a decode-pending restart
            // re-fires every tick and stacks main sources (see the
            // loopRange branch for the full note).
            playStartWallRef.current = performance.now();
            playStartOffsetRef.current = clampedStart;
            // v7.0.36: togglePlay のループ再始動と同じ（全体バッファ
            // 保持済みなら全体から再始動）。
            const restart = wholeMode || audioData._wholeTrackBuffer
              ? startWholeMainAt(clampedStart, playbackRate, normalizedSolo, run)
              : getMainSegments(audioData)
                ? startSegmentedMainAt(clampedStart, playbackRate, normalizedSolo, run)
                : null;
            if (restart) {
              void restart.then(
                (ok) => {
                  if (!ok && playRunGuardRef.current.isCurrent(run)) stopAudioPlayback();
                },
                () => {
                  if (playRunGuardRef.current.isCurrent(run)) stopAudioPlayback();
                }
              );
            } else {
              startSourceAt(clampedStart);
            }
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          commitPlayhead(clampedEnd);
          stopAudioPlayback();
          return;
        }
        publishPlayhead(nextT);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [audioData, playbackRate, metronomeEnabled, bpm, beatOffset, loopClipEnabled, scheduleSfxClipsFrom, stopAudioPlayback, predecodeSfxWindow, ensureMainAudioDecoded, startSegmentedMainAt, startWholeMainAt, stopMainSegmentNodes, startMainSmartAt]
  );

    // Update playbackRate live if changed while playing
  useEffect(() => {
    if (isPlaying && (sourceNodeRef.current || mainSegNodesRef.current.length > 0)) {
      stopAudioPlayback();
    }
  }, [playbackRate]);

  // Render Stage Preview (+ Fullscreen Production Check Canvas)
  // v6.16.0: 描画本体を関数化。再生中は publishPlayhead から毎フレーム直接呼ばれる
  const renderPreviewAt = (currentTime) => {
    const audioLevel = isPlaying ? getAudioEnergyAtTime(audioData, currentTime) : getAudioEnergyAtTime(audioData, currentTime) * 0.65;
    let vocalAudioLevel = null;
    if (recordedVocal?.audioBuffer) {
      const vStart = (Number(recordedVocal.startOffsetSec) || 0) + (Number(vocalMixConfig?.latencyMs) || 0) / 1000;
      const vRel = currentTime - vStart;
      if (vRel >= 0 && vRel < recordedVocal.audioBuffer.duration) {
        const sr = recordedVocal.audioBuffer.sampleRate || 48000;
        const ch0 = recordedVocal.audioBuffer.getChannelData(0);
        const center = Math.floor(vRel * sr);
        const win = Math.min(1024, ch0.length);
        const s0 = Math.max(0, Math.min(ch0.length - win, center - Math.floor(win / 2)));
        let sumSq = 0;
        for (let k = 0; k < win; k++) {
          const v = ch0[s0 + k];
          sumSq += v * v;
        }
        vocalAudioLevel = Math.min(1, Math.sqrt(sumSq / Math.max(1, win)) * 3.8);
      } else {
        vocalAudioLevel = 0;
      }
    }
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      const drawT0 = performance.now();
      renderStageFrame({
        ctx,
        width: canvas.width || STAGE_WIDTH, // v6.17.2: 表示サイズに合わせた描画解像度
        height: canvas.height || STAGE_HEIGHT,
        // v6.18.8: プレビューの影（書き出し・全画面チェックは常に本番どおり）
        // v6.18.12: 再生中に重いときだけ自動で「軽量」へ（停止で本番どおりに戻る）
        shadowQuality: resolvePreviewShadow(isPlaying),
        currentTime,
        clips,
        deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        selectedClipId,
        snapGuides,
        showSafeZone,
        bgConfig,
        audioLevel,
        vocalAudioLevel,
        bpm, // v8.1.6: beatMod 用
        beatOffset, // v8.1.6: beatMod 用
        effectSets, // v8.1.7: エフェクトセット
        isExport: false,
      });
      window.vcScene = {clips,deckMap,mutedLanes,soloLanes,soloGroupIds,bgConfig,audioData,recordedVocal,vocalMixConfig,duration:Number(audioData?.duration)||0};
      window.vcTime = () => livePlayheadRef.current.live ? livePlayheadRef.current.t : currentTime;
      window.vcStageRender = (ctx,width,height,shadow) => {
        const t = window.vcTime();
        renderStageFrame({
          ctx,width,height,currentTime:t,clips,deckMap,mutedLanes,soloLanes,soloGroupIds,
          selectedClipId:null,snapGuides:null,showSafeZone:false,bgConfig,
          audioLevel:getAudioEnergyAtTime(audioData, t) * (isPlaying ? 1 : 0.65),vocalAudioLevel,isExport:true,
          shadowQuality:shadow || resolvePreviewShadow(isPlaying)
        });
      };
      reportPreviewFrameMs(currentTime, performance.now() - drawT0, isPlaying);
    }
    if (fullscreenOpen && fullscreenCanvasRef.current) {
      const fsCtx = fullscreenCanvasRef.current.getContext('2d');
      renderStageFrame({
        ctx: fsCtx,
        width: STAGE_WIDTH,
        height: STAGE_HEIGHT,
        currentTime,
        clips,
        deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds,
        selectedClipId: null,
        snapGuides: null,
        showSafeZone,
        bgConfig,
        audioLevel,
        bpm, // v8.1.6: beatMod 用
        beatOffset, // v8.1.6: beatMod 用
        effectSets, // v8.1.7: エフェクトセット
        isExport: true,
      });
    }
  };
  renderPreviewAtRef.current = renderPreviewAt;
  const previewDepsRef = useRef(null);
  useEffect(() => {
    const lp = livePlayheadRef.current;
    const deps = [clips, deckMap, mutedLanes, soloLanes, soloGroupIds, selectedClipId, snapGuides, showSafeZone, bgConfig, isPlaying, audioData, fullscreenOpen, previewSize.w, previewSize.h, previewPrefs.shadow, stageSize];
    const prev = previewDepsRef.current;
    previewDepsRef.current = deps;
    // 再生中に時刻だけが変わった場合は、再生ループ側で描画済みなので描き直さない
    if (isPlaying && lp.live && prev && prev.length === deps.length && prev.every((v, i) => v === deps[i])) return;
    const tEff = isPlaying && lp.live ? lp.t : currentTime;
    // v7.0.9: lazily-restored videos visible at the playhead (or on
    // the selected clip) start extracting now; the render below
    // draws nothing for them until the extraction lands and
    // refreshes the deck (see ensureVideoFramesAndRefresh).
    for (const clip of clips) {
      if (!clip) continue;
      const atPlayhead = clip.startTime <= tEff && tEff < clip.endTime;
      if (!atPlayhead && clip.id !== selectedClipId) continue;
      ensureVideoFramesAndRefresh(deckMap[clip.assetId]);
      if (Array.isArray(clip.assetSwaps)) {
        for (const swap of clip.assetSwaps) ensureVideoFramesAndRefresh(deckMap[swap?.assetId]);
      }
    }
    renderPreviewAt(tEff);
  }, [currentTime, clips, deckMap, mutedLanes, soloLanes, soloGroupIds, selectedClipId, snapGuides, showSafeZone, bgConfig, isPlaying, audioData, fullscreenOpen, previewSize.w, previewSize.h, previewPrefs.shadow, stageSize, ensureVideoFramesAndRefresh]);

  const handleCloseFullscreen = useCallback(() => {
    setFullscreenOpen(false);
    setFullscreenHudVisible(true);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (_) {}
  }, []);

  // v7.0.40: プレイヤーの再生開始。ダイアログのタップが iOS の音声
  // アンロック (AudioContext の生成・resume) を兼ねる。読み込み中
  // 再生ガード (v6.20.35) の「安定」定義は、このフローでは再生可能
  // 判定 (ホライズン: 正規化完了 + 開始区間デコード可能 + t=0 が
  // 描ける) に置き換わるため、開始時にブロックを解除する。
  const startPlayerPlayback = useCallback(() => {
    setPlayerPromptOpen(false);
    playerStartedRef.current = true;
    setPlayerStarted(true);
    cancelPlaybackBlock();
    setFullscreenOpen(true);
    if (!isPlaying) {
      void togglePlay();
    }
  }, [isPlaying, togglePlay, cancelPlaybackBlock]);

  const dismissPlayerPrompt = useCallback(() => {
    playerPromptDismissedRef.current = true;
    setPlayerPromptOpen(false);
  }, []);

  // v7.0.40: プレイヤー画面を閉じた後に戻ってくるための再表示。
  const reopenPlayerScreen = useCallback(() => {
    setFullscreenOpen(true);
    if (!isPlaying) {
      void togglePlay();
    }
  }, [isPlaying, togglePlay]);

  const handleToggleBrowserFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      } else {
        const el = fullscreenContainerRef.current || document.documentElement;
        if (el?.requestFullscreen) {
          await el.requestFullscreen();
        }
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!fullscreenOpen) return;
    const onKey = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCloseFullscreen();
      } else if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const nowT = livePlayheadRef.current.live ? livePlayheadRef.current.t : currentTime; // v6.18.9: 再生中は最新の位置
        const nextT = Math.max(0, nowT - 1);
        if (isPlaying) playFromTime(nextT);
        else setCurrentTime(nextT);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const maxD = Math.max(0, (audioData?.duration || 0) - 0.05);
        const nowT = livePlayheadRef.current.live ? livePlayheadRef.current.t : currentTime;
        const nextT = Math.min(maxD, nowT + 1);
        if (isPlaying) playFromTime(nextT);
        else setCurrentTime(nextT);
      } else if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setVocalCancelEnabled((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenOpen, handleCloseFullscreen, togglePlay, isPlaying, currentTime, audioData?.duration, playFromTime]);

  // Tap Tempo
  const handleTapTempo = () => {
    const now = performance.now();
    const taps = tapTimesRef.current.filter((t) => now - t < 2500);
    taps.push(now);
    tapTimesRef.current = taps;

    if (taps.length >= 2) {
      const intervals = [];
      for (let i = 1; i < taps.length; i++) {
        intervals.push(taps[i] - taps[i - 1]);
      }
      const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const calcBpm = Math.round(60000 / Math.max(200, avgMs));
      setBpm(Math.max(40, Math.min(300, calcBpm)));
    }
  };

  const handleMediaUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const prevAudio = audioData ? { name: audioData.name, duration: audioData.duration } : null; // v6.18.1
    stopAudioPlayback();
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.15,
      fileName: file.name,
      step: '音源ファイルを読み込み中...',
      detail: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
      startedAt,
    });
    setProjectNotice({ type: 'info', text: `音源を読み込み中: ${file.name}` });
    try {
      // v8.0.0: MIDI ファイルはメイン音源として取り込む。パースして
      // 曲モデルで登録し、PCM は初回再生・書き出し時にベイクする。
      // プロジェクトの BPM は MIDI の初期テンポを既定にする。
      if (isMidiFileName(file.name) || String(file.type || '').toLowerCase() === 'audio/midi') {
        const midiBuf = await file.arrayBuffer();
        let song;
        try {
          song = parseMidiSong(midiBuf.slice(0), file.name);
        } catch (midiErr) {
          setProjectNotice({ type: 'error', text: `MIDI読込エラー: ${midiErr.message}` });
          return;
        }
        const ad = createMidiMainAudioData({
          file,
          name: file.name,
          bytes: new Uint8Array(midiBuf),
          song,
          settings: null,
        });
        setAudioData(ad);
        const tempo = Math.round(Number(ad.initialTempo) || 120);
        if (tempo >= 40 && tempo <= 300) setBpm(tempo);
        setBeatOffset(0);
        setCurrentTime(0);
        setAutoSaveBanner(null);
        autoSaveReadyRef.current = true;
        midiBakeCacheHolderRef.current = null;
        syncMidiMirrorAsset(ad);
        // ベイクを先行開始する (失敗しても再生・書き出し時に再試行)。
        void ensureMainAudioBuffer(ad).catch(() => {});
        // v8.1.1: 音源バンクが端末未登録なら、初回導線として登録を案内する
        // (サーバーに音源がある環境では自動取得されるため必須ではない)。
        const bankStatus = await getMidiBankStatus().catch(() => null);
        setProjectNotice({
          type: 'success',
          text:
            `MIDI読込完了: ${song.title || file.name} (${ad.duration.toFixed(1)}s / ノート ${song.notes.length} 件)。パッドの「${song.title || 'MIDIステージ'}」をタップするとステージを配置できます` +
            (bankStatus && !bankStatus.registered
              ? '。音源バンクは未登録です。設定の「MIDI音源バンク」から .sf2 ファイルを登録すると確実に再生できます'
              : ''),
        });
        return;
      }
      // v6.20.27: 長尺MP3は全体をデコードせず、フレーム境界で区間に
      // 分割して遅延登録する（41分音源の一括デコードが再生開始時の
      // 落ちの原因だったため、読み込み時点から区間化しておく）。
      const autoSeg = await buildAutoSegmentsFromFile(file);
      if (autoSeg) {
        setLoadState((s) => ({
          ...s,
          progress: 0.8,
          step: '音源を区間に分割しました（デコードは再生時に区間ごと）',
          detail: `${autoSeg.totalDuration.toFixed(1)}秒 / ${autoSeg.segments.length}区間`,
        }));
        await new Promise((r) => setTimeout(r, 0));
        setAudioData(
          createSegmentedMainAudioData({
            segments: autoSeg.segments,
            name: file.name,
            provenance: autoSeg.provenance,
          })
        );
        setCurrentTime(0);
        setAutoSaveBanner(null);
        autoSaveReadyRef.current = true;
        const overClips = prevAudio ? clips.filter((c) => c.endTime > autoSeg.totalDuration + 0.01).length : 0;
        const diff = prevAudio ? autoSeg.totalDuration - prevAudio.duration : 0;
        if (prevAudio && (Math.abs(diff) > 0.15 || overClips > 0)) {
          setProjectNotice({
            type: 'error',
            text:
              `音源を差し替えました: ${file.name}（${autoSeg.totalDuration.toFixed(2)}s／元の音源より ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}s）。` +
              (overClips > 0 ? `曲の長さを超えるクリップが ${overClips} 個あります。` : '') +
              '配置はそのままなので、タイミングを確認してください。',
          });
        } else {
          setProjectNotice({
            type: 'success',
            text: `音源読込完了: ${file.name} (${autoSeg.totalDuration.toFixed(1)}s / ${autoSeg.segments.length}区間に分割)`,
          });
        }
        return;
      }
      const arrayBuf = await file.arrayBuffer();
      setLoadState((s) => ({ ...s, progress: 0.45, step: '音声データをデコード中...' }));
      await new Promise((r) => setTimeout(r, 0));
      const ctx = new AudioContext({sampleRate:48000});
      const decoded = await ctx.decodeAudioData(arrayBuf);
      await ctx.close().catch(() => {});

      setLoadState((s) => ({ ...s, progress: 0.80, step: '音声波形を生成中...', detail: `${decoded.duration.toFixed(1)}秒` }));
      await new Promise((r) => setTimeout(r, 0));
      const peaks = extractPeaks(decoded, peakSamplesForDuration(decoded.duration));
      setAudioData({
        audioBuffer: decoded,
        peaks,
        duration: decoded.duration,
        file,
        name: file.name,
      });
      setCurrentTime(0);
      setAutoSaveBanner(null);
      autoSaveReadyRef.current = true;
      // v6.18.1: 差し替えだった場合は、長さの違いとはみ出したクリップ数を知らせる
      const overClips = prevAudio ? clips.filter((c) => c.endTime > decoded.duration + 0.01).length : 0;
      const diff = prevAudio ? decoded.duration - prevAudio.duration : 0;
      if (prevAudio && (Math.abs(diff) > 0.15 || overClips > 0)) {
        setProjectNotice({
          type: 'error',
          text: `音源を差し替えました: ${file.name}（${decoded.duration.toFixed(2)}s／元の音源より ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}s）。` +
            (overClips > 0 ? `曲の長さを超えるクリップが ${overClips} 個あります。` : '') +
            '配置はそのままなので、タイミングを確認してください。',
        });
      } else {
        setProjectNotice({ type: 'success', text: `音源読込完了: ${file.name} (${decoded.duration.toFixed(1)}s)` });
      }
    } catch (err) {
      setProjectNotice({ type: 'error', text: `音源デコードエラー: ${err.message}` });
      alert('音声または動画のデコードに失敗しました。別のファイルをお試しください。');
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      e.target.value = '';
    }
  };

  // v6.20.27: 連結モーダルからファイルを追加し、末尾に区間を足す。
  // 追加ファイルが長尺MP3なら自動で区間分割、それ以外はそのファイル
  // だけを従来通りデコードして1区間にする。既存区間のオブジェクトは
  // そのまま再利用する（デコード済みバッファや保存用キーを引き継ぐ）。
  const handleAppendAudioFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !audioData) return;
    // v8.0.0: MIDI は連結 (末尾追加) に対応しない。メイン差し替えで使う。
    if (isMidiFileName(file.name)) {
      setProjectNotice({ type: 'error', text: 'MIDIファイルは連結できません。メイン音源の差し替えで読み込んでください' });
      return;
    }
    stopAudioPlayback();
    let addedSegs = null;
    const autoSeg = await buildAutoSegmentsFromFile(file);
    if (autoSeg) {
      addedSegs = autoSeg.segments;
    } else {
      try {
        const arrayBuf = await file.arrayBuffer();
        const ctx = new AudioContext({sampleRate:48000});
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        await ctx.close().catch(() => {});
        const seg = createMainSegment({ name: file.name, file, duration: decoded.duration });
        seg.audioBuffer = decoded;
        seg.peaks = extractPeaks(decoded, Math.max(64, Math.ceil(decoded.duration * 4)));
        addedSegs = [seg];
      } catch (err) {
        setProjectNotice({ type: 'error', text: `追加音源のデコードに失敗しました: ${err.message}` });
        return;
      }
    }
    const existing = getMainSegments(audioData);
    const baseSegs = existing || [
      {
        name: audioData.name,
        file: audioData.file || null,
        entryRef: audioData.entryRef || null,
        duration: audioData.duration,
        audioBuffer: audioData.audioBuffer || null,
        peaks: audioData.peaks || null,
        _decodePromise: null,
        _decodeError: null,
      },
    ];
    const nextAudio = createSegmentedMainAudioData({
      segments: [...baseSegs, ...addedSegs],
      name: audioData.name,
      previousNames: audioData.previousNames,
    });
    refreshMainAudioPeaks(nextAudio);
    carryPersistedKey(audioData, nextAudio);
    setAudioData(nextAudio);
    setProjectNotice({
      type: 'success',
      text: `音源を追加しました: ${file.name}（合計 ${nextAudio.mainSegments.length}区間 / ${nextAudio.duration.toFixed(1)}s）`,
    });
  };

  // v6.20.27: 連結から区間を1つ削除する（最低1区間は残す）。
  const handleRemoveAudioSegment = (index) => {
    if (!audioData) return;
    const segs = getMainSegments(audioData);
    if (!segs || segs.length <= 1) return;
    stopAudioPlayback();
    const nextAudio = createSegmentedMainAudioData({
      segments: segs.filter((_, i) => i !== index),
      name: audioData.name,
      previousNames: audioData.previousNames,
    });
    refreshMainAudioPeaks(nextAudio);
    carryPersistedKey(audioData, nextAudio);
    setAudioData(nextAudio);
    if (currentTime > nextAudio.duration) setCurrentTime(0);
    setProjectNotice({
      type: 'success',
      text: `区間を削除しました（残り ${nextAudio.mainSegments.length}区間 / ${nextAudio.duration.toFixed(1)}s）`,
    });
  };

  const handleImagesUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.1,
      fileName: `${files.length}枚の画像ファイル`,
      step: `画像を読み込み中 (0/${files.length})...`,
      detail: '',
      startedAt,
    });
    try {
      const processed = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setLoadState((s) => ({
          ...s,
          progress: (i + 0.5) / files.length,
          step: `画像を読み込み中 (${i + 1}/${files.length})...`,
          detail: f.name,
        }));
        await new Promise((r) => setTimeout(r, 0));
        processed.push(await downsampleImageFile(f, 1280));
      }
      setDeck((prev) => [...prev, ...processed]);
      setProjectNotice({ type: 'success', text: `画像 ${processed.length} 枚をデッキに追加しました` });
    } catch (err) {
      setProjectNotice({ type: 'error', text: `画像読込エラー: ${err.message}` });
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      e.target.value = '';
    }
  };

  const handleShortVideosUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.08,
      fileName: `${files.length}件の動画クリップ`,
      step: `ショート動画(最大${MAX_SHORT_MEDIA_SEC}秒)を展開中...`,
      detail: '',
      startedAt,
    });
    try {
      const processed = [];
      let trimmedCount = 0;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setLoadState((s) => ({
          ...s,
          progress: (i + 0.1) / files.length,
          step: `動画フレーム抽出中 (${i + 1}/${files.length})...`,
          detail: f.name,
        }));
        const item = await createVideoClipAsset(f, {
          maxSec: MAX_SHORT_MEDIA_SEC,
          fps: 15,
          maxDim: 640,
          onProgress: (p) => {
            setLoadState((s) => ({
              ...s,
              progress: (i + p) / files.length,
            }));
          },
        });
        if (item.wasTrimmed) trimmedCount++;
        processed.push(item);
      }
      setDeck((prev) => [...prev, ...processed]);
      const trimNote = trimmedCount > 0 ? `（${trimmedCount}件は先頭${MAX_SHORT_MEDIA_SEC}秒に自動トリム）` : '';
      setProjectNotice({
        type: 'success',
        text: `ショート動画 ${processed.length} 本をデッキに追加しました${trimNote}`,
      });
    } catch (err) {
      setProjectNotice({ type: 'error', text: `動画クリップ読込エラー: ${err.message}` });
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      e.target.value = '';
    }
  };

  const handleShortAudiosUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.15,
      fileName: `${files.length}件のSE音声`,
      step: `ショート音声・SE(最大${MAX_SHORT_MEDIA_SEC}秒)をデコード中...`,
      detail: '',
      startedAt,
    });
    try {
      const processed = [];
      let trimmedCount = 0;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setLoadState((s) => ({
          ...s,
          progress: (i + 0.5) / files.length,
          step: `SE音声デコード中 (${i + 1}/${files.length})...`,
          detail: f.name,
        }));
        const item = await createAudioClipAsset(f, { maxSec: MAX_SHORT_MEDIA_SEC });
        if (item.wasTrimmed) trimmedCount++;
        processed.push(item);
      }
      setDeck((prev) => [...prev, ...processed]);
      const trimNote = trimmedCount > 0 ? `（${trimmedCount}件は先頭${MAX_SHORT_MEDIA_SEC}秒に自動トリム）` : '';
      setProjectNotice({
        type: 'success',
        text: `SE音声 ${processed.length} 点をデッキに追加しました${trimNote}`,
      });
    } catch (err) {
      setProjectNotice({ type: 'error', text: `SE音声読込エラー: ${err.message}` });
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      e.target.value = '';
    }
  };




  // v6.18.1: 歌詞・字幕ファイル（LRC / SRT / VTT / TXT）をテロップとして配置する
  const handleLyricsFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !audioData) return;
    try {
      const text = await file.text();
      const secondsPerLine = (60 / Math.max(40, bpm)) * 8; // タイムなしテキストは1行=2小節
      const startAt = quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled);
      const { format, rows } = parseLyricsText(text, file.name, { startAt, secondsPerLine });
      const dur = audioData.duration;
      const usable = rows
        .map((r) => ({ ...r, end: Math.min(dur, r.end) }))
        .filter((r) => r.start < dur - 0.05 && r.end - r.start > 0.05);
      if (usable.length === 0) {
        setProjectNotice({ type: 'error', text: `歌詞・字幕を読み取れませんでした: ${file.name}` });
        return;
      }
      const stamp = Date.now().toString(36);
      const groupId = `grp-lyrics-${stamp}`;
      const assets = [];
      const newClips = usable.map((r, i) => {
        const asset = createTextCardAsset({
          id: `txt-lyr-${stamp}-${i}`,
          text: r.text,
          style: 'neon',
          fontSize: 44,
          color: '#ffffff',
          accentColor: '#f43f5e',
        });
        assets.push(asset);
        return {
          id: `lyr-${stamp}-${i}`,
          assetId: asset.id,
          groupId,
          lane: 2,
          zIndex: 401,
          startTime: Math.round(r.start * 1000) / 1000,
          endTime: Math.round(r.end * 1000) / 1000,
          fitMode: 'contain',
          transitionIn: 'fade',
          transitionDuration: 0.12,
          fadeOutDuration: 0.1,
          blendMode: 'source-over',
          textStyle: { ...asset.textStyle },
          textAnim: 'none',
          animSpeed: 1,
          x: 0,
          y: 470,
          scale: 1,
          rotation: 0,
          opacity: 1,
          flipX: false,
          flipY: false,
          filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
          audioReactive: { zoom: 0, glow: 0 },
          keyframes: [],
        };
      });
      setDeck((prev) => [...prev, ...assets]);
      setGroupNames((prev) => ({ ...prev, [groupId]: `歌詞（${file.name.replace(/\.[^.]+$/, '')}）` }));
      commitClips((prev) => [...prev, ...newClips]);
      const fmtLabel = { lrc: 'LRC', srt: 'SRT', vtt: 'WebVTT', text: 'テキスト（1行=2小節）' }[format] || format;
      setProjectNotice({
        type: 'success',
        text: `歌詞 ${newClips.length} 行をL3に配置しました（${fmtLabel}）。グループ「歌詞（${file.name}）」にまとめてあります`,
      });
    } catch (err) {
      setProjectNotice({ type: 'error', text: `歌詞・字幕の読込エラー: ${err.message}` });
    }
  };

  // v6.18.2: 音源の名前を変更する（拡張子は保ち、旧名は previousNames に残してパッチ照合に使う）
  const splitAudioExt = (name) => {
    const m = /^(.*?)(\.(?:mp3|m4a|aac|wav|wave|ogg|oga|opus|flac|aif|aiff|webm|mp4|mov|m4v))$/i.exec(String(name || ''));
    return m ? { base: m[1], ext: m[2] } : { base: String(name || ''), ext: '' };
  };
  const openAudioRename = () => {
    setLoadMenuOpen(false);
    if (!audioData) return;
    setAudioRenameDraft(splitAudioExt(audioData.name).base);
  };
  const handleRenameAudio = (rawBase) => {
    if (!audioData) return false;
    const base = String(rawBase || '').replace(/[\\/:*?"<>|]/g, '').trim();
    if (!base) return false;
    const { ext } = splitAudioExt(audioData.name);
    const nextName = `${base}${ext}`;
    if (nextName === audioData.name) return true;
    const prevNames = Array.isArray(audioData.previousNames) ? audioData.previousNames : [];
    const nextAudio = {
      ...audioData,
      name: nextName,
      previousNames: Array.from(new Set([...prevNames, audioData.name].filter(Boolean))).slice(-10),
    };
    carryPersistedKey(audioData, nextAudio); // 自動保存で音源データを保存し直さない
    setAudioData(nextAudio);
    if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
    setProjectNotice({ type: 'success', text: `音源の名前を「${nextName}」に変更しました（前の名前で作った差分パッチもそのまま使えます）` });
    return true;
  };

  // v6.18.1: 音源の差し替えは、すでに音源があるときだけ注意を挟む
  const requestAudioReplace = () => {
    setLoadMenuOpen(false);
    if (audioData) {
      stopAudioPlayback();
      setAudioReplaceWarnOpen(true);
    } else {
      audioFileInputRef.current?.click();
    }
  };

  // v6.18.0: 素材追加画面から、名前を付けた素材をまとめて追加する
  // items: [{ file, kind: 'image' | 'video' | 'audio', name }]
  const handleAddStagedAssets = async (items, { groupId = '', newGroupName = '', onProgress = null } = {}) => {
    const list = Array.isArray(items) ? items : [];
    const processed = [];
    const errors = [];
    const failedIndexes = [];
    let trimmed = 0;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const name = String(it.name || '').trim() || String(it.file?.name || '素材').replace(/\.[^.]+$/, '');
      onProgress?.(i, list.length, name);
      await new Promise((r) => setTimeout(r, 0));
      try {
        let item;
        if (it.kind === 'image') {
          item = { ...(await downsampleImageFile(it.file, 1280)), name };
        } else if (it.kind === 'video') {
          // 既存の「+動」と同じ条件で取り込む
          item = await createVideoClipAsset(it.file, {
            name,
            maxSec: MAX_SHORT_MEDIA_SEC,
            fps: 15,
            maxDim: 640,
            onProgress: (p) => onProgress?.(i + p, list.length, name),
          });
          item = { ...item, name };
        } else if (it.kind === 'audio') {
          item = { ...(await createAudioClipAsset(it.file, { name, maxSec: MAX_SHORT_MEDIA_SEC })), name };
        } else if (it.kind === 'midi') {
          // v8.0.0: MIDI ステージ素材として追加する (パースできなければエラー)。
          const midiBuf = await it.file.arrayBuffer();
          const song = parseMidiSong(midiBuf.slice(0), it.file.name);
          item = createMidiStageAsset({
            id: `midi-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            bytes: new Uint8Array(midiBuf),
            song,
            settings: null,
          });
        } else {
          throw new Error('対応していない形式です');
        }
        if (item.wasTrimmed) trimmed++;
        processed.push(item);
      } catch (err) {
        errors.push(`${it.file?.name || name}（${err.message}）`);
        failedIndexes.push(i);
      }
    }
    onProgress?.(list.length, list.length, '');
    if (processed.length > 0) {
      setDeck((prev) => [...prev, ...processed]);
      const ids = processed.map((p) => p.id);
      if (newGroupName) {
        handleCreateAssetGroup(newGroupName, ids);
      } else if (groupId) {
        setAssetGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, assetIds: Array.from(new Set([...(g.assetIds || []), ...ids])) } : g))
        );
      }
      if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
      setProjectNotice({ type: 'success', text: `素材 ${processed.length} 点を追加しました` });
    }
    return { added: processed.length, trimmed, errors, failedIndexes };
  };

  const handleCreateTextAsset = (textOpts) => {
    const asset = createTextCardAsset(textOpts);
    setDeck((prev) => [...prev, asset]);
    setProjectNotice({ type: 'success', text: `テキストカード「${asset.name}」をパッドに登録しました` });
    return asset;
  };

  const handleAddTextClipToTimeline = ({ textStyle, effectSet = '', textAnim = 'none', animSpeed = 1 }) => {
    if (!audioData) return;
    const targetLane = lockedLanes[activeLane] ? 2 : activeLane;
    if (lockedLanes[targetLane]) {
      setProjectNotice({ type: 'error', text: '配置先レーンがロックされています' });
      return;
    }

    const asset = createTextCardAsset({ ...textStyle, effectSet, effectSets });
    setDeck((prev) => [...prev, asset]);

    const snapped = quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled);
    const beatDur = 60 / Math.max(40, bpm);
    const newId = `txtclip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const newClip = {
      id: newId,
      assetId: asset.id,
      lane: targetLane,
      zIndex: 310,
      startTime: snapped,
      endTime: Math.min(audioData.duration, snapped + beatDur * 2),
      fitMode: 'contain',
      transitionIn: textAnim === 'none' ? 'zoomIn' : 'cut',
      transitionDuration: 0.14,
      fadeOutDuration: 0,
      blendMode: 'source-over',
      textStyle: { ...asset.textStyle },
      ...(effectSet ? { effectSet } : {}),
      textAnim,
      animSpeed,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
      audioReactive: { zoom: 0, glow: 0 },
      keyframes: [],
    };

    commitClips((prev) => [...prev, newClip]);
    setSelectedClipId(newId);
    setProjectNotice({
      type: 'success',
      text: `${LANE_NAMES[targetLane]} に文字「${asset.textStyle.text.split(/\r?\n/)[0]}」を配置しました`,
    });
  };

  const handleAddShapeClipToTimeline = ({ shapeStyle, transform = {} }) => {
    if (!audioData) return;
    const targetLane = lockedLanes[activeLane] ? 3 : activeLane;
    if (lockedLanes[targetLane]) {
      setProjectNotice({ type: 'error', text: '配置先レーンがロックされています' });
      return;
    }

    const norm = normalizeShapeStyle(shapeStyle);
    const snapped = quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled);
    const beatDur = 60 / Math.max(40, bpm);
    const newId = `shpclip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isPatternBg = ['stripe', 'checker', 'halftone', 'burst'].includes(norm.type);

    const newClip = {
      id: newId,
      assetId: `shape-only-${newId}`,
      lane: targetLane,
      zIndex:
        transform.zIndex !== undefined && transform.zIndex !== null && !Number.isNaN(Number(transform.zIndex))
          ? Math.max(-999, Math.min(9999, Math.round(Number(transform.zIndex))))
          : isPatternBg
          ? 20
          : 220,
      startTime: snapped,
      endTime: Math.min(audioData.duration, snapped + beatDur * 4),
      fitMode: 'contain',
      transitionIn: 'zoomIn',
      transitionDuration: 0.16,
      fadeOutDuration: 0.08,
      blendMode: 'source-over',
      shapeStyle: norm,
      x: Number(transform.x) || 0,
      y: Number(transform.y) || 0,
      scale: 1,
      rotation: 0,
      skewX: Math.max(-75, Math.min(75, Number(transform.skewX) || 0)),
      skewY: Math.max(-75, Math.min(75, Number(transform.skewY) || 0)),
      opacity: transform.opacity !== undefined ? Math.max(0, Math.min(1, Number(transform.opacity))) : 1,
      flipX: false,
      flipY: false,
      filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, rgbSplit: 0, glitch: 0 },
      audioReactive: { zoom: 0.15, glow: 0.2, glitch: 0, shake: 0 },
      keyframes: [],
    };

    commitClips((prev) => [...prev, newClip]);
    setSelectedClipId(newId);
    setProjectNotice({
      type: 'success',
      text: `${LANE_NAMES[targetLane]} に図形クリップ（${norm.type}）を配置しました`,
    });
  };


  const handleDuplicateDeckAsset = async (assetId) => {
    const src = deckMap[assetId];
    if (!src) return;
    // v7.0.9: a lazily-restored video has no thumbnail canvas to copy
    // until its frames are extracted — extract first (the result is
    // written back onto this same object), then copy as usual. On
    // extraction failure src.canvas stays null and the duplicate
    // quietly no-ops below, exactly as a canvas-less asset did.
    if (isVideoFramesPending(src)) await ensureVideoFrames(src, { retry: 'user' });
    // v6.20.10: lazy audio assets retain no card canvas (see
    // createLazyAudioClipAsset in audio.js); regenerate the card
    // transiently so duplicating an SE asset keeps working.
    const srcCanvas = getDeckItemCanvas(src) || (src.isAudio ? renderAudioCardCanvas(src.name, src.duration, src.peaks || []) : null);
    if (!srcCanvas) return;
    const copyCanvas = document.createElement('canvas');
    copyCanvas.width = srcCanvas.width;
    copyCanvas.height = srcCanvas.height;
    copyCanvas.getContext('2d').drawImage(srcCanvas, 0, 0);
    copyCanvasSource(srcCanvas, copyCanvas); // v8.1.12: 元の画像も引き継ぐ（保存・入れ直しに使う）
    const copyItem = {
      id: `copy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${src.name}_copy`,
      canvas: copyCanvas,
      thumbUrl: src.thumbUrl,
    };
    setDeck((prev) => [...prev, copyItem]);
  };

  const handleRenameDeckAsset = (assetId, nextName) => {
    setDeck((prev) =>
      prev.map((item) => (item.id === assetId ? { ...item, name: String(nextName) } : item))
    );
  };

  const handleDeleteDeckAsset = (assetId) => {
    if (deck.length <= 1) return;
    setDeck((prev) => prev.filter((item) => item.id !== assetId));
  };

  const handleDeleteUnusedAssets = () => {
    // v8.1.12: 表情の差分・自動まばたき・自動口パクだけが使う絵も「使用中」
    const usedIds = collectTimelineAssetIds(clips);
    // v6.20.38: サムネイル作成（静止画）だけが使う素材を「未使用」と
    // して消さない。背景・画像レイヤー・コマ枠の中画像が対象。
    for (const id of collectStillAssetIds(stills)) usedIds.add(id);
    const unusedCount = deck.filter((d) => !usedIds.has(d.id)).length;
    if (unusedCount === 0) return 0;
    setDeck((prev) => {
      const kept = prev.filter((d) => usedIds.has(d.id));
      return kept.length > 0 ? kept : prev.slice(0, 1);
    });
    setProjectNotice({ type: 'success', text: `未使用アセット ${unusedCount} 点を削除しました` });
    return unusedCount;
  };

  // v6.18.7: 保存時にAACへ変換した音源は、その後の保存・自動保存でそのまま使う（再圧縮しない）。
  // 再生・書き出しに使う音声データ（audioBuffer）は元のまま。
  const adoptConvertedAudio = (convertedFile) => {
    if (!convertedFile) return;
    setAudioData((prev) => (prev ? { ...prev, file: convertedFile } : prev));
  };

  const handleSaveProjectZip = async () => {
    if (!audioData) return;
    // v7.0.37: 保存開始前プリフライト（手動保存のみ）。非MP3のまま
    // 保存される／この保存でAAC (.m4a) 化する場合は先に選ばせる。
    // 変換された場合は、クロージャの変換前の音源ではなく変換後の
    // 音源を保存する。
    const preflight = await runMp3SavePreflight();
    if (!preflight.proceed) return;
    const saveAudioData = preflight.audioData || audioData;
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.03,
      fileName: saveAudioData.name || 'project.zip',
      step: 'プロジェクトZIPを生成準備中...',
      detail: '',
      startedAt,
    });
    setProjectNotice({ type: 'info', text: 'プロジェクトZIPを生成中...' });

    try {
      // v7.0.29: AAC キャッシュの ZIP 同梱ゲート (評価 §6.5 案A + 案C)。
      // 同梱するのは「現在のプロジェクト状態 (セッション既定値) から
      // 組み立てたキーと保持中キャッシュのキーが一致」し、かつ尺が
      // 30 分以下のときだけ。それより長いプロジェクトではキャッシュは
      // オートセーブ層にだけ残る。同梱/除外はセッション記録へ残す。
      // ゲートの失敗は保存自体を止めない (キャッシュ無しで保存する)。
      let audioCacheForZip = null;
      const cacheHolder = audioCacheHolderRef.current;
      if (cacheHolder?.descriptor && exportConfig.audioCacheEnabled !== false) {
        try {
          const { buildAudioCacheKey, compareAudioCacheKeys, AUDIO_CACHE_ZIP_MAX_DURATION_SEC } = await import(
            './audioCache.js?ver=8.4.2'
          );
          const desc = cacheHolder.descriptor;
          const cacheDurSec = desc.sampleRate > 0 ? desc.totalSamples / desc.sampleRate : Infinity;
          if (cacheDurSec <= AUDIO_CACHE_ZIP_MAX_DURATION_SEC) {
            const canonicalKey = await buildAudioCacheKey({
              audioData: saveAudioData,
              deck,
              clips,
              mutedLanes,
              soloLanes,
              soloGroupIds: null,
              bgmVolume: 1,
              bgmVocalCancel: false,
              vocalTrack: null,
              vocalMixConfig: null,
              introDur: 0,
              outroDur: 0,
              audioSettings: { sampleRate: desc.sampleRate, channels: desc.channels, bitrate: desc.bitrate },
            });
            if (canonicalKey && compareAudioCacheKeys(desc.key, canonicalKey).match) {
              const frames = await loadAudioCacheFrames(cacheHolder);
              if (frames) audioCacheForZip = { descriptor: desc, frames };
            }
          }
          appendSaveCacheLogLine(
            audioCacheForZip
              ? `[保存] 音声キャッシュ 同梱 (${(audioCacheForZip.frames.length / (1024 * 1024)).toFixed(1)}MB)`
              : '[保存] 音声キャッシュ 除外 (キー不一致または尺上限)'
          );
        } catch {
          audioCacheForZip = null;
        }
      }
      const { url, file, fileName, audioCompressionSummary, convertedAudioFile } = await exportProjectZip({
        audioData: saveAudioData,
        deck,
        clips,
        bpm,
        beatOffset,
        quantizeEnabled,
        mutedLanes,
        soloLanes,
        lockedLanes,
        bgConfig,
        exportConfig,
        groupNames,
        effectSets,
        fileNameBase,
        assetGroups,
        sceneGroups,
        stills,
        references,
        audioCache: audioCacheForZip,
        compressAudioToAac: exportConfig.compressAudioToAac !== false,
        onProgress: ({ progress, step, detail }) => {
          setLoadState((s) => ({
            ...s,
            progress,
            step: step || s.step,
            detail: detail !== undefined ? detail : s.detail,
          }));
        },
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();

      adoptConvertedAudio(convertedAudioFile);
      const zipMb = (file.size / (1024 * 1024)).toFixed(2);
      const extraInfo = [ `${zipMb}MB`, audioCompressionSummary ].filter(Boolean).join(' / ');
      setProjectNotice({
        type: 'success',
        text: `編集データを保存しました (${fileName} | ${extraInfo})`,
      });
    } catch (err) {
      setProjectNotice({
        type: 'error',
        text: `ZIP保存エラー: ${err.message}`,
      });
      // v6.20.33: 保存エラーイベントでヘッダーメニューを一時表示。
      flashHeaderMenu();
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  };

  // v6.20.30: 区間の切り出し。現在のプロジェクトの [開始, 終了) だけを
  // 単体で開けるプロジェクトZIPとして保存する（リレー共同制作の前半）。
  const handleExportProjectRange = async () => {
    if (!audioData) return;
    const dur = audioData.duration || 0;
    const s = Number(rangeExportStart);
    const e = Number(rangeExportEnd);
    if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e > dur + 0.001 || e - s < 0.1) {
      setProjectNotice({
        type: 'error',
        text: `切り出し範囲が正しくありません（開始 ${rangeExportStart}秒 〜 終了 ${rangeExportEnd}秒 / 全体 ${dur.toFixed(1)}秒）`,
      });
      return;
    }
    setRangeExportOpen(false);
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.03,
      fileName: audioData.name || 'project.zip',
      step: '区間の切り出しを準備中...',
      detail: '',
      startedAt,
    });
    setProjectNotice({ type: 'info', text: '区間を切り出してプロジェクトZIPを生成中...' });
    try {
      const { url, file, fileName, clipCount, assetCount } = await exportProjectRangeZip({
        audioData,
        deck,
        clips,
        bpm,
        beatOffset,
        quantizeEnabled,
        mutedLanes,
        soloLanes,
        lockedLanes,
        bgConfig,
        exportConfig,
        groupNames,
        effectSets,
        fileNameBase,
        assetGroups,
        sceneGroups,
        stills,
        references,
        compressAudioToAac: exportConfig.compressAudioToAac !== false,
        rangeStart: s,
        rangeEnd: Math.min(e, dur),
        onProgress: ({ progress, step, detail }) => {
          setLoadState((prev) => ({
            ...prev,
            progress,
            step: step || prev.step,
            detail: detail !== undefined ? detail : prev.detail,
          }));
        },
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setProjectNotice({
        type: 'success',
        text: `区間を切り出して保存しました (${fileName} | ${s.toFixed(1)}秒〜${Math.min(e, dur).toFixed(1)}秒 / クリップ${clipCount}件・素材${assetCount}点)`,
      });
    } catch (err) {
      setProjectNotice({ type: 'error', text: `区間の切り出しエラー: ${err.message}` });
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  };

  // v7.0.22: AI共有用の分割保存（時間区切り／素材区切り＋全体カタログ同梱）。
  // 計画は projectSplit.js の純粋ロジック、実測は projectArchive.js の
  // measure 系、生成は exportProjectSplitZip / exportSplitAssetPacks。
  const splitDownloadFile = (url, fileName) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  };
  const splitSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // v7.0.23 (audit F4): download one split part as soon as it is
  // generated, then release it — the object URL is revoked (10 s
  // grace, the same convention as the other downloads in this file,
  // so the browser has taken the file) and the writer drops its
  // file/url references after this returns. Parts are never all
  // held at once, and a later failure cannot take back the parts
  // that already downloaded.
  const splitDownloadAndRelease = async (part) => {
    appendLoadLogLine(
      `[分割保存] ${part.fileName} ダウンロード開始 (${(part.sizeBytes / (1024 * 1024)).toFixed(1)}MB)`
    );
    splitDownloadFile(part.url, part.fileName);
    const url = part.url;
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    await splitSleep(350);
  };
  const splitMissingNote = (results) => {
    const missing = new Set();
    for (const r of results) for (const id of r.missingAssetIds || []) missing.add(String(id));
    if (missing.size === 0) return '';
    appendLoadLogLine(
      `[分割保存] 実体が無いため未収録としてカタログに記録した素材: ${[...missing].join(', ')}`
    );
    return `（実体が無い素材${missing.size}点は未収録として記録）`;
  };
  const defaultSplitBaseName = () =>
    sanitizeSplitBaseName(String(audioData?.name || 'project').replace(/\.[^.]+$/, ''), 'project');
  const splitAudioSummaryOf = (audioModel) =>
    audioData
      ? {
          name: audioData.name || '',
          duration: audioData.duration || 0,
          segments: audioModel?.segments?.length || 1,
          size: audioModel?.totalBytes || 0,
        }
      : null;

  const computeSplitPlan = async ({ mode, targetMb, assetMode }) => {
    const targetBytes = Math.max(1, Math.round((Number(targetMb) || SPLIT_DEFAULT_TARGET_MB) * 1024 * 1024));
    const assetBytes = await measureDeckAssetBytes(deck);
    const audioModel = await buildMainAudioByteModel(audioData);
    if (mode === 'time') {
      const videoDurations = new Map();
      deck.forEach((item) => {
        if (item?.isVideo) videoDurations.set(String(item.id), Math.max(0.05, Number(item.duration) || 1));
      });
      const plan = planTimeSplit({
        clips,
        stills,
        duration: audioData?.duration || 0,
        videoDurations,
        assetBytes,
        audioModel,
        referencesBytes: measureReferencesBytes(references),
        fixedOverheadBytes: estimateSplitFixedOverheadBytes(),
        targetBytes,
      });
      return { mode, targetMb: String(targetMb), assetMode, plan, assetBytes, audioModel, targetBytes };
    }
    const plan = planAssetSplit({
      deck,
      assetBytes,
      targetBytes,
      mode: assetMode,
      fixedOverheadBytes: 2048 + deck.length * 150,
    });
    return { mode, targetMb: String(targetMb), assetMode, plan, assetBytes, audioModel, targetBytes };
  };

  // v7.0.27: a plan is only presentable/executable while the
  // parameters it was computed for still match the dialog's current
  // controls. Anything else is a stale plan from an earlier control
  // state and must never be shown as (or executed as) the current
  // selection.
  const splitPlanMatchesUi = (state) =>
    Boolean(
      state?.plan &&
        state.mode === splitSaveMode &&
        String(state.targetMb) === String(splitSaveTargetMb) &&
        (state.mode !== 'assets' || state.assetMode === splitAssetMode)
    );

  const refreshSplitPlan = async (overrides = {}) => {
    if (!audioData) return;
    const gen = ++splitPlanGenRef.current;
    const mode = overrides.mode || splitSaveMode;
    const targetMb = overrides.targetMb !== undefined ? overrides.targetMb : splitSaveTargetMb;
    const assetMode = overrides.assetMode || splitAssetMode;
    try {
      const state = await computeSplitPlan({ mode, targetMb, assetMode });
      // A newer refresh (tab switch, preset, keystroke) superseded
      // this one while it measured/planned: drop the result instead
      // of letting completion order decide what the dialog shows.
      if (gen !== splitPlanGenRef.current) return;
      setSplitPlanState(state);
    } catch (err) {
      if (gen !== splitPlanGenRef.current) return;
      setSplitPlanState({ error: err.message });
    }
  };

  // v7.0.28: the debouncer fires whatever refreshSplitPlan is
  // current at fire time (see splitTargetDebouncerRef above).
  splitRefreshRef.current = refreshSplitPlan;

  const openSplitSaveModal = () => {
    setSplitSaveBaseName(sanitizeFileNameBase(fileNameBase) || defaultSplitBaseName());
    splitTargetDebouncerRef.current?.cancel();
    splitPlanGenRef.current += 1; // invalidate any in-flight refresh from a previous open
    setSplitPlanState(null);
    setSplitSaveOpen(true);
    // v7.0.28: preparation BEFORE the first plan — determine the
    // deck's byte sizes and the main track's canByteSlice
    // attributes (a cheap validation scan when load / restore
    // already determined them, which the loaders now do), so the
    // plan computation itself is pure addition over prepared
    // values and a cold dialog shows its plan immediately.
    (async () => {
      await ensureDeckAssetBytesDetermined(deck);
      await determineMainAudioByteModel(audioData);
      refreshSplitPlan();
    })();
  };

  const handleSplitSaveExecute = async () => {
    if (!audioData) return;
    splitTargetDebouncerRef.current?.cancel();
    // v7.0.27: never execute a plan whose parameters no longer match
    // the dialog (stale mode/target from the pre-guard race). Recompute
    // for the CURRENT controls first; the recomputation is cheap
    // because measurement is cached per asset.
    let planState = splitPlanState;
    if (!splitPlanMatchesUi(planState)) {
      planState = await computeSplitPlan({
        mode: splitSaveMode,
        targetMb: splitSaveTargetMb,
        assetMode: splitAssetMode,
      }).catch(() => null);
      if (!planState?.plan) {
        setProjectNotice({ type: 'error', text: '分割プランの再計算に失敗しました。ダイアログを開き直してください' });
        return;
      }
      setSplitPlanState(planState);
    }
    const baseName = sanitizeSplitBaseName(splitSaveBaseName, defaultSplitBaseName());
    const targetMbText = (planState.targetBytes / (1024 * 1024)).toFixed(0);
    setSplitSaveOpen(false);
    // v7.0.27: hold auto-save for the whole generation, exactly
    // like a video export (v7.0.8). Split generation is the same
    // class of heavy, minutes-long ZIP work; an auto-save landing
    // mid-generation stacks a full state serialization + IndexedDB
    // write on top of the generation peak (the 2026-12-16 device
    // session died with an auto-save completing seconds before the
    // fatal export, under exactly this kind of stacking), and a
    // save timing that arrives during generation is flushed once
    // when the hold releases — never lost, never concurrent.
    beginExportAutoSaveHold();
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.02,
      fileName: baseName,
      step: '分割保存を準備中...',
      detail: '',
      startedAt,
    });
    setProjectNotice({ type: 'info', text: `AI共有用の分割保存を生成中... (目標 ${targetMbText}MB)` });
    const onProgress = ({ progress, step, detail }) => {
      setLoadState((prev) => ({
        ...prev,
        progress,
        step: step || prev.step,
        detail: detail !== undefined ? detail : prev.detail,
      }));
    };
    try {
      const generatedBy = `VERMILION STUDIO v${APP_VERSION}`;
      if (planState.mode === 'time') {
        const { parts } = await exportProjectSplitZip({
          audioData,
          deck,
          clips,
          bpm,
          beatOffset,
          quantizeEnabled,
          mutedLanes,
          soloLanes,
          lockedLanes,
          bgConfig,
          exportConfig,
          groupNames,
          effectSets,
          fileNameBase,
          assetGroups,
          sceneGroups,
          stills,
          references,
          aiEditHistory,
          compressAudioToAac: exportConfig.compressAudioToAac !== false,
          plan: planState.plan,
          baseName,
          assetBytes: planState.assetBytes,
          audioSummary: splitAudioSummaryOf(planState.audioModel),
          generatedBy,
          onProgress,
          onPartReady: splitDownloadAndRelease,
        });
        const overParts = parts.filter((p) => p.overTarget);
        const overflowParts = parts.filter((p) => p.overflow);
        appendLoadLogLine(
          `[分割保存] 時間区切り ${parts.length}パート生成 (目標 ${targetMbText}MB): ${parts
            .map((p) => `${p.fileName}=${(p.sizeBytes / (1024 * 1024)).toFixed(1)}MB`)
            .join(', ')}`
        );
        if ((planState.plan.referencesBytes || 0) > 0) {
          appendLoadLogLine(
            `[分割保存] リファレンス約${(planState.plan.referencesBytes / (1024 * 1024)).toFixed(1)}MBは全パートに共通で収録されています`
          );
        }
        if (overflowParts.length > 0) {
          appendLoadLogLine(
            `[分割保存] 最小構成でも目標を超えたパート: ${overflowParts.map((p) => p.fileName).join(', ')}`
          );
        }
        if (overParts.length > 0) {
          appendLoadLogLine(
            `[分割保存] 実サイズが目標を超えたパート: ${overParts.map((p) => p.fileName).join(', ')}`
          );
        }
        const missingNote = splitMissingNote(parts);
        setProjectNotice({
          type: overParts.length > 0 || missingNote ? 'info' : 'success',
          text:
            (overParts.length > 0
              ? `分割保存しました（${parts.length}パート）。ただし ${overParts.map((p) => p.fileName).join(', ')} は最小構成でも目標 ${targetMbText}MB を超えました`
              : `分割保存しました（${parts.length}パート / 各パートに全体カタログ catalog.json 同梱）`) + missingNote,
        });
      } else {
        const { packs } = await exportSplitAssetPacks({
          deck,
          assetGroups,
          plan: planState.plan,
          baseName,
          assetBytes: planState.assetBytes,
          clips,
          groupNames,
          effectSets,
          stills,
          audioSummary: splitAudioSummaryOf(planState.audioModel),
          generatedBy,
          onProgress,
          onPartReady: splitDownloadAndRelease,
        });
        const overPacks = packs.filter((p) => p.overTarget);
        appendLoadLogLine(
          `[分割保存] 素材区切り ${packs.length}パック生成 (目標 ${targetMbText}MB): ${packs
            .map((p) => `${p.fileName}=${(p.sizeBytes / (1024 * 1024)).toFixed(1)}MB`)
            .join(', ')}`
        );
        const missingNote = splitMissingNote(packs);
        setProjectNotice({
          type: overPacks.length > 0 || missingNote ? 'info' : 'success',
          text:
            (overPacks.length > 0
              ? `素材パックを分割保存しました（${packs.length}パック）。ただし ${overPacks.map((p) => p.fileName).join(', ')} は単体素材が大きいため目標 ${targetMbText}MB を超えました`
              : `素材パックを分割保存しました（${packs.length}パック / 各パックに全体カタログ catalog.json 同梱）`) + missingNote,
        });
      }
    } catch (err) {
      const delivered = Number(err.deliveredCount) || 0;
      appendLoadLogLine(
        `[分割保存] エラー: ${err.message}${delivered > 0 ? ` (${delivered}パートはダウンロード済み)` : ''}`
      );
      setProjectNotice({
        type: 'error',
        text:
          delivered > 0
            ? `分割保存エラー: ${err.message}（${delivered}パートはダウンロード済み）`
            : `分割保存エラー: ${err.message}`,
      });
    } finally {
      endExportAutoSaveHold();
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  };

  // v7.0.22: 使用箇所だけを繋げたAI確認用動画（アセット管理の使用箇所タブと
  // AIリクエスト実行の両方から使う）。書き出し基盤は本編と同じ
  // exportCanvasVideo に範囲リストを渡す形で、ファイルは素材名＋
  // 「使用箇所」の名前で自動ダウンロードする。
  const handleExportUsageVideo = async (assetId, { ranges: givenRanges = null, fileNameStem = null } = {}) => {
    if (!audioData) return null;
    const asset = deckMap[assetId];
    if (!asset) {
      setProjectNotice({ type: 'error', text: '対象の素材が見つかりませんでした' });
      return null;
    }
    const usage = givenRanges
      ? { ranges: givenRanges, clipCount: givenRanges.length, totalSec: givenRanges.reduce((sum, r) => sum + (r.end - r.start), 0) }
      : collectUsageRanges(clips, assetId);
    if (!usage.ranges || usage.ranges.length === 0 || usage.totalSec < 0.1) {
      setProjectNotice({ type: 'info', text: `「${asset.name || assetId}」はタイムライン上で使われていないため、使用箇所動画を作れません` });
      return null;
    }
    const stem = fileNameStem || `${sanitizeSplitBaseName(asset.name || assetId, 'asset')}_使用箇所`;
    appendLoadLogLine(
      `[書き出し] 使用箇所動画 開始 (${asset.name || assetId}: ${usage.ranges.length}区間 / 合計 ${usage.totalSec.toFixed(1)}秒)`
    );
    const result = await handleExportVideo({
      overrideRanges: usage.ranges,
      fileNameSuffix: '_usage',
    });
    if (!result?.file) return null;
    const ext = (result.file.name.split('.').pop() || 'mp4').toLowerCase();
    const named = new File([result.file], `${stem}.${ext}`, { type: result.file.type });
    const url = URL.createObjectURL(named);
    splitDownloadFile(url, named.name);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    appendLoadLogLine(
      `[書き出し] 使用箇所動画 完了 (${named.name} | ${(named.size / (1024 * 1024)).toFixed(2)}MB)`
    );
    setProjectNotice({
      type: 'success',
      text: `使用箇所だけのAI確認用動画を書き出しました (${named.name} | ${usage.ranges.length}区間・合計 ${usage.totalSec.toFixed(1)}秒)`,
    });
    return { file: named, ranges: usage.ranges, totalSec: usage.totalSec };
  };

  // v7.0.22: AIリクエストJSON（vermilion-studio-asset-request）の計画化。
  // AIループ画面から呼ばれ、実測した素材サイズで計画を作って返す。
  // 実行は handleExecuteAssetRequest（利用者の確認後）だけが行う。
  const handlePlanAssetRequest = async (parsed) => {
    if (!parsed?.ok) return { ok: false, error: parsed?.error || '要求JSONの形式が正しくありません' };
    if (!audioData) return { ok: false, error: 'プロジェクトが読み込まれていません' };
    // v7.0.28: same preparation as the split dialog — determine
    // the values first, then plan over them (the reads below are
    // pure; see measureDeckAssetBytes / buildMainAudioByteModel).
    await ensureDeckAssetBytesDetermined(deck);
    await determineMainAudioByteModel(audioData);
    const assetBytes = await measureDeckAssetBytes(deck);
    const audioModel = await buildMainAudioByteModel(audioData);
    const plan = buildAssetRequestPlan(parsed.request, {
      deck,
      clips,
      assetBytes,
      duration: audioData.duration || 0,
      projectName: sanitizeFileNameBase(fileNameBase) || defaultSplitBaseName(),
      videoBytesPerSec: ((Number(exportConfig.bitrate) || 6_000_000) + 128_000) / 8,
      fixedOverheadBytes: estimateSplitFixedOverheadBytes(),
    });
    return { ok: true, plan, request: parsed.request, assetBytes, audioModel };
  };

  // v7.0.22: AIリクエストの実行（差分パック生成＋使用箇所動画書き出し）。
  // 計画画面で利用者が実行を押したときだけ呼ばれる。
  const handleExecuteAssetRequest = async (planned) => {
    const plan = planned?.plan;
    if (!plan || !audioData) return { ok: false, error: '実行する計画がありません' };
    const done = [];
    const problems = [];
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.02,
      fileName: plan.baseName,
      step: 'AIリクエストを実行中...',
      detail: '',
      startedAt,
    });
    try {
      if (plan.pack && plan.pack.assetIds.length > 0) {
        const catalog = buildProjectCatalog({
          projectName: plan.baseName,
          generatedBy: `VERMILION STUDIO v${APP_VERSION}`,
          deck,
          assetBytes: planned.assetBytes,
          clips,
          groupNames,
          effectSets,
          stills,
          audioSummary: splitAudioSummaryOf(planned.audioModel),
          split: { mode: 'diff', part: 1, of: 1 },
          includedAssetIds: new Set(plan.pack.assetIds),
        });
        const res = await exportDiffPackZip({
          deck,
          clips,
          audioData,
          assetIds: plan.pack.assetIds,
          planClips: plan.pack.clips || [],
          effectSets,
          baseName: plan.baseName,
          catalog,
          onProgress: ({ progress, step, detail }) => {
            setLoadState((prev) => ({
              ...prev,
              progress,
              step: step || prev.step,
              detail: detail !== undefined ? detail : prev.detail,
            }));
          },
        });
        splitDownloadFile(res.url, res.fileName);
        setTimeout(() => URL.revokeObjectURL(res.url), 10_000);
        appendLoadLogLine(
          `[AIリクエスト] 差分パック生成 (${res.fileName} | 素材${res.count}点・クリップ${res.clipCount}件 | ${(res.file.size / (1024 * 1024)).toFixed(2)}MB)`
        );
        for (const id of res.missingAssetIds || []) {
          problems.push(`素材 ${id} は実体が無いため差分パックに含まれませんでした`);
          appendLoadLogLine(`[AIリクエスト] 実体が無いため差分パック未収録: ${id}`);
        }
        done.push(`差分パック ${res.fileName}`);
        await splitSleep(350);
      }
      setLoadState((prev) => ({ ...prev, active: false }));
      for (const video of plan.usageVideos || []) {
        if (!video.found) {
          problems.push(`素材 ${video.assetId} が見つかりません`);
          continue;
        }
        if (video.rangeCount === 0) {
          problems.push(`「${video.name}」はタイムライン上で使われていません`);
          continue;
        }
        const res = await handleExportUsageVideo(video.assetId, {
          ranges: video.ranges,
          fileNameStem: video.fileNameStem,
        });
        if (res?.file) done.push(`使用箇所動画 ${res.file.name}`);
        else problems.push(`「${video.name}」の使用箇所動画を作れませんでした`);
      }
      if (plan.missingAssetIds?.length > 0) {
        appendLoadLogLine(`[AIリクエスト] 見つからない素材ID: ${plan.missingAssetIds.join(', ')}`);
      }
      // 詳細（生成物名・注意の内訳）はセッション記録に残し、画面の
      // 通知は件数だけの定型にする（i18n のパターン翻訳に載せるため）。
      const summary = `AIリクエスト実行が完了しました（生成 ${done.length}件・注意 ${problems.length}件）`;
      setProjectNotice({ type: done.length > 0 ? 'success' : 'info', text: summary });
      return { ok: done.length > 0, summary, done, problems };
    } catch (err) {
      appendLoadLogLine(`[AIリクエスト] エラー: ${err.message}`);
      setProjectNotice({ type: 'error', text: `AIリクエスト実行エラー: ${err.message}` });
      return { ok: false, error: err.message };
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  };

  // v6.20.30: 続きの連結。別のプロジェクトZIPを現在のプロジェクトの
  // 末尾へ連結する（リレー共同制作の後半）。IDの衝突は相手側を振り直す。
  const handleAppendProjectZipFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !audioData) return;
    stopAudioPlayback();
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.02,
      fileName: file.name,
      step: '連結するプロジェクトZIPを読み込み中...',
      detail: '',
      startedAt,
    });
    setProjectNotice({ type: 'info', text: `続きを連結中... (${file.name})` });
    try {
      const { type: pkgType } = await inspectZipPackageWithHandle(file);
      if (pkgType !== 'project') {
        throw new Error('プロジェクトZIPではないため連結できません');
      }
      const res = await importProjectZip(file, {
        onProgress: ({ progress, step, detail }) => {
          setLoadState((prev) => ({
            ...prev,
            progress,
            step: step || prev.step,
            detail: detail !== undefined ? detail : prev.detail,
          }));
        },
      });
      const existing = {
        assetIds: new Set(deck.map((d) => d.id)),
        clipIds: new Set(clips.map((c) => c.id)),
        groupIds: new Set([
          ...clips.map((c) => c.groupId).filter(Boolean).map(String),
          ...Object.keys(groupNames),
        ]),
        kfIds: new Set(clips.flatMap((c) => (c.keyframes || []).map((k) => k.id).filter(Boolean).map(String))),
        assetGroupIds: new Set(assetGroups.map((g) => g.id)),
        sceneGroupIds: new Set(sceneGroups.map((g) => g.id)),
        stillIds: new Set(stills.map((s) => s.id)),
        referenceIds: new Set(references.map((r) => r.id)),
        // v7.0.1: 連結後のリファレンス上限（50件・全体32MB）判定用に
        // 現在側の件数・総量も渡す（相手側の超過分は連結時点で切り捨て）。
        referenceCount: references.length,
        referenceTotalBytes: referencesTotalBytes(references),
      };
      const offset = audioData.duration || 0;
      const merged = remapAppendedProject({ incoming: res, existing, timeOffset: offset });

      // メイン音源は相手側の区間を audio.files[] の後ろへ繋ぐ。
      const toSegs = (ad) =>
        getMainSegments(ad) || [
          {
            name: ad.name,
            file: ad.file || null,
            entryRef: ad.entryRef || null,
            duration: ad.duration,
            audioBuffer: ad.audioBuffer || null,
            peaks: ad.peaks || null,
            _decodePromise: null,
            _decodeError: null,
          },
        ];
      const nextAudio = createSegmentedMainAudioData({
        segments: [...toSegs(audioData), ...toSegs(res.audioData)],
        name: audioData.name,
        previousNames: audioData.previousNames,
      });
      refreshMainAudioPeaks(nextAudio);
      carryPersistedKey(audioData, nextAudio);

      pushUndoSnapshot(clips);
      setDeck((prev) => [...prev, ...merged.deck]);
      setClips((prev) => [...prev, ...merged.clips]);
      setAudioData(nextAudio);
      if (Object.keys(merged.groupNames).length > 0) {
        setGroupNames((prev) => ({ ...prev, ...merged.groupNames }));
      }
      // v8.1.7: 相手側のプロジェクト定義エフェクトセットも連結する
      // （同名は相手側が勝つ。クリップの effectSet 参照が迷子にならない）。
      if (merged.effectSets && Object.keys(merged.effectSets).length > 0) {
        setEffectSets((prev) => ({ ...prev, ...merged.effectSets }));
      }
      // v8.1.8: 続きの連結では今の保存名ベースを保ち、空のときだけ
      // 相手側のベースを引き継ぐ。
      if (!sanitizeFileNameBase(fileNameBase) && res.fileNameBase) {
        setFileNameBase(res.fileNameBase);
      }
      if (merged.assetGroups.length > 0) setAssetGroups((prev) => [...prev, ...merged.assetGroups]);
      if (merged.sceneGroups.length > 0) setSceneGroups((prev) => [...prev, ...merged.sceneGroups]);
      // v6.20.38: 相手側のサムネイル（静止画）も連結する。従来は
      // ここで受け取らず、相手の静止画がまるごと消えていた。
      if (merged.stills.length > 0) setStills((prev) => [...prev, ...merged.stills]);
      // v6.20.39: 相手側のリファレンス（同梱ドキュメント）も連結する。
      // v7.0.1: 上限（50件・全体32MB）を超えた分は連結時点で切り捨て、
      // 保存時に無言で消える形にしない。切り捨て件数は下の通知に出す。
      // remapAppendedProject 側でも切り捨て済みだが、最終形もここで
      // 上限内に収める（二重の担保）。
      const mergedReferences = mergeReferencesWithinLimit(references, merged.references);
      const droppedReferences =
        (merged.stats.droppedReferences || 0) + mergedReferences.dropped;
      if (merged.references.length > 0) setReferences(mergedReferences.references);
      autoSaveReadyRef.current = true;

      const remappedCount =
        merged.stats.remappedAssets +
        merged.stats.remappedClips +
        merged.stats.remappedGroups +
        merged.stats.remappedStills +
        merged.stats.remappedReferences;
      setProjectNotice({
        type: 'success',
        text:
          `続きを連結しました (${file.name}): クリップ${merged.stats.addedClips}件・素材${merged.stats.addedAssets}点` +
          (merged.stats.addedStills > 0 ? `・サムネイル${merged.stats.addedStills}件` : '') +
          (merged.stats.addedReferences > 0 ? `・リファレンス${merged.stats.addedReferences}件` : '') +
          `を追加（合計 ${nextAudio.duration.toFixed(1)}秒）` +
          (remappedCount > 0 ? `。IDの重なり ${remappedCount}件は相手側を振り直しました` : '') +
          (droppedReferences > 0
            ? `。リファレンス上限（50件・全体32MB）のため${droppedReferences}件は連結できませんでした`
            : ''),
      });
    } catch (err) {
      setProjectNotice({ type: 'error', text: `連結エラー: ${err.message}` });
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  };

  // v8.1.5: 分割ZIPの一括オープン。AI共有用の時間分割パートを全部
  // 選ぶと、照合（同一セットか・欠け・混入）→ 逐次インポート＋
  // マージ → 1プロジェクトとして開く。分割は AI 側の都合の形式
  // なので、開く手間は本体が引き受ける。不足・混入がある場合は
  // 黙って開かず、内容を示してから利用者に選ばせる。
  const readSplitPartDescriptor = async (file) => {
    try {
      const { zip } = await inspectZipPackageWithHandle(file);
      const findEntry = (base) => {
        const direct = zip.file(base);
        if (direct) return direct;
        const pattern = new RegExp(`(^|/)${base.replace('.', '\\.')}$`, 'i');
        const candidates = Object.keys(zip.files)
          .filter((p) => !zip.files[p].dir && pattern.test(p))
          .sort((a, b) => a.length - b.length);
        return candidates.length > 0 ? zip.file(candidates[0]) : null;
      };
      const readJson = async (entry) => {
        if (!entry) return null;
        try {
          return JSON.parse(await entry.async('string'));
        } catch (_) {
          return null;
        }
      };
      const catalog = await readJson(findEntry('catalog.json'));
      const project = await readJson(findEntry('project.json'));
      const desc = describeSplitPart({ fileName: file.name, catalog, project });
      desc.file = file;
      return desc;
    } catch (err) {
      return { fileName: file.name, ok: false, reason: `ZIPとして読めませんでした（${err.message}）`, file };
    }
  };

  const runSplitOpen = async (plan) => {
    const filesByPart = splitOpenFilesRef.current;
    stopAudioPlayback();
    beginPlaybackBlock();
    const startedAt = performance.now();
    splitOpenCancelRef.current = false;
    loadCancelHandlerRef.current = () => {
      splitOpenCancelRef.current = true;
    };
    const total = plan.ordered.length;
    setLoadState({
      active: true,
      progress: 0.02,
      fileName: plan.projectName || '分割プロジェクト',
      step: '分割パートを読み込み中...',
      detail: '',
      startedAt,
      cancellable: true,
    });
    setProjectNotice({ type: 'info', text: `分割パートを連結して開いています... (${total}パート)` });
    appendLoadLogLine(`[分割読込] 開始: ${plan.projectName} ${total}/${plan.of}パート`);
    let applied = false;
    try {
      const acc = createSplitPartAccumulator();
      for (let i = 0; i < total; i++) {
        if (splitOpenCancelRef.current) {
          appendLoadLogLine('[分割読込] キャンセルされました（状態は未変更）');
          setProjectNotice({
            type: 'info',
            text: '分割ZIPの一括オープンを中止しました（今の編集内容はそのままです）',
          });
          return;
        }
        const desc = plan.ordered[i];
        const file = filesByPart.get(desc.part);
        if (!file) throw new Error(`パート${desc.part}のファイルが見つかりません`);
        // パートは1つずつ読み込んでマージし、全パートを同時に
        // 展開した状態にはしない（メモリ膨張の回避）。
        const imported = await importProjectZip(file, {
          onProgress: ({ progress, step, detail }) => {
            setLoadState((prev) => ({
              ...prev,
              progress: (i + (progress || 0)) / total,
              step: `パート ${desc.part}/${plan.of}: ${step || '読み込み中...'}`,
              detail: detail !== undefined ? detail : prev.detail,
            }));
          },
        });
        accumulateSplitPart(acc, imported);
        appendLoadLogLine(`[分割読込] パート ${desc.part}/${plan.of} を連結（${i + 1}/${total}）`);
      }
      const merged = finalizeSplitPartMerge(acc);
      if (!merged) throw new Error('マージ結果が空でした');
      const baseAudio = merged.base.audioData;
      const nextAudio = createSegmentedMainAudioData({
        segments: merged.audioSegments,
        name: baseAudio?.name,
        previousNames: baseAudio?.previousNames,
      });
      refreshMainAudioPeaks(nextAudio);
      if (baseAudio) carryPersistedKey(baseAudio, nextAudio);
      applyImportedProjectState({
        ...merged.base,
        audioData: nextAudio,
        deck: merged.deck,
        clips: merged.clips,
        groupNames: merged.groupNames,
        effectSets: merged.effectSets || {},
        assetGroups: merged.assetGroups,
        sceneGroups: merged.sceneGroups,
        stills: merged.stills,
        references: merged.references,
        // パート単体の AAC キャッシュは連結後のプロジェクトには
        // 対応しないため引き継がない。
        audioCache: null,
      }, {
        // v8.1.10: 状態の印に出す「開いたファイル」は分割の連結であることを明記する
        sourceFileName: `${plan.projectName || '分割プロジェクト'}（分割パート${total}件を連結）`,
      });
      applied = true;
      const st = merged.stats;
      const missingNote =
        plan.missingRuns.length > 0
          ? `。不足パート ${plan.missingRuns
              .map(
                (r) =>
                  `${r.parts.map((p) => `パート${p}`).join('・')}（元の ${r.start.toFixed(1)}–${r.end.toFixed(1)}秒）`
              )
              .join('、')} は含まれていません（連結は詰めて繋がります）`
          : '';
      appendLoadLogLine(
        `[分割読込] 完了: クリップ${st.addedClips}件・素材${st.addedAssets}点・${merged.duration.toFixed(1)}秒`
      );
      setProjectNotice({
        type: 'success',
        text:
          `分割パートを連結して開きました (${plan.projectName}): ${st.parts}パート・クリップ${st.addedClips}件・素材${st.addedAssets}点` +
          (st.dedupedAssets > 0 ? `（重複${st.dedupedAssets}点を統合）` : '') +
          `・合計 ${merged.duration.toFixed(1)}秒${missingNote}`,
      });
      flashHeaderMenu();
    } catch (err) {
      pushDebugLog('error', `分割ZIP一括オープンエラー: ${err.message}`, err?.stack || '');
      setProjectNotice({ type: 'error', text: `分割ZIP一括オープンエラー: ${err.message}` });
    } finally {
      loadCancelHandlerRef.current = null;
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      if (applied) schedulePlaybackUnblock();
      else cancelPlaybackBlock();
    }
  };

  const handleLoadSplitParts = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length === 0) return;
    stopAudioPlayback();
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.05,
      fileName: `${files.length}ファイル`,
      step: '分割パートを照合中...',
      detail: '',
      startedAt,
    });
    const resetLoad = () =>
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    try {
      // 照合フェーズ: catalog.json と splitInfo だけを読む
      // （パート実体はまだ展開しない）。
      const descriptors = [];
      for (let i = 0; i < files.length; i++) {
        setLoadState((prev) => ({
          ...prev,
          progress: 0.05 + (0.25 * (i + 1)) / files.length,
          detail: files[i].name,
        }));
        descriptors.push(await readSplitPartDescriptor(files[i]));
      }
      const plan = validateSplitPartSet(descriptors);
      if (plan.ordered.length === 0) {
        const reasons = plan.problems.map((p) => `${p.fileName}: ${p.reason}`).join(' / ');
        pushDebugLog('error', '分割ZIP一括オープン: 開けるパートなし', reasons);
        setProjectNotice({ type: 'error', text: `開ける分割パートがありませんでした。${reasons}` });
        resetLoad();
        return;
      }
      const filesByPart = new Map();
      for (const desc of plan.ordered) {
        if (desc.file) filesByPart.set(desc.part, desc.file);
      }
      splitOpenFilesRef.current = filesByPart;
      resetLoad();
      if (plan.complete) {
        await runSplitOpen(plan);
      } else {
        // 黙って開かず、不足・混入の内容を示して選ばせる。
        setSplitOpenConfirm({ plan });
      }
    } catch (err) {
      resetLoad();
      setProjectNotice({ type: 'error', text: `分割ZIPの照合エラー: ${err.message}` });
    }
  };

  const executeExportRequest = useCallback(
    (req, { nextClips, nextDeck, nextSceneGroups }) => {
      if (!req || !audioData) return;
      const effClips = Array.isArray(nextClips) ? nextClips : clips;
      const effDeck = Array.isArray(nextDeck) ? nextDeck : deck;
      const effScenes = Array.isArray(nextSceneGroups) ? nextSceneGroups : sceneGroups;
      const effDeckMap = {};
      effDeck.forEach((d) => {
        effDeckMap[d.id] = d;
      });

      const resolvedGroupIdSet = new Set(Array.isArray(req.groupIds) ? req.groupIds : []);
      if (Array.isArray(req.sceneGroupIds)) {
        req.sceneGroupIds.forEach((sgId) => {
          const sg = effScenes.find((s) => s.id === sgId);
          if (sg && Array.isArray(sg.groupIds)) {
            sg.groupIds.forEach((gid) => resolvedGroupIdSet.add(gid));
          }
        });
      }
      const effSoloGroupIds = resolvedGroupIdSet.size > 0 ? Array.from(resolvedGroupIdSet) : null;

      let sTime = req.startTime;
      let eTime = req.endTime;
      if ((sTime === null || eTime === null) && effSoloGroupIds) {
        const matched = effClips.filter((c) => c.groupId && resolvedGroupIdSet.has(c.groupId));
        if (matched.length > 0) {
          sTime = Math.max(0, Math.min(...matched.map((c) => c.startTime)));
          eTime = Math.min(audioData.duration, Math.max(...matched.map((c) => c.endTime)));
        }
      }

      if (sTime !== null && eTime !== null) {
        setExportRange({
          enabled: true,
          start: Number(sTime.toFixed(2)),
          end: Number(eTime.toFixed(2)),
        });
      }

      const isAnimImgMode = req.mode === 'gif' || req.mode === 'apng' || req.mode === 'webp';

      setExportConfig((prev) => ({
        ...prev,
        ...(isAnimImgMode
          ? {
              animFormat: req.mode,
              ...(req.resolution ? { animResolution: req.resolution } : {}),
              ...(req.fps ? { animFps: req.fps } : {}),
              ...(req.gifColors !== null && req.gifColors !== undefined ? { gifColors: req.gifColors } : {}),
              ...(req.gifDither !== null && req.gifDither !== undefined ? { gifDither: req.gifDither } : {}),
              ...(req.webpQuality !== null && req.webpQuality !== undefined ? { webpQuality: req.webpQuality } : {}),
              ...(req.loopCount !== null && req.loopCount !== undefined ? { animLoopCount: req.loopCount } : {}),
              ...(req.transparentBg !== null && req.transparentBg !== undefined ? { animTransparentBg: req.transparentBg } : {}),
            }
          : {
              ...(req.quality ? { aiDebugQuality: req.quality } : {}),
              ...(req.fps ? { aiDebugFps: req.fps } : {}),
              ...(req.textOnly !== null ? { aiTextOnly: req.textOnly } : {}),
              ...(req.targetSizeMb !== null ? { targetSizeMb: req.targetSizeMb, sizeLimitEnabled: true } : {}),
              ...(req.resolution ? { exportResolution: req.resolution } : {}),
            }),
      }));

      if (req.openAiLoopModal) {
        setAiLoopModalOpen(true);
      }

      if (req.autoStart) {
        setTimeout(() => {
          if (isAnimImgMode) {
            handleExportAnimatedImageRef.current?.({
              format: req.mode,
              overrideStartTime: sTime,
              overrideEndTime: eTime,
              overrideSoloGroupIds: effSoloGroupIds,
              overrideClips: effClips,
              overrideDeckMap: effDeckMap,
              overrideResolution: req.resolution,
              overrideFps: req.fps,
              overrideLoopCount: req.loopCount,
              overrideTransparentBg: req.transparentBg,
              overrideGifColors: req.gifColors,
              overrideGifDither: req.gifDither,
              overrideWebpQuality: req.webpQuality,
              fileNameSuffix: req.fileNameSuffix || '',
            });
          } else {
            handleExportVideoRef.current?.({
              aiDebugMode: req.mode !== 'normal',
              overrideStartTime: sTime,
              overrideEndTime: eTime,
              overrideSoloGroupIds: effSoloGroupIds,
              overrideClips: effClips,
              overrideDeckMap: effDeckMap,
              overrideAiDebugFps: req.fps,
              overrideAiDebugQuality: req.quality,
              overrideAiTextOnly: req.textOnly,
              overrideTargetSizeMb: req.targetSizeMb,
              overrideExportResolution: req.resolution,
              fileNameSuffix: req.fileNameSuffix || '',
            });
          }
        }, 60);
      }
    },
    [audioData, clips, deck, sceneGroups]
  );

  const handleApplyJsonText = useCallback(
    (rawText, { sourceLabel = 'JSON' } = {}) => {
      stopAudioPlayback();
      try {
        const result = applyProjectOrPatchJson(rawText, {
          audioData,
          deck,
          clips,
          bpm,
          beatOffset,
          quantizeEnabled,
          mutedLanes,
          soloLanes,
          lockedLanes,
          bgConfig,
          stageSize,
          exportConfig,
          groupNames,
          effectSets,
          fileNameBase,
          assetGroups,
          sceneGroups,
          stills,
          references,
        });

        // Push previous clips to Undo history so AI tweaks can be reverted in 1 tap
        pushUndoSnapshot(clips);
        if (result.deck !== deck) setDeck(result.deck);
        setClips(result.clips);
        setBpm(result.bpm);
        setBeatOffset(result.beatOffset);
        setQuantizeEnabled(result.quantizeEnabled);
        setMutedLanes(result.mutedLanes);
        setSoloLanes(result.soloLanes);
        setLockedLanes(result.lockedLanes);
        setBgConfig(result.bgConfig);
        applyStageSize(result.stageSize, { explicit: result.mode === 'full' });
        setExportConfig((prev) => ({ ...prev, ...result.exportConfig }));
        if (result.groupNames && typeof result.groupNames === 'object') {
          setGroupNames(result.groupNames);
        }
        if (result.effectSets && typeof result.effectSets === 'object') {
          setEffectSets(result.effectSets);
        }
        // v8.1.8: 保存ファイル名のベース。フルJSONに無く、開いた
        // ファイル名が vermilion_project_ 形式でなければそこから種を
        // まく（保存メニューに見える形で入り、編集・消去できる）。
        if (typeof result.fileNameBase === 'string') {
          const seeded =
            result.mode === 'full' && !result.fileNameBase && /\.(json|zip)$/i.test(sourceLabel || '')
              ? seedFileNameBaseFromFileName(sourceLabel)
              : '';
          setFileNameBase(result.fileNameBase || seeded);
        }
        // v8.1.10: フルJSONで開き直したときは「開いたファイル」を更新する（パッチでは変えない）
        if (result.mode === 'full') setLoadedFileName(sanitizeLoadedFileName(sourceLabel || '貼付JSON'));
        if (Array.isArray(result.assetGroups)) {
          setAssetGroups(result.assetGroups);
        }
        if (Array.isArray(result.sceneGroups)) {
          setSceneGroups(result.sceneGroups);
        }
        if (Array.isArray(result.stills)) {
          setStills(result.stills);
        }
        if (Array.isArray(result.references)) {
          setReferences(result.references);
        }
        if (Array.isArray(result.vocalSectionsPatch) && result.vocalSectionsPatch.length > 0) {
          const byId = new Map(result.vocalSectionsPatch.map((p) => [p.id, p]));
          const takeIds = new Set(vocalTakes.map((t) => t.id));
          const known = new Set(vocalSections.map((s) => s.id));
          const missing = result.vocalSectionsPatch.filter((p) => !known.has(p.id)).map((p) => p.id);
          if (missing.length) result.warnings.push(`プロMIXに無い区間ID: ${missing.slice(0, 3).join(', ')}`);
          setVocalSections((prev) =>
            prev.map((s) => {
              const p = byId.get(s.id);
              if (!p) return s;
              const { id, selectedTakeId, pitchEdits, ...rest } = p;
              const next = { ...s, ...rest, ...(selectedTakeId && takeIds.has(selectedTakeId) ? { selectedTakeId } : {}) };
              if (Array.isArray(pitchEdits)) {
                // ユーザーが確認画面で決めた値は、AIの返事に同じ id が無ければ残す
                const ids = new Set(pitchEdits.map((e) => e.id));
                const kept = (s.pitchEdits || []).filter((e) => String(e.note || '').startsWith('確認画面で選択') && !ids.has(e.id));
                // 区間の外にはみ出した部分は切る
                next.pitchEdits = kept
                  .concat(pitchEdits)
                  .sort((a, b) => a.startTime - b.startTime)
                  .map((e) => ({ ...e, startTime: Math.max(e.startTime, s.startTime), endTime: Math.min(e.endTime, s.endTime) }))
                  .filter((e) => e.endTime - e.startTime >= 0.02);
              }
              return next;
            })
          );
        }
        if (Array.isArray(result.vocalReviewPatch) && result.vocalReviewPatch.length > 0) {
          setVocalReview((prev) => ({ items: result.vocalReviewPatch, nonce: (prev?.nonce || 0) + 1 }));
          setProMixModalOpen(true);
        }
        if (result.historyEntry) {
          setAiEditHistory((prev) => [...prev.slice(-49), { ...result.historyEntry, source: sourceLabel || '貼付JSON' }]);
        }

        if (selectedClipId && !result.clips.some((c) => c.id === selectedClipId)) {
          setSelectedClipId(result.clips[0]?.id || null);
        }

        // v7.0.34: 警告は先頭2件までしか本文を出さないため、3件以上ある場合は
        // 残件数を足して、見えていない警告があること自体は伝わるようにする。
        const warnSuffix =
          result.warnings.length > 0
            ? `（注意: ${result.warnings.length}件: ${result.warnings.slice(0, 2).join(' / ')}${result.warnings.length > 2 ? ` / ほかに${result.warnings.length - 2}件の警告` : ''}）`
            : '';

        let msg = '';
        if (result.mode === 'group-patch') {
          const actionLabel = result.stats.replacedExisting ? '置換' : '新規追加';
          msg = `グループパッチ適用完了 (${sourceLabel}): 「${result.stats.groupName}」を${actionLabel} (${result.stats.updatedClips}クリップ)${warnSuffix}`;
        } else if (result.mode === 'patch') {
          const parts = [];
          if (result.stats.updatedGroups > 0) parts.push(`${result.stats.updatedGroups}グループ`);
          if (result.stats.updatedClips > 0) parts.push(`${result.stats.updatedClips}クリップ更新`);
          if (result.stats.addedClips > 0) parts.push(`${result.stats.addedClips}件追加`);
          if (result.stats.deletedClips > 0) parts.push(`${result.stats.deletedClips}件削除`);
          if (result.stats.vocalSections > 0) parts.push(`プロMIX ${result.stats.vocalSections}区間の補正`);
          if (result.stats.vocalReview > 0) parts.push(`確認してほしい場面 ${result.stats.vocalReview}か所`);
          msg = `差分パッチ適用完了 (${sourceLabel}): ${parts.join('・') || '設定更新'}${warnSuffix}`;
        } else {
          msg = `素材完全一致リロード完了 (${sourceLabel}): 画像${result.stats.matchedImages}点一致 / クリップ${result.stats.totalClips}個を再読込${warnSuffix}`;
        }

        if (result.exportRequest) {
          const autoTag = result.exportRequest.autoStart ? ' → 指定設定で書き出しを自動開始します' : '';
          setProjectNotice({ type: 'success', text: `${msg}${autoTag}` });
          executeExportRequest(result.exportRequest, {
            nextClips: result.clips,
            nextDeck: result.deck,
            nextSceneGroups: result.sceneGroups,
          });
          return { ok: true, message: `${msg}${autoTag}`, exportRequest: result.exportRequest, aiGuide: result.aiGuide || null };
        }

        setProjectNotice({ type: 'success', text: msg });
        return { ok: true, message: msg, aiGuide: result.aiGuide || null };
      } catch (err) {
        const errMsg = `JSONリロードエラー: ${err.message}`;
        setProjectNotice({ type: 'error', text: errMsg });
        return { ok: false, error: errMsg };
      }
    },
    [
      stopAudioPlayback,
      audioData,
      deck,
      clips,
      bpm,
      beatOffset,
      quantizeEnabled,
      mutedLanes,
      soloLanes,
      lockedLanes,
      bgConfig,
      // v8.2.2: 抜けていると、サイズだけを変えた直後の差分パッチで
      // 前のサイズに戻ってしまう。
      stageSize,
      applyStageSize,
      exportConfig,
      groupNames,
      effectSets,
      fileNameBase,
      assetGroups,
      sceneGroups,
      selectedClipId,
      pushUndoSnapshot,
      vocalTakes,
      vocalSections,
      // v7.0.1: stills / references だけを編集した直後に差分パッチを
      // 当てると、古いクロージャの値で巻き戻っていた。依存に含める。
      stills,
      references,
    ]
  );

  const handleExportProjectJsonOnly = useCallback(() => {
    try {
      const { url, fileName } = exportProjectJson({
        audioData,
        deck,
        clips,
        bpm,
        beatOffset,
        quantizeEnabled,
        mutedLanes,
        soloLanes,
        lockedLanes,
        bgConfig,
        exportConfig,
        groupNames,
        effectSets,
        fileNameBase,
        assetGroups,
        sceneGroups,
        references,
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      const msg = `定義JSONのみ保存しました (${fileName})`;
      setProjectNotice({ type: 'success', text: msg });
      return { ok: true, message: msg };
    } catch (err) {
      const errMsg = `JSON保存エラー: ${err.message}`;
      setProjectNotice({ type: 'error', text: errMsg });
      // v6.20.33: 保存エラーイベントでヘッダーメニューを一時表示。
      flashHeaderMenu();
      return { ok: false, error: errMsg };
    }
  }, [audioData, deck, clips, bpm, beatOffset, quantizeEnabled, mutedLanes, soloLanes, lockedLanes, bgConfig, stageSize, exportConfig, groupNames, effectSets, fileNameBase, assetGroups, sceneGroups, references]);

  const handleCopyAiIntroSpec = useCallback(async () => {
    try {
      const text = buildAiIntroSpecPackage({
        audioData,
        deck,
        clips,
        bpm,
        beatOffset,
        groupNames,
        effectSets,
        sceneGroups,
        stills,
        references,
        aiEditHistory,
      });
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      const msg = `AI向けバーミリオンスタジオ説明文＋現在プロジェクト情報（${text.length.toLocaleString()}文字）をコピーしました。初見のAIに貼り付けてください。`;
      setProjectNotice({ type: 'success', text: msg });
      return { ok: true, message: msg };
    } catch (err) {
      const msg = `説明文コピーエラー: ${err.message}`;
      setProjectNotice({ type: 'error', text: msg });
      return { ok: false, error: msg };
    }
  }, [audioData, deck, clips, bpm, beatOffset, groupNames, effectSets, sceneGroups, stills, aiEditHistory, references]);

  const handleCopyAiBhsScenario = useCallback(async () => {
    try {
      const bhsText = buildVermilionBhsScenario();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(bhsText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = bhsText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      const msg = 'BraceHash Scenario (.bhs) 形式のAIナビゲーターシナリオをコピーしました！';
      setProjectNotice({ type: 'success', text: msg });
      return { ok: true, message: msg };
    } catch (err) {
      const msg = `.bhsコピーエラー: ${err.message}`;
      setProjectNotice({ type: 'error', text: msg });
      return { ok: false, error: msg };
    }
  }, []);

  const handleDownloadAiSampleZip = useCallback(
    async ({ rangeStart = 0, rangeEnd = null, soloGroupIds: sampleSoloGroupIds = null } = {}) => {
      try {
        const { url, fileName } = await exportAiSampleZip({
          audioData,
          deck,
          clips,
          bpm,
          beatOffset,
          groupNames,
          effectSets,
          sceneGroups,
          stills,
          references,
          aiEditHistory,
          rangeStart,
          rangeEnd,
          soloGroupIds: sampleSoloGroupIds,
          aiDebugQuality: exportConfig?.aiDebugQuality || 'high',
          aiDebugFps: exportConfig?.aiDebugFps || 12,
        });
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        const msg = `AI添付用サンプルZIP（${fileName}）を保存しました。ZIP対応AIへ動画と一緒に渡してください。`;
        setProjectNotice({ type: 'success', text: msg });
        return { ok: true, message: msg };
      } catch (err) {
        const msg = `サンプルZIP生成エラー: ${err.message}`;
        setProjectNotice({ type: 'error', text: msg });
        return { ok: false, error: msg };
      }
    },
    [audioData, deck, clips, bpm, beatOffset, groupNames, effectSets, sceneGroups, stills, references, aiEditHistory, exportConfig]
  );

  // v8.1.10: AI確認用動画と引き継ぎテキストの「状態の印」。両方とも同じ関数で
  // 同じ state から作る（書き出しの自動開始は setTimeout 経由で呼ばれるため、
  // 最新の描画で更新される ref から読む）。clips / deckMap だけは書き出し側の
  // 差し替え（パッチ適用直後の nextClips）を優先する。
  const aiStateMarkInputsRef = useRef(null);
  aiStateMarkInputsRef.current = {
    clips,
    deckMap,
    audioData,
    bpm,
    beatOffset,
    stageSize,
    bgConfig,
    effectSets,
    fileNameBase,
    loadedFileName,
    aiEditHistory,
  };
  const makeAiStateMark = ({ clipsOverride = null, deckMapOverride = null } = {}) => {
    const cur = aiStateMarkInputsRef.current || {};
    try {
      return buildAiStateMark({
        ...cur,
        clips: Array.isArray(clipsOverride) ? clipsOverride : cur.clips,
        deckMap: deckMapOverride || cur.deckMap,
      });
    } catch (err) {
      console.warn('[VERMILION] 状態の印を作れませんでした（印なしで続行）:', err);
      return null;
    }
  };

  const handleBuildAiPrompt = useCallback(
    ({
      rangeStart,
      rangeEnd,
      onlyUnlocked = false,
      soloGroupIds: promptSoloGroupIds = null,
      targetScopeLabel = '',
      includeFullSpec = false,
    } = {}) => {
      return buildAiLoopPromptPackage({
        audioData,
        clips,
        deckMap,
        deck,
        bpm,
        beatOffset,
        rangeStart,
        rangeEnd,
        onlyUnlocked,
        lockedLanes,
        mutedLanes,
        bgConfig,
        soloGroupIds: promptSoloGroupIds,
        targetScopeLabel,
        aiEditHistory,
        references,
        effectSets,
        fileNameBase,
        includeFullSpec,
        fullSpecText: includeFullSpec ? AI_FULL_SPEC_TEXT : '',
        appVersion: APP_VERSION,
        aiTextOnly: Boolean(exportConfig?.aiTextOnly),
        stateMark: makeAiStateMark(), // v8.1.10
      });
    },
    [audioData, clips, deckMap, deck, bpm, beatOffset, lockedLanes, mutedLanes, bgConfig, aiEditHistory, references, effectSets, fileNameBase, loadedFileName, stageSize, exportConfig]
  );

  // v6.20.31: `installedSource` (optional) is a completed streaming
  // install (zipStreamInstall.js) for a server project ZIP. The file
  // argument is then only a { name, size } descriptor — the bytes live
  // in IndexedDB — and the package is known to be a project ZIP, so
  // the JSZip inspection is skipped and importProjectZip reads through
  // the install instead. File/DnD callers never pass it.
  // v7.0.40: import 結果をエディタ state へ反映する共通処理。
  // 通常の完了時適用と、プレイヤーフローの早期適用 (読み込み継続中)
  // の両方から使う。early の場合は読み込みログの節目を早期側の文言に
  // する以外は同一の反映を行う。
  const applyImportedProjectState = (imported, { early = false, sourceFileName = undefined } = {}) => {
    appendLoadLogLine(early ? '[プレイヤー] 早期状態の反映 開始' : '[読込] import 完了・状態反映 開始');
    if (!early) {
      setLoadLogStage('imported');
      markLoadPhaseMilestone('imported');
    }
    setAudioData(imported.audioData);
    setDeck(imported.deck);
    setClips(imported.clips);
    setHistoryPast([]);
    setHistoryFuture([]);
    setBpm(imported.bpm);
    setBeatOffset(imported.beatOffset);
    setQuantizeEnabled(imported.quantizeEnabled);
    setMutedLanes(imported.mutedLanes);
    setSoloLanes(imported.soloLanes || [false, false, false, false]);
    setLockedLanes(imported.lockedLanes);
    setBgConfig(imported.bgConfig || { c1: '#09090b', c2: '#09090b' });
    applyStageSize(imported.stageSize);
    setExportConfig((prev) => ({
      ...prev,
      ...(imported.exportConfig || { fps: EXPORT_FPS, bitrate: 6_000_000 }),
    }));
    setGroupNames(imported.groupNames || {});
    setEffectSets(imported.effectSets || {});
    setFileNameBase(imported.fileNameBase || '');
    if (sourceFileName !== undefined) setLoadedFileName(sanitizeLoadedFileName(sourceFileName)); // v8.1.10
    setAssetGroups(Array.isArray(imported.assetGroups) ? imported.assetGroups : []);
    setSceneGroups(Array.isArray(imported.sceneGroups) ? imported.sceneGroups : []);
    setStills(Array.isArray(imported.stills) ? imported.stills : []);
    setReferences(Array.isArray(imported.references) ? imported.references : []);
    // v7.0.29: AAC キャッシュの保持者を引き継ぐ (信用はせず、使う
    // 側が毎回キー照合で検証する)。キャッシュの無いプロジェクトを
    // 開けば保持者は空になる。
    audioCacheHolderRef.current = imported.audioCache
      ? {
          descriptor: imported.audioCache.descriptor,
          blob: imported.audioCache.blob || null,
          entryRef: imported.audioCache.entryRef || null,
          blobKey: null,
        }
      : null;
    // v8.0.0: MIDI メインならミラー素材を保証する (無ければ作る)。
    // ベイクキャッシュ保持者は新しいプロジェクト用に空にする。
    midiBakeCacheHolderRef.current = null;
    if (imported.audioData?.kind === 'midi') syncMidiMirrorAsset(imported.audioData);
    setAiEditHistory(Array.isArray(imported.aiEditHistory) ? imported.aiEditHistory : []);
    setSoloGroupIds(null);
    setActiveGroupPreview(null);
    setAutoSaveBanner(null);
    autoSaveReadyRef.current = true;
    setSelectedClipId(imported.clips[0]?.id || null);
    setCurrentTime(0);
    appendLoadLogLine(early ? '[プレイヤー] 早期状態の反映 完了' : '[読込] 状態反映 完了');
    setLoadLogStage('applied');
    markLoadPhaseMilestone('applied');
  };

  const loadProjectFromFile = async (file, onDone = null, installedSource = null, loadOptions = {}) => {
    if (!file) return;
    stopAudioPlayback();
    // v6.20.35: block playback from here until the load settles.
    beginPlaybackBlock();
    const startedAt = performance.now();
    // v7.0.40: プレイヤーフローの読み込みごとに早期適用の状態を戻す。
    if (loadOptions.playerEarly) {
      playerEarlyAppliedRef.current = false;
      playerStartedRef.current = false;
      playerPromptDismissedRef.current = false;
      setPlayerStarted(false);
      setPlayerLoadError('');
      setPlayerPromptOpen(false);
    }

    const isJsonFile =
      /\.json$/i.test(file.name) ||
      (file.type && file.type.toLowerCase().includes('json'));

    if (isJsonFile) {
      setLoadState({
        active: true,
        progress: 0.35,
        fileName: file.name,
        step: 'JSON定義ファイルを読み込み中...',
        detail: `${(file.size / 1024).toFixed(1)} KB`,
        startedAt,
      });
      try {
        await new Promise((r) => setTimeout(r, 0));
        const text = await file.text();
        setLoadState((s) => ({ ...s, progress: 0.75, step: 'タイムライン定義を適用中...' }));
        await new Promise((r) => setTimeout(r, 0));
        handleApplyJsonText(text, { sourceLabel: file.name });
        // v6.20.35: applied — lift the playback block once settled.
        schedulePlaybackUnblock();
      } catch (err) {
        // v6.20.35: nothing was applied; the previous state (if
        // any) stays playable, so lift the block at once.
        cancelPlaybackBlock();
        setProjectNotice({ type: 'error', text: `JSON読込エラー: ${err.message}` });
      } finally {
        setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
        if (onDone) onDone();
      }
      return;
    }

    // v6.20.8: session load log — auto-check from the ZIP size alone for
    // now; importProjectZip's onEstimate may still turn it on (entry /
    // asset counts) unless the user toggles the checkbox manually.
    const autoRecordLog = shouldAutoRecordLoadLog({ zipSize: file.size });
    loadLogUserSetRef.current = false;
    loadLogEnabledRef.current = autoRecordLog;
    loadLogLinesRef.current = [];
    // v6.20.12: a new load supersedes any pending deferred finish of
    // the previous load (its record is replaced on the next line).
    // v6.20.13: the recorder itself is kept — it may be the session
    // watchdog. This load starts unrecorded; if recording turns on,
    // startLoadLogRecorder transitions the watchdog's record into
    // this load at the first phase line.
    clearLoadLogFinishTimer();
    loadLogLoadActiveRef.current = false;
    setLoadState({
      active: true,
      progress: 0.02,
      fileName: file.name,
      step: 'プロジェクトZIPを読み込み準備中...',
      detail: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
      startedAt,
      logLines: [],
      recordLog: autoRecordLog,
    });
    setProjectNotice({ type: 'info', text: `プロジェクトを読み込み中... (${file.name})` });

    // v6.20.35: the finally below settles the playback block —
    // success schedules the lift (same +5 s 'stable' point as the
    // load log), failure cancels it at once.
    let zipLoadFailed = false;
    try {
      // v6.20.31: a streaming install already knows its package type
      // (project) and needs no JSZip handle.
      let pkgType = 'project';
      let preloadedZip = null;
      if (!installedSource) {
        const inspected = await inspectZipPackageWithHandle(file);
        pkgType = inspected.type;
        preloadedZip = inspected.zip;
      }
      if (pkgType === 'assets-pack') {
        const res = await importAssetPackZip(file, deck, {
          replaceOnlyMatched: false,
          onProgress: ({ progress, step, detail }) => {
            setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
          },
        });
        setDeck(res.deck);
        if (Array.isArray(res.importedAssetGroups) && res.importedAssetGroups.length > 0) {
          setAssetGroups((prev) => {
            const byId = new Map(prev.map((g) => [g.id, g]));
            res.importedAssetGroups.forEach((g) => byId.set(g.id, g));
            return Array.from(byId.values());
          });
        }
        setProjectNotice({
          type: 'success',
          text: `素材パック読込完了 (${file.name}): ${res.replacedCount}点差し替え / ${res.addedCount}点新規追加（タイミング・KF維持）`,
        });
        return;
      }
      if (pkgType === 'rig-pack') {
        await handleImportRigPackZip(file, preloadedZip);
        return;
      }

      if (pkgType === 'patch-pack') {
        const res = await importPatchPackZip(
          file,
          {
            audioData,
            deck,
            clips,
            bpm,
            beatOffset,
            quantizeEnabled,
            mutedLanes,
            soloLanes,
            lockedLanes,
            bgConfig,
            exportConfig,
            groupNames,
            effectSets,
            fileNameBase,
            assetGroups,
            sceneGroups,
            stills,
            references,
          },
          {
            preloadedZip,
            onProgress: ({ progress, step, detail }) => {
              setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
            },
          }
        );
        pushUndoSnapshot(clips);
        if (res.deck !== deck) setDeck(res.deck);
        setClips(res.clips);
        setBpm(res.bpm);
        setBeatOffset(res.beatOffset);
        setQuantizeEnabled(res.quantizeEnabled);
        setMutedLanes(res.mutedLanes);
        setSoloLanes(res.soloLanes);
        setLockedLanes(res.lockedLanes);
        setBgConfig(res.bgConfig);
        applyStageSize(res.stageSize, { explicit: false });
        setExportConfig((prev) => ({ ...prev, ...res.exportConfig }));
        if (res.groupNames && typeof res.groupNames === 'object') setGroupNames(res.groupNames);
        if (res.effectSets && typeof res.effectSets === 'object') setEffectSets(res.effectSets);
        if (typeof res.fileNameBase === 'string') setFileNameBase(res.fileNameBase);
        if (Array.isArray(res.assetGroups)) setAssetGroups(res.assetGroups);
        if (Array.isArray(res.sceneGroups)) setSceneGroups(res.sceneGroups);
        if (Array.isArray(res.stills)) setStills(res.stills);
        if (Array.isArray(res.references)) setReferences(res.references);

        const parts = [];
        if (res.replacedAssets > 0) parts.push(`素材${res.replacedAssets}点差し替え`);
        if (res.addedAssets > 0) parts.push(`素材${res.addedAssets}点追加`);
        if (res.stats.updatedGroups > 0) parts.push(`${res.stats.updatedGroups}グループ`);
        if (res.stats.updatedClips > 0) parts.push(`${res.stats.updatedClips}クリップ更新`);
        if (res.stats.addedClips > 0) parts.push(`${res.stats.addedClips}件追加`);
        if (res.stats.deletedClips > 0) parts.push(`${res.stats.deletedClips}件削除`);
        const autoTag = res.exportRequest?.autoStart ? ' → 指定設定で書き出しを自動開始します' : '';
        if (res.historyEntry) {
          setAiEditHistory((prev) => [...prev.slice(-49), { ...res.historyEntry, source: file.name }]);
        }
        const noticeMsg = `AIパッチZIP適用完了 (${file.name}): ${parts.join('・') || '設定更新'}${autoTag}`;
        setProjectNotice({ type: 'success', text: noticeMsg });

        if (res.exportRequest) {
          executeExportRequest(res.exportRequest, {
            nextClips: res.clips,
            nextDeck: res.deck,
            nextSceneGroups: res.sceneGroups,
          });
        }
        if (onDone) onDone({ message: noticeMsg, exportRequest: res.exportRequest, aiGuide: res.aiGuide || null });
        return;
      }

      if (pkgType === 'group-patch') {
        const res = await importGroupPatchFile(
          file,
          { audioData, deck, clips, groupNames, effectSets, fileNameBase },
          {
            onProgress: ({ progress, step, detail }) => {
              setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
            },
          }
        );
        pushUndoSnapshot(clips);
        setDeck(res.deck);
        setClips(res.clips);
        setGroupNames(res.groupNames || {});
        if (res.effectSets && typeof res.effectSets === 'object') setEffectSets(res.effectSets);
        if (typeof res.fileNameBase === 'string') setFileNameBase(res.fileNameBase);
        setProjectNotice({
          type: 'success',
          text: `グループパッチZIP読込完了 (${file.name}): ${res.updatedGroups}グループ (${res.updatedClips}クリップ) / 素材差し替え${res.replacedAssets}・追加${res.addedAssets}`,
        });
        return;
      }

      // v6.20.29: 経路を明記した開始行（復元経路の同名行と対になる・記録のみ）
      appendLoadLogLine('[読込] 開始 (経路=新規)');
      const imported = await importProjectZip(file, {
        preloadedZip,
        preloadedSource: installedSource,
        // v7.0.40: プレイヤーフローでは、読み込み継続中に再生可能に
        // なった時点で早期状態を反映し、再生確認ダイアログを出す。
        onPlayable: loadOptions.playerEarly
          ? (earlyState) => {
              applyImportedProjectState(earlyState, { early: true, sourceFileName: file.name });
              playerEarlyAppliedRef.current = true;
              setPlayerPromptOpen(true);
              appendLoadLogLine('[プレイヤー] 再生可能になったため再生確認を表示');
            }
          : undefined,
        onEstimate: (estimate) => {
          // v6.20.8: entry / asset counts can still auto-enable the
          // session load log, unless the user already toggled it.
          if (loadLogUserSetRef.current || loadLogEnabledRef.current) return;
          if (shouldAutoRecordLoadLog(estimate)) {
            loadLogEnabledRef.current = true;
            setLoadState((s) => ({ ...s, recordLog: true }));
          }
        },
        onProgress: ({ progress, step, detail, log }) => {
          setLoadState((s) => ({
            ...s,
            progress,
            step: step || s.step,
            detail: detail !== undefined ? detail : s.detail,
            // v6.20.6: 読込フェーズのテキストログ（落ちた場合は最後の行が実行中フェーズを示す）
            ...(log
              ? { logLines: [...(s.logLines || []), ...(Array.isArray(log) ? log : [log])].slice(-9) }
              : {}),
          }));
          // v6.20.8: mirror phase lines + throttled progress into the
          // persisted session log while recording is enabled.
          if (log) {
            const newLines = Array.isArray(log) ? log : [log];
            loadLogLinesRef.current = [...loadLogLinesRef.current, ...newLines].slice(-50);
            if (loadLogEnabledRef.current && !loadLogLoadActiveRef.current) {
              startLoadLogRecorder(file.name);
            }
            if (loadLogLoadActiveRef.current && loadLogRecorderRef.current) {
              newLines.forEach((l) => loadLogRecorderRef.current.line(l));
            }
          }
          if (loadLogLoadActiveRef.current && loadLogRecorderRef.current) {
            const itemMatch = /\((\d+)\s*\/\s*(\d+)\)/.exec(step || '');
            loadLogRecorderRef.current.progress(
              `${step || ''}${detail ? ` (${detail})` : ''}`,
              itemMatch ? Number(itemMatch[1]) : null
            );
          }
          const pct = Math.round((progress || 0) * 100);
          setProjectNotice({
            type: 'info',
            text: `読込中 ${pct}% — ${step}${detail ? ` (${detail})` : ''}`,
          });
        },
      });

      // v7.0.40: プレイヤーフローで早期状態を適用済み、かつ再生が
      // 始まっている場合は、最終状態で差し替えない (再生位置と
      // 再生中の音源を壊さないため)。早期状態の素材は同一オブジェ
      // クトへ到着分が充足済みで内容は最終状態と一致する。差し替え
      // ない場合も、リファレンスと AAC キャッシュ保持者だけは
      // 最終状態へ追いつかせる (どちらも再生に干渉しない)。
      if (loadOptions.playerEarly && playerEarlyAppliedRef.current && playerStartedRef.current) {
        setReferences(Array.isArray(imported.references) ? imported.references : []);
        audioCacheHolderRef.current = imported.audioCache
          ? {
              descriptor: imported.audioCache.descriptor,
              blob: imported.audioCache.blob || null,
              entryRef: imported.audioCache.entryRef || null,
              blobKey: null,
            }
          : null;
        appendLoadLogLine('[プレイヤー] 再生中のため最終状態の差し替えを省略 (早期状態へ到着分が充足済み)');
        setLoadLogStage('applied');
        markLoadPhaseMilestone('applied');
      } else {
        applyImportedProjectState(imported, { sourceFileName: file.name });
      }

      const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
      // v6.20.29: 初回描画の行と節目は rAF を2回通した後に記録する
      // （従来は状態反映の直後に同期的に書いており、実描画を含んで
      // いなかった）。復元経路と共通の markLoadFirstRenderDone を使う。
      markLoadFirstRenderDone(startedAt);
      // v6.20.12: do NOT finish the load log here. The record stays
      // unfinished (stage 'applied') until the project has survived
      // a few seconds past this point; a tab death in the apply /
      // first-render window then still surfaces as a recovery popup
      // on the next boot instead of being marked done.
      scheduleLoadLogFinish(Number(elapsedSec));
      const warnSuffix =
        imported.warnings.length > 0 ? `（注意: ${imported.warnings.length}件の参照警告）` : '';
      setProjectNotice({
        type: 'success',
        text: `読込完了 (${elapsedSec}秒): 素材${imported.deck.length}点 / クリップ${imported.clips.length}個${warnSuffix}`,
      });
      // v6.20.33: 読込完了イベントでヘッダーメニューを一時表示。
      flashHeaderMenu();
      if (loadOptions.playerEarly) {
        // v7.0.40: プレイヤーフローでは MP3 変換ダイアログを出さない
        // (編集系の提案を再生面に重ねない)。早期に再生可能になって
        // いなかった場合と、「あとで」を選んでいた場合は、完了した
        // 今が再生可能になった時点なので、ここで確認を出す。
        if (!playerStartedRef.current) {
          setPlayerPromptOpen(true);
        }
      } else {
        // v7.0.36: MP3でない単一音源なら変換ダイアログを出す（候補で
        // なければ何も起きない）。
        void maybePromptMp3Convert(imported.audioData);
      }
    } catch (err) {
      zipLoadFailed = true;
      // v6.20.8: a caught error was already surfaced in-page, so drop the
      // session load log instead of reporting it as a crash on next boot.
      discardLoadLogRecorder();
      pushDebugLog('error', `ZIP読込エラー: ${err.message}`, err?.stack || '');
      setProjectNotice({
        type: 'error',
        text: `ZIP読込エラー: ${err.message}`,
      });
      // v7.0.40: プレイヤーフローで早期適用の後に失敗したら、再生を
      // 止めてプレイヤー面に失敗を表示する (早期状態は先行表示用で
      // 正ではないため、再生を続けない)。
      if (loadOptions.playerEarly && playerEarlyAppliedRef.current) {
        stopAudioPlayback();
        setFullscreenOpen(false);
        setPlayerPromptOpen(false);
        setPlayerLoadError(`読み込みに失敗しました: ${err.message}`);
      }
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      // v6.20.35: settle the playback block (see zipLoadFailed).
      if (zipLoadFailed) cancelPlaybackBlock();
      else schedulePlaybackUnblock();
      if (onDone) onDone();
    }
  };

  const handleLoadProjectZip = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (/\.psd$/i.test(file.name)) {
      try {
        setProjectNotice({ type: 'info', text: `PSDファイルを解析してリグへ変換中... (${file.name})` });
        await handleImportPsdRig(file, { maxDim: 1280 });
        setRigModalOpen(true);
      } catch (err) {
        setProjectNotice({ type: 'error', text: `PSD読込エラー: ${err.message}` });
      } finally {
        e.target.value = '';
      }
      return;
    }
    pushDebugLog('info', `ローカル読込開始: ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)}MB)`);
    await loadProjectFromFile(file, () => {
      e.target.value = '';
    });
  };

  const handleLoadRemoteProjectZip = async (zipUrl, zipName = 'project.zip') => {
    if (!zipUrl) return;
    setRemoteZipPrompt(null);
    // v6.20.35: the download phase is part of the load; block
    // playback from here (loadProjectFromFile re-arms it, and its
    // own settle / cancel runs when it delegates back).
    beginPlaybackBlock();
    const startedAt = performance.now();
    pushDebugLog('info', `サーバーZIP取得開始: ${zipName}`, zipUrl);
    setLoadState({
      active: true,
      progress: 0.05,
      fileName: zipName || 'project.zip',
      step: 'サーバーからプロジェクトZIPをダウンロード中...',
      detail: '',
      startedAt,
    });
    setProjectNotice({ type: 'info', text: `プロジェクトZIPをダウンロード中... (${zipName})` });
    try {
      // v6.20.31: streaming install first. The archive is decompressed
      // entry by entry into IndexedDB WHILE it downloads, so the whole
      // ZIP is never held in RAM (the classic flow below kept it as a
      // Blob, inside JSZip, and again as the entry store's ArrayBuffer).
      // Anything the sequential parser cannot handle — data-descriptor
      // entries, unknown methods, no stream APIs, an IndexedDB failure —
      // falls back to the classic fetch-and-load below, unchanged.
      // v7.0.40: ライブ読込の import Promise (フォールバック時に
      // 破棄の完了を待つため、ブロックの外からも見える場所に置く)。
      let liveImportPromise = null;
      if (isStreamInstallSupported()) {
        let installed = null;
        // v7.0.40: ライブ読込。project.json が到着した時点で import を
        // 開始し、ダウンロードと構築を重ねる (早期構築)。編集モード
        // では最終状態だけを反映し、プレイヤーモードでは再生可能に
        // なった時点で早期適用 + 再生確認まで進める。
        let liveImportSource = null;
        try {
          installed = await streamInstallZipFromUrl(zipUrl, {
            onInstallStart: (live) => {
              liveImportSource = live;
            },
            onEntryInstalled: (name) => {
              if (liveImportPromise || !liveImportSource) return;
              if (!/(^|\/)project\.json$/i.test(name)) return;
              liveImportPromise = loadProjectFromFile(
                { name: zipName || 'project.zip', size: 0 },
                null,
                { liveSource: liveImportSource },
                { playerEarly: playerMode }
              );
              // Errors are surfaced inside loadProjectFromFile; keep
              // the rejection handled until the await below.
              liveImportPromise.catch(() => {});
            },
            onProgress: ({ receivedBytes, totalBytes: total }) => {
              if (window.StudioHubs?.progress && zipUrl.startsWith(window.location.origin+'/official/'))return;
              setLoadState((s) => {
                if (!s.active) return s;
                const receivedMb = (receivedBytes / (1024 * 1024)).toFixed(1);
                return {
                  ...s,
                  progress:
                    total > 0
                      ? Math.min(0.3, 0.05 + (0.25 * receivedBytes) / total)
                      : s.progress,
                  detail: total > 0 ? `${receivedMb} / ${(total / (1024 * 1024)).toFixed(1)} MB` : `${receivedMb} MB`,
                };
              });
            },
          });
        } catch (err) {
          if (!isStreamInstallFallback(err)) throw err;
          pushDebugLog('info', `ストリーミング展開から通常読込へフォールバック: ${err.reason || err.message}`);
          installed = null;
        }
        if (installed) {
          const pkgType = await packageTypeFromInstalled(installed);
          if (pkgType === 'project') {
            pushDebugLog(
              'info',
              `ストリーミングインストール完了: ${installed.entries.size}エントリ (${(installed.receivedBytes / (1024 * 1024)).toFixed(2)}MB)`
            );
            if (liveImportPromise) {
              // v7.0.40: the live import started at project.json's
              // arrival IS this load — just wait for it to finish.
              await liveImportPromise;
            } else {
              await loadProjectFromFile(
                { name: zipName || 'project.zip', size: installed.receivedBytes },
                null,
                installed,
                { playerEarly: playerMode }
              );
            }
            pushDebugLog('success', `サーバーZIP読込完了: ${zipName}`);
            return;
          }
          // Only plain project ZIPs open from an install; every other
          // package kind keeps the classic path (and its importers).
          pushDebugLog('info', `プロジェクトZIPではないため通常読込へフォールバック (種別: ${pkgType})`);
          await discardInstalledZip(installed);
        }
      }
      // v7.0.40: ライブ読込が始まっていた場合は、その破棄が終わって
      // から通常経路で読み直す (状態反映が競合しないように)。
      if (liveImportPromise) {
        await liveImportPromise.catch(() => {});
        liveImportPromise = null;
      }
      const res = await fetch(zipUrl, { credentials: 'same-origin' });
      pushDebugLog('info', `HTTPレスポンス: ${res.status} (${res.headers.get('content-type') || 'unknown'})`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      pushDebugLog('info', `ZIPダウンロード完了: ${(blob.size / (1024 * 1024)).toFixed(2)}MB`);
      const file = new File([blob], zipName || 'project.zip', { type: blob.type || 'application/zip' });
      // v7.0.40: プレイヤーモードでは通常経路でも、完了時点で再生
      // 確認を出す (早期構築が無い経路の受け皿)。
      await loadProjectFromFile(file, null, null, { playerEarly: playerMode });
      pushDebugLog('success', `サーバーZIP読込完了: ${zipName}`);
    } catch (err) {
      // v6.20.35: the fetch / install failed before any load was
      // applied (errors inside loadProjectFromFile are handled
      // there and never reach this catch).
      cancelPlaybackBlock();
      pushDebugLog('error', `プロジェクトZIP取得エラー: ${err.message}`, err?.stack || '');
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      setProjectNotice({ type: 'error', text: `プロジェクトZIPの取得に失敗しました: ${err.message}` });
    }
  };

  // v8.1.4: 公式サンプル。ハブベース (既定は location.origin のルート)
  // の ?api=samples から一覧を取得してモーダルに出し、選択されたら
  // 既存のリモート ZIP 読込経路 (project.json 先行・ストリーミング
  // 早期構築) で開く。取得失敗・0件・形式不正は理由を表示して終わる
  // (無言で固まらない)。開いたサンプルの編集は端末側の自動保存行きで、
  // ハブへ書き戻す経路は付けない。
  const getHubBase = () => window.StudioHubs ? window.location.origin + "/official/" : defaultHubBase(window.location.origin);
  const cancelHubList = () => {
    const task = activeList.current;
    activeList.current = null;
    if (!task) return;
    clearTimeout(task.timer);
    task.ctrl.abort();
    if (task.ticket) window.StudioHubs?.cancelList(task.ticket);
  };
  const closeHub = () => { ++hubRequest.current; cancelHubList(); setHubSamplesModal(null); };
  const openHubSamples = async () => {
    const request = ++hubRequest.current;
    cancelHubList();
    const base = getHubBase();
    const ctrl = new AbortController();
    const task = {ctrl};
    activeList.current = task;
    try {
      const ticket = task.ticket = window.StudioHubs?.beginList?.() || '';
      setHubSamplesModal({status:'loading', ticket, request});
      pushDebugLog('info', '公式サンプル一覧を取得中...');
      task.timer = setTimeout(() => {
        if (request !== hubRequest.current) return;
        ++hubRequest.current;
        cancelHubList();
        setHubSamplesModal({status:'error',message:'ハブからの受信が30秒以内に完了しませんでした。通信状態を確認してください。'});
      }, 30000);
      const samples = await fetchHubSamples(base, (url, opts) =>
        fetch(ticket ? url+'&request='+encodeURIComponent(ticket) : url, {...opts,signal:ctrl.signal}));
      if (request !== hubRequest.current) return;
      pushDebugLog('success', '公式サンプル一覧を取得 '+samples.length+'件');
      setHubSamplesModal(samples.length ? {status:'ready',samples} : {status:'empty'});
    } catch (err) {
      if (request !== hubRequest.current) return;
      const reason = sampleFailure(sampleSnapshot(task.ticket)) || err?.message || 'ハブに接続できませんでした。';
      pushDebugLog('error', '公式サンプル一覧の取得に失敗 '+reason);
      setHubSamplesModal({status:'error',message:reason});
    } finally {
      clearTimeout(task.timer);
      if (activeList.current === task) activeList.current=null;
    }
  };
  const handlePickHubSample = async (sample) => {
    const url3 = resolveSampleUrl(getHubBase(), sample);
    const api = window.StudioHubs;
    if (api) {
      if (window.vcSampleAnswer) return;
      const approved = await new Promise((resolve) => {
        window.vcSampleAnswer = (ok) => {
          delete window.vcSampleAnswer;
          resolve(ok);
        };
        try {
          api.request(sample.url);
        } catch {
          window.vcSampleAnswer(false);
        }
      });
      if (!approved) return;
      window.vcNewProject?.();
    }
    closeHub();
    if (!url3) {
      setProjectNotice({ type: "error", text: "\u30B5\u30F3\u30D7\u30EB\u306EURL\u3092\u89E3\u6C7A\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F" });
      return;
    }
    pushDebugLog("info", `\u516C\u5F0F\u30B5\u30F3\u30D7\u30EB\u3092\u958B\u304F: ${sample.title}`, url3);
    if (api?.progress) setSampleTicket(sample.url);
    try {
      await handleLoadRemoteProjectZip(url3, sample.file);
    } finally {
      setSampleTicket(null); api?.finished();
    }
  };
  useEffect(() => {
    if (remoteZipInitRef.current) return;
    if (!initialProjectZipUrl) return;
    remoteZipInitRef.current = true;
    const displayName = initialProjectZipName || 'project.zip';
    pushDebugLog('info', `固定ページZIP検出: ${displayName} (autoLoad=${initialProjectAutoLoad})`, initialProjectZipUrl);
    // v7.0.40: プレイヤーモードは自動読み込みが前提 (確認プロンプト
    // は出さず、再生可能になった時点で再生確認ダイアログを出す)。
    if (initialProjectAutoLoad || playerMode) {
      handleLoadRemoteProjectZip(initialProjectZipUrl, displayName);
    } else {
      setRemoteZipPrompt({ url: initialProjectZipUrl, name: displayName });
    }
  }, [initialProjectZipUrl, initialProjectZipName, initialProjectAutoLoad, playerMode]);

  const handlePadDown = (asset) => {
    if (!audioData) return;
    // v8.0.0: MIDI ステージ素材のパッドは、曲頭から全尺のステージ
    // クリップを L1 へ置く専用動作にする (通常のタップ配置だと
    // 2拍だけの断片になってしまうため)。
    if (asset?.mediaType === 'midi') {
      if (lockedLanes[0]) {
        setProjectNotice({ type: 'error', text: '配置先レーン (L1) がロックされています' });
        return;
      }
      const newId = `midiclip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const dur = Math.max(0.1, Math.min(Number(asset.duration) || audioData.duration, audioData.duration));
      const newClip = {
        id: newId,
        assetId: asset.id,
        lane: 0,
        zIndex: getDefaultZIndexForLane(0, false),
        startTime: 0,
        endTime: dur,
        isMidiStage: true,
        fitMode: 'contain',
        transitionIn: 'cut',
        transitionDuration: 0.16,
        fadeOutDuration: 0,
        blendMode: 'source-over',
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
        audioReactive: { zoom: 0, glow: 0 },
        keyframes: [],
      };
      commitClips((prev) => [...prev, newClip]);
      setSelectedClipId(newId);
      setProjectNotice({
        type: 'success',
        text: `MIDIステージ「${asset.name}」を L1 に配置しました (FXタブでパート音量・ミュート・背景を変更できます)`,
      });
      return;
    }
    if (lockedLanes[activeLane]) return;
    // Decode a lazily-registered SE as soon as its pad is hit so the placed
    // clip (and any immediate re-hit) can sound without waiting for the
    // playhead lookahead to reach it.
    if (asset?.isAudio) void ensureAudioBuffer(asset);
    // v7.0.9: same for a lazily-restored video — start extracting its
    // frames as soon as its pad is hit (fire-and-forget; the clip's
    // duration already came from the archive metadata).
    if (asset?.isVideo) ensureVideoFramesAndRefresh(asset, { retry: true });
    const snapped = quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled);
    const maxDur = audioData.duration;
    const beatDur = 60 / Math.max(40, bpm);

    if (padMode === 'switch') {
      const newId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      commitClips((prev) => {
        const updated = prev.map((c) => {
          if (c.lane === activeLane && c.startTime < snapped && c.endTime > snapped) {
            return { ...c, endTime: Math.max(c.startTime + 0.05, snapped) };
          }
          return c;
        });
        const newClip = {
          id: newId,
          assetId: asset.id,
          lane: activeLane,
          zIndex: getDefaultZIndexForLane(activeLane, Boolean(asset.textStyle)),
          startTime: snapped,
          endTime: Math.min(maxDur, snapped + (asset.isVideo || asset.isAudio ? Math.max(0.15, Math.min(MAX_SHORT_MEDIA_SEC, asset.duration || 1.5)) : beatDur * 2)),
          volume: 1,
          ...(asset.isVideo ? { videoLoopMode: 'fit', videoTrimStart: 0, videoTrimEnd: Number((asset.duration || 1).toFixed(3)) } : {}),
          fitMode: 'contain',
          transitionIn: 'zoomIn',
          transitionDuration: 0.14,
          fadeOutDuration: 0,
          blendMode: 'source-over',
          ...(asset.textStyle
            ? { textStyle: { ...asset.textStyle }, textAnim: 'popChars', animSpeed: 1 }
            : {}),
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          opacity: 1,
          flipX: false,
          flipY: false,
          filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
          audioReactive: { zoom: 0, glow: 0 },
          keyframes: [],
        };
        return [...updated, newClip];
      });
      setSelectedClipId(newId);
    } else {
      const newId = `hold-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      holdClipRef.current = { id: newId, startTime: snapped };
      const newClip = {
        id: newId,
        assetId: asset.id,
        lane: activeLane,
        zIndex: getDefaultZIndexForLane(activeLane, Boolean(asset.textStyle)),
        startTime: snapped,
        endTime: Math.min(maxDur, snapped + 0.25),
        fitMode: 'contain',
        transitionIn: 'flash',
        transitionDuration: 0.1,
        fadeOutDuration: 0.05,
        blendMode: 'source-over',
        ...(asset.textStyle
          ? { textStyle: { ...asset.textStyle }, textAnim: 'none', animSpeed: 1 }
          : {}),
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
        audioReactive: { zoom: 0, glow: 0 },
        keyframes: [],
      };
      commitClips((prev) => [...prev, newClip]);
      setSelectedClipId(newId);
    }
  };

  const handlePadUp = () => {
    if (padMode !== 'hold' || !holdClipRef.current) return;
    const { id, startTime } = holdClipRef.current;
    const endSnapped = Math.max(startTime + 0.08, quantizeTime(currentTime, bpm, beatOffset, quantizeEnabled));
    setClips((prev) =>
      prev.map((c) => (c.id === id ? { ...c, endTime: Math.min(audioData?.duration || 30, endSnapped) } : c))
    );
    holdClipRef.current = null;
  };

  // Split selected clip at playhead
  const handleSplitClip = () => {
    if (!selectedClip || lockedLanes[selectedClip.lane]) return;
    if (!(currentTime > selectedClip.startTime + 0.05 && currentTime < selectedClip.endTime - 0.05)) return;

    const splitT = Number(currentTime.toFixed(4));
    const relSplit = splitT - selectedClip.startTime;
    const midTransform = evaluateClipTransform(selectedClip, splitT);
    const midColorKeys = evaluateClipColorKeys(selectedClip, splitT);
    const midFilters = evaluateClipFilters(selectedClip, splitT);
    const midZ = Math.round(evaluateClipZIndex(selectedClip, splitT));
    const midZMode = evaluateClipZMode(selectedClip, splitT);
    const hasColorKeyKfs = (selectedClip.keyframes || []).some((k) => Array.isArray(k.colorKeys));
    const hasFilterKfs = (selectedClip.keyframes || []).some((k) => k.filters && typeof k.filters === 'object');
    const hasZKfs = (selectedClip.keyframes || []).some((k) => k.zIndex !== undefined);

    const kfs = (selectedClip.keyframes || []).slice().sort((a, b) => a.time - b.time);
    const leftKfs = kfs.filter((k) => k.time < relSplit);
    const rightKfs = kfs
      .filter((k) => k.time > relSplit)
      .map((k) => ({
        ...k,
        id: `${k.id}-r`,
        time: Number((k.time - relSplit).toFixed(4)),
        colorKeys: Array.isArray(k.colorKeys) ? k.colorKeys.map((ck) => ({ ...ck })) : undefined,
      }));

    if (kfs.length > 0) {
      leftKfs.push({
        id: `kf-split-l-${Date.now()}`,
        time: Number(relSplit.toFixed(4)),
        x: Math.round(midTransform.x),
        y: Math.round(midTransform.y),
        scale: Number(midTransform.scale.toFixed(3)),
        rotation: Math.round(midTransform.rotation),
        opacity: Number(midTransform.opacity.toFixed(3)),
        easing: 'linear',
        ...(hasZKfs ? { zIndex: midZ, zMode: midZMode } : {}),
        ...(hasFilterKfs ? { filters: { ...midFilters } } : {}),
        ...(hasColorKeyKfs ? { colorKeys: midColorKeys.map((ck) => ({ ...ck })) } : {}),
      });
      rightKfs.unshift({
        id: `kf-split-r-${Date.now()}`,
        time: 0,
        x: Math.round(midTransform.x),
        y: Math.round(midTransform.y),
        scale: Number(midTransform.scale.toFixed(3)),
        rotation: Math.round(midTransform.rotation),
        opacity: Number(midTransform.opacity.toFixed(3)),
        easing: 'easeOut',
        ...(hasZKfs ? { zIndex: midZ, zMode: midZMode } : {}),
        ...(hasFilterKfs ? { filters: { ...midFilters } } : {}),
        ...(hasColorKeyKfs ? { colorKeys: midColorKeys.map((ck) => ({ ...ck })) } : {}),
      });
    }

    // v6.18.37: assetMap は存在しない変数で、分割ボタンが ReferenceError で必ず失敗していた。素材は deckMap から引く。
    const splitAsset = deckMap[selectedClip.assetId];
    let leftVidTrim = {};
    let rightVidTrim = {};
    if (splitAsset?.isVideo) {
      const vidDur = Math.max(0.05, Number(splitAsset.duration) || 1);
      const tStart = Math.max(0, Math.min(vidDur - 0.02, Number(selectedClip.videoTrimStart ?? 0) || 0));
      const tEnd = Math.max(
        tStart + 0.02,
        Math.min(vidDur, selectedClip.videoTrimEnd !== undefined ? Number(selectedClip.videoTrimEnd) : vidDur)
      );
      const segDur = Math.max(0.02, tEnd - tStart);
      const clipDur = Math.max(0.02, selectedClip.endTime - selectedClip.startTime);
      const loopMode = selectedClip.videoLoopMode || 'fit';
      let midVidT = tStart;
      if (loopMode === 'fit') {
        midVidT = tStart + (relSplit / clipDur) * segDur;
      } else if (loopMode === 'hold') {
        midVidT = Math.min(tEnd, tStart + relSplit);
      } else {
        midVidT = tStart + (((relSplit % segDur) + segDur) % segDur);
      }
      midVidT = Number(Math.max(tStart + 0.01, Math.min(tEnd - 0.01, midVidT)).toFixed(3));
      leftVidTrim = { videoTrimStart: Number(tStart.toFixed(3)), videoTrimEnd: midVidT };
      rightVidTrim = { videoTrimStart: midVidT, videoTrimEnd: Number(tEnd.toFixed(3)) };
    }

    // v6.18.37: 差分画像切替（assetSwaps）の時刻はクリップ先頭からの相対秒なので、右側は分割位置ぶんずらし、
    // 分割時点で表示中の差分を 0 秒に置く（従来は右側の表情・口の切替が分割前の時刻のまま残ってずれていた）。
    let leftSwapPatch = {};
    let rightSwapPatch = {};
    if (Array.isArray(selectedClip.assetSwaps) && selectedClip.assetSwaps.length > 0) {
      const sortedSwaps = selectedClip.assetSwaps.slice().sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
      const rightSwaps = sortedSwaps
        .filter((sw) => (Number(sw.time) || 0) > relSplit + 0.0001)
        .map((sw) => ({ ...sw, time: Number(((Number(sw.time) || 0) - relSplit).toFixed(4)) }));
      // v8.1.13: 途中の角度で止めている切替は、相手の絵も一緒に 0 秒へ置く
      rightSwaps.unshift(...carrySwapsAtCut(selectedClip, relSplit));
      leftSwapPatch = { assetSwaps: sortedSwaps.filter((sw) => (Number(sw.time) || 0) < relSplit).map((sw) => ({ ...sw })) };
      rightSwapPatch = { assetSwaps: rightSwaps };
    }
    // v8.4.0: しなるボーンのキーも右側へずらす。遅れの途中で切っても形が飛ばないよう、その時点の遅れを渡す
    const rightFlexPatch = selectedClip.flexBone
      ? {
          flexBone: sliceFlexBone(selectedClip, relSplit, (t) =>
            evaluateClipFlexLag(selectedClip, new Map(clips.map((c) => [c.id, c])), t, splitAsset)
          ),
        }
      : {};

    const rightId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const rightClip = {
      ...selectedClip,
      ...rightVidTrim,
      ...rightSwapPatch,
      ...rightFlexPatch,
      id: rightId,
      zIndex: midZ,
      startTime: splitT,
      transitionIn: 'cut',
      x: Math.round(midTransform.x),
      y: Math.round(midTransform.y),
      scale: Number(midTransform.scale.toFixed(3)),
      rotation: Math.round(midTransform.rotation),
      skewX: Math.round(midTransform.skewX || 0),
      skewY: Math.round(midTransform.skewY || 0),
      opacity: Number(midTransform.opacity.toFixed(3)),
      filters: selectedClip.filters ? { ...selectedClip.filters } : undefined,
      audioReactive: selectedClip.audioReactive ? { ...selectedClip.audioReactive } : undefined,
      colorKeys: midColorKeys.map((ck) => ({ ...ck })),
      keyframes: rightKfs,
    };

    commitClips((prev) =>
      prev.flatMap((c) => {
        if (c.id !== selectedClip.id) return [c];
        return [{ ...c, ...leftVidTrim, ...leftSwapPatch, endTime: splitT, fadeOutDuration: 0, keyframes: leftKfs }, rightClip];
      })
    );
    setSelectedClipId(rightId);
  };

  // Duplicate selected clip immediately after its endTime
  const handleDuplicateClip = () => {
    if (!selectedClip || !audioData) return;
    const dur = selectedClip.endTime - selectedClip.startTime;
    const nextStart =
      selectedClip.endTime + 0.05 <= audioData.duration
        ? selectedClip.endTime
        : Math.max(0, audioData.duration - dur);
    const nextEnd = Math.min(audioData.duration, nextStart + dur);
    if (nextEnd - nextStart < 0.05) return;

    const copyId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const copyClip = {
      ...selectedClip,
      id: copyId,
      startTime: Number(nextStart.toFixed(4)),
      endTime: Number(nextEnd.toFixed(4)),
      filters: selectedClip.filters ? { ...selectedClip.filters } : undefined,
      audioReactive: selectedClip.audioReactive ? { ...selectedClip.audioReactive } : undefined,
      colorKeys: (selectedClip.colorKeys || []).map((ck) => ({ ...ck })),
      keyframes: (selectedClip.keyframes || []).map((k, idx) => ({
        ...k,
        id: `kf-${Date.now()}-${idx}`,
        colorKeys: Array.isArray(k.colorKeys) ? k.colorKeys.map((ck) => ({ ...ck })) : undefined,
      })),
    };
    commitClips((prev) => [...prev, copyClip]);
    setSelectedClipId(copyId);
    setCurrentTime(copyClip.startTime);
  };

  const handleSelectPrevClip = () => {
    if (clips.length === 0) return;
    const sorted = [...clips].sort((a, b) => a.startTime - b.startTime || a.lane - b.lane);
    const idx = sorted.findIndex((c) => c.id === selectedClipId);
    const prevIdx = idx <= 0 ? sorted.length - 1 : idx - 1;
    setSelectedClipId(sorted[prevIdx].id);
    setCurrentTime(sorted[prevIdx].startTime);
  };

  const handleSelectNextClip = () => {
    if (clips.length === 0) return;
    const sorted = [...clips].sort((a, b) => a.startTime - b.startTime || a.lane - b.lane);
    const idx = sorted.findIndex((c) => c.id === selectedClipId);
    const nextIdx = idx < 0 || idx >= sorted.length - 1 ? 0 : idx + 1;
    setSelectedClipId(sorted[nextIdx].id);
    setCurrentTime(sorted[nextIdx].startTime);
  };

  // v6.18.39: 選択中クリップのキーフレームへ前後ジャンプ（タイムライン2段目のボタン）
  const selectedKfTimes = useMemo(() => {
    if (!selectedClip || !Array.isArray(selectedClip.keyframes)) return [];
    const st = Number(selectedClip.startTime) || 0;
    const set = new Set(selectedClip.keyframes.map((k) => Number((st + (Number(k.time) || 0)).toFixed(4))));
    return Array.from(set).sort((a, b) => a - b);
  }, [selectedClip]);

  const handleJumpKeyframe = (dir) => {
    if (selectedKfTimes.length === 0) return;
    const eps = 0.01;
    const target =
      dir < 0
        ? [...selectedKfTimes].reverse().find((t) => t < currentTime - eps)
        : selectedKfTimes.find((t) => t > currentTime + eps);
    if (target === undefined) return;
    setCurrentTime(Number(Math.max(0, target).toFixed(4)));
  };

  const handleNudgePlayhead = (steps) => {
    if (!audioData) return;
    const sixteenth = 60 / Math.max(40, bpm) / 4;
    const next = Math.max(0, Math.min(audioData.duration, currentTime + steps * sixteenth));
    setCurrentTime(Number(next.toFixed(4)));
  };

  const activeTargetIds = useMemo(() => {
    const set = new Set(selectedClipIds);
    if (selectedClipId) set.add(selectedClipId);
    const groupIds = new Set();
    clips.forEach((c) => {
      if (set.has(c.id) && c.groupId) groupIds.add(c.groupId);
    });
    if (groupIds.size > 0) {
      clips.forEach((c) => {
        if (c.groupId && groupIds.has(c.groupId)) set.add(c.id);
      });
    }
    return Array.from(set);
  }, [selectedClipIds, selectedClipId, clips]);

  const handleBatchSwapAsset = useCallback(
    (fromAssetId, toAssetId, { onlySelected = false } = {}) => {
      if (!fromAssetId || !toAssetId || fromAssetId === toAssetId) return;
      const fromAsset = deckMap[fromAssetId];
      const toAsset = deckMap[toAssetId];
      if (!toAsset) return;

      const selectedSet = new Set(activeTargetIds);
      let swappedCount = 0;

      commitClips((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          const match = onlySelected ? selectedSet.has(c.id) : c.assetId === fromAssetId;
          if (!match) return c;
          // v7.0.12: per-clip 変換は単独差し替えと共有（clipAssetSwap.js）
          const swapped = applyClipAssetSwap(c, toAsset);
          // v7.0.13: 既に差し替え先を指しているクリップ（onlySelected
          // 経路）は no-op。件数にも数えず、全件 no-op なら配列の
          // 同一性を保って Undo スナップショットとオートセーブを
          // 汚さない（commitClips は next !== prev のときだけ積む）。
          if (swapped !== c) {
            changed = true;
            swappedCount++;
          }
          return swapped;
        });
        return changed ? next : prev;
      });

      if (swappedCount > 0) {
        setProjectNotice({
          type: 'success',
          text: `素材一括差し替え完了: 「${fromAsset?.name || fromAssetId}」→「${toAsset.name}」 (${swappedCount}クリップ更新 / タイミング・KF維持)`,
        });
      } else {
        setProjectNotice({
          type: 'info',
          text: `差し替え対象のクリップが見つかりませんでした`,
        });
      }
    },
    [deckMap, activeTargetIds, commitClips]
  );

  // v7.0.12: アセット管理の使用箇所リストから、1クリップだけ素材を
  // 差し替える（バリエーション作成用）。一括置換と同じ per-clip 変換
  // （applyClipAssetSwap）を対象クリップ1件にだけ適用し、他の使用箇所・
  // 素材自体・クリップ内の assetSwaps には触らない。通常のクリップ編集
  // として commitClips に乗るため、Undo・オートセーブ・保存・パッチに
  // そのまま乗る。フィードバックはモーダル側の通知と、使用箇所リストの
  // 行が差し替え先素材の側へ移ることで行う。
  const handleSwapSingleUsageAsset = useCallback(
    (clipId, toAssetId) => {
      if (!clipId || !toAssetId) return;
      const toAsset = deckMap[toAssetId];
      if (!toAsset) return;
      // v7.0.13: 対象クリップが既に差し替え先を指している／見つから
      // ない場合は no-op として配列の同一性を保ち、Undo スナップ
      // ショットとオートセーブを汚さない（applyClipAssetSwap の
      // no-op はクリップ同一性を返すが、map は常に新配列を作るため）。
      commitClips((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          if (c.id !== clipId) return c;
          const swapped = applyClipAssetSwap(c, toAsset);
          if (swapped !== c) changed = true;
          return swapped;
        });
        return changed ? next : prev;
      });
    },
    [deckMap, commitClips]
  );

  const handleReplaceDeckAssetWithFile = useCallback(
    async (targetAssetId, file) => {
      if (!targetAssetId || !file) return;
      const oldAsset = deckMap[targetAssetId];
      if (!oldAsset) return;
      const startedAt = performance.now();
      setLoadState({
        active: true,
        progress: 0.2,
        fileName: file.name,
        step: `「${oldAsset.name}」を新しい素材で置換中...`,
        detail: file.name,
        startedAt,
      });
      try {
        const mime = String(file.type || '').toLowerCase();
        const isVid = mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
        const isAud = mime.startsWith('audio/') || /\.(wav|mp3|m4a|ogg|aac)$/i.test(file.name);
        let replacement;
        if (isVid) {
          replacement = await createVideoClipAsset(file, {
            id: targetAssetId,
            maxSec: MAX_SHORT_MEDIA_SEC,
            fps: 15,
            maxDim: 640,
          });
        } else if (isAud) {
          replacement = await createAudioClipAsset(file, {
            id: targetAssetId,
            maxSec: MAX_SHORT_MEDIA_SEC,
          });
        } else {
          const imgItem = await downsampleImageFile(file, 1280);
          replacement = { ...imgItem, id: targetAssetId };
        }

        setDeck((prev) => prev.map((d) => (d.id === targetAssetId ? replacement : d)));
        const usedCount = clips.filter((c) => c.assetId === targetAssetId).length;
        setProjectNotice({
          type: 'success',
          text: `素材を直接置換しました: 「${oldAsset.name}」→「${replacement.name}」（使用中 ${usedCount} クリップに即時反映）`,
        });
      } catch (err) {
        setProjectNotice({ type: 'error', text: `素材置換エラー: ${err.message}` });
      } finally {
        setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      }
    },
    [deckMap, clips]
  );

  const handleToggleSelectClip = useCallback((clipId, { replace = false } = {}) => {
    const target = clips.find((c) => c.id === clipId);
    const memberIds = target?.groupId
      ? clips.filter((c) => c.groupId === target.groupId).map((c) => c.id)
      : [clipId];

    if (replace) {
      setSelectedClipId(clipId);
      setSelectedClipIds(memberIds);
      return;
    }
    setSelectedClipId(clipId);
    setSelectedClipIds((prev) => {
      const next = new Set(prev);
      const allSelected = memberIds.every((id) => next.has(id));
      if (allSelected) {
        memberIds.forEach((id) => next.delete(id));
      } else {
        memberIds.forEach((id) => next.add(id));
      }
      return Array.from(next);
    });
  }, [clips]);

  const handleSelectGroupOrSameTime = useCallback(() => {
    if (!selectedClip) return;
    const matched = clips
      .filter(
        (c) =>
          (selectedClip.groupId && c.groupId === selectedClip.groupId) ||
          Math.abs(c.startTime - selectedClip.startTime) < 0.03
      )
      .map((c) => c.id);
    setSelectedClipIds(matched);
    setProjectNotice({ type: 'info', text: `同刻・同グループの ${matched.length} 個を選択しました` });
  }, [selectedClip, clips]);

  const handleSelectFromPlayheadOnward = useCallback(() => {
    const matched = clips
      .filter((c) => c.startTime >= currentTime - 0.02)
      .map((c) => c.id);
    setSelectedClipIds(matched);
    if (matched[0]) setSelectedClipId(matched[0]);
    setProjectNotice({ type: 'info', text: `現在位置以降の ${matched.length} 個を選択しました` });
  }, [clips, currentTime]);

  const handleCreateRigClip = useCallback(
    ({ attachSelected = true, rigName = '' } = {}) => {
      if (!audioData) return;
      const targetClips = attachSelected
        ? clips.filter((c) => activeTargetIds.includes(c.id) && !c.isRig)
        : [];
      const rigId = `rig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const minStart = targetClips.length > 0 ? Math.min(...targetClips.map((c) => c.startTime)) : Math.max(0, currentTime);
      const maxEnd =
        targetClips.length > 0
          ? Math.max(...targetClips.map((c) => c.endTime))
          : Math.min(audioData.duration, minStart + Math.max(4, (60 / (bpm || 128)) * 16));
      const existingRigCount = clips.filter((c) => c.isRig).length;
      const resolvedName = (rigName || '').trim() || `顔リグ ${existingRigCount + 1}`;
      const newRig = {
        id: rigId,
        isRig: true,
        rigName: resolvedName,
        assetId: '',
        lane: 0,
        zIndex: 0,
        startTime: minStart,
        endTime: Math.max(minStart + 0.2, maxEnd),
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        keyframes: [],
      };
      const targetIdSet = new Set(targetClips.map((c) => c.id));
      commitClips((prev) => [
        ...prev.map((c) => (targetIdSet.has(c.id) ? { ...c, parentId: rigId } : c)),
        newRig,
      ]);
      setSelectedClipId(rigId);
      setSelectedClipIds([rigId]);
      setProjectNotice({
        type: 'success',
        text:
          targetClips.length > 0
            ? `親リグ「${resolvedName}」を作成し、${targetClips.length}個のパーツを子として紐付けました`
            : `親リグ「${resolvedName}」をタイムラインに作成しました`,
      });
    },
    [audioData, clips, activeTargetIds, currentTime, bpm, commitClips]
  );

  const handleExportRigPackZip = useCallback(
    async (rigId) => {
      const rigClip = clips.find((c) => c.id === rigId && c.isRig);
      if (!rigClip) return { ok: false, error: '対象の親リグが見つかりません' };
      const { url, fileName, assetCount, partCount } = await exportRigPackZip({
        rigClip,
        clips,
        deck,
        deckMap,
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      const msg = `リグパックZIPを保存しました (${fileName} | パーツ${partCount}個 / 素材${assetCount}点)`;
      setProjectNotice({ type: 'success', text: msg });
      return { ok: true, message: msg };
    },
    [clips, deck, deckMap]
  );

  const handleImportRigPackZip = useCallback(
    async (file, preloadedZip = null) => {
      const res = await importRigPackZip(
        file,
        { audioData, deck, clips, currentTime },
        { preloadedZip }
      );
      pushUndoSnapshot(clips);
      setDeck(res.deck);
      setClips(res.clips);
      setSelectedClipId(res.rigId);
      setSelectedClipIds([res.rigId]);
      const msg = `リグパック「${res.rigName}」を読み込みました (パーツ${res.addedParts}個 / 素材${res.addedAssets}点)`;
      setProjectNotice({ type: 'success', text: msg });
      return { ok: true, message: msg, rigId: res.rigId };
    },
    [audioData, deck, clips, currentTime, pushUndoSnapshot]
  );

  const collectRigSubtreeIds = useCallback((rootId, list) => {
    const ids = new Set([rootId]);
    const queue = [rootId];
    while (queue.length > 0) {
      const pid = queue.shift();
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c && c.parentId === pid && !ids.has(c.id)) {
          ids.add(c.id);
          queue.push(c.id);
        }
      }
    }
    return ids;
  }, []);

  const handleImportPsdRig = useCallback(
    async (file, { maxDim = 1280, includeHiddenAsClips = false, foldersAsSubBones = true } = {}) => {
      if (!file) return { ok: false, error: 'PSDファイルが選択されていません' };
      const { importPsdAsRig } = await import('./psdRigImporter.js?ver=8.4.2');
      const res = await importPsdAsRig(file, {
        audioData,
        currentTime,
        maxDim,
        includeHiddenAsClips,
        foldersAsSubBones,
      });
      pushUndoSnapshot(clips);
      setDeck((prev) => [...prev, ...res.addedDeckAssets]);
      setClips((prev) => [...prev, res.rigClip, ...res.childClips]);
      if (res.assetGroup) {
        setAssetGroups((prev) => [...(prev || []), res.assetGroup]);
      }
      setSelectedClipId(res.rigClip.id);
      setSelectedClipIds([res.rigClip.id]);
      const extra = [];
      if (res.stats.autoBlinkWired) extra.push('自動瞬きON');
      if (res.stats.autoLipWired) extra.push('自動口パクON');
      if (res.stats.restoredRigRef?.hasRef) extra.push('動きリファレンス＆AIメモ復元');
      const extraTxt = extra.length > 0 ? ` [${extra.join(' / ')}]` : '';
      const boneTxt = res.stats.subBones > 0 ? ` / 子ボーン${res.stats.subBones}個` : '';
      const relinkTxt = res.stats.restoredRigRef?.relinkedParts > 0 ? ` / 親子${res.stats.restoredRigRef.relinkedParts}組を復元` : '';
      const msg = `PSD「${res.rigClip.rigName}」をリグ変換しました (表示パーツ${res.stats.visibleParts}個${boneTxt} / 差分素材${res.stats.hiddenVariants}点${relinkTxt} / 最大${res.stats.maxDim}px)${extraTxt}`;
      setProjectNotice({ type: 'success', text: msg });
      return { ok: true, message: msg, rigId: res.rigClip.id, restoredRigRef: res.stats.restoredRigRef || null };
    },
    [audioData, clips, currentTime, pushUndoSnapshot]
  );

  const handleExportPsdRig = useCallback(
    async (rigId, { scale = 2, includeMotionRef = true, includeSwapVariants = true, customMemo = '' } = {}) => {
      const rigClip = clips.find((c) => c.id === rigId && c.isRig);
      if (!rigClip) return { ok: false, error: '書き出す親リグが見つかりません' };
      const { exportRigAsPsd } = await import('./psdRigImporter.js?ver=8.4.2');
      const res = await exportRigAsPsd({
        rigClip,
        clips,
        deckMap,
        currentTime,
        scale,
        includeMotionRef,
        includeSwapVariants,
        customMemo,
      });
      const a = document.createElement('a');
      a.href = res.url;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(res.url), 10000);
      const refTag = res.hasMotionRef ? '・動きリファレンス＆AI引継メモ同梱' : '';
      const missTag =
        Array.isArray(res.missingParts) && res.missingParts.length > 0
          ? ` ※絵が空で書き出せなかったパーツ: ${res.missingParts.slice(0, 5).join('、')}${res.missingParts.length > 5 ? ' ほか' : ''}`
          : '';
      const msg = `PSDを書き出しました (${res.fileName} / ${res.layerCount}レイヤー / ${res.psdWidth}×${res.psdHeight}${refTag})${missTag}`;
      setProjectNotice({ type: missTag ? 'warning' : 'success', text: msg });
      return { ok: true, message: msg, ...res };
    },
    [clips, deckMap, currentTime]
  );

  const handleSelectRigFamily = useCallback(
    (rigId) => {
      if (!rigId) return;
      const idSet = collectRigSubtreeIds(rigId, clips);
      const familyIds = clips.filter((c) => idSet.has(c.id)).map((c) => c.id);
      if (familyIds.length === 0) return;
      setSelectedClipId(rigId);
      setSelectedClipIds(familyIds);
      setProjectNotice({
        type: 'success',
        text: `親リグ＋全階層パーツを一括選択しました (${familyIds.length}件)`,
      });
    },
    [clips, collectRigSubtreeIds]
  );

  const handleDuplicateRigSet = useCallback(
    (rigId) => {
      const rig = clips.find((c) => c.id === rigId && c.isRig);
      if (!rig) return null;
      const subtreeIdSet = collectRigSubtreeIds(rigId, clips);
      const descendants = clips.filter((c) => c.id !== rigId && subtreeIdSet.has(c.id));
      const maxDur = Math.max(10, Number(audioData?.duration) || 60);
      const rigDur = Math.max(0.2, rig.endTime - rig.startTime);
      const offsetShift =
        rig.endTime + 0.1 < maxDur
          ? Math.min(rigDur, maxDur - rig.endTime)
          : 0;

      const newRigId = `rig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const idMap = new Map([[rigId, newRigId]]);
      descendants.forEach((ch, idx) => {
        idMap.set(
          ch.id,
          ch.isRig
            ? `bone-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
            : `part-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
        );
      });

      const remapExprs = (exprs) =>
        Array.isArray(exprs)
          ? exprs.map((ex, i) => {
              const mappedParts = {};
              Object.entries(ex?.parts || {}).forEach(([oldCid, aid]) => {
                const newCid = idMap.get(oldCid) || oldCid;
                if (newCid && aid) mappedParts[newCid] = aid;
              });
              return { id: `expr-${Date.now().toString(36)}-${i}`, name: ex.name, parts: mappedParts };
            })
          : undefined;

      const remapPoses = (poses) =>
        Array.isArray(poses)
          ? poses.map((p, i) => {
              const mappedTr = {};
              Object.entries(p?.transforms || {}).forEach(([oldCid, tr]) => {
                const newCid = idMap.get(oldCid) || oldCid;
                if (newCid && tr) mappedTr[newCid] = { ...tr };
              });
              return { id: `pose-${Date.now().toString(36)}-${i}`, name: p.name, transforms: mappedTr };
            })
          : undefined;

      const clonedRig = {
        ...cloneClips([rig])[0],
        id: newRigId,
        rigName: `${rig.rigName || rig.id} (Copy)`,
        startTime: Math.min(maxDur - 0.1, rig.startTime + offsetShift),
        endTime: Math.min(maxDur, rig.endTime + offsetShift),
        ...(rig.expressions ? { expressions: remapExprs(rig.expressions) } : {}),
        ...(rig.poses ? { poses: remapPoses(rig.poses) } : {}),
      };

      const clonedDescendants = cloneClips(descendants).map((ch) => ({
        ...ch,
        id: idMap.get(ch.id) || ch.id,
        parentId: idMap.get(ch.parentId) || newRigId,
        startTime: Math.min(maxDur - 0.1, ch.startTime + offsetShift),
        endTime: Math.min(maxDur, ch.endTime + offsetShift),
        ...(ch.expressions ? { expressions: remapExprs(ch.expressions) } : {}),
      }));

      commitClips((prev) => [...prev, clonedRig, ...clonedDescendants]);
      setSelectedClipId(newRigId);
      setSelectedClipIds([newRigId]);
      setProjectNotice({
        type: 'success',
        text: `リグ一式「${clonedRig.rigName}」をツリーごと複製しました (親1 + 全階層${clonedDescendants.length}個)`,
      });
      return newRigId;
    },
    [clips, audioData, commitClips, collectRigSubtreeIds]
  );

  const handleSyncRigChildrenDuration = useCallback(
    (rigId) => {
      const rig = clips.find((c) => c.id === rigId && c.isRig);
      if (!rig) return;
      const subtreeIdSet = collectRigSubtreeIds(rigId, clips);
      const count = clips.filter((c) => c.id !== rigId && subtreeIdSet.has(c.id)).length;
      commitClips((prev) =>
        prev.map((c) => {
          if (c.id === rigId || !subtreeIdSet.has(c.id)) return c;
          return { ...c, startTime: rig.startTime, endTime: rig.endTime };
        })
      );
      setProjectNotice({
        type: 'success',
        text: `親リグ「${rig.rigName || rig.id}」の尺 (${rig.startTime.toFixed(2)}s〜${rig.endTime.toFixed(2)}s) に全階層パーツ (${count}個) を揃えました`,
      });
    },
    [clips, commitClips, collectRigSubtreeIds]
  );

  const handleApplyRigExpression = useCallback(
    (rigId, expression) => {
      if (!rigId || !expression?.parts) return;
      const partEntries = Object.entries(expression.parts);
      if (partEntries.length === 0) return;
      const subtreeIdSet = collectRigSubtreeIds(rigId, clips);
      const stampedCount = clips.filter((c) => c.id !== rigId && subtreeIdSet.has(c.id) && expression.parts[c.id]).length;
      commitClips((prev) =>
        prev.map((c) => {
          if (c.id === rigId || !subtreeIdSet.has(c.id)) return c;
          const nextAid = expression.parts[c.id];
          if (!nextAid) return c;
          const relT = Math.max(0, Number((currentTime - c.startTime).toFixed(3)));
          const filtered = (c.assetSwaps || []).filter((s) => Math.abs(s.time - relT) > 0.02);
          const nextSwaps = [...filtered, { time: relT, assetId: nextAid }].sort((a, b) => a.time - b.time);
          return { ...c, assetSwaps: nextSwaps };
        })
      );
      setProjectNotice({
        type: 'success',
        text: `表情プリセット「${expression.name}」を現在位置 (${currentTime.toFixed(2)}s) に一括打刻しました (${stampedCount}パーツ)`,
      });
    },
    [clips, currentTime, commitClips, collectRigSubtreeIds]
  );

  const handleApplyRigPose = useCallback(
    (rigId, pose) => {
      if (!rigId || !pose?.transforms) return;
      const subtreeIdSet = collectRigSubtreeIds(rigId, clips);
      const stampedCount = clips.filter((c) => subtreeIdSet.has(c.id) && pose.transforms[c.id]).length;
      commitClips((prev) =>
        prev.map((c) => {
          if (!subtreeIdSet.has(c.id)) return c;
          const tr = pose.transforms[c.id];
          if (!tr) return c;
          const relT = Math.max(0, Number((currentTime - c.startTime).toFixed(3)));
          const filtered = (c.keyframes || []).filter((k) => Math.abs(k.time - relT) > 0.03);
          const nextKf = {
            id: `kf-pose-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            time: relT,
            x: Math.round(Number(tr.x) || 0),
            y: Math.round(Number(tr.y) || 0),
            scale: Number(tr.scale ?? 1) || 1,
            rotation: Number(tr.rotation) || 0,
            opacity: c.opacity ?? 1,
            easing: 'easeInOut',
          };
          const nextKfs = [...filtered, nextKf].sort((a, b) => a.time - b.time);
          // v8.4.0: ポーズにしなりがあれば、曲がりのキーも同じ時刻に打つ
          const flex = c.flexBone ? normalizeFlexShape(tr.flex) : null;
          return { ...c, keyframes: nextKfs, ...(flex ? { flexBone: stampFlexKey(c.flexBone, relT, flex, 'easeInOut') } : {}) };
        })
      );
      setProjectNotice({
        type: 'success',
        text: `ポーズ「${pose.name}」を現在位置 (${currentTime.toFixed(2)}s) にKF一括打刻しました (${stampedCount}ボーン/パーツ)`,
      });
    },
    [clips, currentTime, commitClips, collectRigSubtreeIds]
  );

  const handleAutoFitRigScale = useCallback(
    (rigId) => {
      const rig = clips.find((c) => c.id === rigId && c.isRig);
      if (!rig) return;
      const subtreeIds = collectRigSubtreeIds(rigId, clips);
      const byId = new Map();
      clips.forEach((c) => byId.set(c.id, c));

      // Compute approximate unscaled bounding box of all visible child parts relative to root rig
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let measured = 0;

      clips.forEach((c) => {
        if (!subtreeIds.has(c.id) || c.isRig || c.hidden) return;
        const asset = deckMap?.[c.assetId];
        if (!asset?.canvas && !c.shapeStyle && !c.textStyle) return;
        const srcW = c.textStyle ? STAGE_WIDTH : c.shapeStyle ? Number(c.shapeStyle.width || STAGE_WIDTH) : asset.canvas.width;
        const srcH = c.textStyle ? 960 : c.shapeStyle ? Number(c.shapeStyle.height || STAGE_HEIGHT) : asset.canvas.height;
        const fm = c.fitMode || 'contain';
        const fsc = c.textStyle || c.shapeStyle || fm === 'native' || fm === 'none'
          ? 1
          : fm === 'cover'
          ? Math.max(STAGE_WIDTH / srcW, STAGE_HEIGHT / srcH)
          : Math.min((STAGE_WIDTH * 0.85) / srcW, (STAGE_HEIGHT * 0.85) / srcH);
        const halfW = (srcW * fsc * (Number(c.scale ?? 1) || 1)) / 2;
        const halfH = (srcH * fsc * (Number(c.scale ?? 1) || 1)) / 2;

        // Walk chain up to (excluding) root rig
        let rx = Number(c.x) || 0;
        let ry = Number(c.y) || 0;
        let curPid = c.parentId;
        let guard = 0;
        while (curPid && curPid !== rigId && guard < 12) {
          const p = byId.get(curPid);
          if (!p) break;
          rx = rx * (Number(p.scale ?? 1) || 1) + (Number(p.x) || 0);
          ry = ry * (Number(p.scale ?? 1) || 1) + (Number(p.y) || 0);
          curPid = p.parentId;
          guard++;
        }
        minX = Math.min(minX, rx - halfW);
        maxX = Math.max(maxX, rx + halfW);
        minY = Math.min(minY, ry - halfH);
        maxY = Math.max(maxY, ry + halfH);
        measured += 1;
      });

      const boxW = measured > 0 ? Math.max(60, maxX - minX) : STAGE_WIDTH;
      const boxH = measured > 0 ? Math.max(60, maxY - minY) : STAGE_HEIGHT;
      const targetScale = Number(
        Math.max(0.2, Math.min(1.5, Math.min((STAGE_WIDTH * 0.78) / boxW, (STAGE_HEIGHT * 0.72) / boxH))).toFixed(3)
      );
      const centerX = measured > 0 ? (minX + maxX) / 2 : 0;
      const centerY = measured > 0 ? (minY + maxY) / 2 : 0;
      const targetX = Math.round(-centerX * targetScale);
      const targetY = Math.round(-centerY * targetScale);
      const prevScale = Math.max(0.05, Number(rig.scale ?? 1) || 1);
      const scaleRatio = targetScale / prevScale;

      commitClips((prev) =>
        prev.map((c) => {
          if (c.id !== rigId) return c;
          const nextKfs = Array.isArray(c.keyframes)
            ? c.keyframes.map((k) => ({
                ...k,
                scale: Number(Math.max(0.1, Math.min(4, (Number(k.scale ?? prevScale) || prevScale) * scaleRatio)).toFixed(4)),
              }))
            : [];
          return { ...c, scale: targetScale, x: targetX, y: targetY, keyframes: nextKfs };
        })
      );
      setProjectNotice({
        type: 'success',
        text: `リグ「${rig.rigName || rig.id}」を画面内に自動フィットしました (拡大率: ${Math.round(targetScale * 100)}%)`,
      });
    },
    [clips, deckMap, commitClips, collectRigSubtreeIds]
  );

  const handleSetRigChildrenNativeFit = useCallback(
    (rigId, mode = 'native') => {
      const rig = clips.find((c) => c.id === rigId && c.isRig);
      if (!rig) return;
      const subtreeIds = collectRigSubtreeIds(rigId, clips);
      const count = clips.filter((c) => subtreeIds.has(c.id) && !c.isRig && !c.textStyle && !c.shapeStyle).length;
      commitClips((prev) =>
        prev.map((c) => {
          if (!subtreeIds.has(c.id) || c.isRig || c.textStyle || c.shapeStyle) return c;
          return { ...c, fitMode: mode };
        })
      );
      setProjectNotice({
        type: 'success',
        text:
          mode === 'native'
            ? `リグ配下の全画像パーツ (${count}個) を原寸(native)描画へ切り替えました`
            : `リグ配下の全画像パーツ (${count}個) を全体収め(contain)へ戻しました`,
      });
    },
    [clips, commitClips, collectRigSubtreeIds]
  );

  const handleAutoLoopRigPoses = useCallback(
    (rigId, beatsPerPose = 2) => {
      const rig = clips.find((c) => c.id === rigId && c.isRig);
      if (!rig || !Array.isArray(rig.poses) || rig.poses.length < 2) {
        setProjectNotice({ type: 'error', text: 'ポーズ自動ループには2個以上のポーズプリセットが必要です' });
        return;
      }
      const poses = rig.poses;
      const spb = 60 / Math.max(40, Number(bpm) || 128);
      const stepSec = Math.max(0.15, spb * Math.max(0.5, Number(beatsPerPose) || 2));
      const subtreeIdSet = collectRigSubtreeIds(rigId, clips);
      const nodes = clips.filter((c) => subtreeIdSet.has(c.id) && poses.some((p) => p?.transforms?.[c.id]));
      const updatedNodes = nodes.length;
      const loopSteps = (c) => Math.min(120, Math.max(2, Math.floor(Math.max(0.2, c.endTime - c.startTime) / stepSec)));
      const totalSteps = nodes.reduce((m, c) => Math.max(m, loopSteps(c)), 0);

      commitClips((prev) =>
        prev.map((c) => {
          if (!subtreeIdSet.has(c.id)) return c;
          const dur = Math.max(0.2, c.endTime - c.startTime);
          const steps = loopSteps(c);
          const kfs = [];
          const flexKeys = []; // v8.4.0
          let hasAnyTr = false;
          for (let i = 0; i <= steps; i++) {
            const t = Math.min(dur, Number((i * stepSec).toFixed(3)));
            const pose = poses[i % poses.length];
            const tr = pose?.transforms?.[c.id];
            if (!tr) continue;
            hasAnyTr = true;
            const flex = c.flexBone ? normalizeFlexShape(tr.flex) : null;
            if (flex) flexKeys.push([t, flex]);
            kfs.push({
              id: `kf-ploop-${i}-${Math.random().toString(36).slice(2, 5)}`,
              time: t,
              x: Math.round(Number(tr.x) || 0),
              y: Math.round(Number(tr.y) || 0),
              scale: Number(tr.scale ?? 1) || 1,
              rotation: Number(tr.rotation) || 0,
              opacity: c.opacity ?? 1,
              easing: 'easeInOut',
            });
          }
          if (!hasAnyTr || kfs.length === 0) return c;
          const flexBone = flexKeys.reduce((fb, [t, flex]) => stampFlexKey(fb, t, flex, 'easeInOut'), { ...c.flexBone, keys: undefined });
          return { ...c, keyframes: kfs, ...(flexKeys.length ? { flexBone } : {}) };
        })
      );
      setProjectNotice({
        type: 'success',
        text: `保存ポーズ${poses.length}種を ${beatsPerPose}拍ごとにBPM自動ループ生成しました (${updatedNodes}ノード × ${totalSteps + 1}点)`,
      });
    },
    [clips, bpm, commitClips, collectRigSubtreeIds]
  );

  const handleApplyRigMotionPreset = useCallback(
    (clipId, presetId) => {
      const target = clips.find((c) => c.id === clipId);
      if (!target) return;
      const dur = Math.max(0.2, target.endTime - target.startTime);
      const spb = 60 / Math.max(40, Number(bpm) || 128);
      const bx = Number(target.x) || 0;
      const by = Number(target.y) || 0;
      const bsc = Number(target.scale ?? 1) || 1;
      const brot = Number(target.rotation) || 0;
      const bop = Number(target.opacity ?? 1);

      const kfs = [];
      let stepSec = spb;
      let label = presetId;
      if (presetId === 'breath') {
        label = '呼吸 (Breath)';
        stepSec = spb * 2;
        const steps = Math.min(80, Math.max(2, Math.floor(dur / stepSec)));
        for (let i = 0; i <= steps; i++) {
          const t = Math.min(dur, Number((i * stepSec).toFixed(3)));
          const up = i % 2 === 1;
          kfs.push({
            time: t,
            x: bx,
            y: Math.round(by + (up ? -10 : 0)),
            scale: Number((bsc * (up ? 1.022 : 1.0)).toFixed(4)),
            rotation: brot,
            opacity: bop,
            easing: 'easeInOut',
          });
        }
      } else if (presetId === 'nod') {
        label = 'ビート頷き (Beat Nod)';
        stepSec = spb * 0.5;
        const steps = Math.min(120, Math.max(2, Math.floor(dur / stepSec)));
        for (let i = 0; i <= steps; i++) {
          const t = Math.min(dur, Number((i * stepSec).toFixed(3)));
          const down = i % 2 === 1;
          kfs.push({
            time: t,
            x: bx,
            y: Math.round(by + (down ? 16 : 0)),
            scale: Number((bsc * (down ? 1.015 : 1.0)).toFixed(4)),
            rotation: Number((brot + (down ? 2.5 : 0)).toFixed(2)),
            opacity: bop,
            easing: down ? 'easeOut' : 'easeInOut',
          });
        }
      } else if (presetId === 'sway') {
        label = 'リズム横揺れ (Beat Sway)';
        stepSec = spb * 2;
        const steps = Math.min(80, Math.max(2, Math.floor(dur / stepSec)));
        for (let i = 0; i <= steps; i++) {
          const t = Math.min(dur, Number((i * stepSec).toFixed(3)));
          const dir = i % 2 === 0 ? -1 : 1;
          kfs.push({
            time: t,
            x: Math.round(bx + dir * 18),
            y: Math.round(by + (i % 2 === 0 ? 0 : -6)),
            scale: bsc,
            rotation: Number((brot + dir * 4.5).toFixed(2)),
            opacity: bop,
            easing: 'easeInOut',
          });
        }
      } else if (presetId === 'float') {
        label = 'ふわふわ浮遊 (Float)';
        stepSec = spb * 4;
        const steps = Math.min(60, Math.max(2, Math.floor(dur / stepSec)));
        for (let i = 0; i <= steps; i++) {
          const t = Math.min(dur, Number((i * stepSec).toFixed(3)));
          const up = i % 2 === 1;
          kfs.push({
            time: t,
            x: Math.round(bx + (up ? 8 : -8)),
            y: Math.round(by + (up ? -22 : 6)),
            scale: bsc,
            rotation: Number((brot + (up ? 2.0 : -2.0)).toFixed(2)),
            opacity: bop,
            easing: 'easeInOut',
          });
        }
      }

      if (kfs.length > 0) {
        commitClips((prev) => prev.map((c) => (c.id === clipId ? { ...c, keyframes: kfs } : c)));
        setProjectNotice({
          type: 'success',
          text: `BPM同期モーション「${label}」を適用しました (KF ${kfs.length}点)`,
        });
      }
    },
    [clips, bpm, commitClips]
  );

  const handleGroupSelected = useCallback(() => {
    if (activeTargetIds.length < 2) return;
    const newGroupId = `grp-${Date.now()}`;
    const targetSet = new Set(activeTargetIds);
    commitClips((prev) =>
      prev.map((c) => (targetSet.has(c.id) ? { ...c, groupId: newGroupId } : c))
    );
    setProjectNotice({ type: 'success', text: `${activeTargetIds.length} 個のクリップをグループ化しました` });
  }, [activeTargetIds, commitClips]);

  const handleUngroupSelected = useCallback(() => {
    if (activeTargetIds.length === 0) return;
    const targetSet = new Set(activeTargetIds);
    commitClips((prev) =>
      prev.map((c) => {
        if (!targetSet.has(c.id)) return c;
        const { groupId, ...rest } = c;
        return rest;
      })
    );
    setProjectNotice({ type: 'info', text: 'グループを解除しました' });
  }, [activeTargetIds, commitClips]);

  // --- v4.1.0: Asset Groups (Many-to-Many Collections) ---
  const handleCreateAssetGroup = useCallback((name, initialAssetIds = []) => {
    const id = `ag-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const cleanName = String(name || '').trim() || `アセットグループ`;
    const uniqueIds = Array.from(new Set((initialAssetIds || []).map(String).filter(Boolean)));
    setAssetGroups((prev) => [...prev, { id, name: cleanName, assetIds: uniqueIds }]);
    return id;
  }, []);

  const handleUpdateAssetGroup = useCallback((groupId, patch) => {
    if (!groupId || !patch) return;
    setAssetGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          ...(patch.name !== undefined ? { name: String(patch.name) } : {}),
          ...(Array.isArray(patch.assetIds)
            ? { assetIds: Array.from(new Set(patch.assetIds.map(String).filter(Boolean))) }
            : {}),
        };
      })
    );
  }, []);

  const handleDeleteAssetGroup = useCallback((groupId) => {
    setAssetGroups((prev) => prev.filter((g) => g.id !== groupId));
  }, []);

  // --- v4.4.0: Scene Groups (Collection of Multiple Clip Groups) ---
  const handleCreateSceneGroup = useCallback((name, initialGroupIds = []) => {
    const id = `sg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const cleanName = String(name || '').trim() || `シーングループ`;
    const uniqueIds = Array.from(new Set((initialGroupIds || []).map(String).filter(Boolean)));
    setSceneGroups((prev) => [...prev, { id, name: cleanName, groupIds: uniqueIds }]);
    if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
    return id;
  }, []);

  const handleUpdateSceneGroup = useCallback((sceneId, patch) => {
    if (!sceneId || !patch) return;
    if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
    setSceneGroups((prev) =>
      prev.map((sg) => {
        if (sg.id !== sceneId) return sg;
        return {
          ...sg,
          ...(patch.name !== undefined ? { name: String(patch.name) } : {}),
          ...(Array.isArray(patch.groupIds)
            ? { groupIds: Array.from(new Set(patch.groupIds.map(String).filter(Boolean))) }
            : {}),
        };
      })
    );
  }, []);

  const handleDeleteSceneGroup = useCallback((sceneId) => {
    if (!autoSaveBannerRef.current) autoSaveReadyRef.current = true;
    setSceneGroups((prev) => prev.filter((sg) => sg.id !== sceneId));
  }, []);

  const handleAutoGenerateAssetGroups = useCallback(() => {
    if (!deck || deck.length === 0) return 'デッキに素材がありません';
    const buckets = new Map();

    deck.forEach((item) => {
      const rawName = String(item.name || item.id || '').trim();
      let key = '';
      if (item.isVideo) {
        key = '動画クリップ';
      } else if (item.isAudio) {
        key = 'SE音声';
      } else if (item.isText) {
        key = 'テキストカード';
      } else {
        // Detect prefix before '_' or '-' or trailing digits (e.g. "水閣ぱる_全身正面" -> "水閣ぱる", "シーン01_硝煙" -> "シーン")
        const underIdx = rawName.indexOf('_');
        if (underIdx > 0) {
          let head = rawName.slice(0, underIdx).trim();
          const strippedNum = head.replace(/[0-9０-９]+$/, '').trim();
          key = strippedNum.length >= 2 ? strippedNum : head;
        } else {
          const m = /^([^0-9０-９\s\-_]{2,})/.exec(rawName);
          key = m ? m[1] : 'その他画像';
        }
      }
      if (!key) key = 'その他';
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(item.id);
    });

    let createdCount = 0;
    let updatedCount = 0;
    setAssetGroups((prev) => {
      const next = prev.map((g) => ({ ...g, assetIds: [...(g.assetIds || [])] }));
      const byName = new Map(next.map((g) => [g.name, g]));

      for (const [grpName, ids] of buckets.entries()) {
        if (byName.has(grpName)) {
          const existing = byName.get(grpName);
          existing.assetIds = Array.from(new Set([...existing.assetIds, ...ids]));
          updatedCount++;
        } else {
          const newG = {
            id: `ag-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            name: grpName,
            assetIds: ids,
          };
          next.push(newG);
          byName.set(grpName, newG);
          createdCount++;
        }
      }
      return next;
    });

    const msg = `名前から自動分類完了: ${createdCount}グループ作成${updatedCount ? ` / ${updatedCount}グループ更新` : ''}`;
    setProjectNotice({ type: 'success', text: msg });
    return msg;
  }, [deck]);

    // --- v4.0.0: Named Groups & Modular Split Save / Load Handlers ---
  const handleRenameGroup = useCallback((gid, name) => {
    if (!gid) return;
    setGroupNames((prev) => ({ ...prev, [gid]: String(name || '') }));
  }, []);

  const handleCreateNamedGroup = useCallback(
    (name = '') => {
      if (activeTargetIds.length === 0) return;
      const newGroupId = `grp-${Date.now()}`;
      const targetSet = new Set(activeTargetIds);
      commitClips((prev) =>
        prev.map((c) => (targetSet.has(c.id) ? { ...c, groupId: newGroupId } : c))
      );
      if (name && String(name).trim()) {
        setGroupNames((prev) => ({ ...prev, [newGroupId]: String(name).trim() }));
      }
      setProjectNotice({
        type: 'success',
        text: `${activeTargetIds.length}個のクリップを${name ? `「${name}」として` : ''}グループ化しました`,
      });
    },
    [activeTargetIds, commitClips]
  );

  const handleSelectGroupById = useCallback(
    (gid) => {
      const members = clips.filter((c) => c.groupId === gid).sort((a, b) => a.startTime - b.startTime);
      if (members.length === 0) return;
      setSelectedClipId(members[0].id);
      setSelectedClipIds(members.map((c) => c.id));
      setCurrentTime(members[0].startTime);
    },
    [clips]
  );

  const handleUngroupById = useCallback(
    (gid) => {
      if (!gid) return;
      commitClips((prev) =>
        prev.map((c) => {
          if (c.groupId !== gid) return c;
          const { groupId, ...rest } = c;
          return rest;
        })
      );
      setGroupNames((prev) => {
        const next = { ...prev };
        delete next[gid];
        return next;
      });
      setProjectNotice({ type: 'info', text: `グループ「${groupNames?.[gid] || gid}」を解除しました` });
    },
    [commitClips, groupNames]
  );

  const handleSaveModularProjectZip = useCallback(async () => {
    if (!audioData) throw new Error('保存する音源データがありません');
    // v7.0.37: 保存開始前プリフライト（手動保存のみ。通常保存と共通）。
    // 変換された場合は変換後の音源を保存する。
    const preflight = await runMp3SavePreflight();
    if (!preflight.proceed) return '保存を中止しました';
    const saveAudioData = preflight.audioData || audioData;
    const startedAt = performance.now();
    setLoadState({
      active: true,
      progress: 0.03,
      fileName: saveAudioData.name || 'modular.zip',
      step: 'モジュラー分割ZIPを生成準備中...',
      detail: '',
      startedAt,
    });
    try {
      const { url, file, fileName, audioCompressionSummary, convertedAudioFile } = await exportProjectZip({
        audioData: saveAudioData,
        deck,
        clips,
        bpm,
        beatOffset,
        quantizeEnabled,
        mutedLanes,
        soloLanes,
        lockedLanes,
        bgConfig,
        exportConfig,
        groupNames,
        effectSets,
        fileNameBase,
        assetGroups,
        sceneGroups,
        stills,
        references,
        splitGroups: true,
        compressAudioToAac: exportConfig.compressAudioToAac !== false,
        onProgress: ({ progress, step, detail }) => {
          setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
        },
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      adoptConvertedAudio(convertedAudioFile);
      const zipMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `分割プロジェクトZIPを保存しました (${fileName} | ${zipMb}MB${audioCompressionSummary ? ` / ${audioCompressionSummary}` : ''})`;
      setProjectNotice({ type: 'success', text: msg });
      return msg;
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  }, [audioData, deck, clips, bpm, beatOffset, quantizeEnabled, mutedLanes, soloLanes, lockedLanes, bgConfig, exportConfig, groupNames, effectSets, fileNameBase, assetGroups, sceneGroups]);

  const handleExportGroupPatch = useCallback(
    async ({ groupIds = [], asZip = true, includeAssets = true, sceneName = '' } = {}) => {
      const startedAt = performance.now();
      if (asZip) {
        setLoadState({ active: true, progress: 0.08, fileName: 'group_patch.zip', step: 'グループパッチZIPを生成中...', detail: '', startedAt });
      }
      try {
        const res = await exportGroupPatchPackage({
          groupIds,
          groupNames,
          effectSets,
          clips,
          deck,
          audioData,
          asZip,
          includeAssets,
          sceneName,
          onProgress: ({ progress, step, detail }) => {
            setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
          },
        });
        const a = document.createElement('a');
        a.href = res.url;
        a.download = res.fileName;
        a.click();
        const msg = `グループパッチを書き出しました (${res.fileName} | ${res.groupCount}グループ / ${res.clipCount}クリップ${res.assetCount ? ` / 素材${res.assetCount}点` : ''})`;
        setProjectNotice({ type: 'success', text: msg });
        return msg;
      } finally {
        if (asZip) {
          setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
        }
      }
    },
    [groupNames, effectSets, clips, deck, audioData]
  );

  const handleExportAssetPack = useCallback(
    async ({ selectedAssetIds = null, packName = 'assets_pack', assetGroups: packGroups = [] } = {}) => {
      const startedAt = performance.now();
      setLoadState({ active: true, progress: 0.06, fileName: `${packName}.zip`, step: '素材パックZIPを生成中...', detail: '', startedAt });
      try {
        const res = await exportAssetPackZip({
          deck,
          selectedAssetIds,
          packName,
          assetGroups: packGroups,
          onProgress: ({ progress, step, detail }) => {
            setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
          },
        });
        const a = document.createElement('a');
        a.href = res.url;
        a.download = res.fileName;
        a.click();
        const sizeMb = (res.file.size / (1024 * 1024)).toFixed(2);
        const msg = `素材パックZIPを保存しました (${res.fileName} | ${res.count}点 / ${sizeMb}MB)`;
        setProjectNotice({ type: 'success', text: msg });
        return msg;
      } finally {
        setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      }
    },
    [deck]
  );

  const handleImportAssetPack = useCallback(
    async (zipFile, { replaceOnlyMatched = false } = {}) => {
      const startedAt = performance.now();
      setLoadState({ active: true, progress: 0.05, fileName: zipFile.name, step: '素材パックZIPを読み込み中...', detail: '', startedAt });
      try {
        const res = await importAssetPackZip(zipFile, deck, {
          replaceOnlyMatched,
          onProgress: ({ progress, step, detail }) => {
            setLoadState((s) => ({ ...s, progress, step: step || s.step, detail: detail !== undefined ? detail : s.detail }));
          },
        });
        setDeck(res.deck);
        if (Array.isArray(res.importedAssetGroups) && res.importedAssetGroups.length > 0) {
          setAssetGroups((prev) => {
            const byId = new Map(prev.map((g) => [g.id, g]));
            res.importedAssetGroups.forEach((g) => byId.set(g.id, g));
            return Array.from(byId.values());
          });
        }
        const msg = `素材パック一括入替完了 (${zipFile.name}): ${res.replacedCount}点差し替え / ${res.addedCount}点新規追加（タイミング・KF完全維持）`;
        setProjectNotice({ type: 'success', text: msg });
        return msg;
      } finally {
        setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      }
    },
    [deck]
  );

  const handleImportGroupPatches = useCallback(
    async (files) => {
      if (!audioData) throw new Error('先にベースとなるプロジェクトZIP（または音源）を読み込んでください。');
      const list = Array.isArray(files) ? files : [files];
      if (list.length === 0) return '';
      const startedAt = performance.now();
      setLoadState({ active: true, progress: 0.05, fileName: `${list.length}件のパッチ`, step: 'グループパッチを分割ロード中...', detail: '', startedAt });
      try {
        pushUndoSnapshot(clips);
        let curDeck = deck;
        let curClips = clips;
        let curGroupNames = groupNames;
        let curEffectSets = effectSets;
        let totalGroups = 0;
        let totalClips = 0;
        let totalRepAssets = 0;
        let totalAddAssets = 0;

        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          const res = await importGroupPatchFile(
            f,
            { audioData, deck: curDeck, clips: curClips, groupNames: curGroupNames, effectSets: curEffectSets, fileNameBase },
            {
              onProgress: ({ progress, step, detail }) => {
                setLoadState((s) => ({
                  ...s,
                  progress: (i + (progress || 0)) / list.length,
                  step: `[${i + 1}/${list.length}] ${step || s.step}`,
                  detail: detail || f.name,
                }));
              },
            }
          );
          curDeck = res.deck;
          curClips = res.clips;
          curGroupNames = res.groupNames || curGroupNames;
          curEffectSets = res.effectSets || curEffectSets;
          totalGroups += res.updatedGroups || 0;
          totalClips += res.updatedClips || 0;
          totalRepAssets += res.replacedAssets || 0;
          totalAddAssets += res.addedAssets || 0;
        }

        setDeck(curDeck);
        setClips(curClips);
        setGroupNames(curGroupNames);
        setEffectSets(curEffectSets);
        const assetMsg = totalRepAssets + totalAddAssets > 0 ? ` / 素材入替${totalRepAssets}・追加${totalAddAssets}` : '';
        const msg = `分割ロード完了 (${list.length}ファイル): ${totalGroups}グループ (${totalClips}クリップ) 反映${assetMsg}`;
        setProjectNotice({ type: 'success', text: msg });
        return msg;
      } finally {
        setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
      }
    },
    [audioData, deck, clips, groupNames, effectSets, pushUndoSnapshot]
  );

  const handleShiftActiveSet = useCallback((deltaSec) => {
    if (!audioData || activeTargetIds.length === 0 || !deltaSec) return;
    const targetSet = new Set(activeTargetIds);
    const targets = clips.filter((c) => targetSet.has(c.id) && !lockedLanes[c.lane]);
    if (targets.length === 0) return;

    const minStart = Math.min(...targets.map((c) => c.startTime));
    const maxEnd = Math.max(...targets.map((c) => c.endTime));
    const clampedDelta = Math.max(-minStart, Math.min(audioData.duration - maxEnd, deltaSec));
    if (Math.abs(clampedDelta) < 0.0001) return;

    commitClips((prev) =>
      prev.map((c) => {
        if (!targetSet.has(c.id) || lockedLanes[c.lane]) return c;
        return {
          ...c,
          startTime: Number((c.startTime + clampedDelta).toFixed(4)),
          endTime: Number((c.endTime + clampedDelta).toFixed(4)),
        };
      })
    );
    setProjectNotice({
      type: 'success',
      text: `${targets.length} 個を ${clampedDelta > 0 ? '+' : ''}${clampedDelta.toFixed(2)}s 移動しました`,
    });
  }, [audioData, activeTargetIds, clips, lockedLanes, commitClips]);

  const handleSetZIndex = useCallback((rawZ, { applyToSelection = false } = {}) => {
    const nextZ = Math.max(-999, Math.min(9999, Math.round(Number(rawZ) || 0)));
    const targetSet = applyToSelection && activeTargetIds.length > 0
      ? new Set(activeTargetIds)
      : selectedClipId
      ? new Set([selectedClipId])
      : new Set();
    if (targetSet.size === 0) return;

    commitClips((prev) =>
      prev.map((c) => {
        if (!targetSet.has(c.id)) return c;
        const next = { ...c, zIndex: nextZ };
        if (Array.isArray(next.keyframes) && next.keyframes.length > 0) {
          const clipSpan = Math.max(0.05, next.endTime - next.startTime);
          const relT = Math.max(0, Math.min(clipSpan, currentTime - next.startTime));
          let matchedKf = false;
          next.keyframes = next.keyframes.map((kf) => {
            if (Math.abs(kf.time - relT) < 0.06) {
              matchedKf = true;
              return {
                ...kf,
                zIndex: nextZ,
                zMode: normalizeZMode(kf.zMode ?? next.zMode),
              };
            }
            return kf;
          });
          const hasZKfs = next.keyframes.some(
            (kf) => kf.zIndex !== undefined && kf.zIndex !== null && !Number.isNaN(Number(kf.zIndex))
          );
          if (!matchedKf && hasZKfs) {
            const curTr = evaluateClipTransform(c, next.startTime + relT);
            next.keyframes = [
              ...next.keyframes,
              {
                id: `kf-z-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                time: Number(relT.toFixed(3)),
                x: Math.round(curTr.x),
                y: Math.round(curTr.y),
                scale: Number(curTr.scale.toFixed(2)),
                rotation: Math.round(curTr.rotation),
                opacity: Number(curTr.opacity.toFixed(2)),
                easing: 'linear',
                zIndex: nextZ,
                zMode: normalizeZMode(next.zMode),
              },
            ].sort((a, b) => a.time - b.time);
          }
        }
        return next;
      })
    );
    if (targetSet.size > 1) {
      setProjectNotice({ type: 'success', text: `${targetSet.size} 個の要素の表示優先度を Z:${nextZ} に一括設定しました` });
    }
  }, [activeTargetIds, selectedClipId, currentTime, commitClips]);

  // v8.2.0: 選択中・同じグループの画像クリップのうち、似た色を含むものへ染め設定を広げる
  const handleSpreadDye = useCallback((dye) => {
    const fitted = new Map();
    for (const c of clips) {
      const a = deckMap[c.assetId];
      if (!activeTargetIds.includes(c.id) || c.id === selectedClipId) continue;
      if (c.isRig || c.textStyle || c.shapeStyle || !a?.canvas || a.isVideo) continue;
      const fit = fitDyeToImage(a.canvas, dye);
      if (fit) fitted.set(c.id, mergeDye(c.dye, fit));
    }
    if (fitted.size > 0) commitClips((prev) => prev.map((c) => (fitted.has(c.id) ? { ...c, dye: fitted.get(c.id) } : c)));
    setProjectNotice({
      type: fitted.size > 0 ? 'success' : 'info',
      text: fitted.size > 0 ? `似た色のパーツ ${fitted.size} 個も同じ色に染めました` : '似た色のパーツは見つかりませんでした',
    });
  }, [clips, activeTargetIds, selectedClipId, deckMap, commitClips]);

  const handleSetZMode = useCallback((rawMode, { applyToSelection = false } = {}) => {
    const mode = normalizeZMode(rawMode);
    const targetSet = applyToSelection && activeTargetIds.length > 0
      ? new Set(activeTargetIds)
      : selectedClipId
      ? new Set([selectedClipId])
      : new Set();
    if (targetSet.size === 0) return;

    commitClips((prev) =>
      prev.map((c) => {
        if (!targetSet.has(c.id)) return c;
        const next = { ...c, zMode: mode };
        if (Array.isArray(next.keyframes) && next.keyframes.length > 0) {
          const clipSpan = Math.max(0.05, next.endTime - next.startTime);
          const relT = Math.max(0, Math.min(clipSpan, currentTime - next.startTime));
          const sorted = [...next.keyframes].sort((a, b) => a.time - b.time);

          if (applyToSelection) {
            next.keyframes = sorted.map((kf) =>
              kf.zIndex !== undefined ? { ...kf, zMode: mode } : kf
            );
          } else {
            // Find the arriving keyframe for current segment, or nearest keyframe
            let targetKfId = null;
            for (let i = 0; i < sorted.length - 1; i++) {
              if (relT > sorted[i].time + 0.001 && relT <= sorted[i + 1].time + 0.05) {
                targetKfId = sorted[i + 1].id;
                break;
              }
            }
            if (!targetKfId) {
              let bestDist = Infinity;
              for (const kf of sorted) {
                const d = Math.abs(kf.time - relT);
                if (d < bestDist) {
                  bestDist = d;
                  targetKfId = kf.id;
                }
              }
            }
            next.keyframes = sorted.map((kf) =>
              kf.id === targetKfId ? { ...kf, zMode: mode } : kf
            );
          }
        }
        return next;
      })
    );
    setProjectNotice({
      type: 'info',
      text: mode === 'linear'
        ? 'Z-index補間を「リニア変化（KF間で連続移動）」に設定しました'
        : 'Z-index補間を「到達で切替（KF到達時に瞬間切替）」に設定しました',
    });
  }, [activeTargetIds, selectedClipId, currentTime, commitClips]);

  const handleBringToFront = useCallback(({ applyToSelection = false } = {}) => {
    if (!selectedClipId || clips.length === 0) return;
    const maxZ = clips.reduce((m, c) => Math.max(m, getClipZIndex(c)), 0);
    handleSetZIndex(maxZ + 10, { applyToSelection });
  }, [selectedClipId, clips, handleSetZIndex]);

  const handleSendToBack = useCallback(({ applyToSelection = false } = {}) => {
    if (!selectedClipId || clips.length === 0) return;
    const minZ = clips.reduce((m, c) => Math.min(m, getClipZIndex(c)), 0);
    handleSetZIndex(minZ - 10, { applyToSelection });
  }, [selectedClipId, clips, handleSetZIndex]);

  const handleNormalizeAllZIndex = useCallback(() => {
    if (clips.length === 0) return;
    commitClips((prev) =>
      prev.map((c) => {
        const asset = deckMap[c.assetId];
        const isTxt = Boolean(c.textStyle || asset?.isText);
        if (isTxt) {
          return { ...c, zIndex: 310 };
        }
        if (c.lane === 3) {
          return { ...c, zIndex: 200 };
        }
        if (c.lane === 2) {
          return { ...c, zIndex: 240 };
        }
        if (c.lane === 1) {
          return { ...c, zIndex: 120 };
        }
        return { ...c, zIndex: 0 };
      })
    );
    setProjectNotice({
      type: 'success',
      text: '全要素の表示優先度を整理しました（全文字 Z:310 最前面 / 全FX Z:200 / 中景 Z:120 / 背景 Z:0）',
    });
  }, [clips.length, deckMap, commitClips]);


  const updateSelectedClip = (patch, { saveUndo = false } = {}) => {
    if (!selectedClipId) return;
    const applyPatch = (prev) =>
      prev.map((c) => {
        if (c.id !== selectedClipId) return c;
        const next = {
          ...c,
          ...patch,
          ...(patch.colorKeys !== undefined ? { colorKeys: normalizeColorKeys(patch.colorKeys) } : {}),
        };
        if (patch.effectSet === null || patch.effectSet === '') delete next.effectSet;
        if (next.keyframes && next.keyframes.length > 0) {
          const clipSpan = Math.max(0.05, next.endTime - next.startTime);
          const relT = Math.max(0, Math.min(clipSpan, currentTime - next.startTime));
          let matchedKf = false;
          next.keyframes = next.keyframes.map((kf) => {
            if (Math.abs(kf.time - relT) < 0.06) {
              matchedKf = true;
              return {
                ...kf,
                x: patch.x !== undefined ? patch.x : kf.x,
                y: patch.y !== undefined ? patch.y : kf.y,
                scale: patch.scale !== undefined ? patch.scale : kf.scale,
                rotation: patch.rotation !== undefined ? patch.rotation : kf.rotation,
                skewX: patch.skewX !== undefined ? patch.skewX : (kf.skewX ?? 0),
                skewY: patch.skewY !== undefined ? patch.skewY : (kf.skewY ?? 0),
                opacity: patch.opacity !== undefined ? patch.opacity : kf.opacity,
                filters:
                  patch.filters !== undefined
                    ? normalizeFilters(patch.filters)
                    : kf.filters,
                colorKeys:
                  patch.colorKeys !== undefined
                    ? normalizeColorKeys(patch.colorKeys)
                    : kf.colorKeys,
              };
            }
            return kf;
          });

          // すでにフィルター/透明化KFが存在するクリップでKF外の時刻に変更した場合、自動で補間KFを追加
          if (!matchedKf && (patch.colorKeys !== undefined || patch.filters !== undefined)) {
            const hasColorKeyKfs = next.keyframes.some((kf) => Array.isArray(kf.colorKeys));
            const hasFilterKfs = next.keyframes.some((kf) => kf.filters && typeof kf.filters === 'object');
            if ((patch.colorKeys !== undefined && hasColorKeyKfs) || (patch.filters !== undefined && hasFilterKfs)) {
              const curTr = evaluateClipTransform(c, next.startTime + relT);
              const curFlt = patch.filters !== undefined ? normalizeFilters(patch.filters) : evaluateClipFilters(c, next.startTime + relT);
              const curCk = patch.colorKeys !== undefined ? normalizeColorKeys(patch.colorKeys) : evaluateClipColorKeys(c, next.startTime + relT);
              next.keyframes = [
                ...next.keyframes,
                {
                  id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  time: Number(relT.toFixed(3)),
                  x: Math.round(curTr.x),
                  y: Math.round(curTr.y),
                  scale: Number(curTr.scale.toFixed(2)),
                  rotation: Math.round(curTr.rotation),
                  opacity: Number(curTr.opacity.toFixed(2)),
                  easing: 'linear',
                  ...(hasFilterKfs || patch.filters !== undefined ? { filters: curFlt } : {}),
                  ...(hasColorKeyKfs || patch.colorKeys !== undefined ? { colorKeys: curCk } : {}),
                },
              ].sort((a, b) => a.time - b.time);
            }
          }
        }
        return next;
      });

    if (saveUndo) {
      commitClips(applyPatch);
    } else {
      setClips(applyPatch);
    }
  };

  const addOrUpdateKeyframe = () => {
    if (!selectedClip) return;
    const relT = Math.max(0, Math.min(selectedClip.endTime - selectedClip.startTime, currentTime - selectedClip.startTime));
    const cur = evaluateClipTransform(selectedClip, currentTime);
    const curColorKeys = evaluateClipColorKeys(selectedClip, currentTime);
    const curFilters = evaluateClipFilters(selectedClip, currentTime);
    const curZ = Math.round(evaluateClipZIndex(selectedClip, currentTime));
    const curZMode = evaluateClipZMode(selectedClip, currentTime);

    commitClips((prev) =>
      prev.map((c) => {
        if (c.id !== selectedClip.id) return c;
        const existingIdx = (c.keyframes || []).findIndex((k) => Math.abs(k.time - relT) < 0.05);
        const existingKf = existingIdx >= 0 ? c.keyframes[existingIdx] : null;
        const newKf = {
          id: existingKf ? existingKf.id : `kf-${Date.now()}`,
          time: Number(relT.toFixed(3)),
          x: Math.round(cur.x),
          y: Math.round(cur.y),
          scale: Number(cur.scale.toFixed(2)),
          rotation: Math.round(cur.rotation),
          skewX: Math.round(cur.skewX || 0),
          skewY: Math.round(cur.skewY || 0),
          opacity: Number(cur.opacity.toFixed(2)),
          easing: existingKf ? existingKf.easing : 'easeOut',
          zIndex: curZ,
          zMode: normalizeZMode(existingKf?.zMode ?? curZMode),
          filters: { ...curFilters },
          colorKeys: curColorKeys.map((ck) => ({ ...ck })),
        };
        const nextKfs = [...(c.keyframes || [])];
        if (existingIdx >= 0) nextKfs[existingIdx] = newKf;
        else nextKfs.push(newKf);
        nextKfs.sort((a, b) => a.time - b.time);
        return { ...c, keyframes: nextKfs };
      })
    );
  };

  const removeKeyframeAtPlayhead = () => {
    if (!selectedClip) return;
    const relT = currentTime - selectedClip.startTime;
    commitClips((prev) =>
      prev.map((c) => {
        if (c.id !== selectedClip.id) return c;
        return {
          ...c,
          keyframes: (c.keyframes || []).filter((k) => Math.abs(k.time - relT) >= 0.06),
        };
      })
    );
  };

  const handleUpdateNearestKfEasing = (kfId, easing) => {
    if (!selectedClip) return;
    commitClips((prev) =>
      prev.map((c) => {
        if (c.id !== selectedClip.id) return c;
        return {
          ...c,
          keyframes: (c.keyframes || []).map((k) => (k.id === kfId ? { ...k, easing } : k)),
        };
      })
    );
  };

  const handleApplyMotionPreset = (presetId) => {
    if (!selectedClip) return;
    const span = Math.max(0.1, selectedClip.endTime - selectedClip.startTime);
    let kfs = [];
    if (presetId === 'zoomIn') {
      kfs = [
        { id: `kf-${Date.now()}-1`, time: 0, x: 0, y: 0, scale: 0.85, rotation: 0, opacity: 1, easing: 'easeOut' },
        { id: `kf-${Date.now()}-2`, time: Number(span.toFixed(3)), x: 0, y: 0, scale: 1.18, rotation: 0, opacity: 1, easing: 'easeOut' },
      ];
    } else if (presetId === 'zoomOut') {
      kfs = [
        { id: `kf-${Date.now()}-1`, time: 0, x: 0, y: 0, scale: 1.25, rotation: 0, opacity: 1, easing: 'easeOut' },
        { id: `kf-${Date.now()}-2`, time: Number(span.toFixed(3)), x: 0, y: 0, scale: 0.92, rotation: 0, opacity: 1, easing: 'easeOut' },
      ];
    } else if (presetId === 'panLR') {
      kfs = [
        { id: `kf-${Date.now()}-1`, time: 0, x: -110, y: 0, scale: 1.05, rotation: -3, opacity: 1, easing: 'easeInOut' },
        { id: `kf-${Date.now()}-2`, time: Number(span.toFixed(3)), x: 110, y: 0, scale: 1.05, rotation: 3, opacity: 1, easing: 'easeInOut' },
      ];
    } else if (presetId === 'bounce') {
      kfs = [
        { id: `kf-${Date.now()}-1`, time: 0, x: 0, y: -140, scale: 0.9, rotation: 0, opacity: 1, easing: 'easeIn' },
        { id: `kf-${Date.now()}-2`, time: Number((span * 0.45).toFixed(3)), x: 0, y: 24, scale: 1.08, rotation: 0, opacity: 1, easing: 'easeOut' },
        { id: `kf-${Date.now()}-3`, time: Number(span.toFixed(3)), x: 0, y: 0, scale: 1.0, rotation: 0, opacity: 1, easing: 'easeOut' },
      ];
    } else if (presetId === 'float') {
      kfs = [
        { id: `kf-${Date.now()}-1`, time: 0, x: 0, y: -18, scale: 1, rotation: -2, opacity: 1, easing: 'easeInOut' },
        { id: `kf-${Date.now()}-2`, time: Number((span * 0.5).toFixed(3)), x: 0, y: 18, scale: 1.03, rotation: 2, opacity: 1, easing: 'easeInOut' },
        { id: `kf-${Date.now()}-3`, time: Number(span.toFixed(3)), x: 0, y: -18, scale: 1, rotation: -2, opacity: 1, easing: 'easeInOut' },
      ];
    }
    commitClips((prev) => prev.map((c) => (c.id === selectedClip.id ? { ...c, keyframes: kfs } : c)));
  };

  // Auto Beat-Sync Fill
  const handleAutoBeatFill = ({ beatStep = 1, transitionIn = 'zoomIn', replaceLane = true }) => {
    if (!audioData || deck.length === 0 || lockedLanes[activeLane]) return;
    const beatDur = 60 / Math.max(40, bpm);
    const stepDur = beatDur * beatStep;
    const generated = [];
    let t = Math.max(0, beatOffset);
    let idx = 0;

    while (t < audioData.duration - 0.05) {
      const endT = Math.min(audioData.duration, t + stepDur);
      const asset = deck[idx % deck.length];
      generated.push({
        id: `auto-${Date.now()}-${idx}`,
        assetId: asset.id,
        lane: activeLane,
        zIndex: getDefaultZIndexForLane(activeLane, Boolean(asset.textStyle)),
        startTime: Number(t.toFixed(4)),
        endTime: Number(endT.toFixed(4)),
        fitMode: 'contain',
        transitionIn,
        transitionDuration: Math.min(0.16, stepDur * 0.45),
        fadeOutDuration: 0,
        blendMode: 'source-over',
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        filters: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 },
        audioReactive: { zoom: 0, glow: 0 },
        keyframes: [],
      });
      t += stepDur;
      idx++;
    }

    commitClips((prev) => {
      const base = replaceLane ? prev.filter((c) => c.lane !== activeLane) : prev;
      return [...base, ...generated];
    });
    if (generated[0]) setSelectedClipId(generated[0].id);
    setProjectNotice({
      type: 'success',
      text: `${LANE_NAMES[activeLane]} に ${generated.length}個のクリップを自動音ハメ配置しました`,
    });
  };

  const handleAddRecordedVocalAsTake = useCallback(
    (vocalObj, opts = {}) => {
      if (!vocalObj?.audioBuffer) return '';
      const buf = vocalObj.audioBuffer;
      const nextNum = vocalTakes.length + 1;
      const secRange = vocalObj.sectionRange || null;
      const baseLabel = vocalObj.fileName
        ? `Take ${nextNum} (${String(vocalObj.fileName).replace(/\.[^.]+$/, '').slice(0, 12)})`
        : secRange?.label
        ? `Take ${nextNum} (${String(secRange.label).slice(0, 14)})`
        : `Take ${nextNum}`;
      const newTake = {
        id: `take-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: baseLabel,
        rawAudioBuffer: buf,
        audioBuffer: buf,
        peaks: extractPeaks(buf, 160),
        duration: buf.duration,
        cleaned: false,
        cleanCfg: null,
        createdAt: Date.now(),
      };
      setVocalTakes((prev) => [...prev, newTake]);
      setVocalSections((prev) => {
        if (prev.length === 0) {
          const dur = Math.max(0.5, Number(audioData?.duration) || buf.duration || 10);
          return buildSectionsFromCutPoints([0, Number(dur.toFixed(2))], newTake.id);
        }
        if (opts?.adoptSectionId) {
          return prev.map((s) =>
            s.id === opts.adoptSectionId ? { ...s, selectedTakeId: newTake.id } : s
          );
        }
        return prev;
      });
      setProjectNotice({
        type: 'success',
        text: `ボーカルシーン素材「${baseLabel}」を取り込みました（計${nextNum}テイク / プロMIXスタジオで切り出し・聞き比べ可能）`,
      });
      return baseLabel;
    },
    [vocalTakes.length, audioData?.duration]
  );

  const handleApplyCompMaster = useCallback((masterVocalObj) => {
    if (!masterVocalObj?.audioBuffer) return;
    setRecordedVocal(masterVocalObj);
    setProMixModalOpen(false);
    setVocalModalOpen(true);
    setProjectNotice({
      type: 'success',
      text: `プロMIXの採用コンピング結果をマスターボーカルへ反映しました（「3. 動画に書き出し」からそのままMP4出力できます）`,
    });
  }, []);

  const handleCaptureSnapshot = () => {
    if (!audioData) return;
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = STAGE_WIDTH;
    snapCanvas.height = STAGE_HEIGHT;
    const ctx = snapCanvas.getContext('2d');
    renderStageFrame({
      ctx,
      width: STAGE_WIDTH,
      height: STAGE_HEIGHT,
      currentTime,
      clips,
      deckMap,
      mutedLanes,
      soloLanes,
      selectedClipId: null,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel: getAudioEnergyAtTime(audioData, currentTime),
      bpm, // v8.1.6: beatMod 用
      beatOffset, // v8.1.6: beatMod 用
      effectSets,
      isExport: true,
    });
    const url = snapCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `vermilion_frame_${currentTime.toFixed(2)}s.png`;
    a.click();
  };

  const handleStagePointerDown = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * STAGE_WIDTH;
    const sy = ((e.clientY - rect.top) / rect.height) * STAGE_HEIGHT;

    if (eyedropperSlotIndex !== null && selectedClip) {
      e.preventDefault();
      const asset = deckMap[selectedClip.assetId];
      const audioLevel = isPlaying
        ? getAudioEnergyAtTime(audioData, currentTime)
        : getAudioEnergyAtTime(audioData, currentTime) * 0.65;

      let pickedHex = sampleClipColorAtStagePoint({
        clip: selectedClip,
        asset,
        currentTime,
        sx,
        sy,
        width: STAGE_WIDTH,
        height: STAGE_HEIGHT,
        audioLevel,
        clipById: new Map(clips.map((c) => [c.id, c])),
        deckMap,
      });

      if (!pickedHex) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const px = Math.min(STAGE_WIDTH - 1, Math.max(0, Math.floor(sx)));
        const py = Math.min(STAGE_HEIGHT - 1, Math.max(0, Math.floor(sy)));
        const pixel = ctx.getImageData(px, py, 1, 1).data;
        pickedHex = rgbToHex(pixel[0], pixel[1], pixel[2]);
      }

      const curKeys = evaluateClipColorKeys(selectedClip, currentTime);
      const nextKeys = curKeys.map((ck) => ({ ...ck }));
      while (nextKeys.length <= eyedropperSlotIndex && nextKeys.length < MAX_COLOR_KEYS) {
        nextKeys.push({
          id: `ck-${Date.now()}-${nextKeys.length}`,
          enabled: true,
          color: pickedHex,
          tolerance: 20,
          strength: 100,
        });
      }
      if (nextKeys[eyedropperSlotIndex]) {
        nextKeys[eyedropperSlotIndex] = {
          ...nextKeys[eyedropperSlotIndex],
          enabled: true,
          color: pickedHex,
        };
      }

      updateSelectedClip({ colorKeys: nextKeys }, { saveUndo: true });
      setProjectNotice({
        type: 'success',
        text: `透明化スロット #${eyedropperSlotIndex + 1} に色 ${pickedHex.toUpperCase()} をスポイト設定しました`,
      });
      setEyedropperSlotIndex(null);
      return;
    }

    const hasSolo = soloLanes.some(Boolean);
    const pickOrder = makeRenderOrderComparator(clips, currentTime); // v6.17.0: rigZOrder を考慮した手前順
    const activeClips = clips
      .filter((c) => {
        if (hasSolo && !soloLanes[c.lane]) return false;
        if (!hasSolo && mutedLanes[c.lane]) return false;
        if (lockedLanes[c.lane]) return false;
        return currentTime >= c.startTime && currentTime <= c.endTime;
      })
      .sort((a, b) => pickOrder.keyOnly(b, a) || b.lane - a.lane);

    const target = activeClips.find((c) => c.id === selectedClipId) || activeClips[0];
    if (!target) return;

    // v7.0.16: a stage tap during playback is one of the operations
    // that can coincide with a tab death (v7.0.15 device report);
    // leave it in the session record so the tap is identifiable.
    if (isPlaying) {
      appendInteractionLogLine(`[操作] 再生中ステージタップ (位置 ${currentTime.toFixed(1)}s)`);
    }
    setSelectedClipId(target.id);
    const cur = evaluateClipTransform(target, currentTime);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragHistorySavedRef.current = false;
    dragInfoRef.current = {
      type: 'stage',
      clipId: target.id,
      startPtrX: sx,
      startPtrY: sy,
      origX: cur.x,
      origY: cur.y,
    };
  };

  const handleStagePointerMove = (e) => {
    const info = dragInfoRef.current;
    if (!info || info.type !== 'stage') return;
    if (!dragHistorySavedRef.current) {
      pushUndoSnapshot(clips);
      dragHistorySavedRef.current = true;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * STAGE_WIDTH;
    const sy = ((e.clientY - rect.top) / rect.height) * STAGE_HEIGHT;

    let nextX = info.origX + (sx - info.startPtrX);
    let nextY = info.origY + (sy - info.startPtrY);

    const snapX = Math.abs(nextX) < 18;
    const snapY = Math.abs(nextY) < 18;
    if (snapX) nextX = 0;
    if (snapY) nextY = 0;
    setSnapGuides({ x: snapX, y: snapY });

    updateSelectedClip({ x: Math.round(nextX), y: Math.round(nextY) });
  };

  const handleStagePointerUp = () => {
    if (dragInfoRef.current?.type === 'stage') {
      dragInfoRef.current = null;
      dragHistorySavedRef.current = false;
      setSnapGuides({ x: false, y: false });
    }
  };

  const startTimelineDrag = (e, payload) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = timelineRef.current?.getBoundingClientRect();
    if (!rect || !audioData) return;

    const groupOrigMap = new Map();
    if (payload.type === 'clip-move') {
      const moveSet = new Set(activeTargetIds.includes(payload.clipId) ? activeTargetIds : [payload.clipId]);
      clips.forEach((c) => {
        if (moveSet.has(c.id) && !lockedLanes[c.lane]) {
          groupOrigMap.set(c.id, { startTime: c.startTime, endTime: c.endTime, lane: c.lane });
        }
      });
    }

    dragHistorySavedRef.current = false;
    dragInfoRef.current = {
      ...payload,
      groupOrigMap,
      startClientX: e.clientX,
      startClientY: e.clientY,
      timelineWidth: rect.width,
      timelineHeight: rect.height,
      duration: audioData.duration,
    };
  };

  const handleTimelinePointerMove = (e) => {
    const info = dragInfoRef.current;
    if (!info || info.type === 'stage') return;
    if (!dragHistorySavedRef.current) {
      pushUndoSnapshot(clips);
      dragHistorySavedRef.current = true;
    }

    const dx = e.clientX - info.startClientX;
    const dy = e.clientY - info.startClientY;
    const dt = (dx / Math.max(1, info.timelineWidth)) * info.duration;

    if (info.type === 'clip-move') {
      const laneHeight = (info.timelineHeight - 36) / LANE_COUNT;
      const laneDelta = Math.round(dy / Math.max(24, laneHeight));
      const nextLane = Math.max(0, Math.min(LANE_COUNT - 1, info.origLane + laneDelta));
      const clipLen = info.origEnd - info.origStart;
      const rawStart = Math.max(0, Math.min(info.duration - clipLen, info.origStart + dt));
      const snappedStart = quantizeTime(rawStart, bpm, beatOffset, quantizeEnabled);
      const actualDelta = snappedStart - info.origStart;

      if (info.groupOrigMap && info.groupOrigMap.size > 1) {
        let minStart = Infinity;
        let maxEnd = -Infinity;
        info.groupOrigMap.forEach((v) => {
          if (v.startTime < minStart) minStart = v.startTime;
          if (v.endTime > maxEnd) maxEnd = v.endTime;
        });
        const clampedDelta = Math.max(-minStart, Math.min(info.duration - maxEnd, actualDelta));
        setClips((prev) =>
          prev.map((c) => {
            const orig = info.groupOrigMap.get(c.id);
            if (!orig) return c;
            return {
              ...c,
              startTime: Number((orig.startTime + clampedDelta).toFixed(4)),
              endTime: Number((orig.endTime + clampedDelta).toFixed(4)),
            };
          })
        );
      } else {
        setClips((prev) =>
          prev.map((c) => {
            if (c.id !== info.clipId) return c;
            const targetLane = lockedLanes[nextLane] ? c.lane : nextLane;
            return {
              ...c,
              lane: targetLane,
              startTime: snappedStart,
              endTime: Math.min(info.duration, snappedStart + clipLen),
            };
          })
        );
      }
    } else if (info.type === 'clip-trim-left') {
      const rawStart = Math.max(0, Math.min(info.origEnd - 0.08, info.origStart + dt));
      const snappedStart = quantizeTime(rawStart, bpm, beatOffset, quantizeEnabled);
      setClips((prev) =>
        prev.map((c) => (c.id === info.clipId ? { ...c, startTime: Math.min(c.endTime - 0.08, snappedStart) } : c))
      );
    } else if (info.type === 'clip-trim-right') {
      const rawEnd = Math.max(info.origStart + 0.08, Math.min(info.duration, info.origEnd + dt));
      const snappedEnd = quantizeTime(rawEnd, bpm, beatOffset, quantizeEnabled);
      setClips((prev) =>
        prev.map((c) => (c.id === info.clipId ? { ...c, endTime: Math.max(c.startTime + 0.08, snappedEnd) } : c))
      );
    } else if (info.type === 'kf-move') {
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== info.clipId) return c;
          const maxRel = c.endTime - c.startTime;
          const nextRel = Math.max(0, Math.min(maxRel, info.origKfTime + dt));
          return {
            ...c,
            keyframes: (c.keyframes || [])
              .map((k) => (k.id === info.kfId ? { ...k, time: Number(nextRel.toFixed(3)) } : k))
              .sort((a, b) => a.time - b.time),
          };
        })
      );
    }
  };

  const handleTimelinePointerUp = () => {
    if (dragInfoRef.current && dragInfoRef.current.type !== 'stage') {
      dragInfoRef.current = null;
      dragHistorySavedRef.current = false;
    }
  };

  const handleScrubTimeline = (e) => {
    if (!timelineRef.current || !audioData) return;
    const rect = timelineRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setCurrentTime(ratio * audioData.duration);
  };

  // v6.18.14: 途中で止まった動画書き出し（途中保存）があれば、音源が読み込まれたあとに一度だけ知らせる
  const pendingExportCheckedRef = useRef(false);
  useEffect(() => {
    if (!audioData || pendingExportCheckedRef.current) return;
    pendingExportCheckedRef.current = true;
    let alive = true;
    import('./exportResume.js?ver=8.4.2')
      .then((m) => m.getPendingExportInfo())
      .then((info) => {
        if (!alive || !info) return;
        setProjectNotice({
          type: 'info',
          text: `途中で止まった書き出しがあります（${info.done}/${info.total}フレームまで保存済み）。内容と書き出し設定を変えずに同じ形式（動画・GIF・APNG・WebP）でもう一度書き出すと、続きから書き出します。`,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [audioData]);

  // v6.18.6: 書き出し進捗（フレーム数・経過・残り時間）をまとめて更新する
  const applyExportProgress = (p, detail, info) => {
    const now = performance.now();
    let snapshot = null;
    setExportState((s) => {
      const startedAt = s.startedAt || now;
      const elapsedSec = (now - startedAt) / 1000;
      let etaSec = info && typeof info.etaSec === 'number' ? info.etaSec : null;
      // フレーム情報が無い段階（音声エンコード・仕上げ）は全体の進み具合から見積もる
      if (etaSec === null && p > 0.06 && p < 1) etaSec = (elapsedSec / p) * (1 - p);
      snapshot = {
        ...s,
        progress: p,
        label: detail || s.label,
        startedAt,
        elapsedSec,
        etaSec: etaSec ?? s.etaSec ?? null,
        frames: info && info.total ? { done: info.done, total: info.total } : s.frames || null,
        // v6.18.13: 電話・アプリ切替で一時停止した回数（戻ると続きから再開）
        paused: Boolean(info?.paused),
        resumedCount: (s.resumedCount || 0) + (info?.paused && !s.paused ? 1 : 0),
        resumedFrom: info?.resumedFrom ?? s.resumedFrom ?? null, // v6.18.14: 途中保存から再開したフレーム
      };
      return snapshot;
    });
    return snapshot;
  };

  const handleCancelExport = useCallback(() => {
    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
    }
  }, []);

  // v7.0.8: auto-save hold for the duration of an export (see the
  // refs near autoSaveInFlightRef). begin/end bracket BOTH export
  // handlers; end runs from their finally blocks, so success,
  // failure and abort all release the hold — it can never stick.
  // When the last hold is released, a save timing that arrived
  // during the export is flushed exactly once.
  const beginExportAutoSaveHold = () => {
    if (autoSaveExportHoldRef.current === 0) autoSaveHeldLineRef.current = false;
    autoSaveExportHoldRef.current += 1;
  };
  const endExportAutoSaveHold = () => {
    autoSaveExportHoldRef.current = Math.max(0, autoSaveExportHoldRef.current - 1);
    if (autoSaveExportHoldRef.current === 0 && autoSaveHeldPendingRef.current) {
      autoSaveHeldPendingRef.current = false;
      flushAutoSaveNowRef.current?.();
    }
  };

  const handleExportVideo = async ({
    aiDebugMode = false,
    overrideStartTime = null,
    overrideEndTime = null,
    overrideSoloGroupIds = null,
    overrideClips = null,
    overrideDeckMap = null,
    overrideAiDebugFps = null,
    overrideAiDebugQuality = null,
    overrideAiTextOnly = null,
    overrideTargetSizeMb = null,
    overrideExportResolution = null,
    fileNameSuffix = '',
    customIntroOutro = null,
    customVocalTrack = null,
    customVocalMix = null,
    customBgmVocalCancel = false,
    customBgmVolume = 1,
    useProExport = false,
    proExport = null,
    benchmark = null, // v6.18.18: 書き出しベンチマーク { parallel: 'auto' | 'off', label }
    overrideRanges = null, // v7.0.22: 使用箇所だけの連結書き出し（絶対時刻の範囲リスト）
  } = {}) => {
    if (!audioData || exportState.active) return null;
    beginExportAutoSaveHold(); // v7.0.8: 書き出し中はオートセーブを保留（finally で解除）
    stopAudioPlayback();
    const abortController = new AbortController();
    exportAbortRef.current = abortController;

    const hasOverrideRange = overrideStartTime !== null && overrideEndTime !== null;
    const useSubRange = hasOverrideRange || Boolean(exportRange?.enabled);
    const rangeStart = hasOverrideRange
      ? Math.max(0, Number(overrideStartTime) || 0)
      : useSubRange
      ? Math.max(0, Number(exportRange.start) || 0)
      : 0;
    const rangeEnd = hasOverrideRange
      ? Math.max(rangeStart + 0.1, Math.min(audioData.duration, Number(overrideEndTime) || audioData.duration))
      : useSubRange
      ? Math.max(rangeStart + 0.1, Math.min(audioData.duration, Number(exportRange.end) || audioData.duration))
      : audioData.duration;
    const effSoloGroupIds =
      Array.isArray(overrideSoloGroupIds) && overrideSoloGroupIds.length > 0 ? overrideSoloGroupIds : null;

    const usageRanges = Array.isArray(overrideRanges) && overrideRanges.length > 0 ? overrideRanges : null;
    const usageTotalSec = usageRanges
      ? usageRanges.reduce((sum, r) => sum + Math.max(0, (Number(r.end) || 0) - (Number(r.start) || 0)), 0)
      : 0;
    const soloTag = effSoloGroupIds ? '【グループ単体】' : '';
    const modeLabel = usageRanges
      ? `${soloTag}使用箇所だけのAI確認用動画`
      : aiDebugMode
      ? `${soloTag}AI確認用動画（タイムコード・ID焼き込み）`
      : useProExport
      ? `${soloTag}プロ書き出し`
      : `${soloTag}通常動画`;
    const rangeLabel = usageRanges
      ? ` [使用箇所${usageRanges.length}区間・合計${usageTotalSec.toFixed(1)}秒]`
      : useSubRange
      ? ` [${rangeStart.toFixed(1)}s〜${rangeEnd.toFixed(1)}s]`
      : ' [フル尺]';
    setProjectNotice({
      type: 'info',
      text: `${modeLabel}${rangeLabel} を書き出し準備中...`,
    });
    setExportState({ active: true, progress: 0.01, label: 'レンダリング準備中...', url: null, file: null, meta: '', startedAt: performance.now(), elapsedSec: 0, etaSec: null, frames: null });
    let missingVideoNames = []; // v8.2.1: 読めずに写らなかった動画
    try {
      // v7.0.29: AAC キャッシュの橋渡しは「標準の書き出し」にだけ渡す
      // (クリップ/デッキ差し替え・グループ単体・使用箇所・ベンチマーク
      // は対象外。プロジェクト設定 exportConfig.audioCacheEnabled ===
      // false で無効化)。全尺判定とキー照合は exporter 側が行い、
      // ここでは保持者の受け渡しだけをする。
      const audioCacheBridge =
        !benchmark &&
        !usageRanges &&
        !Array.isArray(overrideClips) &&
        !overrideDeckMap &&
        !effSoloGroupIds &&
        exportConfig.audioCacheEnabled !== false
          ? {
              candidate: audioCacheHolderRef.current?.descriptor || null,
              loadFrames: () => loadAudioCacheFrames(audioCacheHolderRef.current),
              onCapture: (captured) => {
                audioCacheHolderRef.current = {
                  descriptor: captured.descriptor,
                  blob: new Blob([captured.adts], { type: 'audio/aac' }),
                  entryRef: null,
                  blobKey: null,
                };
              },
            }
          : null;
      const { exportCanvasVideo } = await import('./exporter.js?ver=8.4.2');
      const { url, file, engine, elapsedSec, bench } = await exportCanvasVideo({
        benchmark,
        audioCacheBridge,
        audioData,
        clips: Array.isArray(overrideClips) ? overrideClips : clips,
        deckMap: overrideDeckMap || deckMap,
        // v8.1.10: AI確認用動画に焼き込む状態の印（引き継ぎテキスト先頭の印と同じもの）
        aiStateMark: aiDebugMode ? makeAiStateMark({ clipsOverride: overrideClips, deckMapOverride: overrideDeckMap }) : null,
        mutedLanes,
        soloLanes,
        soloGroupIds: effSoloGroupIds,
        fileNameSuffix,
        bgConfig,
        fps: exportConfig.fps,
        videoBitsPerSecond: exportConfig.bitrate,
        sizeLimitEnabled: Boolean(exportConfig.sizeLimitEnabled),
        targetSizeMb: overrideTargetSizeMb !== null ? Number(overrideTargetSizeMb) : Number(exportConfig.targetSizeMb) || 50,
        exportResolution: overrideExportResolution || exportConfig.exportResolution || 'auto',
        startTime: rangeStart,
        endTime: rangeEnd,
        ranges: usageRanges,
        aiDebugMode,
        aiDebugFps: overrideAiDebugFps !== null ? Number(overrideAiDebugFps) : exportConfig.aiDebugFps || 12,
        aiDebugQuality: overrideAiDebugQuality || exportConfig.aiDebugQuality || 'high',
        aiTextOnly: overrideAiTextOnly !== null ? Boolean(overrideAiTextOnly) : Boolean(exportConfig.aiTextOnly),
        exportEngine: exportConfig.exportEngine || 'auto',
        proExport: useProExport ? (proExport || {
          container: exportConfig.proContainer || 'mp4',
          videoCodec: exportConfig.proVideoCodec || 'avc',
          h264Profile: exportConfig.proH264Profile || 'auto',
          bitrateMode: exportConfig.proBitrateMode || 'variable',
          keyFrameIntervalSec: exportConfig.proKeyFrameIntervalSec ?? 2,
          hardwareAcceleration: exportConfig.proHardwareAcceleration || 'no-preference',
          audioCodec: exportConfig.proAudioCodec || 'aac',
          audioBitrate: exportConfig.proAudioBitrate ?? 128_000,
          audioSampleRate: exportConfig.proAudioSampleRate ?? 48000,
          audioChannels: exportConfig.proAudioChannels ?? 2,
        }) : null,
        bpm,
        beatOffset,
        effectSets,
        introOutroConfig: customIntroOutro,
        vocalTrack: customVocalTrack,
        vocalMixConfig: customVocalMix,
        bgmVocalCancel: Boolean(customBgmVocalCancel),
        bgmVolume: Number(customBgmVolume ?? 1),
        signal: abortController.signal,
        onPhase: appendExportLogLine,
        onVideosMissing: (names) => { missingVideoNames = names; },
        onProgress: (p, detail = '', info = null) => {
          applyExportProgress(p, detail, info);
          const pctStr = `${(p * 100).toFixed(1)}%`;
          const extra = info && info.total ? ` ${info.done}/${info.total}フレーム` : '';
          const eta = info && typeof info.etaSec === 'number' ? ` 残り約${formatClock(info.etaSec)}` : '';
          setProjectNotice({
            type: 'info',
            text: `${modeLabel}${rangeLabel} 書き出し中 ${pctStr}${extra}${eta}${!extra && detail ? ` — ${detail}` : ''}`,
          });
        },
      });
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const secText = typeof elapsedSec === 'number' ? `${elapsedSec.toFixed(1)}秒` : '';
      const metaText = [engine, secText, `${sizeMb}MB`, missingVideoText(missingVideoNames)].filter(Boolean).join(' / ');
      setExportState({ active: false, progress: 1, label: '書き出し完了', url, file, meta: metaText });
      setProjectNotice({
        type: missingVideoNames.length > 0 ? 'error' : 'success',
        text: `${modeLabel}${rangeLabel} の出力完了 (${file.name} | ${metaText})`,
      });
      return { url, file, engine, elapsedSec, bench };
    } catch (err) {
      setExportState({ active: false, progress: 0, label: '書き出し中断', url: null, file: null, meta: '' });
      if (err?.name === 'AbortError' || abortController.signal.aborted) {
        setProjectNotice({ type: 'info', text: '動画の書き出しを中止しました。' });
      } else {
        setProjectNotice({ type: 'error', text: `書き出しエラー: ${err.message}` });
      }
      if (benchmark) throw err;
      return null;
    } finally {
      exportAbortRef.current = null;
      endExportAutoSaveHold(); // v7.0.8: 成功・失敗・中断のすべてで保留を解除する
    }
  };

  handleExportVideoRef.current = handleExportVideo;

  const handleExportAnimatedImage = async ({
    format = null,
    aiDebugMode = false,
    overrideStartTime = null,
    overrideEndTime = null,
    overrideSoloGroupIds = null,
    overrideClips = null,
    overrideDeckMap = null,
    overrideResolution = null,
    overrideFps = null,
    overrideLoopCount = null,
    overrideTransparentBg = null,
    overrideGifColors = null,
    overrideGifDither = null,
    overrideWebpQuality = null,
    fileNameSuffix = '',
    customIntroOutro = null,
  } = {}) => {
    if (!audioData || exportState.active) return;
    beginExportAutoSaveHold(); // v7.0.8: 書き出し中はオートセーブを保留（finally で解除）
    stopAudioPlayback();
    const abortController = new AbortController();
    exportAbortRef.current = abortController;

    const effFormatRaw = String(format || exportConfig.animFormat || 'gif').toLowerCase();
    const effFormat = effFormatRaw === 'apng' ? 'apng' : effFormatRaw === 'webp' ? 'webp' : 'gif';
    const fmtLabelMap = { gif: 'アニメーションGIF', apng: 'APNG（アニメPNG）', webp: 'アニメーションWebP' };
    const fmtLabel = fmtLabelMap[effFormat] || 'アニメーション画像';

    const hasOverrideRange = overrideStartTime !== null && overrideEndTime !== null;
    const useSubRange = hasOverrideRange || Boolean(exportRange?.enabled);
    const rangeStart = hasOverrideRange
      ? Math.max(0, Number(overrideStartTime) || 0)
      : useSubRange
      ? Math.max(0, Number(exportRange.start) || 0)
      : 0;
    const rangeEnd = hasOverrideRange
      ? Math.max(rangeStart + 0.1, Math.min(audioData.duration, Number(overrideEndTime) || audioData.duration))
      : useSubRange
      ? Math.max(rangeStart + 0.1, Math.min(audioData.duration, Number(exportRange.end) || audioData.duration))
      : audioData.duration;
    const effSoloGroupIds =
      Array.isArray(overrideSoloGroupIds) && overrideSoloGroupIds.length > 0 ? overrideSoloGroupIds : null;

    const soloTag = effSoloGroupIds ? '【グループ単体】' : '';
    const rangeLabel = useSubRange ? ` [${rangeStart.toFixed(1)}s〜${rangeEnd.toFixed(1)}s]` : ' [フル尺]';
    setProjectNotice({
      type: 'info',
      text: `${soloTag}${fmtLabel}${rangeLabel} を書き出し準備中...`,
    });
    setExportPreviewModalOpen(false);
    setExportState({ active: true, progress: 0.01, label: `${effFormat.toUpperCase()} 準備中...`, url: null, file: null, meta: '', format: effFormat, startedAt: performance.now(), elapsedSec: 0, etaSec: null, frames: null });

    let missingVideoNames = []; // v8.2.1: 読めずに写らなかった動画
    try {
      const { exportCanvasAnimatedImage } = await import('./exporter.js?ver=8.4.2');
      const { url, file, engine, elapsedSec, outWidth, outHeight } = await exportCanvasAnimatedImage({
        audioData,
        clips: Array.isArray(overrideClips) ? overrideClips : clips,
        deckMap: overrideDeckMap || deckMap,
        mutedLanes,
        soloLanes,
        soloGroupIds: effSoloGroupIds,
        fileNameSuffix,
        bgConfig,
        format: effFormat,
        resolution: overrideResolution || exportConfig.animResolution || '360p',
        fps: overrideFps !== null ? Number(overrideFps) : Number(exportConfig.animFps) || 12,
        loopCount: overrideLoopCount !== null ? Number(overrideLoopCount) : Number(exportConfig.animLoopCount ?? 0),
        gifColors: overrideGifColors !== null ? Number(overrideGifColors) : Number(exportConfig.gifColors) || 256,
        gifDither: overrideGifDither !== null ? Boolean(overrideGifDither) : exportConfig.gifDither !== false,
        webpQuality: overrideWebpQuality !== null ? Number(overrideWebpQuality) : Number(exportConfig.webpQuality) || 80,
        transparentBg: overrideTransparentBg !== null ? Boolean(overrideTransparentBg) : Boolean(exportConfig.animTransparentBg),
        startTime: rangeStart,
        endTime: rangeEnd,
        aiDebugMode: Boolean(aiDebugMode),
        aiTextOnly: Boolean(exportConfig.aiTextOnly),
        // v8.1.10: AI確認用アニメ画像にも状態の印
        aiStateMark: aiDebugMode ? makeAiStateMark({ clipsOverride: overrideClips, deckMapOverride: overrideDeckMap }) : null,
        bpm,
        beatOffset,
        effectSets,
        introOutroConfig: customIntroOutro,
        signal: abortController.signal,
        onVideosMissing: (names) => { missingVideoNames = names; },
        onProgress: (p, detail = '', info = null) => {
          applyExportProgress(p, detail, info);
          const pctStr = `${(p * 100).toFixed(1)}%`;
          const extra = info && info.total ? ` ${info.done}/${info.total}フレーム` : '';
          const eta = info && typeof info.etaSec === 'number' ? ` 残り約${formatClock(info.etaSec)}` : '';
          setProjectNotice({
            type: 'info',
            text: `${soloTag}${fmtLabel}${rangeLabel} 書き出し中 ${pctStr}${extra}${eta}${!extra && detail ? ` — ${detail}` : ''}`,
          });
        },
      });
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const secText = typeof elapsedSec === 'number' ? `${elapsedSec.toFixed(1)}秒` : '';
      const metaText = [engine, `${outWidth}×${outHeight}`, secText, `${sizeMb}MB`, missingVideoText(missingVideoNames)].filter(Boolean).join(' / ');
      setExportState({ active: false, progress: 1, label: '書き出し完了', url, file, meta: metaText, format: effFormat });
      setProjectNotice({
        type: missingVideoNames.length > 0 ? 'error' : 'success',
        text: `${soloTag}${fmtLabel}${rangeLabel} の出力完了 (${file.name} | ${metaText})`,
      });
    } catch (err) {
      setExportState({ active: false, progress: 0, label: '書き出し中断', url: null, file: null, meta: '', format: '' });
      if (err?.name === 'AbortError' || abortController.signal.aborted) {
        setProjectNotice({ type: 'info', text: `${fmtLabel}の書き出しを中止しました。` });
      } else {
        setProjectNotice({ type: 'error', text: `${fmtLabel}書き出しエラー: ${err.message}` });
      }
    } finally {
      exportAbortRef.current = null;
      endExportAutoSaveHold(); // v7.0.8: 成功・失敗・中断のすべてで保留を解除する
    }
  };

  handleExportAnimatedImageRef.current = handleExportAnimatedImage;

  const handleShareExport = async () => {
    if (!exportState.file) return;
    if (navigator.canShare && navigator.canShare({ files: [exportState.file] })) {
      await navigator.share({ files: [exportState.file], title: 'VERMILION STUDIO Edit' });
    } else if (exportState.url) {
      const a = document.createElement('a');
      a.href = exportState.url;
      a.download = exportState.file.name;
      a.click();
    }
  };

  // --- v4.3.0: IndexedDB 2-Tier Auto-Save & Recovery ---
  useEffect(() => {
    autoSaveBannerRef.current = autoSaveBanner;
  }, [autoSaveBanner]);

  useEffect(() => {
    latestAutoSaveStateRef.current = {
      audioData,
      deck,
      clips,
      bpm,
      beatOffset,
      effectSets,
      quantizeEnabled,
      mutedLanes,
      soloLanes,
      lockedLanes,
      bgConfig,
      exportConfig,
      groupNames,
      effectSets,
      fileNameBase,
      loadedFileName, // v8.1.10
      assetGroups,
      sceneGroups,
      stills,
      references,
      stageSize: stageSizeAsk ? null : stageSize, // v8.2.2: 未確認の間は書かない
      aiEditHistory, // v8.2.2
      // v7.0.29: フラッシュ時に保持者で上書きされる (下記 flush 参照)。
      // ここでは現在の保持者をそのまま載せる。
      audioCache: audioCacheHolderRef.current,
      selectedClipId,
    };
  }, [
    audioData,
    deck,
    clips,
    bpm,
    beatOffset,
    effectSets,
    quantizeEnabled,
    mutedLanes,
    soloLanes,
    lockedLanes,
    bgConfig,
    exportConfig,
    groupNames,
    effectSets,
    fileNameBase,
    loadedFileName,
    assetGroups,
    sceneGroups,
    stills,
    references,
    stageSize,
    stageSizeAsk,
    aiEditHistory,
    selectedClipId,
  ]);

  // Check IndexedDB for previous autosave on startup
  useEffect(() => {
    let cancelled = false;
    // v6.20.29: 起動時サマリ読みのフェーズ行（復元経路のみ・記録のみ）。
    // バナー表示のためのスナップショット全件読みは復元の見出し秒数の
    // 外にある（監査の第1容疑）ため、所要と件数を残して実機で切り分け
    // られるようにする。行は appendLoadLogLine のバッファに入り、
    // 復元が記録されるときにそのレコードへ引き継がれる。
    appendLoadLogLine('[復元] サマリ読み 開始');
    const summaryT0 = performance.now();
    getAutoSaveSummary().then((summary) => {
      appendLoadLogLine(
        `[復元] サマリ読み 完了 (${Math.round(performance.now() - summaryT0)}ms, 素材${summary?.assetCount ?? 0}件/クリップ${summary?.clipCount ?? 0}件)`
      );
      if (!cancelled && summary) {
        setAutoSaveBanner(summary);
        // v6.20.33: 復元バナーが出るイベントではヘッダーメニューも
        // 一時的にホバー表示する。
        flashHeaderMenu();
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const flushAutoSaveNow = useCallback(async ({ force = false } = {}) => {
    if (!force && !appSettings.autoSaveEnabled) return; // v6.18.0: 設定でOFFなら自動保存しない（「今すぐ保存」は force）
    if (!autoSaveReadyRef.current || autoSaveBannerRef.current) return;
    // v7.0.8: an export is running — hold this auto-save start.
    // The timing is not lost: it is marked pending and flushed
    // once by endExportAutoSaveHold when the export ends. A manual
    // save (force, 「今すぐ保存」) is never held. The hold itself is
    // recorded once per export so the session record can show the
    // two jobs no longer overlap.
    if (!force && autoSaveExportHoldRef.current > 0) {
      autoSaveHeldPendingRef.current = true;
      if (!autoSaveHeldLineRef.current) {
        autoSaveHeldLineRef.current = true;
        appendExportLogLine('[書き出し] オートセーブ保留');
      }
      return;
    }
    if (autoSaveInFlightRef.current) return;
    const snapState = latestAutoSaveStateRef.current;
    if (!snapState?.audioData) return;

    // v7.0.29: AAC キャッシュは ref 保持で state の依存配列に無いため、
    // フラッシュ時点の保持者でスナップショット側を差し替える。バイトが
    // メモリに無い保持者 (ZIP 由来 entryRef / 復元 blobKey) はここで
    // 一度だけ実体化し、以降の保存では blob としてそのまま残る。
    // 実体化に失敗しても保存自体はキャッシュ無しで続行する。
    let effectiveSnapState = snapState;
    const cacheHolder = audioCacheHolderRef.current;
    if (cacheHolder?.descriptor) {
      if (!(cacheHolder.blob instanceof Blob)) {
        const frames = await loadAudioCacheFrames(cacheHolder);
        if (frames) cacheHolder.blob = new Blob([frames], { type: 'audio/aac' });
      }
      effectiveSnapState = { ...snapState, audioCache: cacheHolder };
    } else if (snapState.audioCache) {
      effectiveSnapState = { ...snapState, audioCache: null };
    }

    // v8.0.0: MIDI ベイクキャッシュも同じ作法で差し替える。ベイク
    // 済みバッファがあれば WAV 化して保持者に載せ、キーが変わって
    // いれば作り直す (失効判定はスナップショット側のキー照合)。
    const snapAudio = effectiveSnapState.audioData;
    if (snapAudio?.kind === 'midi' && snapAudio.audioBuffer && snapAudio._midiBakeKey) {
      const bakeHolder = midiBakeCacheHolderRef.current;
      if (!bakeHolder || bakeHolder.key !== snapAudio._midiBakeKey || !(bakeHolder.blob instanceof Blob)) {
        midiBakeCacheHolderRef.current = {
          key: snapAudio._midiBakeKey,
          blob: audioBufferToWavBlob(snapAudio.audioBuffer),
          blobKey: null,
        };
      }
      effectiveSnapState = { ...effectiveSnapState, midiBakeCache: midiBakeCacheHolderRef.current };
    } else if (effectiveSnapState.midiBakeCache) {
      effectiveSnapState = { ...effectiveSnapState, midiBakeCache: null };
    }

    autoSaveInFlightRef.current = true;
    setAutoSaveStatus((s) => ({ ...s, saving: true }));
    // v6.20.13: session watchdog milestone only — the save itself is
    // untouched. The first auto-save start per phase also leaves one
    // line (with the deck size) as crash evidence.
    const autoSaveAssetCount = Array.isArray(snapState.deck) ? snapState.deck.length : null;
    markLoadLogMilestone('autosave-start', {
      detail: autoSaveAssetCount != null ? `assets=${autoSaveAssetCount}` : null,
      line: autoSaveAssetCount != null ? `[保存] オートセーブ開始 (素材${autoSaveAssetCount}件)` : '[保存] オートセーブ開始',
      lineOnceKey: 'autosave-start',
    });
    // v6.20.16: line-once keys for THIS save's sub-milestone lines.
    // The set is local to one flush, so each save leaves its own
    // waypoint lines (once per phase) in the session record.
    const writtenSaveLineKeys = new Set();
    try {
      const res = await saveAutoSaveSnapshot(effectiveSnapState, {
        // v6.20.15: forward the save's internal waypoints to the session
        // watchdog. v6.20.14's container save still died between
        // autosave-start and autosave-done on device, so the save now
        // reports its own steps (breakdown / container / per-asset
        // progress / serialize / write / prune) and the last one
        // reached names the step the tab died in.
        // v6.20.16: each waypoint's line is ALSO written through the
        // recorder's line channel, explicitly and once per save, so
        // the save's steps appear in the record's line log — the
        // popup's readable channel — and not only in its milestones
        // (of which the popup headline shows just the last one). The
        // milestone is recorded without a line so the two channels
        // never duplicate, and the dedupe scope is now one save
        // instead of milestone()'s once-per-load-phase keys, under
        // which a later save's waypoint lines were suppressed.
        onSaveEvent: (ev) => {
          markLoadLogMilestone(ev.stage, {
            detail: ev.detail ?? null,
          });
          const saveLine = ev.line ?? null;
          if (saveLine) {
            const onceKey = ev.lineOnceKey ?? ev.stage;
            if (!writtenSaveLineKeys.has(onceKey)) {
              writtenSaveLineKeys.add(onceKey);
              if (loadLogRecorderRef.current) loadLogRecorderRef.current.line(saveLine);
            }
          }
        },
      });
      if (res?.savedAt) {
        setAutoSaveStatus({ saving: false, savedAt: res.savedAt });
        markLoadLogMilestone('autosave-done');
        // v6.20.21: arm the post-save survival checkpoints (first
        // completed save of the session only; measurement only —
        // the save itself is already done at this point).
        armAutoSaveSurvivalCheckpoints();
      } else {
        setAutoSaveStatus((s) => ({ ...s, saving: false }));
        markLoadLogMilestone('autosave-failed');
        // v6.20.33: 保存エラーイベントでヘッダーメニューを一時表示。
        flashHeaderMenu();
      }
    } catch (err) {
      console.warn('[VERMILION] Auto-save failed:', err);
      setAutoSaveStatus((s) => ({ ...s, saving: false }));
      markLoadLogMilestone('autosave-failed');
      // v6.20.33: 保存エラーイベントでヘッダーメニューを一時表示。
      flashHeaderMenu();
    } finally {
      autoSaveInFlightRef.current = false;
    }
  }, []);
  flushAutoSaveNowRef.current = flushAutoSaveNow;

  // v6.18.1: 読込メニューは外側のタップ／Escで閉じる
  useEffect(() => {
    if (!loadMenuOpen) return undefined;
    const onDown = (ev) => {
      if (loadMenuRef.current && !loadMenuRef.current.contains(ev.target)) setLoadMenuOpen(false);
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') setLoadMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [loadMenuOpen]);
  useEffect(() => {
    if (!saveMenuOpen) return undefined;
    const onDown = (ev) => {
      if (saveMenuRef.current && !saveMenuRef.current.contains(ev.target)) setSaveMenuOpen(false);
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') setSaveMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [saveMenuOpen]);

  // Debounced auto-save (~1.8s after edits settle)
  useEffect(() => {
    if (!autoSaveReadyRef.current || autoSaveBanner || !audioData || !appPrefs.autoSaveEnabled) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      flushAutoSaveNow();
    }, Math.max(1, Number(appPrefs.autoSaveDelaySec) || 2) * 1000); // v6.18.0: 設定画面で変更可
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    autoSaveBanner,
    audioData,
    deck,
    clips,
    bpm,
    beatOffset,
    quantizeEnabled,
    mutedLanes,
    soloLanes,
    lockedLanes,
    bgConfig,
    exportConfig,
    groupNames,
    effectSets,
    assetGroups,
    sceneGroups,
    stills, // v6.20.37: stills-only edits must trigger auto-save too
    references, // v6.20.39: references-only edits must trigger auto-save too
    stageSize, // v8.2.2: サイズだけを変えたときも保存する
    stageSizeAsk,
    aiEditHistory,
    flushAutoSaveNow,
    appPrefs.autoSaveEnabled,
    appPrefs.autoSaveDelaySec,
  ]);

  // v8.1.13: 変形でつなぐ組の対応を、手が空いているときに1組ずつ計算しておく
  // （再生中に初めて来た組をその場で計算すると、1回だけ引っかかるため）。
  useEffect(() => {
    if (isPlaying || loadState.active || exportState.active) return undefined;
    if (!clips.some(clipUsesSwapMorph)) return undefined;
    let timer = 0;
    const step = () => {
      timer = 0;
      if (prewarmMorphFields(clips, deckMap, 1) > 0) timer = setTimeout(step, 60);
    };
    timer = setTimeout(step, 400);
    return () => clearTimeout(timer);
  }, [clips, deckMap, isPlaying, loadState.active, exportState.active]);

  // v8.2.0: 染める絵も、手が空いているときに1枚ずつ作っておく
  useEffect(() => {
    if (isPlaying || loadState.active || exportState.active) return undefined;
    if (!clips.some(clipUsesDye)) return undefined;
    let timer = 0;
    const step = () => {
      timer = prewarmDyedImages(clips, deckMap) ? setTimeout(step, 60) : 0;
    };
    timer = setTimeout(step, 600);
    return () => clearTimeout(timer);
  }, [clips, deckMap, isPlaying, loadState.active, exportState.active]);

  // v8.1.12: iPhone Safari が裏で手放したキャンバスの絵を入れ直す（canvasGuard.js）。
  // 読み込み直後・再生の開始と停止・アセット管理を開いたとき・アプリへ戻ったときに確かめる。
  // 正常なら小さな作業キャンバスを1回読むだけで、何も変えない。
  const canvasGuardRef = useRef({ busy: false, warnedDeck: null, lostNames: [], lostTimer: null });
  const canvasGuardStateRef = useRef(null);
  canvasGuardStateRef.current = { deck, loading: loadState.active, exporting: exportState.active, currentTime };
  playbackVitalsLineRef.current = () => {
    const lp = livePlayheadRef.current;
    if (!lp.live) return null;
    const mib = (bytes) => (bytes / 1048576).toFixed(0);
    let deckPx = 0;
    for (const d of deck) if (d?.canvas) deckPx += d.canvas.width * d.canvas.height;
    const buffers = [audioData?._wholeTrackBuffer, audioData?.audioBuffer, ...(getMainSegments(audioData) || []).map((s) => s?.audioBuffer)];
    const pcm = [...new Set(buffers.filter(Boolean))].reduce((sum, b) => sum + b.length * b.numberOfChannels * 4, 0);
    const ds = getDownscaleCacheStats();
    const tb = getTextBitmapCacheStats();
    const mo = getMorphCacheStats();
    const dy = getDyeCacheStats(); // v8.2.0
    const fx = getFlexCacheStats(); // v8.4.0
    return `[再生] 進行 (位置 ${lp.t.toFixed(1)}s, 素材 ${mib(deckPx * 4)}MiB, 音声 ${mib(pcm)}MiB, 縮小 ${mib((ds.pixels + ds.transientPixels) * 4)}MiB, 文字 ${mib(tb.pixels * 4)}MiB${mo.sourceBytes + mo.outBytes > 0 ? `, 変形 ${mib(mo.sourceBytes + mo.outBytes)}MiB` : ''}${dy.pixels > 0 ? `, 染め ${mib(dy.pixels * 4)}MiB` : ''}${fx.outBytes > 0 ? `, しなり ${mib(fx.outBytes)}MiB` : ''})`;
  };
  const redrawAfterCanvasRestore = () => {
    clearRendererImageCaches();
    clearTextCardCache();
    const lp = livePlayheadRef.current;
    renderPreviewAtRef.current?.(lp.live ? lp.t : canvasGuardStateRef.current.currentTime);
  };
  const checkDeckImages = async (reason) => {
    const guard = canvasGuardRef.current;
    const { deck: targetDeck, loading, exporting } = canvasGuardStateRef.current;
    if (guard.busy || loading || exporting || !targetDeck?.length) return;
    guard.busy = true;
    try {
      const res = await repairBlankDeckImages(targetDeck);
      const empty = res.transparent.length + res.lost.length;
      if (res.restored.length > 0) {
        redrawAfterCanvasRestore();
        appendInteractionLogLine(`[画像] 中身が消えた絵を入れ直した (${res.restored.length}/${res.images}点, ${reason})`);
        setProjectNotice({ type: 'info', text: `消えていた絵 ${res.restored.length} 点を入れ直しました` });
      }
      // 同じ素材一覧では1回だけ知らせる
      if (empty > 0 && guard.warnedDeck !== targetDeck) {
        guard.warnedDeck = targetDeck;
        appendInteractionLogLine(
          `[画像] 透明な絵 ${empty}/${res.images}点 (戻せない絵 ${res.lost.length}点, ${reason})`
        );
        if (res.lost.length > 0) {
          setProjectNotice({ type: 'error', text: `絵 ${res.lost.length} 点の中身が消えています` });
        } else if (empty >= 3 && empty > res.images / 2) {
          setProjectNotice({ type: 'error', text: `このファイルの絵は ${empty} 点が空です` });
        }
      }
    } catch (err) {
      console.warn('[VERMILION] deck image check failed:', err);
    } finally {
      guard.busy = false;
    }
  };
  const checkDeckImagesRef = useRef(null);
  checkDeckImagesRef.current = checkDeckImages;
  useEffect(() => {
    if (loadState.active) return undefined;
    const timer = setTimeout(
      () => void checkDeckImagesRef.current(assetManagerOpen ? 'アセット管理' : isPlaying ? '再生開始' : '読込・停止後'),
      300
    );
    return () => clearTimeout(timer);
  }, [loadState.active, isPlaying, assetManagerOpen]);
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === 'visible') setTimeout(() => void checkDeckImagesRef.current('画面へ戻った'), 300);
    };
    document.addEventListener('visibilitychange', onShow);
    // 保存の途中で直した／直せなかった絵の通知。直せないまま保存された絵は、
    // 保存が終わってから確認ダイアログで必ず知らせる（通知の1行は読み飛ばされるため）。
    const guard = canvasGuardRef.current;
    const announceLost = () => {
      guard.lostTimer = null;
      if (canvasGuardStateRef.current.loading) {
        guard.lostTimer = setTimeout(announceLost, 800);
        return;
      }
      const names = [...new Set(guard.lostNames)];
      guard.lostNames = [];
      if (names.length === 0) return;
      window.alert(
        `${translateJa('保存したファイルに、中身が消えた絵が入っています。前の保存ファイルは消さずに残してください。')}\n\n${names
          .slice(0, 8)
          .join('\n')}${names.length > 8 ? `\n… (${names.length})` : ''}`
      );
    };
    setCanvasGuardEventSink((event) => {
      if (event.type === 'restored-on-save') {
        appendInteractionLogLine(`[画像] 保存中に絵を入れ直した: ${event.name}`);
        redrawAfterCanvasRestore();
      } else if (event.type === 'lost-on-save') {
        appendInteractionLogLine(`[画像] 中身が消えたまま保存した絵: ${event.name}`);
        guard.lostNames.push(event.name);
        if (!guard.lostTimer) guard.lostTimer = setTimeout(announceLost, 800);
      }
    });
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      setCanvasGuardEventSink(null);
      if (guard.lostTimer) clearTimeout(guard.lostTimer);
    };
  }, []);

  // Immediate flush when switching apps / backgrounding tab (crucial for iPhone Safari)
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        if (autoSaveTimerRef.current) {
          clearTimeout(autoSaveTimerRef.current);
          autoSaveTimerRef.current = null;
        }
        flushAutoSaveNow();
      }
    };
    const onPageHide = () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      flushAutoSaveNow();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushAutoSaveNow]);

  const handleRestoreAutoSave = async () => {
    stopAudioPlayback();
    // v6.20.35: block playback from here until the restore settles
    // (the v6.20.34 fatal sequence started exactly in this window).
    beginPlaybackBlock();
    const startedAt = performance.now();
    // v6.20.29: 復元も新規読み込みと同じ条件・同じ節目でセッション記録を
    // 通す（記録のみ。復元そのものの挙動は変えない）。記録の自動ONは
    // 新規の onEstimate と同じ素材数（200件以上）で判定し、開始行には
    // 起動時のサマリ読み行（バッファ内）が先行する。
    loadLogUserSetRef.current = false;
    loadLogEnabledRef.current = shouldAutoRecordLoadLog({ assetCount: autoSaveBanner?.assetCount ?? null });
    clearLoadLogFinishTimer();
    loadLogLoadActiveRef.current = false;
    appendLoadLogLine('[読込] 開始 (経路=復元)');
    if (loadLogEnabledRef.current) {
      startLoadLogRecorder(autoSaveBanner?.audioName || '自動保存データ');
    }
    setLoadState({
      active: true,
      progress: 0.05,
      fileName: autoSaveBanner?.audioName || '自動保存データ',
      step: '前回の自動保存データを復元中...',
      detail: '',
      startedAt,
    });
    try {
      const restored = await restoreAutoSaveSnapshot({
        onProgress: ({ progress, step, detail, log }) => {
          setLoadState((s) => ({
            ...s,
            progress,
            step: step || s.step,
            detail: detail !== undefined ? detail : s.detail,
          }));
          // v6.20.29: フェーズ行と進捗をセッション記録へ（新規読み込みの
          // onProgress と同じ転送。記録のみ）
          if (log) {
            const newLines = Array.isArray(log) ? log : [log];
            loadLogLinesRef.current = [...loadLogLinesRef.current, ...newLines].slice(-50);
            if (loadLogLoadActiveRef.current && loadLogRecorderRef.current) {
              newLines.forEach((l) => loadLogRecorderRef.current.line(l));
            }
          }
          if (loadLogLoadActiveRef.current && loadLogRecorderRef.current) {
            const itemMatch = /\((\d+)\s*\/\s*(\d+)\)/.exec(step || '');
            loadLogRecorderRef.current.progress(
              `${step || ''}${detail ? ` (${detail})` : ''}`,
              itemMatch ? Number(itemMatch[1]) : null
            );
          }
        },
      });
      // v7.0.4: 壊れたスナップショットの区間自己修復。全区間が同じ
      // 実体（曲全体の blob）を指していると、区間境界で曲が頭に戻る。
      // 状態反映の前に、曲全体のファイルからフレーム境界で区間化
      // し直す。直せない場合はその旨を記録に残し、データは元のまま
      // 保持する（次回の自動保存で直った区間が保存し直される）。
      if (restored.audioData && isSegmentedMainAudio(restored.audioData)) {
        const repair = await repairDegenerateMainSegments(getMainSegments(restored.audioData), {
          name: restored.audioData.name || 'audio',
        });
        if (repair.repaired) {
          restored.audioData = {
            ...restored.audioData,
            ...createSegmentedMainAudioData({
              segments: repair.segments,
              name: restored.audioData.name || undefined,
              previousNames: restored.audioData.previousNames || null,
              provenance: repair.provenance,
            }),
          };
          // v7.0.39: 修復で区間列が作り直されたので、修復前の記録が
          // 残っていたら落とす（新しい記録は上の生成で付いている）。
          // CRC 照合でも落ちるので実害はないが、記録の意味を正確に。
          if (!repair.provenance) delete restored.audioData.mainProvenance;
          appendLoadLogLine(
            '[復元] 区間自己修復: 全区間が同じ実体を指していたため、曲全体から区間化し直しました'
          );
        } else if (repair.degenerate) {
          appendLoadLogLine(`[復元] 区間自己修復 不可: ${repair.reason || '理由不明'}`);
        }
      }
      // v7.0.28: pre-determine the split planner's values for the
      // restored project (deck byte sizes + segment canByteSlice),
      // so a split dialog opened right after a restore plans from
      // prepared values instead of measuring on first open.
      await ensureDeckAssetBytesDetermined(restored.deck);
      await determineMainAudioByteModel(restored.audioData);
      // v8.0.0: MIDI ベイクキャッシュの保持者を復元し、キーが合えば
      // ベイク済み PCM をそのまま音源バッファへ戻す (再ベイク回避)。
      // キーが合わない・読めない場合は通常のベイクへ倒れるだけ。
      midiBakeCacheHolderRef.current = restored.midiBakeCache
        ? { key: restored.midiBakeCache.key, blob: null, blobKey: restored.midiBakeCache.blobKey }
        : null;
      if (restored.audioData?.kind === 'midi') {
        const bakeHolder = midiBakeCacheHolderRef.current;
        if (
          bakeHolder?.key &&
          bakeHolder.key === midiBakeKey(restored.audioData.midiBytesCrc || 0, restored.audioData.midiSettings)
        ) {
          try {
            const blob = await readAutoSaveBlobRecord(bakeHolder.blobKey);
            if (blob) {
              const actx = new AudioContext({sampleRate:48000});
              try {
                const decoded = await actx.decodeAudioData(await blob.arrayBuffer());
                restored.audioData.audioBuffer = decoded;
                restored.audioData.sourceAudioBuffer = decoded;
                restored.audioData._midiBakeKey = bakeHolder.key;
                restored.audioData.peaks = extractPeaks(
                  decoded,
                  peakSamplesForDuration(restored.audioData.duration)
                );
                bakeHolder.blob = blob;
                appendLoadLogLine('[復元] MIDIベイクキャッシュを使用 (再ベイク省略)');
              } finally {
                await actx.close().catch(() => {});
              }
            }
          } catch (err) {
            console.warn('[VERMILION] MIDI bake cache restore failed:', err);
          }
        }
      }
      appendLoadLogLine('[読込] 復元 完了・状態反映 開始');
      setLoadLogStage('imported');
      markLoadPhaseMilestone('imported');
      setAudioData(restored.audioData);
      setDeck(restored.deck);
      // v8.0.0: MIDI メインならミラー素材の結線を保証する。
      if (restored.audioData?.kind === 'midi') syncMidiMirrorAsset(restored.audioData);
      setClips(restored.clips);
      setHistoryPast([]);
      setHistoryFuture([]);
      setBpm(restored.bpm);
      setBeatOffset(restored.beatOffset);
      setQuantizeEnabled(restored.quantizeEnabled);
      setMutedLanes(restored.mutedLanes);
      setSoloLanes(restored.soloLanes);
      setLockedLanes(restored.lockedLanes);
      setBgConfig(restored.bgConfig);
      // v8.2.2: 記録があればそのサイズで開く。無い古い自動保存は既定の
      // 720x1280 で開いたうえで、どちらにするかを画面でたずねる。
      applyStageSize(restored.stageSize || DEFAULT_STAGE_SIZE);
      setStageSizeAsk(restored.stageSize ? null : { hint: restored.stageSizeHint || null });
      if (!restored.stageSize) appendLoadLogLine('[復元] 画面サイズの記録なし (v8.2.1以前の自動保存)');
      setAiEditHistory(Array.isArray(restored.aiEditHistory) ? restored.aiEditHistory : []); // v8.2.2
      setExportConfig((prev) => ({ ...prev, ...(restored.exportConfig || {}) }));
      setGroupNames(restored.groupNames || {});
      setEffectSets(restored.effectSets || {});
      setFileNameBase(restored.fileNameBase || '');
      setLoadedFileName(sanitizeLoadedFileName(restored.loadedFileName || '')); // v8.1.10
      setAssetGroups(Array.isArray(restored.assetGroups) ? restored.assetGroups : []);
      setSceneGroups(Array.isArray(restored.sceneGroups) ? restored.sceneGroups : []);
      setStills(Array.isArray(restored.stills) ? restored.stills : []);
      setReferences(Array.isArray(restored.references) ? restored.references : []);
      // v7.0.29: AAC キャッシュの保持者を復元する (記述子 + blob キー)。
      audioCacheHolderRef.current = restored.audioCache
        ? {
            descriptor: restored.audioCache.descriptor,
            blob: null,
            entryRef: null,
            blobKey: restored.audioCache.blobKey,
          }
        : null;
      setSoloGroupIds(null);
      setActiveGroupPreview(null);
      setSelectedClipId(restored.selectedClipId || restored.clips[0]?.id || null);
      setCurrentTime(0);
      setAutoSaveBanner(null);
      autoSaveReadyRef.current = true;
      setAutoSaveStatus({ saving: false, savedAt: restored.savedAt });
      appendLoadLogLine('[読込] 状態反映 完了');
      setLoadLogStage('applied');
      markLoadPhaseMilestone('applied');

      const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
      // v6.20.29: 初回描画（rAF 2回通過後）と「安定」までの遅延完了を
      // 新規読み込みと同じ仕組みで記録する。
      markLoadFirstRenderDone(startedAt);
      scheduleLoadLogFinish(Number(elapsedSec));
      // v6.20.35: lift the playback block at the same 'stable'
      // point as the load log's deferred finish.
      schedulePlaybackUnblock();
      setProjectNotice({
        type: 'success',
        text: `前回の自動保存データを復元しました (${elapsedSec}秒 | 素材${restored.deck.length}点 / クリップ${restored.clips.length}個)`,
      });
      // v6.20.33: 復元完了も読込完了イベントとして一時表示。
      // v8.2.2: 画面サイズの確認カードを出すときは、上に重なるので開かない。
      if (restored.stageSize) flashHeaderMenu();
      // v7.0.36: MP3でない単一音源なら変換ダイアログを出す（候補で
      // なければ何も起きない）。
      void maybePromptMp3Convert(restored.audioData);
    } catch (err) {
      // v6.20.29: 失敗は画面で通知済みのため、新規読み込みと同じく
      // セッション記録は破棄する（次回起動で落下と誤報しない）。
      discardLoadLogRecorder();
      // v6.20.35: nothing was restored; lift the playback block.
      cancelPlaybackBlock();
      setProjectNotice({
        type: 'error',
        text: `自動保存の復元に失敗しました: ${err.message}`,
      });
    } finally {
      setLoadState({ active: false, progress: 0, fileName: '', step: '', detail: '', startedAt: 0 });
    }
  };

  // v8.2.2: 画面サイズの確認カードの答え。座標は中心原点のまま動かさない
  // （もともとそのサイズで作られた座標なので、変換すると崩れる）。
  const handleAnswerStageSize = (size) => {
    const to = normalizeStageSize(size);
    if (!to) return;
    if (exportState.active) {
      setProjectNotice({ type: 'error', text: '書き出し中はステージサイズを変更できません' });
      return;
    }
    const from = getStageSize();
    if (to.width !== from.width || to.height !== from.height) {
      pushUndoSnapshot(clips);
      setProjectNotice({ type: 'success', text: `ステージサイズを ${to.width}×${to.height} に変更しました` });
    }
    applyStageSize(to);
    appendInteractionLogLine(`[操作] 復元後の画面サイズを確認: ${to.width}x${to.height}`);
  };

  const handleDiscardAutoSave = async () => {
    await clearAutoSaveSnapshot();
    setAutoSaveBanner(null);
    setAutoSaveStatus({ saving: false, savedAt: null });
    setProjectNotice({ type: 'info', text: '前回の自動保存データを破棄しました' });
  };

  const formatAutoSaveTime = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  };

  // v6.20.33: while a dropdown or modal opened from the header
  // menu is up, the hover menu must not auto-close. The controller
  // reads this ref when its quiet-window timer fires.
  headerMenuBlockedRef.current = Boolean(
    loadMenuOpen ||
      saveMenuOpen ||
      specModalState.open ||
      settingsOpen ||
      timingModalOpen ||
      aiLoopModalOpen ||
      modularModalOpen ||
      rigModalOpen ||
      assetManagerOpen ||
      assetAddOpen ||
      benchmarkOpen ||
      debugOpen ||
      debugLogOpen ||
      audioReplaceWarnOpen ||
      audioSegmentsOpen ||
      rangeExportOpen ||
      vocalModalOpen ||
      proMixModalOpen ||
      proExportModalOpen ||
      animExportModalState.open ||
      exportPreviewModalOpen ||
      effectMakerOpen
  );

    const currentTransform = selectedClip ? evaluateClipTransform(selectedClip, currentTime) : null;
  const currentColorKeys = selectedClip ? evaluateClipColorKeys(selectedClip, currentTime) : [];
  const currentFilters = selectedClip ? evaluateClipFilters(selectedClip, currentTime) : null;
  const currentZIndex = selectedClip ? evaluateClipZIndex(selectedClip, currentTime) : 0;
  const currentZMode = selectedClip ? evaluateClipZMode(selectedClip, currentTime) : 'linear';

  return html`
    <div className=${`${isEmbed ? 'min-h-[760px] h-full rounded-2xl overflow-hidden border border-zinc-800 shadow-2xl' : 'min-h-[100dvh]'} bg-zinc-950 text-zinc-100 flex flex-col select-none font-sans pb-[env(safe-area-inset-bottom)]`}>
      <!-- Top Header (v6.20.33: slim resident bar + hover overlay menu) -->
      <header ref=${headerRootRef} className="relative">
        <div className="px-2.5 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
          <h1 className="text-xs sm:text-sm font-bold tracking-wider text-white">VERMILION</h1>
          <button
            ref=${headerHandleRef}
            onClick=${() => headerMenuControllerRef.current?.toggle()}
            className="ml-auto px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600/70 text-[11px] font-bold text-zinc-100 flex items-center gap-1 whitespace-nowrap"
            title="ヘッダーメニュー"
            aria-haspopup="true"
            aria-expanded="false"
          >
            <span>メニュー</span>
            <span ref=${headerCaretRef} className="text-[9px] text-zinc-400">▾</span>
          </button>
          <!-- v6.20.33: ファイル入力は常駐バー側に常駐させる（オーバーレイを閉じても選択結果を受け取れるようにするため、従来と同じ理由） -->
          <input ref=${projectFileInputRef} type="file" accept=".zip,.json,.psd,application/zip,application/json" onChange=${handleLoadProjectZip} className="hidden" />
          <input ref=${appendProjectInputRef} type="file" accept=".zip,application/zip" onChange=${handleAppendProjectZipFile} className="hidden" />
          <input ref=${splitPartsInputRef} type="file" accept=".zip,application/zip" multiple onChange=${handleLoadSplitParts} className="hidden" />
          <input ref=${audioFileInputRef} type="file" accept="audio/*,video/*,.mid,.midi,audio/midi" onChange=${handleMediaUpload} className="hidden" />
          <input ref=${audioAppendInputRef} type="file" accept="audio/*,video/*" onChange=${handleAppendAudioFile} className="hidden" />
          <input ref=${imageFileInputRef} type="file" accept="image/*" multiple onChange=${handleImagesUpload} className="hidden" />
          <input ref=${videoFileInputRef} type="file" accept="video/*" multiple onChange=${handleShortVideosUpload} className="hidden" />
          <input ref=${seFileInputRef} type="file" accept="audio/*" multiple onChange=${handleShortAudiosUpload} className="hidden" />
          <input ref=${lyricsFileInputRef} type="file" accept=".lrc,.srt,.vtt,.txt,text/plain" onChange=${handleLyricsFile} className="hidden" />
          <input ref=${midiBankFileInputRef} type="file" accept=".sf2" onChange=${handleMidiBankFile} className="hidden" />
          <input ref=${midiBgFileInputRef} type="file" accept="image/*" onChange=${handleMidiBgFile} className="hidden" />
        </div>

        <!-- v6.20.34: the overlay stays mounted (like the header
             cluster did until v6.20.32) and only its display is
             toggled, straight to the DOM by the menu controller
             (applyHeaderMenuDom). The constant display:'none' in
             the vdom never changes, so React never rewrites it;
             the controller's imperative write is what shows and
             hides the menu — no re-render, no mount/unmount. -->
        <div
          ref=${headerOverlayRef}
          style=${{ display: 'none' }}
          className="absolute inset-x-0 top-full z-[100060] bg-zinc-900/[0.97] border-b border-zinc-700 shadow-2xl px-2.5 py-2 flex flex-wrap items-center gap-1.5"
          onPointerDown=${() => headerMenuControllerRef.current?.noteActivity()}
        >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick=${() => setSpecModalState({ open: true, tab: 'spec', isAutoPopup: false })}
            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-cyan-600/50 text-[10px] font-mono font-bold text-cyan-200 flex items-center gap-1 whitespace-nowrap"
            title="AI向け全仕様コピー・新機能・バージョンアップ履歴を開く"
          >
            <span>v${APP_VERSION}</span>
            <span className="text-zinc-400">|</span>
            <span>仕様/履歴</span>
          </button>
          <button
            onClick=${() => setSettingsOpen(true)}
            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600/70 text-[10px] font-bold text-zinc-100 flex items-center gap-1 whitespace-nowrap"
            title="設定（言語・自動保存・プレビュー）/ Settings"
            aria-label="Settings"
          >
            <span>⚙</span>
            <span className="hidden sm:inline">設定</span>
            <span data-no-i18n="1" className="text-zinc-400 font-mono">${(SUPPORTED_LOCALES.find((l) => l.id === locale) || {}).short || ''}</span>
          </button>
          ${(autoSaveStatus.saving || autoSaveStatus.savedAt) && html`
            <span
              className=${`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                autoSaveStatus.saving
                  ? 'bg-amber-950/70 border-amber-600/50 text-amber-200'
                  : 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
              }`}
              title="ブラウザ内(IndexedDB)への自動保存ステータス"
            >
              ${autoSaveStatus.saving ? '自動保存中...' : `自動保存 ${formatAutoSaveTime(autoSaveStatus.savedAt).slice(6)}`}
            </span>
          `}
          <div className="flex items-center gap-0.5 ml-0.5">
            <button
              onClick=${handleUndo}
              disabled=${historyPast.length === 0}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-zinc-200"
              title="元に戻す (Ctrl+Z)"
            >
              <${Icons.Undo2} className="w-3.5 h-3.5" />
            </button>
            <button
              onClick=${handleRedo}
              disabled=${historyFuture.length === 0}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-zinc-200"
              title="やり直し (Ctrl+Y)"
            >
              <${Icons.Redo2} className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 ml-auto">
          <div ref=${loadMenuRef} className="relative">
            <button
              onClick=${() => setLoadMenuOpen((v) => !v)}
              className=${`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 ${loadMenuOpen ? 'bg-zinc-700' : 'bg-zinc-800 hover:bg-zinc-700'}`}
              title="プロジェクト・パッチ・素材・歌詞・音源などを読み込み"
              aria-haspopup="menu"
              aria-expanded=${loadMenuOpen ? 'true' : 'false'}
            >
              <${Icons.FolderOpen} className="w-3.5 h-3.5 text-amber-400" />
              <span>読込</span>
              <span className="text-[9px] text-zinc-400">▾</span>
            </button>
            ${loadMenuOpen && (() => {
              const pick = (ref) => () => {
                setLoadMenuOpen(false);
                ref.current?.click();
              };
              const open = (fn) => () => {
                setLoadMenuOpen(false);
                stopAudioPlayback();
                fn();
              };
              const item = (icon, label, hint, onClick, opts = {}) => html`
                <button
                  type="button"
                  role="menuitem"
                  onClick=${onClick}
                  disabled=${Boolean(opts.disabled)}
                  className=${`w-full text-left px-2.5 py-1.5 flex items-start gap-2 hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent ${opts.danger ? 'text-amber-200' : 'text-zinc-100'}`}
                >
                  <span className="w-4 shrink-0 text-center text-[12px] leading-4">${icon}</span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold">${label}</span>
                    ${hint && html`<span className="block text-[9px] text-zinc-500 leading-snug">${hint}</span>`}
                  </span>
                </button>
              `;
              const head = (t) => html`<div className="px-2.5 pt-2 pb-0.5 text-[9px] font-bold tracking-wider text-zinc-500">${t}</div>`;
              const needAudio = { disabled: !audioData };
              return html`
                <div role="menu" className="absolute left-0 top-full mt-1 z-[100070] w-72 max-h-[70dvh] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl py-1">
                  ${head('プロジェクト')}
                  ${item('📂', 'プロジェクトを開く', 'プロジェクトZIP / project.json（今の編集内容と置き換わります）', pick(projectFileInputRef))}
                  ${item('⭐', '公式サンプル', 'バーミリオンハブの公式サンプルを開く（今の編集内容と置き換わります）', open(() => { void openHubSamples(); }))}
                  ${item('🧩', '分割ZIPをまとめて開く', 'AI共有用の時間分割パートを全部選ぶと、1つのプロジェクトとして開きます（今の編集内容と置き換わります）', pick(splitPartsInputRef))}
                  ${item('🩹', '差分パッチを適用', 'patch.json / パッチZIP / 素材パック / グループパッチ（今の編集に上書き）', pick(projectFileInputRef), needAudio)}
                  ${item('🔗', '続きを連結する…', '別のプロジェクトZIPを今の末尾に連結（リレー共同制作。IDが重なれば相手側を自動で振り直し）', pick(appendProjectInputRef), needAudio)}
                  ${item('🤖', 'AIの修正JSONを貼り付け', 'AIループ画面を開いて、コピーしたJSONを貼り付けて反映', open(() => setAiLoopModalOpen(true)), needAudio)}
                  ${item('🧩', '分割ファイル・グループ管理', 'グループ単位の分割ZIP・素材パックの一括入替', open(() => setModularModalOpen(true)))}
                  ${head('素材')}
                  ${item('＋', '素材を追加…', '画像・動画・SEをまとめて、名前を付けて追加', open(() => setAssetAddOpen(true)))}
                  ${item('🖼', '画像をすぐ追加', '選んだファイルをそのままデッキへ', pick(imageFileInputRef))}
                  ${item('🎞', '動画をすぐ追加（10秒まで）', '', pick(videoFileInputRef))}
                  ${item('🔊', 'SEをすぐ追加（3秒まで）', '', pick(seFileInputRef))}
                  ${head('キャラクター')}
                  ${item('🎭', 'PSDからリグを作成', 'レイヤー名と位置からパーツを自動で組み立て', pick(projectFileInputRef), needAudio)}
                  ${item('📦', 'リグパックを読み込み', 'rig_pack.json入りのZIP（キャラクターを丸ごと追加）', pick(projectFileInputRef), needAudio)}
                  ${head('テロップ')}
                  ${item('📝', '歌詞・字幕を読み込み', 'LRC / SRT / VTT はタイムどおり、テキストは再生位置から1行=2小節でL3に配置', pick(lyricsFileInputRef), needAudio)}
                  ${head('音源')}
                  ${item('✏', '音源の名前を変更…', audioData ? `今: ${audioData.name}` : '', openAudioRename, needAudio)}
                  ${item('🔗', '音源を連結する…', audioData ? `今: ${getMainSegments(audioData)?.length || 1}区間 / 合計 ${(audioData.duration || 0).toFixed(1)}秒（再生は区間ごとにデコード）` : '', open(() => setAudioSegmentsOpen(true)), needAudio)}
                  ${item(audioData ? '⚠' : '🎵', audioData ? '音源を差し替え…' : '音源を読み込む', audioData ? '配置はそのまま残るため、タイミングがずれる可能性があります' : 'MP3 / M4A(AAC) 推奨。動画ファイルからも読み込めます', requestAudioReplace, { danger: Boolean(audioData) })}
                </div>
              `;
            })()}
          </div>

          <!-- v6.18.4: 保存メニュー（保存・分割保存・パック・動画/画像の書き出しをまとめる） -->
          <div ref=${saveMenuRef} className="relative">
            <button
              onClick=${() => setSaveMenuOpen((v) => !v)}
              className=${`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 ${saveMenuOpen ? 'bg-zinc-700' : 'bg-zinc-800 hover:bg-zinc-700'}`}
              title="プロジェクトの保存・動画や画像の書き出し"
              aria-haspopup="menu"
              aria-expanded=${saveMenuOpen ? 'true' : 'false'}
            >
              <${Icons.FolderArchive} className="w-3.5 h-3.5 text-emerald-400" />
              <span>${exportState.active
                ? `書出中 ${Math.round((exportState.progress || 0) * 100)}%${typeof exportState.etaSec === 'number' ? ` 残${formatClock(exportState.etaSec)}` : ''}`
                : '保存'}</span>
              <span className="text-[9px] text-zinc-400">▾</span>
            </button>
            ${saveMenuOpen && (() => {
              const run = (fn) => () => {
                setSaveMenuOpen(false);
                fn();
              };
              const runModal = (fn) => () => {
                setSaveMenuOpen(false);
                stopAudioPlayback();
                fn();
              };
              const item = (icon, label, hint, onClick, opts = {}) => html`
                <button
                  type="button"
                  role="menuitem"
                  onClick=${onClick}
                  disabled=${Boolean(opts.disabled)}
                  className=${`w-full text-left px-2.5 py-1.5 flex items-start gap-2 hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent ${opts.primary ? 'text-emerald-200' : 'text-zinc-100'}`}
                >
                  <span className="w-4 shrink-0 text-center text-[12px] leading-4">${icon}</span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold">${label}</span>
                    ${hint && html`<span className="block text-[9px] text-zinc-500 leading-snug">${hint}</span>`}
                  </span>
                </button>
              `;
              const head = (t) => html`<div className="px-2.5 pt-2 pb-0.5 text-[9px] font-bold tracking-wider text-zinc-500">${t}</div>`;
              const noAudio = !audioData;
              const busy = exportState.active;
              const sizeLabel = exportConfig.sizeLimitEnabled
                ? `目標${exportConfig.targetSizeMb}MB`
                : `${(Number(exportConfig.bitrate) / 1_000_000).toFixed(1)}Mbps`;
              // v8.1.8: 保存ファイル名のベースと、実際に付く名前の例。
              const nowD = new Date();
              const stampExample = `${nowD.getFullYear()}${String(nowD.getMonth() + 1).padStart(2, '0')}${String(nowD.getDate()).padStart(2, '0')}_${String(nowD.getHours()).padStart(2, '0')}${String(nowD.getMinutes()).padStart(2, '0')}`;
              const cleanBase = sanitizeFileNameBase(fileNameBase);
              const saveNameExample = projectSaveFileName(fileNameBase, stampExample, 'zip');
              return html`
                <div role="menu" className="absolute left-0 top-full mt-1 z-[100070] w-72 max-h-[70dvh] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl py-1">
                  ${head('プロジェクト')}
                  <div className="px-2.5 py-1.5 space-y-1">
                    <label className="block text-[10px] font-bold text-zinc-300">保存ファイル名のベース</label>
                    <input
                      type="text"
                      value=${fileNameBase}
                      placeholder="例: neko-jelly（空なら従来名）"
                      onInput=${(ev) => setFileNameBase(ev.target.value)}
                      onClick=${(ev) => ev.stopPropagation()}
                      className="w-full px-2 py-1.5 rounded bg-zinc-950 border border-zinc-700 text-[11px] text-zinc-100 placeholder:text-zinc-600"
                    />
                    <div className="text-[9px] text-zinc-500 leading-snug">保存名の例: ${saveNameExample}${cleanBase ? `（分割パートは ${cleanBase}_part1of3_0-30s.zip の形）` : '（ベースを設定するとこの名前の先頭が変わります）'}</div>
                  </div>
                  ${item('💾', 'プロジェクトをZIP保存', '定義JSONと素材・音源をまとめて保存（あとで「読込」で開ける）', run(handleSaveProjectZip), { disabled: noAudio, primary: true })}
                  ${item('🧾', 'project.json だけ保存', '素材・音源なしの軽い定義JSON（AIへの共有・差分確認向け）', run(handleExportProjectJsonOnly), { disabled: noAudio })}
                  ${item('🧩', 'グループごとに分割して保存', 'groups/ にグループ単位のJSONを分けたZIP', run(() => handleSaveModularProjectZip().catch((err) => setProjectNotice({ type: 'error', text: `分割保存エラー: ${err.message}` }))), { disabled: noAudio })}
                  ${item('✂', '区間を切り出して保存…', '指定した時間範囲だけを、単体で開けるプロジェクトZIPとして保存（リレー共同制作）', runModal(() => { setRangeExportStart('0'); setRangeExportEnd(String(Math.round((audioData?.duration || 0) * 100) / 100)); setRangeExportOpen(true); }), { disabled: noAudio })}
                  ${item('📤', 'AI共有用に分割して保存…', '目標サイズ以下に時間区切り／素材区切りで自動分割（全体カタログ catalog.json 同梱）', runModal(() => openSplitSaveModal()), { disabled: noAudio })}
                  ${item('⚡', 'ブラウザに今すぐ自動保存', '次に開いたときに復元できるよう、このブラウザ内に保存', run(() => flushAutoSaveNow({ force: true })), { disabled: noAudio || Boolean(autoSaveBanner) })}
                  ${head('パック')}
                  ${item('📦', 'グループパッチ・素材パックを書き出す…', '分割管理画面で、グループや素材を選んで書き出し', runModal(() => setModularModalOpen(true)), { disabled: noAudio })}
                  ${item('🎭', 'リグパックを書き出す…', 'リグ組立画面で、キャラクターを丸ごとZIPに', runModal(() => setRigModalOpen(true)), { disabled: noAudio })}
                  ${head('書き出し')}
                  ${item('🎬', busy ? `動画を書き出し中… ${Math.round(exportState.progress * 100)}%` : '動画を書き出す（MP4）', `${sizeLabel}・${exportConfig.fps}fps（設定画面の「書き出し」で変更）`, run(() => handleExportVideo({ aiDebugMode: false })), { disabled: noAudio || busy })}
                  ${item('🎛️', 'プロ書き出し（形式・画質を詳細設定）…', 'MP4/WebM/MKV・H.264/H.265/VP9/AV1・AAC/Opus・1080p対応', runModal(() => setProExportModalOpen(true)), { disabled: noAudio })}
                  ${item('🌀', `${String(exportConfig.animFormat || 'gif').toUpperCase()} / APNG / WebP を書き出す…`, '解像度・fps・範囲・透過を選んでアニメーション画像に', runModal(() => setAnimExportModalState({ open: true, presetScope: null })), { disabled: noAudio })}
                  ${item('📸', '今の画面を画像で保存（PNG）', `再生位置 ${currentTime.toFixed(2)}秒 のフレームを${stageSize.width}×${stageSize.height}で`, run(handleCaptureSnapshot), { disabled: noAudio })}
                  ${item('🤖', 'AI確認用の動画・プロンプト…', 'AIループ画面（AI向け高速書き出し・仕様コピー）', runModal(() => setAiLoopModalOpen(true)), { disabled: noAudio })}
                </div>
              `;
            })()}
          </div>

          ${appPrefs.headerButtons?.modular && html`
          <button
            onClick=${() => setModularModalOpen(true)}
            className="px-2 py-1 rounded bg-violet-950/90 hover:bg-violet-900 border border-violet-600/70 text-[11px] font-bold flex items-center gap-1 text-violet-200"
            title="分割セーブ・分割ロード・名前付きグループ管理・素材パック一括入替"
          >
            <${Icons.Layers} className="w-3.5 h-3.5 text-violet-300" />
            <span>分割管理</span>
          </button>
          `}

          <button
            onClick=${() => {
              stopAudioPlayback();
              setRigModalOpen(true);
            }}
            className="px-2 py-1 rounded bg-cyan-950/90 hover:bg-cyan-900 border border-cyan-600/70 text-[11px] font-bold flex items-center gap-1 text-cyan-200"
            title="福笑いのように顔パーツを組み立て＆キャラクターリグパック保存/読込"
          >
            <span>🎭</span>
            <span>リグ組立</span>
          </button>

          ${appPrefs.headerButtons?.assetAdd && html`
          <button
            onClick=${() => {
              stopAudioPlayback();
              setAssetAddOpen(true);
            }}
            className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 border border-sky-400/70 text-[11px] font-bold flex items-center gap-1 text-white"
            title="素材追加の専用画面（画像・ショート動画・SEをまとめて、名前を付けて追加）"
          >
            <${Icons.Plus} className="w-3.5 h-3.5" />
            <span>素材追加</span>
          </button>
          `}

          <button
            onClick=${() => {
              stopAudioPlayback();
              setAssetManagerOpen(true);
            }}
            className="px-2 py-1 rounded bg-sky-950/90 hover:bg-sky-900 border border-sky-600/70 text-[11px] font-bold flex items-center gap-1 text-sky-200"
            title="アセット専用管理画面（動画/SE再生確認・使用箇所だけ連続再生・差し替え・整理）"
          >
            <${Icons.Image} className="w-3.5 h-3.5 text-sky-300" />
            <span>アセット管理(${deck.length})</span>
          </button>

          <button
            onClick=${() => {
              // v6.20.37: same load-settling window as the v6.20.35
              // playback guard. Opening the stills view (and worse,
              // exporting at full resolution) while a restore +
              // auto-save are still running stacks decode/canvas
              // work on the memory-edge window. Held attempts leave
              // one sentinel line, like blocked playback.
              if (playbackBlockedRef.current) {
                appendPlaybackLogLine('[サムネイル] 読込中のため開く操作を保留');
                setProjectNotice({ type: 'info', text: '読み込み中はサムネイル作成を開けません' });
                return;
              }
              stopAudioPlayback();
              setStillModalOpen(true);
            }}
            aria-disabled=${playbackBlocked}
            className=${`px-2 py-1 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-600/70 text-[11px] font-bold flex items-center gap-1 text-rose-200 ${playbackBlocked ? 'opacity-40' : ''}`}
            title=${playbackBlocked ? '読み込み中はサムネイル作成を開けません' : 'サムネイル・壁紙などの静止画を、素材をレイヤーで組み合わせて作る専用画面を開く'}
          >
            <span>🖼</span>
            <span>${stills.length > 0 ? `サムネイル作成(${stills.length})` : 'サムネイル作成'}</span>
          </button>

          <button
            onClick=${() => {
              // v7.0.1: サムネイル作成ボタンと同じ読込中ガード。
              // 読込・復元が安定する前に開いて編集すると、復元完了時の
              // setReferences で編集が上書きされうる。
              if (playbackBlockedRef.current) {
                appendPlaybackLogLine('[リファレンス] 読込中のため開く操作を保留');
                setProjectNotice({ type: 'info', text: '読み込み中はリファレンスを開けません' });
                return;
              }
              stopAudioPlayback();
              setReferencesModalOpen(true);
            }}
            aria-disabled=${playbackBlocked}
            className=${`px-2 py-1 rounded bg-teal-950/90 hover:bg-teal-900 border border-teal-600/70 text-[11px] font-bold flex items-center gap-1 text-teal-200 ${playbackBlocked ? 'opacity-40' : ''}`}
            title=${playbackBlocked ? '読み込み中はリファレンスを開けません' : '楽曲情報・歌詞メモ・キャラクターのリファレンスシートなどの資料（Markdown / テキスト / 画像）をプロジェクトに同梱する'}
          >
            <span>📚</span>
            <span>${references.length > 0 ? `リファレンス(${references.length})` : 'リファレンス'}</span>
          </button>

          <button
            onClick=${() => {
              if (playbackBlockedRef.current) {
                appendPlaybackLogLine('[エフェクト制作] 読込中のため開く操作を保留');
                setProjectNotice({ type: 'info', text: '読み込み中はエフェクト制作を開けません' });
                return;
              }
              stopAudioPlayback();
              setEffectMakerOpen(true);
            }}
            aria-disabled=${playbackBlocked}
            className=${`px-2 py-1 rounded bg-fuchsia-950/90 hover:bg-fuchsia-900 border border-fuchsia-600/70 text-[11px] font-bold flex items-center gap-1 text-fuchsia-200 ${playbackBlocked ? 'opacity-40' : ''}`}
            title=${playbackBlocked ? '読み込み中はエフェクト制作を開けません' : '名前付きエフェクトセットを手で作ってプロジェクトに登録する専用画面を開く'}
          >
            <${Icons.Wand2} className="w-3.5 h-3.5 text-fuchsia-300" />
            <span>${Object.keys(effectSets).length > 0 ? `エフェクト制作(${Object.keys(effectSets).length})` : 'エフェクト制作'}</span>
          </button>

          <button
            onClick=${() => {
              stopAudioPlayback();
              setCompareCanvasOpen(true);
            }}
            className="px-2 py-1 rounded bg-sky-950/90 hover:bg-sky-900 border border-sky-600/70 text-[11px] font-bold flex items-center gap-1 text-sky-200"
            title=${'複数動画を同時再生して画面分割で比較し、比較動画として書き出す専用画面を開く'}
          >
            <span>🪟</span>
            <span>比較キャンバス</span>
          </button>

          <!-- v6.18.1: クイック追加ボタンは設定でONにしたものだけ表示（読込メニューからは常に使える） -->
          ${(appPrefs.headerButtons?.audio || !audioData) && html`
            <button
              onClick=${requestAudioReplace}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium flex items-center gap-1"
              title=${audioData ? '音源を差し替え（注意を表示します）' : '音源を読み込む'}
            >
              <${Icons.Music} className="w-3.5 h-3.5 text-rose-400" />
              <span>音源</span>
            </button>
          `}
          ${appPrefs.headerButtons?.image && html`
            <button onClick=${() => imageFileInputRef.current?.click()} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium flex items-center gap-1">
              <${Icons.Image} className="w-3.5 h-3.5 text-sky-400" />
              <span>画像</span>
            </button>
          `}
          ${appPrefs.headerButtons?.video && html`
            <button onClick=${() => videoFileInputRef.current?.click()} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium flex items-center gap-1" title="10秒までの動画クリップを追加">
              <${Icons.Film} className="w-3.5 h-3.5 text-fuchsia-400" />
              <span>動画≤10s</span>
            </button>
          `}
          ${appPrefs.headerButtons?.se && html`
            <button onClick=${() => seFileInputRef.current?.click()} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium flex items-center gap-1" title="3秒までのSE・効果音クリップを追加">
              <${Icons.Volume2} className="w-3.5 h-3.5 text-emerald-400" />
              <span>SE≤3s</span>
            </button>
          `}

          <button
            onClick=${() => setFloatingPreviewOpen((v) => !v)}
            disabled=${!audioData}
            className=${`px-2 py-1 rounded border text-[11px] font-medium flex items-center gap-1 ${
              floatingPreviewOpen
                ? 'bg-sky-500/25 border-sky-400 text-sky-200 font-bold'
                : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
            }`}
            title="拡大縮小・移動・端最小化できるホバープレビュー小窓を表示"
          >
            <${Icons.Eye} className="w-3.5 h-3.5 text-sky-400" />
            <span>小窓PV</span>
          </button>

          <button
            onClick=${() => setTimingModalOpen(true)}
            disabled=${!audioData}
            className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/70 text-[11px] font-bold flex items-center gap-1 text-amber-200"
            title="ロック解除レーンだけのタイミング調整特化画面を開く"
          >
            <${Icons.Clock} className="w-3.5 h-3.5 text-amber-300" />
            <span>音ズレ調整</span>
          </button>

          <button
            onClick=${() => {
              stopAudioPlayback();
              setVocalModalOpen(true);
            }}
            disabled=${!audioData}
            className="px-2 py-1 rounded bg-fuchsia-600/85 hover:bg-fuchsia-500 disabled:opacity-40 border border-fuchsia-400/70 text-[11px] font-bold flex items-center gap-1 text-white shadow"
            title="MIX不要でスマホマイクで歌って動画化＋最初/最後の情報・QR・2万文字スクロール"
          >
            <${Icons.Mic} className="w-3.5 h-3.5" />
            <span>歌って動画</span>
          </button>

          <button
            onClick=${() => {
              stopAudioPlayback();
              setProMixModalOpen(true);
            }}
            disabled=${!audioData}
            className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 disabled:opacity-40 border border-amber-400/70 text-[11px] font-bold flex items-center gap-1 text-amber-200"
            title="プロMIXスタジオ（簡易クリーニング・切り出し＆タイミング使い回し・テイク聞き比べ採用・ピッチシフト）"
          >
            <${Icons.Sliders} className="w-3.5 h-3.5 text-amber-300" />
            <span>プロMIX${vocalTakes.length > 0 ? `(${vocalTakes.length})` : ''}</span>
          </button>

          <button
            onClick=${() => setActiveTab('text')}
            className="px-2 py-1 rounded bg-indigo-950/90 hover:bg-indigo-900 border border-indigo-700/60 text-[11px] font-medium flex items-center gap-1 text-indigo-200"
            title="文字・テロップを追加"
          >
            <${Icons.Type} className="w-3.5 h-3.5 text-indigo-400" />
            <span>文字</span>
          </button>

          <div className="flex items-center gap-1">
            ${appPrefs.headerButtons?.export && html`
            <select
              value=${exportConfig.sizeLimitEnabled ? `mb:${exportConfig.targetSizeMb}` : `br:${exportConfig.bitrate}`}
              onChange=${(e) => {
                const val = String(e.target.value);
                if (val.startsWith('mb:')) {
                  const mb = Number(val.slice(3)) || 50;
                  setExportConfig((prev) => ({ ...prev, sizeLimitEnabled: true, targetSizeMb: mb }));
                  setProjectNotice({ type: 'info', text: `目標ファイルサイズを ${mb}MB 以内に設定しました` });
                } else if (val.startsWith('br:')) {
                  const br = Number(val.slice(3)) || 6_000_000;
                  setExportConfig((prev) => ({ ...prev, sizeLimitEnabled: false, bitrate: br }));
                  setProjectNotice({ type: 'info', text: `固定ビットレート (${(br / 1_000_000).toFixed(1)}Mbps) に設定しました` });
                }
              }}
              disabled=${exportState.active}
              title="書き出し目標サイズ / 画質プリセット"
              aria-label="書き出し目標サイズ"
              className="px-1.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-rose-500/50 text-[11px] font-mono text-rose-200 font-semibold"
            >
              ${exportConfig.sizeLimitEnabled && ![10, 25, 50, 100].includes(Number(exportConfig.targetSizeMb))
                ? html`<option value=${`mb:${exportConfig.targetSizeMb}`}>目標${exportConfig.targetSizeMb}MB</option>`
                : null}
              <option value="mb:50">目標50MB</option>
              <option value="mb:25">目標25MB</option>
              <option value="mb:10">目標10MB</option>
              <option value="mb:100">目標100MB</option>
              ${!exportConfig.sizeLimitEnabled && ![2_500_000, 6_000_000, 12_000_000].includes(Number(exportConfig.bitrate))
                ? html`<option value=${`br:${exportConfig.bitrate}`}>${(Number(exportConfig.bitrate) / 1_000_000).toFixed(1)}Mbps</option>`
                : null}
              <option value="br:6000000">固定6Mbps</option>
              <option value="br:12000000">固定12Mbps</option>
            </select>

            <select
              value=${exportConfig.fps}
              onChange=${(e) => {
                const nextFps = Number(e.target.value) || EXPORT_FPS;
                setExportConfig((prev) => ({ ...prev, fps: nextFps }));
                setProjectNotice({ type: 'info', text: `書き出しFPSを ${nextFps}fps に設定しました` });
              }}
              disabled=${exportState.active}
              title="書き出しフレームレート (FPS)"
              aria-label="書き出しFPS"
              className="px-1.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-[11px] font-mono text-zinc-100"
            >
              ${[12, 15, 24, 30, 60].includes(Number(exportConfig.fps))
                ? null
                : html`<option value=${Number(exportConfig.fps)}>${Number(exportConfig.fps)}fps</option>`}
              <option value=${12}>12fps</option>
              <option value=${15}>15fps</option>
              <option value=${24}>24fps</option>
              <option value=${30}>30fps</option>
              <option value=${60}>60fps</option>
            </select>

            <button
              onClick=${() => handleExportVideo({ aiDebugMode: false })}
              disabled=${exportState.active}
              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1"
              title="通常の動画を出力"
            >
              <${Icons.Download} className="w-3.5 h-3.5" />
              <span>${exportState.active ? `${Math.round(exportState.progress * 100)}%` : '動画出力'}</span>
            </button>

            <button
              onClick=${() => setAnimExportModalState({ open: true, presetScope: null })}
              disabled=${!audioData}
              className="px-2 py-1 rounded bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 text-[11px] font-bold flex items-center gap-1 text-white"
              title="アニメーション画像（GIF / APNG / WebP）の書き出し小窓を開く（解像度・FPS・範囲・透過を選択）"
            >
              <${Icons.Image} className="w-3.5 h-3.5" />
              <span>${String(exportConfig.animFormat || 'gif').toUpperCase()}</span>
            </button>
            `}

            <button
              onClick=${() => setAiLoopModalOpen(true)}
              disabled=${!audioData}
              className="px-2 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-[11px] font-bold flex items-center gap-1 text-white"
              title="AI確認用動画の高速出力・プロンプト作成・JSON即リロードをまとめたAIループ専用画面を開く"
            >
              <${Icons.Sparkles} className="w-3.5 h-3.5" />
              <span>AIループ</span>
            </button>

            <button
              onClick=${() => {
                stopAudioPlayback();
                setProExportModalOpen(true);
              }}
              disabled=${!audioData}
              className="px-2 py-1 rounded bg-rose-600/90 hover:bg-rose-500 disabled:opacity-40 border border-rose-400/70 text-[11px] font-bold flex items-center gap-1 text-white shadow"
              title="プロ書き出しを開く（コンテナ形式・映像コーデック・音声フォーマットを詳細設定）"
            >
              <${Icons.Sliders} className="w-3.5 h-3.5" />
              <span>プロ書き出し</span>
            </button>
          </div>
        </div>

        ${appPrefs.debugMode && html`
          <div className="w-full px-2 py-1.5 rounded-lg border border-amber-700/60 bg-amber-950/80 text-amber-100 flex items-center gap-2 text-xs">
            <span className="font-bold shrink-0">🧪 デバッグ</span>
            <div className="ml-auto flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled=${exportState.active}
                onClick=${async () => {
                  // タップした流れのままクリップボードを読む（iPhone はユーザー操作の中でないと読めない）
                  let text = '';
                  try {
                    text = await navigator.clipboard.readText();
                  } catch (_) {}
                  if (/"format"\s*:\s*"vermilion-benchmark"/.test(text)) {
                    setBenchmarkAutoRecipe({ text, nonce: Date.now() });
                    setBenchmarkOpen(true);
                  } else if (/"format"\s*:\s*"vermilion-studio-(?:group-)?patch"/.test(text)) {
                    handleApplyJsonText(text, { sourceLabel: '貼って実行' });
                  } else {
                    setDebugAutoPaste(text ? { text, nonce: Date.now() } : null);
                    setDebugOpen(true);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-[11px]"
              >📋 貼って実行</button>
              <button
                type="button"
                onClick=${() => {
                  setBenchmarkAutoRecipe(null);
                  setBenchmarkOpen(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold text-[11px]"
              >ベンチマーク</button>
              <button
                type="button"
                onClick=${() => {
                  setDebugAutoPaste(null);
                  setDebugOpen(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold text-[11px]"
              >コマンド</button>
            </div>
          </div>
        `}
        </div>

        ${sentinelStatus.text && html`
          <button
            type="button"
            ref=${sentinelBadgeElRef}
            style=${{ display: 'none' }}
            onClick=${openSentinelViewer}
            className=${`absolute right-2 top-full mt-1.5 z-[100075] pointer-events-auto cursor-pointer inline-flex items-center justify-center w-36 px-1.5 py-0.5 rounded text-[9px] font-mono border whitespace-nowrap overflow-hidden ${
              sentinelStatus.complete
                ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-200'
                : 'bg-sky-950/60 border-sky-700/50 text-sky-200'
            }`}
            title="セッション記録（見張り）の状態。保存後 +80秒 完走は、オートセーブ完了から80秒生き延びた証拠"
          >
            ${sentinelStatus.text}
          </button>
        `}
      </header>

      ${autoSaveBanner && html`
        <div className="px-3 pt-2.5 pb-1 bg-zinc-950">
          <div className="max-w-2xl mx-auto rounded-2xl bg-[#0b1020] border border-indigo-500/35 px-4 py-3.5 shadow-xl space-y-2.5">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-medium text-zinc-100 leading-relaxed">
                前回の自動保存データが見つかりました。編集中のプロジェクトを復元できます。
              </p>
              <div className="text-[11px] font-mono text-indigo-200/80 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="truncate max-w-[220px] sm:max-w-[340px]">${autoSaveBanner.audioName}</span>
                <span>・</span>
                <span>${autoSaveBanner.clipCount}クリップ / 素材${autoSaveBanner.assetCount}点</span>
                <span>・</span>
                <span>${formatAutoSaveTime(autoSaveBanner.savedAt)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick=${handleRestoreAutoSave}
                className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 active:scale-[0.98] text-zinc-950 font-bold text-xs sm:text-sm shadow transition-all"
              >
                今すぐ復元
              </button>
              <button
                type="button"
                onClick=${handleDiscardAutoSave}
                className="px-4 py-2 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 font-semibold text-xs sm:text-sm transition-all"
              >
                破棄
              </button>
            </div>
          </div>
        </div>
      `}

      ${stageSizeAsk && html`
        <div data-stage-size-ask="1" className="px-3 pt-2.5 pb-1 bg-zinc-950">
          <div className="max-w-2xl mx-auto rounded-2xl bg-[#0b1020] border border-amber-500/40 px-4 py-3.5 shadow-xl space-y-2.5">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-medium text-zinc-100 leading-relaxed">
                この自動保存には、画面サイズが記録されていません。どちらで作っていましたか？
              </p>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                ${stageSizeAsk.hint
                  ? `読み込んだ元のファイルは ${stageSizeAsk.hint.width}×${stageSizeAsk.hint.height} でした。`
                  : '縦長の作品なら、そのままで大丈夫です。'}
              </p>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                保存や書き出しの前に選んでください。ほかのサイズは「生成・舞台」の「ステージサイズ」で変えられます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              ${stageSizeAskChoices(stageSizeAsk.hint, stageSize).map(
                (c) => html`
                  <button
                    key=${`${c.width}x${c.height}`}
                    type="button"
                    onClick=${() => handleAnswerStageSize(c)}
                    className=${
                      c.recommended
                        ? 'px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 active:scale-[0.98] text-zinc-950 font-bold text-xs sm:text-sm shadow transition-all'
                        : 'px-4 py-2 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 font-semibold text-xs sm:text-sm transition-all'
                    }
                  >
                    ${c.label}
                  </button>
                `
              )}
            </div>
          </div>
        </div>
      `}

      ${projectNotice && html`
        <div
          className=${`px-3 py-1.5 border-b flex items-center justify-between text-xs ${
            projectNotice.type === 'error'
              ? 'bg-rose-950/90 border-rose-700/60 text-rose-200'
              : projectNotice.type === 'success'
              ? 'bg-sky-950/90 border-sky-700/60 text-sky-200'
              : 'bg-zinc-900 border-zinc-700 text-zinc-200'
          }`}
        >
          <span className="truncate">${projectNotice.text}</span>
          <div className="flex items-center gap-1.5 ml-2 shrink-0">
            ${exportState.active && html`
              <button
                onClick=${handleCancelExport}
                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px]"
              >
                中止
              </button>
            `}
            <button
              onClick=${() => setDebugLogOpen(true)}
              className="px-1.5 py-0.5 rounded bg-black/40 border border-white/15 text-[10px] hover:bg-black/60"
            >
              ログ(${debugLogs.length})
            </button>
            <button
              onClick=${() => setProjectNotice(null)}
              className="px-1.5 py-0.5 rounded bg-black/30 text-[10px] hover:bg-black/50"
            >
              閉じる
            </button>
          </div>
        </div>
      `}

      ${exportState.url && (() => {
        const isAnimImg = Boolean(exportState.file?.type?.startsWith('image/'));
        const doneTitle = isAnimImg
          ? `${String(exportState.format || 'GIF').toUpperCase()} の書き出しが完了しました`
          : '動画の書き出しが完了しました';
        return html`
          <div className="px-3 py-2 bg-emerald-950/85 border-b border-emerald-700/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              ${isAnimImg && html`
                <button
                  type="button"
                  onClick=${() => setExportPreviewModalOpen(true)}
                  className="w-8 h-12 rounded overflow-hidden border border-emerald-400/60 shrink-0 bg-zinc-900"
                  style=${{
                    backgroundImage:
                      'linear-gradient(45deg, #27272a 25%, transparent 25%), linear-gradient(-45deg, #27272a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272a 75%), linear-gradient(-45deg, transparent 75%, #27272a 75%)',
                    backgroundSize: '8px 8px',
                    backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px',
                  }}
                  title="タップしてアニメーション画像を大きく確認（長押し保存にも対応）"
                >
                  <img src=${exportState.url} alt="preview" className="w-full h-full object-contain" />
                </button>
              `}
              <div className="min-w-0">
                <div className="text-emerald-200 font-semibold truncate">${doneTitle}</div>
                ${exportState.meta && html`
                  <div className="text-[10px] font-mono text-emerald-300/80 truncate">${exportState.meta}</div>
                `}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              ${isAnimImg && html`
                <button
                  type="button"
                  onClick=${() => setExportPreviewModalOpen(true)}
                  className="px-2.5 py-1 rounded bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-semibold"
                >
                  拡大確認
                </button>
              `}
              <a
                href=${exportState.url}
                download=${exportState.file?.name || 'vermilion_edit.mp4'}
                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                保存
              </a>
              <button
                type="button"
                onClick=${handleShareExport}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 flex items-center gap-1"
              >
                <${Icons.Share2} className="w-3.5 h-3.5" />
                共有
              </button>
              <button
                type="button"
                onClick=${() => {
                  setExportPreviewModalOpen(false);
                  setExportState((s) => ({ ...s, url: null, file: null, meta: '', format: '' }));
                }}
                className="px-1.5 py-1 rounded bg-zinc-900/80 hover:bg-zinc-800 text-zinc-400 text-[11px]"
                title="完了バナーを閉じる"
              >
                ✕
              </button>
            </div>
          </div>
        `;
      })()}

      ${(soloGroupIds || activeGroupPreview) && (() => {
        const isFromScenes = activeGroupPreview?.sourceTab === 'scenes';
        return html`
          <div className=${`px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-1.5 text-[11px] ${
            soloGroupIds
              ? 'bg-sky-950/90 border-sky-600/70 text-sky-100'
              : isFromScenes
              ? 'bg-fuchsia-950/85 border-fuchsia-600/60 text-fuchsia-100'
              : 'bg-violet-950/85 border-violet-600/60 text-violet-100'
          }`}>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className=${`px-1.5 py-0.5 rounded font-bold text-[10px] whitespace-nowrap shrink-0 ${
                soloGroupIds
                  ? 'bg-sky-500 text-zinc-950'
                  : isFromScenes
                  ? 'bg-fuchsia-600 text-white'
                  : 'bg-violet-600 text-white'
              }`}>
                ${soloGroupIds
                  ? isFromScenes ? 'シーン単体(ソロ)' : 'グループ単体(ソロ)'
                  : isFromScenes ? 'シーン区間チェック' : '区間チェック'}
              </span>
              <span className="truncate font-mono">
                ${activeGroupPreview
                  ? `${activeGroupPreview.label} (${activeGroupPreview.start.toFixed(1)}s〜${activeGroupPreview.end.toFixed(1)}s)`
                  : (soloGroupIds || []).join(', ')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 shrink-0">
              ${activeGroupPreview && html`
                <button
                  onClick=${() =>
                    playRange(activeGroupPreview.start, activeGroupPreview.end, {
                      soloGroupIds: activeGroupPreview.groupIds.length > 0 ? activeGroupPreview.groupIds : soloGroupIds,
                      label: activeGroupPreview.label,
                      groupIds: activeGroupPreview.groupIds,
                      sourceTab: activeGroupPreview.sourceTab,
                    })
                  }
                  className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] whitespace-nowrap"
                >
                  ${isFromScenes ? '▶ シーンのみ' : '▶ グループのみ'}
                </button>
                <button
                  onClick=${() =>
                    playRange(activeGroupPreview.start, activeGroupPreview.end, {
                      soloGroupIds: null,
                      label: activeGroupPreview.label,
                      groupIds: activeGroupPreview.groupIds,
                      sourceTab: activeGroupPreview.sourceTab,
                    })
                  }
                  className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] whitespace-nowrap"
                >
                  ▶ 本番再生
                </button>
              `}
              <button
                onClick=${() => {
                  setFullscreenHudVisible(true);
                  setFullscreenOpen(true);
                }}
                className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-sky-500/60 text-sky-200 font-bold text-[10px] whitespace-nowrap flex items-center gap-0.5"
                title="フルスクリーンで再生チェック"
              >
                <${Icons.Maximize2} className="w-2.5 h-2.5" />
                <span>全画面</span>
              </button>
              <button
                onClick=${() => {
                  setModularModalTab(isFromScenes ? 'scenes' : 'groups');
                  setModularModalOpen(true);
                }}
                className=${`px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border font-semibold text-[10px] whitespace-nowrap ${
                  isFromScenes
                    ? 'border-fuchsia-500/70 text-fuchsia-200'
                    : 'border-zinc-600 text-violet-200'
                }`}
              >
                ${isFromScenes ? 'シーン管理へ戻る' : 'グループ管理へ戻る'}
              </button>
              <button
                onClick=${() => {
                  setSoloGroupIds(null);
                  setActiveGroupPreview(null);
                }}
                className="px-2 py-0.5 rounded bg-black/40 hover:bg-black/60 text-zinc-300 text-[10px] whitespace-nowrap"
              >
                解除
              </button>
            </div>
          </div>
        `;
      })()}

            <!-- Stage & Transport Controls -->
      <div className="flex-1 flex flex-col items-center justify-center p-2 bg-zinc-950 min-h-[250px]">
        <div
          className="relative h-[32dvh] max-h-[340px] max-w-full rounded-xl overflow-hidden border border-zinc-800 shadow-2xl bg-black"
          style=${{ aspectRatio: `${stageSize.width} / ${stageSize.height}` }}
        >
          <canvas
            id="vcStage" ref=${canvasRef}
            width=${previewSize.w}
            height=${previewSize.h}
            onPointerDown=${handleStagePointerDown}
            onPointerMove=${handleStagePointerMove}
            onPointerUp=${handleStagePointerUp}
            className=${`w-full h-full touch-none ${eyedropperSlotIndex !== null ? 'cursor-crosshair' : 'cursor-move'}`}
          />
          ${eyedropperSlotIndex !== null && html`
            <div className="absolute top-2 right-2 left-2 z-10 px-2 py-1 rounded-lg bg-cyan-950/95 border border-cyan-400/80 text-[10px] text-cyan-100 flex items-center justify-between gap-2 shadow-lg">
              <span className="truncate font-semibold">
                スポイト待機中 (#${eyedropperSlotIndex + 1})：透明にしたい色をタップ
              </span>
              <button
                onPointerDown=${(e) => e.stopPropagation()}
                onClick=${() => setEyedropperSlotIndex(null)}
                className="px-1.5 py-0.5 rounded bg-black/50 text-cyan-200 hover:bg-black/80 shrink-0"
              >
                解除
              </button>
            </div>
          `}
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/65 text-[10px] font-mono text-zinc-300 pointer-events-none">
            <${LiveTimeText} currentTime=${currentTime} />s / ${(audioData?.duration || 0).toFixed(2)}s
          </div>
          ${audioData && eyedropperSlotIndex === null && html`
            <button
              type="button"
              onPointerDown=${(e) => e.stopPropagation()}
              onClick=${() => {
                setFullscreenHudVisible(true);
                setFullscreenOpen(true);
              }}
              className="absolute top-2 right-2 px-1.5 py-1 rounded-lg bg-black/70 hover:bg-rose-600/90 border border-zinc-600/80 text-white text-[10px] font-bold flex items-center gap-1 shadow backdrop-blur-sm transition-colors"
              title="フルスクリーンで本番同等の再生チェックを開く"
            >
              <${Icons.Maximize2} className="w-3 h-3" />
              <span className="hidden sm:inline">全画面</span>
            </button>
          `}
          <${VideoLoadBanner}
            clips=${clips}
            deckMap=${deckMap}
            mutedLanes=${mutedLanes}
            soloLanes=${soloLanes}
            currentTime=${currentTime}
            onRetry=${ensureVideoFramesAndRefresh}
          />
          ${selectedClip && html`
            <div className="absolute bottom-2 left-2 right-2 px-2 py-1 rounded bg-black/70 text-[10px] font-mono text-sky-300 flex justify-between">
              <span>${LANE_NAMES[selectedClip.lane]} / Z:${Math.round(currentZIndex)}</span>
              <span>
                X:${Math.round(currentTransform?.x || 0)} Y:${Math.round(currentTransform?.y || 0)} S:${(currentTransform?.scale || 1).toFixed(2)}x
              </span>
            </div>
          `}
        </div>

        <!-- Transport & Rhythm Strip -->
        <div className="w-full max-w-3xl mt-2 px-1 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              onClick=${togglePlay}
              disabled=${playbackBlocked && !isPlaying}
              title=${playbackBlocked && !isPlaying ? '読み込み中は再生できません' : undefined}
              className=${`w-8 h-8 rounded-full flex items-center justify-center text-white shadow ${
                playbackBlocked && !isPlaying
                  ? 'bg-zinc-700 opacity-50 cursor-not-allowed'
                  : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              ${isPlaying ? html`<${Icons.Pause} className="w-4 h-4" />` : html`<${Icons.Play} className="w-4 h-4 ml-0.5" />`}
            </button>
            <button
              onClick=${() => {
                stopAudioPlayback();
                setCurrentTime(loopRange ? loopRange.start : 0);
              }}
              className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300"
              title="先頭へ戻る"
            >
              <${Icons.RotateCcw} className="w-3.5 h-3.5" />
            </button>

            <button
              onClick=${() => setLoopClipEnabled((v) => !v)}
              className=${`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 ${
                loopClipEnabled
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
              title="選択クリップ区間をループ再生"
            >
              <${Icons.Repeat} className="w-3 h-3" />
              <span>区間ループ</span>
            </button>

            <button
              onClick=${() => setVocalCancelEnabled((v) => !v)}
              className=${`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 ${
                vocalCancelEnabled
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 font-bold'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
              title="ボーカルキャンセル（カラオケ再生）ON/OFF"
            >
              <${Icons.MicOff} className="w-3 h-3" />
              <span>ボーカルOFF</span>
            </button>

            <select
              value=${playbackRate}
              onChange=${(e) => setPlaybackRate(Number(e.target.value))}
              className="px-1.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-zinc-200"
              title="再生速度"
            >
              <option value=${0.5}>0.5x</option>
              <option value=${0.75}>0.75x</option>
              <option value=${1}>1.0x</option>
              <option value=${1.25}>1.25x</option>
            </select>
          </div>

          <div className="flex items-center gap-1 text-xs">
            <span className="text-[10px] text-zinc-400">BPM</span>
            <input
              type="number"
              value=${bpm}
              onChange=${(e) => setBpm(Math.max(40, Math.min(300, Number(e.target.value) || 120)))}
              className="w-12 px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-center font-mono text-[11px]"
            />
            <button
              onClick=${handleTapTempo}
              className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-bold text-amber-300"
              title="リズムに合わせて連続タップでBPM計測"
            >
              TAP
            </button>
            <button
              onClick=${() => {
                setBeatOffset(Number(currentTime.toFixed(4)));
                setProjectNotice({ type: 'info', text: `1拍目基準を ${currentTime.toFixed(2)}s に設定しました` });
              }}
              className="px-1.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] text-zinc-300"
              title="現在の再生位置を1拍目の基準にする"
            >
              1拍目設定
            </button>
            <button
              onClick=${() => setMetronomeEnabled((v) => !v)}
              className=${`p-1 rounded border ${
                metronomeEnabled
                  ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
              title="メトロノームクリック音"
            >
              <${Icons.Volume2} className="w-3.5 h-3.5" />
            </button>
            <button
              onClick=${() => setQuantizeEnabled((v) => !v)}
              className=${`px-1.5 py-1 rounded border text-[10px] font-medium ${
                quantizeEnabled
                  ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              1/16吸着
            </button>
          </div>
        </div>
      </div>

      <${TimelinePanel}
        audioData=${audioData}
        clips=${clips}
        deckMap=${deckMap}
        currentTime=${currentTime}
        selectedClip=${selectedClip}
        selectedClipId=${selectedClipId}
        setSelectedClipId=${setSelectedClipId}
        selectedClipIds=${activeTargetIds}
        multiSelectMode=${multiSelectMode}
        setMultiSelectMode=${setMultiSelectMode}
        onToggleSelectClip=${handleToggleSelectClip}
        onSelectGroupOrSameTime=${handleSelectGroupOrSameTime}
        groupNames=${groupNames}
        onGroupSelected=${handleGroupSelected}
        onUngroupSelected=${handleUngroupSelected}
        onSelectFromPlayheadOnward=${handleSelectFromPlayheadOnward}
        onShiftActiveSet=${handleShiftActiveSet}
        setCurrentTime=${setCurrentTime}
        activeLane=${activeLane}
        setActiveLane=${setActiveLane}
        mutedLanes=${mutedLanes}
        setMutedLanes=${setMutedLanes}
        soloLanes=${soloLanes}
        setSoloLanes=${setSoloLanes}
        lockedLanes=${lockedLanes}
        setLockedLanes=${setLockedLanes}
        timelineRef=${timelineRef}
        timelineZoom=${timelineZoom}
        setTimelineZoom=${setTimelineZoom}
        bpm=${bpm}
        beatOffset=${beatOffset}
        loopRange=${loopRange}
        onSplitClip=${handleSplitClip}
        onDuplicateClip=${handleDuplicateClip}
        onSelectPrevClip=${handleSelectPrevClip}
        onSelectNextClip=${handleSelectNextClip}
        onNudgePlayhead=${handleNudgePlayhead}
        keyframeTimes=${selectedKfTimes}
        onJumpKeyframe=${handleJumpKeyframe}
        onAddKeyframe=${addOrUpdateKeyframe}
        onRemoveKeyframe=${removeKeyframeAtPlayhead}
        onResetTrackStates=${() => {
          setMutedLanes([false, false, false, false]);
          setSoloLanes([false, false, false, false]);
          setLockedLanes([false, false, false, false]);
        }}
        handleScrubTimeline=${handleScrubTimeline}
        startTimelineDrag=${startTimelineDrag}
        handleTimelinePointerMove=${handleTimelinePointerMove}
        handleTimelinePointerUp=${handleTimelinePointerUp}
      />

      <${InspectorDeck}
        activeTab=${activeTab}
        setActiveTab=${setActiveTab}
        selectedClip=${selectedClip}
        onCreateRigClip=${handleCreateRigClip}
        onApplyRigExpression=${handleApplyRigExpression}
        onApplyRigPose=${handleApplyRigPose}
        onAutoLoopRigPoses=${handleAutoLoopRigPoses}
        onAutoFitRigScale=${handleAutoFitRigScale}
        onSetRigChildrenNativeFit=${handleSetRigChildrenNativeFit}
        onApplyRigMotionPreset=${handleApplyRigMotionPreset}
        onSyncRigChildrenDuration=${handleSyncRigChildrenDuration}
        onDuplicateRigSet=${handleDuplicateRigSet}
        onSelectRigFamily=${handleSelectRigFamily}
        selectedClipIds=${activeTargetIds}
        groupNames=${groupNames}
        effectSets=${effectSets}
        onUpdateEffectSets=${(next) => handleCommitEffectSets(next, clips)}
        assetGroups=${assetGroups}
        onRenameGroup=${handleRenameGroup}
        onOpenModularModal=${() => setModularModalOpen(true)}
        onLoadLogLine=${appendLoadLogLine}
        onEnsureVideoFrames=${ensureVideoFramesAndRefresh}
        onExportGroupPatch=${handleExportGroupPatch}
        onGroupSelected=${handleGroupSelected}
        onUngroupSelected=${handleUngroupSelected}
        onSelectGroupOrSameTime=${handleSelectGroupOrSameTime}
        onSelectFromPlayheadOnward=${handleSelectFromPlayheadOnward}
        onShiftActiveSet=${handleShiftActiveSet}
        currentZIndex=${currentZIndex}
        currentZMode=${currentZMode}
        onSetZIndex=${handleSetZIndex}
        onSetZMode=${handleSetZMode}
        onSpreadDye=${handleSpreadDye}
        onBringToFront=${handleBringToFront}
        onSendToBack=${handleSendToBack}
        onNormalizeAllZIndex=${handleNormalizeAllZIndex}
        onDeleteClip=${() => {
          commitClips((prev) => prev.filter((c) => c.id !== selectedClip.id));
          setSelectedClipId(null);
        }}
        onDuplicateClip=${handleDuplicateClip}
        onSplitClip=${handleSplitClip}
        activeLane=${activeLane}
        padMode=${padMode}
        setPadMode=${setPadMode}
        clips=${clips}
        deck=${deck}
        deckMap=${deckMap}
        onDeleteDeckAsset=${handleDeleteDeckAsset}
        onDuplicateDeckAsset=${handleDuplicateDeckAsset}
        onUploadShortVideos=${handleShortVideosUpload}
        onUploadShortAudios=${handleShortAudiosUpload}
        onBatchSwapAsset=${handleBatchSwapAsset}
        onReplaceDeckAssetWithFile=${handleReplaceDeckAssetWithFile}
        onUpdateMidiSettings=${handleUpdateMidiSettings}
        onUpdateMidiAsset=${handleUpdateMidiAsset}
        onCreateTextAsset=${handleCreateTextAsset}
        onAddTextClipToTimeline=${handleAddTextClipToTimeline}
        onAddShapeClipToTimeline=${handleAddShapeClipToTimeline}
        handlePadDown=${handlePadDown}
        handlePadUp=${handlePadUp}
        addOrUpdateKeyframe=${addOrUpdateKeyframe}
        removeKeyframeAtPlayhead=${removeKeyframeAtPlayhead}
        onUpdateNearestKfEasing=${handleUpdateNearestKfEasing}
        onApplyMotionPreset=${handleApplyMotionPreset}
        currentTransform=${currentTransform}
        currentFilters=${currentFilters}
        currentColorKeys=${currentColorKeys}
        eyedropperSlotIndex=${eyedropperSlotIndex}
        setEyedropperSlotIndex=${setEyedropperSlotIndex}
        updateSelectedClip=${updateSelectedClip}
        audioData=${audioData}
        currentTime=${currentTime}
        setCurrentTime=${setCurrentTime}
        bpm=${bpm}
        beatOffset=${beatOffset}
        quantizeEnabled=${quantizeEnabled}
        lockedLanes=${lockedLanes}
        bgConfig=${bgConfig}
        setBgConfig=${setBgConfig}
        stageSize=${stageSize}
        onApplyStageSize=${handleApplyStageSize}
        showSafeZone=${showSafeZone}
        setShowSafeZone=${setShowSafeZone}
        exportConfig=${exportConfig}
        setExportConfig=${setExportConfig}
        exportRange=${exportRange}
        setExportRange=${setExportRange}
        exportActive=${exportState.active}
        onExportVideo=${handleExportVideo}
        onExportAnimatedImage=${handleExportAnimatedImage}
        onOpenAnimatedImageModal=${() => setAnimExportModalState({ open: true, presetScope: null })}
        onOpenAiLoopModal=${() => setAiLoopModalOpen(true)}
        onCaptureSnapshot=${handleCaptureSnapshot}
        onAutoBeatFill=${handleAutoBeatFill}
        onClearAllClips=${() => {
          if (clips.length === 0) return;
          commitClips([]);
          setSelectedClipId(null);
        }}
      />

      <${TimingSyncModal}
        isOpen=${timingModalOpen}
        onClose=${() => setTimingModalOpen(false)}
        audioData=${audioData}
        clips=${clips}
        deckMap=${deckMap}
        groupNames=${groupNames}
        sceneGroups=${sceneGroups}
        aiEditHistory=${aiEditHistory}
        lockedLanes=${lockedLanes}
        setLockedLanes=${setLockedLanes}
        selectedClipId=${selectedClipId}
        setSelectedClipId=${setSelectedClipId}
        selectedClipIds=${activeTargetIds}
        setSelectedClipIds=${setSelectedClipIds}
        currentTime=${currentTime}
        setCurrentTime=${setCurrentTime}
        isPlaying=${isPlaying}
        playbackRate=${playbackRate}
        setPlaybackRate=${setPlaybackRate}
        onPlayFromTime=${playFromTime}
        onTogglePlay=${togglePlay}
        onCommitClips=${(updater, opts = {}) => {
          if (opts.skipUndo) {
            setClips(updater);
          } else {
            commitClips(updater);
          }
        }}
        onSaveProjectZip=${handleSaveProjectZip}
      />

      <${AiLoopModal}
        isOpen=${aiLoopModalOpen}
        onClose=${() => setAiLoopModalOpen(false)}
        audioData=${audioData}
        clips=${clips}
        deck=${deck}
        deckMap=${deckMap}
        groupNames=${groupNames}
        sceneGroups=${sceneGroups}
        soloGroupIds=${soloGroupIds}
        setSoloGroupIds=${setSoloGroupIds}
        selectedClip=${selectedClip}
        lockedLanes=${lockedLanes}
        currentTime=${currentTime}
        isPlaying=${isPlaying}
        playbackRate=${playbackRate}
        setPlaybackRate=${setPlaybackRate}
        onTogglePlay=${togglePlay}
        onPlayFromTime=${playFromTime}
        floatingPreviewOpen=${floatingPreviewOpen}
        setFloatingPreviewOpen=${setFloatingPreviewOpen}
        canUndo=${historyPast.length > 0}
        onUndo=${handleUndo}
        exportConfig=${exportConfig}
        setExportConfig=${setExportConfig}
        exportRange=${exportRange}
        setExportRange=${setExportRange}
        exportState=${exportState}
        onExportVideo=${handleExportVideo}
        onExportAnimatedImage=${handleExportAnimatedImage}
        onCancelExport=${handleCancelExport}
        onShareExport=${handleShareExport}
        onBuildAiPrompt=${handleBuildAiPrompt}
        onCopyAiIntroSpec=${handleCopyAiIntroSpec}
        onCopyAiBhsScenario=${handleCopyAiBhsScenario}
        onDownloadAiSampleZip=${handleDownloadAiSampleZip}
        onExportProjectJson=${handleExportProjectJsonOnly}
        onSaveProjectZip=${handleSaveProjectZip}
        onApplyJsonText=${handleApplyJsonText}
        onPlanAssetRequest=${handlePlanAssetRequest}
        onExecuteAssetRequest=${handleExecuteAssetRequest}
        onImportPackageFile=${loadProjectFromFile}
        onOpenFullSpec=${() => setSpecModalState({ open: true, tab: 'spec', isAutoPopup: false })}
      />

      ${mp3ConvertPrompt && html`
        <div className="fixed inset-0 z-[100140] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 select-none">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-amber-500/50 shadow-2xl p-5 space-y-3.5">
            ${mp3ConvertProgress ? html`
              <div className="space-y-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full border-2 border-amber-400 border-t-transparent animate-spin shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-white">MP3に変換中...</div>
                    <div className="text-[11px] font-mono text-zinc-400 truncate">${mp3ConvertPrompt.name}</div>
                  </div>
                  <div className="text-base font-mono font-bold text-amber-300 shrink-0">
                    ${mp3ConvertProgress.ratio === null || mp3ConvertProgress.ratio === undefined
                      ? ''
                      : `${Math.round(mp3ConvertProgress.ratio * 100)}%`}
                  </div>
                </div>
                <div className="w-full h-2.5 rounded-full bg-zinc-950 border border-zinc-800 overflow-hidden">
                  <div
                    style=${{
                      width:
                        mp3ConvertProgress.ratio === null || mp3ConvertProgress.ratio === undefined
                          ? '100%'
                          : `${Math.max(4, Math.min(100, Math.round(mp3ConvertProgress.ratio * 100)))}%`,
                    }}
                    className=${`h-full bg-gradient-to-r from-amber-500 via-rose-500 to-sky-400 transition-all duration-150 ${
                      mp3ConvertProgress.ratio === null || mp3ConvertProgress.ratio === undefined
                        ? 'animate-pulse'
                        : ''
                    }`}
                  />
                </div>
                <div className="text-[11px] text-zinc-400">
                  ${mp3ConvertProgress.phase === 'decode' ? '音源をデコード中...' : 'MP3にエンコード中...'}
                </div>
                <button
                  type="button"
                  onClick=${handleMp3ConvertCancel}
                  className="w-full rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-sm font-bold text-zinc-100 py-2.5"
                >
                  キャンセル
                </button>
              </div>
            ` : mp3ConvertPrompt.context === 'save' ? html`
              <div className="space-y-3">
                <div className="text-sm font-bold text-white">保存する前に（音源の形式）</div>
                <div className="text-[11px] font-mono text-zinc-400 truncate">
                  ${mp3ConvertPrompt.name}${mp3ConvertPrompt.kindLabel ? `（${mp3ConvertPrompt.kindLabel}）` : ''}
                </div>
                ${mp3ConvertPrompt.willReencodeToM4a ? html`
                  <div className="text-xs leading-relaxed text-zinc-300">
                    このまま保存すると、メイン音源はAAC（.m4a）に変換されて保存されます。M4Aは区間分割ができないため、次回開いたときも初回再生で全体のデコードが走ります。
                  </div>
                ` : mp3ConvertPrompt.savedAsM4a ? html`
                  <div className="text-xs leading-relaxed text-zinc-300">
                    このまま保存すると、メイン音源はM4Aのまま保存されます。M4Aは区間分割ができないため、次回開いたときも初回再生で全体のデコードが走ります。
                  </div>
                ` : html`
                  <div className="text-xs leading-relaxed text-zinc-300">
                    このまま保存すると、メイン音源はMP3ではない形式のまま保存されます。MP3でない形式は区間分割ができないため、次回開いたときも初回再生で全体のデコードが走ります。
                  </div>
                `}
                <div className="text-xs leading-relaxed text-zinc-300">
                  MP3に変換してから保存すると、変換結果がそのまま保存され、次回から再生がすぐ始まるようになります。
                </div>
                <div className="text-[11px] leading-relaxed text-zinc-500">
                  「やめる」を選ぶと保存自体を中止します。変換をキャンセルした場合も、保存は行われません（音源は元のままです）。
                </div>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick=${handleMp3SaveConvert}
                    className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-sm font-bold text-zinc-950 py-2.5"
                  >
                    MP3に変換してから保存
                  </button>
                  <button
                    type="button"
                    onClick=${handleMp3SaveAsIs}
                    className="w-full rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-sm font-bold text-zinc-100 py-2.5"
                  >
                    ${mp3ConvertPrompt.savedAsM4a ? 'このまま保存（M4Aになります）' : 'このまま保存'}
                  </button>
                  <button
                    type="button"
                    onClick=${handleMp3SaveAbort}
                    className="w-full rounded-xl bg-transparent hover:bg-zinc-800 text-xs font-bold text-zinc-400 py-2"
                  >
                    やめる
                  </button>
                </div>
              </div>
            ` : html`
              <div className="space-y-3">
                <div className="text-sm font-bold text-white">メイン音源はMP3ではない形式です</div>
                <div className="text-[11px] font-mono text-zinc-400 truncate">
                  ${mp3ConvertPrompt.name}${mp3ConvertPrompt.kindLabel ? `（${mp3ConvertPrompt.kindLabel}）` : ''}
                </div>
                <div className="text-xs leading-relaxed text-zinc-300">
                  このプロジェクトのメイン音源はMP3ではない形式のため区間分割ができず、開くたびに初回再生で全体のデコードが走ります。
                </div>
                <div className="text-xs leading-relaxed text-zinc-300">
                  アプリ内でMP3に変換すると、その場で区間分割まで行われ、次回から再生がすぐ始まるようになります。変換すれば次から楽になります。
                </div>
                <div className="text-[11px] leading-relaxed text-zinc-500">
                  変換はこのセッションにだけ適用され、保存するまでは保存済みのデータは変わりません。再エンコードのため、音質はわずかに劣化します。
                </div>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick=${handleMp3ConvertStart}
                    className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-sm font-bold text-zinc-950 py-2.5"
                  >
                    MP3に変換する
                  </button>
                  <button
                    type="button"
                    onClick=${handleMp3ConvertUseAsIs}
                    className="w-full rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-sm font-bold text-zinc-100 py-2.5"
                  >
                    このまま使う
                  </button>
                  <button
                    type="button"
                    onClick=${handleMp3ConvertSuppress}
                    className="w-full rounded-xl bg-transparent hover:bg-zinc-800 text-xs font-bold text-zinc-400 py-2"
                  >
                    今後このプロジェクトでは表示しない
                  </button>
                </div>
              </div>
            `}
          </div>
        </div>
      `}

      ${loadState.active && html`
        <div className="fixed inset-0 z-[100090] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 select-none">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-amber-500/50 shadow-2xl p-5 space-y-3.5 overflow-y-auto" style=${{maxHeight:'86vh'}}>
            ${sampleTicket && html`<${SampleMeter} ticket=${sampleTicket} zip=${true} />`}
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full border-2 border-amber-400 border-t-transparent animate-spin shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white truncate">
                  ${loadState.step || '読み込み中...'}
                </div>
                <div className="text-[11px] font-mono text-zinc-400 truncate">
                  ${loadState.fileName}
                </div>
              </div>
              <div className="text-base font-mono font-bold text-amber-300 shrink-0">
                ${Math.round((loadState.progress || 0) * 100)}%
              </div>
            </div>

            <div className="w-full h-2.5 rounded-full bg-zinc-950 border border-zinc-800 overflow-hidden">
              <div
                style=${{ width: `${Math.max(4, Math.min(100, Math.round((loadState.progress || 0) * 100)))}%` }}
                className="h-full bg-gradient-to-r from-amber-500 via-rose-500 to-sky-400 transition-all duration-150"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-300 bg-zinc-950/90 px-2.5 py-1.5 rounded-lg border border-zinc-800">
              <span className="truncate text-amber-200/90">${loadState.detail || '処理中...'}</span>
              <span className="text-zinc-500 shrink-0 ml-2">
                経過 ${Math.max(0, (performance.now() - (loadState.startedAt || performance.now())) / 1000).toFixed(1)}s
              </span>
            </div>

            ${Array.isArray(loadState.logLines) && loadState.logLines.length > 0 && html`
              <div className="text-[10px] leading-relaxed font-mono text-zinc-400 bg-zinc-950/90 px-2.5 py-1.5 rounded-lg border border-zinc-800 whitespace-pre-wrap break-all">${loadState.logLines.join('\n')}</div>
            `}

            <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked=${!!loadState.recordLog}
                onChange=${(e) => handleToggleLoadLog(e.target.checked)}
                className="w-3.5 h-3.5 accent-amber-500 shrink-0"
              />
              <span>読み込みログをセッションに記録する（長い読み込み用）</span>
            </label>

            ${loadState.cancellable && html`
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick=${() => loadCancelHandlerRef.current?.()}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold"
                >
                  中止
                </button>
              </div>
            `}
          </div>
        </div>
      `}

      ${loadCrashLog && html`
        <div className="fixed inset-0 z-[100095] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 select-none">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-rose-500/50 shadow-2xl p-5 space-y-3">
            <div className="text-sm font-bold text-white">
              ${loadCrashLogKind === 'session'
                ? '前回のセッションは異常終了した可能性があります'
                : loadCrashLog.stage === 'imported' || loadCrashLog.stage === 'applied'
                ? '前回の読み込みは完了表示まで進みましたが、プロジェクトが開く前に落ちた可能性があります'
                : '前回の読み込みは完了しませんでした（途中で落ちた可能性があります）'}
            </div>
            ${loadCrashLogKind === 'session' && html`
              <div className="text-[10px] text-zinc-500">（バックグラウンドでブラウザに終了された場合などでも表示されることがあります）</div>
            `}
            ${loadCrashLog.projectName && html`
              <div className="text-[11px] font-mono text-zinc-400 break-all">${loadCrashLog.projectName}</div>
            `}
            <div className="text-[11px] font-mono text-zinc-400">
              ${`落ちたときのバージョン: ${loadCrashLog.version ? `v${loadCrashLog.version}` : '不明'}`}
            </div>
            <div className="text-[11px] font-mono text-zinc-400">
              ${`現在のバージョン: v${APP_VERSION}`}
            </div>
            ${loadCrashLogKind === 'session' && lastLoadLogMilestone(loadCrashLog) && html`
              <div className="text-[11px] font-mono text-zinc-400">
                ${`最後の節目: ${LOAD_LOG_MILESTONE_LABELS[lastLoadLogMilestone(loadCrashLog).stage] || lastLoadLogMilestone(loadCrashLog).stage}${lastLoadLogMilestone(loadCrashLog).detail ? ` (${lastLoadLogMilestone(loadCrashLog).detail})` : ''}（${formatLogTimestamp(lastLoadLogMilestone(loadCrashLog).at)}）`}
              </div>
              <div className="text-[11px] font-mono text-zinc-400">
                ${`最終生存時刻: ${formatLogTimestamp(loadCrashLog.lastAliveAt)}`}
              </div>
            `}
            ${((loadCrashLog.lines && loadCrashLog.lines.length > 0) || loadCrashLog.lastProgress) && html`
              <div className="text-[11px] leading-relaxed font-mono text-zinc-300 bg-zinc-950/90 px-2.5 py-1.5 rounded-lg border border-zinc-800 whitespace-pre-wrap break-all">${(loadCrashLog.lines && loadCrashLog.lines.length > 0 ? loadCrashLog.lines[loadCrashLog.lines.length - 1] : '')}${loadCrashLog.lastProgress ? `\n進捗: ${loadCrashLog.lastProgress}` : ''}</div>
            `}
            ${loadCrashLogShowAll && html`
              <div className="text-[10px] leading-relaxed font-mono text-zinc-400 bg-zinc-950/90 px-2.5 py-1.5 rounded-lg border border-zinc-800 whitespace-pre-wrap break-all max-h-48 overflow-y-auto">${[`[読込] バージョン: ${loadCrashLog.version ? `v${loadCrashLog.version}` : '不明'}（落ちたとき） / 現在: v${APP_VERSION}`, ...(loadCrashLogKind === 'session' && Array.isArray(loadCrashLog.milestones) ? loadCrashLog.milestones.map((m) => `[節目] ${LOAD_LOG_MILESTONE_LABELS[m.stage] || m.stage}${m.detail ? ` (${m.detail})` : ''}: ${formatLogTimestamp(m.at)}`) : []), ...(loadCrashLog.lines || [])].join('\n')}</div>
            `}
            <div className="flex gap-2">
              <button
                onClick=${() => setLoadCrashLogShowAll((v) => !v)}
                className="flex-1 py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-bold"
              >
                ${loadCrashLogShowAll ? 'ログを隠す' : 'ログを見る'}
              </button>
              <button
                onClick=${() => {
                  // v6.20.13: acknowledge only if storage still holds
                  // THIS record — the new session's watchdog record
                  // (already rolled over at boot) must not be marked.
                  acknowledgeLoadLog(null, loadCrashLog.loadId || loadCrashLog.sessionId || null);
                  setLoadCrashLog(null);
                  setLoadCrashLogKind('load');
                  setLoadCrashLogShowAll(false);
                }}
                className="flex-1 py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      `}

      ${sentinelViewer && html`
        <div className="fixed inset-0 z-[100095] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 select-none">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-sky-500/50 shadow-2xl p-5 space-y-3">
            <div className="text-sm font-bold text-white">セッション記録（現在のセッション）</div>
            ${sentinelViewer.record ? html`
              ${sentinelViewer.record.projectName && html`
                <div className="text-[11px] font-mono text-zinc-400 break-all">${sentinelViewer.record.projectName}</div>
              `}
              <div className="text-[11px] font-mono text-zinc-400">
                ${`バージョン: ${sentinelViewer.record.version ? `v${sentinelViewer.record.version}` : `v${APP_VERSION}`}`}
              </div>
              <div className="text-[11px] font-mono text-zinc-400">
                ${`最終生存時刻: ${formatLogTimestamp(sentinelViewer.record.lastAliveAt)}`}
              </div>
              ${formatSessionRecordLines(sentinelViewer.record, formatLogTimestamp).length > 0 ? html`
                <div className="text-[10px] leading-relaxed font-mono text-zinc-400 bg-zinc-950/90 px-2.5 py-1.5 rounded-lg border border-zinc-800 whitespace-pre-wrap break-all max-h-64 overflow-y-auto">${formatSessionRecordLines(sentinelViewer.record, formatLogTimestamp).join('\n')}</div>
              ` : html`
                <div className="text-[11px] leading-relaxed text-zinc-300">現在のセッションの記録はありません（記録が無効か、まだ開始されていません）</div>
              `}
            ` : html`
              <div className="text-[11px] leading-relaxed text-zinc-300">現在のセッションの記録はありません（記録が無効か、まだ開始されていません）</div>
            `}
            <div className="flex gap-2">
              <button
                onClick=${() => setSentinelViewer(null)}
                className="flex-1 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      `}

      <${ModularProjectModal}
        isOpen=${modularModalOpen}
        onClose=${() => setModularModalOpen(false)}
        activeTab=${modularModalTab}
        onChangeTab=${setModularModalTab}
        soloGroupIds=${soloGroupIds}
        onClearSoloGroups=${() => {
          setSoloGroupIds(null);
          setActiveGroupPreview(null);
        }}
        exportActive=${exportState.active}
        onPlayGroupRange=${({ groupIds, start, end, solo, label, sourceTab = 'groups' }) => {
          setModularModalOpen(false);
          playRange(start, end, {
            soloGroupIds: solo ? groupIds : null,
            label,
            groupIds,
            sourceTab,
          });
        }}
        onExportGroupVideo=${({ groupIds, start, end, solo, aiDebugMode, label }) => {
          setModularModalOpen(false);
          const suffix = `${label || (groupIds?.length === 1 ? groupIds[0] : `${groupIds?.length || 1}groups`)}${solo ? '_solo' : ''}`;
          handleExportVideo({
            aiDebugMode: Boolean(aiDebugMode),
            overrideStartTime: start,
            overrideEndTime: end,
            overrideSoloGroupIds: solo ? groupIds : null,
            fileNameSuffix: suffix,
          });
        }}
        animFormat=${exportConfig.animFormat || 'gif'}
        onExportGroupAnimatedImage=${({ groupIds, start, end, solo, label }) => {
          setModularModalOpen(false);
          setAnimExportModalState({
            open: true,
            presetScope: { groupIds, start, end, solo: Boolean(solo), label },
          });
        }}
        audioData=${audioData}
        deck=${deck}
        clips=${clips}
        selectedClipIds=${activeTargetIds}
        groupNames=${groupNames}
        assetGroups=${assetGroups}
        onCreateAssetGroup=${handleCreateAssetGroup}
        onUpdateAssetGroup=${handleUpdateAssetGroup}
        onDeleteAssetGroup=${handleDeleteAssetGroup}
        sceneGroups=${sceneGroups}
        onCreateSceneGroup=${handleCreateSceneGroup}
        onUpdateSceneGroup=${handleUpdateSceneGroup}
        onDeleteSceneGroup=${handleDeleteSceneGroup}
        onAutoGenerateAssetGroups=${handleAutoGenerateAssetGroups}
        onRenameGroup=${handleRenameGroup}
        onCreateNamedGroup=${handleCreateNamedGroup}
        onSelectGroupById=${handleSelectGroupById}
        onUngroupById=${handleUngroupById}
        onSaveModularProjectZip=${handleSaveModularProjectZip}
        onExportGroupPatch=${handleExportGroupPatch}
        onExportAssetPack=${handleExportAssetPack}
        onImportAssetPack=${handleImportAssetPack}
        onImportGroupPatches=${handleImportGroupPatches}
      />

      <${AssetAddModal}
        isOpen=${assetAddOpen}
        onClose=${() => setAssetAddOpen(false)}
        deck=${deck}
        assetGroups=${assetGroups}
        maxShortMediaSec=${MAX_SHORT_MEDIA_SEC}
        onAddStagedAssets=${handleAddStagedAssets}
      />
      ${audioRenameDraft !== null && audioData && (() => {
        const { ext } = splitAudioExt(audioData.name);
        const cleaned = String(audioRenameDraft).replace(/[\\/:*?"<>|]/g, '').trim();
        const fileExt = (String(audioData.file?.name || '').match(/\.([a-z0-9]+)$/i) || [])[1] || 'm4a';
        const submit = () => {
          if (handleRenameAudio(audioRenameDraft)) setAudioRenameDraft(null);
        };
        return html`
          <div className="fixed inset-0 z-[100130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 select-none">
            <div className="w-full max-w-md rounded-2xl border border-rose-500/60 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
              <div className="px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2">
                <${Icons.Music} className="w-4 h-4 text-rose-400" />
                <span className="text-sm font-bold">音源の名前を変更</span>
              </div>
              <div className="p-3 space-y-2 text-[11px]">
                <div className="flex items-center gap-1">
                  <input
                    value=${audioRenameDraft}
                    onChange=${(e) => setAudioRenameDraft(e.target.value)}
                    onKeyDown=${(e) => {
                      if (e.key === 'Enter') submit();
                      if (e.key === 'Escape') setAudioRenameDraft(null);
                    }}
                    autoFocus
                    className="flex-1 min-w-0 px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-[12px] font-bold"
                  />
                  ${ext && html`<span className="text-[11px] font-mono text-zinc-400 shrink-0">${ext}</span>`}
                </div>
                <div className="text-[10px] text-zinc-400 leading-snug space-y-0.5">
                  <div>長さ ${audioData.duration.toFixed(2)}秒 ／ 今の名前: ${audioData.name}</div>
                  <div>保存時の音源ファイル: <span className="font-mono text-zinc-300">assets/${cleaned || '…'}.${fileExt}</span></div>
                  <div>表示名・保存ファイル名・書き出しの既定ファイル名・AI向け仕様の音源名が変わります。音源の中身と配置は変わりません。</div>
                  <div>前の名前は記録されるので、前の名前で作った差分パッチもそのまま使えます。</div>
                  ${Array.isArray(audioData.previousNames) && audioData.previousNames.length > 0 && html`
                    <div className="text-zinc-500">これまでの名前: ${audioData.previousNames.join(' / ')}</div>
                  `}
                </div>
              </div>
              <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex justify-end gap-1.5">
                <button onClick=${() => setAudioRenameDraft(null)} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">やめる</button>
                <button
                  onClick=${submit}
                  disabled=${!cleaned}
                  className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-[11px] font-bold text-white"
                >変更する</button>
              </div>
            </div>
          </div>
        `;
      })()}
      ${audioSegmentsOpen && audioData && (() => {
        // v6.20.27: 音源の連結モーダル。区間の一覧・削除・末尾への追加。
        const segs = getMainSegments(audioData) || [
          { name: audioData.name, duration: audioData.duration },
        ];
        const total = segs.reduce((acc, s) => acc + (Number(s.duration) || 0), 0);
        return html`
          <div className="fixed inset-0 z-[100130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 select-none">
            <div className="w-full max-w-md rounded-2xl border border-rose-500/60 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
              <div className="px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2">
                <${Icons.Music} className="w-4 h-4 text-rose-400" />
                <span className="text-sm font-bold">音源の連結</span>
                <span className="ml-auto text-[11px] text-zinc-400">${segs.length}区間 / 合計 ${total.toFixed(1)}秒</span>
              </div>
              <div className="p-3 space-y-1.5 text-[11px] max-h-[50vh] overflow-y-auto">
                ${segs.map((seg, i) => html`
                  <div key=${i} className="flex items-center gap-2 px-2 py-1.5 rounded bg-zinc-900 border border-zinc-800">
                    <span className="text-zinc-500 font-mono shrink-0">${i + 1}</span>
                    <span className="flex-1 min-w-0 truncate font-bold">${seg.name || '(名称未設定)'}</span>
                    <span className="text-zinc-400 shrink-0">${(Number(seg.duration) || 0).toFixed(1)}s</span>
                    <button
                      onClick=${guardDelete(() => handleRemoveAudioSegment(i))}
                      data-del-guard="1"
                      disabled=${segs.length <= 1}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] shrink-0"
                    >削除</button>
                  </div>
                `)}
                <div className="text-[10px] text-zinc-400 leading-snug pt-1">
                  再生時は「再生中の区間＋次の区間」だけをデコードします。長い音源を複数ファイルに分けて繋ぐと、再生開始時のメモリ使用量を抑えられます。長尺のMP3は読み込み時に自動で区間に分割されます。
                </div>
              </div>
              <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex justify-end gap-1.5">
                <button onClick=${() => setAudioSegmentsOpen(false)} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">閉じる</button>
                <button
                  onClick=${() => audioAppendInputRef.current?.click()}
                  className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-[11px] font-bold text-white"
                >ファイルを追加</button>
              </div>
            </div>
          </div>
        `;
      })()}
      ${rangeExportOpen && audioData && (() => {
        // v6.20.30: 区間の切り出しモーダル。開始・終了秒を指定して、その
        // 範囲だけを単体で開けるプロジェクトZIPとして保存する。
        const dur = audioData.duration || 0;
        const sNum = Number(rangeExportStart);
        const eNum = Number(rangeExportEnd);
        const rangeOk = Number.isFinite(sNum) && Number.isFinite(eNum) && sNum >= 0 && eNum <= dur + 0.001 && eNum - sNum >= 0.1;
        const rangeLen = rangeOk ? eNum - sNum : 0;
        return html`
          <div className="fixed inset-0 z-[100130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 select-none">
            <div className="w-full max-w-md rounded-2xl border border-emerald-500/60 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
              <div className="px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2">
                <span className="text-sm">✂</span>
                <span className="text-sm font-bold">区間の切り出し</span>
                <span className="ml-auto text-[11px] text-zinc-400">${`全体 ${dur.toFixed(1)}秒`}</span>
              </div>
              <div className="p-3 space-y-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <label className="w-16 shrink-0 text-zinc-400">開始（秒）</label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value=${rangeExportStart}
                    onInput=${(ev) => setRangeExportStart(ev.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-100"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="w-16 shrink-0 text-zinc-400">終了（秒）</label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value=${rangeExportEnd}
                    onInput=${(ev) => setRangeExportEnd(ev.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-100"
                  />
                </div>
                <div className="text-[10px] text-zinc-400 leading-snug">
                  ${rangeOk ? `切り出す長さ: ${rangeLen.toFixed(1)}秒` : '開始・終了の秒数を入力してください（長さ0.1秒以上）'}
                </div>
                <div className="text-[10px] text-zinc-400 leading-snug pt-1">
                  範囲内のクリップは開始が0秒になるようずれ、境界を跨ぐクリップは境界で切られます。素材は範囲で使うものとサムネイル作成で使うものだけ、メイン音源は範囲分だけが入ります。切り出したZIPは通常のプロジェクトとして単体で開け、続きは「読込」の「続きを連結する…」で元の末尾へ戻せます。
                </div>
              </div>
              <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex justify-end gap-1.5">
                <button onClick=${() => setRangeExportOpen(false)} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">やめる</button>
                <button
                  onClick=${handleExportProjectRange}
                  disabled=${!rangeOk}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-bold text-white"
                >切り出して保存</button>
              </div>
            </div>
          </div>
        `;
      })()}
      ${splitSaveOpen && audioData && (() => {
        // v7.0.22: AI共有用の分割保存モーダル。生成前に、作られるファイルの
        // 一覧（名前と見積もりサイズ）を必ず画面で確認できるようにする。
        const baseName = sanitizeSplitBaseName(splitSaveBaseName, defaultSplitBaseName());
        // v7.0.27: only a plan whose stamped parameters match the
        // current controls is rendered (and offered for execution).
        // A stale plan — computed for another mode / target / asset
        // mode — renders as "見積もりを計算中..." instead of
        // leaking the previous mode's rows, file names, sizes and
        // overflow badges into this mode's dialog.
        const planState = splitPlanMatchesUi(splitPlanState) ? splitPlanState : null;
        const planList = planState?.plan
          ? planState.mode === 'time'
            ? planState.plan.parts.map((p) => ({
                key: `part-${p.index}`,
                fileName: splitPartFileName(baseName, p.index, planState.plan.parts.length, p.start, p.end),
                meta: `${p.start.toFixed(1)}〜${p.end.toFixed(1)}秒 / クリップ${p.clipCount}件・素材${p.assetIds.length}点`,
                estimatedBytes: p.estimatedBytes,
                overflow: p.overflow,
              }))
            : planState.plan.packs.map((p) => ({
                key: `pack-${p.index}`,
                fileName: splitAssetPackFileName(baseName, p, planState.plan.packs.length),
                meta: `${p.kind === 'video' ? '動画' : p.kind === 'audio' ? '音声' : p.kind === 'image' ? '画像' : '混合'} / 素材${p.assetIds.length}点`,
                estimatedBytes: p.estimatedBytes,
                overflow: p.overflow,
              }))
          : [];
        return html`
          <div className="fixed inset-0 z-[100130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 select-none">
            <div className="w-full max-w-md rounded-2xl border border-sky-500/60 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
              <div className="px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 flex items-center gap-2">
                <span className="text-sm">📤</span>
                <span className="text-sm font-bold">AI共有用に分割して保存</span>
              </div>
              <div className="p-3 space-y-2.5 text-[11px] max-h-[70dvh] overflow-y-auto">
                <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800 w-fit">
                  <button
                    type="button"
                    onClick=${() => { splitTargetDebouncerRef.current?.cancel(); setSplitSaveMode('time'); refreshSplitPlan({ mode: 'time' }); }}
                    className=${`px-2.5 py-1 rounded text-[11px] font-bold ${splitSaveMode === 'time' ? 'bg-sky-600 text-white' : 'text-zinc-400'}`}
                  >時間区切り</button>
                  <button
                    type="button"
                    onClick=${() => { splitTargetDebouncerRef.current?.cancel(); setSplitSaveMode('assets'); refreshSplitPlan({ mode: 'assets' }); }}
                    className=${`px-2.5 py-1 rounded text-[11px] font-bold ${splitSaveMode === 'assets' ? 'bg-sky-600 text-white' : 'text-zinc-400'}`}
                  >素材区切り</button>
                </div>
                <div className="flex items-center gap-2">
                  <label className="w-20 shrink-0 text-zinc-400">目標サイズ</label>
                  <div className="flex items-center gap-1">
                    ${SPLIT_TARGET_PRESETS_MB.map((mb) => html`
                      <button
                        key=${mb}
                        type="button"
                        onClick=${() => { splitTargetDebouncerRef.current?.cancel(); setSplitSaveTargetMb(String(mb)); refreshSplitPlan({ targetMb: String(mb) }); }}
                        className=${`px-2 py-1 rounded text-[11px] font-bold ${String(mb) === splitSaveTargetMb ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-300'}`}
                      >${mb}MB</button>
                    `)}
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value=${splitSaveTargetMb}
                      onInput=${(ev) => {
                        // v7.0.27: debounce — a refresh per keystroke
                        // queued a full measurement + planning run
                        // per character typed.
                        // v7.0.28: the debouncer is cancellable and
                        // value-free — every other control cancels
                        // it, and when it fires it runs the latest
                        // refreshSplitPlan, which reads the CURRENT
                        // control state. A late fire can no longer
                        // install a plan stamped for the value that
                        // was current at keystroke time (the
                        // v7.0.27 "stuck on 見積もりを計算中..."
                        // defect, independent audit A).
                        setSplitSaveTargetMb(ev.target.value);
                        splitTargetDebouncerRef.current?.schedule();
                      }}
                      className="w-20 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100"
                    />
                    <span className="text-zinc-400">MB</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="w-20 shrink-0 text-zinc-400">ベース名</label>
                  <input
                    type="text"
                    value=${splitSaveBaseName}
                    onInput=${(ev) => setSplitSaveBaseName(ev.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-100"
                  />
                </div>
                ${splitSaveMode === 'assets' && html`
                  <div className="flex items-center gap-2">
                    <label className="w-20 shrink-0 text-zinc-400">分け方</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick=${() => { splitTargetDebouncerRef.current?.cancel(); setSplitAssetMode('byKind'); refreshSplitPlan({ assetMode: 'byKind' }); }}
                        className=${`px-2 py-1 rounded text-[11px] font-bold ${splitAssetMode === 'byKind' ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-300'}`}
                      >種別ごとに分ける</button>
                      <button
                        type="button"
                        onClick=${() => { splitTargetDebouncerRef.current?.cancel(); setSplitAssetMode('fill'); refreshSplitPlan({ assetMode: 'fill' }); }}
                        className=${`px-2 py-1 rounded text-[11px] font-bold ${splitAssetMode === 'fill' ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-300'}`}
                      >サイズで詰める</button>
                    </div>
                  </div>
                `}
                <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 p-2 space-y-1">
                  <div className="font-bold text-zinc-200">生成予定のファイル</div>
                  ${!planState && splitPlanState?.error
                    ? html`<div className="text-rose-300">${splitPlanState.error}</div>`
                    : planList.length === 0
                      ? html`<div className="text-zinc-400">見積もりを計算中...</div>`
                      : planList.map((row) => html`
                          <div key=${row.key} className="flex items-center gap-2 font-mono text-[10px]">
                            <span className="flex-1 min-w-0 truncate text-zinc-100">${row.fileName}</span>
                            <span className="shrink-0 text-zinc-400">${row.meta}</span>
                            <span className="shrink-0 text-zinc-200">約${formatBytesMB(row.estimatedBytes)}</span>
                            ${row.overflow && html`<span className="shrink-0 px-1 rounded bg-rose-900 text-rose-200 font-bold">目標超過</span>`}
                          </div>
                        `)}
                  ${planState?.mode === 'time' && (planState.plan.referencesBytes || 0) > 0
                    ? html`<div className="text-[10px] text-amber-200/90 leading-snug">各パートにはリファレンス（約${formatBytesMB(planState.plan.referencesBytes)}）が共通で入ります。パートのサイズはこの分より小さくはなりません。</div>`
                    : null}
                </div>
                <div className="text-[10px] text-zinc-400 leading-snug">
                  ${splitSaveMode === 'time'
                    ? '時間区切りの各パートは単体で開けるプロジェクトZIPです。全パートを順に「続きを連結する…」で戻すと元のプロジェクトに戻ります。境界はクリップの切れ目を優先し、見積もりには安全マージン（目標の9割）を使います。'
                    : '素材区切りの各パックは「素材パック取り込み」で読み込める素材パック形式です。'}
                  すべての分割物には、プロジェクト全体の目録（catalog.json）が入り、各素材に収録／未収録が付きます。素材が単体で目標より大きいパートは「目標超過」と表示され、そのまま保存されます。
                </div>
              </div>
              <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex justify-end gap-1.5">
                <button onClick=${() => { splitTargetDebouncerRef.current?.cancel(); setSplitSaveOpen(false); }} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">やめる</button>
                <button
                  onClick=${handleSplitSaveExecute}
                  disabled=${!planState?.plan || planList.length === 0}
                  className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[11px] font-bold text-white"
                >分割して保存</button>
              </div>
            </div>
          </div>
        `;
      })()}
      ${audioReplaceWarnOpen && html`
        <div className="fixed inset-0 z-[100130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 select-none">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/70 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
            <div className="px-3 py-2 bg-amber-950/80 border-b border-amber-700/60 flex items-center gap-2">
              <span className="text-lg">⚠</span>
              <span className="text-sm font-bold text-amber-100">音源を差し替える前に</span>
            </div>
            <div className="p-3 space-y-2 text-[11px] leading-relaxed">
              <div className="px-2 py-1.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300">
                今の音源: <span className="font-bold text-zinc-100">${audioData?.name || ''}</span>（${(audioData?.duration || 0).toFixed(2)}秒）
              </div>
              <div className="text-zinc-200">クリップや歌詞は「曲の頭から何秒」で置かれているため、差し替えても配置は動きません。次のような場合はズレます。</div>
              <ul className="list-disc pl-4 space-y-0.5 text-zinc-300">
                <li>曲の長さ・テンポ・頭の無音が違う（ミックス違い、別バージョン、動画から抜き出した音声など）</li>
                <li>新しい曲のほうが短い（後ろのクリップは曲の長さを超えてしまいます）</li>
                <li>BPM と拍の基準（beatOffset）は自動では変わりません</li>
                <li>以前の音源向けの差分パッチは、音源名と長さが違うと適用できません</li>
              </ul>
              <div className="px-2 py-1.5 rounded bg-rose-950/50 border border-rose-700/50 text-rose-200 text-[10px]">
                音源の差し替えは「元に戻す」では戻せません。ブラウザの自動保存も新しい音源で上書きされます。先にプロジェクトをZIP保存しておくと安全です。
              </div>
            </div>
            <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-end gap-1.5">
              <button onClick=${() => setAudioReplaceWarnOpen(false)} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">やめる</button>
              <button
                onClick=${async () => {
                  setAudioReplaceWarnOpen(false);
                  await handleSaveProjectZip();
                  setAudioReplaceWarnOpen(true); // 保存後にもう一度この画面へ戻る
                }}
                className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-[11px] font-bold text-white"
              >先にZIP保存する</button>
              <button
                onClick=${() => {
                  setAudioReplaceWarnOpen(false);
                  audioFileInputRef.current?.click();
                }}
                className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-[11px] font-bold text-white"
              >理解して差し替える</button>
            </div>
          </div>
        </div>
      `}
      <${SettingsModal}
        isOpen=${settingsOpen}
        onClose=${() => setSettingsOpen(false)}
        locale=${locale}
        locales=${SUPPORTED_LOCALES}
        onChangeLocale=${handleChangeLocale}
        feedbackUrl=${TRANSLATION_FEEDBACK_DISCORD_URL}
        autoSaveStatusText=${autoSaveStatus.saving ? '保存中...' : autoSaveStatus.savedAt ? `最後の自動保存: ${formatAutoSaveTime(autoSaveStatus.savedAt)}` : ''}
        canSaveNow=${Boolean(audioData) && !autoSaveBanner}
        onSaveNow=${() => flushAutoSaveNow({ force: true })}
        onDiscardAutoSave=${handleDiscardAutoSave}
        exportConfig=${exportConfig}
        onChangeExportConfig=${(patch) => setExportConfig((prev) => ({ ...prev, ...patch }))}
        exportBusy=${exportState.active}
        onOpenProExport=${audioData ? () => {
          setSettingsOpen(false);
          setProExportModalOpen(true);
        } : null}
        onOpenBenchmark=${() => {
          setSettingsOpen(false);
          setBenchmarkOpen(true);
        }}
        midiBankStatus=${midiBankStatus}
        onPickMidiBank=${() => midiBankFileInputRef.current?.click()}
        onRemoveMidiBank=${handleRemoveMidiBank}
        onPickMidiBg=${() => midiBgFileInputRef.current?.click()}
        onRemoveMidiBg=${handleRemoveMidiBg}
      />
      <${StillImageModal}
        isOpen=${stillModalOpen}
        onClose=${() => setStillModalOpen(false)}
        deck=${deck}
        stills=${stills}
        onStillsChange=${(next) => setStills(next)}
        loadBlocked=${playbackBlocked}
        onLoadBlockedAttempt=${() => {
          appendPlaybackLogLine('[サムネイル] 読込中のため書き出しを保留');
        }}
      />
      <${ReferencesModal}
        isOpen=${referencesModalOpen}
        onClose=${() => setReferencesModalOpen(false)}
        references=${references}
        onReferencesChange=${(next) =>
          // v7.0.1: 関数型更新も受ける（非同期のファイル追加が
          // 完了時点の最新一覧へ積めるように）。
          setReferences((prev) => (typeof next === 'function' ? next(prev) : next))}
      />
      <${EffectSetMakerModal}
        isOpen=${effectMakerOpen}
        onClose=${() => setEffectMakerOpen(false)}
        effectSets=${effectSets}
        clips=${clips}
        onCommit=${handleCommitEffectSets}
      />
      <${CompareCanvasModal}
        isOpen=${compareCanvasOpen}
        onClose=${() => setCompareCanvasOpen(false)}
      />
      <${BenchmarkModal}
        isOpen=${benchmarkOpen}
        onClose=${() => {
          setBenchmarkOpen(false);
          setBenchmarkAutoRecipe(null);
        }}
        audioDuration=${audioData?.duration || 0}
        defaultStart=${exportRange?.enabled ? Number(exportRange.start) || 0 : 0}
        exportConfig=${exportConfig}
        exportState=${exportState}
        onRun=${(opts) => handleExportVideoRef.current?.(opts)}
        projectSummary=${benchmarkOpen ? {
          audioName: audioData?.name || '',
          duration: audioData?.duration || 0,
          bpm,
          clips: clips.length,
          rigs: clips.filter((c) => c.isRig).length,
          shadowCasters: clips.filter((c) => c.castShadow && !c.isRig).length,
          lightRigs: clips.filter((c) => c.isRig && c.rigLight?.enabled).length,
          assets: deck.length,
          introOutro: Boolean(exportConfig?.introOutro?.intro?.enabled || exportConfig?.introOutro?.outro?.enabled),
        } : null}
        onCancel=${handleCancelExport}
        autoRecipe=${benchmarkAutoRecipe}
      />
      <${DebugModal}
        isOpen=${debugOpen}
        onClose=${() => {
          setDebugOpen(false);
          setDebugAutoPaste(null);
        }}
        autoPaste=${debugAutoPaste}
        getContext=${() => ({ clips, deckMap, audioData, bpm, exportConfig, bgConfig, mutedLanes, soloLanes, soloGroupIds })}
        onOpenBenchmark=${(text) => {
          setBenchmarkAutoRecipe({ text, nonce: Date.now() });
          setBenchmarkOpen(true);
        }}
        onApplyPatch=${handleApplyJsonText}
      />
      <${AssetManagerModal}
        guardPlaybackStart=${guardPlaybackStart}
        recordLogLine=${appendAssetManagerLogLine}
        onEnsureVideoFrames=${ensureVideoFramesAndRefresh}
        onOpenAssetAdd=${() => setAssetAddOpen(true)}
        isOpen=${assetManagerOpen}
        onClose=${() => setAssetManagerOpen(false)}
        audioData=${audioData}
        deck=${deck}
        deckMap=${deckMap}
        clips=${clips}
        stills=${stills}
        assetGroups=${assetGroups}
        groupNames=${groupNames}
        mutedLanes=${mutedLanes}
        soloLanes=${soloLanes}
        bgConfig=${bgConfig}
        onUploadImages=${handleImagesUpload}
        onUploadShortVideos=${handleShortVideosUpload}
        onUploadShortAudios=${handleShortAudiosUpload}
        onRenameDeckAsset=${handleRenameDeckAsset}
        onDuplicateDeckAsset=${handleDuplicateDeckAsset}
        onDeleteDeckAsset=${handleDeleteDeckAsset}
        onDeleteUnusedAssets=${handleDeleteUnusedAssets}
        onReplaceDeckAssetWithFile=${handleReplaceDeckAssetWithFile}
        onUpdateMidiSettings=${handleUpdateMidiSettings}
        onUpdateMidiAsset=${handleUpdateMidiAsset}
        onBatchSwapAsset=${handleBatchSwapAsset}
        onSwapUsageAsset=${handleSwapSingleUsageAsset}
        onExportUsageVideo=${(assetId) => handleExportUsageVideo(assetId)}
        exportBusy=${exportState.active}
        onUpdateAssetGroup=${handleUpdateAssetGroup}
        onUpdateInlineClipText=${(clipId, nextText) => {
          commitClips((prev) =>
            prev.map((c) =>
              c.id === clipId && c.textStyle
                ? { ...c, textStyle: { ...c.textStyle, text: String(nextText) } }
                : c
            )
          );
        }}
        onDeleteClipById=${(clipId) => {
          commitClips((prev) => prev.filter((c) => c.id !== clipId));
          if (selectedClipId === clipId) setSelectedClipId(null);
        }}
        onJumpToClip=${(clip) => {
          if (!clip) return;
          setSelectedClipId(clip.id);
          setSelectedClipIds([clip.id]);
          setCurrentTime(clip.startTime);
        }}
        onPlayClipOnMain=${(clip) => {
          if (!clip) return;
          setSelectedClipId(clip.id);
          setSelectedClipIds([clip.id]);
          playRange(clip.startTime, clip.endTime, {
            soloGroupIds: null,
            label: deckMap[clip.assetId]?.name || clip.id,
            groupIds: clip.groupId ? [clip.groupId] : [],
          });
        }}
      />

      ${playerMode && html`
        <div className="fixed inset-0 z-[100090] bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center gap-4 p-6 text-center">
          <div className="text-[11px] font-bold tracking-[0.3em] text-rose-400">VERMILION STUDIO PLAYER</div>
          <div className="text-lg font-bold break-all">${audioData?.name || initialProjectZipName || 'プロジェクト'}</div>
          ${playerLoadError
            ? html`
              <div className="max-w-md rounded-xl border border-rose-500/60 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
                ${playerLoadError}
              </div>
              <div className="text-xs text-zinc-400">ページを再読み込みしてもう一度お試しください。</div>
            `
            : playerStarted
            ? html`
              <button
                type="button"
                onClick=${reopenPlayerScreen}
                className="px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold"
              >
                ▶ 再生画面を開く
              </button>
              ${loadState.active
                ? html`<div className="text-xs text-zinc-400">読み込みは続いています… ${Math.round((loadState.progress || 0) * 100)}%</div>`
                : html`<div className="text-xs text-zinc-500">読み込み完了</div>`}
            `
            : html`
              <div className="w-56 max-w-full">
                <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-rose-500 transition-all" style=${{ width: `${Math.round((loadState.progress || 0) * 100)}%` }}></div>
                </div>
                <div className="mt-2 text-xs text-zinc-400">${loadState.step || '読み込み中...'} ${Math.round((loadState.progress || 0) * 100)}%</div>
              </div>
              <div className="text-xs text-zinc-500">再生できるようになったら確認ダイアログが出ます</div>
            `}
        </div>
      `}

      ${playerMode && playerPromptOpen && html`
        <div className="fixed inset-0 z-[100096] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-zinc-700 p-5 text-zinc-100 shadow-2xl">
            <div className="text-base font-bold mb-1">再生しますか？</div>
            <div className="text-xs text-zinc-300 break-all mb-1">${audioData?.name || initialProjectZipName || ''}</div>
            <p className="text-xs text-zinc-400 leading-relaxed mb-4">
              読み込みは続いています。まだ届いていない素材は、届き次第表示されます。
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick=${startPlayerPlayback}
                className="flex-1 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold"
              >
                ▶ 再生する
              </button>
              <button
                type="button"
                onClick=${dismissPlayerPrompt}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-200 text-sm font-bold"
              >
                あとで
              </button>
            </div>
          </div>
        </div>
      `}

      ${fullscreenOpen && audioData && (() => {
        const fsDur = Math.max(0.1, audioData.duration || 0.1);
        const fsPct = Math.max(0, Math.min(100, (currentTime / fsDur) * 100));
        const isFromScenes = activeGroupPreview?.sourceTab === 'scenes';
        const canBrowserFs = typeof document !== 'undefined' && Boolean(document.documentElement?.requestFullscreen);

        const handleFsPlayToggle = () => {
          if (isPlaying) {
            stopAudioPlayback();
            return;
          }
          if (activeGroupPreview) {
            const outOfRange =
              currentTime < activeGroupPreview.start - 0.02 ||
              currentTime >= activeGroupPreview.end - 0.05;
            if (outOfRange) {
              playRange(activeGroupPreview.start, activeGroupPreview.end, {
                soloGroupIds: activeGroupPreview.isSolo
                  ? (activeGroupPreview.groupIds.length > 0 ? activeGroupPreview.groupIds : soloGroupIds)
                  : null,
                label: activeGroupPreview.label,
                groupIds: activeGroupPreview.groupIds,
                sourceTab: activeGroupPreview.sourceTab,
              });
              return;
            }
          }
          togglePlay();
        };

        const handleFsSeekTo = (targetSec) => {
          const clamped = Math.max(0, Math.min(fsDur - 0.02, Number(targetSec) || 0));
          if (isPlaying) {
            playFromTime(clamped);
          } else {
            setCurrentTime(clamped);
          }
        };

        const handleFsJumpHead = () => {
          const target = activeGroupPreview
            ? activeGroupPreview.start
            : loopRange
            ? loopRange.start
            : 0;
          handleFsSeekTo(target);
        };

        return html`
          <div
            ref=${fullscreenContainerRef}
            className="fixed inset-0 z-[100095] bg-black text-zinc-100 flex items-center justify-center select-none overflow-hidden"
          >
            <!-- Maximized 9:16 Stage Canvas (tap anywhere on canvas to toggle HUD visibility) -->
            <div
              onClick=${() => setFullscreenHudVisible((v) => !v)}
              className="w-full h-full flex items-center justify-center cursor-pointer"
            >
              <canvas
                ref=${fullscreenCanvasRef}
                width=${stageSize.width}
                height=${stageSize.height}
                className="max-w-full max-h-full object-contain block shadow-2xl"
                style=${{ aspectRatio: `${stageSize.width} / ${stageSize.height}` }}
              />
            </div>
            <${VideoLoadBanner}
              clips=${clips}
              deckMap=${deckMap}
              mutedLanes=${mutedLanes}
              soloLanes=${soloLanes}
              currentTime=${currentTime}
              onRetry=${ensureVideoFramesAndRefresh}
            />

            <!-- Subtle Re-show HUD hint when HUD is hidden -->
            ${!fullscreenHudVisible && html`
              <button
                type="button"
                onClick=${(e) => {
                  e.stopPropagation();
                  handleCloseFullscreen();
                }}
                className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 px-2.5 py-1 rounded-full bg-black/55 hover:bg-black/80 border border-white/20 text-[10px] font-bold text-white/80 backdrop-blur-sm"
                title="フルスクリーンを閉じる"
              >
                ✕ 閉じる
              </button>
            `}

            <!-- Top HUD Bar -->
            ${fullscreenHudVisible && html`
              <div
                onClick=${(e) => e.stopPropagation()}
                className="fixed top-0 inset-x-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-black/85 via-black/50 to-transparent flex items-center justify-between gap-2 pointer-events-auto"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className=${`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0 ${
                    soloGroupIds
                      ? 'bg-sky-500 text-zinc-950'
                      : activeGroupPreview
                      ? isFromScenes
                        ? 'bg-fuchsia-600 text-white'
                        : 'bg-violet-600 text-white'
                      : 'bg-rose-600 text-white'
                  }`}>
                    ${soloGroupIds
                      ? isFromScenes ? 'シーン単体(ソロ)' : 'グループ単体(ソロ)'
                      : activeGroupPreview
                      ? isFromScenes ? 'シーン確認' : '区間確認'
                      : playerMode ? 'プレイヤー' : 'フルスクリーン確認'}
                  </span>
                  <span className="text-xs font-mono text-zinc-200 truncate">
                    ${activeGroupPreview
                      ? `${activeGroupPreview.label} (${activeGroupPreview.start.toFixed(1)}s〜${activeGroupPreview.end.toFixed(1)}s)`
                      : audioData.name || 'PREVIEW'}
                  </span>
                  ${vocalCancelEnabled && html`
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/25 border border-cyan-400/70 text-cyan-200 text-[9px] font-bold whitespace-nowrap shrink-0">
                      🎤 ボーカルOFF
                    </span>
                  `}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  ${!playerMode && html`
                  <button
                    type="button"
                    onClick=${() => {
                      handleCloseFullscreen();
                      stopAudioPlayback();
                      setVocalModalOpen(true);
                    }}
                    className="px-2 py-1 rounded-lg bg-fuchsia-600/90 hover:bg-fuchsia-500 border border-fuchsia-400/70 text-[10px] font-bold text-white whitespace-nowrap flex items-center gap-1"
                    title="マイク録音・自動MIX・最初/最後の情報＆QRをつけて動画化"
                  >
                    <${Icons.Mic} className="w-3 h-3" />
                    <span>歌って動画</span>
                  </button>

                  <button
                    type="button"
                    onClick=${() => setShowSafeZone((v) => !v)}
                    className=${`px-2 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap flex items-center gap-1 ${
                      showSafeZone
                        ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                        : 'bg-black/60 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <${Icons.Frame} className="w-3 h-3" />
                    <span>SNS枠</span>
                  </button>
                  `}

                  ${canBrowserFs && html`
                    <button
                      type="button"
                      onClick=${handleToggleBrowserFullscreen}
                      className="px-2 py-1 rounded-lg bg-black/60 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-bold text-zinc-200 whitespace-nowrap flex items-center gap-1"
                      title="ブラウザの全画面表示を切替"
                    >
                      ${isBrowserFullscreen
                        ? html`<${Icons.Minimize2} className="w-3 h-3" />`
                        : html`<${Icons.Maximize2} className="w-3 h-3" />`}
                      <span className="hidden sm:inline">${isBrowserFullscreen ? '枠戻す' : '画面最大化'}</span>
                    </button>
                  `}

                  <button
                    type="button"
                    onClick=${handleCloseFullscreen}
                    className="px-2.5 py-1 rounded-lg bg-zinc-900/90 hover:bg-rose-600 border border-zinc-600 text-xs font-bold text-white whitespace-nowrap flex items-center gap-1"
                  >
                    <${Icons.X} className="w-3.5 h-3.5" />
                    <span>閉じる</span>
                  </button>
                </div>
              </div>
            `}

            <!-- Bottom HUD Controls -->
            ${fullscreenHudVisible && html`
              <div
                onClick=${(e) => e.stopPropagation()}
                className="fixed bottom-0 inset-x-0 px-3 pt-8 pb-[max(0.9rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 via-black/65 to-transparent pointer-events-auto"
              >
                <div className="max-w-xl mx-auto space-y-2.5">
                  <!-- Seek Bar & Timecode -->
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-200">
                      <span><${LiveTimeText} currentTime=${currentTime} />s</span>
                      <span className="text-[10px] text-zinc-400">画面タップでUI表示切替</span>
                      <span>${fsDur.toFixed(2)}s</span>
                    </div>
                    <div className="relative h-6 flex items-center">
                      ${activeGroupPreview && html`
                        <div
                          style=${{
                            left: `${(activeGroupPreview.start / fsDur) * 100}%`,
                            width: `${Math.max(1, ((activeGroupPreview.end - activeGroupPreview.start) / fsDur) * 100)}%`,
                          }}
                          className="absolute h-2 rounded-full bg-sky-400/45 pointer-events-none"
                        />
                      `}
                      <input
                        type="range"
                        min=${0}
                        max=${Number(fsDur.toFixed(3))}
                        step=${0.02}
                        value=${Math.min(fsDur, Math.max(0, currentTime))}
                        onChange=${(e) => handleFsSeekTo(Number(e.target.value))}
                        className="relative z-10 w-full accent-rose-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  <!-- Transport Buttons -->
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick=${handleFsJumpHead}
                        className="p-2 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200"
                        title="先頭（または区間先頭）へ戻る"
                      >
                        <${Icons.RotateCcw} className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick=${() => handleFsSeekTo(currentTime - 3)}
                        className="px-2 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono font-bold text-zinc-200"
                      >
                        -3s
                      </button>
                      <button
                        type="button"
                        onClick=${handleFsPlayToggle}
                        className="w-11 h-11 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 flex items-center justify-center text-white shadow-lg transition-transform"
                        title="再生 / 一時停止 (Space)"
                      >
                        ${isPlaying
                          ? html`<${Icons.Pause} className="w-5 h-5" />`
                          : html`<${Icons.Play} className="w-5 h-5 ml-0.5" />`}
                      </button>
                      <button
                        type="button"
                        onClick=${() => handleFsSeekTo(currentTime + 3)}
                        className="px-2 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono font-bold text-zinc-200"
                      >
                        +3s
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick=${() => setVocalCancelEnabled((v) => !v)}
                        className=${`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold flex items-center gap-1 whitespace-nowrap transition-colors ${
                          vocalCancelEnabled
                            ? 'bg-cyan-500/30 border-cyan-400 text-cyan-100 shadow'
                            : 'bg-zinc-900/90 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                        }`}
                        title="ボーカルキャンセル（カラオケ再生）ON/OFF (Vキー) — 再生中もリアルタイム切替可能"
                      >
                        ${vocalCancelEnabled
                          ? html`<${Icons.MicOff} className="w-3.5 h-3.5 text-cyan-300" />`
                          : html`<${Icons.Mic} className="w-3.5 h-3.5 text-zinc-400" />`}
                        <span>${vocalCancelEnabled ? 'ボーカルOFF中' : 'ボーカルOFF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick=${() => setLoopClipEnabled((v) => !v)}
                        className=${`px-2 py-1.5 rounded-lg border text-[10px] font-bold flex items-center gap-1 whitespace-nowrap ${
                          loopClipEnabled
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                            : 'bg-zinc-900/90 border-zinc-700 text-zinc-400'
                        }`}
                      >
                        <${Icons.Repeat} className="w-3.5 h-3.5" />
                        <span>ループ</span>
                      </button>

                      <select
                        value=${playbackRate}
                        onChange=${(e) => setPlaybackRate(Number(e.target.value))}
                        className="px-2 py-1.5 rounded-lg bg-zinc-900/90 border border-zinc-700 text-[11px] font-mono text-zinc-100"
                      >
                        <option value=${0.5}>0.5x</option>
                        <option value=${0.75}>0.75x</option>
                        <option value=${1}>1.0x</option>
                        <option value=${1.25}>1.25x</option>
                      </select>
                    </div>
                  </div>

                  <!-- Optional Group / Scene Solo vs Production Quick Switcher -->
                  ${activeGroupPreview && html`
                    <div className="flex items-center justify-center gap-2 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick=${() =>
                          playRange(activeGroupPreview.start, activeGroupPreview.end, {
                            soloGroupIds: activeGroupPreview.groupIds.length > 0 ? activeGroupPreview.groupIds : soloGroupIds,
                            label: activeGroupPreview.label,
                            groupIds: activeGroupPreview.groupIds,
                            sourceTab: activeGroupPreview.sourceTab,
                          })
                        }
                        className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] whitespace-nowrap"
                      >
                        ${isFromScenes ? '▶ シーンのみ再生' : '▶ グループのみ再生'}
                      </button>
                      <button
                        type="button"
                        onClick=${() =>
                          playRange(activeGroupPreview.start, activeGroupPreview.end, {
                            soloGroupIds: null,
                            label: activeGroupPreview.label,
                            groupIds: activeGroupPreview.groupIds,
                            sourceTab: activeGroupPreview.sourceTab,
                          })
                        }
                        className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] whitespace-nowrap"
                      >
                        ▶ 本番(全層)再生
                      </button>
                    </div>
                  `}
                </div>
              </div>
            `}
          </div>
        `;
      })()}

      <${VocalRecModal}
        guardPlaybackStart=${guardPlaybackStart}
        isOpen=${vocalModalOpen}
        onClose=${() => setVocalModalOpen(false)}
        audioData=${audioData}
        clips=${clips}
        deckMap=${deckMap}
        mutedLanes=${mutedLanes}
        soloLanes=${soloLanes}
        soloGroupIds=${soloGroupIds}
        bgConfig=${bgConfig}
        recordedVocal=${recordedVocal}
        setRecordedVocal=${setRecordedVocal}
        vocalMixConfig=${vocalMixConfig}
        setVocalMixConfig=${setVocalMixConfig}
        introOutroConfig=${introOutroConfig}
        setIntroOutroConfig=${setIntroOutroConfig}
        vocalTakesCount=${vocalTakes.length}
        vocalSections=${vocalSections}
        initialSectionTarget=${vocalSectionTarget}
        onClearInitialSectionTarget=${() => setVocalSectionTarget(null)}
        onAddToVocalScene=${handleAddRecordedVocalAsTake}
        onOpenProMix=${() => {
          setVocalModalOpen(false);
          setProMixModalOpen(true);
        }}
        exportState=${exportState}
        onCancelExport=${handleCancelExport}
        onShareExport=${handleShareExport}
        onExportSungVideo=${() =>
          handleExportVideo({
            aiDebugMode: false,
            overrideStartTime: 0,
            overrideEndTime: audioData?.duration || 0,
            fileNameSuffix: recordedVocal ? 'vocal_cover' : 'with_cards',
            customIntroOutro: introOutroConfig,
            customVocalTrack: recordedVocal,
            customVocalMix: vocalMixConfig,
            customBgmVocalCancel: Boolean(vocalMixConfig?.bgmVocalCancel),
            customBgmVolume: Number(vocalMixConfig?.bgmVolume ?? 1),
          })
        }
      />

      <${ProMixModal}
        guardPlaybackStart=${guardPlaybackStart}
        isOpen=${proMixModalOpen}
        onClose=${() => setProMixModalOpen(false)}
        audioData=${audioData}
        vocalTakes=${vocalTakes}
        setVocalTakes=${setVocalTakes}
        vocalSections=${vocalSections}
        setVocalSections=${setVocalSections}
        vocalMixConfig=${vocalMixConfig}
        setVocalMixConfig=${setVocalMixConfig}
        onOpenVocalRec=${() => {
          setProMixModalOpen(false);
          setVocalSectionTarget(null);
          setVocalModalOpen(true);
        }}
        onRecordSection=${(sec) => {
          setProMixModalOpen(false);
          setVocalSectionTarget(sec || null);
          setVocalModalOpen(true);
        }}
        onApplyCompMaster=${handleApplyCompMaster}
        onApplyJsonText=${handleApplyJsonText}
        onPlanAssetRequest=${handlePlanAssetRequest}
        onExecuteAssetRequest=${handleExecuteAssetRequest}
        vocalReview=${vocalReview}
        setVocalReview=${setVocalReview}
      />

      <${ProExportModal}
        isOpen=${proExportModalOpen}
        onClose=${() => setProExportModalOpen(false)}
        audioData=${audioData}
        currentTime=${currentTime}
        exportConfig=${exportConfig}
        setExportConfig=${setExportConfig}
        exportRange=${exportRange}
        setExportRange=${setExportRange}
        exportState=${exportState}
        onExportVideo=${handleExportVideo}
        onCancelExport=${handleCancelExport}
        onShareExport=${handleShareExport}
      />

      <${AnimatedImageExportModal}
        isOpen=${animExportModalState.open}
        onClose=${() => setAnimExportModalState({ open: false, presetScope: null })}
        audioData=${audioData}
        currentTime=${currentTime}
        selectedClip=${selectedClip}
        exportConfig=${exportConfig}
        setExportConfig=${setExportConfig}
        exportRange=${exportRange}
        setExportRange=${setExportRange}
        exportState=${exportState}
        onExportAnimatedImage=${handleExportAnimatedImage}
        onCancelExport=${handleCancelExport}
        onShareExport=${handleShareExport}
        presetScope=${animExportModalState.presetScope}
        onClearPresetScope=${() => setAnimExportModalState((s) => ({ ...s, presetScope: null }))}
      />

      ${exportPreviewModalOpen && exportState.url && exportState.file?.type?.startsWith('image/') && html`
        <div
          className="fixed inset-0 z-[100125] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick=${() => setExportPreviewModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-zinc-900 border border-fuchsia-500/50 rounded-2xl p-4 shadow-2xl space-y-3"
            onClick=${(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-fuchsia-200 truncate">
                  ${String(exportState.format || 'GIF').toUpperCase()} プレビュー確認
                </h3>
                <p className="text-[10px] font-mono text-zinc-400 truncate">
                  ${exportState.file?.name || ''} ${exportState.meta ? `| ${exportState.meta}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick=${() => setExportPreviewModalOpen(false)}
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold"
              >
                閉じる
              </button>
            </div>
            <div
              className="rounded-xl overflow-hidden border border-zinc-700 flex items-center justify-center max-h-[60vh] p-2"
              style=${{
                backgroundImage:
                  'linear-gradient(45deg, #27272a 25%, #18181b 25%), linear-gradient(-45deg, #27272a 25%, #18181b 25%), linear-gradient(45deg, #18181b 75%, #27272a 75%), linear-gradient(-45deg, #18181b 75%, #27272a 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
              }}
            >
              <img
                src=${exportState.url}
                alt=${exportState.file?.name || 'animated export'}
                className="max-h-[56vh] max-w-full object-contain rounded"
              />
            </div>
            <p className="text-[10px] text-zinc-400 leading-relaxed">
              iPhone Safariでは下の「共有」ボタン、または上の画像を長押しして「写真に追加」／「ファイルに保存」できます。
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick=${handleShareExport}
                className="py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <${Icons.Share2} className="w-3.5 h-3.5" />
                <span>共有シートで保存</span>
              </button>
              <a
                href=${exportState.url}
                download=${exportState.file?.name || 'vermilion_anim.gif'}
                className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <${Icons.Download} className="w-3.5 h-3.5" />
                <span>ファイル保存</span>
              </a>
            </div>
          </div>
        </div>
      `}

      ${remoteZipPrompt && html`
        <div className="fixed inset-0 z-[100120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-zinc-900 border border-rose-500/50 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-600/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0 text-lg">
                📦
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-zinc-100">このページのプロジェクトを読み込みますか？</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  固定ページに紐付けられたプロジェクトZIPが設定されています。読み込みを実行すると、音源・画像・タイムラインが復元されます。
                </p>
              </div>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-rose-300 font-mono break-all">
              ${remoteZipPrompt.name}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick=${() => setRemoteZipPrompt(null)}
                className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold"
              >
                あとで（キャンセル）
              </button>
              <button
                type="button"
                onClick=${() => handleLoadRemoteProjectZip(remoteZipPrompt.url, remoteZipPrompt.name)}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow"
              >
                プロジェクトを読み込む
              </button>
            </div>
          </div>
        </div>
      `}

      ${hubSamplesModal && html`
        <div className="fixed inset-0 z-[100120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[80vh] bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 pt-4 pb-3 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-600/20 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0 text-lg">
                ⭐
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-zinc-100">公式サンプル</h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  開いたサンプルの編集はこの端末に自動保存されます（ハブへは書き戻されません）
                </p>
              </div>
              <button
                type="button"
                onClick=${closeHub}
                className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs"
              >
                閉じる
              </button>
            </div>
            <div className="px-5 pb-5 overflow-y-auto">
              <${SampleSources} refresh=${openHubSamples} />
              ${hubSamplesModal.status === 'loading' && html`
                <${SampleMeter} key=${hubSamplesModal.request} ticket=${hubSamplesModal.ticket} retry=${openHubSamples} />
              `}
              ${hubSamplesModal.status === 'error' && html`
                <div className="space-y-3">
                  <div className="bg-rose-950/60 border border-rose-800 rounded-lg px-3 py-2.5">
                    <div className="text-xs font-bold text-rose-200">サンプル一覧を取得できませんでした</div>
                    <div className="text-[11px] text-rose-300/80 mt-1 break-all">${hubSamplesModal.message}</div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick=${() => { void openHubSamples(); }}
                      className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
                    >
                      再試行
                    </button>
                  </div>
                </div>
              `}
              ${hubSamplesModal.status === 'empty' && html`
                <div className="py-6 text-center space-y-2">
                  <div className="text-xs font-bold text-zinc-300">サンプルはまだ登録されていません</div>
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    ハブの管理画面でプロジェクトに「公式サンプルとして公開」の印を付けると、ここに並びます
                  </p>
                </div>
              `}
              ${hubSamplesModal.status === 'ready' && html`
                <div className="space-y-2">
                  ${hubSamplesModal.samples.map((sample) => html`
                    <button
                      type="button"
                      key=${sample.file}
                      onClick=${() => handlePickHubSample(sample)}
                      className="w-full text-left px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-amber-600/60 hover:bg-zinc-800/60 flex items-center gap-3"
                    >
                      <span className="text-base shrink-0">📦</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-bold text-zinc-100 truncate">${sample.title}</span>
                        <span className="block text-[10px] text-zinc-500 font-mono truncate">
                          ${sample.file}${formatSampleSize(sample.size) ? ` / ${formatSampleSize(sample.size)}` : ''}${formatSampleUpdated(sample.updated) ? ` / ${formatSampleUpdated(sample.updated)}` : ''}
                        </span>
                      </span>
                      <span className="text-[10px] text-amber-300 font-bold shrink-0">開く</span>
                    </button>
                  `)}
                </div>
              `}
            </div>
          </div>
        </div>
      `}

      ${splitOpenConfirm && html`
        <div className="fixed inset-0 z-[100120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[80vh] bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 pt-4 pb-3 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-600/20 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0 text-lg">
                🧩
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-zinc-100">分割ZIPをまとめて開く</h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  ${splitOpenConfirm.plan.projectName}（全${splitOpenConfirm.plan.of}パート中 ${splitOpenConfirm.plan.ordered.length}パート・合計 ${splitOpenConfirm.plan.totalDuration.toFixed(1)}秒）
                </p>
              </div>
              <button
                type="button"
                onClick=${() => setSplitOpenConfirm(null)}
                className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs"
              >
                閉じる
              </button>
            </div>
            <div className="px-5 pb-5 overflow-y-auto space-y-3">
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                選ばれたファイルはそろっていません。このまま開くと、今の編集内容は連結結果と置き換わります。
              </p>
              ${splitOpenConfirm.plan.missingRuns.length > 0 && html`
                <div className="bg-rose-950/60 border border-rose-800 rounded-lg px-3 py-2.5 space-y-1">
                  <div className="text-xs font-bold text-rose-200">パートが不足しています</div>
                  ${splitOpenConfirm.plan.missingRuns.map((r) => html`
                    <div className="text-[11px] text-rose-300/80">
                      ${r.parts.map((p) => `パート${p}`).join('・')}（元の ${r.start.toFixed(1)}–${r.end.toFixed(1)}秒）がありません。この時間帯は含まれません（連結は詰めて繋がります）
                    </div>
                  `)}
                </div>
              `}
              ${splitOpenConfirm.plan.problems.length > 0 && html`
                <div className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 space-y-1">
                  <div className="text-xs font-bold text-zinc-300">開かないファイル</div>
                  ${splitOpenConfirm.plan.problems.map((p) => html`
                    <div className="text-[11px] text-zinc-400 break-all">${p.fileName} — ${p.reason}</div>
                  `)}
                </div>
              `}
              ${splitOpenConfirm.plan.warnings.length > 0 && html`
                <div className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 space-y-1">
                  <div className="text-xs font-bold text-zinc-300">注意</div>
                  ${splitOpenConfirm.plan.warnings.map((w) => html`
                    <div className="text-[11px] text-zinc-400 break-all">${w.fileName} — ${w.reason}</div>
                  `)}
                </div>
              `}
              <div className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 space-y-1">
                <div className="text-xs font-bold text-zinc-300">開くパート</div>
                ${splitOpenConfirm.plan.ordered.map((d) => html`
                  <div className="text-[11px] text-zinc-400 font-mono break-all">
                    パート${d.part}: ${d.range.start.toFixed(1)}–${d.range.end.toFixed(1)}秒 — ${d.fileName}
                  </div>
                `)}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick=${() => setSplitOpenConfirm(null)}
                  className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
                >
                  中止
                </button>
                <button
                  type="button"
                  onClick=${() => {
                    const plan = splitOpenConfirm.plan;
                    setSplitOpenConfirm(null);
                    void runSplitOpen(plan);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
                >
                  ある分だけで開く
                </button>
              </div>
            </div>
          </div>
        </div>
      `}

      ${debugLogOpen && html`
        <div className="fixed inset-0 z-[100130] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="w-full max-w-lg max-h-[80vh] bg-zinc-900 border border-zinc-700 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-zinc-100">
                デバッグログ (${debugLogs.length}件) — v${APP_VERSION}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick=${() => {
                    const txt = debugLogs
                      .map((l) => `[${l.ts}] [${l.level.toUpperCase()}] ${l.message}${l.detail ? '\n  ' + l.detail : ''}`)
                      .join('\n');
                    navigator.clipboard?.writeText(txt || '(ログなし)');
                    setProjectNotice({ type: 'success', text: 'デバッグログをクリップボードにコピーしました' });
                  }}
                  className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold"
                >
                  コピー
                </button>
                <button
                  type="button"
                  onClick=${() => setDebugLogs([])}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]"
                >
                  クリア
                </button>
                <button
                  type="button"
                  onClick=${() => setDebugLogOpen(false)}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-semibold"
                >
                  閉じる
                </button>
              </div>
            </div>
            <div className="p-3 overflow-y-auto flex-1 space-y-1.5 font-mono text-[11px] bg-zinc-950">
              ${debugLogs.length === 0
                ? html`<div className="text-zinc-500 text-center py-6">ログはまだありません</div>`
                : debugLogs.map(
                    (l) => html`
                      <div
                        key=${l.id}
                        className=${`p-2 rounded border ${
                          l.level === 'error'
                            ? 'bg-rose-950/60 border-rose-800/60 text-rose-200'
                            : l.level === 'success'
                            ? 'bg-emerald-950/50 border-emerald-800/50 text-emerald-200'
                            : 'bg-zinc-900/80 border-zinc-800 text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-500">[${l.ts}]</span>
                          <span className="font-bold uppercase text-[10px]">${l.level}</span>
                        </div>
                        <div className="break-all mt-0.5">${l.message}</div>
                        ${l.detail && html`
                          <pre className="mt-1 text-[10px] text-zinc-400 whitespace-pre-wrap break-all">${l.detail}</pre>
                        `}
                      </div>
                    `
                  )}
            </div>
          </div>
        </div>
      `}

      <${RigAssemblyModal}
        isOpen=${rigModalOpen}
        onClose=${() => setRigModalOpen(false)}
        canUndo=${historyPast.length > 0}
        canRedo=${historyFuture.length > 0}
        onUndo=${handleUndo}
        onRedo=${handleRedo}
        audioData=${audioData}
        clips=${clips}
        deck=${deck}
        deckMap=${deckMap}
        bgConfig=${bgConfig}
        currentTime=${currentTime}
        onCommitClips=${(updater, opts = {}) => {
          if (opts.skipUndo) setClips(updater);
          else commitClips(updater);
        }}
        onCreateRigClip=${handleCreateRigClip}
        onExportRigPackZip=${handleExportRigPackZip}
        onImportRigPackZip=${handleImportRigPackZip}
        onImportPsdRig=${handleImportPsdRig}
        onExportPsdRig=${handleExportPsdRig}
        onAutoFitRigScale=${handleAutoFitRigScale}
        onSetRigChildrenNativeFit=${handleSetRigChildrenNativeFit}
        onSyncRigChildrenDuration=${handleSyncRigChildrenDuration}
        onDuplicateRigSet=${handleDuplicateRigSet}
      />

      <${SpecHistoryModal}
        isOpen=${specModalState.open}
        onClose=${() => setSpecModalState((s) => ({ ...s, open: false }))}
        initialTab=${specModalState.tab}
        isAutoPopup=${specModalState.isAutoPopup}
        audioData=${audioData}
        deck=${deck}
        clips=${clips}
        bpm=${bpm}
        beatOffset=${beatOffset}
      />

      ${(timingModalOpen || floatingPreviewOpen) && audioData && html`
        <${FloatingPreviewWindow}
          audioData=${audioData}
          clips=${clips}
          deckMap=${deckMap}
          mutedLanes=${mutedLanes}
          soloLanes=${soloLanes}
          soloGroupIds=${soloGroupIds}
          selectedClipId=${selectedClipId}
          bgConfig=${bgConfig}
          currentTime=${currentTime}
          isPlaying=${isPlaying}
          onTogglePlay=${togglePlay}
        />
      `}
      <${ExportProgressOverlay} exportState=${exportState} onCancel=${handleCancelExport} />
      ${stageResizeProgress && html`
        <div className="fixed inset-0 z-[100096] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-zinc-900 border border-zinc-700 p-4 space-y-3 shadow-2xl">
            <div className="text-sm font-bold text-zinc-100">ステージサイズを変更中...</div>
            <div className="text-[11px] text-zinc-400">
              クリップの座標を変換しています (${stageResizeProgress.done} / ${stageResizeProgress.total})
            </div>
            <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-fuchsia-500 transition-all"
                style=${{
                  width: `${stageResizeProgress.total > 0 ? Math.min(100, Math.round((stageResizeProgress.done / stageResizeProgress.total) * 100)) : 0}%`,
                }}
              ></div>
            </div>
            <button
              type="button"
              onClick=${() => { stageResizeAbortRef.current = true; }}
              className="w-full px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-xs font-bold text-zinc-200"
            >
              中断する（プロジェクトは元のまま）
            </button>
          </div>
        </div>
      `}
      <${DeleteGuardOverlay} />
    </div>
  `;
}

const mountTarget = document.getElementById('vermilion-studio-root') || document.getElementById('root');
if (mountTarget) {
  createRoot(mountTarget).render(
    html`<${VermilionStudio}
      isEmbed=${mountTarget.dataset.embed === '1'}
      initialProjectZipUrl=${mountTarget.dataset.projectZipUrl || ''}
      initialProjectZipName=${mountTarget.dataset.projectZipName || ''}
      initialProjectAutoLoad=${mountTarget.dataset.projectAutoload === '1'}
      initialLang=${mountTarget.dataset.initialLang || ''}
      playerMode=${mountTarget.dataset.player === '1'}
    />`
  );
}
