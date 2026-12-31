import JSZip from '/runtime/jszip.js';
import { extractPeaks, peakSamplesForDuration, audioBufferToWavBlob, createTextDeckItem, isTextCardItem, withTextCardCanvas, TEXT_CARD_WIDTH, TEXT_CARD_HEIGHT, createLightweightThumbUrl, createLazyAudioClipAsset, ensureAudioBlob, createVideoClipAsset, createLazyVideoClipAsset, createLazyMainAudioData, createSegmentedMainAudioData, buildAutoSegmentsFromFile, repairDegenerateMainSegments, ensureSegmentBytes, ensureSegmentBuffer, normalizeMainProvenance, normalizeComputedTextStyle } from './audio.js?ver=8.4.2';
import { registerCanvasSource, reusableSourceBlob, encodeCanvasPng } from './canvasGuard.js?ver=8.4.2';
import { normalizeEffectSets, normalizeEffectSetName, resolveEffectSet, effectTypeGuideText } from './effectSets.js?ver=8.4.2';
import { createMainSegment, getMainSegments, sniffAudioContainerHead } from './mainSegments.js?ver=8.4.2';
import { normalizeStills, collectStillAssetIds, pruneStillsToAssets, mergeStillsForPatch } from './stillsModel.js?ver=8.4.2';
import {
  normalizeReferences,
  normalizeReferenceMeta,
  normalizeReferenceExt,
  referenceExtFromFileName,
  serializeReferencesForProjectJson,
  referenceFilePath,
  referenceMimeForExt,
  referenceTextBytes,
  referenceEntrySize,
  planReferenceImport,
  REFERENCE_MAX_COUNT,
  REFERENCE_MAX_TEXT_BYTES,
  REFERENCE_MAX_IMAGE_BYTES,
  REFERENCE_MAX_TOTAL_BYTES,
} from './referencesModel.js?ver=8.4.2';
import { sliceClipsForRange, planAudioRangeSlice, sliceMp3SegmentBytes } from './projectRelay.js?ver=8.4.2';
import { buildProjectCatalog, reconcileCatalogIncluded, splitPartFileName, splitAssetPackFileName, diffPackFileName, sanitizeFileNameBase, projectSaveFileName, seedFileNameBaseFromFileName } from './projectSplit.js?ver=8.4.2';
import { createZipEntryStore, readZipEntryHead } from './zipEntries.js?ver=8.4.2';
import { APP_VERSION, AI_FULL_SPEC_TEXT, AI_ASSET_ADD_GUIDE_MD, AI_ASSET_ADD_GUIDE_SHORT_MD } from './releaseNotes.js?ver=8.4.2';
import { normalizeSwapMorph } from './assetMorph.js?ver=8.4.2';
import { DYE_MAX_COLORS, normalizeDye } from './partDye.js?ver=8.4.2';
import { FLEX_MAX_BONES, flexAltAssetIds, normalizeFlexBone, normalizeFlexShape, remapFlexAltAssets } from './flexBone.js?ver=8.4.2';
import { normalizePitchEdits } from './vocalSections.js?ver=8.4.2';
import { buildAiStateMark, isAiStateMark, formatAiStateMarkTextBlock } from './aiStateMark.js?ver=8.4.2';
import { normalizeAudioCacheDescriptor, AUDIO_CACHE_FILE_PATH } from './audioCache.js?ver=8.4.2';
import {
  createMidiMainAudioData,
  createMidiStageAsset,
  parseMidiSong,
  normalizeMidiSettings,
} from './midiMain.js?ver=8.4.2';
import {
  STAGE_WIDTH,
  STAGE_HEIGHT,
  getStageSize,
  normalizeStageSize,
  DEFAULT_STAGE_SIZE,
  EXPORT_FPS,
  LANE_COUNT,
  LANE_NAMES,
  TRANSITIONS,
  TEXT_ANIMATIONS,
  BLEND_MODES,
  getClipZIndex,
  normalizeZMode,
  SHAPE_TYPES,
  normalizeShapeStyle,
  normalizeFrameStyle,
  frameStyleHasEffect,
  normalizeBackdropBlur,
  backdropBlurHasEffect,
  normalizePosterizeFps,
  normalizeBeatMod,
  WIPE_TRANSITION_IDS,
  pickPixelFilters,
  isFrameColorValue,
  normalizeAssetSwaps,
  normalizeAutoBlink,
  normalizeAutoLipSync,
  normalizeRigLight,
  normalizeSpringFollow,
  normalizeAutoEyeSaccade,
  normalizeFilters,
  normalizeColorKeys,
  normalizeMask,
} from './renderer.js?ver=8.4.2';

const VALID_TRANSITIONS = new Set(TRANSITIONS.map((t) => t.id));
const VALID_TEXT_ANIMS = new Set(TEXT_ANIMATIONS.map((t) => t.id));
const VALID_BLEND_MODES = new Set(BLEND_MODES.map((b) => b.id));
// v7.0.33: expoOut / backOut / quartOut を追加。cubicOut は easeOut と同一関数
// （1-(1-t)^3）の別名として受理する（描画は renderer.js の applyEasing）。
const VALID_EASINGS = new Set(['linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'expoOut', 'backOut', 'quartOut', 'cubicOut']);
const EASING_ENUM_ORDER = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'expoOut', 'backOut', 'quartOut', 'cubicOut'];
const EASING_ENUM_BASE = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step'];

// v7.0.35: textStyle.style の全候補（inspector.js の選択肢・audio.js の描画分岐と
// 同じ8種）。ループ用ハンドオフの凡例で常時掲載するために使う。
const TEXT_STYLE_IDS = ['neon', 'banner', 'badge', 'outline', 'shadow', 'hollow', 'flat', 'extrude3d'];

// v7.0.35: キーフレーム時刻のクリップ長はみ出し判定の許容誤差（秒）。
// 浮動小数点の計算誤差（AI側の時刻計算で生じる 1e-9 秒級の超過）で偽の警告・
// クランプが出ないよう、超過がこの範囲内なら「はみ出しではない」として
// 警告もクランプもしない（値はそのまま保持する）。境界: 超過 > EPS のときだけ
// はみ出し扱い（警告＋ [0, clipSpan] へクランプ）。
const KF_TIME_EPSILON = 1e-6;
function isKfTimeOutOfRange(time, clipSpan) {
  return time < -KF_TIME_EPSILON || time > clipSpan + KF_TIME_EPSILON;
}
function clampKfTime(time, clipSpan) {
  const n = Number(time) || 0;
  if (n < -KF_TIME_EPSILON) return 0;
  if (n > clipSpan + KF_TIME_EPSILON) return clipSpan;
  return n;
}

function round4(num) {
  return Math.round((Number(num) || 0) * 10000) / 10000;
}

const VALID_AI_COMMANDS = new Set([
  'exportAiVideo',
  'exportFinalVideo',
  'exportGif',
  'exportApng',
  'exportWebp',
  'exportAnimatedImage',
  'downloadSampleZip',
  'saveProjectZip',
  'copyPrompt',
  'playPreview',
  'setRange',
  'setScope',
  'none',
]);

function normalizeCommandId(rawCmd) {
  const s = String(rawCmd || '').trim();
  if (s === 'exportVideo' || s === 'exportAi' || s === 'export') return 'exportAiVideo';
  if (s === 'gif' || s === 'exportGIF') return 'exportGif';
  if (s === 'apng' || s === 'exportAPNG') return 'exportApng';
  if (s === 'webp' || s === 'exportWebP' || s === 'exportWEBP') return 'exportWebp';
  if (s === 'saveZip' || s === 'saveProject') return 'saveProjectZip';
  if (s === 'sampleZip' || s === 'downloadSample') return 'downloadSampleZip';
  if (s === 'play' || s === 'preview') return 'playPreview';
  return VALID_AI_COMMANDS.has(s) ? s : 'none';
}

// v6.18.47: 関節カット（親パーツを子パーツの曲げ角の二等分線で切る）の正規化
function normalizeJointCut(jc) {
  if (!jc || typeof jc !== 'object' || !jc.childId) return null;
  const ov = Number(jc.overlap);
  return {
    enabled: jc.enabled !== false,
    childId: String(jc.childId),
    overlap: Number.isFinite(ov) ? Math.max(-20, Math.min(20, ov)) : 1.5,
    // v6.18.48: 切り口のぼかし幅px（0 = 硬い切り口）
    ...(Number(jc.feather) > 0 ? { feather: Math.min(24, Number(jc.feather)) } : {}),
    // v6.18.48: ジョイントキャップ。true/"auto" = 画像の腕の太さから自動、数値 = 半径px
    ...(jc.cap === true || jc.cap === 'auto'
      ? { cap: true }
      : Number(jc.cap) > 0
        ? { cap: Math.min(400, Number(jc.cap)) }
        : {}),
    ...(Number(jc.capScale) > 0 && Number(jc.capScale) !== 1 ? { capScale: Math.min(3, Number(jc.capScale)) } : {}),
  };
}

function extractAiComment(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const raw = obj.aiComment ?? obj.comment ?? obj.note;
  if (raw === undefined || raw === null) return '';
  return String(raw).trim().slice(0, 300);
}

// v7.0.35: グループパッチをメンバーへ適用する際、コメント系キー（extractAiComment
// が読む3別名）はクリップへ伝播させない。グループコメントの引き継ぎ先は
// historyEntry.groupComments であって各クリップの aiComment ではない（伝播は
// 共用関数 applyPartialClipPatch の副作用で、メンバーの個別メモを消していた）。
// コメント以外のキーが1つも残らない場合は null を返す（＝実変更なし）。
const GROUP_COMMENT_KEYS = ['aiComment', 'comment', 'note'];
function stripGroupCommentKeys(groupPatch) {
  if (!groupPatch || typeof groupPatch !== 'object') return null;
  const out = {};
  let hasRealKey = false;
  for (const [key, value] of Object.entries(groupPatch)) {
    if (GROUP_COMMENT_KEYS.includes(key)) continue;
    out[key] = value;
    hasRealKey = true;
  }
  return hasRealKey ? out : null;
}

export function normalizeAiEditHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object')
    .slice(-50)
    .map((item) => ({
      timestamp: String(item.timestamp || ''),
      source: String(item.source || ''),
      summary: String(item.summary || '').slice(0, 300),
      groupComments:
        item.groupComments && typeof item.groupComments === 'object' ? { ...item.groupComments } : {},
      clipComments: Array.isArray(item.clipComments)
        ? item.clipComments
            .filter((cc) => cc && typeof cc === 'object' && cc.comment)
            .slice(0, 40)
            .map((cc) => ({
              id: String(cc.id || ''),
              ...(cc.groupId ? { groupId: String(cc.groupId) } : {}),
              comment: String(cc.comment || '').slice(0, 240),
            }))
        : [],
      stats: item.stats && typeof item.stats === 'object' ? { ...item.stats } : {},
    }));
}

export function normalizeAiGuide(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = raw.title ? String(raw.title).trim() : '';
  const summary = raw.summary ? String(raw.summary).trim() : '';
  const nextStep = raw.nextStep ? String(raw.nextStep).trim() : '';
  const badge = raw.badge ? String(raw.badge).trim() : '';
  const action = normalizeCommandId(raw.action);
  const actionLabel = raw.actionLabel ? String(raw.actionLabel).trim() : '';

  const actions = [];
  if (Array.isArray(raw.actions)) {
    raw.actions.forEach((a) => {
      if (!a || typeof a !== 'object') return;
      const cmd = normalizeCommandId(a.cmd || a.action || a.type);
      if (cmd === 'none') return;
      const label = a.label || a.actionLabel ? String(a.label || a.actionLabel).trim() : '';
      const params = a.params && typeof a.params === 'object' ? { ...a.params } : {};
      actions.push({ cmd, label, params });
    });
  }
  if (actions.length === 0 && action !== 'none') {
    const params = raw.actionParams && typeof raw.actionParams === 'object' ? { ...raw.actionParams } : {};
    actions.push({ cmd: action, label: actionLabel, params });
  }

  if (!title && !summary && !nextStep && actions.length === 0) return null;
  return { badge, title, summary, nextStep, action, actionLabel, actions };
}

export function normalizeExportRequest(rawReq, maxDur = 600) {
  if (!rawReq || typeof rawReq !== 'object' || Array.isArray(rawReq)) return null;
  const safeMax = Math.max(0.1, Number(maxDur) || 600);
  const modeRaw = String(rawReq.mode || rawReq.format || '').toLowerCase();
  const mode =
    modeRaw === 'gif'
      ? 'gif'
      : modeRaw === 'apng'
      ? 'apng'
      : modeRaw === 'webp'
      ? 'webp'
      : modeRaw === 'normal' || modeRaw === 'video'
      ? 'normal'
      : 'ai-debug';
  const autoStart = rawReq.autoStart !== undefined ? Boolean(rawReq.autoStart) : true;

  let startTime = null;
  let endTime = null;
  if (rawReq.startTime !== undefined && rawReq.startTime !== null && !Number.isNaN(Number(rawReq.startTime))) {
    startTime = Math.max(0, Math.min(safeMax - 0.1, Number(rawReq.startTime)));
  }
  if (rawReq.endTime !== undefined && rawReq.endTime !== null && !Number.isNaN(Number(rawReq.endTime))) {
    const minEnd = startTime !== null ? startTime + 0.1 : 0.1;
    endTime = Math.max(minEnd, Math.min(safeMax, Number(rawReq.endTime)));
    if (startTime === null) startTime = 0;
  } else if (startTime !== null) {
    endTime = safeMax;
  }

  const groupIds = Array.isArray(rawReq.groupIds)
    ? Array.from(new Set(rawReq.groupIds.map((x) => String(x || '').trim()).filter(Boolean)))
    : [];
  const sceneGroupIds = Array.isArray(rawReq.sceneGroupIds)
    ? Array.from(new Set(rawReq.sceneGroupIds.map((x) => String(x || '').trim()).filter(Boolean)))
    : [];

  const qRaw = String(rawReq.quality || 'high').toLowerCase();
  const quality = ['ultra', 'high', 'medium', 'low'].includes(qRaw) ? qRaw : 'high';
  const fps =
    rawReq.fps !== undefined && !Number.isNaN(Number(rawReq.fps))
      ? Math.max(8, Math.min(60, Math.round(Number(rawReq.fps))))
      : null;
  const textOnly = rawReq.textOnly !== undefined ? Boolean(rawReq.textOnly) : null;
  const targetSizeMb =
    rawReq.targetSizeMb !== undefined && !Number.isNaN(Number(rawReq.targetSizeMb))
      ? Math.max(1, Math.min(4096, Number(rawReq.targetSizeMb)))
      : null;
  const resRaw = String(rawReq.resolution || '').toLowerCase();
  const resolution = ['auto', '720p', '540p', '480p', '360p', '270p', '180p'].includes(resRaw) ? resRaw : null;
  const gifColors =
    rawReq.gifColors !== undefined && !Number.isNaN(Number(rawReq.gifColors))
      ? Math.max(16, Math.min(256, Math.round(Number(rawReq.gifColors))))
      : null;
  const gifDither = rawReq.gifDither !== undefined ? Boolean(rawReq.gifDither) : null;
  const webpQuality =
    rawReq.webpQuality !== undefined && !Number.isNaN(Number(rawReq.webpQuality))
      ? Math.max(30, Math.min(100, Math.round(Number(rawReq.webpQuality))))
      : null;
  const loopCount =
    rawReq.loopCount !== undefined && !Number.isNaN(Number(rawReq.loopCount))
      ? Math.max(0, Math.min(65535, Math.round(Number(rawReq.loopCount))))
      : null;
  const transparentBg = rawReq.transparentBg !== undefined ? Boolean(rawReq.transparentBg) : null;
  const fileNameSuffix = rawReq.fileNameSuffix ? String(rawReq.fileNameSuffix).trim() : '';
  const openAiLoopModal =
    rawReq.openAiLoopModal !== undefined ? Boolean(rawReq.openAiLoopModal) : mode === 'ai-debug';

  return {
    autoStart,
    mode,
    startTime,
    endTime,
    groupIds,
    sceneGroupIds,
    quality,
    fps,
    textOnly,
    targetSizeMb,
    resolution,
    gifColors,
    gifDither,
    webpQuality,
    loopCount,
    transparentBg,
    fileNameSuffix,
    openAiLoopModal,
  };
}

// v7.0.34: textOnly（画像OFF）の状態を「黙って」引き継がないための表示専用警告。
// パッチが textOnly を指定しない場合にアプリ設定（AIループ画面の「文字特化」
// チェック）を引き継ぐ挙動は一切変えず、効いている場合だけ適用結果の警告へ
// 1件足して、AIにも人にも見えるようにする。
function pushTextOnlyStateWarning(warnings, exportRequest, currentExportConfig) {
  const reqTextOnly = exportRequest ? exportRequest.textOnly : null;
  const effectiveTextOnly =
    reqTextOnly !== null && reqTextOnly !== undefined
      ? Boolean(reqTextOnly)
      : Boolean(currentExportConfig?.aiTextOnly);
  if (!effectiveTextOnly) return;
  warnings.push(
    exportRequest
      ? '画像OFF（textOnly）で書き出されます: この確認用動画は背景・画像のない文字だけの映像になります'
      : '画像OFF（textOnly）設定がONです: このまま確認用動画を書き出すと、背景・画像のない文字だけの映像になります'
  );
}

export function normalizeAssetGroups(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.forEach((g, idx) => {
    if (!g || typeof g !== 'object') return;
    const id = String(g.id || `ag-${idx + 1}`).trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    const name = String(g.name || id).trim() || id;
    const rawIds = Array.isArray(g.assetIds) ? g.assetIds : [];
    const assetIds = Array.from(new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean)));
    out.push({ id, name, assetIds });
  });
  return out;
}

export function normalizeSceneGroups(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.forEach((g, idx) => {
    if (!g || typeof g !== 'object') return;
    const id = String(g.id || `sg-${idx + 1}`).trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    const name = String(g.name || id).trim() || id;
    const rawIds = Array.isArray(g.groupIds) ? g.groupIds : [];
    const groupIds = Array.from(new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean)));
    out.push({ id, name, groupIds });
  });
  return out;
}

function sanitizeFileSegment(str, fallback = 'item') {
  const cleaned = String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

// v6.18.7: 音源ファイルの中身（先頭バイト）から形式を判定する。
// 自動保存から復元した音源は名前に拡張子が無いことがあり、拡張子だけで判定すると
// AAC（.m4a）なのに「WAV扱い」になって保存のたびにAACへ再圧縮されていた（音質も少しずつ劣化）。
export async function sniffAudioContainer(blob) {
  try {
    // v7.0.28: the byte-level judgement lives in mainSegments'
    // sniffAudioContainerHead so the split planner's preparation
    // step (which reads entry heads without materializing blobs)
    // judges by exactly the same ruler as this blob form.
    const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    return sniffAudioContainerHead(b);
  } catch (_) {}
  return null;
}

function getExtensionFromName(filename, fallback = 'bin') {
  const match = String(filename || '').match(/\.([a-zA-Z0-9]+)$/);
  return match ? match[1].toLowerCase() : fallback;
}

function normalizeAudioKey(str) {
  return String(str || '')
    .split('/')
    .pop()
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[\s_\-]+/g, '');
}

// v8.1.12: 素材1点を保存用の PNG にする。文字素材はその場で描き、画像素材は
// canvasGuard.js が中身を確かめる（空なら元の画像から入れ直す）。直せなかった素材は
// lostImages に名前を足す。ZIP へ書く所と大きさを測る所は、必ず同じこの関数を通すこと。
async function deckItemToPngBlob(item, lostImages = null) {
  if (!item.canvas && isTextCardItem(item)) return withTextCardCanvas(item, canvasToPngBlob);
  const { blob, state } = await encodeCanvasPng(item);
  if (state === 'lost' && lostImages) {
    lostImages.push(item.name || item.id);
    emitCanvasGuardEvent({ type: 'lost-on-save', name: item.name || item.id });
  } else if (state === 'restored') {
    emitCanvasGuardEvent({ type: 'restored-on-save', name: item.name || item.id });
  }
  return blob;
}

// v8.1.12: 絵の中身の異常を app.js（セッション記録・警告）へ伝える
let canvasGuardEventSink = null;
export function setCanvasGuardEventSink(fn) {
  canvasGuardEventSink = typeof fn === 'function' ? fn : null;
}
function emitCanvasGuardEvent(event) {
  try {
    canvasGuardEventSink?.(event);
  } catch (_) {}
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('画像のPNG変換に失敗しました'));
    }, 'image/png');
  });
}

async function blobToDeckAsset(blob, { id, name, isText = false, textStyle = null }, maxDim = 1280) {
  // v8.1.12: 文字素材は textStyle から描けるので、同梱の PNG は開かずキャンバスも持たない
  if (isTextCardItem({ isText, textStyle })) return createTextDeckItem({ id, name, textStyle });
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  // v8.1.12: ImageBitmap は close() の後に寸法が 0 になる。v7.0.28 からは close() の後に
  // 読んでいたため __vsSourceDims が常に 0×0 になり、読み込みのたびに全画像を PNG へ
  // 変換して大きさを測っていた。必ず close() の前に控えること。
  const sourceDims = { width: bitmap.width, height: bitmap.height };
  await registerCanvasSource(canvas, blob, sourceDims.width, sourceDims.height);
  bitmap.close();

  return {
    id,
    name: name || id,
    isText: Boolean(isText),
    textStyle,
    canvas,
    sourceBlob: blob instanceof Blob ? blob : null,
    thumbUrl: createLightweightThumbUrl(canvas, 180),
    // v7.0.28: the source bitmap's dimensions, so a loader can tell
    // whether the canvas is an unmodified decode of the source
    // bytes (no downscale) — the condition for adopting the source
    // entry's recorded byte size as the asset's determined size.
    __vsSourceDims: sourceDims,
  };
}

/**
 * v7.0.28: attach the ZIP entry's recorded byte size to a freshly
 * decoded image asset. When the canvas is the entry bytes decoded
 * at full size (no downscale in blobToDeckAsset), the size the
 * archive already knows IS the asset's stored byte size for split
 * planning — determination adopts the hint verbatim instead of
 * re-encoding the canvas to measure it (see
 * ensureDeckAssetBytesDetermined). A downscaled canvas is a
 * different byte source, so no hint is attached and the item is
 * determined by the one-time ruler measurement instead.
 */
export function attachEntryBytesHint(item, entryBytes) {
  // v8.1.12: 文字素材はキャンバスを持たないが、保存で書く PNG の大きさの目安として
  // 元エントリの大きさを使える（使わないと読み込み時に全件描き起こして測ることになる）
  if (isTextCardItem(item)) {
    const bytes = Math.max(0, Math.round(Number(entryBytes) || 0));
    if (bytes > 0) item.__vsEntryBytes = { canvas: null, width: TEXT_CARD_WIDTH, height: TEXT_CARD_HEIGHT, bytes };
    return;
  }
  if (!item?.canvas || !item.__vsSourceDims) return;
  if (item.__vsSourceDims.width !== item.canvas.width || item.__vsSourceDims.height !== item.canvas.height) return;
  // v8.1.12: 保存で元のバイト列をそのまま書くのは PNG だけ。JPEG / WebP は PNG へ変換して
  // 書くので、元ファイルの大きさを見積もりに使わない
  if (!reusableSourceBlob(item.canvas)) return;
  const bytes = Math.max(0, Math.round(Number(entryBytes) || 0));
  if (bytes <= 0) return;
  item.__vsEntryBytes = { canvas: item.canvas, width: item.canvas.width, height: item.canvas.height, bytes };
}

function buildLlmGuideMarkdown() {
  return `# VERMILION STUDIO Project Archive (LLM Editing Guide)

このZIPアーカイブは **VERMILION STUDIO** の編集プロジェクト一式です。
\`project.json\` を編集して再びZIPにまとめるか、すでにアプリ上で同じ素材を読み込み済みの場合は **\`project.json\` 単体（または軽量差分パッチJSON）をそのまま読込／貼付** して即リロードできます。

## 音源フォーマット規約（軽量化 ＆ iPhone Safari 互換性）
- **推奨形式**: **\`MP3\`（128〜192kbps）** または **AAC-LC コーデックの \`M4A\`（\`mp4a.40.2\`, 128〜192kbps）** を使用してください。3分の楽曲でも約 3〜4.5MB に収まり、iPhone（Safari）を含む全環境で高速に読み込めます。
- **非推奨・禁止形式**:
  - **Opus 入りの \`.m4a\` / \`.ogg\` / \`.webm\` は使用しないでください**（iPhone Safari の Web Audio API でデコードエラーになります）。
  - **無圧縮 \`WAV\`（PCM）は容量が約8〜10倍に膨らむため、原則使わないでください**（元音源が Opus の場合でも WAV ではなく MP3 または AAC-LC の M4A へ変換してください）。

## 素材の種別（\`assets[]\`）— 画像／動画／音声／MIDI
素材は4種別あります。**このスタジオは静止画専用ではありません。動画クリップも使えます。**
- **画像**: \`mediaType: "image"\`（省略時も画像）。PNG / JPEG / WebP、透過PNG対応。クリップは \`transform\` / \`keyframes\` / \`filters\` 等で動かせます。
- **動画**: \`mediaType: "video"\`、\`isVideo: true\`、\`duration\`（素材の尺・秒）。**1クリップ最大10秒**です。**ファイルは H.264 の MP4（yuv420p）で作ってください**（MPEG-4 Part 2 = \`mp4v\` は iPhone で読めないことがあります）。再生は内部で抽出したフレーム列（**最大120フレーム**）から行われるため、**10秒を超える映像は、素材を分けるかクリップを複数に分割して並べてください**（例: 16秒の映像 = 10秒 + 6秒の2クリップ）。クリップ側の項目: \`videoLoopMode\`: \`"fit"\`（クリップ尺に伸縮＝スロー/倍速の見え方）| \`"loop"\`（繰り返し）| \`"hold"\`（実時間で進み末尾で静止）、\`videoTrimStart\` / \`videoTrimEnd\`（使う区間・秒。\`videoTrimDuration\` でも指定可）、\`videoSpeed\`（速度倍率。指定すると読み込み時に \`videoLoopMode: "fit"\` が自動適用され、\`endTime\` / \`videoTrimEnd\` が自動逆算されます。例: \`0.5\` でスロー、\`2.0\` で倍速）。
- **音声（SE）**: \`mediaType: "audio"\`。**最大3秒**。クリップ側で \`volume\`（\`0.0\`〜\`2.0\`）を指定し、再生・書き出し時にBGMへミックスされます（デッキ音声は読み込み時に先頭3.0秒でトリムされます）。
- **MIDI**: \`mediaType: "midi"\`。演奏画面（1920×1080）を描く MIDI ステージ素材です。詳細は「v8.0.0 MIDIメインとMIDIステージ」の項を見てください（メイン音源としての MIDI も使えます）。

## v6.0.0 親子リグ階層・差分画像切替・自動瞬き＆口パク
- 仮想親リグ（\`isRig: true, rigName\`）を置き、子クリップへ \`parentId\` を指定することで、グループ全体の移動/回転/拡大とパーツ個別の相対移動を分離制御できます。
- **座標の基準（v6.18.38 で明記）**: パーツの \`x\` / \`y\` は画像中心ではなく**ピボット（回転軸）の位置**です。ピボットは画像中心から \`(anchorX / 100 × 描画幅, anchorY / 100 × 描画高さ)\`（\`fitMode: "native"\` なら原寸ピクセル）。子パーツの原点は**親の \`x\` / \`y\`（親のピボット）**で、親の回転・拡大・反転・傾きが子に掛かります（親の \`anchorX/Y\` は子の原点に影響しません）。不透明度は親子で掛け算。\`rotation\` は正が時計回り。
- **自動瞬き・口パクのOFF（v6.18.37）**: \`enabled: false\` でも割り当てIDは保存されます。パッチで \`{ "autoLipSync": { "enabled": false } }\` だけ送れば止まり、割り当ては残ります。
- 1本のクリップ内で \`assetSwaps: [{ time, assetId }]\` による差分画像切替、\`autoBlink\` による自動瞬き、\`autoLipSync\` による音圧連動口パクが可能です。
- **v8.1.14 切り替えを変形でつなぐ（\`swapMorph\`）**: \`assetSwaps\` のあるクリップに \`"swapMorph": { "enabled": true, "duration": 0.25, "easing": "smooth" }\` を付けると、絵の切り替えがカットではなく、2枚の間を変形した途中の絵でつながります（2枚の対応は自動で求めるので、対応点の指定は不要）。\`duration\` は秒（0.03〜3）、\`easing\` は \`"smooth"\` | \`"linear"\`。動きは切替の \`time\` から始まり、\`duration\` 秒後に次の絵そのものになります。間隔が \`duration\` より短い連続した切替（正面→15°→30°）は1つの動きにまとまり、最初の \`time\` から \`duration\` 秒で最後の絵に着きます。
  - 切替ごとの任意項目: \`"morph": 0\`（この切替だけカット。カメラが切り替わる瞬間などに使う）、\`"morph": 0.4\`（この切替だけ別の秒数）、\`"morphTo": 0.5\`（前の絵との途中 50% で止める。0.01〜1。省略時 1）。
  - **顔の向きは頭のパーツだけに付ける**: 目・まぶた・口・頬など、\`parentId\` でその頭につながる子パーツの \`assetSwaps\` は、頭の進み具合と形の変化に自動で合わせて動きます。子には \`swapMorph\` を付けず、頭と同じ \`time\` にその向きの絵への切替を置いてください（従来の打ち方のまま）。合わせたくない子には \`"swapMorph": { "follow": false }\`。
  - 対象は画像だけです（動画・文字・図形・MIDI はカットのまま）。自動瞬き・自動口パクが絵を決めている間は、そのクリップ自身の変形は働きません。
- **しなるボーン (\`flexBone\`, v8.4.0)**: 画像クリップに \`"flexBone": { "points": [{ "x": 0, "y": 45 }, { "x": 0, "y": 0 }, { "x": 0, "y": -45 }], "keys": [{ "time": 0, "bends": [-10, -20] }, { "time": 0.8, "bends": [10, 20] }], "lag": { "amount": 1, "sec": 0.18, "bounce": 0.3 } }\` を付けると、1枚の絵が根元から先へなめらかに曲がります（尻尾・耳・髪の束・リボン向け）。パーツを分ける必要はありません。
  - \`points\`: 骨の点。先頭が根元、最後が先（2〜11点）。絵の中心を 0 とした % で、\`anchorX\` / \`anchorY\` と同じ単位（左端 -50・右端 50・上 -50・下 50）。絵の真ん中を通るように置き、根元の点は回転軸（\`anchorX/Y\`）と同じ場所にします。曲がった尻尾は、その形に沿って置いてください。
  - \`bends\`: 骨1本ずつの曲がり（度。\`points\` の数 − 1 個）。骨の根元側から先側までに何度曲がるかで、先の向きは合計になります。プラスは時計回り。根元は動きません。1本 ±40 くらいまでが自然です。きつすぎる曲がりは自動で抑えられます。\`stretch\`: 長さの倍率（0.5〜1.6、省略時 1）。
  - \`keys\`: 曲がりのキー \`[{ "time", "bends", "stretch"?, "easing"? }]\`。\`time\` はクリップ先頭からの秒、\`easing\` の省略時は \`"easeInOut"\`。位置や回転の \`keyframes\` とは別の列です。\`keys\` があると、上の \`bends\` / \`stretch\` は使われません。
  - \`lag\`: 先が遅れてついてくる動き。\`amount\` 強さ 0〜3、\`sec\` 先の遅れ 0.03〜1 秒、\`bounce\` はずみ 0〜1。自分と親の \`keyframes\`・\`keys\` の動きから計算し、音量は使いません。揺らしたいパーツは、\`rotation\` のキーフレームに \`lag\` を足すだけでもしなります。\`springFollow\` とは一緒に使わないでください（二重に揺れます）。
  - \`assetSwaps\`・\`swapMorph\`・\`dye\`・\`colorKeys\`・\`filters\`・影と一緒に使えます。子パーツは付いている場所ごと動きます。動画・文字・図形・MIDI・親リグには効きません。親リグの \`poses[].transforms[パーツID]\` に \`"flex": { "bends": [...] }\` を入れると、ポーズの打刻で曲がりのキーも入ります。
  - \`alt\`（v8.4.1）: 曲がりに合わせて別の絵を出す設定（最大4つ）。例: 垂れた耳が起き上がったら立った耳の絵にする \`"alt": [{ "assetId": "ear_up", "bones": 2, "below": -60, "blend": 30, "points": [{ "x": 0, "y": 46 }, { "x": 0, "y": -46 }], "anchorX": 0, "anchorY": 46 }]\`。曲がりの合計（\`bones\` があれば根元からその本数ぶん。キーと \`lag\` を足した値）が \`below\` 以下、または \`above\` 以上のとき、その絵になります。\`blend\`（度・省略時 0）は入れ替わりの幅で、0 はその場で切り替え、30 くらいで2枚の形を寄せながらなめらかに変わります。\`points\` / \`anchorX\` / \`anchorY\` は別の絵の %（根元が先頭。\`anchorX/Y\` をクリップの回転軸に重ねます）。\`rest\` は「元の絵をこれだけ曲げると別の絵の素の形になる」曲がり（別の絵の骨ごと・度）で、省略すると自動で合わせます。大きさは元の絵と同じ倍率です。時刻ではなく曲がりで決まるので、ポーズの打刻だけで絵も変わります。
  - パッチ: 項目ごとのマージ。\`points\` / \`bends\` / \`keys\` / \`alt\` は**配列の全置換**（骨の数を変えるときは \`keys\` も書き直す）。\`"flexBone": null\` で除去。
- **この色に染める (\`dye\`, v8.2.0)**: 画像クリップに \`"dye": { "enabled": true, "colors": [{ "from": "#3a63b4", "to": "#c8324a" }] }\` を付けると、元の絵の \`from\` に近い色（その影・つやを含む）だけが \`to\` の色になります。明るさの差（陰影・つや・線）は残ります。白・灰・黒の布も、明るい色・暗い色・無彩色へ染められます。同じ素材を使うクリップごとに別の色を指定できます。
  - \`from\`: 元の絵の布の**明るい地の色**（影の色ではなく）を実際の画素から取って書きます。\`to\`: 染める色。\`"keep"\` と書くと、その色は染めずに残します（近い色を取り合うときの目印）。\`range\`: 0〜100（既定 50。似た色をどこまで含めるか。100 で絵の全体）。\`strength\`: 0〜100（既定 100）。\`colors\` は最大6件。
  - 1つの布で色みが大きく変わる所（裾のぼかし等）が染め残ったら、その色を \`from\` にした行を同じ \`to\` で足します（明るさの基準は最初の行に揃います）。生成りの布と肌のように元の色がほとんど同じ物は見分けられないので、別パーツに分けてください。
  - \`assetSwaps\` の絵すべてに同じ設定が掛かります。\`colorKeys\`（指定色の透明化）は元の絵の色で判定してから染めます。\`filters\`・\`mask\`・\`swapMorph\` はその後に掛かります。キーフレームでの変化はありません。動画・文字・図形・MIDI には効きません。
  - パッチ: \`enabled\` は単独で変えられます。\`colors\` は**配列の全置換**。\`"dye": null\` で除去。
- **v6.15.0 / v6.16.1 擬似ライト影**: 親リグに \`rigLight: { enabled, angle, distance, opacity, blur, color, blendMode }\`（\`angle\`: 光が来る方向 0=上・90=右・180=下・270=左、\`blendMode\`: \`"normal"\` | \`"multiply"\` 乗算アニメ塗り風）、子パーツに \`castShadow: true\`（影を落とす）・\`receiveShadow: false\`（影を受けない・省略時true）・\`shadowGroup: "hair"\`（同じグループ名のパーツ同士では影をスキップ）を指定できます。
- **v6.17.0 リグ単位の表示優先度**: 親リグに \`rigZOrder: true\` を付けると、そのリグと同じレーンの子孫パーツは「親リグの \`zIndex\`（Zキーフレーム・\`zMode\` で時間変化可）」の位置にひとまとまりで描かれ、リグ内では各パーツ自身の \`zIndex\` 順（相対順）で並びます。複数キャラの前後入れ替えは、各親リグの \`keyframes[].zIndex\` を \`zMode: "step"\` で打つだけで行えます（パーツのZは書き換え不要）。別レーンの子（頭に追従するテロップ等）と、\`rigZOrder\` の無いリグは従来どおり自分の \`zIndex\` で全体と並びます。
- **v6.18.2 音源名の変更**: \`audio.name\` はスタジオで後から変更でき、変更前の名前は \`audio.previousNames\`（配列）に残ります。差分パッチの \`audio.name\` は現在の名前・元のファイル名・\`previousNames\` のどれかと一致すれば適用できます。
- **v6.20.27 音源の区間連結**: メイン音源は複数ファイルの連結（区間列）にできます。\`audio.files\` に \`[{ "file": "assets/…", "name": "…", "duration": 秒 }]\` を順序どおりに並べ、\`audio.file\` は先頭区間、\`audio.duration\` は全区間の合計にします。\`files\` が無い従来形式は1区間の連結として扱われます。再生・書き出しは区間ごとにデコードされます。長尺のMP3は読み込み時にフレーム境界で自動分割されます（目標約150秒/区間）。\`files\` の各要素は互いに別のファイルを指すこと。全区間が同じファイルを指す記述は、全体ファイルとして読み直されフレーム境界で区間化し直されます（v7.0.4〜）。単一ファイル由来と証明できる区間列は、再生・書き出しとも全体を1回デコードします（v7.0.5〜、境界の音切れ対策。v7.0.6〜はプレビュー系も同じ）。複数の独立ファイルを連結した区間列は区間ごとにデコードされます。
- **v6.20.30 プロジェクトの区間切り出しと連結（リレー共同制作）**: プロジェクトは時間範囲で切り出して別のプロジェクトとして渡し、受け取った側が続きを作って末尾へ連結できます。切り出し（保存メニュー「区間を切り出して保存…」）は範囲 [開始, 終了) だけを含む通常のプロジェクトZIPで、単体で開けます。範囲内のクリップは開始=0 になるよう時刻がずれ、**境界を跨ぐクリップは境界で切られ（トリム）**、キーフレームと \`assetSwaps\` は時刻をずらしたうえで範囲外が落ち、境界時点の見た目は評価したキーフレームを先頭に置いて保たれます。収録素材は収録クリップと静止画（\`stills\`）が参照するものだけです（静止画は時間に紐付かないため切り出し後もそのまま残り、参照素材も一緒に収録されます）。メイン音源は範囲分だけになり、MP3 はフレーム境界でバイト切り出しされ、それ以外の形式の部分区間はデコードして PCM (WAV) で切り出されます。連結（読込メニュー「続きを連結する…」）は相手側プロジェクトのクリップと静止画（\`stills\`）を末尾へ追加し（クリップは現在尺の分だけ時刻がずれます）、メイン音源は \`audio.files[]\` の後ろへ相手側の区間を繋ぎます。**素材・クリップ・グループ・静止画等のIDが既存と衝突した場合は相手側のIDが振り直され**（\`-r2\` 等）、\`assetId\` / \`groupId\` / \`parentId\` / \`assetSwaps\` / 表情・ポーズ等の参照はすべて整合的に書き換わります（参照の宙吊りは作られません）。
- **v6.20.31 サーバーZIPのストリーミング展開（ダウンロード兼インストール）**: サーバー上のプロジェクトZIPは、受信しながらエントリ単位で展開して IndexedDB へ直接書き込む方式で読み込まれます。ZIP の形式や project.json の書き方に変更はなく、通常のZIP（ローカルヘッダーに CRC とサイズがあるもの）はそのまま対象になります。データディスクリプタ方式など一部のZIPは従来の全受信方式で読み込まれます（どちらでも開けます）。
- **v6.20.32 モーダルプレビューの区間デコード**: プロMIXのBGM試聴とボーカル録音モーダル（録音時のBGM・範囲試聴・MIXプレビュー）も、区間形式のメイン音源ではプレビュー範囲に重なる区間だけをデコードします。プロジェクトの形式や project.json の書き方に変更はありません。
- **v6.20.33 ヘッダーのホバー表示**: 上部ヘッダーはロゴと「メニュー」ハンドルだけの細いバーが常駐し、ボタン群はバーの下に重なるオーバーレイに表示されます。センチネルバッジ（「記録中: …」）は状態が変わったときだけ一時表示されます。プロジェクトの形式や project.json の書き方に変更はありません。
- **v6.20.34 再生時のクラッシュ修正と再生ログ**: ヘッダーのホバー表示・センチネルバッジの挙動は v6.20.33 のままです。セッション記録には再生が押された時点で「[再生] 再生開始要求」の行が残り、[再生] の行は読み込み完了後も記録され続けます。プロジェクトの形式や project.json の書き方に変更はありません。
- **v6.20.35 読み込み中の再生ガード**: 読み込み・復元が「安定」するまでの間は再生を開始できません（再生ボタン・キーボード・範囲プレビュー・各モーダルの試聴など全入口共通）。塞がれた試行はセッション記録に「[再生] 読込中のため再生を保留」と残ります。読み込み・復元に失敗した場合は何も適用されていないため、塞ぎは即解除されます。プロジェクトの形式や project.json の書き方に変更はありません。
- **v6.20.36 静止画（サムネイル／壁紙）作成ビュー**: プロジェクトJSONのトップレベルに \`stills: [{ "id": "still-…", "name": "…", "width": 1280, "height": 720, "background": { "type": "color" | "gradient" | "image", "color": "#18181b", "color2": "#3f3f46", "angle": 90, "assetId": null }, "layers": [...] }]\` を定義可能。レイヤーは配列の先頭が最背面で、各レイヤーは \`{ "id", "type": "image" | "frame" | "text" | "shape", "x", "y", "width", "height", "rotation", "opacity", "visible" }\`（x/y はキャンバス中心座標・実ピクセル、rotation は度で時計回りが正）を持ちます。image は \`assetId\` と \`fit: "contain" | "cover" | "stretch"\`、frame（コマ枠）は \`borderWidth\` \`borderColor\` \`fillColor\`（null可）と、中に cover で切り抜く \`childAssetId\` \`childScale\` \`childPanX\` \`childPanY\`、text は \`text\` \`font: "sans" | "serif" | "rounded" | "mono"\` \`fontSize\` \`fontWeight\` \`color\` \`align\` \`lineHeight\` \`strokeWidth\` \`strokeColor\` と、任意の \`wrap\` / \`autoFit\`（v7.0.19〜、後述）を持ちます。shape は \`shape: "rect" | "ellipse"\` \`fillColor\`（null可） \`borderWidth\` \`borderColor\` を持ちます。差分パッチJSONのトップレベルに \`stills\` を置くと配列全体が置き換わります（\`stillsMode: "merge"\` を付けると既存を保持して新規分だけ追加、v7.0.19〜。後述）。タイムラインとは無関係の静的データで、書き出し（PNG/JPEG）はスタジオのサムネイル作成ビューからのみ行えます。
- **v6.20.39 リファレンス（プロジェクト同梱ドキュメント）**: 楽曲情報・歌詞メモ・登場キャラクターのリファレンスシートなどの資料をプロジェクトに同梱できます。project.json のトップレベルに \`references: [{ "id": "ref-…", "name": "キャラシート", "kind": "text" | "image", "file": "references/01_キャラシート.md" }]\` を持ち、実ファイルはZIP内の \`references/\` フォルダに格納します（バイナリをJSONへ埋め込まない）。対応形式はテキスト（\`.md\` / \`.txt\`）と画像（\`.png\` / \`.jpg\` / \`.webp\` / \`.gif\`）で、上限は50件・テキスト1件256KB・画像1件8MB・全体32MBです。差分パッチJSONのトップレベルに \`references\` を置くと配列全体が置き換わります。パッチではテキスト項目に \`text\` で本文を直接入れられますが、**画像の実ファイルはJSONに載せられないため、パッチZIPに \`references/\` へ実ファイルを同梱し \`file\` で指してください**（貼り付けJSONだけでは画像を追加できません。既存項目と同 id で \`file\` のみの指定なら内容は保持されます）。プロジェクトを新規に作る場合は、project.json の \`references\` と \`references/\` の実ファイルをセットでZIPに含めてください。区間切り出し・続きの連結でもリファレンスはそのまま引き継がれます（連結時のID衝突は他のIDと同じく \`-r2\` 等で振り直し）。
- **v7.0.0 プロジェクト形式の互換（メジャーバージョン上げ）**: v7.0.0 は採番のみの変更で、プロジェクト形式や project.json の書き方に変更はありません。静止画（\`stills\`、v6.20.36〜）・リファレンス（\`references\`、v6.20.39〜）・メイン音源の区間形式（\`audio.files\`、v6.20.27〜）は、それぞれの対応版より前のスタジオでは読み書きできません。後方互換の実測監査（2026-12-15）では、旧版でこれらを含むプロジェクトを開くこと自体は対象の全バージョン・全要素で読み込み例外なく可能でしたが、対応前の版では静止画・リファレンスは無警告で無視され、保存し直すと失われます。区間形式の音源は v6.20.26 以前で開いて保存し直すと、先頭区間だけが残るのに尺（\`audio.duration\`）は総尺のまま固定され、尺表示と実体が食い違う形で壊れます（現行版で開き直しても不整合は残ります。v5.2.9 では先頭区間に切り詰められますが、尺と実体は整合します）。この形式で作られたプロジェクトの読み書きは v7 系以降を前提とし、旧版で開いて保存し直さないでください。
- **v7.0.1 リファレンスの上限適用とAI向け同梱**: リファレンスの上限（50件・テキスト1件256KB・画像1件8MB・全体32MB）は、プロジェクトZIP／パッチZIPの読み込みと続きの連結の時点で適用されます。読み込みではZIP目録の宣言サイズで展開前に判定し、超過分は警告付きで落とします（プロジェクト自体は開けます）。連結で切り捨てた件数は通知に出ます。AIループ用プロンプトとAIサンプルZIP（README＋\`references/\` 実ファイル＋\`patch_sample.json\` の \`references\`）にも同梱資料が載ります。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.12 使用箇所ごとの単独差し替え**: アセット管理の「タイムライン上の使用箇所」では、各行からその1箇所（クリップ1件）の \`assetId\` だけを別素材へ差し替えられます（バリエーション作成用）。差分パッチで同じことをする場合は、対象クリップ1件の \`clips[].assetId\` だけを変更してください。クリップ内の \`assetSwaps\` は対象外です。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.13 文字・図形クリップの差し替え**: 文字・図形クリップは \`textStyle\` / \`shapeStyle\` がクリップ側に複製され描画はクリップ側が優先されるため、スタジオ内の差し替え（一括・単独とも）では複製も差し替え先へ同期します。差分パッチで文字クリップの素材を替える場合は、\`assetId\` とあわせて \`textStyle\`（文字素材へ替える場合）も変更し、画像・動画・音声へ替える場合は \`textStyle\` / \`shapeStyle\` を取り除いてください。
- **v7.0.15 アセット管理モーダルの監査修正**: v7.0.14の単体確認画像メモ化が早期リターンの後ろにあり、モーダルを閉じるとReactのフック数変化で落ちる不具合を修正（メモ化を前へ移動、キャンバスをキーにし単体確認タブ表示時のみ変換）。診断の例外がモーダル操作を壊さないよう保護。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.15 画像の縮小描画の改善**: renderer.js の画像クリップ描画（drawDownscaledImageSmooth）は、デバイスpx換算の縮小倍率が1.05を超える場合にその描画だけ imageSmoothingQuality='high' を適用し、2倍を超える場合は共有スクラッチキャンバスで半分ずつ段階的に縮小（最大4段）してから描きます。動画コマ・テキスト・図形と拡大表示は対象外です。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.16 段階縮小のキャッシュ化と操作記録**: 段階縮小の結果は素材×段数バケットごとにキャッシュされ、同じ素材・同じ表示サイズでは2フレーム目以降は最終描画だけになります（画質はv7.0.15のまま）。主要モーダルとフルスクリーン確認の開閉、再生中のステージタップはセッション記録へ「[操作]」行として残ります。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.17 段階縮小キャッシュのメモリ上限**: v7.0.16のキャッシュ上限は4M画素（約16MiB分）で、素材への参照は弱参照、書き出しの結合直前に全解放されます。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.18 書き出し音声の窓分割**: 高速方式（WebCodecs）の書き出しで、全尺ミックスのPCM見込みが256MiBを超える場合は、音声を出力タイムラインの90秒ごとの窓に分けてミックス・エンコードします（ピークメモリ対策。短いプロジェクトは従来どおり一括）。プロジェクトの形式や project.json の書き方に変更はありません。互換リアルタイム方式は従来どおり全尺を一括で描画します。
- **v7.0.19 静止画テキストの自動折り返し・自動縮小と、パッチの stills マージ**: text レイヤーに任意フラグ \`wrap\`（レイヤー幅で自動折り返し）と \`autoFit\`（幅・高さに収まるまでフォントを自動縮小、下限8px）を追加しました。どちらも未指定（既存データ）では従来描画と一致します。差分パッチJSONでは、トップレベルに \`stillsMode: "merge"\` を付けると \`stills\` が全置換ではなく追加専用になります（既存の静止画を保持し、IDが重ならないものだけを末尾へ追加。同IDは既存優先でスキップされ、警告が出ます）。手作りの静止画があるプロジェクトへ静止画入りのパッチを再適用するときは merge を使ってください。未指定・\`"replace"\` は従来どおり全置換です。
- **v7.0.14 アセット管理の診断・操作記録**: アセット管理の操作（開く・選択・使用箇所再生・差し替え等）と使用箇所プレビューの診断（素材キャンバスの中身・クリップの解決先・ステージへの描画結果）がセッション記録（センチネル）に残ります。プレビュー再生の再描画は約30fpsへ間引かれ、単体確認画像の変換は素材ごとに1回だけになりました。プロジェクトの形式や project.json の書き方に変更はありません。
- **v7.0.22 AI共有用の分割保存・全体カタログ・要求JSON**: 大きなプロジェクトは保存メニュー「AI共有用に分割して保存…」で目標サイズ（初期値40MB）以下に分割できます。時間区切りの各パートは単体のプロジェクトZIP（ファイル名 \`{ベース名}_part{n}of{N}_{開始秒}-{終了秒}s.zip\`、project.json に \`splitInfo\` でパート番号・元の名前・範囲を記録）で、全パートを順に「続きを連結する…」で戻すと元に戻ります。v8.1.5 からは読込メニュー「分割ZIPをまとめて開く」で全パートをまとめて選ぶだけで、本体が照合（同一セット判定は catalog の全体情報で行い、ファイル名には依存しません）・整列・連結まで行って1プロジェクトとして開けます。パートが欠けている・別プロジェクトのパートが混ざっている場合は、黙って開かず内容を表示して利用者に選ばせます（欠けた時間帯は連結時に詰めて繋がり、その旨が表示されます）。素材区切りは種別ごと／サイズ詰めの素材パックZIP（\`{ベース名}_assets-{種別}_part{n}of{N}.zip\`、素材パック取り込みで読めます）。すべての分割物の ZIP ルートには \`catalog.json\`（全体カタログ: \`{ "format": "vermilion-studio-catalog", "version": "1.0.0", "projectName", "generatedBy": "VERMILION STUDIO vX.Y.Z", "split": { "mode": "time"|"assets"|"diff", "part": n, "of": N, "range"?: {"start","end"}, "kind"?: "video"|"audio"|"image"|"mixed" }, "audio": { "name", "duration", "segments", "size" } | null, "assets": [{ "id", "name", "kind": "video"|"image"|"audio", "size": バイト数（不明は0）, "included": bool, "missing"?: true }], "clips": { "total", "timeRange": {"start","end"}|null, "groups": [{ "id", "name", "clipCount" }] }, "stills": { "count" } }\`（\`included\` はこのZIPに実体が入っているか。収録予定でも実体が無ければ \`included:false\`＋\`missing:true\`））が入り、各素材の収録／未収録が分かります。受け取った AI はまず catalog.json を読んでください。追加で欲しい素材や使用箇所の確認動画が要る場合は、要求JSON \`{ "format": "vermilion-studio-asset-request", "version": "1.0.0", "baseName"?: "…", "pack"?: { "assetIds": ["素材ID"], "ranges"?: [{ "start": 秒, "end": 秒 }] }, "usageVideos"?: { "assetIds": ["素材ID"] } }\` をユーザーへ渡し、スタジオのAIループ画面に読み込ませてください（コードフェンス・前置き文付きのままでも検出されます）（実行計画が表示され、ユーザーが実行を押したときだけ、差分パック \`{ベース名}_diff.zip\` と使用箇所動画 \`{素材名}_使用箇所.mp4\` が生成されます）。

- **v7.0.29 書き出し音声のAACキャッシュ（派生データ）**: 全尺の通常書き出しで実際にエンコードしたAACフレーム列を、プロジェクトの派生データとして保持できます。project.json のトップレベルに \`audioCache\` 記述子（失効キー・フレーム数・総サンプル数・生成日時など）を持ち、実体はZIP内の \`cache/export-audio.aac\`（ADTSストリーム）です。次回の書き出しで失効キー（メイン音源・音素材はバイト内容のCRC-32、クリップは全量直列化で同一性を取る。確率的な要約は使わない）が完全に一致するときだけ、音声のデコード→ミックス→エンコードを丸ごと省略して多重化だけを行います。**キャッシュは再生成可能な派生データであり、プロジェクトの内容ではありません**： \`audioCache\` と \`cache/\` は編集対象ではなく、差分パックにも含めないでください（パッチ適用後はキー照合で自動的に失効します）。削除しても書き出しが通常経路に戻るだけで、プロジェクトは無傷です。分割パート・区間切り出しのZIPには付きません。
- **v8.0.0 MIDIメインとMIDIステージ（形式バージョン 3.0.0）**: メイン音源に MIDI を使えます。\`audio.kind: "midi"\` のとき \`audio.file\` は .mid を指し、\`audio.midi\` にパート設定 \`{ "groups": [{ "volume": 0〜1.5, "muted": bool } × 8], "ahead": 秒 }\` が入ります。音は読み込み側が PCM に焼く（ベイク）派生データで、プロジェクトには保存されません。新素材種別 \`assets[].mediaType: "midi"\`（実体は .mid）は演奏画面（1920×1080）を描く「MIDIステージ」素材で、\`isMainMidi: true\` のものはメイン音源のミラー（実体は \`audio.file\` 共有、設定は \`audio.midi\` が正）、独立素材は \`midiSettings\` と任意の \`midiBg: "night" | "none"\` を持ちます。そのクリップには \`isMidiStage: true\` と任意の \`midiStageOffset\`（曲時刻のずらし秒）を付け、描画曲時刻は「絶対時刻 − startTime + midiStageOffset」です。パート番号は 0=トランペット、1=鍵盤、2=ベース、3=弦・合唱、4=笛・シンセ、5=ギター、6=鐘・ティンパニ、7=ドラム。MIDI素材のバイト列は貼り付けJSONでは追加できないため、新規追加はパッチZIPでのみ可能です。旧版（〜v7.0.40）は MIDIメインのプロジェクトを開けません（読み込み失敗）。音源ファイルメインのプロジェクトは従来どおりです。
- **v8.1.8 保存ファイル名のベース（fileNameBase）**: project.json のトップレベルに任意項目 \`fileNameBase: "neko-jelly"\` を書くと、保存ファイル名がすべてこのベースで始まります（通常保存 \`{ベース}_{YYYYMMDD_HHMM}.zip\`、project.json 単体 \`{ベース}_{YYYYMMDD_HHMM}.json\`、グループ分割保存も同じ形、AI共有用の時間分割パートは \`{ベース}_part{n}of{N}_{開始秒}-{終了秒}s.zip\`）。未設定・空なら従来どおり \`vermilion_project_{日時}.zip\` / \`vermilion_modular_{日時}.zip\` で、項目自体も保存されません。使えない文字（パス区切り・\`<>:"/\\|?*\`・制御文字）は除去／空白は \`_\` に変換され、64文字で切られます（日本語はそのまま使えます）。差分パッチJSONのトップレベル \`fileNameBase\` で文字列上書き・\`null\`（または空文字）で除去できます。**プロジェクトを新規に作るAIは、内容が分かるベース名を最初から入れてください**（例: 曲名や作品名）。v8.1.7 以前の版で開くと無視され、保存し直すと消えます。

## 多言語(I18n)対応 (v5.2.2)
- 翻訳へのフィードバック先Discord: \`https://discord.gg/2wjQ6resQf\`
- スタジオUIは日本語(\`ja\`)・英語(\`en\`)・中国語(\`zh\`)・韓国語(\`ko\`)に対応しています。JSON内のクリップID・グループID・歌詞本文は言語切替の影響を受けません。

## アーカイブ構成
- \`project.json\`: タイムライン・クリップ・テキストテロップ・キーフレーム・フィルター・ステージ設定を定義するJSON
- \`assets/\`: 音源ファイルおよびデッキに登録された全画像/テキストカードファイル（透過PNG対応）
- \`references/\`: リファレンス（同梱ドキュメント）の実ファイル。project.json の \`references[].file\` から参照される（無い場合もある）
- \`cache/\`: 書き出し音声のAACキャッシュ実体（\`export-audio.aac\`、ADTS）。再生成可能な派生データで、素材ではない（無い場合もある）
- \`LLM_GUIDE.md\`: 本仕様書

## \`project.json\` の編集ルール
1. **時間単位（秒）**:
   - \`startTime\`, \`endTime\` は楽曲先頭からの絶対秒数です。
   - \`timing.secondsPerBeat\`（= \`60 / bpm\`）と \`timing.beatOffset\` を基準にするとビートにぴったり合った配置（音ハメ）ができます。
   - \`timing.beatOffset\` は**最初の小節の頭（1拍目）の秒数**です。小節線は \`beatOffset + secondsPerBar × n\`、n拍目は \`beatOffset + secondsPerBeat × n\`（n は負でも可）。拍は合っていても小節の頭でない値にすると、小節線が2拍ずれて見えます。
   - 保存時、\`x\` / \`y\`（キーフレーム含む）は整数ピクセル、\`time\`・\`scale\`・\`rotation\` は小数4桁に丸められます。
   - \`keyframes[].time\` は **クリップの \`startTime\` からの相対秒数** です（\`0\` 〜 \`endTime - startTime\`）。
2. **座標系（ステージ中央原点）**:
   - ステージサイズはプロジェクトごとに変わります（既定は \`720 x 1280\`＝9:16 縦型）。実際の寸法はこのハンドオフの \`stage\` [幅, 高さ] と project.json の \`stage.width\` / \`stage.height\` が正です。座標はステージサイズに対する中心原点の論理座標で、書き出し解像度はその上に乗る倍率にすぎません。
   - \`transform.x\`: \`0\` が中央、左がマイナス（\`-(幅/2)\`〜）、右がプラス（〜\`+(幅/2)\`）。
   - \`transform.y\`: \`0\` が中央、上がマイナス（\`-(高さ/2)\`〜）、下がプラス（〜\`+(高さ/2)\`）。
   - ステージサイズはパッチの \`stage: { "width": W, "height": H }\` でも変更できます（サイズだけが変わり、クリップの座標は変換されません。座標ごと拡縮したい場合はアプリ側のステージサイズ変更を使ってください）。
   - \`transform.scale\`: \`1.0\` が標準サイズ。\`flipX\` / \`flipY\` は真偽値（\`true\`/\`false\`）で反転指定。
3. **テキスト／テロップクリップの追加・編集**:
   - クリップに \`textStyle\` オブジェクトを持たせると、画像を差し替えなくても任意の歌詞・テロップをリアルタイム描画・アニメーションできます。
   - \`textStyle\`: \`{ "text": "サビ突入！", "color": "#ffffff", "accentColor": "#f43f5e", "style": "neon", "font": "sans", "fontSize": 88, "vertical": false }\`
   - \`textAnim\`: \`"none"\` | \`"typewriter"\` | \`"popChars"\` | \`"wave"\` | \`"bounce"\` | \`"blink"\` | \`"karaoke"\` | \`"trackingIn"\`
   - \`textAnim: "popChars"\` は1文字ずつ弾んで登場する文字単位アニメーションです（速さは \`animSpeed\`）。
   - **テキストのハードシャドウ (v8.1.6)**: \`textStyle\` に \`shadowOffsetX\` / \`shadowOffsetY\`（\`-256\`〜\`256\`px）と \`shadowColor\`（\`#rrggbb\` / \`rgba()\`、省略時 \`rgba(0,0,0,0.55)\`）を指定すると、ぼかしなしのオフセット影が文字の背後に付きます（影はクリップの変形に追従します）。両オフセットが \`0\` のときは保存時に項目ごと落ちます。画像・動画クリップの影は \`frameStyle\` の \`shadowOffsetX/Y\` + \`shadowBlur: 0\` で同じ表現ができます。
   - **エフェクトセット (v8.1.7)**: テキスト・画像・動画クリップ共通の見た目指定です。クリップ直下に \`effectSet: "名前"\` と書くだけで、名前付きの順序付きエフェクト列が適用されます（\`textStyle\` の中ではありません。フォント・色・サイズは従来どおり \`textStyle\`）。組み込みは「パチンコフォント化」「太フチ字幕」「網点レトロ」「ステッカー化」「ゼリー化」。プロジェクト独自のセットは \`project.json\` トップレベル \`effectSets: { "名前": [ { "type": "...", ... }, ... ] }\` で定義でき、同名ならプロジェクト定義が組み込みに勝ちます。未知の名前は警告が出てセットなしで描画され、未知の \`type\` とクリップ種別に合わない \`type\` は警告が出てその1つだけ飛ばされます。パッチではクリップの \`effectSet\` を文字列で上書き・\`null\` で除去でき、トップレベル \`effectSets\` は名前単位で上書き・\`null\` で削除できます。利用者は上部メニューの「エフェクト制作」画面でも同じ形式のセットを手で作って登録できます（v8.1.9）。
   - **順序の意味**: 画像・動画では列の順に現在の絵へ適用します（例: \`[grayscale, outline]\` は灰色化した絵へ縁取りし、\`[outline, grayscale]\` は縁取りの色まで灰色化します。\`wave\` を縁取りより前に置けば波打った輪郭へ縁取りが付き、後に置けば縁取りごと波打ちます）。テキストでは \`letterSpacing\` / \`weightBoost\` が組版と字形を決め、\`halftone\` は塗りの中だけに入り、影→二重縁取り→縁取り→塗りの順で合成されます（同じ型が複数あれば後のものが勝ちます）。セットが無いクリップは従来の固定フィルター経路のままで、絵も保存も変わりません。セットに書かれた型は従来項目（\`filters\` / \`frameStyle\` の影 / \`textStyle\` の字間・縁取り・影）より優先され、二重には適用されません。
   - **エフェクト型レジストリ**: ${effectTypeGuideText()}。変形はクリップローカル時刻の決定的関数で、プレビューと書き出しで一致します。
   - **組み込みレシピ（コピーして改変可）**: 「パチンコフォント化」= \`[letterSpacing -4, weightBoost 60, halftone scale 7, outline width 32 #000000, outline2 width 8 #ffffff, shadow dx 10 dy 12 #000000]\`（ポスター文字はこれに \`style: "flat"\`・大きめ \`fontSize\`・クリップ \`rotation\` ±2度）。「ステッカー化」= \`[outline width 16 #ffffff, outline2 width 5 #111827, shadow dx 10 dy 12 rgba(0,0,0,0.45)]\`（切り抜き画像向け）。「ゼリー化」= \`[jellyWobble amplitude 14 frequency 1.6, wave amplitude 5 wavelength 90 speed 1.2, outline width 10 #ffffff, outline2 width 4 #111827, shadow dx 8 dy 10 rgba(0,0,0,0.45)]\`（ゼリー状に揺れる切り抜き向け）。自作例: トップレベルに \`"effectSets": { "蛍光ポスター": [ { "type": "weightBoost", "amount": 80 }, { "type": "outline", "width": 24, "color": "#000000" }, { "type": "shadow", "dx": 12, "dy": 12, "color": "#000000" } ] }\` と定義し、クリップに \`"effectSet": "蛍光ポスター"\` と書きます。v8.1.6 以前の版で開くと \`effectSet\` / \`effectSets\` は無視され、保存し直すと消えます。
4. **レーン（描画レイヤー順）**:
   - \`0\`: \`L1 BASE\`（最背面・背景向け）
   - \`1\`: \`L2 MID\`（中景・メインキャラ向け）
   - \`2\`: \`L3 OVER\`（前景・カットイン・テロップ向け）
   - \`3\`: \`L4 FX\`（最前面・エフェクト/フラッシュ向け）
5. **指定可能な列挙値**:
   - \`transitionIn\`: \`"cut"\` | \`"fade"\` | \`"zoomIn"\` | \`"zoomOut"\` | \`"slideUp"\` | \`"slideDown"\` | \`"slideLeft"\` | \`"slideRight"\` | \`"spinIn"\` | \`"flash"\` | \`"shake"\` | \`"glitch"\` | \`"wipeDiagonal"\`（斜めワイプ, v8.1.6） | \`"irisCircle"\`（円形アイリス, v8.1.6） | \`"wipeDots"\`（ドットワイプ, v8.1.6）
   - \`blendMode\`: \`"source-over"\` | \`"screen"\` | \`"lighter"\` | \`"multiply"\` | \`"overlay"\` | \`"difference"\`
   - \`keyframes[].easing\`: \`"linear"\` | \`"easeIn"\` | \`"easeOut"\` | \`"easeInOut"\` | \`"step"\`（到達で切替） | \`"expoOut"\`（指数・勢いよく入って止まる） | \`"backOut"\`（終端で行き過ぎて戻る） | \`"quartOut"\`（4次・easeOutより強い） | \`"cubicOut"\`（easeOut と同一の別名。通常は easeOut を使う）
6. **指定色の透明化（最大5セット・KFリニア補間）**:
   - クリップおよび各キーフレームに \`colorKeys\` 配列（最大5件）を設定できます。
   - 各要素: \`{ "id": "ck-1", "enabled": true, "color": "#00ff00", "tolerance": 20, "strength": 100 }\`
   - キーフレーム間では色（RGB）・誤差（\`tolerance\`: 0〜100）・透明化強度（\`strength\`: 0〜100）がリニア補間されます。
7. **AIループ調整用の軽量差分パッチJSON（推奨・トークン大幅削減）**:
   - フルの \`project.json\` を毎回全文出力する代わりに、変更したい箇所だけを以下の形式で出力すれば、アプリの「AIループ」画面からコピペまたは \`.json\` 読込で即座に反映できます。
   \`\`\`json
   {
     "format": "vermilion-studio-patch",
     "audio": { "name": "音源名", "duration": 225.9735 },
     "groups": {
       "grp-line-35": { "startTime": 172.08, "endTime": 174.35 },
       "grp-line-36": { "shift": -0.15 }
     },
     "clips": [
       { "id": "lyr-45-zh", "textStyle": { "text": "你若回头" } }
     ],
     "deleteClipIds": []
   }
   \`\`\`
   - \`groups\`: グループID配下の全クリップ（例: \`-zh\` / \`-ruby\` / \`-jp\`）の \`startTime\` / \`endTime\` や相対 \`shift\`（秒）を一括更新します。
   - \`clips\`: 個別クリップIDに対して指定フィールドのみ部分マージ更新します。
8. **v2.10.0 新表現（シアー変形・図形/パターン・グリッチ＆RGB色収差）**:
   - **シアー変形**: \`transform\` および \`keyframes[]\` に \`skewX\` / \`skewY\`（\`-75\`〜\`+75\`度）を指定可能（KF補間対応）。
   - **プロシージャル図形・パターンクリップ (\`shapeStyle\`)**: 画像なしでCanvas直描き可能。\`shapeStyle\`: \`{ "type": "stripe" | "checker" | "halftone" | "burst" | "hudFrame" | "waveform" | "rect" | "circle" | "triangle", "color": "#f43f5e", "accentColor": "#38bdf8", "strokeWidth": 6, "fillOpacity": 0.85, "speed": 1, "density": 8, "width": 720, "height": 1280 }\`
   - **枠線＋ドロップシャドウ (\`frameStyle\`, v8.0.1)**: 画像・動画・MIDIステージのクリップにだけ付けられる任意項目。\`frameStyle\`: \`{ "borderWidth": 0〜64, "borderColor": "#ffffff", "borderRadius": 0〜128, "shadowBlur": 0〜128, "shadowOffsetX": -256〜256, "shadowOffsetY": -256〜256, "shadowColor": "rgba(0,0,0,0.45)" }\`（色は \`#rrggbb\` / \`rgba()\`）。描画順は「影 → 本体（borderRadius で角丸クリップ）→ 枠線」で、変形・回転・opacity・transition・blendMode に追従します。全項目が既定（枠0・影なし・角丸0）のクリップでは保存時に項目ごと落ちます。テキスト・図形クリップに付けると警告して無視されます。差分パッチではキー単位マージ、\`frameStyle: null\` で除去できます。v8.0.0 以前の版で開くと無視され、保存し直すと消えます。
   - **グリッチ＆RGB色収差**: \`filters\`（および \`keyframes[].filters\`）に \`rgbSplit\`（\`0\`〜\`30\`px）と \`glitch\`（\`0\`〜\`100\`%）を追加。
   - **ピクセル処理フィルター (v8.1.3)**: \`filters\`（および \`keyframes[].filters\`、KF補間対応）に \`grayscale\`（\`0\`〜\`100\`%）・\`sepia\`（\`0\`〜\`100\`%）・\`invert\`（\`0\`〜\`100\`%）・\`temperature\`（色温度 \` -100\`〜\`+100\`、+で暖色）・\`vignette\`（周辺減光 \`0\`〜\`100\`%）・\`pixelate\`（モザイクのブロック \`0\`〜\`40\`px）・\`glow\`（発光 \`0\`〜\`100\`%）・\`posterize\`（階調数 \`2\`〜\`16\`、\`0\` で無効）・\`grain\`（フィルムグレイン \`0\`〜\`100\`%、フレーム番号シードの決定的ノイズ）を追加。全てピクセル処理で実現するため iPhone Safari でも効き、プレビューと書き出しで同じ絵になります。既定値の項目は保存時に落ちます。既存の \`blur\` も、ctx.filter が効かない環境では同じピクセル処理経路で描かれます。
   - **すりガラス (背景ぼかし, \`backdropBlur\`, v8.1.3)**: クリップに付けられる任意項目 \`{ "px": 0〜40, "tint": 0〜100 }\`。その時点でフレームに描かれている下層を px だけぼかし、クリップ形状（frameStyle の角丸に追従）で切り取って戻し、乳白ティント（tint%）を重ねてから本体を描きます。全クリップ種別（画像・動画・MIDIステージ・テキスト・図形）に付けられます。\`px\` が 0 のときは保存時に項目ごと落ちます。差分パッチではキー単位マージ、\`backdropBlur: null\` で除去できます。v8.1.2 以前の版で開くと無視され、保存し直すと消えます。
   - **コマ落とし (\`posterizeFps\`, v8.1.6)**: クリップの任意項目（数値 \`1\`〜\`60\`、例: \`8\` / \`12\` / \`15\` / \`24\`）。設定すると、そのクリップの KF 補間（transform / opacity / filters）と \`transitionIn\` の進行が \`floor(t × fps) / fps\` の階段状に評価され、コマ落とし（ポスタリゼーション・タイム）の動きになります。プレビューと書き出しで同じ絵になります。未設定のときは保存時に項目ごと落ちます。差分パッチでは数値で上書き、\`posterizeFps: null\` で除去できます。v8.1.5 以前の版で開くと無視され、保存し直すと消えます。
   - **拍連動モディファイア (\`beatMod\`, v8.1.6)**: クリップの任意項目 \`{ "type": "bounce" | "pulse" | "spin", "amount": 数値, "perBeat": 1〜16（省略時1） }\`。プロジェクトの \`bpm\` / \`beatOffset\` の拍グリッドに同期して transform を揺らします。\`bounce\`: 拍ごとに縦へ跳ねる（\`amount\` は px、\`0\`〜\`400\`、省略時 \`24\`）。\`pulse\`: 拍ごとに拡縮が膨らんで戻る（\`amount\` は %、\`0\`〜\`200\`、省略時 \`20\`）。\`spin\`: 拍ごとに回転が累積する（\`amount\` は 度/拍、\`-720\`〜\`720\`、省略時 \`90\`。クリップ開始からの経過拍数で累積）。すべて決定的で、プレビューと書き出しで一致します。未設定・\`type\` 不正のときは保存時に項目ごと落ちます。差分パッチではキー単位マージ、\`beatMod: null\` で除去できます。v8.1.5 以前の版で開くと無視され、保存し直すと消えます。
   - **幾何学ワイプ (v8.1.6)**: \`transitionIn\` に \`"wipeDiagonal"\`（左上から右下への斜めワイプ）・\`"irisCircle"\`（中心から広がる円形アイリス）・\`"wipeDots"\`（ハーフトーンのドットが育って開く）を追加。進行は \`transitionDuration\` とイージングに従い、クリップの変形・マスクに追従します。プレビューと書き出しで同じ絵になります。
   - **音圧連動拡張**: \`audioReactive\` に \`glitch\`（\`0\`〜\`1\`）と \`shake\`（\`0\`〜\`1\`）を追加。
9. **v3.0.0 新機能（動画/SE音声クリップ＆既存クリップ素材一括入れ替え）**:
   - **ショート動画クリップ（最大10秒）**: 詳細は冒頭の「素材の種別（\`assets[]\`）」の動画の項を見てください。\`assets[]\` に \`mediaType: "video"\` として格納し、クリップ側で \`videoLoopMode\` / \`videoTrimStart\` / \`videoTrimEnd\` / \`videoSpeed\` を指定します。
   - **ショートSE・音声クリップ（最大3秒）**: \`assets[]\` に \`mediaType: "audio"\` として格納。クリップ側で \`volume\`（\`0.0\`〜\`2.0\`）を指定し、再生・動画書き出し時にBGMへリアルタイムミックスされます。
   - **プロMIX（歌みたMIX）の区間補正（v6.18.45〜）**: トップレベルに \`vocalSections: [{ "id": "vsec-…", "pitchSemitones": 0, "pitchCents": -12, "gainDb": 0, "offsetMs": 0 }]\` を書くと、区間ごとのピッチ（半音・セント）・音量・タイミング・ミュート・採用テイク（\`selectedTakeId\`）を変更できます。値は絶対値で、区間全体に一定でかかります。区間の中の一部だけを直すときは \`pitchEdits: [{ "start": 12.3, "end": 12.85, "cents": -35, "rampMs": 40 }]\`（区間全体の補正に足すセント・配列ごと置き換え）。耳で決めてほしい所はトップレベルの \`vocalReview: [{ "start", "end", "reason", "candidates": [0, -30, -60] }]\` で確認画面に出せます。区間IDと音程の分析結果は、プロMIX「🎼 音階分析」→「AIに渡す文章をコピー」で受け取れます。
   - **素材の一括差し替え**: 差分パッチJSONの \`clips[].assetId\` 変更や、スタジオ内「パッド」タブの「一括差し替え（例: 猫→犬）」機能で、配置済みクリップのタイミング・KF・エフェクトを維持したまま別素材へ一括置換できます。
10. **v3.2.0 新表現（フラット文字・立体押し出し3D文字・部分サイズ強弱・単色シルエット化）**:
   - **テキスト新スタイル**: \`textStyle.style\` に \`"flat"\`（影・縁取りなしの完全フラット単色）と \`"extrude3d"\`（\`accentColor\` を側面色とした立体押し出し3D文字・厚み \`extrudeDepth\`: \`2\`〜\`28\`px）を追加。\`fontSize\` 上限を \`220\`px に拡張。
   - **1フレーズ内の部分サイズ強弱**: \`textStyle.text\` 内に \`{倍率:文字}\` 記法（例: \`"太陽系{0.55:の}"\`, \`"{1.3:5W1H}{0.6:だぜ！}"\`, 倍率 \`0.25\`〜\`2.5\`）を記述すると横書き・縦書き両方で文字ごとにサイズ強弱を描画。
   - **単色シルエット化フィルター**: \`filters\`（および \`keyframes[].filters\`）に \`silhouetteColor\`（\`#rrggbb\`）と \`silhouetteStrength\`（\`0\`〜\`100\`%）を追加。透過PNG・動画・図形・テキストをアルファ保持のまま単色シルエット化（KF間のRGB色＆強度補間対応）。
11. **v3.3.0 新機能（縦横独立スケール・完全中抜き文字・波形歪み・文字単位アニメ・タイリング/マルキー・ルビ・マスク・反転ブレンド）**:
   - **縦横独立スケール**: \`transform\` および \`keyframes[]\` に \`scaleX\` / \`scaleY\`（\`0.1\`〜\`4.0\`）を追加。
   - **完全中抜き文字＆文字枠/塗り不透明度**: \`textStyle.style\` に \`"hollow"\`（輪郭線のみ）を追加。\`fillOpacity\`（\`0\`〜\`1\`）と \`strokeWidth\`（\`0\`〜\`48\`、v8.1.7 で上限拡張）も指定可能。
   - **波形歪みフィルター**: \`filters\` / \`keyframes[].filters\` に \`waveDistort\`（\`0\`〜\`100\`%）と \`waveFreq\`（\`1\`〜\`30\`）を追加。
   - **文字単位アニメ＆タイリング/マルキー**: \`textAnim\` に \`"charScatter"\` / \`"charJitter"\` / \`"charDelay"\` を追加。\`textStyle\` に \`repeatX\` / \`repeatY\`（\`1\`〜\`12\`）、\`marqueeSpeed\`（\`-600\`〜\`600\`）、\`marqueeAlt\`（真偽値）を追加。
   - **ルビ（振り仮名）記法**: \`{漢字|るび}\` または \`{倍率:漢字|るび}\` 記法に対応（横書き直上・縦書き右配置）。
   - **クリッピングマスク＆反転ブレンド**: \`mask\`（\`shape: "none" | "rect" | "circle" | "inset"\`, \`space: "self" | "parent" | "bisector"\`（v6.18.44: 親固定／関節二等分角固定）, \`angle\`（-180〜180°）, \`x/y/w/h\`, \`top/right/bottom/left\`, \`invert\`・KF補間対応）と \`blendMode: "exclusion"\` を追加。
   - **関節カット（v6.18.47）**: 親パーツ（上腕・もも）に \`"jointCut": { "childId": "<子パーツID>", "overlap": 1.5 }\` を付けると、子のピボットを通る曲げ角の二等分線で親を切る（子の側にはみ出した先端を消す）。子には \`"mask": { "shape": "inset", "space": "bisector", "top": 50 }\` を付けて組み合わせる。関節位置（子の x/y）と子の anchor は腕の中心線上に置くこと。パッチで \`"jointCut": null\` を送ると解除。
   - **関節のぼかしとキャップ（v6.18.48）**: \`jointCut\` に \`"feather": 2\`（切り口を約2pxでぼかす）と \`"cap": true\`（関節まわりの円だけ親の絵を残し、深く曲げたときのひじ外側の欠けを埋める。半径は画像の腕の太さから自動、数値なら半径px、\`capScale\` で倍率）を指定できる。子の bisector マスクにも \`"feather": 2\` を付けると、上に重なる側の切り口もぼける。目安: overlap 1.5 / feather 2 / cap true。
   - **キーフレームの一括変更（v6.18.49）**: キーフレームがあるクリップは \`transform\` の x/y/scale/rotation が表示に効かない（キーフレームの値が優先）。差分パッチの \`clips[]\` に \`"keyframesEdit": [{ "set": { "x": -21, "y": 150 } }, { "add": { "rotation": 20 } }, { "fromTime": 36, "toTime": 40, "add": { "rotation": 84 } }]\` のように書くと、既存キーフレームの値だけを置き換え（set）・足し算（add）できる（時間・個数・イージングはそのまま。\`fromTime\`/\`toTime\` はクリップ開始からの相対秒・省略で全件。項目: x/y/scale/scaleX/scaleY/rotation/skewX/skewY/opacity）。
11. **v4.0.0 モジュラー分割ロード／セーブ・名前付きグループ・素材パック**:
   - **名前付きグループ**: \`project.json\` および差分パッチJSONのトップレベルに \`groupNames: { "grp-id": "サビ1ダンス" }\` を指定可能。
   - **モジュラー分割ZIP**: \`project.json\` の \`groupFiles\` と \`groups/<id>_<name>.json\`（\`format: "vermilion-studio-group-patch"\`）にグループ単位で分割保存・自動マージ読込に対応。
   - **単体グループパッチJSON（\`vermilion-studio-group-patch\`）**: \`{ "format": "vermilion-studio-group-patch", "groupId": "grp-xxx", "groupName": "サビ1", "clips": [...] }\` を読み込むと該当グループのみ置換・追加（他グループ不干渉）。
   - **素材パックZIP（\`vermilion-studio-assets-pack\`）**: \`assets_manifest.json\` と \`assets/\` のみで構成し、既存デッキのID/名前一致素材を一括差し替え（タイミング・KF維持）。
12. **v4.1.0 アセットグループ（多対多コレクション・グループ別一括選択＆パック書出）**:
   - \`project.json\` のトップレベルに \`assetGroups: [{ "id": "ag-1", "name": "水閣ぱる立ち絵", "assetIds": ["asset-1", "asset-2"] }]\` を定義可能。
   - 1つのアセットが複数のアセットグループに同時所属でき、グループごとに一括選択・素材パックZIP書出・パッド絞り込みに対応します。
13. **v4.4.0 シーングループ（複数のクリップグループを束ねる上位シーン単位）**:
   - \`project.json\` および差分パッチJSONのトップレベルに \`sceneGroups: [{ "id": "sg-1", "name": "第1幕_序", "groupIds": ["grp-1", "grp-2"] }]\` を定義可能。
   - 複数のクリップグループを1つのシーンとして束ね、シーン単位でのソロ再生・区間本番再生・通常動画/AI確認用書き出し・パッチZIP一括書出に対応します。
14. **v5.0.0 アニメーション画像書き出し（GIF / APNG / Animated WebP・iPhone Safari完全対応）**:
   - \`exportRequest.mode\` に \`"gif"\` / \`"apng"\` / \`"webp"\` を指定すると、指定範囲・指定グループをアニメーション画像として自動書き出しできます。
   - 追加指定可能パラメータ: \`resolution\`（\`"180p"\`|\`"270p"\`|\`"360p"\`|\`"480p"\`|\`"720p"\`）、\`fps\`（\`5\`〜\`24\`）、\`loopCount\`（\`0\`=無限 / \`1\`=1回）、\`transparentBg\`（背景透過 \`true\`/\`false\`）、\`gifColors\`（\`64\`|\`128\`|\`256\`）、\`gifDither\`（\`true\`/\`false\`）、\`webpQuality\`（\`30\`〜\`100\`）。
   - \`aiGuide.actions[]\` コマンドとして \`"exportGif"\` / \`"exportApng"\` / \`"exportWebp"\` / \`"exportAnimatedImage"\` も利用可能です。
15. **v8.1.10 AI確認用動画の画面構成と状態の印**:
   - AI確認用動画（HUD付）は「上の帯＋ステージ＋下の帯」の縦並びで、帯はステージの外に付くため絵を隠しません。ステージ部分は本番と同じ描画が等倍で入ります。
   - 上の帯の最下段に状態の印3行（\`STATE #状態ハッシュ CLIPS クリップ総数 EDITS AI編集履歴の件数\` / \`FILE 最後に開いたファイル名\` / \`LAST 最後に適用したAIパッチの日時と要約\`）が焼き込まれ、AIループ調整の引き継ぎテキストの先頭にも同じ3行が載ります。動画とテキストの印が違えば、別の状態から書き出されたものです。

${AI_ASSET_ADD_GUIDE_MD}
`;
}


function normalizeRigExpressions(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((ex) => ex && typeof ex === 'object' && ex.parts && typeof ex.parts === 'object')
    .map((ex, idx) => {
      const parts = {};
      Object.entries(ex.parts).forEach(([cid, aid]) => {
        if (cid && aid) parts[String(cid)] = String(aid);
      });
      return {
        id: ex.id ? String(ex.id) : `expr-${idx + 1}`,
        name: ex.name ? String(ex.name) : `表情 ${idx + 1}`,
        parts,
      };
    });
}


function normalizeRigPoses(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && typeof p === 'object' && p.transforms && typeof p.transforms === 'object')
    .map((p, idx) => {
      const transforms = {};
      Object.entries(p.transforms).forEach(([cid, tr]) => {
        if (!cid || !tr || typeof tr !== 'object') return;
        transforms[String(cid)] = {
          x: Math.round(Number(tr.x) || 0),
          y: Math.round(Number(tr.y) || 0),
          scale: round4(Number(tr.scale ?? 1) || 1),
          rotation: round4(Number(tr.rotation) || 0),
          ...(normalizeFlexShape(tr.flex) ? { flex: normalizeFlexShape(tr.flex) } : {}), // v8.4.0: しなるボーンの形
        };
      });
      return {
        id: p.id ? String(p.id) : `pose-${idx + 1}`,
        name: p.name ? String(p.name) : `ポーズ ${idx + 1}`,
        transforms,
      };
    });
}

// v8.1.6: textStyle のハードシャドウ項目の正規化（読込・保存の共通処理）。
// 影キーを持たない textStyle はそのまま返す（保存バイトを変えない）。
// 両オフセット 0 なら影キーごと落とし、非0 ならクランプ＋色検証して残す。
function normalizeTextStyleShadow(textStyle) {
  if (!textStyle || typeof textStyle !== 'object') return textStyle;
  const hasShadowKeys =
    textStyle.shadowOffsetX !== undefined ||
    textStyle.shadowOffsetY !== undefined ||
    textStyle.shadowColor !== undefined;
  if (!hasShadowKeys) return textStyle;
  const shX = Math.max(-256, Math.min(256, Math.round(Number(textStyle.shadowOffsetX ?? 0) || 0)));
  const shY = Math.max(-256, Math.min(256, Math.round(Number(textStyle.shadowOffsetY ?? 0) || 0)));
  const next = { ...textStyle };
  delete next.shadowOffsetX;
  delete next.shadowOffsetY;
  delete next.shadowColor;
  if (shX !== 0 || shY !== 0) {
    const shColRaw = String(textStyle.shadowColor || '');
    next.shadowOffsetX = shX;
    next.shadowOffsetY = shY;
    next.shadowColor =
      /^#[0-9a-fA-F]{6}$/.test(shColRaw) || /^rgba?\(\s*[0-9.,%\s]+\)$/.test(shColRaw)
        ? shColRaw
        : 'rgba(0,0,0,0.55)';
  }
  return next;
}

// v8.1.7: 保存・読込・パッチ適用で使う textStyle 正規化の合成。
// ハードシャドウ（v8.1.6）と計算エフェクト（weightBoost / fillPattern /
// outline2 / letterSpacing / strokeWidth 上限48）の両方を揃える。
// どちらも未使用なら元のオブジェクトをそのまま返し、保存バイトを変えない。
function normalizeTextStyleForSave(textStyle, hasEffectSet = false) {
  const shadowNormalized = hasEffectSet ? textStyle : normalizeTextStyleShadow(textStyle);
  return normalizeComputedTextStyle(shadowNormalized, { hasEffectSet });
}

function clipEffectKind(clip, asset) {
  if (clip?.textStyle || asset?.textStyle) return 'text';
  if (clip?.shapeStyle || asset?.shapeStyle || asset?.mediaType === 'midi' || asset?.isAudio) return null;
  if (asset?.isVideo || asset?.mediaType === 'video') return 'video';
  return asset ? 'image' : null;
}

function readEffectSetsField(obj) {
  if (!obj || typeof obj !== 'object') return undefined;
  const legacy = obj.textEffectSets;
  const current = obj.effectSets;
  if (legacy && typeof legacy === 'object' && current && typeof current === 'object') {
    return { ...legacy, ...current };
  }
  return current !== undefined ? current : legacy;
}

// v8.1.7: 未知の effectSet 名への警告（素の文字で描かれる旨を明示する）。
// 同じ名前は1回だけ警告する。未知のエフェクト type の警告は
// normalizeEffectSets が出す。
function collectEffectSetWarnings(clips, deck, projectSets, warnings) {
  if (!warnings) return;
  const deckById = new Map((deck || []).map((d) => [d.id, d]));
  const seen = new Set();
  for (const clip of clips || []) {
    const asset = deckById.get(clip?.assetId);
    const name = normalizeEffectSetName(
      clip?.effectSet || clip?.textStyle?.effectSet || asset?.textStyle?.effectSet
    );
    if (!name) continue;
    const kind = clipEffectKind(clip, asset);
    const key = `${kind || 'other'}:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const local = [];
    const resolved = resolveEffectSet(name, projectSets, kind, local);
    if (!resolved.found) {
      warnings.push(
        `エフェクトセット「${name}」が見つかりません（組み込みにもプロジェクト定義にもありません）。セットなしで描画されます`
      );
    } else {
      warnings.push(...local);
    }
  }
}

// v8.1.7: パッチの effectSets マージ（名前単位で上書き、null で削除）。
function mergeEffectSetsPatch(currentSets, parsedSets, warnings) {
  const next = { ...normalizeEffectSets(currentSets) };
  if (!parsedSets || typeof parsedSets !== 'object' || Array.isArray(parsedSets)) return next;
  for (const [name, list] of Object.entries(parsedSets)) {
    const key = String(name).trim().slice(0, 80);
    if (!key) continue;
    if (list === null) {
      delete next[key];
    } else {
      next[key] = normalizeEffectSets({ [key]: list }, warnings)[key] || [];
    }
  }
  return next;
}

function buildSerializedClips(clips, deckMap) {
  const sortedClips = [...clips].sort(
    (a, b) => a.lane - b.lane || a.startTime - b.startTime
  );
  return sortedClips.map((clip) => ({
    id: clip.id,
    assetId: clip.assetId,
    assetName: deckMap[clip.assetId]?.name || '',
    lane: clip.lane,
    zIndex: getClipZIndex(clip),
    ...(clip.zMode ? { zMode: normalizeZMode(clip.zMode) } : {}),
    ...(clip.groupId ? { groupId: String(clip.groupId) } : {}),
    ...(clip.isRig ? { isRig: true, rigName: clip.rigName || clip.id } : {}),
    // v8.0.0: MIDI ステージクリップの目印と曲時刻オフセット。
    ...(clip.isMidiStage ? { isMidiStage: true } : {}),
    ...(Number(clip.midiStageOffset) ? { midiStageOffset: round4(Number(clip.midiStageOffset)) } : {}),
    ...(clip.isRig && Array.isArray(clip.expressions) && clip.expressions.length > 0
      ? { expressions: normalizeRigExpressions(clip.expressions) }
      : {}),
    ...(clip.isRig && Array.isArray(clip.poses) && clip.poses.length > 0
      ? { poses: normalizeRigPoses(clip.poses) }
      : {}),
    ...(clip.parentId ? { parentId: String(clip.parentId) } : {}),
    ...(Array.isArray(clip.assetSwaps) && clip.assetSwaps.length > 0 ? { assetSwaps: normalizeAssetSwaps(clip.assetSwaps) } : {}),
    ...(clip.swapMorph && typeof clip.swapMorph === 'object' ? { swapMorph: normalizeSwapMorph(clip.swapMorph) } : {}), // v8.1.13
    ...(normalizeDye(clip.dye) ? { dye: normalizeDye(clip.dye) } : {}), // v8.2.0
    ...(normalizeFlexBone(clip.flexBone) ? { flexBone: normalizeFlexBone(clip.flexBone) } : {}), // v8.4.0
    // v6.18.37: OFF にしても割り当て（目・口の差分ID）は残す（従来は保存すると設定ごと消え、ONに戻すと割り当てやり直しだった）
    ...(clip.autoBlink && (clip.autoBlink.enabled || clip.autoBlink.closedId || clip.autoBlink.openId || clip.autoBlink.halfId)
      ? { autoBlink: normalizeAutoBlink(clip.autoBlink) }
      : {}),
    ...(clip.autoLipSync && (clip.autoLipSync.enabled || clip.autoLipSync.closedId || clip.autoLipSync.openId || clip.autoLipSync.halfId)
      ? { autoLipSync: normalizeAutoLipSync(clip.autoLipSync) }
      : {}),
    ...(clip.springFollow?.enabled ? { springFollow: normalizeSpringFollow(clip.springFollow) } : {}),
    ...(clip.isRig && clip.rigLight?.enabled ? { rigLight: normalizeRigLight(clip.rigLight) } : {}),
    ...(clip.isRig && clip.rigZOrder ? { rigZOrder: true } : {}),
    ...(normalizeJointCut(clip.jointCut) ? { jointCut: normalizeJointCut(clip.jointCut) } : {}),
    ...(clip.castShadow ? { castShadow: true } : {}),
    ...(clip.receiveShadow === false ? { receiveShadow: false } : {}),
    ...(typeof clip.shadowGroup === 'string' && clip.shadowGroup.trim()
      ? { shadowGroup: clip.shadowGroup.trim().slice(0, 32) }
      : {}),
    ...(clip.autoEyeSaccade?.enabled ? { autoEyeSaccade: normalizeAutoEyeSaccade(clip.autoEyeSaccade) } : {}),
    ...(clip.parallaxDepth !== undefined && Number(clip.parallaxDepth) !== 0 ? { parallaxDepth: round4(clip.parallaxDepth) } : {}),
    ...(clip.hidden ? { hidden: true } : {}),
    startTime: round4(clip.startTime),
    endTime: round4(clip.endTime),
    fitMode: clip.fitMode || 'contain',
    transitionIn: clip.transitionIn || 'cut',
    transitionDuration: round4(clip.transitionDuration ?? 0.16),
    fadeOutDuration: round4(clip.fadeOutDuration ?? 0),
    blendMode: clip.blendMode || 'source-over',
    ...(clip.volume !== undefined && Number(clip.volume) !== 1 ? { volume: round4(clip.volume) } : {}),
    ...(clip.videoLoopMode ? { videoLoopMode: clip.videoLoopMode } : {}),
      ...(clip.videoTrimStart !== undefined ? { videoTrimStart: Number(clip.videoTrimStart) } : {}),
      ...(clip.videoTrimEnd !== undefined ? { videoTrimEnd: Number(clip.videoTrimEnd) } : {}),
    ...(clip.textStyle
      ? {
          textStyle: normalizeTextStyleForSave(clip.textStyle, Boolean(normalizeEffectSetName(clip.effectSet || clip.textStyle?.effectSet))),
          textAnim: clip.textAnim || 'none',
          animSpeed: round4(clip.animSpeed ?? 1),
        }
      : {}),
    ...(clip.shapeStyle
      ? {
          shapeStyle: normalizeShapeStyle(clip.shapeStyle),
        }
      : {}),
    // v8.0.1: frameStyle は「効果があるときだけ」出す。付けていないプロジェクトの
    // 保存バイトは v8.0.0 と一致する（テストで固定）。テキスト・図形クリップには出さない。
    ...(clip.frameStyle && !clip.textStyle && !clip.shapeStyle && frameStyleHasEffect(normalizeFrameStyle(clip.frameStyle))
      ? {
          frameStyle: normalizeFrameStyle(clip.frameStyle),
        }
      : {}),
    // v8.1.3: すりガラス（背景ぼかし）も「効果があるときだけ」出す
    ...(backdropBlurHasEffect(normalizeBackdropBlur(clip.backdropBlur))
      ? {
          backdropBlur: normalizeBackdropBlur(clip.backdropBlur),
        }
      : {}),
    // v8.1.6: posterizeFps（コマ落とし）も「設定があるときだけ」出す
    ...(normalizePosterizeFps(clip.posterizeFps)
      ? {
          posterizeFps: normalizePosterizeFps(clip.posterizeFps),
        }
      : {}),
    // v8.1.6: beatMod（拍連動）も「設定があるときだけ」出す
    ...(normalizeBeatMod(clip.beatMod)
      ? {
          beatMod: normalizeBeatMod(clip.beatMod),
        }
      : {}),
    // v8.1.7: エフェクトセットはクリップ直下の名前参照だけを出す
    ...(normalizeEffectSetName(clip.effectSet || clip.textStyle?.effectSet || deckMap[clip.assetId]?.textStyle?.effectSet)
      ? {
          effectSet: normalizeEffectSetName(
            clip.effectSet || clip.textStyle?.effectSet || deckMap[clip.assetId]?.textStyle?.effectSet
          ),
        }
      : {}),
    transform: {
      x: Math.round(clip.x ?? 0),
      y: Math.round(clip.y ?? 0),
      scale: round4(clip.scale ?? 1),
      rotation: round4(clip.rotation ?? 0),
      ...(clip.scaleX !== undefined && Number(clip.scaleX) !== 1 ? { scaleX: round4(clip.scaleX) } : {}),
      ...(clip.scaleY !== undefined && Number(clip.scaleY) !== 1 ? { scaleY: round4(clip.scaleY) } : {}),
      skewX: round4(clip.skewX ?? 0),
      skewY: round4(clip.skewY ?? 0),
      opacity: round4(clip.opacity ?? 1),
      ...(clip.anchorX !== undefined && Number(clip.anchorX) !== 0 ? { anchorX: round4(clip.anchorX) } : {}),
      ...(clip.anchorY !== undefined && Number(clip.anchorY) !== 0 ? { anchorY: round4(clip.anchorY) } : {}),
      flipX: Boolean(clip.flipX),
      flipY: Boolean(clip.flipY),
    },
    ...(clip.aiComment ? { aiComment: String(clip.aiComment).slice(0, 300) } : {}),
    filters: {
      brightness: Number(clip.filters?.brightness ?? 100),
      contrast: Number(clip.filters?.contrast ?? 100),
      saturate: Number(clip.filters?.saturate ?? 100),
      hue: Number(clip.filters?.hue ?? 0),
      blur: Number(clip.filters?.blur ?? 0),
      rgbSplit: Number(clip.filters?.rgbSplit ?? 0),
      glitch: Number(clip.filters?.glitch ?? 0),
      waveDistort: Number(clip.filters?.waveDistort ?? 0),
      waveFreq: Number(clip.filters?.waveFreq ?? 8),
      silhouetteColor: /^#[0-9a-fA-F]{6}$/.test(String(clip.filters?.silhouetteColor || '')) ? String(clip.filters.silhouetteColor).toLowerCase() : '#000000',
      silhouetteStrength: Math.max(0, Math.min(100, Number(clip.filters?.silhouetteStrength ?? 0) || 0)),
      // v8.1.3: 新フィルターは既定値でない項目だけ（バイト同一の担保）
      ...pickPixelFilters(clip.filters),
    },
    audioReactive: {
      zoom: round4(clip.audioReactive?.zoom ?? 0),
      glow: round4(clip.audioReactive?.glow ?? 0),
      glitch: round4(clip.audioReactive?.glitch ?? 0),
      shake: round4(clip.audioReactive?.shake ?? 0),
    },
    colorKeys: normalizeColorKeys(clip.colorKeys),
    ...(clip.mask && normalizeMask(clip.mask).shape !== 'none' ? { mask: normalizeMask(clip.mask) } : {}),
    keyframes: (clip.keyframes || [])
      .slice()
      .sort((a, b) => a.time - b.time)
      .map((kf) => ({
        id: kf.id,
        time: round4(kf.time),
        x: Math.round(kf.x ?? 0),
        y: Math.round(kf.y ?? 0),
        scale: round4(kf.scale ?? 1),
        rotation: round4(kf.rotation ?? 0),
        ...(kf.scaleX !== undefined && Number(kf.scaleX) !== 1 ? { scaleX: round4(kf.scaleX) } : {}),
        ...(kf.scaleY !== undefined && Number(kf.scaleY) !== 1 ? { scaleY: round4(kf.scaleY) } : {}),
        ...(kf.skewX ? { skewX: round4(kf.skewX) } : {}),
        ...(kf.skewY ? { skewY: round4(kf.skewY) } : {}),
        ...(kf.mask && typeof kf.mask === 'object' ? { mask: normalizeMask(kf.mask) } : {}),
        opacity: round4(kf.opacity ?? 1),
        easing: kf.easing || 'easeOut',
        ...(kf.zIndex !== undefined && kf.zIndex !== null && !Number.isNaN(Number(kf.zIndex))
          ? { zIndex: Math.round(Number(kf.zIndex)), zMode: normalizeZMode(kf.zMode ?? clip.zMode) }
          : {}),
        ...(kf.filters && typeof kf.filters === 'object' ? { filters: normalizeFilters(kf.filters) } : {}),
        ...(Array.isArray(kf.colorKeys) ? { colorKeys: normalizeColorKeys(kf.colorKeys) } : {}),
      })),
  }));
}

export function buildProjectPayload({
  audioData,
  deck,
  clips,
  bpm,
  beatOffset = 0,
  quantizeEnabled = true,
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  lockedLanes = [false, false, false, false],
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  exportConfig = { fps: EXPORT_FPS, bitrate: 6_000_000 },
  audioRelPath = null,
  audioFiles = null,
  assetsManifest = null,
  groupNames = {},
  effectSets = {}, // v8.1.7: プロジェクト定義テキストエフェクトセット
  fileNameBase = '', // v8.1.8: 保存ファイル名のベース（空なら従来名）
  assetGroups = [],
  sceneGroups = [],
  stills = [],
  references = [],
  referencesManifest = null,
  aiEditHistory = [],
  groupFiles = null,
  splitInfo = null, // v7.0.22: 分割保存のパート情報（元名・パート番号・範囲）
  audioCache = null, // v7.0.29: AAC キャッシュ記述子（検証済みのときだけ渡る）
  stageSize = null, // v8.1.0: ステージサイズ (省略時は現在のモジュール状態)
}) {
  const stageDims = normalizeStageSize(stageSize) || getStageSize();
  const deckMap = {};
  (deck || []).forEach((item) => {
    deckMap[item.id] = item;
  });

  const audioExt =
    audioData?.file instanceof Blob
      ? getExtensionFromName(audioData.file.name, 'wav')
      : 'wav';
  const safeAudioBase = sanitizeFileSegment(
    String(audioData?.name || 'audio').replace(/\.[^.]+$/, ''),
    'audio'
  );
  const resolvedAudioPath = audioRelPath || `assets/${safeAudioBase}.${audioExt}`;

  const resolvedAssets =
    assetsManifest ||
    (deck || []).map((item, i) => {
      // v8.0.0: manifest を渡されない呼び出し (AIループ用の payload 等) でも
      // MIDI 素材が画像として化けないよう、書き出し側と同じ形で載せる。
      if (item.mediaType === 'midi') {
        return {
          id: item.id,
          name: item.name,
          file: item.isMainMidiMirror
            ? resolvedAudioPath
            : `assets/${String(i + 1).padStart(2, '0')}_${sanitizeFileSegment(item.name, item.id)}.mid`,
          mediaType: 'midi',
          ...(item.isMainMidiMirror
            ? { isMainMidi: true }
            : { midiSettings: normalizeMidiSettings(item.midiSettings) }),
          ...(item.midiBg && item.midiBg !== 'night' ? { midiBg: item.midiBg } : {}),
        };
      }
      return {
        id: item.id,
        name: item.name,
        file: `assets/${String(i + 1).padStart(2, '0')}_${sanitizeFileSegment(item.name, item.id)}.png`,
        width: item.canvas?.width || (item.isText ? TEXT_CARD_WIDTH : STAGE_WIDTH),
        height: item.canvas?.height || TEXT_CARD_HEIGHT,
        ...(item.isText ? { isText: true, textStyle: normalizeTextStyleForSave(item.textStyle) } : {}),
      };
    });

  const safeBpm = Math.max(40, Math.min(300, Number(bpm) || 128));
  const secondsPerBeat = round4(60 / safeBpm);
  const secondsPerBar = round4((60 / safeBpm) * 4);

  // v7.0.33: _guide の easing 列挙は従来5種を基本に、このプロジェクトの
  // キーフレームで実際に使われている新イージングだけを足す（常時列挙に
  // すると新イージング未使用のプロジェクトでも v7.0.32 と保存バイトが
  // ずれるため。完全な列挙は紹介仕様・LLMガイド側が担う）。
  const guideEasings = [
    ...EASING_ENUM_BASE,
    ...EASING_ENUM_ORDER.filter(
      (e) =>
        !EASING_ENUM_BASE.includes(e) &&
        (clips || []).some((c) => (c?.keyframes || []).some((k) => k?.easing === e))
    ),
  ];

  // v8.1.6: _guide の transitionIn 列挙も v7.0.33 の easing と同じ作法。
  // 従来の12種を基本に、このプロジェクトで実際に使われている幾何学
  // ワイプだけを足す（常時列挙にするとワイプ未使用のプロジェクトでも
  // v8.1.5 と保存バイトがずれるため。完全な列挙は LLM ガイド・
  // ハンドオフ凡例・紹介仕様側が担う）。
  const guideTransitions = [
    ...TRANSITIONS.map((t) => t.id).filter((id) => !WIPE_TRANSITION_IDS.includes(id)),
    ...WIPE_TRANSITION_IDS.filter((id) => (clips || []).some((c) => c?.transitionIn === id)),
  ];

  return {
    format: 'vermilion-studio-project',
    // v8.0.0: 形式バージョンを 3.0.0 へ上げた。MIDI メイン (audio.kind)
    // と MIDI ステージ素材・クリップは旧版では保持できない
    // (詳細は CHANGELOG v8.0.0)。音源ファイルメインのプロジェクトは
    // 従来どおりのキーだけが並ぶ (MIDI キーは立てたときだけ書く作法)。
    version: '3.0.0',
    _guide: {
      description:
        'VERMILION STUDIO editable project definition. Edit clips/textStyle/keyframes/filters and re-load as JSON (if same assets loaded) or re-zip with assets/.',
      coordinateSystem: `Center origin (0,0). x: ${-stageDims.width / 2}..${stageDims.width / 2}, y: ${-stageDims.height / 2}..${stageDims.height / 2} on ${stageDims.width}x${stageDims.height} stage.`,
      lanes: { 0: 'L1 BASE (back)', 1: 'L2 MID', 2: 'L3 OVER (text/cut-in)', 3: 'L4 FX (front)' },
      timeUnits: 'Clip startTime/endTime are absolute seconds. Keyframe time is relative seconds from clip startTime.',
      enums: {
        transitionIn: guideTransitions,
        textAnim: TEXT_ANIMATIONS.map((t) => t.id),
        blendMode: BLEND_MODES.map((b) => b.id),
        fitMode: ['contain', 'cover', 'native'],
        easing: guideEasings,
      },
    },
    stage: {
      width: stageDims.width,
      height: stageDims.height,
      fps: exportConfig?.fps || EXPORT_FPS,
      bitrate: exportConfig?.bitrate || 6_000_000,
      animatedImage: {
        format: exportConfig?.animFormat || 'gif',
        resolution: exportConfig?.animResolution || '360p',
        fps: Number(exportConfig?.animFps) || 12,
        loopCount: Number(exportConfig?.animLoopCount ?? 0),
        gifColors: Number(exportConfig?.gifColors) || 256,
        gifDither: exportConfig?.gifDither !== false,
        webpQuality: Number(exportConfig?.webpQuality) || 80,
        transparentBg: Boolean(exportConfig?.animTransparentBg),
      },
      proExport: {
        container: exportConfig?.proContainer || 'mp4',
        videoCodec: exportConfig?.proVideoCodec || 'avc',
        h264Profile: exportConfig?.proH264Profile || 'auto',
        bitrateMode: exportConfig?.proBitrateMode || 'variable',
        keyFrameIntervalSec: Number(exportConfig?.proKeyFrameIntervalSec ?? 2),
        hardwareAcceleration: exportConfig?.proHardwareAcceleration || 'no-preference',
        audioCodec: exportConfig?.proAudioCodec || 'aac',
        audioBitrate: Number(exportConfig?.proAudioBitrate ?? 128_000),
        audioSampleRate: Number(exportConfig?.proAudioSampleRate ?? 48000),
        audioChannels: Number(exportConfig?.proAudioChannels ?? 2),
      },
      background: {
        c1: bgConfig?.c1 || '#09090b',
        c2: bgConfig?.c2 || '#09090b',
      },
    },
    timing: {
      bpm: safeBpm,
      beatOffset: round4(beatOffset),
      quantizeEnabled: Boolean(quantizeEnabled),
      secondsPerBeat,
      secondsPerBar,
    },
    tracks: LANE_NAMES.map((name, lane) => ({
      lane,
      name,
      muted: Boolean(mutedLanes[lane]),
      solo: Boolean(soloLanes[lane]),
      locked: Boolean(lockedLanes[lane]),
    })),
    audio: {
      file: resolvedAudioPath,
      // v6.20.27: 区間連結トラックは区間ごとのファイルと尺も記録する。
      // file は先頭区間を指すので、files を知らない旧版でも先頭区間だけは読める。
      ...(Array.isArray(audioFiles) && audioFiles.length > 1
        ? {
            files: audioFiles.map((f) => ({
              file: String(f.file || ''),
              name: String(f.name || ''),
              duration: round4(Number(f.duration) || 0),
            })),
          }
        : {}),
      name: audioData?.name || `${safeAudioBase}.${audioExt}`,
      duration: round4(audioData?.duration || 0),
      // v8.0.0: メイン種別が MIDI のときだけ kind とパート設定を書く。
      // file は .mid のバイト列そのものを指し、再生音は読み込み時に
      // PCM ベイクで再生成される派生データ (プロジェクトには残さない)。
      // 旧版は kind を知らず .mid を decodeAudioData へ渡して読み込みに
      // 失敗する (プロジェクト全体が開けない。黙った欠落ではない)。
      ...(audioData?.kind === 'midi' && !splitInfo
        ? { kind: 'midi', midi: normalizeMidiSettings(audioData.midiSettings) }
        : {}),
      // v6.18.2: 音源名を変更した場合の旧名（旧名で作られた差分パッチも照合できるように）
      ...(Array.isArray(audioData?.previousNames) && audioData.previousNames.length > 0
        ? { previousNames: audioData.previousNames.slice(-10).map(String) }
        : {}),
      // v7.0.36: 「MP3でないメイン音源の変換ダイアログを今後この
      // プロジェクトでは表示しない」フラグ。立てたときだけ書く
      // （previousNames と同じ作法）ので、立てていないプロジェクトの
      // 保存バイトは従来と同一になる。
      ...(audioData?.mp3ConvertPromptSuppressed ? { mp3ConvertPromptSuppressed: true } : {}),
      // v7.0.39: 単一ファイル出自の記録（立てたときだけ書く、
      // mp3ConvertPromptSuppressed と同じ作法）。スタジオ自身が単一
      // ファイルから区間を切った時点でだけ付き、区間ごとの
      // size + CRC-32 で後の照合を可能にする。旧版はこのキーを無視
      // し、旧版で保存し直すと落ちるが、失われるのは全体デコード
      // 適格の近道だけでプロジェクトは無傷。無いプロジェクトの
      // 保存バイトは v7.0.38 と同一（テストで固定）。分割パート
      // （splitInfo あり）には付けない（audioCache 記述子と同じ
      // 前例。パートの区間列は記録の区間列と別物になるため）。
      ...(!splitInfo && normalizeMainProvenance(audioData?.mainProvenance)
        ? { provenance: normalizeMainProvenance(audioData.mainProvenance) }
        : {}),
    },
    ...(groupNames && Object.keys(groupNames).length > 0 ? { groupNames: { ...groupNames } } : {}),
    // v8.1.7: プロジェクト定義エフェクトセット（あるときだけ書く。
    // 無いプロジェクトの保存バイトは v8.1.6 と一致する）
    ...(Object.keys(normalizeEffectSets(effectSets)).length > 0
      ? { effectSets: normalizeEffectSets(effectSets) }
      : {}),
    // v8.1.8: 保存ファイル名のベース（あるときだけ書く。無い
    // プロジェクトの保存バイトは v8.1.7 と一致する）
    ...(sanitizeFileNameBase(fileNameBase)
      ? { fileNameBase: sanitizeFileNameBase(fileNameBase) }
      : {}),
    ...(normalizeAssetGroups(assetGroups).length > 0 ? { assetGroups: normalizeAssetGroups(assetGroups) } : {}),
    ...(normalizeSceneGroups(sceneGroups).length > 0 ? { sceneGroups: normalizeSceneGroups(sceneGroups) } : {}),
    ...(normalizeStills(stills).length > 0 ? { stills: normalizeStills(stills) } : {}),
    // v6.20.39: リファレンスは参照のみ（実ファイルはZIP内 references/）。
    // referencesManifest（id → ZIP内パス）があればそれを使い、無ければ
    // 命名規則から生成する（JSON単体保存時）。
    ...(serializeReferencesForProjectJson(references, referencesManifest).length > 0
      ? { references: serializeReferencesForProjectJson(references, referencesManifest) }
      : {}),
    ...(normalizeAiEditHistory(aiEditHistory).length > 0 ? { aiEditHistory: normalizeAiEditHistory(aiEditHistory) } : {}),
    ...(Array.isArray(groupFiles) && groupFiles.length > 0 ? { groupFiles } : {}),
    // v7.0.22: AI共有用の分割保存で作られたパートには、元のプロジェクトの
    // 何パート目か（part/of・元の名前・時間範囲）を残す。受け取ったAIが
    // catalog.json と合わせて文脈を掴むための記録で、読み込み側は無視する。
    ...(splitInfo && typeof splitInfo === 'object' ? { splitInfo } : {}),
    // v7.0.29: 書き出し音声の AAC キャッシュ記述子。キャッシュは再生成
    // 可能な派生データで、実体は ZIP 内 cache/export-audio.aac。通常の
    // 全体保存でのみ付き、分割パート・区間切り出しには付かない。旧版は
    // このキーを無視し、旧版で保存し直すと記述子ごと落ちるが、失われる
    // のはキャッシュだけでプロジェクトは無傷 (利用者データではない)。
    ...(audioCache && typeof audioCache === 'object' ? { audioCache } : {}),
    assets: resolvedAssets,
    clips: buildSerializedClips(clips || [], deckMap),
  };
}

// v8.1.8: 保存ファイル名の日時スタンプ（YYYYMMDD_HHMM、従来どおり）。
function formatSaveStamp(now = new Date()) {
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
}

export function exportProjectJson(params) {
  if (!params?.audioData) {
    throw new Error('保存する音源データがありません');
  }
  const payload = buildProjectPayload(params);
  const text = JSON.stringify(payload, null, 2) + '\n';
  const blob = new Blob([text], { type: 'application/json' });
  const fileName = projectSaveFileName(params.fileNameBase, formatSaveStamp(), 'json');
  const url = URL.createObjectURL(blob);
  const file = new File([blob], fileName, { type: 'application/json' });
  return { url, file, fileName, text };
}

// v6.18.49: AI確認用ハンドオフに「リグのパーツ詳細」を載せる。
// 従来は id と素材名しか無く、位置・回転の中心・親子・マスク・キーフレームが分からないため、
// 何も知らないAIはプロジェクトZIPを別途もらわないと腕や首の修正パッチを書けなかった。
// トークンを抑えるため 1パーツ1行のJSON、キーフレームは「全KF共通の値」「値の範囲」「対象区間の中の値（最大 RIG_KF_ROWS_MAX 行）」に要約する。
const RIG_KF_ROWS_MAX = 8;
const RIG_DETAIL_CHAR_BUDGET = 30000; // これを超えるときはグループを絞ったコピーを案内する
const FLEX_KEY_SUMMARY_MAX = 8; // v8.4.0: しなるボーンのキーも先頭だけ載せる
const ASSET_SWAP_SUMMARY_MAX = 6; // v7.0.30: assetSwaps 要約に載せる先頭件数（残りは rest で件数だけ示す）
const RIG_KF_FIELDS = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'skewX', 'skewY', 'opacity'];
// v7.0.30: フィールドごとの既定値（KFに値が無いときの評価値）。scale系と opacity は 1、それ以外は 0。
const RIG_KF_DEFAULTS = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, skewY: 0, opacity: 1 };
// v7.0.30: 後から足したフィールドは、KFのどれにも実値が無いプロジェクトでは要約に出さない
// （従来の出力形を保つため）。実値が1つでもあれば、欠けたKFは既定値で補って要約する。
const RIG_KF_FIELDS_LATE = new Set(['scaleX', 'scaleY', 'skewX', 'skewY']);

function rigNum(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

// v7.0.31 (A-8-②): KF が使う easing のユニーク種別。すべて既定（easeOut）の
// ときは null（＝目印を出さない）。欠けた easing は読み込み時と同じく既定扱い。
function kfEasingKinds(kfs) {
  const kinds = [...new Set((kfs || []).map((k) => (VALID_EASINGS.has(k?.easing) ? k.easing : 'easeOut')))];
  return kinds.length === 1 && kinds[0] === 'easeOut' ? null : kinds;
}

function summarizeRigKeyframes(clip, s, e) {
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes.slice().sort((a, b) => a.time - b.time) : [];
  if (kfs.length === 0) return null;
  const out = { count: kfs.length };
  const same = {};
  const range = {};
  for (const f of RIG_KF_FIELDS) {
    if (RIG_KF_FIELDS_LATE.has(f) && !kfs.some((k) => k[f] !== undefined && k[f] !== null)) continue;
    const def = RIG_KF_DEFAULTS[f];
    const vals = kfs.map((k) => rigNum(k[f] ?? def));
    const mn = Math.min(...vals);
    const mx = Math.max(...vals);
    if (mn === mx) {
      // 後発フィールドは全KFが既定値なら出さない。従来フィールドは従来どおり
      // （scale / opacity の 1 だけ sameInAll から省く）。
      if (RIG_KF_FIELDS_LATE.has(f) ? mn !== def : !((f === 'scale' || f === 'opacity') && mn === 1)) same[f] = mn;
    } else {
      range[f] = [mn, mx];
    }
  }
  if (Object.keys(same).length > 0) out.sameInAll = same;
  if (Object.keys(range).length > 0) out.range = range;
  // 対象区間の中（前後1個ずつを含む）のキーフレーム。時間はクリップ開始からの相対秒（パッチと同じ基準）
  const relS = s - clip.startTime;
  const relE = e - clip.startTime;
  let i0 = kfs.findIndex((k) => k.time >= relS);
  if (i0 < 0) i0 = kfs.length - 1;
  let i1 = kfs.length - 1;
  for (let i = kfs.length - 1; i >= 0; i--) {
    if (kfs[i].time <= relE) { i1 = i; break; }
  }
  i0 = Math.max(0, i0 - 1);
  i1 = Math.min(kfs.length - 1, Math.max(i0, i1 + 1));
  let picked = kfs.slice(i0, i1 + 1);
  if (picked.length > RIG_KF_ROWS_MAX) {
    const step = (picked.length - 1) / (RIG_KF_ROWS_MAX - 1);
    picked = Array.from({ length: RIG_KF_ROWS_MAX }, (_, j) => picked[Math.round(j * step)]);
  }
  const cols = ['time', ...RIG_KF_FIELDS.filter((f) => out.range && out.range[f])];
  if (cols.length > 1) {
    out.inRange = { cols, rows: picked.map((k) => cols.map((f) => (f === 'time' ? rigNum(k.time, 3) : rigNum(k[f] ?? RIG_KF_DEFAULTS[f])))) };
  }
  if (kfs.some((k) => k.mask)) out.hasMaskKeyframes = true;
  // v7.0.31 (A-8-②): easing の目印。すべて既定（easeOut）のときは省略し、
  // それ以外の種別が混ざるときだけ、使われている種別の列挙を出す。
  const easingKinds = kfEasingKinds(kfs);
  if (easingKinds) out.easings = easingKinds;
  // v7.0.32 (A-1 修正): zIndex の遷移は「前または次のKFと値が違う点」を残す。
  // v7.0.31 の「先頭＋値が変わった点だけ」では、線形補間の同値プラトーの終端
  // （例: [0,6]→[4,6]→[10,1] の [4,6]）まで落ちて下降の開始時刻がずれ、
  // 要約が実データと食い違うことが Gemini の消費者側検品で判明した。
  // 落とすのは、同じ値が3点以上続くランの中間点だけ（先頭・末尾はランの
  // 両端として常に残す）。count は保持点の総数で、transitions＋rest と一致する。
  // hasZKeyframes フラグは zIndex 明細と冗長なため v7.0.31 で廃止 (A-4)。
  const zKfs = kfs.filter((k) => k.zIndex !== undefined && k.zIndex !== null && Number.isFinite(Number(k.zIndex)));
  if (zKfs.length > 0) {
    const zVal = (k) => Math.round(Number(k.zIndex));
    const kept = zKfs.filter((k, i) => {
      if (i === 0 || i === zKfs.length - 1) return true;
      return zVal(k) !== zVal(zKfs[i - 1]) || zVal(k) !== zVal(zKfs[i + 1]);
    });
    const shownZ = kept.slice(0, RIG_KF_ROWS_MAX);
    const omittedZ = kept.slice(RIG_KF_ROWS_MAX);
    // v7.0.32: zMode の開示。実態はKF単位で、区間の方式は終端KFの zMode、
    // 無ければクリップの zMode で決まる（renderer の evaluateClipZMode と同じ
    // 規則で、各KFの実効モードを求める）。step の区間が1つでもあれば
    // "zMode": "step" を出す（linear のみのときは出さない）。
    const hasStep = zKfs.some((k) => normalizeZMode(k.zMode ?? clip.zMode) === 'step');
    out.zIndex = {
      count: kept.length,
      ...(hasStep ? { zMode: 'step' } : {}),
      transitions: shownZ.map((k) => [rigNum(k.time, 3), Math.round(Number(k.zIndex))]),
      ...(omittedZ.length > 0
        ? { rest: omittedZ.length, restRange: [rigNum(omittedZ[0].time, 3), rigNum(omittedZ[omittedZ.length - 1].time, 3)] }
        : {}),
    };
  }
  return out;
}

function compactRangeContextJson(ctx) {
  const { clipsInRange = [], ...head } = ctx || {};
  const headJson = JSON.stringify(head, null, 2);
  const inner = headJson.slice(0, -2); // 末尾の "\n}" を外す
  const rows = clipsInRange.map((c) => '    ' + JSON.stringify(c)).join(',\n');
  return `${inner}${inner.endsWith('{') ? '' : ','}\n  "clipsInRange": [\n${rows}\n  ]\n}`;
}

export function buildRigPartDetailLines(targetClips, deckMap, s, e, allClips = null) {
  const list = (targetClips || []).filter((c) => c && (c.isRig || c.parentId));
  if (list.length === 0) return [];
  const byId = new Map((allClips || targetClips || []).map((c) => [c.id, c]));
  const rootOf = (c) => {
    let cur = c;
    for (let guard = 0; guard < 32 && cur?.parentId && byId.has(cur.parentId); guard++) cur = byId.get(cur.parentId);
    return cur?.id || c.id;
  };
  // 同じリグのパーツをまとめて並べる（ルートの登場順）
  const order = new Map();
  list.forEach((c) => { const r = rootOf(c); if (!order.has(r)) order.set(r, order.size); });
  const sorted = list.slice().sort((a, b) => order.get(rootOf(a)) - order.get(rootOf(b)) || (a.isRig ? -1 : b.isRig ? 1 : 0));
  return sorted.map((c) => ({ id: c.id, rootId: rootOf(c), groupId: c.groupId || '', line: buildRigPartDetailLine(c, deckMap, s, e) }));
}

function buildRigPartDetailLine(c, deckMap, s, e) {
  {
    const asset = deckMap?.[c.assetId];
    const w = asset?.canvas?.width;
    const h = asset?.canvas?.height;
    // 既定値（scale 1 / rotation 0）は省略してトークンを節約する（凡例に記載）
    const transform = { x: rigNum(c.x ?? 0, 1), y: rigNum(c.y ?? 0, 1) };
    if ((c.scale ?? 1) !== 1) transform.scale = rigNum(c.scale, 4);
    // v7.0.30: 非等方スケールとスキュー（フォアショートニングの静的値）も出す
    if ((c.scaleX ?? 1) !== 1) transform.scaleX = rigNum(c.scaleX, 4);
    if ((c.scaleY ?? 1) !== 1) transform.scaleY = rigNum(c.scaleY, 4);
    if (c.rotation) transform.rotation = rigNum(c.rotation, 2);
    if (c.skewX) transform.skewX = rigNum(c.skewX, 4);
    if (c.skewY) transform.skewY = rigNum(c.skewY, 4);
    if (c.anchorX) transform.anchorX = rigNum(c.anchorX, 2);
    if (c.anchorY) transform.anchorY = rigNum(c.anchorY, 2);
    if (c.flipX) transform.flipX = true;
    if (c.flipY) transform.flipY = true;
    if ((c.opacity ?? 1) !== 1) transform.opacity = rigNum(c.opacity, 3);
    const row = {
      id: c.id,
      ...(c.isRig ? { isRig: true } : {}),
      ...(c.parentId ? { parentId: c.parentId } : {}),
      ...(c.isRig ? {} : { asset: asset?.name || c.assetId }),
      ...(!c.isRig && w && h ? { px: [w, h] } : {}),
      ...(!c.isRig && (c.fitMode || 'contain') !== 'native' ? { fitMode: c.fitMode || 'contain' } : {}),
      z: Math.round(Number(c.zIndex ?? 0) || 0),
      transform,
    };
    const m = c.mask ? normalizeMask(c.mask) : null;
    if (m && m.shape !== 'none') {
      const mm = { shape: m.shape, space: m.space };
      for (const k of ['top', 'right', 'bottom', 'left', 'x', 'y']) if (m[k]) mm[k] = m[k];
      if (m.shape !== 'inset') { mm.w = m.w; mm.h = m.h; }
      if (m.angle) mm.angle = m.angle;
      if (m.invert) mm.invert = true;
      if (m.feather) mm.feather = m.feather;
      row.mask = mm;
    }
    const jc = normalizeJointCut(c.jointCut);
    if (jc) row.jointCut = jc;
    if (c.isRig && c.rigZOrder) row.rigZOrder = true;
    if (c.isRig && Array.isArray(c.poses) && c.poses.length > 0) row.poses = c.poses.map((p) => p.id || p.name).slice(0, 12);
    if (c.isRig && Array.isArray(c.expressions) && c.expressions.length > 0) row.expressions = c.expressions.map((p) => p.id || p.name).slice(0, 12);
    if (c.hidden) row.hidden = true;
    // v7.0.30: 素材差し替え・ばね追従・視差・自動まばたき/口パクの状態もAIに見せる
    // （従来は実データがあるのに詳細行へ出ず、AIがリグの挙動を誤診していた）。
    const swaps = normalizeAssetSwaps(c.assetSwaps);
    if (swaps.length > 0) {
      const shownSwaps = swaps.slice(0, ASSET_SWAP_SUMMARY_MAX);
      const omittedSwaps = swaps.slice(ASSET_SWAP_SUMMARY_MAX);
      row.assetSwaps = {
        count: swaps.length,
        items: shownSwaps.map((sw) => {
          const nm = deckMap?.[sw.assetId]?.name;
          return {
            time: rigNum(sw.time, 3),
            assetId: sw.assetId,
            ...(nm && nm !== sw.assetId ? { name: nm } : {}),
            ...(sw.morph !== undefined ? { morph: sw.morph } : {}),
            ...(sw.morphTo !== undefined ? { morphTo: sw.morphTo } : {}),
          };
        }),
        // v7.0.31 (A-8-④): 省略分は件数に加えて最初と最後の時刻も添える
        ...(omittedSwaps.length > 0
          ? { rest: omittedSwaps.length, restRange: [rigNum(omittedSwaps[0].time, 3), rigNum(omittedSwaps[omittedSwaps.length - 1].time, 3)] }
          : {}),
      };
    }
    if (c.swapMorph) row.swapMorph = normalizeSwapMorph(c.swapMorph); // v8.1.13
    if (normalizeDye(c.dye)) row.dye = normalizeDye(c.dye); // v8.2.0
    const fb = normalizeFlexBone(c.flexBone); // v8.4.0
    if (fb) {
      const { keys, ...fbRest } = fb;
      const inRange = (keys || []).filter((k) => c.startTime + k.time >= s - 0.5 && c.startTime + k.time <= e + 0.5);
      row.flexBone = {
        ...fbRest,
        ...(keys ? { keys: inRange.slice(0, FLEX_KEY_SUMMARY_MAX), keyCount: keys.length } : {}),
      };
    }
    if (c.springFollow?.enabled) {
      const sf = normalizeSpringFollow(c.springFollow);
      row.springFollow = { intensity: rigNum(sf.intensity, 2), lagSec: rigNum(sf.lagSec, 3), maxDeg: rigNum(sf.maxDeg, 1) };
    }
    if (c.parallaxDepth !== undefined && Number(c.parallaxDepth) !== 0) row.parallaxDepth = rigNum(c.parallaxDepth, 3);
    if (c.autoBlink?.enabled) {
      const ab = normalizeAutoBlink(c.autoBlink);
      // v7.0.31 (A-2): 自動制御が使う素材のID（空でないものだけ）も出す。
      // assetSwaps 先がこれらと一致すると自動制御が優先されるため、安全判定に直結する。
      row.autoBlink = {
        ...(ab.openId ? { openId: ab.openId } : {}),
        ...(ab.halfId ? { halfId: ab.halfId } : {}),
        ...(ab.closedId ? { closedId: ab.closedId } : {}),
        intervalSec: rigNum(ab.intervalSec, 2), closeDur: rigNum(ab.closeDur, 3),
      };
    }
    if (c.autoLipSync?.enabled) {
      const al = normalizeAutoLipSync(c.autoLipSync);
      row.autoLipSync = {
        ...(al.openId ? { openId: al.openId } : {}),
        ...(al.halfId ? { halfId: al.halfId } : {}),
        ...(al.closedId ? { closedId: al.closedId } : {}),
        thresholdLow: rigNum(al.thresholdLow, 3), thresholdHigh: rigNum(al.thresholdHigh, 3),
      };
    }
    const kf = summarizeRigKeyframes(c, s, e);
    if (kf) row.keyframes = kf;
    return JSON.stringify(row);
  }
}

function selectRigLinesWithinBudget(items, budget = RIG_DETAIL_CHAR_BUDGET, recentIds = null) {
  const roots = [];
  const byRoot = new Map();
  for (const it of items) {
    if (!byRoot.has(it.rootId)) { byRoot.set(it.rootId, []); roots.push(it.rootId); }
    byRoot.get(it.rootId).push(it);
  }
  // 直近のAI編集履歴で触ったリグ（いま直している最中のキャラ）を先に載せる
  if (recentIds && recentIds.size > 0) {
    const score = (r) => Math.max(-1, ...byRoot.get(r).map((it) => (recentIds.has(it.id) ? recentIds.get(it.id) : -1)));
    const idx = new Map(roots.map((r, i) => [r, i]));
    roots.sort((a, b) => score(b) - score(a) || idx.get(a) - idx.get(b));
  }
  const kept = [];
  const omitted = [];
  let used = 0;
  for (const r of roots) {
    const group = byRoot.get(r);
    const size = group.reduce((n, it) => n + it.line.length + 1, 0);
    if (kept.length === 0 || used + size <= budget) {
      kept.push(...group);
      used += size;
    } else {
      omitted.push({ rootId: r, groupId: group[0].groupId, count: group.length });
    }
  }
  return { kept, omitted };
}

// v7.0.30: 非リグクリップのフィルタ（背景のエフェクト等）を、既定値と違う項目だけに絞る
const LOOP_FILTER_DEFAULTS = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, rgbSplit: 0, glitch: 0, waveDistort: 0, waveFreq: 8, silhouetteColor: '#000000', silhouetteStrength: 0, grayscale: 0, sepia: 0, invert: 0, temperature: 0, vignette: 0, pixelate: 0, glow: 0, posterize: 0, grain: 0 };
function compactNonDefaultFilters(filters) {
  if (!filters || typeof filters !== 'object') return null;
  const norm = normalizeFilters(filters);
  const out = {};
  for (const k of Object.keys(LOOP_FILTER_DEFAULTS)) {
    if (norm[k] !== undefined && norm[k] !== LOOP_FILTER_DEFAULTS[k]) out[k] = norm[k];
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function buildAiLoopPromptPackage({
  audioData,
  clips,
  deckMap,
  deck = null,
  bpm,
  beatOffset = 0,
  rangeStart = 0,
  rangeEnd = null,
  onlyUnlocked = false,
  lockedLanes = [false, false, false, false],
  mutedLanes = [false, false, false, false],
  bgConfig = null,
  soloGroupIds = null,
  targetScopeLabel = '',
  aiEditHistory = [],
  references = [],
  effectSets = null,
  fileNameBase = '', // v8.1.8: 現在の保存ファイル名ベース（あるときだけ文脈に載せる）
  includeFullSpec = false,
  fullSpecText = '',
  appVersion = '',
  aiTextOnly = false,
  stateMark = null, // v8.1.10: 状態の印（app が動画と同じものを渡す。無ければここで作る）
}) {
  const fullDur = Math.max(0.1, audioData?.duration || 0);
  const s = Math.max(0, Math.min(fullDur, Number(rangeStart) || 0));
  // v8.1.10: 確認用動画の上の帯に焼き込まれる印と同じものをテキスト先頭に載せる
  const effStateMark = isAiStateMark(stateMark)
    ? stateMark
    : buildAiStateMark({
        clips,
        deckMap,
        audioData,
        bpm,
        beatOffset,
        stageSize: { width: STAGE_WIDTH, height: STAGE_HEIGHT },
        bgConfig,
        effectSets,
        fileNameBase,
        aiEditHistory,
      });
  const stateMarkBlock = formatAiStateMarkTextBlock(effStateMark, { appVersion: appVersion || APP_VERSION });
  const e =
    rangeEnd === null || rangeEnd === undefined
      ? fullDur
      : Math.max(s + 0.1, Math.min(fullDur, Number(rangeEnd) || fullDur));

  const soloSet = Array.isArray(soloGroupIds) && soloGroupIds.length > 0 ? new Set(soloGroupIds) : null;

  const targetClips = (clips || [])
    .filter((c) => {
      if (soloSet && !soloSet.has(c.groupId)) return false;
      if (onlyUnlocked && lockedLanes[c.lane]) return false;
      return c.endTime >= s - 0.5 && c.startTime <= e + 0.5;
    })
    .sort((a, b) => a.startTime - b.startTime || a.lane - b.lane);

  // Group compact summary so AI input tokens stay super small & focused
  const compactItems = targetClips.map((c) => {
    const asset = deckMap?.[c.assetId];
    const item = {
      id: c.id,
      ...(c.groupId ? { groupId: c.groupId } : {}),
      lane: c.lane,
      startTime: round4(c.startTime),
      endTime: round4(c.endTime),
    };
    // v7.0.30: assetId を常時載せる（従来は素材名が無いときだけ assetName の代わりに出て、
    // 名前がある素材はIDが分からず差し替えパッチが書けなかった）。
    if (c.assetId) item.assetId = c.assetId;
    if (c.textStyle?.text) item.text = c.textStyle.text;
    else item.assetName = asset?.name || c.assetId;
    // v7.0.30: 非リグクリップの座標・スタイルも出す（既定値の項目は省略。
    // リグのパーツは「リグのパーツ詳細」側に transform が出るため、ここでは重ねない）。
    if (!c.isRig && !c.parentId) {
      if (Number(c.x)) item.x = rigNum(c.x, 1);
      if (Number(c.y)) item.y = rigNum(c.y, 1);
      if ((c.scale ?? 1) !== 1) item.scale = rigNum(c.scale, 4);
      const z = Math.round(Number(getClipZIndex(c)) || 0);
      if (z) item.z = z;
      if (c.textStyle) {
        if (c.textStyle.fontSize !== undefined && c.textStyle.fontSize !== null && Number.isFinite(Number(c.textStyle.fontSize))) item.fontSize = Number(c.textStyle.fontSize);
        if (c.textStyle.color) item.color = c.textStyle.color;
        if (c.textStyle.style) item.style = c.textStyle.style;
      }
      const fx = compactNonDefaultFilters(c.filters);
      if (fx) item.filters = fx;
      if (c.audioReactive && typeof c.audioReactive === 'object') {
        const arOut = {};
        for (const k of ['zoom', 'glow', 'glitch', 'shake']) if (Number(c.audioReactive[k])) arOut[k] = rigNum(c.audioReactive[k], 3);
        if (Object.keys(arOut).length > 0) item.audioReactive = arOut;
      }
      if (c.blendMode && c.blendMode !== 'source-over') item.blendMode = c.blendMode;
      // v7.0.31 (A-8-①): KF・アニメーションの有無の目印。痕跡が無いとAIが
      // 静的クリップだと思い込んで transform だけ書く事故になるため、該当時だけ出す。
      const kfCount = Array.isArray(c.keyframes) ? c.keyframes.length : 0;
      if (kfCount > 0) item.kfCount = kfCount;
      if (c.transitionIn && c.transitionIn !== 'cut') item.transition = c.transitionIn;
      if (c.textAnim && c.textAnim !== 'none') item.textAnim = c.textAnim;
      // v7.0.31 (A-8-②): 既定以外の easing が混ざるときだけ種別を出す
      if (kfCount > 0) {
        const kinds = kfEasingKinds(c.keyframes);
        if (kinds) item.easings = kinds;
      }
    }
    if (c.effectSet) item.effectSet = c.effectSet;
    if (c.aiComment) item.aiComment = c.aiComment;
    return item;
  });

  // v7.0.30: 登録済みアセット一覧（タイムライン未配置の差分素材も含む）。
  // 従来は紹介用パッケージ（intro）にしか無く、毎回のループ用ではAIが既存素材の
  // IDを知らないため、差し替え・新規配置のパッチが書けなかった。
  // deck が渡らない呼び出しでは deckMap（登録済み全件のマップ）から作る。
  const assetListSource = Array.isArray(deck) && deck.length > 0 ? deck : Object.values(deckMap || {});
  const assetList = assetListSource
    .filter((d) => d && d.id)
    .map((d) => {
      // v7.0.31 (A-5): px は実寸が取れた画像・動画だけに出す。テキスト・音声は
      // 寸法が判断材料にならず、取れない場合の見かけの寸法（720×960）も出さない。
      const w = Math.round(Number(d.canvas?.width || d.width) || 0);
      const h = Math.round(Number(d.canvas?.height || d.height) || 0);
      const hasPx = w > 0 && h > 0 && !d.isText && !d.isAudio && d.mediaType !== 'audio';
      return {
        id: d.id,
        name: d.name || d.id,
        ...(hasPx ? { px: [w, h] } : {}),
        ...(d.isText ? { isText: true } : {}),
        ...(d.isVideo ? { mediaType: 'video' } : {}),
        ...(d.isAudio ? { mediaType: 'audio' } : {}),
      };
    });

  // v7.0.30: レーンのミュート/ロックと背景色も文脈に含める
  // （「タイムラインにあるのに映っていない＝ミュートだった」の誤診を防ぐ）。
  const mutedLaneList = (Array.isArray(mutedLanes) ? mutedLanes : []).map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  const lockedLaneList = (Array.isArray(lockedLanes) ? lockedLanes : []).map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  const rangeContext = {
    // v7.0.32: ハンドオフ本文側（このJSON）にも版を常時名乗る。受け取り側のAIが
    // 版ごとの仕様・攻略本を引くための目印（Gemini の消費者側検品の指摘）。
    // 呼び出し側が appVersion を渡せばそれを、無ければ自版の APP_VERSION を使う。
    studioVersion: appVersion || APP_VERSION,
    // v8.1.10: 状態の印（確認用動画の STATE 行と同じ値）
    stateMark: {
      hash: effStateMark.hash,
      clipCount: effStateMark.clipCount,
      editCount: effStateMark.editCount,
      ...(effStateMark.fileName ? { fileName: effStateMark.fileName } : {}),
      ...(effStateMark.lastPatch ? { lastPatch: effStateMark.lastPatch } : {}),
    },
    audio: {
      name: audioData?.name || 'audio.wav',
      duration: round4(fullDur),
      bpm: round4(bpm || 128),
      beatOffset: round4(beatOffset || 0),
    },
    range: { startTime: round4(s), endTime: round4(e) },
    stage: [STAGE_WIDTH, STAGE_HEIGHT],
    ...(bgConfig ? { bgConfig: { c1: bgConfig.c1 || '#09090b', c2: bgConfig.c2 || bgConfig.c1 || '#09090b' } } : {}),
    ...(mutedLaneList.length > 0 ? { mutedLanes: mutedLaneList } : {}),
    ...(lockedLaneList.length > 0 ? { lockedLanes: lockedLaneList } : {}),
    ...(soloSet ? { activeGroupIds: Array.from(soloSet), scopeLabel: targetScopeLabel || '指定グループのみ' } : {}),
    ...(effectSets && Object.keys(normalizeEffectSets(effectSets)).length > 0 ? { effectSets: normalizeEffectSets(effectSets) } : {}),
    ...(sanitizeFileNameBase(fileNameBase) ? { fileNameBase: sanitizeFileNameBase(fileNameBase) } : {}),
    clipsInRange: compactItems,
  };

  // v6.18.49: リグのパーツ詳細（位置・回転の中心・親子・マスク・キーフレーム要約）
  const recentRigIds = new Map();
  normalizeAiEditHistory(aiEditHistory).slice(-12).forEach((h, i) => {
    (h.clipComments || []).forEach((cc) => { if (cc?.id) recentRigIds.set(cc.id, i); });
  });
  const rigSel = selectRigLinesWithinBudget(buildRigPartDetailLines(targetClips, deckMap, s, e, clips), RIG_DETAIL_CHAR_BUDGET, recentRigIds);
  const rigLines = rigSel.kept.map((it) => it.line);
  const rigOmittedNote = rigSel.omitted.length === 0 ? '' : `
- **文字数を抑えるため、次のリグの詳細は省略しました**: ${rigSel.omitted.map((o) => `${o.rootId}（${o.groupId || 'グループなし'}・${o.count}パーツ）`).join(' / ')}。これらを直す必要があるときは、ユーザーに「AIループ調整で対象グループを絞ってからプロンプトをコピーし直す」よう頼んでください。`;
  const rigDetailBlock = rigLines.length === 0 ? '' : `

### リグのパーツ詳細 (${rigLines.length}件・位置・回転の中心・キーフレーム)
- 1行1パーツ。\`transform.x/y\` は**ピボット（回転の中心）の位置**で、子パーツは親のピボットが原点（親の回転・拡大・反転が掛かる）。\`rotation\` は正が時計回り（度）。
- \`anchorX/anchorY\` は画像中心からのピボットのずれ（画像の幅・高さに対する%、-50〜50）。\`px\` は素材の原寸 [幅, 高さ]（\`fitMode: "native"\` なら原寸のまま描かれる）。例: px [172,237]・anchorX -23.8 → ピボットは中心から左へ 172×0.238 ≈ 41px。
- \`transform\` で省略された \`scale\` / \`scaleX\` / \`scaleY\` は 1、\`rotation\` / \`skewX\` / \`skewY\` は 0。パーツの \`fitMode\` は省略時 \`"native"\`。\`z\` は重なり順（大きいほど手前。親リグに \`rigZOrder\` があればリグ内の順）。\`mask\` の top/right/bottom/left/x/y/w/h は画像の幅・高さに対する%。\`space: "self"\` は画像の向きのまま切る。
- **キーフレームがあるパーツは、表示上 \`transform\` の x/y/scale/rotation ではなくキーフレームの値が使われます。** 位置や角度を直すときはキーフレームも直してください（全部書き直さなくても \`keyframesEdit\` で一括変更できます。下の「キーフレームの一括変更」参照）。
- \`keyframes.sameInAll\` は全キーフレームで同じ値、\`range\` は最小〜最大、\`inRange\` は対象区間の中（前後1個を含む）の値（\`time\` はクリップ開始からの相対秒）。キーフレームの全件は省略しています（全件が必要ならプロジェクトZIPの \`project.json\` を頼んでください）。
- \`keyframes.zIndex.transitions\` は重なり順の切り替わり（[クリップ開始からの相対秒, z] の列。値が変わる点と、同値が続く区間の両端を載せ、同じ値が3点以上続く中間点だけを省きます。残りは \`rest\` 件で \`restRange\` はその最初と最後の時刻）。zIndex は既定で線形補間され、描画時に整数化されます。キーフレーム／クリップの \`zMode\` が \`"step"\` の区間は、到達した瞬間に切り替わります。\`"step"\` の区間が1つでもある場合は、要約に \`zMode: "step"\` が付きます。
- \`keyframes.easings\` はそのパーツのキーフレームが使うイージングの種別です（すべて既定の \`easeOut\` のときは省略されます）。
- \`assetSwaps\` があるパーツは、表示素材がクリップ開始からの相対秒 \`time\` で \`assetId\` の素材へ切り替わります（表情・顔角度の差し替え。items は先頭のみ、残りは \`rest\` 件で \`restRange\` はその最初と最後の時刻）。\`springFollow\` は親の動きへの遅れ追従（物理の揺れ）、\`parallaxDepth\` は視差の深さ（-1〜1）、\`autoBlink\` / \`autoLipSync\` は自動まばたき／口パクが有効なパーツとその主要パラメータです（要約には自動制御が使う素材の \`openId\` / \`halfId\` / \`closedId\` も、割り当てがあるものだけ載ります）。\`swapMorph\` は絵の切り替えを変形でつなぐ設定（v8.1.13。\`duration\` 秒かけて次の絵になり、子パーツも一緒に動く）、\`items[].morph\` は切替ごとの秒数（0＝カット）、\`items[].morphTo\` は途中で止める割合です。${rigOmittedNote}
\`\`\`json
${rigLines.join('\n')}
\`\`\`

### キーフレームの一括変更（\`keyframesEdit\`・v6.18.49）
\`keyframes\` は配列まるごと置き換えなので、全件を知らないと書けません。代わりに \`clips[]\` に \`keyframesEdit\` を書くと、既存のキーフレームの値だけを変えられます（時間・個数・イージングはそのまま）。
\`\`\`json
{ "id": "part-arm-l", "transform": { "anchorX": -23.8, "anchorY": 31 },
  "keyframesEdit": [
    { "set": { "x": -21, "y": 150 } },
    { "add": { "rotation": 20 } },
    { "fromTime": 36, "toTime": 40, "add": { "rotation": 84 } }
  ] }
\`\`\`
- \`set\` は値を置き換え、\`add\` は足し算。使える項目: x / y / scale / scaleX / scaleY / rotation / skewX / skewY / opacity。
- \`fromTime\` / \`toTime\`（クリップ開始からの相対秒・両端を含む）を省くと全キーフレームが対象。上から順に適用されます。
- キーフレームが無いパーツでは \`transform\` の値に適用されます（範囲指定は無視）。
- 同じパッチに \`keyframes\` 配列もある場合は、置き換えた後の配列に適用されます。`;

  // v7.0.35: ループ用ハンドオフの凡例に、列挙値の全候補を常時掲載する。
  // .34 ではグループパッチZIPの解説書（buildDynamicGroupPatchAiGuide）にだけ
  // 常時化が入り、毎回のループ用ハンドオフには候補一覧が無く、受け取り側のAIが
  // 使える値をコードから調べる必要があった。候補は実集合（TRANSITIONS /
  // TEXT_ANIMATIONS / BLEND_MODES / TEXT_STYLE_IDS）から生成し、VALID 集合と
  // ずれないようにする。
  const enumLegendBlock = `### 使える値の一覧（列挙値の全候補・プロジェクトで使われていなくても常時掲載）
- \`transitionIn\`（入り演出）: ${TRANSITIONS.map((t) => `\`"${t.id}"\``).join(' | ')}
- \`blendMode\`（合成モード）: ${BLEND_MODES.map((b) => `\`"${b.id}"\``).join(' | ')}
- \`textAnim\`（文字アニメ）: ${TEXT_ANIMATIONS.map((t) => `\`"${t.id}"\``).join(' | ')}
- \`textStyle.style\`（文字装飾スタイル）: ${TEXT_STYLE_IDS.map((s) => `\`"${s}"\``).join(' | ')}
- \`easing\`（キーフレーム補間）: ${EASING_ENUM_ORDER.map((s) => `\`"${s}"\``).join(' | ')}（\`cubicOut\` は \`easeOut\` と同一の別名）
- \`frameStyle\`（枠線＋影・画像/動画/MIDIステージのクリップのみ）: \`{ "borderWidth": 0〜64, "borderColor": "#ffffff", "borderRadius": 0〜128, "shadowBlur": 0〜128, "shadowOffsetX": -256〜256, "shadowOffsetY": -256〜256, "shadowColor": "rgba(0,0,0,0.45)" }\`（色は \`#rrggbb\` / \`rgba()\`、パッチではキー単位マージ・\`null\` で除去）
- \`backdropBlur\`（すりガラス・全クリップ種別）: \`{ "px": 0〜40, "tint": 0〜100 }\`（下層をぼかしてクリップ形状で戻す背景ぼかし＋乳白ティント。パッチではキー単位マージ・\`null\` で除去）
- \`filters\` の追加項目（v8.1.3・KF補間対応）: \`grayscale\` 0〜100% / \`sepia\` 0〜100% / \`invert\` 0〜100% / \`temperature\` -100〜+100 / \`vignette\` 0〜100% / \`pixelate\` 0〜40px / \`glow\` 0〜100% / \`posterize\` 2〜16（0で無効） / \`grain\` 0〜100%
- \`posterizeFps\`（コマ落とし・v8.1.6）: 数値 1〜60（例: 8 / 12 / 15 / 24）。KF補間と \`transitionIn\` の進行を \`floor(t × fps) / fps\` で評価する（パッチでは数値で上書き・\`null\` で除去）
- \`beatMod\`（拍連動・v8.1.6）: \`{ "type": "bounce" | "pulse" | "spin", "amount": 数値, "perBeat": 1〜16（省略時1） }\`（bounce の amount は px 0〜400・省略時24、pulse は % 0〜200・省略時20、spin は 度/拍 -720〜720・省略時90。プロジェクトの bpm / beatOffset に同期。パッチではキー単位マージ・\`null\` で除去）
- \`textStyle\` のハードシャドウ（v8.1.6）: \`shadowOffsetX\` / \`shadowOffsetY\`（-256〜256px）+ \`shadowColor\`（\`#rrggbb\` / \`rgba()\`、省略時 \`rgba(0,0,0,0.55)\`）。ぼかしなしのオフセット影（パッチでは textStyle のキー単位マージ）
- エフェクトセット（v8.1.7）: クリップ直下 \`effectSet: "名前"\` で順序付きエフェクト列を適用（テキスト・画像・動画共通、textStyle の中ではない）。組み込み「パチンコフォント化」「太フチ字幕」「網点レトロ」「ステッカー化」「ゼリー化」。プロジェクト定義はトップレベル \`effectSets: { 名前: [{type, ...}] }\`（同名はプロジェクト定義が優先、パッチでは名前単位上書き・null 削除、クリップの effectSet は文字列上書き・null 除去）。型: letterSpacing / weightBoost（テキスト）/ dilate / halftone / outline / outline2 / shadow / grayscale / sepia / invert / temperature / vignette / pixelate / glow / posterize / grain / blur / silhouette（画像・動画）/ jellyWobble / wave（変形・全種別）。未知の名前は警告してセットなし、合わない型は警告して飛ばす。セットは上部メニューの「エフェクト制作」でも手で作って登録できる（v8.1.9）
- \`fileNameBase\`（保存ファイル名のベース・v8.1.8）: トップレベルの任意文字列。書くと保存名が \`{ベース}_{YYYYMMDD_HHMM}.zip\` / \`.json\`（分割パートは \`{ベース}_part{n}of{N}_...zip\`）になり、未設定なら従来の \`vermilion_project_{日時}\` 形式で項目自体も保存されない。パッチでは文字列上書き・\`null\` で除去。新規プロジェクトでは内容が分かる名前（曲名・作品名）を最初から入れること
- ここに無い値を書くと、既定値への置き換え／未適用として適用時警告が出ます（黙って通ることはありません）。

`;

  const assetListBlock = assetList.length === 0 ? '' : `### 登録済みアセット一覧 (${assetList.length}点・タイムライン未配置の差分素材も含む)
- パッチで素材を指すときは \`id\` を使ってください。\`px\` は素材の原寸 [幅, 高さ]（実寸が取れた画像・動画のみ。テキスト・音声には付きません）。
- ここにある素材は、タイムラインにまだ置かれていないもの（表情違い・別角度など）も含め、既存素材として \`assetSwaps\` や新規クリップに使えます。
\`\`\`json
${assetList.map((a) => JSON.stringify(a)).join('\n')}
\`\`\`

`;

  // v7.0.1: AIループ用プロンプトにもリファレンス一覧＋本文を載せる。
  const referencesBlock = buildReferencesAiBlock(references);
  const scopeHeader = soloSet
    ? `【対象限定: ${targetScopeLabel || Array.from(soloSet).join(', ')} のみ有効化】\n`
    : '';
  const sampleGroupIds = soloSet ? JSON.stringify(Array.from(soloSet)) : '["grp-chorus1"]';

  return `${stateMarkBlock}${scopeHeader}添付のAI確認用動画（${s.toFixed(1)}s〜${e.toFixed(1)}s）の音声・波形・字幕・演出タイミングを確認し、気になる箇所やズレを修正してください。

出力は以下のいずれかの形式で返してください（アプリに貼付または読込すると自動適用＋指定設定での動画書き出しが即開始されます）：
1. **差分パッチJSON（\`vermilion-studio-patch\`）**（テキスト修正・タイミング調整のみの場合）
2. **差分パッチ＋アセット同梱ZIP（\`patch.json\` + \`assets/\`）**（新規画像/動画/SE素材も追加・差し替えする場合）
- 返却JSONに \`"exportRequest"\` を含めると、適用直後にそのグループ/シーン・開始終了秒・画質（\`"high"\` = 720p高精細）で自動書き出しが始まります。
${aiTextOnly
    ? `- **確認用動画の画像設定: 現在「画像OFF（textOnly）」です** — アプリ側の「文字特化（背景省略）」設定がONになっています。\`exportRequest\` で \`textOnly\` を指定しないと、この設定がそのまま引き継がれて、背景・画像のない文字だけの動画が書き出されます。絵ありで確認したいときは \`"textOnly": false\` を必ず明示してください。`
    : `- **確認用動画の画像設定: 現在「画像ON」です** — \`exportRequest\` で \`textOnly\` を指定しなければ、絵ありで書き出されます（文字だけの動画にしたいときだけ \`"textOnly": true\` を指定してください）。`}

### 返却JSONフォーマット例（patch.json / 貼付JSON共通・変更ごとのコメント引き継ぎ対応）
- **重要（次回新規セッションへの引き継ぎ）**: 全体（トップレベル）・\`groups[gid]\`・\`clips[]\`・\`addClips[]\` のそれぞれに \`"aiComment"\`（変更意図や調整内容のメモ）を付けて返してください。アプリ側で自動保存され、次回別のAIセッションへ引き継がれます。
\`\`\`json
{
  "format": "vermilion-studio-patch",
  "aiComment": "サビ1の字幕ズレを修正し、強調文字を少し拡大",
  "audio": { "name": ${JSON.stringify(audioData?.name || 'audio.wav')}, "duration": ${round4(fullDur)} },
  "groups": {
    "grp-line-35": { "startTime": 172.08, "endTime": 174.35, "aiComment": "歌唱の入りに合わせて0.12秒前倒し" }
  },
  "clips": [
    { "id": "lyr-45-zh", "textStyle": { "text": "修正後テキスト" }, "aiComment": "誤字修正＆視認性アップ" }
  ],
  "aiGuide": {
    "badge": "AIからの案内",
    "title": "修正パッチを作成しました！",
    "summary": "サビ1のタイミングと字幕を修正しました",
    "nextStep": "再生して確認し、OKなら次のシーンの確認用動画を書き出して送ってください",
    "actions": [
      { "cmd": "playPreview", "label": "▶ 再生して確認" },
      { "cmd": "exportAiVideo", "label": "▶ 確認用動画を書き出す", "params": { "startTime": ${round4(s)}, "endTime": ${round4(e)}, "quality": "high" } }
    ]
  },
  "exportRequest": {
    "autoStart": true,
    "mode": "ai-debug",
    "startTime": ${round4(s)},
    "endTime": ${round4(e)},
    "groupIds": ${sampleGroupIds},
    "quality": "high",
    "fps": 12
  }
}
\`\`\`

### パッチの反映方法 早見表（マージ／全置換）
- \`clips[]\`（idで照合）: **部分マージ**。書いたフィールドだけが変わり、書かなかったフィールド・クリップはそのまま残ります。
- \`clips[].transform\` / \`textStyle\` / \`autoBlink\` / \`frameStyle\` / \`backdropBlur\` / \`beatMod\` / \`swapMorph\` などのオブジェクト: **キー単位のマージ**（書いたキーだけ上書き）。\`frameStyle\` / \`backdropBlur\` / \`beatMod\` / \`swapMorph\` は \`null\` を書くと除去されます。\`posterizeFps\` は数値で上書き、\`null\` で除去されます。
- \`clips[].keyframes\`: **配列の全置換**。全件を書く必要があります（一部だけ変えるなら \`keyframesEdit\` を使ってください）。
- \`clips[].keyframesEdit\`: 既存キーフレームの**値だけ**を変更（時間・個数・イージングは変わりません）。
- \`clips[].colorKeys\`: **配列の全置換**。
- \`clips[].flexBone\`（しなるボーン）: 項目ごとのマージ（\`lag\` の中も）。\`points\` / \`bends\` / \`keys\` / \`alt\` は**配列の全置換**。\`null\` で除去。
- \`clips[].dye\`（この色に染める）: \`enabled\` は単独で変更でき、\`colors\` は**配列の全置換**。\`null\` で除去。
- \`clips[].mask\`: **キー単位のマージ**（書いたキーだけ上書き）。
- \`clips[].assetSwaps\` / \`expressions\` / \`poses\`: **配列の全置換**。
- \`addClips[]\`: 新規クリップとして**追加**されます。ただし同じIDのクリップが既にある場合は、重複追加せず**置き換え**になります（適用時警告が出ます。同じパッチを2回適用しても結果は変わりません）。
- \`groups\`: グループごとに、書いたフィールドだけ**マージ**。ただし \`aiComment\` はグループのメモとして履歴に記録されるだけで、各クリップの \`aiComment\` には伝播しません。
- \`stills\`: **全置換**。\`stillsMode: "merge"\` を付けると既存を保持して新規分だけ追加されます。
- \`references\`: **全置換**。
- 書かなかったトップレベルの項目は変更されません。

${enumLegendBlock}${AI_ASSET_ADD_GUIDE_SHORT_MD}

### 返答時のガイド（ユーザーへの案内）
- 専門用語は使わず、**①何を直したか**、**②アプリの「AIループ調整（シンプルモード）」にそのまま貼る／読み込む手順**、**③次に確認してほしいポイント** を分かりやすく案内してください。
${(() => {
  const hist = normalizeAiEditHistory(aiEditHistory).slice(-12);
  if (hist.length === 0) return '';
  const lines = hist.map((h, idx) => {
    const parts = [];
    if (h.summary) parts.push(`要約: ${h.summary}`);
    const gEntries = Object.entries(h.groupComments || {});
    if (gEntries.length > 0) {
      parts.push('グループ別: ' + gEntries.map(([gid, c]) => `${gid}="${c}"`).join(' / '));
    }
    if (Array.isArray(h.clipComments) && h.clipComments.length > 0) {
      parts.push('クリップ別: ' + h.clipComments.map((cc) => `${cc.id}="${cc.comment}"`).join(' / '));
    }
    const st = h.stats || {};
    const statTag = `更新${st.updatedClips || 0}・追加${st.addedClips || 0}・削除${st.deletedClips || 0}`;
    return `${idx + 1}. [${h.timestamp || '日時不明'}] (${statTag}) ${parts.join(' | ') || '設定更新'}`;
  });
  return `
### これまでのAIループ編集履歴（直近${hist.length}件・新規セッション引き継ぎ用）
${lines.join('\n')}
`;
})()}
${referencesBlock ? `### リファレンス（同梱ドキュメント）\n${referencesBlock}\n` : ''}${assetListBlock}### 対象区間の現在のクリップ定義 (${compactItems.length}件・1クリップ1行)
- \`studioVersion\` は、このハンドオフを生成したスタジオの版です（仕様や攻略本はこの版のものを参照してください）。\`stateMark\` は先頭の「状態の印」と同じ値（状態ハッシュ・クリップ総数・AI編集履歴の件数・開いたファイル・最後に適用したAIパッチ）で、確認用動画の上の帯の STATE 行と照合するためのものです（v8.1.10）。\`stage\` はステージ寸法 [幅, 高さ] px（プロジェクトごとに変わります。既定は 720×1280。座標はこの寸法に対する中心原点の論理座標で、パッチの \`stage: {width, height}\` でサイズだけ変更もできますがクリップの座標は変換されません）、\`bgConfig\` は背景色、\`mutedLanes\` / \`lockedLanes\` はミュート中／ロック中のレーン番号です（ミュート中のレーンは確認用動画に映りません）。\`mutedLanes\` / \`lockedLanes\` は、該当するレーンが無い場合はキー自体を省略します。ロックは手作業の編集を防ぐためのもので、パッチの適用はロック中のレーンのクリップにもそのまま効きます。
- 非リグクリップの \`x\` / \`y\` はステージ中心からの位置、\`scale\` は拡大率、\`z\` は重なり順（省略時は x=0 / y=0 / scale=1 / z=0）。テキストは \`fontSize\` / \`color\` / \`style\`、エフェクトが掛かったクリップは \`filters\`（既定値と違う項目だけ）も載ります。キーフレームがあるクリップには \`kfCount\`（件数）、既定以外の入り演出には \`transition\`、文字アニメには \`textAnim\`、既定（\`easeOut\`）以外のイージングが混ざるクリップには \`easings\`（種別の列挙）が付きます（いずれも該当するときだけ）。
\`\`\`json
${compactRangeContextJson(rangeContext)}
\`\`\`${rigDetailBlock}${
  includeFullSpec && fullSpecText
    ? `

================================================================
# VERMILION STUDIO 全仕様リファレンス（新規セッション引き継ぎ用${appVersion ? ` / v${appVersion}` : ''}）
================================================================
${fullSpecText}`
    : ''
}`;
}

export async function exportProjectZip({
  audioData,
  deck,
  clips,
  bpm,
  beatOffset = 0,
  quantizeEnabled = true,
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  lockedLanes = [false, false, false, false],
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  exportConfig = { fps: EXPORT_FPS, bitrate: 6_000_000 },
  compressAudioToAac = true,
  groupNames = {},
  effectSets = {},
  fileNameBase = '', // v8.1.8: 保存ファイル名のベース（空なら従来名）
  assetGroups = [],
  sceneGroups = [],
  stills = [],
  references = [],
  aiEditHistory = [],
  splitGroups = false,
  splitInfo = null, // v7.0.22: project.json へ残す分割パート情報
  audioCache = null, // v7.0.29: { descriptor, frames } ゲート通過済みの AAC キャッシュ
  catalog = null, // v7.0.22: ZIPルートへ catalog.json を同梱する
  fileNameOverride = null, // v7.0.22: 生成ファイル名の指定（分割パート等）
  onProgress,
}) {
  if (!audioData) {
    throw new Error('保存する音源データがありません');
  }

  const report = async (progress, step, detail = '') => {
    onProgress?.({ progress, step, detail });
    await yieldToUiFrame();
  };

  await report(0.04, '音源データを準備中...', audioData.name || 'audio');

  const zip = new JSZip();
  const assetsFolder = zip.folder('assets');

  let audioBlob = null;
  let audioExt = 'wav';
  let originalSizeBytes = 0;

  let sniffed = null;
  if (audioData.file instanceof Blob) {
    audioBlob = audioData.file;
    originalSizeBytes = audioData.file.size || 0;
    sniffed = await sniffAudioContainer(audioData.file);
    audioExt = sniffed?.ext || getExtensionFromName(audioData.file.name, 'wav');
  }
  // v6.20.27: 区間連結トラック（2区間以上）は下で区間ごとに書き出す。
  const mainSegmentsForSave = getMainSegments(audioData);
  const isSegmentedTrack = Boolean(mainSegmentsForSave && mainSegmentsForSave.length > 1);

  const mimeLower = String(audioData.file?.type || '').toLowerCase();
  // v6.18.7: そのまま保存してよいのは、iPhone Safari でも読める圧縮音声（AAC / MP3）だけ。
  // MP4系は「音声だけ」に見えるビットレート（48KB/秒以下）のときだけそのまま使う（動画から読み込んだ音源は音声だけに変換）。
  const bytesPerSec = originalSizeBytes / Math.max(1, Number(audioData.duration) || 1);
  const keepAsIs =
    Boolean(audioBlob) &&
    // v8.0.0: MIDI メインは .mid バイト列をそのまま保存する
    // (ベイク済み PCM を AAC 化してしまうと MIDI として復元できない)。
    (audioData.kind === 'midi' ||
      (!mimeLower.startsWith('video/') &&
        (sniffed
          ? sniffed.kind === 'mp3' || sniffed.kind === 'aac' || (sniffed.kind === 'mp4' && bytesPerSec <= 48_000)
          : !['wav', 'wave', 'aif', 'aiff', 'pcm', 'flac', 'bin'].includes(audioExt) && !/wav|aiff|pcm|flac/.test(mimeLower))));
  const isUncompressedAudio = !keepAsIs;
  let convertedAudioFile = null;

  let audioCompressionSummary = '';

  if (compressAudioToAac && isUncompressedAudio && audioData.audioBuffer) {
    const rawWavBytes =
      originalSizeBytes > 0
        ? originalSizeBytes
        : audioData.audioBuffer.length * Math.max(1, audioData.audioBuffer.numberOfChannels) * 2 + 44;
    await report(
      0.08,
      sniffed?.lossless || !sniffed ? 'WAV音源を軽量AAC (.m4a) に圧縮中...' : '音源をiPhoneでも読めるAAC (.m4a) に変換中...',
      `元サイズ ${(rawWavBytes / (1024 * 1024)).toFixed(1)} MB`
    );
    // v6.16.0: 書き出しモジュールは保存時にだけ読み込む（起動を軽くする）
    const { encodeAudioBufferToM4aBlob } = await import('./exporter.js?ver=8.4.2');
    const m4aBlob = await encodeAudioBufferToM4aBlob(audioData.audioBuffer, {
      bitrate: 160_000,
      onProgress: (p, det) => {
        onProgress?.({
          progress: 0.08 + p * 0.34,
          step: 'WAV音源を軽量AAC (.m4a) に圧縮中...',
          detail: det || '',
        });
      },
    });
    if (m4aBlob && m4aBlob.size > 1024 && (m4aBlob.size < rawWavBytes || !sniffed?.lossless)) {
      audioBlob = m4aBlob;
      audioExt = 'm4a';
      // 変換結果を呼び出し元へ返し、次回からはこのAACをそのまま使う（毎回の再圧縮をしない）
      convertedAudioFile = new File([m4aBlob], `${String(audioData.name || 'audio').replace(/\.[^.]+$/, '')}.m4a`, { type: 'audio/mp4' });
      audioCompressionSummary = `音源AAC圧縮: ${(rawWavBytes / (1024 * 1024)).toFixed(1)}MB→${(
        m4aBlob.size /
        (1024 * 1024)
      ).toFixed(1)}MB`;
    }
  }

  if (!audioBlob && !isSegmentedTrack) {
    await report(0.25, 'WAV音源を生成中...');
    audioBlob = audioBufferToWavBlob(audioData.audioBuffer);
    audioExt = 'wav';
  }

  const safeAudioBase = sanitizeFileSegment(
    String(audioData.name || 'audio').replace(/\.[^.]+$/, ''),
    'audio'
  );
  // v6.20.27: 区間連結トラックは区間ごとにファイルを書き、project.json の
  // audio.files[] に並べる。audio.file（audioRelPath）は先頭区間を指すので、
  // files を知らない旧版でも先頭区間だけは読める。
  let audioRelPath = `assets/${safeAudioBase}.${audioExt}`;
  let audioFilesMeta = null;
  if (isSegmentedTrack) {
    audioFilesMeta = [];
    for (let i = 0; i < mainSegmentsForSave.length; i++) {
      const seg = mainSegmentsForSave[i];
      const segBlob = seg.file instanceof Blob ? seg.file : await ensureSegmentBytes(seg);
      if (!segBlob) {
        throw new Error(`音源の区間 ${i + 1} のデータを取得できませんでした`);
      }
      const segExt = getExtensionFromName(seg.name || audioData.name || '', audioExt);
      const segFileName = `${safeAudioBase}_${String(i + 1).padStart(2, '0')}.${segExt}`;
      assetsFolder.file(segFileName, segBlob);
      audioFilesMeta.push({
        file: `assets/${segFileName}`,
        name: seg.name || audioData.name || segFileName,
        duration: seg.duration,
      });
    }
    audioRelPath = audioFilesMeta[0].file;
  } else {
    assetsFolder.file(`${safeAudioBase}.${audioExt}`, audioBlob);
  }

  const normalizedAudioName =
    audioExt === 'm4a' && /\.(wav|wave|aif|aiff|pcm|flac)$/i.test(String(audioData.name || ''))
      ? String(audioData.name).replace(/\.[^.]+$/, '.m4a')
      : audioData.name;

  const usedPaths = new Set([audioRelPath]);
  if (audioFilesMeta) {
    for (const f of audioFilesMeta) usedPaths.add(f.file);
  }
  const assetsManifest = [];
  // v7.0.23 (audit F3): IDs whose entity really landed in the ZIP.
  // The catalog is reconciled against this set before writing, so a
  // broken asset (SE with no bytes, video with no mediaBlob, image
  // with no canvas) is never claimed as included. The manifest
  // entry itself is kept so the asset ID survives a reload.
  const writtenAssetIds = new Set();
  const lostImages = []; // v8.1.12: 絵の中身が失われていて直せなかった素材の名前
  const totalDeck = Math.max(1, deck.length);

  for (let i = 0; i < deck.length; i++) {
    const item = deck[i];
    const frac = 0.45 + ((i + 1) / totalDeck) * 0.30;
    const baseName = `${String(i + 1).padStart(2, '0')}_${sanitizeFileSegment(item.name, item.id)}`;

    if (item.mediaType === 'midi' && (item.midiBytes || item.isMainMidiMirror)) {
      // v8.0.0: MIDI ステージ素材。メイン MIDI のミラーは実体を
      // audio.file (メイン音源の .mid) と共有するため二重に書かず、
      // manifest の file でメイン音源パスを指す。独立素材は自分の
      // .mid バイト列とパート設定を manifest に持つ。
      await report(frac, `MIDIステージ素材を書き出し中 (${i + 1}/${deck.length})...`, item.name || item.id);
      if (item.isMainMidiMirror) {
        writtenAssetIds.add(String(item.id));
        assetsManifest.push({
          id: item.id,
          name: item.name,
          file: audioRelPath,
          mediaType: 'midi',
          isMainMidi: true,
          duration: round4(item.duration || 1),
          ...(item.midiBg && item.midiBg !== 'night' ? { midiBg: item.midiBg } : {}),
        });
      } else {
        let fileName = `${baseName}.mid`;
        let relPath = `assets/${fileName}`;
        let dupCounter = 2;
        while (usedPaths.has(relPath)) {
          fileName = `${baseName}_${dupCounter}.mid`;
          relPath = `assets/${fileName}`;
          dupCounter++;
        }
        usedPaths.add(relPath);
        assetsFolder.file(fileName, item.midiBytes);
        writtenAssetIds.add(String(item.id));
        assetsManifest.push({
          id: item.id,
          name: item.name,
          file: relPath,
          mediaType: 'midi',
          duration: round4(item.duration || 1),
          midiSettings: normalizeMidiSettings(item.midiSettings),
          ...(item.midiBg && item.midiBg !== 'night' ? { midiBg: item.midiBg } : {}),
        });
      }
    } else if (item.isVideo && item.mediaBlob) {
      await report(frac, `動画クリップ素材を書き出し中 (${i + 1}/${deck.length})...`, item.name || item.id);
      const ext = item.mediaExt || 'mp4';
      let fileName = `${baseName}.${ext}`;
      let relPath = `assets/${fileName}`;
      let dupCounter = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dupCounter}.${ext}`;
        relPath = `assets/${fileName}`;
        dupCounter++;
      }
      usedPaths.add(relPath);
      assetsFolder.file(fileName, item.mediaBlob);
      writtenAssetIds.add(String(item.id));
      assetsManifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        mediaType: 'video',
        isVideo: true,
        duration: round4(item.duration || 1),
        width: item.canvas?.width || STAGE_WIDTH,
        height: item.canvas?.height || STAGE_HEIGHT,
      });
    } else if (item.isAudio) {
      await report(frac, `SE音声素材を書き出し中 (${i + 1}/${deck.length})...`, item.name || item.id);
      // v6.20.7: deferred assets must materialize their ZIP entry before
      // packing, otherwise the saved ZIP would reference a missing file.
      if (item.entryRef && !item.mediaBlob) await ensureAudioBlob(item);
      const sfxBlob = item.mediaBlob || (item.audioBuffer ? audioBufferToWavBlob(item.audioBuffer) : null);
      const ext = item.mediaBlob ? (item.mediaExt || 'wav') : 'wav';
      let fileName = `${baseName}.${ext}`;
      let relPath = `assets/${fileName}`;
      let dupCounter = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dupCounter}.${ext}`;
        relPath = `assets/${fileName}`;
        dupCounter++;
      }
      usedPaths.add(relPath);
      if (sfxBlob) {
        assetsFolder.file(fileName, sfxBlob);
        writtenAssetIds.add(String(item.id));
      }
      assetsManifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        mediaType: 'audio',
        isAudio: true,
        duration: round4(item.duration || 1),
      });
    } else {
      await report(frac, `素材画像を書き出し中 (${i + 1}/${deck.length})...`, item.name || item.id);
      // A video with no mediaBlob reaches here and only its
      // placeholder canvas can be written — that is NOT the video
      // entity, so it stays out of writtenAssetIds. An image with
      // no canvas writes nothing (previously this threw and lost
      // the whole save).
      const pngBlob = await deckItemToPngBlob(item, lostImages);
      let fileName = `${baseName}.png`;
      let relPath = `assets/${fileName}`;
      let dupCounter = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dupCounter}.png`;
        relPath = `assets/${fileName}`;
        dupCounter++;
      }
      usedPaths.add(relPath);
      if (pngBlob) {
        assetsFolder.file(fileName, pngBlob);
        if (!item.isVideo) writtenAssetIds.add(String(item.id));
      }

      assetsManifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        width: item.canvas?.width || (item.isText ? TEXT_CARD_WIDTH : STAGE_WIDTH),
        height: item.canvas?.height || (item.isText ? TEXT_CARD_HEIGHT : STAGE_HEIGHT),
        ...(item.isText ? { isText: true, textStyle: normalizeTextStyleForSave(item.textStyle) } : {}),
      });
    }
  }

  // v6.20.39: リファレンス（同梱ドキュメント）を references/ へ書き出す。
  // テキストは文字列、画像は Blob のまま。内容を持たない画像項目
  // （参照だけの壊れた項目）は書き出さず、manifest にも入れない。
  const normalizedReferences = normalizeReferences(references);
  const referencesManifest = new Map();
  if (normalizedReferences.length > 0) {
    const referencesFolder = zip.folder('references');
    const usedRefPaths = new Set();
    normalizedReferences.forEach((entry, i) => {
      const writable =
        entry.kind === 'text' ? typeof entry.text === 'string' : entry.blob instanceof Blob;
      if (!writable) return;
      let relPath = referenceFilePath(entry, i);
      let dup = 2;
      while (usedRefPaths.has(relPath)) {
        relPath = referenceFilePath(entry, i).replace(/(\.[^.]+)$/, `_${dup}$1`);
        dup++;
      }
      usedRefPaths.add(relPath);
      const leaf = relPath.split('/').pop();
      referencesFolder.file(leaf, entry.kind === 'text' ? entry.text : entry.blob);
      referencesManifest.set(entry.id, relPath);
    });
  }

  await report(0.78, splitGroups ? 'グループ別パッチJSONとproject.jsonを生成中...' : 'project.json と仕様ガイドを生成中...');
  const deckMapLocal = {};
  (deck || []).forEach((item) => {
    deckMapLocal[item.id] = item;
  });

  let baseClipsForProject = clips;
  let groupFilesManifest = null;

  if (splitGroups) {
    const groupedMap = new Map();
    const ungrouped = [];
    (clips || []).forEach((c) => {
      if (c.groupId) {
        if (!groupedMap.has(c.groupId)) groupedMap.set(c.groupId, []);
        groupedMap.get(c.groupId).push(c);
      } else {
        ungrouped.push(c);
      }
    });

    if (groupedMap.size > 0) {
      baseClipsForProject = ungrouped;
      groupFilesManifest = [];
      const groupsFolder = zip.folder('groups');
      const usedGroupPaths = new Set();
      let gIdx = 0;

      for (const [gid, gClips] of groupedMap.entries()) {
        gIdx++;
        const gName = String(groupNames?.[gid] || '').trim();
        const labelSeg = sanitizeFileSegment(gName || gid, `group_${gIdx}`);
        let fname = `${String(gIdx).padStart(2, '0')}_${labelSeg}.json`;
        let relPath = `groups/${fname}`;
        let dup = 2;
        while (usedGroupPaths.has(relPath)) {
          fname = `${String(gIdx).padStart(2, '0')}_${labelSeg}_${dup}.json`;
          relPath = `groups/${fname}`;
          dup++;
        }
        usedGroupPaths.add(relPath);

        const groupPatchObj = {
          format: 'vermilion-studio-group-patch',
          version: '4.0.0',
          groupId: gid,
          groupName: gName || gid,
          audio: {
            name: normalizedAudioName || 'audio.m4a',
            duration: round4(audioData?.duration || 0),
          },
          clips: buildSerializedClips(gClips, deckMapLocal),
        };
        groupsFolder.file(fname, JSON.stringify(groupPatchObj, null, 2));
        groupFilesManifest.push({
          groupId: gid,
          name: gName || gid,
          file: relPath,
          clipCount: gClips.length,
        });
      }
    }
  }

  const projectPayload = buildProjectPayload({
    audioData: { ...audioData, name: normalizedAudioName },
    deck,
    clips: baseClipsForProject,
    bpm,
    beatOffset,
    quantizeEnabled,
    mutedLanes,
    soloLanes,
    lockedLanes,
    bgConfig,
    exportConfig,
    audioRelPath,
    audioFiles: audioFilesMeta,
    assetsManifest,
    groupNames,
    effectSets,
    fileNameBase,
    assetGroups,
    sceneGroups,
    stills,
    references: normalizedReferences,
    referencesManifest,
    groupFiles: groupFilesManifest,
    splitInfo,
    audioCache: audioCache ? audioCache.descriptor : null,
  });

  zip.file('project.json', JSON.stringify(projectPayload, null, 2));
  // v7.0.29: AAC キャッシュ実体 (ADTS ストリーム)。記述子は project.json
  // の audioCache。ゲート (正規入力キー照合 + 尺上限) は呼び出し側が済ませ
  // ており、ここでは渡されたものだけをそのまま収録する。
  if (audioCache && audioCache.frames) {
    zip.file(AUDIO_CACHE_FILE_PATH, audioCache.frames);
  }
  zip.file('LLM_GUIDE.md', buildLlmGuideMarkdown());
  // v7.0.22: 分割物には全体カタログを同梱する（受け取ったAIが全体像と
  // 未収録素材を把握できるように）。通常保存では付けない。
  if (catalog) {
    zip.file('catalog.json', JSON.stringify(reconcileCatalogIncluded(catalog, writtenAssetIds), null, 2));
  }

  // v7.0.40: エントリ順の変更 — project.json を ZIP の先頭に置く。
  // ペイロードの構築順 (素材処理の都合で project.json が最後になる)
  // と ZIP への収録順を分離するため、生成直前に JSZip の files
  // (生成はこのキー順に行われる) を並べ替える。再圧縮は起きない。
  // 読み側は全経路が名前引き (zip.file(name) / 目録照合) で順序に
  // 依存しないため、旧 ZIP (project.json が末尾) も従来どおり読める。
  if (zip.files && zip.files['project.json']) {
    const reordered = {};
    reordered['project.json'] = zip.files['project.json'];
    for (const name of Object.keys(zip.files)) {
      if (name !== 'project.json') reordered[name] = zip.files[name];
    }
    zip.files = reordered;
  }

  await report(0.84, 'ZIPアーカイブを圧縮中...', audioCompressionSummary || `${deck.length}点の素材を梱包`);
  const zipBlob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (meta) => {
      if (meta && typeof meta.percent === 'number') {
        onProgress?.({
          progress: 0.84 + (meta.percent / 100) * 0.15,
          step: 'ZIPアーカイブを圧縮中...',
          detail: `${Math.round(meta.percent)}%`,
        });
      }
    }
  );

  const fileName =
    fileNameOverride ||
    projectSaveFileName(fileNameBase, formatSaveStamp(), 'zip', { modular: splitGroups });
  const url = URL.createObjectURL(zipBlob);
  const file = new File([zipBlob], fileName, { type: 'application/zip' });

  const missingAssetIds = (deck || []).map((d) => String(d.id)).filter((id) => !writtenAssetIds.has(id));
  return { url, file, fileName, audioCompressionSummary, convertedAudioFile, writtenAssetIds: [...writtenAssetIds], missingAssetIds, lostImages };
}

// ---------------------------------------------------------------------------
// Range slice export (v6.20.30) — 「区間の切り出し」.
//
// Builds a standalone project ZIP holding only the time range
// [rangeStart, rangeEnd) of the current project (relay co-production:
// hand the ZIP to the next person, who builds the continuation and
// appends it with 「続きを連結する…」). Clip trimming / asset
// selection is the pure logic in projectRelay.js; this section owns
// the main-audio derivation and then reuses exportProjectZip as-is.
//
// Main audio: only the range is carried.
//   - Segmented track: segments overlapping the range are reused
//     whole, or byte-sliced at MP3 frame boundaries when the range
//     cuts into them (no decoding). A partial segment that is not a
//     parseable MP3 is decoded and carried as a PCM (WAV) slice.
//   - Legacy single-file track: treated as a chain of one segment
//     under the same rules. A range covering the whole track returns
//     the original audioData untouched (identical to a normal save).
// ---------------------------------------------------------------------------

function sliceAudioBufferToWavBlob(buffer, fromSec, toSec) {
  if (!buffer) return null;
  const sr = buffer.sampleRate;
  const start = Math.max(0, Math.floor((Number(fromSec) || 0) * sr));
  const end = Math.min(buffer.length, Math.ceil((Number(toSec) || 0) * sr));
  const len = end - start;
  if (len <= 0) return null;
  const OfflineCtx =
    typeof window !== 'undefined' ? window.OfflineAudioContext || window.webkitOfflineAudioContext : null;
  if (!OfflineCtx) return null;
  const out = new OfflineCtx(buffer.numberOfChannels, len, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    out.copyToChannel(buffer.getChannelData(ch).subarray(start, end), ch);
  }
  return audioBufferToWavBlob(out);
}

async function buildRangeAudioData(audioData, rangeStart, rangeEnd) {
  const duration = Math.max(0, Number(audioData?.duration) || 0);
  const s = Math.max(0, Number(rangeStart) || 0);
  const e = Math.min(duration, Number(rangeEnd) || 0);
  if (s <= 0.0001 && e >= duration - 0.0001) {
    return audioData; // whole track: identical to a normal save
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
  const pieces = planAudioRangeSlice(baseSegs, s, e);
  if (pieces.length === 0) {
    throw new Error('指定した範囲にメイン音源が含まれていません');
  }
  const outSegs = [];
  for (const piece of pieces) {
    const seg = baseSegs[piece.index];
    if (piece.mode === 'whole') {
      outSegs.push(seg);
      continue;
    }
    // Partial segment: prefer an MP3 frame-boundary byte slice.
    let sliced = null;
    const bytesBlob = seg.file instanceof Blob ? seg.file : await ensureSegmentBytes(seg);
    if (bytesBlob) {
      const bytes = new Uint8Array(await bytesBlob.arrayBuffer());
      sliced = sliceMp3SegmentBytes(bytes, piece.localFrom, piece.localTo, seg.duration);
    }
    if (sliced) {
      const name = seg.name || audioData.name || 'audio.mp3';
      const file =
        typeof File !== 'undefined'
          ? new File([sliced.bytes], name, { type: 'audio/mpeg' })
          : new Blob([sliced.bytes], { type: 'audio/mpeg' });
      outSegs.push(createMainSegment({ name, file, duration: sliced.duration }));
      continue;
    }
    // Not an MP3: decode just this segment and carry a PCM slice.
    const buffer = await ensureSegmentBuffer(seg);
    const wavBlob = buffer ? sliceAudioBufferToWavBlob(buffer, piece.localFrom, piece.localTo) : null;
    if (wavBlob) {
      const base = String(seg.name || audioData.name || 'audio').replace(/\.[^.]+$/, '');
      outSegs.push(
        createMainSegment({
          name: `${base}.wav`,
          file: wavBlob,
          duration: piece.localTo - piece.localFrom,
        })
      );
      continue;
    }
    throw new Error(
      '指定した範囲がメイン音源の区間の途中で、切り出しできませんでした。区間の境界に合わせて範囲を指定してください'
    );
  }
  return createSegmentedMainAudioData({
    segments: outSegs,
    name: outSegs.length === 1 ? outSegs[0].name : audioData.name,
    previousNames: audioData.previousNames,
  });
}

export async function exportProjectRangeZip({
  audioData,
  deck,
  clips,
  bpm,
  beatOffset = 0,
  quantizeEnabled = true,
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  lockedLanes = [false, false, false, false],
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  exportConfig = { fps: EXPORT_FPS, bitrate: 6_000_000 },
  compressAudioToAac = true,
  groupNames = {},
  effectSets = {},
  fileNameBase = '', // v8.1.8: 保存ファイル名のベース（空なら従来名）
  assetGroups = [],
  sceneGroups = [],
  stills = [],
  references = [],
  aiEditHistory = [],
  rangeStart,
  rangeEnd,
  splitInfo = null, // v7.0.22
  catalog = null, // v7.0.22
  fileNameOverride = null, // v7.0.22
  onProgress,
}) {
  if (!audioData) {
    throw new Error('保存する音源データがありません');
  }
  const duration = Math.max(0, Number(audioData.duration) || 0);
  const s = Math.max(0, Number(rangeStart) || 0);
  const e = Math.min(duration, Number(rangeEnd) || 0);
  if (!(e - s >= 0.1)) {
    throw new Error('切り出し範囲が短すぎます（0.1秒以上を指定してください）');
  }
  const videoDurations = new Map();
  (deck || []).forEach((item) => {
    if (item?.isVideo) videoDurations.set(String(item.id), Math.max(0.05, Number(item.duration) || 1));
  });
  const { clips: slicedClips, usedAssetIds, groupIds: usedGroupIds } = sliceClipsForRange(clips || [], s, e, {
    videoDurations,
  });
  // v6.20.38: 静止画は時間に紐付かず切り出し後もそのまま持つので、
  // 静止画だけが参照する素材も切り出しZIPに残す（v6.20.36〜.37は
  // 素材を剪定して画像レイヤー・コマ枠の中身・背景画像を外していた
  // ため、切り出した側のサムネイルが欠けてしまった）。デッキに無い
  // 素材への参照（元から壊れているもの）だけ後段で安全に外す。
  const deckIds = new Set((deck || []).map((item) => String(item.id)));
  for (const id of collectStillAssetIds(stills)) {
    if (deckIds.has(id)) usedAssetIds.add(id);
  }
  const slicedDeck = (deck || []).filter((item) => usedAssetIds.has(String(item.id)));
  const slicedGroupNames = {};
  for (const [gid, name] of Object.entries(groupNames || {})) {
    if (usedGroupIds.has(String(gid))) slicedGroupNames[gid] = name;
  }
  const slicedAssetGroups = (assetGroups || [])
    .map((g) => ({ ...g, assetIds: (g.assetIds || []).filter((id) => usedAssetIds.has(String(id))) }))
    .filter((g) => g.assetIds.length > 0);
  const slicedSceneGroups = (sceneGroups || [])
    .map((g) => ({ ...g, groupIds: (g.groupIds || []).filter((id) => usedGroupIds.has(String(id))) }))
    .filter((g) => g.groupIds.length > 0);
  // 参照素材は上で usedAssetIds に足して残したので、ここで外れるのは
  // デッキにそもそも無い素材への参照だけ（宙吊りを作らないため）。
  const slicedStills = pruneStillsToAssets(
    stills,
    new Set(slicedDeck.map((item) => String(item.id)))
  );

  const rangeAudioData = await buildRangeAudioData(audioData, s, e);
  const result = await exportProjectZip({
    audioData: rangeAudioData,
    deck: slicedDeck,
    clips: slicedClips,
    bpm,
    beatOffset,
    quantizeEnabled,
    mutedLanes,
    soloLanes,
    lockedLanes,
    bgConfig,
    exportConfig,
    compressAudioToAac,
    groupNames: slicedGroupNames,
    effectSets,
    fileNameBase,
    assetGroups: slicedAssetGroups,
    sceneGroups: slicedSceneGroups,
    stills: slicedStills,
    // v6.20.39: リファレンスはプロジェクト全体の情報（楽曲・キャラ
    // 資料）で時間に紐付かないため、切り出し後にもそのまま引き継ぐ。
    references,
    aiEditHistory,
    splitGroups: false,
    splitInfo,
    catalog,
    fileNameOverride,
    onProgress,
  });
  return { ...result, rangeStart: s, rangeEnd: e, clipCount: slicedClips.length, assetCount: slicedDeck.length };
}

// ---------------------------------------------------------------------------
// Split save for AI sharing (v7.0.22) — measurement + ZIP writers.
//
// The planning itself is pure (projectSplit.js: planTimeSplit /
// planAssetSplit / buildAssetRequestPlan). This section measures
// the real byte sizes the planner needs, then writes the artifacts:
//   - time parts: exportProjectRangeZip per part (+ splitInfo in
//     project.json, catalog.json at the ZIP root, part file name);
//   - asset packs: exportAssetPackZip per pack (+ catalog.json);
//   - diff packs: patch.json + assets/ in the EXISTING patch-ZIP
//     format importPatchPackZip reads (+ catalog.json).
// Every writer reports the ACTUAL byte size next to the estimate so
// the caller can surface any part that still exceeds the target.
// ---------------------------------------------------------------------------

// v7.0.28: asset byte sizes are PRE-DETERMINED, not measured at
// plan time. Through v7.0.27 the split planner measured the deck
// when the dialog refreshed: the first (cold) refresh still had to
// PNG-encode every image canvas to learn its stored size, and the
// main-audio model materialized + sniffed every entryRef segment —
// seconds of work for what is, once the values exist, just addition
// (the user's point: with the values prepared in advance, this is
// arithmetic any decades-old spreadsheet does instantly).
//
// So determination now happens where the bytes are born:
//   - ZIP-origin assets: the central directory already records the
//     entry's byte size. Loaders whose canvas is an unmodified
//     decode of the entry attach that size as a hint
//     (`__vsEntryBytes`), and determination adopts it verbatim —
//     no re-encode to "measure" what the archive already knows.
//   - In-app created / materialized assets: determined ONCE at
//     creation / materialization / regeneration time via
//     ensureDeckAssetBytesDetermined (loaders call it before the
//     deck reaches the UI; the split dialog and the AI-request
//     planner call it as a preparation step before planning).
//   - A determined value lives ON the item (`__vsZipBytes`),
//     validated against the byte source's identity (images: canvas
//     object + content version + dimensions; media: Blob/entryRef
//     sizes), so a source change invalidates it and only that item
//     is re-determined at the next preparation step.
// The planner (measureDeckAssetBytes / buildMainAudioByteModel)
// is a pure read of determined values: it never encodes, never
// materializes, never sniffs. The ruler is unchanged from v7.0.27
// (the exact bytes the ZIP writers write), so a given deck state
// always plans to the same numbers.
function deckAssetMeasureKey(item) {
  if (item.isVideo) return `v:${item.mediaBlob ? 'b' : ''}:${item.mediaBlob?.size ?? ''}:${item.entryRef?.rawSize ?? ''}`;
  if (item.isAudio) return `a:${item.mediaBlob?.size ?? ''}:${item.entryRef?.rawSize ?? ''}:${item.audioBuffer?.length ?? ''}`;
  const c = item.canvas;
  if (!c) return isTextCardItem(item) ? `t:${JSON.stringify(item.textStyle)}` : 'i:none'; // v8.1.12
  return `i:${c.width}x${c.height}:${c.__vsContentVersion || 0}`;
}

function readDeterminedDeckAssetBytes(item) {
  const stored = item?.__vsZipBytes;
  if (!stored) return undefined;
  if (stored.key !== deckAssetMeasureKey(item)) return undefined;
  if (stored.canvas !== (item.canvas || null)) return undefined;
  return stored.bytes;
}

function storeDeterminedDeckAssetBytes(item, bytes) {
  const value = Math.max(0, Math.round(Number(bytes) || 0));
  item.__vsZipBytes = { key: deckAssetMeasureKey(item), canvas: item.canvas || null, bytes: value };
  return value;
}

// The loader-attached ZIP-entry hint: the size the archive's
// central directory recorded for the entry this item's canvas was
// decoded from, valid only while the canvas is that same object at
// the same dimensions (loaders set it only when no downscale or
// redraw sits between the entry bytes and the canvas).
function readEntryBytesHint(item) {
  const hint = item?.__vsEntryBytes;
  if (!hint) return undefined;
  if (!item.canvas) {
    return isTextCardItem(item) && hint.canvas === null
      ? Math.max(0, Math.round(Number(hint.bytes) || 0))
      : undefined;
  }
  if (hint.canvas !== item.canvas) return undefined;
  if (hint.width !== item.canvas.width || hint.height !== item.canvas.height) return undefined;
  return Math.max(0, Math.round(Number(hint.bytes) || 0));
}

async function measureOneDeckAssetBytes(item) {
  if (item.mediaType === 'midi') {
    // v8.0.0: MIDI ステージ素材の実体は .mid バイト列 (ミラーはメイン音源と共有)。
    return item.isMainMidiMirror ? 0 : item.midiBytes?.byteLength ?? 0;
  }
  if (item.isVideo) {
    return item.mediaBlob?.size ?? item.entryRef?.rawSize ?? 0;
  }
  if (item.isAudio) {
    if (item.mediaBlob) return item.mediaBlob.size;
    if (item.entryRef?.rawSize) return item.entryRef.rawSize;
    if (item.audioBuffer) {
      return item.audioBuffer.length * Math.max(1, item.audioBuffer.numberOfChannels) * 2 + 44;
    }
    return 0;
  }
  const blob = await deckItemToPngBlob(item);
  return blob?.size ?? 0;
}

const deckAssetBytesInFlight = new WeakMap(); // item -> Promise<number>

/**
 * Determine one deck asset's stored byte size, once, and keep it
 * on the item. ZIP-entry hints are adopted without any encode;
 * anything else goes through the (single) ruler measurement.
 * Concurrent determinations of the same item share one pass.
 */
export async function determineDeckAssetBytes(item) {
  if (!item) return 0;
  const stored = readDeterminedDeckAssetBytes(item);
  if (stored !== undefined) return stored;
  if (!item.isVideo && !item.isAudio) {
    const hinted = readEntryBytesHint(item);
    if (hinted !== undefined) return storeDeterminedDeckAssetBytes(item, hinted);
  }
  let flight = deckAssetBytesInFlight.get(item);
  if (!flight) {
    flight = (async () => {
      try {
        return storeDeterminedDeckAssetBytes(item, await measureOneDeckAssetBytes(item));
      } finally {
        deckAssetBytesInFlight.delete(item);
      }
    })();
    deckAssetBytesInFlight.set(item, flight);
  }
  return flight;
}

/**
 * Preparation step: determine every deck asset's byte size that is
 * not yet determined (or whose source changed). Runs at load /
 * restore / import completion and before planning — never inside
 * the planner. Image encodes (the only real work) run with bounded
 * concurrency, as in v7.0.27; for an already-determined deck this
 * is a cheap validation scan.
 */
export async function ensureDeckAssetBytesDetermined(deck = []) {
  const items = (deck || []).filter(Boolean);
  const CONCURRENCY = 4;
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      if (readDeterminedDeckAssetBytes(item) === undefined) {
        await determineDeckAssetBytes(item);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

/**
 * The determined byte size of one asset, as a pure read (no
 * encode, no materialization). Undetermined items fall back to
 * the size properties that need no work — exact for media; for an
 * image only its source blob's size, which preparation normally
 * supersedes with the determined value before any planning runs.
 */
function peekDeckAssetBytes(item) {
  const stored = readDeterminedDeckAssetBytes(item);
  if (stored !== undefined) return stored;
  if (item.mediaType === 'midi') return item.isMainMidiMirror ? 0 : Math.max(0, item.midiBytes?.byteLength ?? 0);
  if (item.isVideo) return Math.max(0, Math.round(Number(item.mediaBlob?.size ?? item.entryRef?.rawSize ?? 0) || 0));
  if (item.isAudio) {
    if (item.mediaBlob) return item.mediaBlob.size;
    if (item.entryRef?.rawSize) return item.entryRef.rawSize;
    if (item.audioBuffer) {
      return item.audioBuffer.length * Math.max(1, item.audioBuffer.numberOfChannels) * 2 + 44;
    }
    return 0;
  }
  const hinted = readEntryBytesHint(item);
  if (hinted !== undefined) return hinted;
  return Math.max(0, Math.round(Number(item.sourceBlob?.size ?? 0) || 0));
}

/**
 * Real byte size of every deck asset, as it will be stored.
 * v7.0.28: a pure read of pre-determined values (see the section
 * header) — planning never triggers an encode or a measurement.
 */
export function measureDeckAssetBytes(deck = []) {
  const map = new Map();
  for (const item of deck || []) {
    if (item) map.set(String(item.id), peekDeckAssetBytes(item));
  }
  return map;
}

// v7.0.28: a segment's canByteSlice is a DETERMINED attribute of
// the segment (seg.canByteSlice), decided once from its head bytes
// at registration / preparation time — the same MP3 judgement the
// writer's side effectively makes (v7.0.27 unified the ruler; the
// remaining flaw was WHEN: the model materialized + sniffed every
// entryRef segment at plan time, so merely opening the split
// dialog extracted all segments into memory). Determination reads
// only the entry's head (zipEntries.readZipEntryHead — deflated
// entries are inflated just far enough, then the stream is
// cancelled); the full-extraction fallback runs only when no head
// could be read at all, and only during preparation.
async function determineSegmentCanByteSlice(seg) {
  if (!seg || typeof seg.canByteSlice === 'boolean') return;
  if (seg.file instanceof Blob) {
    const sniffed = await sniffAudioContainer(seg.file);
    seg.canByteSlice = sniffed?.kind === 'mp3';
    return;
  }
  if (seg.entryRef) {
    const head = await readZipEntryHead(seg.entryRef, 16);
    if (head && head.length > 0) {
      seg.canByteSlice = sniffAudioContainerHead(head)?.kind === 'mp3';
      return;
    }
    try {
      const blob = await ensureSegmentBytes(seg);
      if (blob instanceof Blob) {
        const sniffed = await sniffAudioContainer(blob);
        seg.canByteSlice = sniffed?.kind === 'mp3';
      }
      // Extraction failed: leave the attribute undetermined. The
      // model reads undetermined as false (the conservative PCM
      // side, as a failed sniff always did), and a later
      // preparation can retry — ensureSegmentBytes itself retries
      // after a failure.
    } catch (_) {}
    return;
  }
  if (seg.audioBuffer) seg.canByteSlice = false;
}

/**
 * Preparation step: determine canByteSlice for every segment of
 * the main track (and for the legacy single-file shape, whose
 * audioData object itself is segment-shaped). Called when a track
 * is registered (import / restore) and before planning — never
 * inside the planner.
 */
export async function determineMainAudioByteModel(audioData) {
  if (!audioData) return;
  const segments = getMainSegments(audioData);
  if (segments && segments.length > 0) {
    for (const seg of segments) await determineSegmentCanByteSlice(seg);
  } else {
    await determineSegmentCanByteSlice(audioData);
  }
}

/**
 * Byte model of the main track for planTimeSplit's estimator.
 * v7.0.28: a pure read of determined attributes — no segment is
 * materialized and nothing is sniffed here. An undetermined
 * canByteSlice reads as false (the conservative PCM estimate, the
 * same side a failed determination always landed on); preparation
 * (determineMainAudioByteModel) is responsible for deciding the
 * attribute before planning runs.
 */
export function buildMainAudioByteModel(audioData) {
  const duration = Math.max(0, Number(audioData?.duration) || 0);
  const segments = getMainSegments(audioData);
  const list =
    segments && segments.length > 0
      ? segments
      : [
          {
            name: audioData?.name,
            file: audioData?.file || null,
            entryRef: audioData?.entryRef || null,
            duration,
            canByteSlice: audioData?.canByteSlice,
          },
        ];
  const outSegs = [];
  let totalBytes = 0;
  for (const seg of list) {
    let bytes = 0;
    if (seg.file instanceof Blob) bytes = seg.file.size || 0;
    else if (seg.entryRef?.rawSize) bytes = seg.entryRef.rawSize;
    else if (seg.audioBuffer) {
      bytes = seg.audioBuffer.length * Math.max(1, seg.audioBuffer.numberOfChannels) * 2 + 44;
    }
    outSegs.push({
      duration: Math.max(0, Number(seg.duration) || 0),
      bytes,
      canByteSlice: seg.canByteSlice === true,
    });
    totalBytes += bytes;
  }
  return { duration, totalBytes, segments: outSegs };
}

/** Fixed per-ZIP overhead for split estimates (bundled LLM guide +
 *  project.json skeleton). Measured from the real guide text. */
export function estimateSplitFixedOverheadBytes() {
  return new TextEncoder().encode(buildLlmGuideMarkdown()).length + 4096;
}

/** Total bytes the references block contributes to every part. */
export function measureReferencesBytes(references = []) {
  return normalizeReferences(references).reduce((sum, ref) => sum + referenceEntrySize(ref), 0);
}

/**
 * Hand one generated split part to the caller and release it
 * (v7.0.23, audit F4). With onPartReady, the caller downloads the
 * part immediately; the writer then drops its file/url references
 * so at most one part (plus the one being generated) is ever held,
 * instead of every part until the end. Without onPartReady the
 * file/url ride along in the results (tests / legacy callers).
 * A failure after some parts were delivered keeps those parts
 * delivered; the thrown error carries deliveredCount.
 */
async function deliverSplitPart(result, results, onPartReady) {
  if (onPartReady) {
    await onPartReady(result);
    result.file = null;
    result.url = null;
  }
  results.push(result);
}

export async function exportProjectSplitZip({
  audioData,
  deck,
  clips,
  bpm,
  beatOffset = 0,
  quantizeEnabled = true,
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  lockedLanes = [false, false, false, false],
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  exportConfig = { fps: EXPORT_FPS, bitrate: 6_000_000 },
  compressAudioToAac = true,
  groupNames = {},
  effectSets = {},
  fileNameBase = '', // v8.1.8: 各パートの project.json にも残す保存名ベース
  assetGroups = [],
  sceneGroups = [],
  stills = [],
  references = [],
  aiEditHistory = [],
  plan,
  baseName,
  assetBytes,
  audioSummary = null,
  generatedBy = '',
  onProgress,
  onPartReady = null, // v7.0.23: per-part download hand-over (audit F4)
}) {
  const parts = Array.isArray(plan?.parts) ? plan.parts : [];
  if (parts.length === 0) {
    throw new Error('分割プランが空です');
  }
  const of = parts.length;
  const results = [];
  try {
  for (let i = 0; i < of; i++) {
    const part = parts[i];
    const fileName = splitPartFileName(baseName, i + 1, of, part.start, part.end);
    const catalog = buildProjectCatalog({
      projectName: baseName,
      generatedBy,
      deck,
      assetBytes,
      clips,
      groupNames,
      stills,
      audioSummary,
      split: { mode: 'time', part: i + 1, of, range: { start: part.start, end: part.end } },
      includedAssetIds: new Set(part.assetIds),
    });
    const splitInfo = {
      mode: 'time',
      part: i + 1,
      of,
      originalName: String(baseName || ''),
      range: { start: part.start, end: part.end },
      targetBytes: plan.targetBytes || null,
      estimatedBytes: part.estimatedBytes,
      ...(part.overflow ? { overflow: true } : {}),
    };
    const res = await exportProjectRangeZip({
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
      compressAudioToAac,
      groupNames,
      effectSets,
      fileNameBase,
      assetGroups,
      sceneGroups,
      stills,
      references,
      aiEditHistory,
      rangeStart: part.start,
      rangeEnd: part.end,
      splitInfo,
      catalog,
      fileNameOverride: fileName,
      onProgress: onProgress
        ? ({ progress, step, detail }) =>
            onProgress({ progress: (i + progress) / of, step: `パート ${i + 1}/${of}: ${step}`, detail })
        : undefined,
    });
    const plannedIds = new Set((part.assetIds || []).map(String));
    await deliverSplitPart({
      index: i + 1,
      fileName,
      file: res.file,
      url: res.url,
      sizeBytes: res.file?.size || 0,
      estimatedBytes: part.estimatedBytes,
      overflow: Boolean(part.overflow),
      overTarget: (res.file?.size || 0) > (plan.targetBytes || Infinity),
      start: part.start,
      end: part.end,
      clipCount: res.clipCount,
      assetCount: res.assetCount,
      missingAssetIds: (res.missingAssetIds || []).filter((id) => plannedIds.has(String(id))),
    }, results, onPartReady);
  }
  } catch (err) {
    err.deliveredCount = results.length;
    err.deliveredParts = results;
    throw err;
  }
  return { parts: results, targetBytes: plan.targetBytes || null };
}

export async function exportSplitAssetPacks({
  deck,
  assetGroups = [],
  plan,
  baseName,
  assetBytes,
  clips = [],
  groupNames = {},
  stills = [],
  audioSummary = null,
  generatedBy = '',
  onProgress,
  onPartReady = null, // v7.0.23: per-pack download hand-over (audit F4)
}) {
  const packs = Array.isArray(plan?.packs) ? plan.packs : [];
  if (packs.length === 0) {
    throw new Error('素材パックのプランが空です');
  }
  const of = packs.length;
  const results = [];
  try {
  for (let i = 0; i < of; i++) {
    const pack = packs[i];
    const fileName = splitAssetPackFileName(baseName, pack, of);
    const included = new Set((pack.assetIds || []).map(String));
    const catalog = buildProjectCatalog({
      projectName: baseName,
      generatedBy,
      deck,
      assetBytes,
      clips,
      groupNames,
      stills,
      audioSummary,
      split: { mode: 'assets', part: i + 1, of, kind: pack.kind },
      includedAssetIds: included,
    });
    const packGroups = (assetGroups || [])
      .map((g) => ({ ...g, assetIds: (g.assetIds || []).filter((id) => included.has(String(id))) }))
      .filter((g) => g.assetIds.length > 0);
    const res = await exportAssetPackZip({
      deck,
      selectedAssetIds: pack.assetIds,
      packName: baseName,
      assetGroups: packGroups,
      catalog,
      fileNameOverride: fileName,
      onProgress: onProgress
        ? ({ progress, step, detail }) =>
            onProgress({ progress: (i + progress) / of, step: `パック ${i + 1}/${of}: ${step}`, detail })
        : undefined,
    });
    await deliverSplitPart({
      index: i + 1,
      kind: pack.kind,
      fileName,
      file: res.file,
      url: res.url,
      sizeBytes: res.file?.size || 0,
      estimatedBytes: pack.estimatedBytes,
      overflow: Boolean(pack.overflow),
      overTarget: (res.file?.size || 0) > (plan.targetBytes || Infinity),
      assetIds: pack.assetIds,
      missingAssetIds: res.missingAssetIds || [],
    }, results, onPartReady);
  }
  } catch (err) {
    err.deliveredCount = results.length;
    err.deliveredParts = results;
    throw err;
  }
  return { packs: results, targetBytes: plan.targetBytes || null };
}

/**
 * Diff pack for an AI asset request: the requested assets (plus,
 * when ranges were requested, the clips inside those ranges that
 * use them, at ABSOLUTE timeline times) in the existing patch-ZIP
 * format. Importing it via the patch flow upserts the assets and
 * adds the clips.
 */
export async function exportDiffPackZip({
  deck = [],
  clips = [],
  audioData = null,
  assetIds = [],
  planClips = [],
  effectSets = null,
  baseName = 'project',
  catalog = null,
  onProgress,
} = {}) {
  const wanted = new Set((assetIds || []).map(String));
  const items = (deck || []).filter((d) => wanted.has(String(d.id)));
  if (items.length === 0) {
    throw new Error('差分パックに入れる素材がありません');
  }
  const report = async (progress, step, detail = '') => {
    onProgress?.({ progress, step, detail });
    await yieldToUiFrame();
  };
  const zip = new JSZip();
  const assetsFolder = zip.folder('assets');
  const writtenAssetIds = new Set();
  const lostImages = []; // v8.1.12: 絵の中身が失われていて直せなかった素材の名前
  const manifest = await packDeckItemsIntoZip(assetsFolder, items, {
    onProgress,
    progressStart: 0.08,
    progressSpan: 0.6,
    writtenAssetIds,
    lostImages,
  });
  const fullDeckMap = {};
  (deck || []).forEach((item) => {
    fullDeckMap[item.id] = item;
  });
  const serialized = buildSerializedClips(planClips || [], fullDeckMap);
  const patch = {
    format: 'vermilion-studio-patch',
    aiComment: `AIリクエストによる差分パック（素材${items.length}点${serialized.length > 0 ? `・使用クリップ${serialized.length}件` : ''}）`,
    audio: { name: audioData?.name || '', duration: round4(audioData?.duration || 0) },
    assets: manifest,
    ...(effectSets && Object.keys(normalizeEffectSets(effectSets)).length > 0 ? { effectSets: normalizeEffectSets(effectSets) } : {}),
    ...(serialized.length > 0 ? { addClips: serialized } : {}),
  };
  zip.file('patch.json', JSON.stringify(patch, null, 2));
  if (catalog) {
    zip.file('catalog.json', JSON.stringify(reconcileCatalogIncluded(catalog, writtenAssetIds), null, 2));
  }
  await report(0.85, '差分パックZIPを圧縮中...', `${items.length}点の素材`);
  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const fileName = diffPackFileName(baseName);
  const url = URL.createObjectURL(zipBlob);
  const file = new File([zipBlob], fileName, { type: 'application/zip' });
  const missingAssetIds = items.map((d) => String(d.id)).filter((id) => !writtenAssetIds.has(id));
  return { url, file, fileName, count: items.length, clipCount: serialized.length, writtenAssetIds: [...writtenAssetIds], missingAssetIds, lostImages };
}

function normalizeRestoredClip(raw, idx, { assetById, assetByName, maxDur, warnings }) {
  if (!raw || typeof raw !== 'object') return null;

  let resolvedAsset = raw.assetId ? assetById.get(raw.assetId) : null;
  if (!resolvedAsset && raw.assetName) {
    resolvedAsset = assetByName.get(String(raw.assetName).trim().toLowerCase()) || null;
  }
  let clipTextStyle = raw.textStyle || resolvedAsset?.textStyle || null;
  const clipShapeStyle = !clipTextStyle ? normalizeShapeStyle(raw.shapeStyle || resolvedAsset?.shapeStyle || null) : null;
  // v8.0.1: frameStyle は画像・動画・MIDIステージのクリップだけ（警告は clipWarnLabel 確定後にまとめて出す）
  const clipFrameStyle = !clipTextStyle && !clipShapeStyle ? normalizeFrameStyle(raw.frameStyle) : null;
  // v8.1.3: すりガラス（背景ぼかし）は全クリップ種別に付けられる（px<=0 は未使用として落ちる）
  const clipBackdropBlur = normalizeBackdropBlur(raw.backdropBlur);
  // v8.1.6: posterizeFps（コマ落とし）と beatMod（拍連動）
  const clipPosterizeFps = normalizePosterizeFps(raw.posterizeFps);
  const clipBeatMod = normalizeBeatMod(raw.beatMod);
  const clipEffectSet = normalizeEffectSetName(
    raw.effectSet || raw.textStyle?.effectSet || resolvedAsset?.textStyle?.effectSet
  );
  // v8.1.6: textStyle のハードシャドウは、指定がある場合だけ正規化して残す
  // （両オフセット 0 なら項目ごと落とし、未使用プロジェクトの保存バイトを変えない）
  if (clipTextStyle) {
    clipTextStyle = normalizeTextStyleForSave(clipTextStyle, Boolean(clipEffectSet));
  }

  const isRig = Boolean(raw.isRig);
  if (!isRig && !resolvedAsset && !clipTextStyle && !clipShapeStyle) {
    warnings.push(`クリップ[${idx + 1}]の参照素材 (${raw.assetId || raw.assetName || '未指定'}) が見つかりません`);
    return null;
  }

  const lane = Math.max(0, Math.min(LANE_COUNT - 1, Math.round(Number(raw.lane) || 0)));
  const startTime = Math.max(0, Math.min(maxDur - 0.05, Number(raw.startTime) || 0));

  const isVid = Boolean(resolvedAsset?.isVideo);
  const vidDur = isVid ? Math.max(0.05, Number(resolvedAsset.duration) || 10) : 0;
  const hasEndTime = raw.endTime !== undefined && raw.endTime !== null && Number.isFinite(Number(raw.endTime));
  const hasDur = raw.duration !== undefined && raw.duration !== null && Number.isFinite(Number(raw.duration)) && Number(raw.duration) > 0;
  const hasTrimStart = raw.videoTrimStart !== undefined && raw.videoTrimStart !== null && Number.isFinite(Number(raw.videoTrimStart));
  const hasTrimEnd = raw.videoTrimEnd !== undefined && raw.videoTrimEnd !== null && Number.isFinite(Number(raw.videoTrimEnd));
  const hasTrimDur = raw.videoTrimDuration !== undefined && raw.videoTrimDuration !== null && Number.isFinite(Number(raw.videoTrimDuration)) && Number(raw.videoTrimDuration) > 0;
  const hasSpeed = raw.videoSpeed !== undefined && raw.videoSpeed !== null && Number.isFinite(Number(raw.videoSpeed)) && Number(raw.videoSpeed) > 0;
  const parsedSpeed = hasSpeed ? Math.max(0.05, Math.min(16, Number(raw.videoSpeed))) : null;

  let resolvedTrimStart = hasTrimStart ? Math.max(0, Number(raw.videoTrimStart)) : 0;
  if (isVid) resolvedTrimStart = Math.min(Math.max(0, vidDur - 0.02), resolvedTrimStart);

  let resolvedTrimEnd = undefined;
  if (hasTrimEnd) {
    resolvedTrimEnd = Number(raw.videoTrimEnd);
  } else if (hasTrimDur) {
    resolvedTrimEnd = resolvedTrimStart + Number(raw.videoTrimDuration);
  } else if (isVid && parsedSpeed && (hasEndTime || hasDur)) {
    const targetTlDur = hasEndTime ? Math.max(0.05, Number(raw.endTime) - startTime) : Math.max(0.05, Number(raw.duration));
    resolvedTrimEnd = resolvedTrimStart + targetTlDur * parsedSpeed;
  } else if (isVid && (hasTrimStart || hasSpeed)) {
    resolvedTrimEnd = vidDur;
  }
  if (resolvedTrimEnd !== undefined) {
    resolvedTrimEnd = isVid
      ? Math.max(resolvedTrimStart + 0.02, Math.min(vidDur, resolvedTrimEnd))
      : Math.max(resolvedTrimStart + 0.02, resolvedTrimEnd);
  }

  let computedEnd;
  if (hasEndTime) {
    computedEnd = Number(raw.endTime);
  } else if (hasDur) {
    computedEnd = startTime + Number(raw.duration);
  } else if (isVid && parsedSpeed) {
    const segDur = Math.max(0.02, (resolvedTrimEnd ?? vidDur) - resolvedTrimStart);
    computedEnd = startTime + segDur / parsedSpeed;
  } else if (isVid && (hasTrimEnd || hasTrimDur)) {
    const segDur = Math.max(0.02, (resolvedTrimEnd ?? vidDur) - resolvedTrimStart);
    computedEnd = startTime + segDur;
  } else if (isVid) {
    computedEnd = startTime + vidDur;
  } else {
    computedEnd = startTime + 0.5;
  }
  const endTime = Math.max(startTime + 0.05, Math.min(maxDur, computedEnd));
  const resolvedVideoLoopMode =
    raw.videoLoopMode && ['loop', 'hold', 'fit'].includes(raw.videoLoopMode)
      ? raw.videoLoopMode
      : isVid && hasSpeed
      ? 'fit'
      : undefined;

  const tr = raw.transform && typeof raw.transform === 'object' ? raw.transform : {};
  const baseX = Number(tr.x ?? raw.x ?? 0) || 0;
  const baseY = Number(tr.y ?? raw.y ?? 0) || 0;
  const baseScale = Math.max(0.05, Number(tr.scale ?? raw.scale ?? 1) || 1);
  const baseScaleX = Math.max(0.1, Math.min(4.0, Number(tr.scaleX ?? raw.scaleX ?? 1) || 1));
  const baseScaleY = Math.max(0.1, Math.min(4.0, Number(tr.scaleY ?? raw.scaleY ?? 1) || 1));
  const baseRotation = Number(tr.rotation ?? raw.rotation ?? 0) || 0;
  const baseSkewX = Math.max(-75, Math.min(75, Number(tr.skewX ?? raw.skewX ?? 0) || 0));
  const baseSkewY = Math.max(-75, Math.min(75, Number(tr.skewY ?? raw.skewY ?? 0) || 0));
  const baseOpacity = Math.max(0, Math.min(1, Number(tr.opacity ?? raw.opacity ?? 1)));

  const flt = raw.filters && typeof raw.filters === 'object' ? raw.filters : {};
  const react = raw.audioReactive && typeof raw.audioReactive === 'object' ? raw.audioReactive : {};

  const clipSpan = endTime - startTime;
  const rawKfs = Array.isArray(raw.keyframes) ? raw.keyframes : [];
  // v7.0.33: 従来は無言で既定値化・クランプされていたKFの easing 不正と
  // クリップ長はみ出しを、適用時警告に出す（挙動自体は従来どおり）。
  // v7.0.35: 警告文のクリップ表記を `クリップ "…"`（半角スペースあり）に統一した
  // （applyPartialClipPatch 側の表記が多数派。i18n 辞書の接頭辞も同形式）。
  // あわせて、はみ出し判定に許容誤差 KF_TIME_EPSILON を入れ、誤差範囲内の
  // 超過は警告もクランプもしない。
  const clipWarnLabel = raw.id ? ` "${raw.id}"` : ` [${idx + 1}]`;
  {
    const badEasingCounts = new Map();
    let clampedKfCount = 0;
    for (const k of rawKfs) {
      if (!k || typeof k !== 'object') continue;
      if (k.easing !== undefined && k.easing !== null && k.easing !== '' && !VALID_EASINGS.has(k.easing)) {
        const name = String(k.easing);
        badEasingCounts.set(name, (badEasingCounts.get(name) || 0) + 1);
      }
      const rawTime = Number(k.time);
      if (Number.isFinite(rawTime) && isKfTimeOutOfRange(rawTime, clipSpan)) clampedKfCount++;
    }
    for (const [name, n] of badEasingCounts) {
      warnings.push(`クリップ${clipWarnLabel} のキーフレーム${n}件の easing "${name}" は不正なため "easeOut" に置き換えました`);
    }
    if (clampedKfCount > 0) {
      warnings.push(`クリップ${clipWarnLabel} のキーフレーム${clampedKfCount}件がクリップ長（${clipSpan.toFixed(2)}秒）をはみ出していたため、範囲内に収めました`);
    }
  }
  // v8.0.1: frameStyle の不正は無言で通さない（色の不正は既定色へ、対象外クリップは無視）
  if (raw.frameStyle && typeof raw.frameStyle === 'object') {
    if (clipTextStyle || clipShapeStyle) {
      warnings.push(`クリップ${clipWarnLabel} の frameStyle はテキスト・図形クリップには使えないため無視しました`);
    } else if (clipFrameStyle) {
      const badColors = [];
      if (raw.frameStyle.borderColor !== undefined && !isFrameColorValue(raw.frameStyle.borderColor)) badColors.push('borderColor');
      if (raw.frameStyle.shadowColor !== undefined && !isFrameColorValue(raw.frameStyle.shadowColor)) badColors.push('shadowColor');
      if (badColors.length > 0) {
        warnings.push(`クリップ${clipWarnLabel} の frameStyle の色（${badColors.join(' / ')}）が不正なため既定色に置き換えました`);
      }
    }
  }
  if (raw.dye && !normalizeDye(raw.dye)) {
    warnings.push(`クリップ${clipWarnLabel} の dye（染める色）は使える色が無いため無視しました`);
  }
  if (raw.flexBone && !normalizeFlexBone(raw.flexBone)) {
    warnings.push(`クリップ${clipWarnLabel} の flexBone（しなるボーン）は骨の点が2つ以上無いため無視しました`);
  }
  // v8.4.1: 曲がりに合わせて出す別の絵。形が足りないもの・素材が無いものを知らせる
  if (Array.isArray(raw.flexBone?.alt)) {
    const kept = normalizeFlexBone(raw.flexBone)?.alt || [];
    if (kept.length < raw.flexBone.alt.length) {
      warnings.push(`クリップ${clipWarnLabel} の flexBone.alt のうち、assetId・below か above・2つ以上の points がそろっていないもの（または5つ目以降）は無視しました`);
    }
    for (const a of kept) {
      if (!assetById.has(a.assetId)) warnings.push(`クリップ${clipWarnLabel} の flexBone.alt の素材 "${a.assetId}" が見つかりません（元の絵のまま曲がります）`);
    }
  }
  const normalizedKfs = rawKfs
    .filter((k) => k && typeof k === 'object')
    .map((k, kIdx) => ({
      id: k.id || `kf-${idx + 1}-${kIdx + 1}-${Math.random().toString(36).slice(2, 5)}`,
      time: clampKfTime(k.time, clipSpan),
      x: Number(k.x ?? baseX) || 0,
      y: Number(k.y ?? baseY) || 0,
      scale: Math.max(0.05, Number(k.scale ?? baseScale) || 1),
      scaleX: Math.max(0.1, Math.min(4.0, Number(k.scaleX ?? baseScaleX) || 1)),
      scaleY: Math.max(0.1, Math.min(4.0, Number(k.scaleY ?? baseScaleY) || 1)),
      rotation: Number(k.rotation ?? baseRotation) || 0,
      skewX: Math.max(-75, Math.min(75, Number(k.skewX ?? baseSkewX) || 0)),
      skewY: Math.max(-75, Math.min(75, Number(k.skewY ?? baseSkewY) || 0)),
      opacity: Math.max(0, Math.min(1, Number(k.opacity ?? baseOpacity))),
      easing: VALID_EASINGS.has(k.easing) ? k.easing : 'easeOut',
      ...(k.zIndex !== undefined && k.zIndex !== null && !Number.isNaN(Number(k.zIndex))
        ? { zIndex: Math.round(Number(k.zIndex)), zMode: normalizeZMode(k.zMode ?? raw.zMode) }
        : {}),
      ...(k.filters && typeof k.filters === 'object' ? { filters: normalizeFilters(k.filters) } : {}),
      ...(k.mask && typeof k.mask === 'object' ? { mask: normalizeMask(k.mask) } : {}),
      ...(Array.isArray(k.colorKeys) ? { colorKeys: normalizeColorKeys(k.colorKeys) } : {}),
    }))
    .sort((a, b) => a.time - b.time);

  const parsedZ =
    raw.zIndex !== undefined && raw.zIndex !== null && raw.zIndex !== '' && !Number.isNaN(Number(raw.zIndex))
      ? Math.round(Number(raw.zIndex))
      : getClipZIndex({ lane, textStyle: clipTextStyle });

  // v7.0.33: enum の無言既定値化（transitionIn / blendMode / textAnim）を
  // 適用時警告に出す（置換先・挙動は従来どおり）。
  if (raw.transitionIn !== undefined && raw.transitionIn !== null && raw.transitionIn !== '' && !VALID_TRANSITIONS.has(raw.transitionIn)) {
    warnings.push(`クリップ${clipWarnLabel} の transitionIn "${String(raw.transitionIn)}" は不正なため "cut" に置き換えました`);
  }
  if (raw.blendMode !== undefined && raw.blendMode !== null && raw.blendMode !== '' && !VALID_BLEND_MODES.has(raw.blendMode)) {
    warnings.push(`クリップ${clipWarnLabel} の blendMode "${String(raw.blendMode)}" は不正なため "source-over" に置き換えました`);
  }
  if (clipTextStyle && raw.textAnim !== undefined && raw.textAnim !== null && raw.textAnim !== '' && !VALID_TEXT_ANIMS.has(raw.textAnim)) {
    warnings.push(`クリップ${clipWarnLabel} の textAnim "${String(raw.textAnim)}" は不正なため "none" に置き換えました`);
  }

  return {
    id: raw.id || `clip-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
    assetId: resolvedAsset?.id || (clipShapeStyle ? `shape-only-${idx + 1}` : `text-only-${idx + 1}`),
    lane,
    zIndex: parsedZ,
    ...(raw.zMode ? { zMode: normalizeZMode(raw.zMode) } : {}),
    ...(raw.groupId ? { groupId: String(raw.groupId) } : {}),
    ...(isRig ? { isRig: true, rigName: raw.rigName ? String(raw.rigName) : String(raw.id || `RIG-${idx + 1}`) } : {}),
    ...(raw.isMidiStage ? { isMidiStage: true } : {}),
    ...(Number(raw.midiStageOffset) ? { midiStageOffset: Math.max(-3600, Math.min(3600, Number(raw.midiStageOffset))) } : {}),
    ...(isRig && Array.isArray(raw.expressions) && raw.expressions.length > 0
      ? { expressions: normalizeRigExpressions(raw.expressions) }
      : {}),
    ...(isRig && Array.isArray(raw.poses) && raw.poses.length > 0
      ? { poses: normalizeRigPoses(raw.poses) }
      : {}),
    ...(raw.parentId ? { parentId: String(raw.parentId) } : {}),
    ...(Array.isArray(raw.assetSwaps) && raw.assetSwaps.length > 0 ? { assetSwaps: normalizeAssetSwaps(raw.assetSwaps) } : {}),
    ...(raw.swapMorph && typeof raw.swapMorph === 'object' ? { swapMorph: normalizeSwapMorph(raw.swapMorph) } : {}), // v8.1.13
    ...(normalizeDye(raw.dye) ? { dye: normalizeDye(raw.dye) } : {}), // v8.2.0
    ...(normalizeFlexBone(raw.flexBone) ? { flexBone: normalizeFlexBone(raw.flexBone) } : {}), // v8.4.0
    ...(raw.autoBlink && typeof raw.autoBlink === 'object' ? { autoBlink: normalizeAutoBlink(raw.autoBlink) } : {}),
    ...(raw.autoLipSync && typeof raw.autoLipSync === 'object' ? { autoLipSync: normalizeAutoLipSync(raw.autoLipSync) } : {}),
    ...(raw.springFollow && typeof raw.springFollow === 'object' ? { springFollow: normalizeSpringFollow(raw.springFollow) } : {}),
    ...(raw.rigLight && typeof raw.rigLight === 'object' ? { rigLight: normalizeRigLight(raw.rigLight) } : {}),
    ...(raw.isRig && raw.rigZOrder ? { rigZOrder: true } : {}),
    ...(normalizeJointCut(raw.jointCut) ? { jointCut: normalizeJointCut(raw.jointCut) } : {}),
    ...(raw.castShadow ? { castShadow: true } : {}),
    ...(raw.receiveShadow === false ? { receiveShadow: false } : {}),
    ...(typeof raw.shadowGroup === 'string' && raw.shadowGroup.trim()
      ? { shadowGroup: raw.shadowGroup.trim().slice(0, 32) }
      : {}),
    ...(raw.autoEyeSaccade && typeof raw.autoEyeSaccade === 'object' ? { autoEyeSaccade: normalizeAutoEyeSaccade(raw.autoEyeSaccade) } : {}),
    ...(raw.parallaxDepth !== undefined && !Number.isNaN(Number(raw.parallaxDepth))
      ? { parallaxDepth: Math.max(-1, Math.min(1, Number(raw.parallaxDepth))) }
      : {}),
    ...(raw.hidden ? { hidden: true } : {}),
    startTime,
    endTime,
    fitMode: raw.fitMode === 'cover' ? 'cover' : raw.fitMode === 'native' || raw.fitMode === 'none' ? 'native' : 'contain',
    transitionIn: VALID_TRANSITIONS.has(raw.transitionIn) ? raw.transitionIn : 'cut',
    transitionDuration: Math.max(0.01, Number(raw.transitionDuration ?? 0.16) || 0.16),
    fadeOutDuration: Math.max(0, Number(raw.fadeOutDuration ?? 0) || 0),
    blendMode: VALID_BLEND_MODES.has(raw.blendMode) ? raw.blendMode : 'source-over',
    volume: raw.volume !== undefined ? Math.max(0, Math.min(2, Number(raw.volume))) : 1,
    ...(resolvedVideoLoopMode ? { videoLoopMode: resolvedVideoLoopMode } : {}),
    ...(hasTrimStart || hasTrimEnd || hasTrimDur || (isVid && hasSpeed)
      ? { videoTrimStart: Number(resolvedTrimStart.toFixed(3)) }
      : {}),
    ...(resolvedTrimEnd !== undefined
      ? { videoTrimEnd: Number(resolvedTrimEnd.toFixed(3)) }
      : {}),
    ...(clipTextStyle
      ? {
          textStyle: { ...clipTextStyle },
          textAnim: VALID_TEXT_ANIMS.has(raw.textAnim) ? raw.textAnim : 'none',
          animSpeed: Math.max(0.25, Number(raw.animSpeed ?? 1) || 1),
        }
      : {}),
    ...(clipShapeStyle
      ? {
          shapeStyle: { ...clipShapeStyle },
        }
      : {}),
    ...(clipFrameStyle && frameStyleHasEffect(clipFrameStyle)
      ? {
          frameStyle: { ...clipFrameStyle },
        }
      : {}),
    ...(clipBackdropBlur
      ? {
          backdropBlur: { ...clipBackdropBlur },
        }
      : {}),
    ...(clipPosterizeFps
      ? {
          posterizeFps: clipPosterizeFps,
        }
      : {}),
    ...(clipBeatMod
      ? {
          beatMod: { ...clipBeatMod },
        }
      : {}),
    ...(clipEffectSet ? { effectSet: clipEffectSet } : {}),
    x: baseX,
    y: baseY,
    scale: baseScale,
    scaleX: baseScaleX,
    scaleY: baseScaleY,
    rotation: baseRotation,
    skewX: baseSkewX,
    skewY: baseSkewY,
    opacity: baseOpacity,
    anchorX: Math.max(-50, Math.min(50, Number(tr.anchorX ?? raw.anchorX ?? 0) || 0)),
    anchorY: Math.max(-50, Math.min(50, Number(tr.anchorY ?? raw.anchorY ?? 0) || 0)),
    flipX: Boolean(tr.flipX ?? raw.flipX),
    flipY: Boolean(tr.flipY ?? raw.flipY),
    filters: {
      brightness: Number(flt.brightness ?? 100),
      contrast: Number(flt.contrast ?? 100),
      saturate: Number(flt.saturate ?? 100),
      hue: Number(flt.hue ?? 0),
      blur: Number(flt.blur ?? 0),
      rgbSplit: Math.max(0, Math.min(30, Number(flt.rgbSplit ?? 0) || 0)),
      glitch: Math.max(0, Math.min(100, Number(flt.glitch ?? 0) || 0)),
      waveDistort: Math.max(0, Math.min(100, Number(flt.waveDistort ?? 0) || 0)),
      waveFreq: Math.max(1, Math.min(30, Number(flt.waveFreq ?? 8) || 8)),
      silhouetteColor: /^#[0-9a-fA-F]{6}$/.test(String(flt.silhouetteColor || '')) ? String(flt.silhouetteColor).toLowerCase() : '#000000',
      silhouetteStrength: Math.max(0, Math.min(100, Number(flt.silhouetteStrength ?? 0) || 0)),
      // v8.1.3: 新フィルターは既定値でない項目だけ（バイト同一の担保）
      ...pickPixelFilters(flt),
    },
    audioReactive: {
      zoom: Number(react.zoom ?? 0),
      glow: Number(react.glow ?? 0),
      glitch: Number(react.glitch ?? 0),
      shake: Number(react.shake ?? 0),
    },
    colorKeys: normalizeColorKeys(raw.colorKeys),
    ...(raw.mask && typeof raw.mask === 'object' ? { mask: normalizeMask(raw.mask) } : {}),
    ...(extractAiComment(raw) ? { aiComment: extractAiComment(raw) } : {}),
    keyframes: normalizedKfs,
  };
}

function resolveZipEntry(zip, baseDir, relPath) {
  if (!relPath) return null;
  const cleanRel = String(relPath).replace(/^\.\//, '').replace(/^\//, '');
  const fullPath = baseDir ? `${baseDir}${cleanRel}` : cleanRel;
  return zip.file(fullPath) || zip.file(cleanRel) || null;
}

/**
 * v7.0.1: an entry's declared uncompressed size WITHOUT inflating it.
 * Sources, in order: the ZIP central-directory manifest
 * (zipEntries.js / streaming install — `rawSize`), a size stamped on
 * the entry object itself, then JSZip's own directory record
 * (`_data.uncompressedSize`, present after loadAsync). Returns null
 * when no source knows — callers then fall back to expanding and
 * checking the actual size afterwards.
 */
function zipEntryDeclaredSize(entry, directoryEntries = null) {
  if (!entry) return null;
  const fromDirectory = directoryEntries?.get?.(entry.name)?.rawSize;
  if (Number.isFinite(fromDirectory)) return Math.max(0, fromDirectory);
  if (Number.isFinite(entry.rawSize)) return Math.max(0, entry.rawSize);
  const fromJsZip = entry._data?.uncompressedSize;
  if (Number.isFinite(fromJsZip)) return Math.max(0, fromJsZip);
  return null;
}

/**
 * v6.20.31: a JSZip-shaped read handle over a streaming install
 * (zipStreamInstall.js). importProjectZip only ever uses zip.file(),
 * zip.files and entry.async('string' | 'arraybuffer' | 'blob') on the
 * project path; the shim serves those from the install records in
 * IndexedDB, so the whole downstream import (asset registration,
 * entryRef wiring, clip normalization) runs unchanged — only the
 * entry store behind the entryRefs differs (IndexedDB instead of the
 * retained ZIP bytes).
 */
function buildInstalledZipHandle(source) {
  const files = {};
  for (const record of source.entries.values()) {
    files[record.name] = {
      name: record.name,
      dir: false,
      // v7.0.1: declared size from the install manifest, so callers
      // can budget-check an entry before reading its bytes back.
      rawSize: record.rawSize,
      async: async (type) => {
        const buf = await source.store.readEntryBytes(record);
        if (type === 'arraybuffer') return buf;
        if (type === 'blob') return new Blob([buf]);
        if (type === 'string') return new TextDecoder('utf-8').decode(buf);
        if (type === 'uint8array') return new Uint8Array(buf);
        throw new Error(`未対応の読み出し形式です: ${type}`);
      },
    };
  }
  for (const d of source.dirs || []) {
    if (!files[d]) files[d] = { name: d, dir: true };
  }
  return {
    files,
    file: (name) => {
      const f = files[name];
      return f && !f.dir ? f : null;
    },
  };
}

/**
 * v7.0.40: a JSZip-shaped read handle over a LIVE streaming install
 * (zipStreamInstall.js liveSource). Entries may not have arrived yet:
 * file() hands out an entry whose async() waits for that entry's
 * arrival (and fails with code 'VS_ENTRY_NOT_FOUND' when the install
 * settled without it), so the import pipeline below starts the moment
 * project.json lands and each byte-needing step waits only for its
 * own entry. `files` is a snapshot of what has arrived so far —
 * callers that enumerate it (directory scans) await
 * liveSource.settled first, exactly as the import does before its
 * group / extra-image scans.
 */
function buildLiveZipHandle(liveSource) {
  const entryCache = new Map();
  const makeEntry = (name) => ({
    name,
    dir: false,
    get rawSize() {
      return liveSource.entries.get(name)?.rawSize;
    },
    async: async (type) => {
      const record = await liveSource.waitForEntry(name);
      if (!record) {
        const err = new Error(`ZIPエントリが見つかりません: ${name}`);
        err.code = 'VS_ENTRY_NOT_FOUND';
        throw err;
      }
      const buf = await liveSource.store.readEntryBytes(record);
      if (type === 'arraybuffer') return buf;
      if (type === 'blob') return new Blob([buf]);
      if (type === 'string') return new TextDecoder('utf-8').decode(buf);
      if (type === 'uint8array') return new Uint8Array(buf);
      throw new Error(`未対応の読み出し形式です: ${type}`);
    },
  });
  const entryFor = (name) => {
    if (!entryCache.has(name)) entryCache.set(name, makeEntry(name));
    return entryCache.get(name);
  };
  return {
    get files() {
      const files = {};
      for (const record of liveSource.entries.values()) {
        files[record.name] = { name: record.name, dir: false, rawSize: record.rawSize };
      }
      for (const d of liveSource.dirs || []) {
        if (!files[d]) files[d] = { name: d, dir: true };
      }
      return files;
    },
    file: (name) => {
      if (liveSource.entries.has(name)) return entryFor(name);
      // Not arrived yet: while the install is still running the entry
      // may still come, so hand out a waiting entry. Once the install
      // has settled, absence is final and file() answers null, exactly
      // like the classic handles.
      if (!liveSource.isComplete()) return entryFor(name);
      return null;
    },
  };
}

function yieldToUiFrame() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function importProjectZip(zipFile, { onProgress, preloadedZip = null, onEstimate = null, preloadedSource = null, onPlayable = null } = {}) {
  const report = async (progress, step, detail = '', log = null) => {
    onProgress?.({ progress, step, detail, ...(log ? { log } : {}) });
    await yieldToUiFrame();
  };
  // v6.20.29: フェーズ所要の計測（記録のみ。処理内容・順序は変えない）。
  // 復元経路と同名の [読込] フェーズ行を、既存の report() の log
  // チャネルに相乗りして残すための起点。
  const phaseT0 = performance.now();
  const phaseMs = () => Math.round(performance.now() - phaseT0);

  const sizeMbText = zipFile?.size ? `${(zipFile.size / (1024 * 1024)).toFixed(2)} MB` : '';
  await report(0.05, 'ZIPアーカイブを展開中...', sizeMbText);

  // v7.0.40: a live source (streaming install still in flight) gets
  // the live handle; the import then starts as soon as project.json
  // has arrived and waits per-entry for the rest.
  const liveSource = preloadedSource?.liveSource || null;
  const zip =
    preloadedZip ||
    (liveSource
      ? buildLiveZipHandle(liveSource)
      : preloadedSource
        ? buildInstalledZipHandle(preloadedSource)
        : await JSZip.loadAsync(zipFile));

  // v6.20.7: build a deferred-extraction store from the ZIP central
  // directory (see zipEntries.js). Audio assets are then registered from
  // the directory alone — no per-entry inflation at import — and each
  // entry is extracted only when the asset is actually used. Any failure
  // leaves the store null and import follows the classic flow.
  let zipEntryStore = null;
  // v6.20.29: コンテナstore（ZIP目録）構築の所要とサイズ。構築できた
  // ときだけ値が入り、目録照合の report にフェーズ行として相乗りする。
  // v6.20.31: 行の組み立てを zipStoreLine に一本化（従来経路の文言は不変）。
  let zipStorePhase = null;
  let zipStoreLine = null;
  if (liveSource) {
    // v7.0.40: live streaming install — the manifest Map is still
    // growing; the store wraps it by reference, so entryRefs resolved
    // through it see entries installed later. The catalog cross-check
    // below runs staged (arrived = checked, in-flight = pending).
    zipEntryStore = liveSource.store;
    zipStoreLine = '[読込] ストリーミングインストール中 (ライブ読込: project.json 到着時点で構築開始)';
  } else if (preloadedSource) {
    // v6.20.31: streaming install — the entries already sit in
    // IndexedDB and the install's manifest IS the directory; the
    // cross-check below runs against it unchanged.
    zipEntryStore = preloadedSource.store;
    const mb = (preloadedSource.receivedBytes || 0) / (1024 * 1024);
    zipStoreLine = `[読込] ストリーミングインストール 完了 (${preloadedSource.entries.size}エントリ, ${mb.toFixed(1)} MB)`;
  } else {
  try {
    if (zipFile instanceof Blob) {
      const rawZipBytes = await zipFile.arrayBuffer();
      const storeT0 = performance.now();
      zipEntryStore = createZipEntryStore(rawZipBytes, (name) => {
        const entry = zip.file(name);
        if (!entry) return Promise.reject(new Error(`ZIPエントリが見つかりません: ${name}`));
        return entry.async('arraybuffer');
      });
      if (zipEntryStore) {
        zipStorePhase = {
          mb: rawZipBytes.byteLength / (1024 * 1024),
          ms: Math.round(performance.now() - storeT0),
        };
        zipStoreLine = `[読込] コンテナstore構築 完了 (${zipStorePhase.mb.toFixed(1)} MB, ${zipStorePhase.ms}ms)`;
      }
    }
  } catch (err) {
    console.warn('[VERMILION] ZIP目録の解析に失敗したため通常展開にフォールバックします:', err);
    zipEntryStore = null;
    zipStoreLine = null;
  }
  }

  let projectEntry = null;
  let baseDir = '';

  // v7.0.40: in live mode the installer already knows the exact
  // project.json entry name (it is what triggered this import), so
  // resolve from it directly; if it has not arrived yet, wait for the
  // install to settle and fall back to the classic name scan over the
  // then-complete directory snapshot.
  if (liveSource && liveSource.projectEntryName) {
    projectEntry = zip.file(liveSource.projectEntryName);
    const slashIdx = liveSource.projectEntryName.lastIndexOf('/');
    baseDir = slashIdx >= 0 ? liveSource.projectEntryName.slice(0, slashIdx + 1) : '';
  }
  if (!projectEntry && liveSource && !liveSource.isComplete()) {
    await liveSource.settled.catch(() => {});
    if (liveSource.projectEntryName) {
      projectEntry = zip.file(liveSource.projectEntryName);
      const slashIdx = liveSource.projectEntryName.lastIndexOf('/');
      baseDir = slashIdx >= 0 ? liveSource.projectEntryName.slice(0, slashIdx + 1) : '';
    }
  }
  if (!projectEntry) {
    projectEntry = zip.file('project.json');
    if (!projectEntry) {
      const candidates = Object.keys(zip.files)
        .filter((p) => !zip.files[p].dir && /(^|\/)project\.json$/i.test(p))
        .sort((a, b) => a.length - b.length);
      if (candidates.length > 0) {
        const chosen = candidates[0];
        projectEntry = zip.file(chosen);
        const slashIdx = chosen.lastIndexOf('/');
        baseDir = slashIdx >= 0 ? chosen.slice(0, slashIdx + 1) : '';
      }
    }
  }

  if (!projectEntry) {
    throw new Error('ZIP内に project.json が見つかりませんでした。');
  }

  await report(0.16, 'project.json を解析中...', projectEntry.name, '[読込] ZIP展開 OK');
  let project;
  try {
    const rawText = await projectEntry.async('string');
    project = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`project.json のJSON構文エラー: ${err.message}`);
  }

  // v6.20.8: cheap size estimate for the session load log's auto-check.
  // At this point only the ZIP directory and project.json have been read,
  // so these numbers are known before any expensive import phase runs.
  try {
    onEstimate?.({
      zipSize: zipFile?.size ?? null,
      entryCount: zipEntryStore
        ? zipEntryStore.entries.size
        : Object.values(zip.files).filter((f) => !f.dir).length,
      assetCount: Array.isArray(project.assets) ? project.assets.length : 0,
    });
  } catch (_) {
    /* estimate is advisory only */
  }

  let audioEntry = resolveZipEntry(zip, baseDir, project.audio?.file);
  if (!audioEntry) {
    const findAudioCandidate = () =>
      Object.keys(zip.files).find(
        (p) =>
          !zip.files[p].dir &&
          p.startsWith(baseDir) &&
          /\.(wav|mp3|m4a|ogg|aac|flac|mp4|webm)$/i.test(p)
      );
    let audioCandidate = findAudioCandidate();
    // v7.0.40: in live mode the directory snapshot may simply not
    // contain the audio entry yet — wait for the install to settle
    // and scan once more before giving up.
    if (!audioCandidate && liveSource && !liveSource.isComplete()) {
      await liveSource.settled.catch(() => {});
      audioCandidate = findAudioCandidate();
    }
    if (audioCandidate) audioEntry = zip.file(audioCandidate);
  }
  if (!audioEntry) {
    throw new Error('ZIP内に音源ファイルが見つかりませんでした。');
  }

  // v6.20.7: cross-check the directory against project.json. Only when
  // every referenced file is present in the manifest do we trust it for
  // deferred registration; otherwise this import falls back entirely.
  // v7.0.40: in live mode the check is STAGED — entries that have
  // arrived are checked now, entries still in flight are recorded as
  // pending instead of failing the check, and the pending set is
  // re-checked once the install settles (see the settlement gate
  // before the group scan). A name still missing at settlement drops
  // the store exactly like a classic mismatch.
  let catalogPendingNames = null;
  if (zipEntryStore) {
    const pendingNames = new Set();
    const checkRef = (entry) => {
      if (!entry) return false;
      if (zipEntryStore.entries.has(entry.name)) return true;
      if (liveSource && !liveSource.isComplete()) {
        pendingNames.add(entry.name);
        return true;
      }
      return false;
    };
    let manifestOk = checkRef(projectEntry) && checkRef(audioEntry);
    if (manifestOk) {
      for (const meta of Array.isArray(project.assets) ? project.assets : []) {
        if (!meta?.file) continue;
        const entry = resolveZipEntry(zip, baseDir, meta.file);
        if (!checkRef(entry)) {
          manifestOk = false;
          break;
        }
      }
    }
    // v6.20.27: 区間連結形式の場合は区間ファイルも目録照合の対象にする。
    if (manifestOk && Array.isArray(project.audio?.files)) {
      for (const f of project.audio.files) {
        if (!f?.file) continue;
        const entry = resolveZipEntry(zip, baseDir, f.file);
        if (!checkRef(entry)) {
          manifestOk = false;
          break;
        }
      }
    }
    if (manifestOk && liveSource && pendingNames.size > 0) {
      catalogPendingNames = pendingNames;
      await report(
        0.20,
        'ZIP目録を確認中...',
        `${zipEntryStore.entries.size}エントリ (段階的照合)`,
        [
          `[読込] ZIP目録: 段階的照合 (到着済みは照合OK・未到着${pendingNames.size}件は保留)`,
          ...(zipStoreLine ? [zipStoreLine] : []),
        ]
      );
    } else if (manifestOk) {
      await report(
        0.20,
        'ZIP目録を確認中...',
        `${zipEntryStore.entries.size}エントリ`,
        [
          `[読込] ZIP目録: ${zipEntryStore.entries.size}エントリ (CRC照合OK)`,
          ...(zipStoreLine ? [zipStoreLine] : []),
        ]
      );
    } else {
      await report(
        0.20,
        'ZIP目録を確認中...',
        '一部エントリが目録と不一致',
        [
          `[読込] ZIP目録: ${zipEntryStore.entries.size}エントリ (一部不一致・通常展開にフォールバック)`,
          ...(zipStoreLine ? [zipStoreLine] : []),
        ]
      );
      zipEntryStore = null;
    }
  }

  const audioShortName = audioEntry.name.split('/').pop() || 'audio';
  await report(0.24, '音源ファイルを展開中...', audioShortName);
  const audioArrayBuf = await audioEntry.async('arraybuffer');

  const metaAudioDuration = Number(project.audio?.duration) || 0;
  await report(
    0.35,
    metaAudioDuration > 0 ? '音源を登録中（デコードは再生時）...' : '音声データをデコード中...',
    `${audioShortName} (${(audioArrayBuf.byteLength / (1024 * 1024)).toFixed(1)} MB)`
  );
  async function prepareMainAudio() {
    const audioFileName =
      (project.audio?.file && project.audio.file.split('/').pop()) ||
      audioEntry.name.split('/').pop() ||
      'audio.wav';
    const restoredAudioFile = new File([audioArrayBuf], audioFileName);
    const previousNames =
      Array.isArray(project.audio?.previousNames) && project.audio.previousNames.length > 0
        ? { previousNames: project.audio.previousNames.map(String).slice(-10) }
        : {};

    // v8.0.0: MIDI メイン。audio.file のバイト列を SMF としてパースし、
    // 曲モデル + パート設定で登録する。PCM はここでは作らない
    // (初回再生・書き出し時に ensureMainAudioBuffer がベイクする)。
    // パースできない .mid はプレイヤー側の明快なエラーで読み込みを止める。
    if (project.audio?.kind === 'midi') {
      const song = parseMidiSong(audioArrayBuf.slice(0), project.audio?.name || audioFileName);
      const data = createMidiMainAudioData({
        file: restoredAudioFile,
        name: project.audio?.name || audioFileName,
        bytes: new Uint8Array(audioArrayBuf),
        song,
        settings: project.audio?.midi,
      });
      return { ...data, ...previousNames };
    }

    // v6.20.27: 区間連結形式（audio.files[]）は区間ごとに登録する。
    // ZIP 由来の区間はバイトを持たず entryRef だけを保持し、デコードは
    // 再生時に区間単位で行う。目録が使えない場合はバイトを展開して持つ。
    const audioFilesMeta = Array.isArray(project.audio?.files) ? project.audio.files : null;
    if (audioFilesMeta && audioFilesMeta.length > 1) {
      const segments = [];
      let segmentsOk = true;
      for (const f of audioFilesMeta) {
        const entry = f?.file ? resolveZipEntry(zip, baseDir, f.file) : null;
        if (!entry) {
          segmentsOk = false;
          break;
        }
        const segName = f.name || entry.name.split('/').pop() || 'audio';
        const segDuration = Number(f.duration) || 0;
        // v7.0.40: in live mode the segment's directory record may
        // still be in flight — wait for this entry only.
        const entryInfo = zipEntryStore
          ? liveSource
            ? await liveSource.waitForEntry(entry.name)
            : zipEntryStore.entries.get(entry.name)
          : null;
        if (entryInfo) {
          segments.push(
            createMainSegment({
              name: segName,
              duration: segDuration,
              entryRef: { store: zipEntryStore, ...entryInfo },
            })
          );
        } else {
          const buf = await entry.async('arraybuffer');
          segments.push(createMainSegment({ name: segName, duration: segDuration, file: new File([buf], segName) }));
        }
      }
      if (segmentsOk && segments.length > 1) {
        // v7.0.4: files[] が全区間同じファイルを指している場合（1つの
        // ファイルを時間範囲で区切った記述）は、そのままだと全区間が
        // 曲全体を頭から再生してしまう。全体ファイルとして読み直し、
        // フレーム境界で区間化し直す。直せない場合は警告だけ残す。
        const repair = await repairDegenerateMainSegments(segments, {
          name: project.audio?.name || audioFileName,
        });
        let provenance = null;
        if (repair.repaired) {
          segments.splice(0, segments.length, ...repair.segments);
          // v7.0.39: 修復が区間列を作り直したので、出自記録も修復時点
          // の新しいものを正とする（project.json の古い記録は退化した
          // 区間列のものなので使わない）。
          provenance = repair.provenance;
          console.warn(
            '[VERMILION] audio.files[] の全区間が同じファイルを指していたため、全体ファイルから区間化し直しました'
          );
        } else if (repair.degenerate) {
          console.warn(
            '[VERMILION] audio.files[] の全区間が同じファイルを指していますが修復できませんでした:',
            repair.reason
          );
        } else {
          // v7.0.39: 通常の区間列には project.json の出自記録を引き継ぐ
          // （照合は適格判定時に目録 CRC と実バイトで行う）。
          provenance = normalizeMainProvenance(project.audio?.provenance);
        }
        return createSegmentedMainAudioData({
          segments,
          name: project.audio?.name || audioFileName,
          previousNames: previousNames.previousNames || null,
          provenance,
        });
      }
      // 区間が揃わない場合は従来形式（audio.file = 先頭区間）として読み込む。
    }

    // v6.20.6: project.json に尺メタデータがある場合はデコードせず登録だけにする。
    // 長大な音源（例: 41分）を読み込み時に PCM 展開するとスマホのタブが
    // メモリ死するため、実デコードは再生・書き出し時の
    // ensureMainAudioBuffer() に先送りする。尺はメタデータを正とする。
    if (metaAudioDuration > 0) {
      // v6.20.27: 単一ファイルでも長尺MP3はフレーム境界で自動区間化する
      // （デコードはしない）。分割できない形式は従来の遅延登録のまま。
      const autoSeg = await buildAutoSegmentsFromFile(restoredAudioFile);
      if (autoSeg) {
        return createSegmentedMainAudioData({
          segments: autoSeg.segments,
          name: project.audio?.name || audioFileName,
          previousNames: previousNames.previousNames || null,
          provenance: autoSeg.provenance,
        });
      }
      return createLazyMainAudioData({
        file: restoredAudioFile,
        name: project.audio?.name || audioFileName,
        duration: metaAudioDuration,
        previousNames: previousNames.previousNames || null,
      });
    }

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    let decodedAudio;
    try {
      decodedAudio = await audioCtx.decodeAudioData(audioArrayBuf.slice(0));
    } finally {
      await audioCtx.close().catch(() => {});
    }

    const peaks = extractPeaks(decodedAudio, peakSamplesForDuration(decodedAudio.duration));
    return {
      audioBuffer: decodedAudio,
      peaks,
      duration: decodedAudio.duration,
      file: restoredAudioFile,
      name: project.audio?.name || audioFileName,
      ...previousNames,
    };
  }

  // Bound temporary bitmap memory. Video and audio clips run one at a time.
  const nav = window.navigator || {};
  const limit = /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) ||
    nav.maxTouchPoints > 1 || nav.deviceMemory <= 4 ? 2 : 4;
  let lastUpdate = -Infinity;
  async function loadOrdered(items, load, start, span, label, serial = () => false, phaseLabel = null) {
    const result = [];
    // v6.20.29: フェーズ行（開始 / 250件ごとの進捗）を、既存の
    // スロットル済み report に相乗りさせるための状態（記録のみ）。
    let phaseStartLogged = false;
    let phaseLogBucket = 0;
    for (let i = 0; i < items.length;) {
      if (audioFailure) throw audioFailure;
      if (serial(items[i])) await mainAudio;
      let end = i + 1;
      if (!serial(items[i])) {
        while (end < items.length && end - i < limit && !serial(items[end])) end++;
      }
      const batch = await Promise.allSettled(items.slice(i, end).map((item, k) => load(item, i + k)));
      for (const entry of batch) {
        if (entry.status === 'rejected') throw entry.reason;
        if (entry.value) result.push(entry.value);
      }
      i = end;
      if (i === items.length || performance.now() - lastUpdate >= 100) {
        lastUpdate = performance.now();
        let phaseLog = null;
        if (phaseLabel) {
          const lines = [];
          if (!phaseStartLogged) {
            phaseStartLogged = true;
            lines.push(`[読込] ${phaseLabel} 開始`);
          }
          const bucket = Math.floor(i / 250);
          if (bucket > phaseLogBucket) {
            phaseLogBucket = bucket;
            lines.push(`[読込] ${phaseLabel} 進捗 (${i}/${items.length})`);
          }
          if (lines.length > 0) phaseLog = lines;
        }
        await report(start + span * i / items.length, label + ' (' + i + '/' + items.length + ')', result[result.length - 1]?.name || '', phaseLog);
      }
    }
    return result;
  }

  // v7.0.40: ライブ読込の仮登録 (placeholder) と早期構築。
  // project.json のメタデータだけから素材を仮登録しておき、実体の
  // バイトが要る処理 (画像のキャンバス化・動画のバイト保持・SE の
  // 目録登録) は到着で同一オブジェクトへ充足する (loadAssetWith-
  // Placeholder)。レンダラは canvas / frames が無い素材を「描かない」
  // ことで既にこの状態を許容している (遅延動画 v7.0.9 と同じ作法) ため、
  // 仮登録のまま描画しても無表示になるだけである。
  const placeholderById = new Map();
  const placeholderDeck = [];

  // v7.0.40: project.json だけから決まるスカラー群 (最終組み立てと
  // 早期組み立てで同じ導出を使うための一本化)。
  function deriveProjectScalars() {
    const timing = project.timing || {};
    const bpm = Math.max(40, Math.min(300, Number(timing.bpm) || 128));
    const beatOffset = Number(timing.beatOffset) || 0;
    const quantizeEnabled = timing.quantizeEnabled !== undefined ? Boolean(timing.quantizeEnabled) : true;

    const mutedLanes = [false, false, false, false];
    const soloLanes = [false, false, false, false];
    const lockedLanes = [false, false, false, false];
    if (Array.isArray(project.tracks)) {
      project.tracks.forEach((t) => {
        const idx = Number(t?.lane);
        if (idx >= 0 && idx < LANE_COUNT) {
          mutedLanes[idx] = Boolean(t.muted);
          soloLanes[idx] = Boolean(t.solo);
          lockedLanes[idx] = Boolean(t.locked);
        }
      });
    }

    const stageBg = project.stage?.background || {};
    const bgConfig = {
      c1: stageBg.c1 || '#09090b',
      c2: stageBg.c2 || stageBg.c1 || '#09090b',
    };
    // v8.1.0: ステージサイズは project.stage.width/height が正。無い
    // プロジェクト (旧版で保存されたもの) は既定 720x1280。
    const stageSize =
      normalizeStageSize({ width: project.stage?.width, height: project.stage?.height }) ||
      { ...DEFAULT_STAGE_SIZE };
    const animStage = project.stage?.animatedImage || {};
    const proStage = project.stage?.proExport || {};
    const exportConfig = {
      fps: Number(project.stage?.fps) || EXPORT_FPS,
      bitrate: Number(project.stage?.bitrate) || 6_000_000,
      ...(animStage.format ? { animFormat: animStage.format } : {}),
      ...(animStage.resolution ? { animResolution: animStage.resolution } : {}),
      ...(animStage.fps ? { animFps: Number(animStage.fps) } : {}),
      ...(animStage.loopCount !== undefined ? { animLoopCount: Number(animStage.loopCount) } : {}),
      ...(animStage.gifColors ? { gifColors: Number(animStage.gifColors) } : {}),
      ...(animStage.gifDither !== undefined ? { gifDither: Boolean(animStage.gifDither) } : {}),
      ...(animStage.webpQuality ? { webpQuality: Number(animStage.webpQuality) } : {}),
      ...(animStage.transparentBg !== undefined ? { animTransparentBg: Boolean(animStage.transparentBg) } : {}),
      ...(proStage.container ? { proContainer: proStage.container } : {}),
      ...(proStage.videoCodec ? { proVideoCodec: proStage.videoCodec } : {}),
      ...(proStage.h264Profile ? { proH264Profile: proStage.h264Profile } : {}),
      ...(proStage.bitrateMode ? { proBitrateMode: proStage.bitrateMode } : {}),
      ...(proStage.keyFrameIntervalSec !== undefined ? { proKeyFrameIntervalSec: Number(proStage.keyFrameIntervalSec) } : {}),
      ...(proStage.hardwareAcceleration ? { proHardwareAcceleration: proStage.hardwareAcceleration } : {}),
      ...(proStage.audioCodec ? { proAudioCodec: proStage.audioCodec } : {}),
      ...(proStage.audioBitrate !== undefined ? { proAudioBitrate: Number(proStage.audioBitrate) } : {}),
      ...(proStage.audioSampleRate !== undefined ? { proAudioSampleRate: Number(proStage.audioSampleRate) } : {}),
      ...(proStage.audioChannels !== undefined ? { proAudioChannels: Number(proStage.audioChannels) } : {}),
    };
    return { bpm, beatOffset, quantizeEnabled, mutedLanes, soloLanes, lockedLanes, bgConfig, exportConfig, stageSize };
  }

  // v7.0.40: 再生可能判定 (複合条件) と早期組み立て。onPlayable が
  // 渡された場合だけ動く (プレイヤーフロー)。条件は「正規化完了 +
  // 開始区間がデコード可能 + t=0 が描ける」。未到着素材は仮表示
  // (無表示→到着で差し替え) が作法なので、t=0 の判定で待つのは
  // 画像だけ (動画はフレーム未抽出でも無表示で通し、SE は無音で通す
  // — 既存の遅延動画・未デコード SE と同じ扱い)。
  let earlyStateCache = null;
  let earlyFired = false;
  function isMainAudioStartDecodable(ad) {
    if (!ad) return false;
    if (ad.audioBuffer) return true;
    const segs = getMainSegments(ad);
    if (segs && segs.length > 0) {
      const first = segs[0];
      return Boolean(first.file instanceof Blob || first.entryRef);
    }
    return ad.file instanceof Blob;
  }
  function isClipDrawableAtStart(clip) {
    const item = placeholderById.get(clip.assetId);
    if (!item) return true;
    if (item.isAudio || item.isVideo) return true;
    if (item.isText || item.textStyle) return true;
    if (item.loadError) return true;
    if (item.pendingBytes) return false;
    return Boolean(item.canvas);
  }
  function maybeFirePlayable() {
    if (!onPlayable || earlyFired || !earlyStateCache) return;
    const t0Clips = earlyStateCache.clips.filter((c) => c.startTime <= 0.01 && c.endTime > 0);
    if (!t0Clips.every(isClipDrawableAtStart)) return;
    earlyFired = true;
    try {
      onPlayable(earlyStateCache);
    } catch (err) {
      console.warn('[VERMILION] onPlayable consumer failed:', err);
    }
    void report(0.55, '再生可能になりました', '読み込みは続いています', '[読込] 早期構築: 再生可能 (読み込み継続中)');
  }
  async function buildEarlyState(audioDataEarly) {
    // project.groupFiles に列挙されたグループだけ先行結合する
    // (最終組み立てと同じ規則。未列挙の groups/*.json は目録が
    // 揃う最終段でのみ拾う)。読めないグループがあれば早期構築
    // 自体を諦める (最終組み立てが正として残る)。
    const groupNamesEarly =
      project.groupNames && typeof project.groupNames === 'object' ? { ...project.groupNames } : {};
    const rawClipsEarly = Array.isArray(project.clips) ? [...project.clips] : [];
    if (Array.isArray(project.groupFiles)) {
      const seenEarly = new Set();
      for (const gf of project.groupFiles) {
        const rel = typeof gf === 'string' ? gf : gf?.file;
        const entry = rel ? resolveZipEntry(zip, baseDir, rel) : null;
        if (gf && typeof gf === 'object' && gf.groupId && gf.name && !groupNamesEarly[gf.groupId]) {
          groupNamesEarly[gf.groupId] = String(gf.name);
        }
        if (!entry || seenEarly.has(entry.name)) continue;
        seenEarly.add(entry.name);
        let gJson;
        try {
          gJson = JSON.parse(await entry.async('string'));
        } catch (_) {
          return null;
        }
        const gid = gJson.groupId ? String(gJson.groupId) : null;
        if (gid && gJson.groupName) {
          groupNamesEarly[gid] = String(gJson.groupName);
        }
        if (gJson.groupNames && typeof gJson.groupNames === 'object') {
          Object.assign(groupNamesEarly, gJson.groupNames);
        }
        if (Array.isArray(gJson.clips)) {
          gJson.clips.forEach((gc) => {
            if (gc && typeof gc === 'object') {
              rawClipsEarly.push(gid && !gc.groupId ? { ...gc, groupId: gid } : gc);
            }
          });
        }
      }
    }
    const stubById = new Map();
    const stubByName = new Map();
    placeholderDeck.forEach((item) => {
      stubById.set(item.id, item);
      if (item.name) stubByName.set(item.name.trim().toLowerCase(), item);
    });
    // 仮登録を作らなかった素材 (図形のみ等) はメタそのままのスタブで
    // 引く (normalizeRestoredClip が読むのは id / textStyle /
    // shapeStyle / isVideo / duration だけ)。
    assetList.forEach((meta) => {
      if (!meta) return;
      const id = meta.id;
      if (!id || stubById.has(id)) return;
      const stub = {
        id,
        name: meta.name || id,
        textStyle: meta.textStyle || null,
        shapeStyle: meta.shapeStyle || null,
        isVideo: Boolean(meta.isVideo || meta.mediaType === 'video'),
        duration: meta.duration,
      };
      stubById.set(id, stub);
      if (stub.name) stubByName.set(stub.name.trim().toLowerCase(), stub);
    });
    const warningsEarly = [];
    const clipsEarly = [];
    rawClipsEarly.forEach((raw, idx) => {
      const clip = normalizeRestoredClip(raw, idx, {
        assetById: stubById,
        assetByName: stubByName,
        maxDur: audioDataEarly.duration,
        warnings: warningsEarly,
      });
      if (clip) clipsEarly.push(clip);
    });
    return {
      audioData: audioDataEarly,
      deck: placeholderDeck,
      clips: clipsEarly,
      ...deriveProjectScalars(),
      groupNames: groupNamesEarly,
      effectSets: normalizeEffectSets(readEffectSetsField(project), warningsEarly),
      // v8.1.8: project.json の fileNameBase が正。無ければ開いた
      // ファイル名から種をまく（vermilion_project_ 形式は種なし）。
      fileNameBase:
        sanitizeFileNameBase(project.fileNameBase) || seedFileNameBaseFromFileName(zipFile?.name),
      assetGroups: normalizeAssetGroups(project.assetGroups),
      sceneGroups: normalizeSceneGroups(project.sceneGroups),
      stills: normalizeStills(project.stills),
      references: [],
      audioCache: null,
      aiEditHistory: normalizeAiEditHistory(project.aiEditHistory),
      warnings: warningsEarly,
    };
  }

  const registeredPaths = new Set();
  // v7.0.20: import-time video bookkeeping for the phase log. Videos
  // are registered lazily (below), so their names are collected here
  // and reported with the 素材ループ completion lines; a video whose
  // bytes cannot even be extracted is recorded with its error so the
  // log names the exact asset instead of failing the whole load.
  const deferredVideoNames = [];
  const failedVideoLoads = [];
  const assetList = Array.isArray(project.assets) ? project.assets : [];
  const serialMedia = m => m && (m.isAudio || m.isVideo || ['video','audio','midi'].includes(m.mediaType) ||
    /\.(mp4|webm|mov|m4v|wav|mp3|m4a|ogg|aac|mid|midi)$/i.test(m.file));

  // v7.0.40: 仮登録の実体化 (メタデータのみ・バイトは読まない)。
  if (liveSource) {
    assetList.forEach((meta, i) => {
      if (!meta) return;
      const assetId = meta.id || `asset-${i + 1}`;
      const assetName =
        meta.name ||
        meta.file?.split('/').pop()?.replace(/\.[^.]+$/, '') ||
        assetId;
      let item = null;
      if (meta.textStyle) {
        item = createTextDeckItem({ id: assetId, name: assetName, textStyle: meta.textStyle });
      } else if (meta.file) {
        const leaf = String(meta.file).split('/').pop() || '';
        const isVidMeta = meta.mediaType === 'video' || meta.isVideo || /\.(mp4|webm|mov|m4v)$/i.test(leaf);
        const isAudMeta = meta.mediaType === 'audio' || meta.isAudio || /\.(wav|mp3|m4a|ogg|aac)$/i.test(leaf);
        const isMidiMeta = meta.mediaType === 'midi' || /\.(mid|midi)$/i.test(leaf);
        if (isMidiMeta) {
          // v8.0.0: MIDI ステージ素材の仮登録 (実体は loadAsset が充足)。
          item = {
            id: assetId,
            name: assetName,
            mediaType: 'midi',
            isMidi: true,
            isMainMidiMirror: Boolean(meta.isMainMidi),
            midiSong: null,
            midiSettings: normalizeMidiSettings(meta.midiSettings),
            duration: Number(meta.duration) || 0,
            logicalWidth: 1920,
            logicalHeight: 1080,
            canvas: null,
            thumbUrl: null,
            pendingBytes: true,
          };
        } else if (isAudMeta) {
          item = createLazyAudioClipAsset(null, {
            id: assetId,
            name: assetName,
            duration: meta.duration,
            mediaExt: leaf.split('.').pop()?.toLowerCase() || 'wav',
          });
          item.pendingBytes = true;
        } else if (isVidMeta) {
          item = createLazyVideoClipAsset(null, {
            id: assetId,
            name: assetName,
            duration: meta.duration,
            mediaExt: leaf.split('.').pop()?.toLowerCase() || 'mp4',
          });
          item.pendingBytes = true;
        } else {
          item = {
            id: assetId,
            name: assetName,
            canvas: null,
            width: Number(meta.width) || 0,
            height: Number(meta.height) || 0,
            pendingBytes: true,
          };
        }
      }
      if (item) {
        placeholderById.set(assetId, item);
        placeholderDeck.push(item);
      }
    });
  }

  async function loadAsset(meta, i) {

    if (!meta) return;
    const assetId = meta.id || `asset-${i + 1}`;
    const assetName =
      meta.name ||
      meta.file?.split('/').pop()?.replace(/\.[^.]+$/, '') ||
      assetId;

    const mediaEntry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
    if (mediaEntry) {
      registeredPaths.add(mediaEntry.name);
      const fileLeaf = mediaEntry.name.split('/').pop() || assetName;
      const isVidMeta = meta.mediaType === 'video' || meta.isVideo || /\.(mp4|webm|mov|m4v)$/i.test(fileLeaf);
      const isAudMeta = meta.mediaType === 'audio' || meta.isAudio || /\.(wav|mp3|m4a|ogg|aac)$/i.test(fileLeaf);
      const isMidiMeta = meta.mediaType === 'midi' || /\.(mid|midi)$/i.test(fileLeaf);
      if (isMidiMeta) {
        // v8.0.0: MIDI ステージ素材。.mid バイト列を読んで曲モデル化する
        // (数十KBなので目録遅延登録はしない)。壊れた独立素材は
        // エラー印のスタブで継続し、プロジェクト全体は止めない
        // (メイン MIDI のミラーは prepareMainAudio 側で先に失敗する)。
        try {
          if (liveSource) await liveSource.waitForEntry(mediaEntry.name);
          const midiBuf = await mediaEntry.async('arraybuffer');
          const song = parseMidiSong(midiBuf.slice(0), assetName);
          const item = createMidiStageAsset({
            id: assetId,
            name: assetName,
            bytes: new Uint8Array(midiBuf),
            song,
            settings: meta.midiSettings,
            isMainMirror: Boolean(meta.isMainMidi),
          });
          if (meta.midiBg) item.midiBg = meta.midiBg;
          return item;
        } catch (err) {
          console.warn('[VERMILION] Failed to load MIDI stage asset, continuing without it:', assetName, err);
          return {
            id: assetId,
            name: assetName,
            mediaType: 'midi',
            isMidi: true,
            isMainMidiMirror: Boolean(meta.isMainMidi),
            loadError: true,
            midiBytes: null,
            midiSong: null,
            midiSettings: normalizeMidiSettings(meta.midiSettings),
            duration: Number(meta.duration) || 0,
            logicalWidth: 1920,
            logicalHeight: 1080,
            canvas: null,
            thumbUrl: null,
          };
        }
      }
      if (isAudMeta && zipEntryStore) {
        // v7.0.40: in live mode the record may still be in flight;
        // waitForEntry resolves with it (or null at settlement, which
        // falls through to the byte-reading path below).
        const entryInfo = liveSource
          ? await liveSource.waitForEntry(mediaEntry.name)
          : zipEntryStore.entries.get(mediaEntry.name);
        if (entryInfo) {
          // v6.20.7: register from the central directory only. Extracting
          // ~1000 small entries one by one was the import bottleneck; the
          // bytes are pulled from the retained ZIP on first use instead.
          return createLazyAudioClipAsset(null, {
            id: assetId,
            name: assetName,
            duration: meta.duration,
            mediaExt: fileLeaf.split('.').pop()?.toLowerCase() || 'wav',
            entryRef: { store: zipEntryStore, ...entryInfo },
          });
        }
      }
      let mediaBlob;
      try {
        mediaBlob = await mediaEntry.async('blob');
      } catch (err) {
        // A single corrupt SE asset must not abort the whole project load:
        // register it as an errored lazy asset and let playback skip it.
        if (isAudMeta) {
          console.warn('[VERMILION] Failed to extract audio asset, skipping:', assetName, err);
          return createLazyAudioClipAsset(null, { id: assetId, name: assetName, duration: meta.duration, loadError: true });
        }
        // v7.0.20: same tolerance for videos — one un-extractable video
        // must not abort the whole project load either. It is registered
        // as an errored lazy video (never extracted, draws nothing) and
        // the failure is named in the phase log at 素材ループ 完了.
        if (isVidMeta) {
          console.warn('[VERMILION] Failed to extract video asset, continuing without it:', assetName, err);
          failedVideoLoads.push({ name: assetName, file: fileLeaf, message: err?.message || String(err) });
          return createLazyVideoClipAsset(null, {
            id: assetId,
            name: assetName,
            duration: meta.duration,
            mediaExt: fileLeaf.split('.').pop()?.toLowerCase() || 'mp4',
            loadError: true,
          });
        }
        // v7.0.40: in live mode an entry that never arrived is the
        // classic "listed but absent" case — the classic handle
        // answers null for it and the asset is skipped entirely.
        // Mark the placeholder errored (it draws nothing, exactly
        // like the final state's missing asset) and skip. Real
        // extraction failures (CRC etc.) still throw, as before.
        if (liveSource && err?.code === 'VS_ENTRY_NOT_FOUND') {
          const ph = placeholderById.get(assetId);
          if (ph) {
            ph.pendingBytes = false;
            ph.loadError = true;
          }
          return undefined;
        }
        throw err;
      }
      if (isVidMeta) {
        // v7.0.20: register videos LAZILY, exactly like the auto-save
        // restore path (v7.0.9). Import used to run createVideoClipAsset
        // inline here; its <video> load waits up to VIDEO_LOAD_TIMEOUT_MS
        // (15 s) for loadeddata, and on a device where that event is slow
        // the throw propagated out of loadOrdered and failed the ENTIRE
        // project load (実機 2026-12-16: hallucination_mv v12/v13, 66 MB,
        // 「動画ファイルの読み込みがタイムアウトしました」 at ~31–36 s).
        // The bytes stay on mediaBlob; the frame strip is extracted on
        // first use through the capped queue in ensureVideoFrames(),
        // where a timeout degrades only that one asset.
        const vidFile = new File([mediaBlob], fileLeaf, { type: mediaBlob.type || 'video/mp4' });
        deferredVideoNames.push(assetName);
        return createLazyVideoClipAsset(vidFile, {
          id: assetId,
          name: assetName,
          duration: meta.duration,
          mediaExt: fileLeaf.split('.').pop()?.toLowerCase() || 'mp4',
        });
      } else if (isAudMeta) {
        // Lazy: register the compressed bytes only. Decoding happens on
        // first playback/export use via ensureAudioBuffer(), so projects
        // with thousands of SE assets stay within phone memory limits.
        return createLazyAudioClipAsset(mediaBlob, {
          id: assetId,
          name: assetName,
          duration: meta.duration,
          mediaExt: fileLeaf.split('.').pop()?.toLowerCase() || 'wav',
        });
      } else {
        const deckItem = await blobToDeckAsset(
          mediaBlob,
          { id: assetId, name: assetName, isText: meta.isText, textStyle: meta.textStyle || null },
          1280
        );
        // v7.0.28: the entry's recorded size (central directory
        // when the fast store exists, the extracted blob's size
        // otherwise — they are the same number) becomes the
        // asset's determined byte size when the canvas is an
        // unmodified decode of it.
        const entryInfo = zipEntryStore?.entries.get(mediaEntry.name);
        attachEntryBytesHint(deckItem, entryInfo?.rawSize ?? mediaBlob.size);
        return deckItem;
      }
    } else if (meta.textStyle) {
      return createTextDeckItem({ id: assetId, name: assetName, textStyle: meta.textStyle });
    }
  }

  // v7.0.40: ライブ読込では、到着した実体を仮登録オブジェクトへ
  // 同一オブジェクトのまま充足する (早期適用済みの state は同じ
  // オブジェクトを見ているため、到着がそのまま画面に映る)。仮登録が
  // 無い素材・ライブでない読込では loadAsset の結果をそのまま返す。
  async function loadAssetWithPlaceholder(meta, i) {
    const item = await loadAsset(meta, i);
    if (!liveSource || !item) return item;
    const ph = placeholderById.get(item.id);
    if (!ph || ph === item) return item;
    Object.assign(ph, item);
    ph.pendingBytes = false;
    maybeFirePlayable();
    return ph;
  }

  async function loadExtra(p, i) {
    const baseName = p.split('/').pop()?.replace(/\.[^.]+$/, '') || `extra-${i + 1}`;
    const imgBlob = await zip.file(p).async('blob');
    const id = `extra-${i + 1}-${baseName}`;
    const deckItem = await blobToDeckAsset(imgBlob, { id, name: baseName }, 1280);
    attachEntryBytesHint(deckItem, imgBlob.size);
    return deckItem;
  }

  async function loadDeck() {
    const deck = await loadOrdered(assetList, loadAssetWithPlaceholder, 0.35, 0.51, '素材を読み込み中', serialMedia, '素材ループ');
    // v7.0.40: ライブ読込では目録が揃ってから追加画像を走査する
    // (走査は到着済みスナップショットに対して行うため)。
    if (liveSource) await liveSource.settled;
    const extraImagePaths = Object.keys(zip.files)
      .filter(
        (p) =>
          !zip.files[p].dir &&
          !registeredPaths.has(p) &&
          p.startsWith(`${baseDir}assets/`) &&
          /\.(png|jpe?g|webp|gif)$/i.test(p)
      )
      .sort();

    return deck.concat(await loadOrdered(extraImagePaths, loadExtra, 0.86, 0.03, '追加画像を読み込み中'));
  }

  let audioFailure;
  const mainAudio = prepareMainAudio().catch(err => {
    audioFailure = err;
    throw err;
  });
  // v7.0.40: 早期構築はメイン音源の登録が済んだ時点から始める
  // (素材ループと並行)。失敗しても本流の読み込みは止めない —
  // 早期状態はあくまで先行表示用で、正は最終組み立てにある。
  if (liveSource && onPlayable) {
    mainAudio.then(
      async (audioDataEarly) => {
        try {
          if (!isMainAudioStartDecodable(audioDataEarly)) return;
          const built = await buildEarlyState(audioDataEarly);
          if (!built) return;
          earlyStateCache = built;
          await report(0.5, 'タイムラインを早期構築しました', '読み込みは続いています', '[読込] 早期構築: タイムライン構築 完了 (読み込み継続中)');
          maybeFirePlayable();
        } catch (err) {
          console.warn('[VERMILION] early build failed; continuing with the full import:', err);
        }
      },
      () => {}
    );
  }
  // v6.20.29: 音源登録と素材ループの完了時刻を観測するだけのタップ
  // （本流の Promise はそのまま使う。記録のみで挙動は変えない）。
  let audioPhaseMs = null;
  let deckPhaseMs = null;
  mainAudio.then(
    () => { audioPhaseMs = phaseMs(); },
    () => {}
  );
  const deckLoad = loadDeck();
  deckLoad.then(
    () => { deckPhaseMs = phaseMs(); },
    () => {}
  );
  const [audioResult, deckResult] = await Promise.allSettled([mainAudio, deckLoad]);
  if (audioResult.status === 'rejected') throw audioResult.reason;
  if (deckResult.status === 'rejected') throw deckResult.reason;
  const audioData = audioResult.value;
  // v7.0.36: MP3変換ダイアログの抑止フラグを引き継ぐ
  // （project.json の audio.mp3ConvertPromptSuppressed）。立てて
  // いないプロジェクトでは何も付けない。
  if (audioData && project?.audio?.mp3ConvertPromptSuppressed === true) {
    audioData.mp3ConvertPromptSuppressed = true;
  }
  // v7.0.39: 出自記録の引き継ぎ（project.json の audio.provenance）。
  // prepareMainAudio がその場で記録したもの（自動区間化・修復の新しい
  // 記録）があればそちらを正とし、無い場合だけ保存されていた記録を
  // 載せる。照合は適格判定時に行うので、ここでは形だけ整える。
  if (audioData && !audioData.mainProvenance) {
    const prov = normalizeMainProvenance(project?.audio?.provenance);
    if (prov) audioData.mainProvenance = prov;
  }
  // v8.0.0: メイン MIDI のミラー素材をメイン音源へ結び直す。曲モデルと
  // パート設定はメイン側のオブジェクトをそのまま共有させ、
  // インスペクタでの音量・ミュート変更がベイクと表示の両方へ効く。
  if (audioData?.kind === 'midi') {
    for (const item of deckResult.value || []) {
      if (item?.isMainMidiMirror) {
        item.midiSong = audioData.midiSong;
        item.midiSettings = audioData.midiSettings;
        item.midiBytes = audioData.midiBytes;
        item.duration = audioData.duration;
        audioData.midiStageAssetId = item.id;
      }
    }
  }
  const restoredDeck = deckResult.value;

  // v7.0.28: pre-determine the split planner's values while the
  // bytes are being born — every deck asset's stored byte size and
  // every main segment's canByteSlice. ZIP-origin values come from
  // the archive's own records (entry hints / entry heads), so this
  // pass is cheap; afterwards planning is pure addition over the
  // determined values and a cold split dialog opens instantly.
  await ensureDeckAssetBytesDetermined(restoredDeck);
  await determineMainAudioByteModel(audioData);

  const lazySeCount = restoredDeck.filter((d) => d?.lazyAudio).length;
  const deferredSeCount = restoredDeck.filter((d) => d?.entryRef).length;
  await report(0.89, '音源と素材の登録を確認中...', `素材${restoredDeck.length}点`, [
    `[読込] 音源登録 完了 (${audioPhaseMs ?? phaseMs()}ms)`,
    audioData.lazyMainAudio
      ? `[読込] メイン音源: メタ尺 ${audioData.duration.toFixed(1)}s（デコードは再生時）`
      : `[読込] メイン音源: デコード完了 ${audioData.duration.toFixed(1)}s`,
    `[読込] 素材ループ 完了 (${restoredDeck.length}件, ${deckPhaseMs ?? phaseMs()}ms)`,
    deferredSeCount > 0
      ? `[読込] 素材 ${restoredDeck.length}件（目録のみ・展開は使用時）`
      : `[読込] 素材 ${restoredDeck.length}件（音声${lazySeCount}件は遅延登録）`,
    // v7.0.20: name the lazily-registered videos and any video whose
    // bytes failed to extract, so a slow/broken video is identifiable
    // from the log instead of surfacing as an anonymous load failure.
    ...(deferredVideoNames.length > 0
      ? [`[読込] 動画 ${deferredVideoNames.length}件は遅延登録（フレーム抽出は使用時）: ${deferredVideoNames.slice(0, 10).join(', ')}${deferredVideoNames.length > 10 ? ` …他${deferredVideoNames.length - 10}件` : ''}`]
      : []),
    ...failedVideoLoads.map(
      (f) => `[読込] 動画の取り込み失敗（その素材のみ未抽出で継続）: ${f.name} (${f.file}): ${f.message}`
    ),
  ]);

  const assetById = new Map();
  const assetByName = new Map();
  restoredDeck.forEach((item) => {
    assetById.set(item.id, item);
    if (item.name) assetByName.set(item.name.trim().toLowerCase(), item);
  });

  const maxDur = audioData.duration;
  const restoredGroupNames =
    project.groupNames && typeof project.groupNames === 'object' ? { ...project.groupNames } : {};
  let rawClips = Array.isArray(project.clips) ? [...project.clips] : [];

  // v4.0.0: Auto-merge split group patch JSONs (project.groupFiles or groups/*.json)
  const groupFileEntries = [];
  const seenGroupEntryPaths = new Set();
  if (Array.isArray(project.groupFiles)) {
    for (const gf of project.groupFiles) {
      const rel = typeof gf === 'string' ? gf : gf?.file;
      const entry = resolveZipEntry(zip, baseDir, rel);
      if (entry && !seenGroupEntryPaths.has(entry.name)) {
        seenGroupEntryPaths.add(entry.name);
        groupFileEntries.push(entry);
      }
      if (gf && typeof gf === 'object' && gf.groupId && gf.name && !restoredGroupNames[gf.groupId]) {
        restoredGroupNames[gf.groupId] = String(gf.name);
      }
    }
  }
  // v7.0.40: ライブ読込では、目録が揃ってから未列挙グループの走査と
  // 段階的照合の再照合を行う (走査は到着済みスナップショット前提)。
  // 保留分が最終的に無ければ、従来の不一致と同じく store を落とす。
  if (liveSource) {
    await liveSource.settled;
    if (catalogPendingNames && zipEntryStore) {
      const stillMissing = [...catalogPendingNames].filter((n) => !zipEntryStore.entries.has(n));
      if (stillMissing.length > 0) {
        await report(0.89, 'ZIP目録を確認中...', '一部エントリが目録と不一致', [
          `[読込] ZIP目録: 段階的照合の結果 ${stillMissing.length}件が未到着のため通常展開にフォールバック`,
        ]);
        zipEntryStore = null;
      } else {
        await report(0.89, 'ZIP目録を確認中...', `${zipEntryStore.entries.size}エントリ`, [
          `[読込] ZIP目録: 段階的照合 完了 (全エントリ到着・CRC照合OK)`,
        ]);
      }
      catalogPendingNames = null;
    }
  }
  Object.keys(zip.files)
    .filter((p) => !zip.files[p].dir && p.startsWith(`${baseDir}groups/`) && /\.json$/i.test(p))
    .sort()
    .forEach((p) => {
      if (!seenGroupEntryPaths.has(p)) {
        seenGroupEntryPaths.add(p);
        groupFileEntries.push(zip.file(p));
      }
    });

  if (groupFileEntries.length > 0) {
    await report(0.90, `分割グループJSONを結合中 (${groupFileEntries.length}ファイル)...`);
    const groups = await loadOrdered(groupFileEntries, async gEntry => {
      try {
        return { gEntry, gJson: JSON.parse(await gEntry.async('string')) };
      } catch (err) {
        console.warn('[VERMILION] Group JSON parse warning:', gEntry.name, err);
      }
    }, 0.90, 0.01, '分割グループJSONを読込中');
    for (const { gEntry, gJson } of groups) {
      try {
        const gid = gJson.groupId ? String(gJson.groupId) : null;
        if (gid && gJson.groupName) {
          restoredGroupNames[gid] = String(gJson.groupName);
        }
        if (gJson.groupNames && typeof gJson.groupNames === 'object') {
          Object.assign(restoredGroupNames, gJson.groupNames);
        }
        if (Array.isArray(gJson.clips)) {
          gJson.clips.forEach((gc) => {
            if (gc && typeof gc === 'object') {
              rawClips.push(gid && !gc.groupId ? { ...gc, groupId: gid } : gc);
            }
          });
        }
      } catch (gErr) {
        console.warn('[VERMILION] Group JSON parse warning:', gEntry.name, gErr);
      }
    }
  }

  await report(0.92, `タイムラインを構築中 (${rawClips.length}クリップ)...`, 'キーフレーム・Z-index・フィルター復元');

  const warnings = [];
  const restoredClips = [];

  // v6.20.11: 正規化ループを500件ごとのチャンクに分け、チャンク境界で
  // セッション読み込みログへ途中経過を残す（計測のみ。処理内容・順序・
  // 警告は従来の forEach と同一）。タブが落ちても、最後に記録された
  // チャンク位置で「ループ内で止まったか、その先か」を切り分けられる。
  const CLIP_NORMALIZE_CHUNK = 500;
  // v6.20.29: クリップ準備（正規化）の所要を同名フェーズ行で残すための計測。
  const clipPhaseT0 = performance.now();
  for (let chunkStart = 0; chunkStart < rawClips.length; chunkStart += CLIP_NORMALIZE_CHUNK) {
    const chunkEnd = Math.min(rawClips.length, chunkStart + CLIP_NORMALIZE_CHUNK);
    for (let idx = chunkStart; idx < chunkEnd; idx++) {
      const clip = normalizeRestoredClip(rawClips[idx], idx, { assetById, assetByName, maxDur, warnings });
      if (clip) restoredClips.push(clip);
    }
    if (chunkEnd < rawClips.length) {
      await report(
        0.92 + 0.06 * (chunkEnd / rawClips.length),
        `タイムラインを構築中 (${rawClips.length}クリップ)...`,
        'キーフレーム・Z-index・フィルター復元',
        `[読込] クリップ正規化 (${chunkEnd}/${rawClips.length})`
      );
    }
  }
  // v6.20.11: クリップ正規化チャンクここまで

  await report(0.98, 'ステージへ反映中...', `素材${restoredDeck.length}点 / クリップ${restoredClips.length}個`, [
    `[読込] クリップ ${restoredClips.length}件`,
    `[読込] クリップ正規化 完了 (${rawClips.length}件)`,
    `[読込] クリップ準備 完了 (${restoredClips.length}件, ${Math.round(performance.now() - clipPhaseT0)}ms)`,
    '[読込] ステージ反映 開始',
  ]);

  // v7.0.40: スカラー導出は早期構築と共通の deriveProjectScalars へ
  // 一本化した (導出規則そのものは従来どおり)。
  const { bpm, beatOffset, quantizeEnabled, mutedLanes, soloLanes, lockedLanes, bgConfig, exportConfig, stageSize } =
    deriveProjectScalars();

  // v6.20.39: リファレンス（同梱ドキュメント）の読み込み。project.json
  // の参照を辿って references/ から実ファイルを読む。テキストは文字列、
  // 画像は Blob のまま保持する（デコードは表示時までしない）。
  // 欠けたファイルや上限超過分は警告して落とし、開くこと自体は止めない。
  // v7.0.1: 上限判定は展開の前に行う。ZIP目録の宣言サイズ・件数・
  // 累計で弾いた項目は entry.async() を呼ばない（上限超過の巨大項目を
  // 全部展開してから捨てる、というメモリの無駄と固まりを避ける）。
  // 宣言サイズが取れない経路だけ、展開後の実サイズで再判定する。
  const restoredReferences = [];
  {
    if (project.references !== undefined && !Array.isArray(project.references)) {
      warnings.push('references が配列ではないため無視しました');
    }
    const rawRefs = Array.isArray(project.references) ? project.references : [];
    // まずメタとエントリだけ解決し、宣言サイズでプランを立てる。
    const candidates = [];
    const seenRefIds = new Set();
    for (const rawRef of rawRefs) {
      const meta = normalizeReferenceMeta(rawRef);
      if (!meta) {
        const label =
          (rawRef && typeof rawRef === 'object' && (rawRef.name || rawRef.file)) || '名称不明';
        warnings.push(`リファレンス "${label}" は対応していない形式のため読み込めませんでした`);
        continue;
      }
      if (seenRefIds.has(meta.id)) continue;
      seenRefIds.add(meta.id);
      const entry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
      if (!entry) {
        warnings.push(`リファレンス "${meta.name}" のファイル (${meta.file || '未指定'}) がZIP内に見つかりません`);
        continue;
      }
      candidates.push({
        meta,
        entry,
        kind: meta.kind,
        size: zipEntryDeclaredSize(entry, zipEntryStore?.entries),
      });
    }
    const plan = planReferenceImport(candidates);
    let capDropped = 0;
    let acceptedBytes = 0;
    const expandedCache = new Map();
    for (let i = 0; i < candidates.length; i++) {
      const { meta, entry } = candidates[i];
      const decision = plan[i];
      if (!decision.accept) {
        if (decision.reason === 'size') {
          warnings.push(`リファレンス "${meta.name}" はサイズ上限を超えているため読み込めませんでした`);
        } else {
          capDropped++;
        }
        continue;
      }
      try {
        const ext = meta.file.split('.').pop();
        if (meta.kind === 'text') {
          let text = expandedCache.get(entry.name)?.text;
          if (typeof text !== 'string') {
            text = await entry.async('string');
            expandedCache.set(entry.name, { text });
          }
          const bytes = referenceTextBytes(text);
          if (bytes > REFERENCE_MAX_TEXT_BYTES) {
            warnings.push(`リファレンス "${meta.name}" はサイズ上限を超えているため読み込めませんでした`);
            continue;
          }
          if (acceptedBytes + bytes > REFERENCE_MAX_TOTAL_BYTES) {
            capDropped++;
            continue;
          }
          const normalized = normalizeReferences([{ id: meta.id, name: meta.name, kind: 'text', ext, text }]);
          if (normalized.length > 0) {
            restoredReferences.push(normalized[0]);
            acceptedBytes += bytes;
          } else {
            warnings.push(`リファレンス "${meta.name}" はサイズ上限を超えているため読み込めませんでした`);
          }
        } else {
          let blob = expandedCache.get(entry.name)?.blob;
          if (!(blob instanceof Blob)) {
            blob = await entry.async('blob');
            expandedCache.set(entry.name, { blob });
          }
          if (blob.size > REFERENCE_MAX_IMAGE_BYTES) {
            warnings.push(`リファレンス "${meta.name}" はサイズ上限を超えているため読み込めませんでした`);
            continue;
          }
          if (acceptedBytes + blob.size > REFERENCE_MAX_TOTAL_BYTES) {
            capDropped++;
            continue;
          }
          const typedBlob =
            blob.type && blob.type.startsWith('image/')
              ? blob
              : new Blob([blob], { type: referenceMimeForExt(ext) });
          const normalized = normalizeReferences([
            { id: meta.id, name: meta.name, kind: 'image', ext, blob: typedBlob },
          ]);
          if (normalized.length > 0) {
            restoredReferences.push(normalized[0]);
            acceptedBytes += blob.size;
          }
        }
      } catch (refErr) {
        warnings.push(`リファレンス "${meta.name}" の読み込みに失敗しました: ${refErr.message}`);
      }
    }
    if (capDropped > 0) {
      warnings.push('リファレンスの件数または総量が上限を超えたため、一部を読み込めませんでした');
    }
  }

  // v7.0.29: AAC キャッシュ (再生成可能な派生データ) の復元。記述子が
  // 検証を通り実体エントリが目録にあれば entryRef として遅延保持する
  // (フレームの読み出しは、書き出し時に失効キーが一致したときだけ)。
  // 記述子が壊れている・実体が無い場合は黙ってキャッシュ無しにする —
  // プロジェクトの読み込み自体には一切影響しない。
  let restoredAudioCache = null;
  if (project.audioCache && typeof project.audioCache === 'object') {
    try {
      const desc = normalizeAudioCacheDescriptor(project.audioCache);
      if (desc) {
        const entry = resolveZipEntry(zip, baseDir, desc.file);
        const entryInfo = entry ? zipEntryStore?.entries.get(entry.name) : null;
        if (entry && entryInfo) {
          restoredAudioCache = { descriptor: desc, entryRef: { store: zipEntryStore, ...entryInfo } };
        } else if (entry) {
          const buf = await entry.async('arraybuffer');
          restoredAudioCache = { descriptor: desc, blob: new Blob([buf], { type: 'audio/aac' }) };
        }
      }
    } catch {
      restoredAudioCache = null;
    }
  }

  collectEffectSetWarnings(
    restoredClips,
    restoredDeck,
    normalizeEffectSets(readEffectSetsField(project)),
    warnings
  );
  await report(1, '読み込み完了', `素材${restoredDeck.length}点 / クリップ${restoredClips.length}個`, '[読込] 完了');

  return {
    audioData,
    deck: restoredDeck,
    clips: restoredClips,
    bpm,
    beatOffset,
    quantizeEnabled,
    mutedLanes,
    soloLanes,
    lockedLanes,
    bgConfig,
    stageSize,
    exportConfig,
    groupNames: restoredGroupNames,
    effectSets: normalizeEffectSets(readEffectSetsField(project), warnings),
    // v8.1.8: project.json の fileNameBase が正。無ければ開いた
    // ファイル名から種をまく（vermilion_project_ 形式は種なし）。
    fileNameBase:
      sanitizeFileNameBase(project.fileNameBase) || seedFileNameBaseFromFileName(zipFile?.name),
    assetGroups: normalizeAssetGroups(project.assetGroups),
    sceneGroups: normalizeSceneGroups(project.sceneGroups),
    stills: normalizeStills(project.stills),
    references: restoredReferences,
    audioCache: restoredAudioCache,
    aiEditHistory: normalizeAiEditHistory(project.aiEditHistory),
    warnings,
  };
}

/**
 * v6.20.39: パッチ／フルJSONの `references` 配列を state 正規形へ解決する。
 * 内容の入手経路は3つ:
 *  1. テキスト項目の `text` インライン（貼り付けJSON・ファイルJSON）
 *  2. `referenceFiles`（パッチZIPから解決した file → { text | blob }）
 *  3. 同じ id の既存リファレンス（参照だけのパッチで内容を保つ）
 * 画像はバイナリをJSONに載せられないため、2か3で内容が得られない
 * 項目は警告して落とす（画像の同梱はパッチZIP／プロジェクトZIPのみ）。
 */
function resolveReferencesInput(rawList, currentReferences, referenceFiles, warnings) {
  const currentById = new Map(normalizeReferences(currentReferences).map((r) => [r.id, r]));
  const out = [];
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    const meta = normalizeReferenceMeta(raw);
    if (!meta) {
      // v7.0.1: 対応外形式は黙って落とさず警告する。
      const label = (raw && typeof raw === 'object' && (raw.name || raw.file)) || '名称不明';
      warnings.push(`リファレンス "${label}" は対応していない形式のため取り込めませんでした`);
      continue;
    }
    const ext = referenceExtFromFileName(meta.file) || normalizeReferenceExt(raw?.ext) || (meta.kind === 'text' ? 'md' : 'png');
    const bundled = meta.file && referenceFiles ? referenceFiles.get(meta.file) : null;
    // v7.0.1: パッチZIP側で展開前に上限で弾いた項目は { dropped: true }
    // で渡る。警告はZIP側で出済みなので、ここでは黙って落とす
    // （「実ファイルが無い」の二重警告にしない）。
    if (bundled?.dropped) continue;
    if (meta.kind === 'text') {
      let text = typeof raw?.text === 'string' ? raw.text : null;
      if (text === null && bundled && typeof bundled.text === 'string') text = bundled.text;
      if (text === null && currentById.get(meta.id)?.kind === 'text') text = currentById.get(meta.id).text;
      if (text === null) {
        warnings.push(`テキストリファレンス "${meta.name}" の内容が無いため取り込めませんでした`);
        continue;
      }
      if (referenceTextBytes(text) > REFERENCE_MAX_TEXT_BYTES) {
        warnings.push(`テキストリファレンス "${meta.name}" はサイズ上限を超えているため取り込めませんでした`);
        continue;
      }
      out.push({ id: meta.id, name: meta.name, kind: 'text', ext, text });
    } else {
      let blob = bundled?.blob instanceof Blob ? bundled.blob : null;
      if (!blob && currentById.get(meta.id)?.kind === 'image') blob = currentById.get(meta.id).blob;
      if (!blob) {
        warnings.push(`画像リファレンス "${meta.name}" の実ファイルが無いため取り込めませんでした（画像はパッチZIPまたはプロジェクトZIPで同梱してください）`);
        continue;
      }
      if (blob.size > REFERENCE_MAX_IMAGE_BYTES) {
        warnings.push(`画像リファレンス "${meta.name}" はサイズ上限を超えているため取り込めませんでした`);
        continue;
      }
      out.push({ id: meta.id, name: meta.name, kind: 'image', ext, blob });
    }
  }
  const normalized = normalizeReferences(out);
  if (normalized.length !== out.length) {
    warnings.push('リファレンスの件数または総量が上限を超えたため、一部を取り込めませんでした');
  }
  return normalized;
}

/**
 * v7.0.1: パッチ／フルJSONの `references` フィールド解決。
 * 配列でない値（オブジェクト等）は、黙って全置換扱いにせず警告して
 * 既存のリファレンスを保持する。
 */
function resolveReferencesField(parsed, currentReferences, referenceFiles, warnings) {
  if (Array.isArray(parsed?.references)) {
    return resolveReferencesInput(parsed.references, currentReferences, referenceFiles, warnings);
  }
  if (parsed && parsed.references !== undefined) {
    warnings.push('references が配列ではないため無視しました（既存のリファレンスを保持）');
  }
  return normalizeReferences(currentReferences);
}

/**
 * v7.0.19: 差分パッチの stills 解決（MODE A 専用。フル project.json の
 * 適用は従来どおりパッチ側の配列が正）。
 * - stills 未指定: 既存を保持（従来どおり）。
 * - stillsMode: "merge": 既存を保持し、IDが重ならない新規分だけを
 *   末尾へ追加する。同IDは既存優先でスキップし、件数を警告で知らせる
 *   （手作りした静止画を、サンプルパッチ等の再適用で消さないため）。
 * - それ以外（未指定・"replace"）: 従来どおり配列全体を置き換える。
 *   不正な値は警告したうえで全置換に倒す（互換維持）。
 */
function resolvePatchStillsField(parsed, currentStills, warnings) {
  if (!Array.isArray(parsed?.stills)) {
    if (parsed && parsed.stills !== undefined) {
      warnings.push('stills が配列ではないため無視しました（既存の静止画を保持）');
    }
    return normalizeStills(currentStills);
  }
  if (parsed.stillsMode === 'merge') {
    const merged = mergeStillsForPatch(currentStills, parsed.stills);
    if (merged.skippedCount > 0) {
      warnings.push(
        `stillsMode: "merge" — IDが重なる静止画 ${merged.skippedCount} 件は既存を優先して追加しませんでした`
      );
    }
    return merged.stills;
  }
  if (parsed.stillsMode !== undefined && parsed.stillsMode !== 'replace') {
    warnings.push('stillsMode の値が不正なため、stills は全置換として扱いました');
  }
  return normalizeStills(parsed.stills);
}

export function extractJsonFromText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('JSONテキストが空です。');
  }
  // Try direct parse first
  try {
    return JSON.parse(trimmed);
  } catch (_) {}

  // Try extracting fenced ```json ... ``` or ``` ... ``` blocks
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch (_) {}
  }

  // Try outermost { ... }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch (err) {
      throw new Error(`JSON構文エラー: ${err.message}`);
    }
  }

  throw new Error('有効なJSONオブジェクトが見つかりませんでした。');
}

function verifyAudioMatch(jsonAudio, currentAudioData) {
  if (!currentAudioData) {
    throw new Error('先にベースとなるプロジェクトZIP（または音源）を読み込んでください。');
  }
  if (!jsonAudio || typeof jsonAudio !== 'object') return;

  const curDur = Number(currentAudioData.duration) || 0;
  if (jsonAudio.duration !== undefined && jsonAudio.duration !== null) {
    const jsonDur = Number(jsonAudio.duration);
    if (!Number.isNaN(jsonDur) && Math.abs(jsonDur - curDur) > 0.15) {
      throw new Error(
        `音源の長さが一致しません（現在: ${curDur.toFixed(2)}s / JSON: ${jsonDur.toFixed(2)}s）。先に正しいZIPを読み込んでください。`
      );
    }
  }

  const curKeys = new Set(
    [
      normalizeAudioKey(currentAudioData.name),
      normalizeAudioKey(currentAudioData.file?.name),
      // v6.18.2: 名前変更前の音源名でも照合する
      ...(Array.isArray(currentAudioData.previousNames) ? currentAudioData.previousNames.map(normalizeAudioKey) : []),
    ].filter(Boolean)
  );
  const jsonKeys = [
    normalizeAudioKey(jsonAudio.name),
    normalizeAudioKey(jsonAudio.file),
  ].filter(Boolean);

  if (jsonKeys.length > 0 && curKeys.size > 0) {
    const matched = jsonKeys.some((k) => curKeys.has(k));
    if (!matched) {
      throw new Error(
        `音源ファイル名が一致しません（現在: ${currentAudioData.name} / JSON: ${jsonAudio.name || jsonAudio.file}）。`
      );
    }
  }
}

function applyPartialClipPatch(clip, patch, maxDur, assetById = null, warnings = null) {
  let next = { ...clip };
  let start = next.startTime;
  let end = next.endTime;

  const hasPatchEnd = patch.endTime !== undefined && patch.endTime !== null && !Number.isNaN(Number(patch.endTime));
  const hasPatchDur = patch.duration !== undefined && patch.duration !== null && Number.isFinite(Number(patch.duration)) && Number(patch.duration) > 0;

  if (typeof patch.shift === 'number' && !Number.isNaN(patch.shift)) {
    const dur = Math.max(0.05, end - start);
    start = Math.max(0, Math.min(maxDur - dur, start + patch.shift));
    end = Math.min(maxDur, start + dur);
  }
  if (patch.startTime !== undefined && !Number.isNaN(Number(patch.startTime))) {
    start = Math.max(0, Math.min(maxDur - 0.05, Number(patch.startTime)));
  }
  if (hasPatchEnd) {
    end = Math.max(start + 0.05, Math.min(maxDur, Number(patch.endTime)));
  } else if (hasPatchDur) {
    end = Math.max(start + 0.05, Math.min(maxDur, start + Number(patch.duration)));
  }

  if (patch.assetId && typeof patch.assetId === 'string') {
    next.assetId = patch.assetId;
  }
  if (patch.isRig !== undefined) {
    next.isRig = Boolean(patch.isRig);
  }
  if (patch.rigName !== undefined) {
    next.rigName = String(patch.rigName || '');
  }
  if (Array.isArray(patch.expressions)) {
    next.expressions = normalizeRigExpressions(patch.expressions);
  }
  if (Array.isArray(patch.poses)) {
    next.poses = normalizeRigPoses(patch.poses);
  }
  if (patch.anchorX !== undefined && !Number.isNaN(Number(patch.anchorX))) {
    next.anchorX = Math.max(-50, Math.min(50, Number(patch.anchorX)));
  }
  if (patch.anchorY !== undefined && !Number.isNaN(Number(patch.anchorY))) {
    next.anchorY = Math.max(-50, Math.min(50, Number(patch.anchorY)));
  }
  if (patch.transform?.anchorX !== undefined && !Number.isNaN(Number(patch.transform.anchorX))) {
    next.anchorX = Math.max(-50, Math.min(50, Number(patch.transform.anchorX)));
  }
  if (patch.transform?.anchorY !== undefined && !Number.isNaN(Number(patch.transform.anchorY))) {
    next.anchorY = Math.max(-50, Math.min(50, Number(patch.transform.anchorY)));
  }
  if (patch.parentId !== undefined) {
    if (!patch.parentId) delete next.parentId;
    else next.parentId = String(patch.parentId);
  }
  if (Array.isArray(patch.assetSwaps)) {
    next.assetSwaps = normalizeAssetSwaps(patch.assetSwaps);
  }
  // v8.1.13: 切り替えを変形でつなぐ。キー単位のマージ、null で除去
  if (patch.swapMorph === null) {
    delete next.swapMorph;
  } else if (patch.swapMorph && typeof patch.swapMorph === 'object' && !Array.isArray(patch.swapMorph)) {
    next.swapMorph = normalizeSwapMorph({ ...(next.swapMorph || {}), ...patch.swapMorph });
  } else if (patch.swapMorph !== undefined) {
    warnings?.push(`クリップ "${next.id}" の swapMorph は { "enabled": true, "duration": 秒 } の形で書いてください（適用されませんでした）`);
  }
  // v8.2.0: パーツを好きな色に染める。enabled は単独で変えられ、colors は配列の全置換、null で除去
  if (patch.dye === null) {
    delete next.dye;
  } else if (patch.dye !== undefined) {
    const merged = patch.dye && typeof patch.dye === 'object' && !Array.isArray(patch.dye) ? normalizeDye({ ...(next.dye || {}), ...patch.dye }) : null;
    if (merged) next.dye = merged;
    else warnings?.push(`クリップ "${next.id}" の dye は { "colors": [{ "from": "#元の色", "to": "#染める色" }] } の形で書いてください（適用されませんでした）`);
    if (merged && Array.isArray(patch.dye.colors) && merged.colors.length < patch.dye.colors.length) {
      warnings?.push(`クリップ "${next.id}" の dye.colors のうち、色の書き方が違うもの、または${DYE_MAX_COLORS}件を超えた分は使われません`);
    }
    if (merged && (next.textStyle || next.shapeStyle)) {
      warnings?.push(`クリップ "${next.id}" の dye は画像のクリップだけで効きます（文字・図形・動画には効きません）`);
    }
  }
  // v8.4.0: しなるボーン。キー単位のマージ（points / bends / keys は配列の全置換、lag はその中もマージ）、null で除去
  if (patch.flexBone === null) {
    delete next.flexBone;
  } else if (patch.flexBone !== undefined) {
    const pf = patch.flexBone && typeof patch.flexBone === 'object' && !Array.isArray(patch.flexBone) ? patch.flexBone : null;
    const cur = next.flexBone || {};
    const merged = pf
      ? normalizeFlexBone({ ...cur, ...pf, ...(pf.lag && typeof pf.lag === 'object' ? { lag: { ...(cur.lag || {}), ...pf.lag } } : {}) })
      : null;
    if (merged) next.flexBone = merged;
    else
      warnings?.push(
        `クリップ "${next.id}" の flexBone は { "points": [{ "x": 0, "y": -40 }, { "x": 0, "y": 40 }], "bends": [20] } の形で書いてください（適用されませんでした）`
      );
    if (merged && Array.isArray(pf.points) && merged.points.length < pf.points.length) {
      warnings?.push(`クリップ "${next.id}" の flexBone.points のうち、数でないもの、同じ場所のもの、または骨${FLEX_MAX_BONES}本を超えた分は使われません`);
    }
    if (merged && pf.points && !pf.keys && cur.keys?.length && cur.points?.length !== merged.points.length) {
      warnings?.push(`クリップ "${next.id}" の flexBone の骨の数が変わりました。keys の曲がりも新しい本数で書き直してください`);
    }
    if (merged && (next.isRig || next.textStyle || next.shapeStyle)) {
      warnings?.push(`クリップ "${next.id}" の flexBone は画像のクリップだけで効きます（文字・図形・動画・親リグには効きません）`);
    }
  }
  if (patch.autoBlink && typeof patch.autoBlink === 'object') {
    next.autoBlink = normalizeAutoBlink({ ...(next.autoBlink || {}), ...patch.autoBlink });
  }
  if (patch.autoLipSync && typeof patch.autoLipSync === 'object') {
    next.autoLipSync = normalizeAutoLipSync({ ...(next.autoLipSync || {}), ...patch.autoLipSync });
  }
  if (patch.rigLight && typeof patch.rigLight === 'object') {
    next.rigLight = normalizeRigLight({ ...(next.rigLight || {}), ...patch.rigLight });
  }
  if (patch.rigZOrder !== undefined) {
    // v6.17.0: リグ単位の表示優先度（親リグのみ有効）
    if (next.isRig && patch.rigZOrder) next.rigZOrder = true;
    else delete next.rigZOrder;
  }
  if (patch.castShadow !== undefined) {
    next.castShadow = Boolean(patch.castShadow);
  }
  if (patch.receiveShadow !== undefined) {
    next.receiveShadow = patch.receiveShadow === false ? false : true;
  }
  if (patch.shadowGroup !== undefined) {
    next.shadowGroup = typeof patch.shadowGroup === 'string' ? patch.shadowGroup.trim().slice(0, 32) : '';
  }
  if (patch.springFollow && typeof patch.springFollow === 'object') {
    next.springFollow = normalizeSpringFollow({ ...(next.springFollow || {}), ...patch.springFollow });
  }
  if (patch.autoEyeSaccade && typeof patch.autoEyeSaccade === 'object') {
    next.autoEyeSaccade = normalizeAutoEyeSaccade({ ...(next.autoEyeSaccade || {}), ...patch.autoEyeSaccade });
  }
  if (patch.parallaxDepth !== undefined && !Number.isNaN(Number(patch.parallaxDepth))) {
    next.parallaxDepth = Math.max(-1, Math.min(1, Number(patch.parallaxDepth)));
  }
  if (patch.hidden !== undefined) {
    next.hidden = Boolean(patch.hidden);
  }
  if (patch.volume !== undefined && !Number.isNaN(Number(patch.volume))) {
    next.volume = Math.max(0, Math.min(2, Number(patch.volume)));
  }
  if (patch.videoLoopMode && ['loop', 'hold', 'fit'].includes(patch.videoLoopMode)) {
    next.videoLoopMode = patch.videoLoopMode;
  }

  const patchAsset = assetById ? assetById.get(next.assetId) : null;
  const vidDur = patchAsset?.isVideo ? Math.max(0.05, Number(patchAsset.duration) || 10) : null;
  const hasPatchTrimStart = patch.videoTrimStart !== undefined && patch.videoTrimStart !== null && Number.isFinite(Number(patch.videoTrimStart));
  const hasPatchTrimEnd = patch.videoTrimEnd !== undefined && patch.videoTrimEnd !== null && Number.isFinite(Number(patch.videoTrimEnd));
  const hasPatchTrimDur = patch.videoTrimDuration !== undefined && patch.videoTrimDuration !== null && Number.isFinite(Number(patch.videoTrimDuration)) && Number(patch.videoTrimDuration) > 0;
  const hasPatchSpeed = patch.videoSpeed !== undefined && patch.videoSpeed !== null && Number.isFinite(Number(patch.videoSpeed)) && Number(patch.videoSpeed) > 0;

  if (hasPatchTrimStart) {
    const rawS = Math.max(0, Number(patch.videoTrimStart));
    next.videoTrimStart = Number((vidDur ? Math.min(vidDur - 0.02, rawS) : rawS).toFixed(3));
  }
  const curTrimStart = Number(next.videoTrimStart ?? 0) || 0;
  if (hasPatchTrimEnd) {
    const rawE = Math.max(curTrimStart + 0.02, Number(patch.videoTrimEnd));
    next.videoTrimEnd = Number((vidDur ? Math.min(vidDur, rawE) : rawE).toFixed(3));
  } else if (hasPatchTrimDur) {
    const rawE = curTrimStart + Number(patch.videoTrimDuration);
    next.videoTrimEnd = Number((vidDur ? Math.min(vidDur, rawE) : rawE).toFixed(3));
  }

  if (hasPatchSpeed) {
    const spd = Math.max(0.05, Math.min(16, Number(patch.videoSpeed)));
    if (!patch.videoLoopMode) {
      next.videoLoopMode = 'fit';
    }
    if (!hasPatchEnd && !hasPatchDur) {
      const curTrimEnd = next.videoTrimEnd !== undefined ? Number(next.videoTrimEnd) : (vidDur ?? (end - start));
      const segDur = Math.max(0.02, curTrimEnd - curTrimStart);
      end = Math.max(start + 0.05, Math.min(maxDur, start + segDur / spd));
    } else if (!hasPatchTrimEnd && !hasPatchTrimDur) {
      const tlDur = Math.max(0.05, end - start);
      const rawE = curTrimStart + tlDur * spd;
      next.videoTrimStart = Number(curTrimStart.toFixed(3));
      next.videoTrimEnd = Number((vidDur ? Math.min(vidDur, rawE) : rawE).toFixed(3));
    }
  }

  if (end <= start + 0.04) {
    end = Math.min(maxDur, start + 0.05);
  }
  next.startTime = round4(start);
  next.endTime = round4(end);
  if (patch.lane !== undefined) {
    next.lane = Math.max(0, Math.min(LANE_COUNT - 1, Math.round(Number(patch.lane) || 0)));
  }
  if (patch.zIndex !== undefined && patch.zIndex !== null && !Number.isNaN(Number(patch.zIndex))) {
    next.zIndex = Math.round(Number(patch.zIndex));
  }
  if (patch.zMode !== undefined) {
    next.zMode = normalizeZMode(patch.zMode);
  }
  if (patch.groupId !== undefined) {
    if (patch.groupId === null || patch.groupId === '') delete next.groupId;
    else next.groupId = String(patch.groupId);
  }
  if (patch.fitMode === 'cover' || patch.fitMode === 'contain' || patch.fitMode === 'native' || patch.fitMode === 'none') {
    next.fitMode = patch.fitMode === 'none' ? 'native' : patch.fitMode;
  }
  if (VALID_TRANSITIONS.has(patch.transitionIn)) {
    next.transitionIn = patch.transitionIn;
  } else if (warnings && typeof patch.transitionIn === 'string' && patch.transitionIn !== '') {
    // v7.0.33: 不正な enum は従来どおり無言で無視されていたが、警告だけ出す。
    warnings.push(`クリップ "${next.id}" の transitionIn "${patch.transitionIn}" は不正なため適用されませんでした`);
  }
  if (patch.transitionDuration !== undefined) {
    next.transitionDuration = Math.max(0.01, Number(patch.transitionDuration) || 0.16);
  }
  if (patch.fadeOutDuration !== undefined) {
    next.fadeOutDuration = Math.max(0, Number(patch.fadeOutDuration) || 0);
  }
  if (VALID_BLEND_MODES.has(patch.blendMode)) {
    next.blendMode = patch.blendMode;
  } else if (warnings && typeof patch.blendMode === 'string' && patch.blendMode !== '') {
    warnings.push(`クリップ "${next.id}" の blendMode "${patch.blendMode}" は不正なため適用されませんでした`);
  }
  const patchComment = extractAiComment(patch);
  if (patchComment) {
    next.aiComment = patchComment;
  }
  if (patch.effectSet !== undefined) {
    const name = normalizeEffectSetName(patch.effectSet);
    if (name) next.effectSet = name;
    else delete next.effectSet;
  }
  if (patch.textStyle && typeof patch.textStyle === 'object') {
    if (patch.textStyle.effectSet !== undefined) {
      const name = normalizeEffectSetName(patch.textStyle.effectSet);
      if (name) next.effectSet = name;
      else delete next.effectSet;
    }
    next.textStyle = normalizeTextStyleForSave(
      { ...(next.textStyle || {}), ...patch.textStyle },
      Boolean(normalizeEffectSetName(next.effectSet))
    );
  } else if (patch.effectSet !== undefined && next.textStyle) {
    next.textStyle = normalizeTextStyleForSave(
      next.textStyle,
      Boolean(normalizeEffectSetName(next.effectSet))
    );
  }
  if (patch.shapeStyle && typeof patch.shapeStyle === 'object') {
    next.shapeStyle = normalizeShapeStyle({ ...(next.shapeStyle || {}), ...patch.shapeStyle });
  }
  // v8.0.1: frameStyle はキー単位マージ、`frameStyle: null` で除去。
  // 全項目が既定に戻った場合も項目ごと落とす（保存バイトを v8.0.0 と一致させるため）
  if (patch.frameStyle === null) {
    delete next.frameStyle;
  } else if (patch.frameStyle && typeof patch.frameStyle === 'object') {
    if (next.textStyle || next.shapeStyle) {
      if (warnings) {
        warnings.push(`クリップ "${next.id}" の frameStyle はテキスト・図形クリップには使えないため適用されませんでした`);
      }
    } else {
      const mergedFrame = normalizeFrameStyle({ ...(next.frameStyle || {}), ...patch.frameStyle });
      if (frameStyleHasEffect(mergedFrame)) next.frameStyle = mergedFrame;
      else delete next.frameStyle;
    }
  }
  // v8.1.3: backdropBlur（すりガラス）もキー単位マージ、`backdropBlur: null` で除去。
  // px が 0 に戻った場合も項目ごと落とす（保存バイトを v8.1.2 と一致させるため）
  if (patch.backdropBlur === null) {
    delete next.backdropBlur;
  } else if (patch.backdropBlur && typeof patch.backdropBlur === 'object') {
    const mergedBackdrop = normalizeBackdropBlur({ ...(next.backdropBlur || {}), ...patch.backdropBlur });
    if (mergedBackdrop) next.backdropBlur = mergedBackdrop;
    else delete next.backdropBlur;
  }
  // v8.1.6: posterizeFps は数値で上書き、`posterizeFps: null` で除去
  if (patch.posterizeFps === null) {
    delete next.posterizeFps;
  } else if (patch.posterizeFps !== undefined) {
    const pf = normalizePosterizeFps(patch.posterizeFps);
    if (pf) next.posterizeFps = pf;
    else if (warnings) {
      warnings.push(`クリップ "${next.id}" の posterizeFps "${String(patch.posterizeFps)}" は不正なため適用されませんでした`);
    }
  }
  // v8.1.6: beatMod もキー単位マージ、`beatMod: null` で除去
  if (patch.beatMod === null) {
    delete next.beatMod;
  } else if (patch.beatMod && typeof patch.beatMod === 'object') {
    const mergedBeat = normalizeBeatMod({ ...(next.beatMod || {}), ...patch.beatMod });
    if (mergedBeat) next.beatMod = mergedBeat;
    else delete next.beatMod;
  }
  if (typeof patch.text === 'string' && next.textStyle) {
    next.textStyle = { ...next.textStyle, text: patch.text };
  }
  if (VALID_TEXT_ANIMS.has(patch.textAnim)) {
    next.textAnim = patch.textAnim;
  } else if (warnings && typeof patch.textAnim === 'string' && patch.textAnim !== '') {
    warnings.push(`クリップ "${next.id}" の textAnim "${patch.textAnim}" は不正なため適用されませんでした`);
  }
  if (patch.animSpeed !== undefined) {
    next.animSpeed = Math.max(0.25, Number(patch.animSpeed) || 1);
  }

  const tr = patch.transform && typeof patch.transform === 'object' ? patch.transform : {};
  if (tr.x !== undefined || patch.x !== undefined) next.x = Number(tr.x ?? patch.x) || 0;
  if (tr.y !== undefined || patch.y !== undefined) next.y = Number(tr.y ?? patch.y) || 0;
  if (tr.scale !== undefined || patch.scale !== undefined) {
    next.scale = Math.max(0.05, Number(tr.scale ?? patch.scale) || 1);
  }
  if (tr.scaleX !== undefined || patch.scaleX !== undefined) {
    next.scaleX = Math.max(0.1, Math.min(4.0, Number(tr.scaleX ?? patch.scaleX) || 1));
  }
  if (tr.scaleY !== undefined || patch.scaleY !== undefined) {
    next.scaleY = Math.max(0.1, Math.min(4.0, Number(tr.scaleY ?? patch.scaleY) || 1));
  }
  if (tr.rotation !== undefined || patch.rotation !== undefined) {
    next.rotation = Number(tr.rotation ?? patch.rotation) || 0;
  }
  if (tr.skewX !== undefined || patch.skewX !== undefined) {
    next.skewX = Math.max(-75, Math.min(75, Number(tr.skewX ?? patch.skewX) || 0));
  }
  if (tr.skewY !== undefined || patch.skewY !== undefined) {
    next.skewY = Math.max(-75, Math.min(75, Number(tr.skewY ?? patch.skewY) || 0));
  }
  if (tr.opacity !== undefined || patch.opacity !== undefined) {
    next.opacity = Math.max(0, Math.min(1, Number(tr.opacity ?? patch.opacity)));
  }
  if (tr.flipX !== undefined || patch.flipX !== undefined) next.flipX = Boolean(tr.flipX ?? patch.flipX);
  if (tr.flipY !== undefined || patch.flipY !== undefined) next.flipY = Boolean(tr.flipY ?? patch.flipY);

  if (patch.filters && typeof patch.filters === 'object') {
    next.filters = { ...(next.filters || {}), ...patch.filters };
  }
  if (patch.jointCut !== undefined) {
    // v6.18.47: 関節カット。null / false で解除
    const jc = patch.jointCut && typeof patch.jointCut === 'object' ? normalizeJointCut({ ...(next.jointCut || {}), ...patch.jointCut }) : null;
    if (jc) next.jointCut = jc;
    else delete next.jointCut;
  }
  if (patch.mask && typeof patch.mask === 'object') {
    next.mask = normalizeMask({ ...(next.mask || {}), ...patch.mask });
  }
  if (patch.audioReactive && typeof patch.audioReactive === 'object') {
    next.audioReactive = { ...(next.audioReactive || {}), ...patch.audioReactive };
  }
  if (Array.isArray(patch.colorKeys)) {
    next.colorKeys = normalizeColorKeys(patch.colorKeys);
  }
  if (Array.isArray(patch.keyframes)) {
    const clipSpan = Math.max(0.05, next.endTime - next.startTime);
    // v7.0.33: KF の easing 既定値化と時刻クランプも警告に出す（挙動は不変）。
    // v7.0.35: はみ出し判定に許容誤差 KF_TIME_EPSILON を入れた（誤差範囲内は
    // 警告もクランプもしない）。normalizeRestoredClip 側と判定を揃える。
    if (warnings) {
      const badEasingCounts = new Map();
      let clampedKfCount = 0;
      for (const k of patch.keyframes) {
        if (!k || typeof k !== 'object') continue;
        if (k.easing !== undefined && k.easing !== null && k.easing !== '' && !VALID_EASINGS.has(k.easing)) {
          const name = String(k.easing);
          badEasingCounts.set(name, (badEasingCounts.get(name) || 0) + 1);
        }
        const rawTime = Number(k.time);
        if (Number.isFinite(rawTime) && isKfTimeOutOfRange(rawTime, clipSpan)) clampedKfCount++;
      }
      for (const [name, n] of badEasingCounts) {
        warnings.push(`クリップ "${next.id}" のキーフレーム${n}件の easing "${name}" は不正なため "easeOut" に置き換えました`);
      }
      if (clampedKfCount > 0) {
        warnings.push(`クリップ "${next.id}" のキーフレーム${clampedKfCount}件がクリップ長（${clipSpan.toFixed(2)}秒）をはみ出していたため、範囲内に収めました`);
      }
    }
    next.keyframes = patch.keyframes
      .filter((k) => k && typeof k === 'object')
      .map((k, kIdx) => ({
        id: k.id || `kf-p-${Date.now()}-${kIdx}`,
        time: clampKfTime(k.time, clipSpan),
        x: Number(k.x ?? next.x ?? 0) || 0,
        y: Number(k.y ?? next.y ?? 0) || 0,
        scale: Math.max(0.05, Number(k.scale ?? next.scale ?? 1) || 1),
        scaleX: Math.max(0.1, Math.min(4.0, Number(k.scaleX ?? next.scaleX ?? 1) || 1)),
        scaleY: Math.max(0.1, Math.min(4.0, Number(k.scaleY ?? next.scaleY ?? 1) || 1)),
        rotation: Number(k.rotation ?? next.rotation ?? 0) || 0,
        skewX: Math.max(-75, Math.min(75, Number(k.skewX ?? next.skewX ?? 0) || 0)),
        skewY: Math.max(-75, Math.min(75, Number(k.skewY ?? next.skewY ?? 0) || 0)),
        opacity: Math.max(0, Math.min(1, Number(k.opacity ?? next.opacity ?? 1))),
        easing: VALID_EASINGS.has(k.easing) ? k.easing : 'easeOut',
        ...(k.zIndex !== undefined && k.zIndex !== null && !Number.isNaN(Number(k.zIndex))
          ? { zIndex: Math.round(Number(k.zIndex)), zMode: normalizeZMode(k.zMode ?? next.zMode) }
          : {}),
        ...(k.filters && typeof k.filters === 'object' ? { filters: normalizeFilters(k.filters) } : {}),
        ...(k.mask && typeof k.mask === 'object' ? { mask: normalizeMask(k.mask) } : {}),
        ...(Array.isArray(k.colorKeys) ? { colorKeys: normalizeColorKeys(k.colorKeys) } : {}),
      }))
      .sort((a, b) => a.time - b.time);
  }
  if (patch.keyframesEdit !== undefined && patch.keyframesEdit !== null) {
    next = applyKeyframesEdit(next, patch.keyframesEdit);
  }

  return next;
}

// v6.18.49: 既存キーフレームの値だけを一括変更する（時間・個数・イージングは変えない）。
// keyframes は配列まるごと置き換えのため、全件を知らないAIでも位置・角度を直せるようにする。
const KF_EDIT_LIMITS = {
  x: [-100000, 100000],
  y: [-100000, 100000],
  scale: [0.05, 100],
  scaleX: [0.1, 4],
  scaleY: [0.1, 4],
  rotation: [-100000, 100000],
  skewX: [-75, 75],
  skewY: [-75, 75],
  opacity: [0, 1],
};
const KF_EDIT_DEFAULTS = { scale: 1, scaleX: 1, scaleY: 1, opacity: 1 };

export function applyKeyframesEdit(clip, edits) {
  const list = (Array.isArray(edits) ? edits : [edits]).filter((op) => op && typeof op === 'object');
  if (list.length === 0) return clip;
  const next = { ...clip };
  const applyOp = (obj, op) => {
    const out = { ...obj };
    for (const [mode, vals] of [['set', op.set], ['add', op.add]]) {
      if (!vals || typeof vals !== 'object') continue;
      for (const [f, raw] of Object.entries(vals)) {
        const lim = KF_EDIT_LIMITS[f];
        const v = Number(raw);
        if (!lim || !Number.isFinite(v)) continue;
        const cur = Number(out[f] ?? KF_EDIT_DEFAULTS[f] ?? 0) || 0;
        const val = mode === 'set' ? v : cur + v;
        out[f] = Math.max(lim[0], Math.min(lim[1], val));
      }
    }
    return out;
  };
  const kfs = Array.isArray(next.keyframes) ? next.keyframes : [];
  if (kfs.length === 0) {
    let base = next;
    for (const op of list) base = applyOp(base, op);
    return base;
  }
  next.keyframes = kfs.map((k) => {
    let kk = k;
    for (const op of list) {
      const from = op.fromTime !== undefined && op.fromTime !== null ? Number(op.fromTime) : -Infinity;
      const to = op.toTime !== undefined && op.toTime !== null ? Number(op.toTime) : Infinity;
      const t = Number(kk.time) || 0;
      if (t < from - 1e-6 || t > to + 1e-6) continue;
      kk = applyOp(kk, op);
    }
    return kk;
  });
  return next;
}

/**
 * 読み込み済み素材と照合したうえで、フル project.json または軽量差分パッチJSON (vermilion-studio-patch) の
 * 定義情報だけを高速リロードする。
 */
export function applyProjectOrPatchJson(rawText, currentState) {
  const {
    audioData,
    deck = [],
    clips = [],
    bpm = 128,
    beatOffset = 0,
    quantizeEnabled = true,
    mutedLanes = [false, false, false, false],
    soloLanes = [false, false, false, false],
    lockedLanes = [false, false, false, false],
    bgConfig = { c1: '#09090b', c2: '#09090b' },
    exportConfig = { fps: EXPORT_FPS, bitrate: 6_000_000 },
    groupNames = {},
    effectSets = {},
    fileNameBase = '', // v8.1.8: 現在の保存ファイル名ベース
    assetGroups = [],
    sceneGroups = [],
    stills = [],
    references = [],
    referenceFiles = null,
    stageSize = null,
  } = currentState || {};
  // v8.1.8: fileNameBase はパッチ／フルJSONに書かれていればそれが正
  // （null・空文字で除去）。書かれていなければ現在の値を保つ。
  const resolveFileNameBase = (parsed) =>
    parsed && Object.prototype.hasOwnProperty.call(parsed, 'fileNameBase')
      ? sanitizeFileNameBase(parsed.fileNameBase)
      : sanitizeFileNameBase(fileNameBase);
  // v8.1.0: 現在のステージサイズ (呼び出し側が渡さなければモジュール状態)。
  const currentStageSize = normalizeStageSize(stageSize) || getStageSize();

  if (!audioData) {
    throw new Error('先にプロジェクトZIPまたは音源を読み込んでください。');
  }

  const parsed = extractJsonFromText(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSONのルートはオブジェクト形式である必要があります。');
  }

  // v7.0.23 (audit F2): an AI asset request is NOT a patch and NOT a
  // full project.json. Refuse it here — the last line of defense for
  // every entry point that reaches this function (main-screen file
  // load / DnD included) — instead of letting it fall into MODE B,
  // which on an empty deck replaced every clip with none. The AI
  // loop screen detects requests first and shows an execution plan.
  if (parsed.format === 'vermilion-studio-asset-request') {
    throw new Error(
      'これはAIリクエストJSON（vermilion-studio-asset-request）です。タイムラインへは適用されません。AIループ画面に貼り付ける／読み込むと、実行計画が表示されます。'
    );
  }

  const maxDur = Math.max(0.1, audioData.duration);
  const warnings = [];

  // --- MODE 0 (v4.0.0): SINGLE GROUP PATCH JSON (vermilion-studio-group-patch) ---
  if (parsed.format === 'vermilion-studio-group-patch' && parsed.groupId) {
    verifyAudioMatch(parsed.audio, audioData);
    const targetGid = String(parsed.groupId);
    const nextGroupNames = { ...(groupNames || {}) };
    if (parsed.groupName) {
      nextGroupNames[targetGid] = String(parsed.groupName);
    }
    const assetById = new Map();
    const assetByName = new Map();
    deck.forEach((item) => {
      assetById.set(item.id, item);
      if (item.name) assetByName.set(item.name.trim().toLowerCase(), item);
    });

    const rawGroupClips = Array.isArray(parsed.clips) ? parsed.clips : [];
    const normalizedGroupClips = [];
    rawGroupClips.forEach((raw, idx) => {
      const withGid = raw && typeof raw === 'object' ? { ...raw, groupId: raw.groupId || targetGid } : raw;
      const restored = normalizeRestoredClip(withGid, idx, { assetById, assetByName, maxDur, warnings });
      if (restored) normalizedGroupClips.push(restored);
    });

    const normalizedGroupExportReq = normalizeExportRequest(parsed.exportRequest, maxDur);
    const hadExisting = clips.some((c) => c.groupId === targetGid);
    const keptOtherClips = clips.filter((c) => c.groupId !== targetGid);
    const nextClips = [...keptOtherClips, ...normalizedGroupClips];

    pushTextOnlyStateWarning(warnings, normalizedGroupExportReq, exportConfig);
    collectEffectSetWarnings(
      nextClips,
      deck,
      mergeEffectSetsPatch(effectSets, readEffectSetsField(parsed), null),
      warnings
    );

    return {
      mode: 'group-patch',
      deck,
      clips: nextClips,
      bpm,
      beatOffset,
      quantizeEnabled,
      mutedLanes,
      soloLanes,
      lockedLanes,
      bgConfig,
      exportConfig,
      groupNames: nextGroupNames,
      effectSets: mergeEffectSetsPatch(effectSets, readEffectSetsField(parsed), warnings),
      fileNameBase: resolveFileNameBase(parsed),
      exportRequest: normalizedGroupExportReq,
      aiGuide: normalizeAiGuide(parsed.aiGuide),
      stats: {
        groupId: targetGid,
        groupName: nextGroupNames[targetGid] || targetGid,
        replacedExisting: hadExisting,
        updatedGroups: 1,
        updatedClips: normalizedGroupClips.length,
        addedClips: hadExisting ? 0 : normalizedGroupClips.length,
        deletedClips: 0,
      },
      warnings,
    };
  }

  const isPatchFormat =
    parsed.format === 'vermilion-studio-patch' ||
    (!Array.isArray(parsed.assets) &&
      (parsed.groups || parsed.groupNames || parsed.effectSets || parsed.textEffectSets || parsed.fileNameBase !== undefined || parsed.assetGroups || parsed.sceneGroups || parsed.stills || parsed.references || parsed.addClips || parsed.deleteClipIds || Array.isArray(parsed.clips) || Array.isArray(parsed.vocalSections) || Array.isArray(parsed.vocalReview)));

  // --- MODE A: LIGHTWEIGHT DIFF PATCH JSON ---
  if (isPatchFormat) {
    verifyAudioMatch(parsed.audio, audioData);

    const groupPatches = parsed.groups && typeof parsed.groups === 'object' ? parsed.groups : {};
    const clipPatchMap = new Map();
    if (Array.isArray(parsed.clips)) {
      parsed.clips.forEach((p) => {
        if (p && p.id) clipPatchMap.set(String(p.id), p);
      });
    } else if (parsed.clips && typeof parsed.clips === 'object') {
      Object.entries(parsed.clips).forEach(([cid, p]) => {
        if (p && typeof p === 'object') clipPatchMap.set(cid, { id: cid, ...p });
      });
    }

    const deleteSet = new Set(Array.isArray(parsed.deleteClipIds) ? parsed.deleteClipIds.map(String) : []);
    let updatedGroupsCount = 0;
    let updatedClipsCount = 0;
    let deletedClipsCount = 0;
    const touchedGroups = new Set();

    const deckById = new Map(deck.map((a) => [a.id, a]));
    let nextClips = clips
      .filter((c) => {
        if (deleteSet.has(c.id)) {
          deletedClipsCount++;
          return false;
        }
        return true;
      })
      .map((c) => {
        let cur = c;
        let changed = false;

        if (cur.groupId && groupPatches[cur.groupId]) {
          touchedGroups.add(cur.groupId);
          // v7.0.35: コメント系キーを除いて渡す（グループコメントは
          // historyEntry.groupComments に別枠で記録される）。コメントだけの
          // グループパッチは実変更がないため、メンバーを更新扱いにしない。
          const effectiveGroupPatch = stripGroupCommentKeys(groupPatches[cur.groupId]);
          if (effectiveGroupPatch) {
            cur = applyPartialClipPatch(cur, effectiveGroupPatch, maxDur, deckById, warnings);
            changed = true;
          }
        }
        if (clipPatchMap.has(cur.id)) {
          const cp = clipPatchMap.get(cur.id);
          // v6.18.49: キーフレームのあるクリップは transform の x/y/scale/rotation が表示に効かない。
          // keyframes / keyframesEdit なしで動かそうとしたパッチは、黙って効かないので警告する
          const trp = cp && typeof cp.transform === 'object' && cp.transform ? cp.transform : {};
          const movesBase = ['x', 'y', 'scale', 'rotation'].some((f) => trp[f] !== undefined || cp?.[f] !== undefined);
          if (movesBase && Array.isArray(cur.keyframes) && cur.keyframes.length > 0 && !Array.isArray(cp.keyframes) && !cp.keyframesEdit) {
            warnings.push(`クリップ "${cur.id}"はキーフレームがあるため transform の x/y/scale/rotation だけでは見た目が変わりません（keyframesEdit で一括変更してください）`);
          }
          cur = applyPartialClipPatch(cur, cp, maxDur, deckById, warnings);
          changed = true;
        }
        if (changed) updatedClipsCount++;
        return cur;
      });

    updatedGroupsCount = touchedGroups.size;

    // Report any group or clip IDs in patch that didn't exist
    Object.keys(groupPatches).forEach((gid) => {
      if (!touchedGroups.has(gid)) warnings.push(`グループID "${gid}" が現在のタイムラインに見つかりません`);
    });
    clipPatchMap.forEach((_, cid) => {
      if (!clips.some((c) => c.id === cid)) warnings.push(`クリップID "${cid}" が現在のタイムラインに見つかりません`);
    });

    // Optional addClips
    // v7.0.35: 既存クリップと同IDの addClips は、無言で二重に追加せず
    // 「置き換え＋警告」にする。同じパッチの再適用・修正版パッチの再送の
    // どちらでも結果が同じ（冪等）になり、addClips がフル定義前提の形式で
    // あることとも一致する。パッチ内での同ID重複も後勝ちの置き換えで畳む。
    let addedClipsCount = 0;
    let replacedClipsCount = 0;
    const replacedClipIds = [];
    if (Array.isArray(parsed.addClips) && parsed.addClips.length > 0) {
      const assetById = new Map();
      const assetByName = new Map();
      deck.forEach((item) => {
        assetById.set(item.id, item);
        if (item.name) assetByName.set(item.name.trim().toLowerCase(), item);
      });
      parsed.addClips.forEach((raw, idx) => {
        const added = normalizeRestoredClip(raw, idx, { assetById, assetByName, maxDur, warnings });
        if (added) {
          const existingIdx = nextClips.findIndex((c) => c.id === added.id);
          if (existingIdx >= 0) {
            nextClips[existingIdx] = added;
            replacedClipsCount++;
            replacedClipIds.push(added.id);
          } else {
            nextClips.push(added);
            addedClipsCount++;
          }
        }
      });
      if (replacedClipsCount > 0) {
        const shownIds = replacedClipIds.slice(0, 5).map((id) => `"${id}"`).join('、');
        const restNote = replacedClipIds.length > 5 ? ` ほか${replacedClipIds.length - 5}件` : '';
        warnings.push(
          `addClips のクリップ${replacedClipsCount}件（${shownIds}${restNote}）は既存のクリップとIDが重複していたため、新しい定義で置き換えました`
        );
      }
    }

    const normalizedExportReq = normalizeExportRequest(parsed.exportRequest, maxDur);
    const normalizedAiGuide = normalizeAiGuide(parsed.aiGuide);

    // v4.20.0: Collect per-section AI comments for edit history handoff
    const topComment = extractAiComment(parsed);
    const groupComments = {};
    Object.entries(groupPatches).forEach(([gid, gp]) => {
      const cmt = extractAiComment(gp);
      if (cmt) groupComments[gid] = cmt;
    });
    const clipComments = [];
    clipPatchMap.forEach((cp, cid) => {
      const cmt = extractAiComment(cp);
      if (cmt) {
        const target = nextClips.find((c) => c.id === cid);
        clipComments.push({ id: cid, ...(target?.groupId ? { groupId: target.groupId } : {}), comment: cmt });
      }
    });
    if (Array.isArray(parsed.addClips)) {
      parsed.addClips.forEach((raw) => {
        const cmt = extractAiComment(raw);
        if (cmt) {
          clipComments.push({
            id: String(raw?.id || raw?.textStyle?.text?.slice(0, 12) || 'added'),
            ...(raw?.groupId ? { groupId: String(raw.groupId) } : {}),
            comment: cmt,
          });
        }
      });
    }
    const nowDt = new Date();
    const historyEntry = {
      timestamp: `${nowDt.getFullYear()}-${String(nowDt.getMonth() + 1).padStart(2, '0')}-${String(nowDt.getDate()).padStart(2, '0')} ${String(nowDt.getHours()).padStart(2, '0')}:${String(nowDt.getMinutes()).padStart(2, '0')}:${String(nowDt.getSeconds()).padStart(2, '0')}`,
      source: 'patch',
      summary: topComment || normalizedAiGuide?.summary || normalizedAiGuide?.title || '',
      groupComments,
      clipComments,
      stats: {
        updatedGroups: updatedGroupsCount,
        updatedClips: updatedClipsCount,
        addedClips: addedClipsCount,
        replacedClips: replacedClipsCount,
        deletedClips: deletedClipsCount,
      },
    };

    // v7.0.35: コメントだけのグループパッチ（実在グループ宛て）は、メンバーへの
    // 実変更がゼロでも「適用可能な変更」として数える（groupComments に記録される
    // こと自体が変更）。存在しないグループ宛てのコメントだけでは数えない。
    const hasRecordedGroupComment = Object.keys(groupComments).some((gid) => touchedGroups.has(gid));
    if (
      updatedClipsCount === 0 &&
      addedClipsCount === 0 &&
      replacedClipsCount === 0 &&
      deletedClipsCount === 0 &&
      !hasRecordedGroupComment &&
      !parsed.timing &&
      !parsed.tracks &&
      !parsed.stage &&
      !parsed.groupNames &&
      parsed.fileNameBase === undefined &&
      !parsed.assetGroups &&
      !parsed.sceneGroups &&
      !parsed.stills &&
      !parsed.references &&
      !normalizedExportReq &&
      !normalizedAiGuide &&
      !(Array.isArray(parsed.vocalSections) && parsed.vocalSections.length > 0) &&
      !(Array.isArray(parsed.vocalReview) && parsed.vocalReview.length > 0)
    ) {
      throw new Error('適用可能な変更対象（一致するグループID・クリップID・書き出し指示等）が見つかりませんでした。');
    }

    const nextBpm = parsed.timing?.bpm !== undefined ? Math.max(40, Math.min(300, Number(parsed.timing.bpm) || bpm)) : bpm;
    const nextBeatOffset = parsed.timing?.beatOffset !== undefined ? Number(parsed.timing.beatOffset) || 0 : beatOffset;
    const nextQuantize = parsed.timing?.quantizeEnabled !== undefined ? Boolean(parsed.timing.quantizeEnabled) : quantizeEnabled;

    const nextMuted = [...mutedLanes];
    const nextSolo = [...soloLanes];
    const nextLocked = [...lockedLanes];
    if (Array.isArray(parsed.tracks)) {
      parsed.tracks.forEach((t) => {
        const idx = Number(t?.lane);
        if (idx >= 0 && idx < LANE_COUNT) {
          if (t.muted !== undefined) nextMuted[idx] = Boolean(t.muted);
          if (t.solo !== undefined) nextSolo[idx] = Boolean(t.solo);
          if (t.locked !== undefined) nextLocked[idx] = Boolean(t.locked);
        }
      });
    }

    const nextBg = parsed.stage?.background
      ? {
          c1: parsed.stage.background.c1 || bgConfig.c1,
          c2: parsed.stage.background.c2 || parsed.stage.background.c1 || bgConfig.c2,
        }
      : bgConfig;

    // v8.1.0: パッチの stage.width/height はステージサイズだけを変える
    // (クリップ座標の変換はしない。座標ごと動かしたい場合はアプリの
    // ステージサイズ変更を使う)。値は絶対値なので再適用は冪等。
    let nextStageSize = currentStageSize;
    const patchStageSize = normalizeStageSize({
      width: parsed.stage?.width,
      height: parsed.stage?.height,
    });
    if (patchStageSize) {
      nextStageSize = patchStageSize;
      if (
        patchStageSize.width !== currentStageSize.width ||
        patchStageSize.height !== currentStageSize.height
      ) {
        warnings.push(
          `ステージサイズを ${patchStageSize.width}x${patchStageSize.height} に変更しました (パッチではクリップの座標は変換しません)`
        );
      }
    }

    // v6.18.45: プロMIXの区間補正（ピッチ・音量・タイミング・採用テイク）。id で既存区間に上書き。値は絶対値。
    const vocalSectionsPatch = [];
    if (Array.isArray(parsed.vocalSections)) {
      parsed.vocalSections.forEach((v, i) => {
        if (!v || typeof v !== 'object' || !v.id) {
          warnings.push(`vocalSections[${i}] に id がありません`);
          return;
        }
        const p = { id: String(v.id) };
        const num = (x) => (x === undefined || x === null || x === '' ? null : Number(x));
        if (num(v.pitchSemitones) !== null && Number.isFinite(num(v.pitchSemitones))) p.pitchSemitones = Math.max(-12, Math.min(12, Math.round(num(v.pitchSemitones))));
        if (num(v.pitchCents) !== null && Number.isFinite(num(v.pitchCents))) p.pitchCents = Math.max(-100, Math.min(100, Math.round(num(v.pitchCents))));
        if (num(v.gainDb) !== null && Number.isFinite(num(v.gainDb))) p.gainDb = Math.max(-12, Math.min(12, Number(num(v.gainDb).toFixed(1))));
        if (num(v.offsetMs) !== null && Number.isFinite(num(v.offsetMs))) p.offsetMs = Math.max(-150, Math.min(150, Math.round(num(v.offsetMs))));
        if (typeof v.muted === 'boolean') p.muted = v.muted;
        if (v.selectedTakeId) p.selectedTakeId = String(v.selectedTakeId);
        // v6.18.45: 区間の中の細かい補正（配列ごと置き換え。[] で全部消す）
        if (Array.isArray(v.pitchEdits)) p.pitchEdits = normalizePitchEdits(v.pitchEdits);
        if (Object.keys(p).length > 1) vocalSectionsPatch.push(p);
      });
    }

    // v6.18.45: 確認依頼（AIが「ここは耳で選んでほしい」と指定する場面と候補値）
    const vocalReviewPatch = [];
    if (Array.isArray(parsed.vocalReview)) {
      parsed.vocalReview.slice(0, 40).forEach((r, i) => {
        if (!r || typeof r !== 'object') return;
        const st = Number(r.startTime ?? r.start);
        const en = Number(r.endTime ?? r.end);
        if (!Number.isFinite(st) || !Number.isFinite(en) || !(en - st >= 0.05)) {
          warnings.push(`vocalReview[${i}] の start / end が正しくありません`);
          return;
        }
        const cands = (Array.isArray(r.candidates) ? r.candidates : [])
          .map((c) => Math.max(-1200, Math.min(1200, Math.round(Number(c)))))
          .filter((c) => Number.isFinite(c));
        vocalReviewPatch.push({
          id: String(r.id || `rv-${i + 1}`),
          sectionId: r.sectionId ? String(r.sectionId) : '',
          startTime: Number(st.toFixed(3)),
          endTime: Number(en.toFixed(3)),
          reason: String(r.reason || r.aiComment || '').slice(0, 160),
          candidates: Array.from(new Set(cands.length ? cands : [0])).slice(0, 6),
          source: 'ai',
        });
      });
    }

    pushTextOnlyStateWarning(warnings, normalizedExportReq, exportConfig);
    const nextEffectSets = mergeEffectSetsPatch(effectSets, readEffectSetsField(parsed), warnings);
    collectEffectSetWarnings(nextClips, deck, nextEffectSets, warnings);

    return {
      mode: 'patch',
      deck,
      clips: nextClips,
      vocalSectionsPatch,
      vocalReviewPatch,
      bpm: nextBpm,
      beatOffset: nextBeatOffset,
      quantizeEnabled: nextQuantize,
      mutedLanes: nextMuted,
      soloLanes: nextSolo,
      lockedLanes: nextLocked,
      bgConfig: nextBg,
      stageSize: nextStageSize,
      exportConfig,
      groupNames: {
        ...(groupNames || {}),
        ...(parsed.groupNames && typeof parsed.groupNames === 'object' ? parsed.groupNames : {}),
      },
      effectSets: nextEffectSets,
      fileNameBase: resolveFileNameBase(parsed),
      assetGroups: Array.isArray(parsed.assetGroups)
        ? normalizeAssetGroups(parsed.assetGroups)
        : normalizeAssetGroups(assetGroups),
      sceneGroups: Array.isArray(parsed.sceneGroups)
        ? normalizeSceneGroups(parsed.sceneGroups)
        : normalizeSceneGroups(sceneGroups),
      stills: resolvePatchStillsField(parsed, stills, warnings),
      references: resolveReferencesField(parsed, references, referenceFiles, warnings),
      exportRequest: normalizedExportReq,
      aiGuide: normalizedAiGuide,
      historyEntry,
      stats: {
        updatedGroups: updatedGroupsCount,
        updatedClips: updatedClipsCount,
        addedClips: addedClipsCount,
        replacedClips: replacedClipsCount,
        deletedClips: deletedClipsCount,
        vocalSections: vocalSectionsPatch.length,
        vocalReview: vocalReviewPatch.length,
      },
      warnings,
    };
  }

  // --- MODE B: FULL project.json WITH EXACT ASSET MATCHING ---
  verifyAudioMatch(parsed.audio, audioData);

  const jsonAssets = Array.isArray(parsed.assets) ? parsed.assets : [];
  const currentDeckById = new Map();
  deck.forEach((item) => currentDeckById.set(item.id, item));

  // Verify exact match on all non-text image assets
  const jsonImageAssets = jsonAssets.filter((a) => a && !a.isText && !a.textStyle);
  const currentImageAssets = deck.filter((item) => !item.isText && !item.textStyle);

  const jsonImageIds = new Set(jsonImageAssets.map((a) => a.id));
  const curImageIds = new Set(currentImageAssets.map((a) => a.id));

  const missingInCurrent = jsonImageAssets.filter((a) => !curImageIds.has(a.id)).map((a) => a.id);
  const extraInCurrent = currentImageAssets.filter((a) => !jsonImageIds.has(a.id)).map((a) => a.id);

  if (missingInCurrent.length > 0 || extraInCurrent.length > 0) {
    const details = [];
    if (missingInCurrent.length > 0) details.push(`未読込素材: ${missingInCurrent.join(', ')}`);
    if (extraInCurrent.length > 0) details.push(`余剰素材: ${extraInCurrent.join(', ')}`);
    throw new Error(
      `画像素材が現在読み込み済みのプロジェクトと完全一致しません（${details.join(' / ')}）。素材構成が違う場合はZIPから読み込んでください。`
    );
  }

  // Verify image dimensions match
  const dimMismatch = [];
  for (const meta of jsonImageAssets) {
    const loaded = currentDeckById.get(meta.id);
    if (loaded?.canvas && meta.width && meta.height) {
      if (
        Math.abs(loaded.canvas.width - Number(meta.width)) > 2 ||
        Math.abs(loaded.canvas.height - Number(meta.height)) > 2
      ) {
        dimMismatch.push(`${meta.id}(${loaded.canvas.width}x${loaded.canvas.height} vs ${meta.width}x${meta.height})`);
      }
    }
  }
  if (dimMismatch.length > 0) {
    throw new Error(
      `画像素材の解像度が一致しません（${dimMismatch.join(', ')}）。ZIPから読み込んでください。`
    );
  }

  // Reuse loaded deck assets; dynamically render any newly defined text assets
  const nextDeck = [...deck];
  const nextDeckById = new Map(currentDeckById);
  for (const meta of jsonAssets) {
    if (!meta || nextDeckById.has(meta.id)) continue;
    if (meta.textStyle) {
      const item = createTextDeckItem({ id: meta.id, name: meta.name || meta.id, textStyle: meta.textStyle });
      nextDeck.push(item);
      nextDeckById.set(item.id, item);
    }
  }

  const assetById = new Map();
  const assetByName = new Map();
  nextDeck.forEach((item) => {
    assetById.set(item.id, item);
    if (item.name) assetByName.set(item.name.trim().toLowerCase(), item);
  });

  const rawClips = Array.isArray(parsed.clips) ? parsed.clips : [];
  const restoredClips = [];
  rawClips.forEach((raw, idx) => {
    const clip = normalizeRestoredClip(raw, idx, { assetById, assetByName, maxDur, warnings });
    if (clip) restoredClips.push(clip);
  });

  const timing = parsed.timing || {};
  const nextBpm = Math.max(40, Math.min(300, Number(timing.bpm) || bpm));
  const nextBeatOffset = timing.beatOffset !== undefined ? Number(timing.beatOffset) || 0 : beatOffset;
  const nextQuantize = timing.quantizeEnabled !== undefined ? Boolean(timing.quantizeEnabled) : quantizeEnabled;

  const nextMuted = [false, false, false, false];
  const nextSolo = [false, false, false, false];
  const nextLocked = [false, false, false, false];
  if (Array.isArray(parsed.tracks)) {
    parsed.tracks.forEach((t) => {
      const idx = Number(t?.lane);
      if (idx >= 0 && idx < LANE_COUNT) {
        nextMuted[idx] = Boolean(t.muted);
        nextSolo[idx] = Boolean(t.solo);
        nextLocked[idx] = Boolean(t.locked);
      }
    });
  } else {
    for (let i = 0; i < LANE_COUNT; i++) {
      nextMuted[i] = mutedLanes[i];
      nextSolo[i] = soloLanes[i];
      nextLocked[i] = lockedLanes[i];
    }
  }

  const stageBg = parsed.stage?.background || {};
  const nextBg = {
    c1: stageBg.c1 || bgConfig.c1 || '#09090b',
    c2: stageBg.c2 || stageBg.c1 || bgConfig.c2 || '#09090b',
  };
  // v8.1.0: フルプロジェクトのステージサイズ。キーが無い旧プロジェクトは既定。
  const nextStageSize =
    normalizeStageSize({ width: parsed.stage?.width, height: parsed.stage?.height }) ||
    { ...DEFAULT_STAGE_SIZE };
  // v8.2.2: stage の幅・高さが無いせいで今のサイズから変わるときは、黙って変えない
  if (
    !normalizeStageSize({ width: parsed.stage?.width, height: parsed.stage?.height }) &&
    (nextStageSize.width !== currentStageSize.width || nextStageSize.height !== currentStageSize.height)
  ) {
    warnings.unshift(
      `JSONに画面サイズ (stage.width / height) が無いため、${currentStageSize.width}x${currentStageSize.height} から既定の ${nextStageSize.width}x${nextStageSize.height} に変わりました (「元に戻す」で戻せます)`
    );
  }
  const animParsed = parsed.stage?.animatedImage || {};
  const proParsed = parsed.stage?.proExport || {};
  const nextExportConfig = {
    ...exportConfig,
    fps: Number(parsed.stage?.fps) || exportConfig.fps || EXPORT_FPS,
    bitrate: Number(parsed.stage?.bitrate) || exportConfig.bitrate || 6_000_000,
    ...(animParsed.format ? { animFormat: animParsed.format } : {}),
    ...(animParsed.resolution ? { animResolution: animParsed.resolution } : {}),
    ...(animParsed.fps ? { animFps: Number(animParsed.fps) } : {}),
    ...(animParsed.loopCount !== undefined ? { animLoopCount: Number(animParsed.loopCount) } : {}),
    ...(animParsed.gifColors ? { gifColors: Number(animParsed.gifColors) } : {}),
    ...(animParsed.gifDither !== undefined ? { gifDither: Boolean(animParsed.gifDither) } : {}),
    ...(animParsed.webpQuality ? { webpQuality: Number(animParsed.webpQuality) } : {}),
    ...(animParsed.transparentBg !== undefined ? { animTransparentBg: Boolean(animParsed.transparentBg) } : {}),
    ...(proParsed.container ? { proContainer: proParsed.container } : {}),
    ...(proParsed.videoCodec ? { proVideoCodec: proParsed.videoCodec } : {}),
    ...(proParsed.h264Profile ? { proH264Profile: proParsed.h264Profile } : {}),
    ...(proParsed.bitrateMode ? { proBitrateMode: proParsed.bitrateMode } : {}),
    ...(proParsed.keyFrameIntervalSec !== undefined ? { proKeyFrameIntervalSec: Number(proParsed.keyFrameIntervalSec) } : {}),
    ...(proParsed.hardwareAcceleration ? { proHardwareAcceleration: proParsed.hardwareAcceleration } : {}),
    ...(proParsed.audioCodec ? { proAudioCodec: proParsed.audioCodec } : {}),
    ...(proParsed.audioBitrate !== undefined ? { proAudioBitrate: Number(proParsed.audioBitrate) } : {}),
    ...(proParsed.audioSampleRate !== undefined ? { proAudioSampleRate: Number(proParsed.audioSampleRate) } : {}),
    ...(proParsed.audioChannels !== undefined ? { proAudioChannels: Number(proParsed.audioChannels) } : {}),
  };

  pushTextOnlyStateWarning(warnings, null, exportConfig);
  const fullEffectSets = normalizeEffectSets(readEffectSetsField(parsed), warnings);
  collectEffectSetWarnings(restoredClips, nextDeck, fullEffectSets, warnings);

  return {
    mode: 'full',
    deck: nextDeck,
    clips: restoredClips,
    bpm: nextBpm,
    beatOffset: nextBeatOffset,
    quantizeEnabled: nextQuantize,
    mutedLanes: nextMuted,
    soloLanes: nextSolo,
    lockedLanes: nextLocked,
    bgConfig: nextBg,
    stageSize: nextStageSize,
    exportConfig: nextExportConfig,
    groupNames: {
      ...(groupNames || {}),
      ...(parsed.groupNames && typeof parsed.groupNames === 'object' ? parsed.groupNames : {}),
    },
    effectSets: fullEffectSets,
    fileNameBase: resolveFileNameBase(parsed),
    assetGroups: Array.isArray(parsed.assetGroups)
      ? normalizeAssetGroups(parsed.assetGroups)
      : normalizeAssetGroups(assetGroups),
    sceneGroups: Array.isArray(parsed.sceneGroups)
      ? normalizeSceneGroups(parsed.sceneGroups)
      : normalizeSceneGroups(sceneGroups),
    stills: Array.isArray(parsed.stills)
      ? normalizeStills(parsed.stills)
      : normalizeStills(stills),
    references: resolveReferencesField(parsed, references, referenceFiles, warnings),
    stats: {
      totalClips: restoredClips.length,
      matchedImages: jsonImageAssets.length,
    },
    warnings,
  };
}


// ============================================================================
// v4.0.0: MODULAR SPLIT SAVE / LOAD — ASSET PACKS & NAMED GROUP PATCH ZIPS
// ============================================================================

/**
 * ZIPファイルの種類を判定する（フル/分割プロジェクト、素材パック、グループパッチZIP）
 */
export async function inspectZipPackageWithHandle(zipFile) {
  const zip = await JSZip.loadAsync(zipFile);
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
  if (paths.some((p) => /(^|\/)project\.json$/i.test(p))) return { type: 'project', zip };
  if (paths.some((p) => /(^|\/)rig_pack\.json$/i.test(p))) return { type: 'rig-pack', zip };
  if (paths.some((p) => /(^|\/)patch\.json$/i.test(p))) return { type: 'patch-pack', zip };
  if (paths.some((p) => /(^|\/)assets_manifest\.json$/i.test(p))) return { type: 'assets-pack', zip };
  if (paths.some((p) => /(^|\/)groups\/[^/]+\.json$/i.test(p) || /(^|\/)group_patch\.json$/i.test(p))) {
    return { type: 'group-patch', zip };
  }
  const jsonPaths = paths.filter((p) => /\.json$/i.test(p));
  for (const jp of jsonPaths) {
    try {
      const parsed = JSON.parse(await zip.file(jp).async('string'));
      if (parsed?.format === 'vermilion-studio-rig-pack') return { type: 'rig-pack', zip };
      if (parsed?.format === 'vermilion-studio-patch') return { type: 'patch-pack', zip };
      if (parsed?.format === 'vermilion-studio-assets-pack') return { type: 'assets-pack', zip };
      if (parsed?.format === 'vermilion-studio-group-patch') return { type: 'group-patch', zip };
    } catch (_) {}
  }
  if (paths.some((p) => /\.(png|jpe?g|webp|gif|mp4|webm|mov|m4v|wav|mp3|m4a|ogg|aac)$/i.test(p))) {
    return { type: 'assets-pack', zip };
  }
  return { type: 'unknown', zip };
}

export async function inspectZipPackageType(zipFile) {
  const zip = await JSZip.loadAsync(zipFile);
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);

  const hasProjectJson = paths.some((p) => /(^|\/)project\.json$/i.test(p));
  if (hasProjectJson) {
    return 'project';
  }

  const assetManifestPath = paths.find((p) => /(^|\/)assets_manifest\.json$/i.test(p));
  if (assetManifestPath) {
    return 'assets-pack';
  }

  const groupPatchPaths = paths.filter(
    (p) => /(^|\/)groups\/[^/]+\.json$/i.test(p) || /(^|\/)group_patch\.json$/i.test(p)
  );
  if (groupPatchPaths.length > 0) {
    return 'group-patch';
  }

  // Fallback: check if any root .json has vermilion-studio-group-patch or vermilion-studio-assets-pack
  const jsonPaths = paths.filter((p) => /\.json$/i.test(p));
  for (const jp of jsonPaths) {
    try {
      const parsed = JSON.parse(await zip.file(jp).async('string'));
      if (parsed?.format === 'vermilion-studio-assets-pack') return 'assets-pack';
      if (parsed?.format === 'vermilion-studio-group-patch') return 'group-patch';
    } catch (_) {}
  }

  // Pure media ZIP (images/videos/audio without project.json) -> treat as assets-pack!
  const hasMedia = paths.some((p) => /\.(png|jpe?g|webp|gif|mp4|webm|mov|m4v|wav|mp3|m4a|ogg|aac)$/i.test(p));
  if (hasMedia) {
    return 'assets-pack';
  }

  return 'unknown';
}

async function packDeckItemsIntoZip(zipFolder, items, { onProgress, progressStart = 0.1, progressSpan = 0.7, writtenAssetIds = null, lostImages = null } = {}) {
  // v7.0.23 (audit F3): when the caller passes a Set, it collects
  // the IDs whose entity really landed in the ZIP (see
  // exportProjectZip) so catalogs can be reconciled with reality.
  const usedPaths = new Set();
  const manifest = [];
  const total = Math.max(1, items.length);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const frac = progressStart + ((i + 1) / total) * progressSpan;
    const baseName = `${String(i + 1).padStart(2, '0')}_${sanitizeFileSegment(item.name, item.id)}`;

    if (item.mediaType === 'midi' && item.midiBytes && !item.isMainMidiMirror) {
      // v8.0.0: 素材パック／分割保存でも MIDI ステージ素材は .mid 実体で運ぶ
      // (ミラー素材はメイン音源と実体共有のためパック対象外)。
      onProgress?.({ progress: frac, step: `MIDIステージ素材を梱包中 (${i + 1}/${items.length})...`, detail: item.name || item.id });
      await yieldToUiFrame();
      let fileName = `${baseName}.mid`;
      let relPath = `assets/${fileName}`;
      let dup = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dup}.mid`;
        relPath = `assets/${fileName}`;
        dup++;
      }
      usedPaths.add(relPath);
      zipFolder.file(fileName, item.midiBytes);
      writtenAssetIds?.add(String(item.id));
      manifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        mediaType: 'midi',
        duration: round4(item.duration || 1),
        midiSettings: normalizeMidiSettings(item.midiSettings),
        ...(item.midiBg && item.midiBg !== 'night' ? { midiBg: item.midiBg } : {}),
      });
    } else if (item.isVideo && item.mediaBlob) {
      onProgress?.({ progress: frac, step: `動画素材を梱包中 (${i + 1}/${items.length})...`, detail: item.name || item.id });
      await yieldToUiFrame();
      const ext = item.mediaExt || 'mp4';
      let fileName = `${baseName}.${ext}`;
      let relPath = `assets/${fileName}`;
      let dup = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dup}.${ext}`;
        relPath = `assets/${fileName}`;
        dup++;
      }
      usedPaths.add(relPath);
      zipFolder.file(fileName, item.mediaBlob);
      writtenAssetIds?.add(String(item.id));
      manifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        mediaType: 'video',
        isVideo: true,
        duration: round4(item.duration || 1),
        width: item.canvas?.width || STAGE_WIDTH,
        height: item.canvas?.height || STAGE_HEIGHT,
      });
    } else if (item.isAudio) {
      onProgress?.({ progress: frac, step: `SE音声素材を梱包中 (${i + 1}/${items.length})...`, detail: item.name || item.id });
      await yieldToUiFrame();
      // v6.20.7: same deferred-entry materialization as exportProjectZip.
      if (item.entryRef && !item.mediaBlob) await ensureAudioBlob(item);
      const sfxBlob = item.mediaBlob || (item.audioBuffer ? audioBufferToWavBlob(item.audioBuffer) : null);
      const ext = item.mediaBlob ? (item.mediaExt || 'wav') : 'wav';
      let fileName = `${baseName}.${ext}`;
      let relPath = `assets/${fileName}`;
      let dup = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dup}.${ext}`;
        relPath = `assets/${fileName}`;
        dup++;
      }
      usedPaths.add(relPath);
      if (sfxBlob) {
        zipFolder.file(fileName, sfxBlob);
        writtenAssetIds?.add(String(item.id));
      }
      manifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        mediaType: 'audio',
        isAudio: true,
        duration: round4(item.duration || 1),
      });
    } else {
      onProgress?.({ progress: frac, step: `画像素材を梱包中 (${i + 1}/${items.length})...`, detail: item.name || item.id });
      await yieldToUiFrame();
      // Broken video (no mediaBlob): only the placeholder canvas
      // can be written, which is not the video entity. Broken
      // image (no canvas): nothing is written instead of throwing
      // away the whole pack (v7.0.23, audit F3/F4).
      const pngBlob = await deckItemToPngBlob(item, lostImages);
      let fileName = `${baseName}.png`;
      let relPath = `assets/${fileName}`;
      let dup = 2;
      while (usedPaths.has(relPath)) {
        fileName = `${baseName}_${dup}.png`;
        relPath = `assets/${fileName}`;
        dup++;
      }
      usedPaths.add(relPath);
      if (pngBlob) {
        zipFolder.file(fileName, pngBlob);
        if (!item.isVideo) writtenAssetIds?.add(String(item.id));
      }
      manifest.push({
        id: item.id,
        name: item.name,
        file: relPath,
        width: item.canvas?.width || (item.isText ? TEXT_CARD_WIDTH : STAGE_WIDTH),
        height: item.canvas?.height || TEXT_CARD_HEIGHT,
        ...(item.isText ? { isText: true, textStyle: normalizeTextStyleForSave(item.textStyle) } : {}),
      });
    }
  }
  return manifest;
}

/**
 * アセット素材だけをまとめた「素材パックZIP（vermilion-studio-assets-pack）」を書き出す。
 */
export async function exportAssetPackZip({ deck = [], selectedAssetIds = null, packName = 'assets_pack', assetGroups = [], catalog = null, fileNameOverride = null, onProgress } = {}) {
  const targetSet = Array.isArray(selectedAssetIds) && selectedAssetIds.length > 0 ? new Set(selectedAssetIds) : null;
  const items = targetSet ? deck.filter((d) => targetSet.has(d.id)) : deck;
  if (items.length === 0) {
    throw new Error('書き出す素材が選択されていません');
  }

  const zip = new JSZip();
  const assetsFolder = zip.folder('assets');
  const writtenAssetIds = new Set();
  const lostImages = []; // v8.1.12: 絵の中身が失われていて直せなかった素材の名前
  const manifest = await packDeckItemsIntoZip(assetsFolder, items, {
    onProgress,
    progressStart: 0.08,
    progressSpan: 0.72,
    writtenAssetIds,
    lostImages,
  });

  const normGroups = normalizeAssetGroups(assetGroups);
  const payload = {
    format: 'vermilion-studio-assets-pack',
    version: '4.1.0',
    packName: String(packName || 'assets_pack'),
    ...(normGroups.length > 0 ? { assetGroups: normGroups } : {}),
    assets: manifest,
  };
  zip.file('assets_manifest.json', JSON.stringify(payload, null, 2));
  // v7.0.22: 分割パックには全体カタログを同梱する（素材パック取り込みは
  // manifest と参照ファイルだけを読むため、余分なルートファイルは無害）。
  if (catalog) {
    zip.file('catalog.json', JSON.stringify(reconcileCatalogIncluded(catalog, writtenAssetIds), null, 2));
  }

  onProgress?.({ progress: 0.85, step: '素材パックZIPを圧縮中...', detail: `${items.length}点の素材` });
  await yieldToUiFrame();

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const safePack = sanitizeFileSegment(packName, 'assets_pack');
  const fileName = fileNameOverride || `vermilion_${safePack}_${stamp}.zip`;
  const url = URL.createObjectURL(zipBlob);
  const file = new File([zipBlob], fileName, { type: 'application/zip' });
  const missingAssetIds = items.map((d) => String(d.id)).filter((id) => !writtenAssetIds.has(id));
  return { url, file, fileName, count: items.length, writtenAssetIds: [...writtenAssetIds], missingAssetIds, lostImages };
}

/**
 * 素材パックZIP（または画像/動画/SE入りZIP）を読み込み、既存デッキのID/名前一致素材を一括差し替え＆新規追加する。
 */
export async function importAssetPackZip(zipFile, currentDeck = [], { replaceOnlyMatched = false, onProgress } = {}) {
  const report = async (progress, step, detail = '') => {
    onProgress?.({ progress, step, detail });
    await yieldToUiFrame();
  };

  await report(0.06, '素材パックZIPを展開中...', zipFile.name);
  const zip = await JSZip.loadAsync(zipFile);

  let manifestEntry = zip.file('assets_manifest.json');
  let baseDir = '';
  if (!manifestEntry) {
    const cand = Object.keys(zip.files).find((p) => !zip.files[p].dir && /(^|\/)assets_manifest\.json$/i.test(p));
    if (cand) {
      manifestEntry = zip.file(cand);
      const slash = cand.lastIndexOf('/');
      baseDir = slash >= 0 ? cand.slice(0, slash + 1) : '';
    }
  }

  const incomingItems = [];
  if (manifestEntry) {
    const parsed = JSON.parse(await manifestEntry.async('string'));
    const list = Array.isArray(parsed.assets) ? parsed.assets : [];
    for (let i = 0; i < list.length; i++) {
      const meta = list[i];
      if (!meta) continue;
      const assetId = meta.id || `pack-asset-${i + 1}`;
      const assetName = meta.name || meta.file?.split('/').pop()?.replace(/\.[^.]+$/, '') || assetId;
      await report(0.15 + ((i + 1) / Math.max(1, list.length)) * 0.72, `素材を読み込み中 (${i + 1}/${list.length})...`, assetName);

      const entry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
      if (entry) {
        const blob = await entry.async('blob');
        const leaf = entry.name.split('/').pop() || assetName;
        const isVid = meta.mediaType === 'video' || meta.isVideo || /\.(mp4|webm|mov|m4v)$/i.test(leaf);
        const isAud = meta.mediaType === 'audio' || meta.isAudio || /\.(wav|mp3|m4a|ogg|aac)$/i.test(leaf);
        if (isVid) {
          const f = new File([blob], leaf, { type: blob.type || 'video/mp4' });
          incomingItems.push(await createVideoClipAsset(f, { id: assetId, name: assetName }));
        } else if (isAud) {
          incomingItems.push(createLazyAudioClipAsset(blob, { id: assetId, name: assetName, duration: meta.duration, mediaExt: leaf.split('.').pop()?.toLowerCase() || 'wav' }));
        } else {
          const deckItem = await blobToDeckAsset(blob, { id: assetId, name: assetName, isText: meta.isText, textStyle: meta.textStyle || null }, 1280);
          attachEntryBytesHint(deckItem, blob.size);
          incomingItems.push(deckItem);
        }
      } else if (meta.textStyle) {
        incomingItems.push(createTextDeckItem({ id: assetId, name: assetName, textStyle: meta.textStyle }));
      }
    }
  } else {
    // Plain media ZIP without manifest: match by filename (stem)
    const mediaPaths = Object.keys(zip.files)
      .filter((p) => !zip.files[p].dir && !p.startsWith('__MACOSX/') && /\.(png|jpe?g|webp|gif|mp4|webm|mov|m4v|wav|mp3|m4a|ogg|aac)$/i.test(p))
      .sort();
    for (let i = 0; i < mediaPaths.length; i++) {
      const p = mediaPaths[i];
      const leaf = p.split('/').pop() || `item_${i + 1}`;
      const stem = leaf.replace(/\.[^.]+$/, '');
      await report(0.15 + ((i + 1) / Math.max(1, mediaPaths.length)) * 0.72, `素材を読み込み中 (${i + 1}/${mediaPaths.length})...`, leaf);
      const blob = await zip.file(p).async('blob');
      if (/\.(mp4|webm|mov|m4v)$/i.test(leaf)) {
        const f = new File([blob], leaf, { type: blob.type || 'video/mp4' });
        incomingItems.push(await createVideoClipAsset(f, { id: `pack-${Date.now()}-${i}`, name: stem }));
      } else if (/\.(wav|mp3|m4a|ogg|aac)$/i.test(leaf)) {
        incomingItems.push(createLazyAudioClipAsset(blob, { id: `pack-${Date.now()}-${i}`, name: stem, mediaExt: leaf.split('.').pop()?.toLowerCase() || 'wav' }));
      } else {
        const deckItem = await blobToDeckAsset(blob, { id: `pack-${Date.now()}-${i}`, name: stem }, 1280);
        attachEntryBytesHint(deckItem, blob.size);
        incomingItems.push(deckItem);
      }
    }
  }

  if (incomingItems.length === 0) {
    throw new Error('ZIP内に読み込み可能な素材が見つかりませんでした。');
  }

  await report(0.92, '既存デッキと照合・入れ替え中...');
  const nextDeck = [...currentDeck];
  const idIndexMap = new Map();
  const nameIndexMap = new Map();
  nextDeck.forEach((d, idx) => {
    idIndexMap.set(d.id, idx);
    const normName = String(d.name || '').trim().toLowerCase();
    if (normName) nameIndexMap.set(normName, idx);
  });

  let replacedCount = 0;
  let addedCount = 0;

  for (const inc of incomingItems) {
    const normIncName = String(inc.name || '').trim().toLowerCase();
    let matchIdx = idIndexMap.has(inc.id) ? idIndexMap.get(inc.id) : -1;
    if (matchIdx < 0 && normIncName && nameIndexMap.has(normIncName)) {
      matchIdx = nameIndexMap.get(normIncName);
    }

    if (matchIdx >= 0) {
      const existingId = nextDeck[matchIdx].id;
      nextDeck[matchIdx] = { ...inc, id: existingId };
      replacedCount++;
    } else if (!replaceOnlyMatched) {
      nextDeck.push(inc);
      idIndexMap.set(inc.id, nextDeck.length - 1);
      if (normIncName) nameIndexMap.set(normIncName, nextDeck.length - 1);
      addedCount++;
    }
  }

  let importedPackName = '';
  let importedAssetGroups = [];
  if (manifestEntry) {
    try {
      const mParsed = JSON.parse(await manifestEntry.async('string'));
      if (mParsed?.packName) importedPackName = String(mParsed.packName);
      if (Array.isArray(mParsed?.assetGroups)) importedAssetGroups = normalizeAssetGroups(mParsed.assetGroups);
    } catch (_) {}
  }
  const importedAssetIds = incomingItems.map((inc) => {
    const normIncName = String(inc.name || '').trim().toLowerCase();
    const found = nextDeck.find((d) => d.id === inc.id || (normIncName && String(d.name || '').trim().toLowerCase() === normIncName));
    return found ? found.id : inc.id;
  });

  // v7.0.28: newly materialized assets get their byte sizes
  // determined here, at import time (see ensureDeckAssetBytesDetermined).
  await ensureDeckAssetBytesDetermined(nextDeck);
  return {
    deck: nextDeck,
    replacedCount,
    addedCount,
    totalIncoming: incomingItems.length,
    importedPackName,
    importedAssetGroups,
    importedAssetIds,
  };
}

/**
 * 指定した1〜複数グループを「グループパッチJSON（単体）」または「グループパッチZIP（使用素材同梱）」として書き出す。
 */

/**
 * 書き出されたクリップグループ／シーングループZIPに含まれる要素だけを自動解析し、
 * 何も知らないAIに渡しても各パラメーターの意味と修正返却フォーマットが即座にわかる
 * 厳選版ガイド（README_FOR_AI.md）を動的生成する。
 */
function buildDynamicGroupPatchAiGuide({
  serializedClips = [],
  groupManifestList = [],
  assetsManifest = [],
  audioData = null,
  sceneName = '',
}) {
  const clips = Array.isArray(serializedClips) ? serializedClips : [];
  const usedTransitions = new Set();
  const usedBlends = new Set();
  const usedTextAnims = new Set();
  const usedTextStyles = new Set();
  const usedShapeTypes = new Set();
  const usedEasings = new Set();

  let hasScaleXY = false;
  let hasSkew = false;
  let hasFlip = false;
  let hasKeyframes = false;
  let hasKfZ = false;
  let hasKfFilters = false;
  let hasKfColorKeys = false;
  let hasKfMask = false;
  let hasFadeOut = false;

  let hasText = false;
  let hasVerticalText = false;
  let hasMarkupSize = false;
  let hasMarkupRuby = false;
  let hasTilingMarquee = false;
  let hasExtrude3d = false;
  let hasTextMaxWidth = false;
  let hasTextStrokeOrFill = false;

  let hasShape = false;
  let hasVideo = (assetsManifest || []).some((a) => a.mediaType === 'video' || a.isVideo);
  let hasAudioAsset = (assetsManifest || []).some((a) => a.mediaType === 'audio' || a.isAudio);
  let hasVolumeCustom = false;

  let hasBasicColorFilter = false;
  let hasRgbSplit = false;
  let hasGlitch = false;
  let hasWaveDistort = false;
  let hasSilhouette = false;
  let hasPixelFilters = false;
  let hasBackdropBlur = false;

  let hasColorKeys = false;
  let hasMask = false;
  let hasAudioReactive = false;

  const inspectFilterObj = (f) => {
    if (!f || typeof f !== 'object') return;
    if (
      Math.abs((f.brightness ?? 100) - 100) > 0.5 ||
      Math.abs((f.contrast ?? 100) - 100) > 0.5 ||
      Math.abs((f.saturate ?? 100) - 100) > 0.5 ||
      Math.abs(f.hue ?? 0) > 0.5 ||
      (f.blur ?? 0) > 0.05
    ) {
      hasBasicColorFilter = true;
    }
    if ((f.rgbSplit ?? 0) > 0.1) hasRgbSplit = true;
    if ((f.glitch ?? 0) > 0.1) hasGlitch = true;
    if ((f.waveDistort ?? 0) > 0.1) hasWaveDistort = true;
    if ((f.silhouetteStrength ?? 0) > 0.1) hasSilhouette = true;
    // v8.1.3: ピクセル処理フィルター群
    if (
      (f.grayscale ?? 0) > 0.1 ||
      (f.sepia ?? 0) > 0.1 ||
      (f.invert ?? 0) > 0.1 ||
      Math.abs(f.temperature ?? 0) > 0.5 ||
      (f.vignette ?? 0) > 0.1 ||
      (f.pixelate ?? 0) > 0.1 ||
      (f.glow ?? 0) > 0.1 ||
      (f.posterize ?? 0) >= 2 ||
      (f.grain ?? 0) > 0.1
    ) {
      hasPixelFilters = true;
    }
  };

  for (const c of clips) {
    if (!c) continue;
    if (c.transitionIn && c.transitionIn !== 'cut') usedTransitions.add(c.transitionIn);
    if ((c.fadeOutDuration ?? 0) > 0.001) hasFadeOut = true;
    if (c.blendMode && c.blendMode !== 'source-over') usedBlends.add(c.blendMode);

    const tr = c.transform || {};
    if ((tr.scaleX !== undefined && Math.abs(tr.scaleX - 1) > 0.001) || (tr.scaleY !== undefined && Math.abs(tr.scaleY - 1) > 0.001)) {
      hasScaleXY = true;
    }
    if (Math.abs(tr.skewX || 0) > 0.01 || Math.abs(tr.skewY || 0) > 0.01) hasSkew = true;
    if (tr.flipX || tr.flipY) hasFlip = true;

    if (c.videoLoopMode || c.videoTrimStart !== undefined || c.videoTrimEnd !== undefined) hasVideo = true;
    if (c.volume !== undefined && Math.abs(Number(c.volume) - 1) > 0.001) hasVolumeCustom = true;

    if (c.textStyle) {
      hasText = true;
      const ts = c.textStyle;
      if (ts.style) usedTextStyles.add(ts.style);
      if (ts.style === 'extrude3d') hasExtrude3d = true;
      if (ts.vertical) hasVerticalText = true;
      if ((ts.repeatX ?? 1) > 1 || (ts.repeatY ?? 1) > 1 || Math.abs(ts.marqueeSpeed ?? 0) >= 0.5) hasTilingMarquee = true;
      if ((ts.maxWidth ?? 0) > 0) hasTextMaxWidth = true;
      if ((ts.strokeWidth ?? 0) > 0 || (ts.fillOpacity !== undefined && ts.fillOpacity < 0.99)) hasTextStrokeOrFill = true;
      const rawT = String(ts.text || '');
      if (/\{\s*[0-9.]+\s*:/.test(rawT)) hasMarkupSize = true;
      if (/\{[^{}|]+\|[^{}|]+\}/.test(rawT)) hasMarkupRuby = true;
      if (c.textAnim && c.textAnim !== 'none') usedTextAnims.add(c.textAnim);
    }

    if (c.shapeStyle) {
      hasShape = true;
      if (c.shapeStyle.type) usedShapeTypes.add(c.shapeStyle.type);
    }

    inspectFilterObj(c.filters);
    if (backdropBlurHasEffect(normalizeBackdropBlur(c.backdropBlur))) hasBackdropBlur = true;

    if (Array.isArray(c.colorKeys) && c.colorKeys.length > 0) hasColorKeys = true;
    if (c.mask && c.mask.shape && c.mask.shape !== 'none') hasMask = true;

    const ar = c.audioReactive || {};
    if ((ar.zoom || 0) > 0.001 || (ar.glow || 0) > 0.001 || (ar.glitch || 0) > 0.001 || (ar.shake || 0) > 0.001) {
      hasAudioReactive = true;
    }

    if (Array.isArray(c.keyframes) && c.keyframes.length > 0) {
      hasKeyframes = true;
      for (const kf of c.keyframes) {
        if (!kf) continue;
        if (kf.easing) usedEasings.add(kf.easing);
        if ((kf.scaleX !== undefined && Math.abs(kf.scaleX - 1) > 0.001) || (kf.scaleY !== undefined && Math.abs(kf.scaleY - 1) > 0.001)) {
          hasScaleXY = true;
        }
        if (Math.abs(kf.skewX || 0) > 0.01 || Math.abs(kf.skewY || 0) > 0.01) hasSkew = true;
        if (kf.zIndex !== undefined) hasKfZ = true;
        if (kf.filters) {
          hasKfFilters = true;
          inspectFilterObj(kf.filters);
        }
        if (Array.isArray(kf.colorKeys) && kf.colorKeys.length > 0) {
          hasKfColorKeys = true;
          hasColorKeys = true;
        }
        if (kf.mask && kf.mask.shape && kf.mask.shape !== 'none') {
          hasKfMask = true;
          hasMask = true;
        }
      }
    }
  }

  const minStart = clips.length > 0 ? Math.min(...clips.map((c) => Number(c.startTime) || 0)) : 0;
  const maxEnd = clips.length > 0 ? Math.max(...clips.map((c) => Number(c.endTime) || 0)) : 0;
  const titleKind = sceneName ? `シーングループ「${sceneName}」` : groupManifestList.length > 1 ? `複数クリップグループ (${groupManifestList.length}件)` : `クリップグループ「${groupManifestList[0]?.name || groupManifestList[0]?.groupId || 'group'}」`;

  const lines = [];
  lines.push(`# README FOR AI — VERMILION STUDIO パッチZIP解説書`);
  lines.push('');
  lines.push(`このZIPは、縦型動画エディタ **VERMILION STUDIO** から書き出された **${titleKind}** の部分データ（パッチZIP）です。`);
  lines.push(`このファイルには、**今回書き出された要素の中で実際に使われているパラメーターだけ** を厳選して解説しています（ただし列挙値の候補一覧は、使われていない項目も常時掲載します）。`);
  lines.push('');

  lines.push(`## 1. このZIPの中身と収録範囲`);
  if (audioData) {
    lines.push(`- **参照音源**: \`${audioData.name || 'audio'}\`（全体尺 \`${round4(audioData.duration || 0)}秒\`）※音源本体は軽量化のため未同梱`);
  }
  lines.push(`- **収録区間**: \`${minStart.toFixed(2)}秒 〜 ${maxEnd.toFixed(2)}秒\`（クリップ合計 \`${clips.length}個\`）`);
  lines.push(`- **ファイル構成**:`);
  lines.push(`  - \`group_patch.json\`: このZIPのマニフェスト（収録グループ一覧とアセット一覧）`);
  lines.push(`  - \`groups/*.json\`: 各クリップグループの実データ（**ここを編集します**）`);
  if (assetsManifest.length > 0) {
    lines.push(`  - \`assets/*\`: これらのグループで使用している画像・動画・SE素材（\`${assetsManifest.length}点\`）`);
  }
  lines.push('');
  if (groupManifestList.length > 0) {
    lines.push(`### 収録グループ一覧`);
    groupManifestList.forEach((g) => {
      lines.push(`- \`${g.file}\` — グループ名: **${g.name}** (\`groupId: "${g.groupId}"\`, ${g.clipCount}クリップ)`);
    });
    lines.push('');
  }

  lines.push(`## 2. 基本ルール（全クリップ共通）`);
  lines.push(`- **ステージ解像度・座標系**: \`720 × 1280\`（9:16 縦型）。**中央が \`(0, 0)\`** です。`);
  lines.push(`  - \`transform.x\`: \`-360\`（左端）〜 \`0\`（中央）〜 \`+360\`（右端）`);
  lines.push(`  - \`transform.y\`: \`-640\`（上端）〜 \`0\`（中央）〜 \`+640\`（下端）`);
  lines.push(`  - \`transform.scale\`: \`1.0\` が標準サイズ / \`rotation\`: 角度（度） / \`opacity\`: 不透明度（\`0.0\`〜\`1.0\`）`);
  if (hasScaleXY) {
    lines.push(`  - \`transform.scaleX\` / \`scaleY\`: 横・縦の独立倍率（\`0.1\`〜\`4.0\`。長体・平体や伸縮演出に使用）`);
  }
  if (hasSkew) {
    lines.push(`  - \`transform.skewX\` / \`skewY\`: シアー傾き角度（\`-75\`〜\`+75\`度。疾走感のある斜体変形）`);
  }
  if (hasFlip) {
    lines.push(`  - \`transform.flipX\` / \`flipY\`: 左右反転・上下反転（\`true\` / \`false\`）`);
  }
  lines.push(`- **時間単位（秒）**:`);
  lines.push(`  - \`startTime\` / \`endTime\`: 楽曲先頭からの絶対秒数（\`endTime\` の代わりに \`duration\` で秒数指定も可能）。`);
  lines.push(`- **描画順（重なり）**:`);
  lines.push(`  - \`zIndex\`: 全要素共通の表示優先度（**-999〜9999、数値が大きいほど手前**）。\`lane\`（\`0\`〜\`3\`）はタイムライン上の整理用レーンです。`);
  lines.push(`- **ID維持ルール**: \`groupId\`・\`assetId\`・\`audio.name\` / \`audio.duration\` はアプリ側との照合に使うため、意図的な差し替え以外は変更しないでください。`);
  lines.push('');

  lines.push(`## 3. このZIPで使われているパラメーター解説（厳選）`);

  if (hasKeyframes) {
    lines.push(`### キーフレームアニメーション (\`keyframes[]\`)`);
    lines.push(`- \`time\`: **そのクリップの \`startTime\` からの相対秒数**（\`0\` 〜 \`endTime - startTime\`）。`);
    lines.push(`- 各KFに \`x, y, scale, rotation, opacity\`${hasScaleXY ? ', scaleX, scaleY' : ''}${hasSkew ? ', skewX, skewY' : ''} を指定し、KF間を補間します。`);
    lines.push(`- \`easing\`: 補間カーブ（今回使用: ${Array.from(usedEasings).map((e) => `\`"${e}"\``).join(', ') || '`"easeOut"`'} / 指定可能: \`"linear" | "easeIn" | "easeOut" | "easeInOut" | "step" | "expoOut" | "backOut" | "quartOut" | "cubicOut"\` ※\`step\`は到達瞬間に切替、\`cubicOut\`は easeOut と同一の別名）。`);
    if (hasKfZ) {
      lines.push(`- **Z-index補間**: KF内の \`zIndex\` と \`zMode\`（\`"linear"\`=連続移動 / \`"step"\`=到達瞬間に前後切替）で描画順を動的変更できます。`);
    }
    const kfExtras = [];
    if (hasKfFilters) kfExtras.push('`filters`');
    if (hasKfColorKeys) kfExtras.push('`colorKeys`');
    if (hasKfMask) kfExtras.push('`mask`');
    if (kfExtras.length > 0) {
      lines.push(`- KF内に含まれる ${kfExtras.join('・')} もキーフレーム間で自動補間されます。`);
    }
    lines.push('');
  }

  // v7.0.34: transitionIn / blendMode の候補一覧は、未使用でも常時掲載する。
  // 従来は使われている場合だけセクション自体が出たため、受け取り側のAIが
  // 使える値を推測するしかなかった。候補は実集合（TRANSITIONS / BLEND_MODES）
  // から生成し、VALID 集合とずれないようにする。
  const transitionCandidates = `\`"${TRANSITIONS.map((t) => t.id).join('" | "')}"\``;
  const blendCandidates = `\`"${BLEND_MODES.filter((b) => b.id !== 'source-over').map((b) => b.id).join('" | "')}"\``;
  {
    lines.push(`### トランジション・フェード`);
    if (usedTransitions.size > 0) {
      lines.push(`- \`transitionIn\` / \`transitionDuration\`(秒): クリップ出現時の演出。今回使用: ${Array.from(usedTransitions).map((t) => `\`"${t}"\``).join(', ')}（他候補: ${transitionCandidates}）。`);
    } else {
      lines.push(`- \`transitionIn\` / \`transitionDuration\`(秒): クリップ出現時の演出。今回使用: なし（全クリップ \`"cut"\`）。候補: ${transitionCandidates}。`);
    }
    if (hasFadeOut) {
      lines.push(`- \`fadeOutDuration\`(秒): クリップ終了直前のフェードアウト時間。`);
    }
    lines.push('');
  }

  {
    lines.push(`### 合成モード (\`blendMode\`)`);
    if (usedBlends.size > 0) {
      lines.push(`- 今回使用: ${Array.from(usedBlends).map((b) => `\`"${b}"\``).join(', ')}（通常は \`"source-over"\`、他候補: ${blendCandidates}）。`);
    } else {
      lines.push(`- 今回使用: なし（全クリップ通常の \`"source-over"\`、他候補: ${blendCandidates}）。`);
    }
    lines.push('');
  }

  // v7.0.34: fitMode はこの解説書に従来掲載自体がなかった（条件付き掲載ですらない）。
  // groups/*.json のクリップには fitMode が常時載るため、候補だけ常時掲載する。
  lines.push(`### 配置モード (\`fitMode\`)`);
  lines.push(`- 画像・動画のステージへの収め方: \`"contain"\`（全体が収まるよう縮小。既定）| \`"cover"\`（全面を覆うよう拡大し、はみ出しは切り取り）| \`"native"\`（素材の原寸のまま）。`);
  lines.push('');

  // v8.0.1: frameStyle も fitMode と同じ理由で常時掲載する（パネルへの後付けが主用途のため）
  lines.push(`### 枠線＋ドロップシャドウ (\`frameStyle\`)`);
  lines.push(`- 画像・動画・MIDIステージのクリップに付けられる任意項目: \`{ "borderWidth": 0〜64, "borderColor": "#ffffff", "borderRadius": 0〜128, "shadowBlur": 0〜128, "shadowOffsetX": -256〜256, "shadowOffsetY": -256〜256, "shadowColor": "rgba(0,0,0,0.45)" }\`（色は \`#rrggbb\` / \`rgba()\`）。`);
  lines.push(`- 描画順は「影 → 本体（borderRadius で角丸クリップ）→ 枠線」。パッチではキー単位マージ、\`frameStyle: null\` で除去。全項目が既定のクリップでは保存時に項目ごと落ちます。テキスト・図形クリップには使えません（警告して無視）。`);
  lines.push('');

  // v8.1.3: すりガラスも常時掲載する（パネルへの後付けが主用途のため）
  lines.push(`### すりガラス (背景ぼかし, \`backdropBlur\`)`);
  lines.push(`- 全クリップ種別に付けられる任意項目: \`{ "px": 0〜40, "tint": 0〜100 }\`。その時点で描かれている下層を px だけぼかし、クリップ形状（frameStyle の角丸に追従）で切り取って戻し、乳白ティント（tint%）を重ねてから本体を描きます。`);
  lines.push(`- パッチではキー単位マージ、\`backdropBlur: null\` で除去。\`px\` が 0 のクリップでは保存時に項目ごと落ちます。`);
  lines.push('');

  // v8.4.0: しなるボーン。既存パーツへの後付けが主用途のため常時掲載する
  lines.push(`### しなるボーン (\`flexBone\`)`);
  lines.push(`- **しなるボーン (\`flexBone\`, v8.4.0)**: 画像クリップに \`"flexBone": { "points": [{ "x": 0, "y": 45 }, { "x": 0, "y": 0 }, { "x": 0, "y": -45 }], "keys": [{ "time": 0, "bends": [-10, -20] }, { "time": 0.8, "bends": [10, 20] }], "lag": { "amount": 1, "sec": 0.18, "bounce": 0.3 } }\` を付けると、1枚の絵が根元から先へなめらかに曲がります（尻尾・耳・髪の束・リボン向け）。パーツを分ける必要はありません。`);
  lines.push(`  - \`points\`: 骨の点。先頭が根元、最後が先（2〜11点）。絵の中心を 0 とした % で、\`anchorX\` / \`anchorY\` と同じ単位（左端 -50・右端 50・上 -50・下 50）。絵の真ん中を通るように置き、根元の点は回転軸（\`anchorX/Y\`）と同じ場所にします。曲がった尻尾は、その形に沿って置いてください。`);
  lines.push(`  - \`bends\`: 骨1本ずつの曲がり（度。\`points\` の数 − 1 個）。骨の根元側から先側までに何度曲がるかで、先の向きは合計になります。プラスは時計回り。根元は動きません。1本 ±40 くらいまでが自然です。きつすぎる曲がりは自動で抑えられます。\`stretch\`: 長さの倍率（0.5〜1.6、省略時 1）。`);
  lines.push(`  - \`keys\`: 曲がりのキー \`[{ "time", "bends", "stretch"?, "easing"? }]\`。\`time\` はクリップ先頭からの秒、\`easing\` の省略時は \`"easeInOut"\`。位置や回転の \`keyframes\` とは別の列です。\`keys\` があると、上の \`bends\` / \`stretch\` は使われません。`);
  lines.push(`  - \`lag\`: 先が遅れてついてくる動き。\`amount\` 強さ 0〜3、\`sec\` 先の遅れ 0.03〜1 秒、\`bounce\` はずみ 0〜1。自分と親の \`keyframes\`・\`keys\` の動きから計算し、音量は使いません。揺らしたいパーツは、\`rotation\` のキーフレームに \`lag\` を足すだけでもしなります。\`springFollow\` とは一緒に使わないでください（二重に揺れます）。`);
  lines.push(`  - \`assetSwaps\`・\`swapMorph\`・\`dye\`・\`colorKeys\`・\`filters\`・影と一緒に使えます。子パーツは付いている場所ごと動きます。動画・文字・図形・MIDI・親リグには効きません。親リグの \`poses[].transforms[パーツID]\` に \`"flex": { "bends": [...] }\` を入れると、ポーズの打刻で曲がりのキーも入ります。`);
  lines.push(`  - \`alt\`（v8.4.1）: 曲がりに合わせて別の絵を出す設定（最大4つ）。例: 垂れた耳が起き上がったら立った耳の絵にする \`"alt": [{ "assetId": "ear_up", "bones": 2, "below": -60, "blend": 30, "points": [{ "x": 0, "y": 46 }, { "x": 0, "y": -46 }], "anchorX": 0, "anchorY": 46 }]\`。曲がりの合計（\`bones\` があれば根元からその本数ぶん。キーと \`lag\` を足した値）が \`below\` 以下、または \`above\` 以上のとき、その絵になります。\`blend\`（度・省略時 0）は入れ替わりの幅で、0 はその場で切り替え、30 くらいで2枚の形を寄せながらなめらかに変わります。\`points\` / \`anchorX\` / \`anchorY\` は別の絵の %（根元が先頭。\`anchorX/Y\` をクリップの回転軸に重ねます）。\`rest\` は「元の絵をこれだけ曲げると別の絵の素の形になる」曲がり（別の絵の骨ごと・度）で、省略すると自動で合わせます。大きさは元の絵と同じ倍率です。時刻ではなく曲がりで決まるので、ポーズの打刻だけで絵も変わります。`);
  lines.push(`  - パッチ: 項目ごとのマージ。\`points\` / \`bends\` / \`keys\` / \`alt\` は**配列の全置換**（骨の数を変えるときは \`keys\` も書き直す）。\`"flexBone": null\` で除去。`);
  lines.push('');

  // v8.2.0: 色を染める。色違いの後付けが主用途のため常時掲載する
  lines.push(`### この色に染める (\`dye\`)`);
  lines.push(`- **この色に染める (\`dye\`, v8.2.0)**: 画像クリップに \`"dye": { "enabled": true, "colors": [{ "from": "#3a63b4", "to": "#c8324a" }] }\` を付けると、元の絵の \`from\` に近い色（その影・つやを含む）だけが \`to\` の色になります。明るさの差（陰影・つや・線）は残ります。白・灰・黒の布も、明るい色・暗い色・無彩色へ染められます。同じ素材を使うクリップごとに別の色を指定できます。`);
  lines.push(`  - \`from\`: 元の絵の布の**明るい地の色**（影の色ではなく）を実際の画素から取って書きます。\`to\`: 染める色。\`"keep"\` と書くと、その色は染めずに残します（近い色を取り合うときの目印）。\`range\`: 0〜100（既定 50。似た色をどこまで含めるか。100 で絵の全体）。\`strength\`: 0〜100（既定 100）。\`colors\` は最大6件。`);
  lines.push(`  - 1つの布で色みが大きく変わる所（裾のぼかし等）が染め残ったら、その色を \`from\` にした行を同じ \`to\` で足します（明るさの基準は最初の行に揃います）。生成りの布と肌のように元の色がほとんど同じ物は見分けられないので、別パーツに分けてください。`);
  lines.push(`  - \`assetSwaps\` の絵すべてに同じ設定が掛かります。\`colorKeys\`（指定色の透明化）は元の絵の色で判定してから染めます。\`filters\`・\`mask\`・\`swapMorph\` はその後に掛かります。キーフレームでの変化はありません。動画・文字・図形・MIDI には効きません。`);
  lines.push(`  - パッチ: \`enabled\` は単独で変えられます。\`colors\` は**配列の全置換**。\`"dye": null\` で除去。`);
  lines.push('');

  // v8.1.6: コマ落とし・拍連動・幾何学ワイプも常時掲載する
  lines.push(`### コマ落とし (\`posterizeFps\`)・拍連動 (\`beatMod\`)・幾何学ワイプ`);
  lines.push(`- \`posterizeFps\`: クリップの任意項目（数値 1〜60、例: 8 / 12 / 15 / 24）。KF補間と \`transitionIn\` の進行を \`floor(t × fps) / fps\` で評価し、コマ落としの動きにします。パッチでは数値で上書き、\`posterizeFps: null\` で除去。未設定のクリップでは保存時に項目ごと落ちます。`);
  lines.push(`- \`beatMod\`: クリップの任意項目 \`{ "type": "bounce" | "pulse" | "spin", "amount": 数値, "perBeat": 1〜16（省略時1） }\`。プロジェクトの bpm / beatOffset の拍グリッドに同期します（bounce: amount は px 0〜400・省略時24、pulse: % 0〜200・省略時20、spin: 度/拍 -720〜720・省略時90）。パッチではキー単位マージ、\`beatMod: null\` で除去。`);
  lines.push(`- 幾何学ワイプ: \`transitionIn\` に \`"wipeDiagonal"\`（斜めワイプ）/ \`"irisCircle"\`（円形アイリス）/ \`"wipeDots"\`（ドットワイプ）が使えます（進行は \`transitionDuration\` とイージングに従います）。`);
  lines.push('');

  // v8.1.7: エフェクトセットも常時掲載する
  lines.push(`### エフェクトセット (クリップ直下 \`effectSet\`)`);
  lines.push(`- クリップ直下 \`effectSet: "名前"\` で順序付きエフェクト列を適用します（テキスト・画像・動画共通）。組み込み: パチンコフォント化 / 太フチ字幕 / 網点レトロ / ステッカー化 / ゼリー化。プロジェクト定義はトップレベル \`effectSets: { 名前: [{type, ...}] }\`（同名はプロジェクト定義が優先）。型は letterSpacing / weightBoost（テキスト）、dilate / halftone / outline / outline2 / shadow、grayscale 等の既存フィルター（画像・動画）、jellyWobble / wave（変形）。画像・動画では列の順に適用され、未知の名前は警告してセットなし、合わない型は警告して飛ばされます。`);
  lines.push(`- レシピ: パチンコフォント化 = [letterSpacing -4, weightBoost 60, halftone 7, outline 32 黒, outline2 8 白, shadow 10/12 黒]。ステッカー化 = [outline 16 白, outline2 5, shadow 10/12]。ゼリー化 = [jellyWobble 14/1.6, wave 5/90/1.2, outline 10 白, outline2 4, shadow 8/10]。パッチではクリップの effectSet は文字列上書き・null 除去、effectSets は名前単位上書き・null 削除。利用者は上部メニューの「エフェクト制作」画面でも同じセットを手で作って登録できます（v8.1.9）。`);
  lines.push('');

  // v8.1.8: 保存ファイル名のベースも常時掲載する
  lines.push(`### 保存ファイル名のベース (\`fileNameBase\`)`);
  lines.push(`- トップレベルの任意文字列 \`fileNameBase: "neko-jelly"\`。書くと保存名が \`{ベース}_{YYYYMMDD_HHMM}.zip\` / \`.json\`（AI共有用の分割パートは \`{ベース}_part{n}of{N}_{開始秒}-{終了秒}s.zip\`）になり、未設定なら従来の \`vermilion_project_{日時}\` 形式で項目自体も保存されません。使えない文字は除去／空白は \`_\` 化、64文字上限、日本語可。パッチでは文字列上書き・\`null\` で除去。新規プロジェクトでは内容が分かる名前を最初から入れてください。`);
  lines.push('');

  if (hasText) {
    lines.push(`### テキスト／テロップ (\`textStyle\`, \`textAnim\`)`);
    lines.push(`- \`textStyle.text\`: 表示文字列（\`\\n\` で改行）。\`fontSize\`(24〜220px)、\`color\` / \`accentColor\`（#rrggbb）、\`font\`（\`"sans" | "serif" | "rounded" | "mono"\`）。`);
    lines.push(`- \`textStyle.style\`: 装飾スタイル（今回使用: ${Array.from(usedTextStyles).map((s) => `\`"${s}"\``).join(', ')} / 候補: \`${TEXT_STYLE_IDS.map((s) => `"${s}"`).join(' | ')}\`）。`);
    if (hasExtrude3d) {
      lines.push(`- \`extrudeDepth\`(2〜28px): \`"extrude3d"\` 時の3D押し出し厚み（側面色は \`accentColor\`）。`);
    }
    if (hasVerticalText) {
      lines.push(`- \`vertical: true\`: 縦書き組版モード（長音符「ー」・括弧・句読点・小書き仮名を自動で縦向き配置）。`);
    }
    if (hasMarkupSize || hasMarkupRuby) {
      const mParts = [];
      if (hasMarkupSize) mParts.push('`{倍率:文字}`（例: `太陽系{0.55:の}` で部分サイズ強弱）');
      if (hasMarkupRuby) mParts.push('`{漢字|るび}`（振り仮名・入れ子可）');
      lines.push(`- **特殊テキスト記法**: ${mParts.join('、')} が使われています。`);
    }
    if (hasTilingMarquee) {
      lines.push(`- **タイリング／マルキー**: \`repeatX\` / \`repeatY\`（繰り返し数）、\`marqueeSpeed\`（横スクロール速度 px/s）、\`marqueeAlt\`（行交互反転）。`);
    }
    if (hasTextMaxWidth) {
      lines.push(`- \`maxWidth\`(px): 横書き時の自動折り返し最大幅。`);
    }
    if (hasTextStrokeOrFill) {
      lines.push(`- \`strokeWidth\`(0〜48px、0でスタイル標準) / \`fillOpacity\`(0〜1): 文字の枠線太さと塗りの不透明度。`);
    }
    if (usedTextAnims.size > 0) {
      lines.push(`- \`textAnim\` / \`animSpeed\`: 文字アニメ（今回使用: ${Array.from(usedTextAnims).map((a) => `\`"${a}"\``).join(', ')} / 他候補: \`"none" | "typewriter" | "popChars" | "wave" | "bounce" | "blink" | "karaoke" | "trackingIn" | "charScatter" | "charJitter" | "charDelay"\`）。`);
    }
    lines.push(`- \`shadowOffsetX\` / \`shadowOffsetY\`(-256〜256px) + \`shadowColor\`(#rrggbb / rgba()、省略時 rgba(0,0,0,0.55)): テキストのハードシャドウ（ぼかしなしのオフセット影、v8.1.6）。両オフセットが 0 のときは保存時に項目ごと落ちます。`);
    lines.push(`- \`effectSet\`（クリップ直下の名前参照）+ トップレベル \`effectSets\`: 名前付きエフェクトセット（v8.1.7）。組み込み パチンコフォント化 / ステッカー化 / ゼリー化ほか。型・順序・警告の扱いは上のエフェクトセット節参照。`);
    lines.push('');
  }

  if (hasShape) {
    lines.push(`### プロシージャル図形・背景パターン (\`shapeStyle\`)`);
    lines.push(`- 画像不要でCanvas直描きされる図形クリップです。今回使用: ${Array.from(usedShapeTypes).map((s) => `\`"${s}"\``).join(', ')}。`);
    lines.push(`- 主な項目: \`color\` / \`accentColor\`、\`fillOpacity\`(0〜1)、\`strokeWidth\`、\`density\`(密度)、\`speed\`(アニメ速度)、\`width\` / \`height\`。`);
    lines.push('');
  }

  if (hasVideo) {
    lines.push(`### ショート動画クリップ (\`videoLoopMode\`, \`videoTrimStart\` / \`videoTrimEnd\`)`);
    lines.push(`- \`videoLoopMode\`: \`"fit"\`（クリップ尺に合わせて伸縮・スロー/倍速再生）| \`"loop"\`（ループ）| \`"hold"\`（末尾静止）。`);
    lines.push(`- \`videoTrimStart\` / \`videoTrimEnd\`(秒): 元動画の切り出し区間（\`videoSpeed\` で速度倍率の簡易指定も可）。`);
    lines.push('');
  }

  if (hasAudioAsset || hasVolumeCustom) {
    lines.push(`### 音声・SE音量 (\`volume\`)`);
    lines.push(`- \`volume\`: \`0.0\`（無音）〜 \`1.0\`（標準）〜 \`2.0\`（200%）。BGMにミックスされます。`);
    lines.push('');
  }

  if (hasBasicColorFilter || hasRgbSplit || hasGlitch || hasWaveDistort || hasSilhouette || hasPixelFilters) {
    lines.push(`### フィルター・特殊効果 (\`filters\`)`);
    if (hasBasicColorFilter) {
      lines.push(`- 色調: \`brightness\`(標準100%), \`contrast\`(100%), \`saturate\`(100%), \`hue\`(色相回転 -180〜180°), \`blur\`(ぼかし 0〜20px)。`);
    }
    if (hasPixelFilters) {
      lines.push(`- ピクセル処理フィルター (v8.1.3): \`grayscale\`(0〜100%), \`sepia\`(0〜100%), \`invert\`(0〜100%), \`temperature\`(色温度 -100〜+100), \`vignette\`(周辺減光 0〜100%), \`pixelate\`(モザイク 0〜40px), \`glow\`(発光 0〜100%), \`posterize\`(階調数 2〜16、0で無効), \`grain\`(フィルムグレイン 0〜100%)。全てピクセル処理で iPhone Safari でも効きます。`);
    }
    if (hasRgbSplit) {
      lines.push(`- \`rgbSplit\`(0〜30px): 赤・シアンのRGB色収差ズレ幅。`);
    }
    if (hasGlitch) {
      lines.push(`- \`glitch\`(0〜100%): 横スライス・グリッチ強度。`);
    }
    if (hasWaveDistort) {
      lines.push(`- \`waveDistort\`(0〜100%) / \`waveFreq\`(1〜30): 波形うねり歪みの強度と周波数。`);
    }
    if (hasSilhouette) {
      lines.push(`- \`silhouetteColor\`(#rrggbb) / \`silhouetteStrength\`(0〜100%): 透過アルファを保ったまま単色シルエット化。`);
    }
    lines.push('');
  }

  if (hasColorKeys) {
    lines.push(`### 指定色の透明化・クロマキー (\`colorKeys[]\`)`);
    lines.push(`- 各要素: \`{ "id": "ck-1", "enabled": true, "color": "#00ff00", "tolerance": 20, "strength": 100 }\`（最大5セット）。`);
    lines.push(`- \`tolerance\`(0〜100): 抜き色の許容誤差 / \`strength\`(0〜100): 透明化強度。`);
    lines.push('');
  }

  if (hasMask) {
    lines.push(`### クリッピングマスク (\`mask\`)`);
    lines.push(`- \`shape\`: \`"rect"\` | \`"circle"\` | \`"inset"\` | \`"none"\`。\`x/y/w/h\`（または \`top/right/bottom/left\`）を % で指定、\`invert: true\` で切り抜き反転。`);
    lines.push('');
  }

  if (hasAudioReactive) {
    lines.push(`### 音圧リアクティブ (\`audioReactive\`)`);
    lines.push(`- 楽曲の音量エネルギーに自動連動します（各 \`0.0\`〜\`1.0\`）: \`zoom\`(拡大バウンス), \`glow\`(発光), \`glitch\`(グリッチ), \`shake\`(画面揺れ)。`);
    lines.push('');
  }

  if (assetsManifest.length > 0) {
    lines.push(`## 4. 同梱アセット一覧 (\`assets/\`)`);
    assetsManifest.forEach((a) => {
      const kind = a.mediaType === 'video' || a.isVideo ? '動画' : a.mediaType === 'audio' || a.isAudio ? 'SE音声' : a.isText ? 'テキスト' : '画像';
      const dim = a.width && a.height ? ` (${a.width}×${a.height})` : a.duration ? ` (${a.duration}s)` : '';
      lines.push(`- \`${a.id}\` : **${a.name}** [${kind}${dim}] → \`${a.file}\``);
    });
    lines.push('');
  }

  lines.push(AI_ASSET_ADD_GUIDE_MD);
  lines.push('');
  lines.push(`## 5. 編集後の返却方法`);
  lines.push(`1. **ZIPのまま返す場合**: \`groups/*.json\` を修正して同じZIP構造のまま再圧縮すれば、VERMILION STUDIOの「分割管理 ＞ 分割ロード」または通常「読込」からそのまま適用できます（同じ \`groupId\` だけが安全に差し替わります）。`);
  lines.push(`2. **JSONテキストだけ返す場合**: 単体グループなら \`groups/*.json\`（\`format: "vermilion-studio-group-patch"\`）のJSONをそのまま返すか、複数グループにまたがる変更なら \`format: "vermilion-studio-patch"\` の差分パッチJSONで返してください。`);
  lines.push('');

  return lines.join('\n');
}

export async function exportGroupPatchPackage({
  groupIds = [],
  groupNames = {},
  effectSets = {},
  clips = [],
  deck = [],
  audioData = null,
  asZip = true,
  includeAssets = true,
  sceneName = '',
  onProgress,
}) {
  const targetSet = new Set(groupIds);
  const matchedClips = (clips || []).filter((c) => c.groupId && targetSet.has(c.groupId));
  if (matchedClips.length === 0) {
    throw new Error('書き出し対象のグループにクリップがありません');
  }

  const deckMap = {};
  (deck || []).forEach((item) => {
    deckMap[item.id] = item;
  });

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;

  // Single group JSON export (ultra-lightweight for AI editing)
  if (!asZip && groupIds.length === 1) {
    const gid = groupIds[0];
    const gName = String(groupNames?.[gid] || '').trim() || gid;
    const patchObj = {
      format: 'vermilion-studio-group-patch',
      version: '4.0.0',
      groupId: gid,
      groupName: gName,
      audio: audioData
        ? { name: audioData.name || 'audio.m4a', duration: round4(audioData.duration || 0) }
        : undefined,
      ...(Object.keys(normalizeEffectSets(effectSets)).length > 0
        ? { effectSets: normalizeEffectSets(effectSets) }
        : {}),
      clips: buildSerializedClips(matchedClips, deckMap),
    };
    const text = JSON.stringify(patchObj, null, 2) + '\n';
    const blob = new Blob([text], { type: 'application/json' });
    const fileName = `group_${sanitizeFileSegment(gName, gid)}_${stamp}.json`;
    const url = URL.createObjectURL(blob);
    const file = new File([blob], fileName, { type: 'application/json' });
    return { url, file, fileName, groupCount: 1, clipCount: matchedClips.length, assetCount: 0 };
  }

  // Group Patch ZIP (supports 1 or multiple groups + optional referenced assets)
  const zip = new JSZip();
  const groupsFolder = zip.folder('groups');
  const usedAssetIds = new Set();
  const groupManifestList = [];
  const allSerializedClips = [];
  const usedGroupPaths = new Set();

  let gIdx = 0;
  for (const gid of groupIds) {
    const gClips = matchedClips.filter((c) => c.groupId === gid);
    if (gClips.length === 0) continue;
    gIdx++;
    const gName = String(groupNames?.[gid] || '').trim() || gid;
    gClips.forEach((c) => {
      if (c.assetId && deckMap[c.assetId]) usedAssetIds.add(c.assetId);
      for (const id of flexAltAssetIds(c)) if (deckMap[id]) usedAssetIds.add(id); // v8.4.1
    });

    const labelSeg = sanitizeFileSegment(gName, `group_${gIdx}`);
    let fname = `${String(gIdx).padStart(2, '0')}_${labelSeg}.json`;
    let relPath = `groups/${fname}`;
    let dup = 2;
    while (usedGroupPaths.has(relPath)) {
      fname = `${String(gIdx).padStart(2, '0')}_${labelSeg}_${dup}.json`;
      relPath = `groups/${fname}`;
      dup++;
    }
    usedGroupPaths.add(relPath);

    const patchObj = {
      format: 'vermilion-studio-group-patch',
      version: '4.0.0',
      groupId: gid,
      groupName: gName,
      audio: audioData
        ? { name: audioData.name || 'audio.m4a', duration: round4(audioData.duration || 0) }
        : undefined,
      ...(Object.keys(normalizeEffectSets(effectSets)).length > 0
        ? { effectSets: normalizeEffectSets(effectSets) }
        : {}),
      clips: (() => {
        const ser = buildSerializedClips(gClips, deckMap);
        allSerializedClips.push(...ser);
        return ser;
      })(),
    };
    groupsFolder.file(fname, JSON.stringify(patchObj, null, 2));
    groupManifestList.push({ groupId: gid, name: gName, file: relPath, clipCount: gClips.length });
  }

  let assetsManifest = [];
  if (includeAssets && usedAssetIds.size > 0) {
    const usedDeckItems = deck.filter((d) => usedAssetIds.has(d.id));
    const assetsFolder = zip.folder('assets');
    assetsManifest = await packDeckItemsIntoZip(assetsFolder, usedDeckItems, {
      onProgress,
      progressStart: 0.12,
      progressSpan: 0.68,
    });
  }

  const cleanSceneName = String(sceneName || '').trim();
  const aiGuideMd = buildDynamicGroupPatchAiGuide({
    serializedClips: allSerializedClips,
    groupManifestList,
    assetsManifest,
    audioData,
    sceneName: cleanSceneName,
  });

  const rootManifest = {
    format: 'vermilion-studio-group-patch',
    version: '4.5.0',
    aiGuide: 'README_FOR_AI.md',
    ...(cleanSceneName ? { sceneName: cleanSceneName } : {}),
    audio: audioData
      ? { name: audioData.name || 'audio.m4a', duration: round4(audioData.duration || 0) }
      : undefined,
    groupFiles: groupManifestList,
    assets: assetsManifest,
  };
  zip.file('group_patch.json', JSON.stringify(rootManifest, null, 2));
  zip.file('README_FOR_AI.md', aiGuideMd);

  onProgress?.({ progress: 0.86, step: 'グループパッチZIPを圧縮中...', detail: `${groupManifestList.length}グループ / 素材${assetsManifest.length}点` });
  await yieldToUiFrame();

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const primaryLabel = cleanSceneName
    ? sanitizeFileSegment(cleanSceneName, 'scene')
    : groupManifestList.length === 1
    ? sanitizeFileSegment(groupManifestList[0].name, groupManifestList[0].groupId)
    : `${groupManifestList.length}groups`;
  const fileName = cleanSceneName
    ? `vermilion_scene_patch_${primaryLabel}_${stamp}.zip`
    : `vermilion_group_patch_${primaryLabel}_${stamp}.zip`;
  const url = URL.createObjectURL(zipBlob);
  const file = new File([zipBlob], fileName, { type: 'application/zip' });
  return {
    url,
    file,
    fileName,
    groupCount: groupManifestList.length,
    clipCount: matchedClips.length,
    assetCount: assetsManifest.length,
  };
}

/**
 * グループパッチZIPまたは単体グループパッチJSONを現在のプロジェクトへ分割ロード（該当グループのみ置換・新規追加＋同梱素材マージ）する。
 */
export async function importGroupPatchFile(file, currentState, { onProgress } = {}) {
  const { audioData, deck = [], clips = [], groupNames = {} } = currentState || {};
  if (!audioData) {
    throw new Error('先にベースとなるプロジェクトZIP（または音源）を読み込んでください。');
  }

  const report = async (progress, step, detail = '') => {
    onProgress?.({ progress, step, detail });
    await yieldToUiFrame();
  };

  const maxDur = Math.max(0.1, audioData.duration);
  const warnings = [];
  const isJson = /\.json$/i.test(file.name) || (file.type && file.type.toLowerCase().includes('json'));

  if (isJson) {
    await report(0.4, 'グループパッチJSONを解析中...', file.name);
    const text = await file.text();
    const res = applyProjectOrPatchJson(text, currentState);
    return {
      deck: res.deck,
      clips: res.clips,
      groupNames: res.groupNames || groupNames,
      effectSets: res.effectSets || currentState?.effectSets || {},
      fileNameBase: res.fileNameBase ?? sanitizeFileNameBase(currentState?.fileNameBase),
      replacedAssets: 0,
      addedAssets: 0,
      updatedGroups: res.stats?.updatedGroups || 1,
      updatedClips: res.stats?.updatedClips || 0,
      warnings: res.warnings || [],
    };
  }

  await report(0.08, 'グループパッチZIPを展開中...', file.name);
  const zip = await JSZip.loadAsync(file);

  let rootManifestEntry = zip.file('group_patch.json');
  let baseDir = '';
  if (!rootManifestEntry) {
    const cand = Object.keys(zip.files).find((p) => !zip.files[p].dir && /(^|\/)group_patch\.json$/i.test(p));
    if (cand) {
      rootManifestEntry = zip.file(cand);
      const slash = cand.lastIndexOf('/');
      baseDir = slash >= 0 ? cand.slice(0, slash + 1) : '';
    }
  }

  let rootManifest = null;
  if (rootManifestEntry) {
    rootManifest = JSON.parse(await rootManifestEntry.async('string'));
    verifyAudioMatch(rootManifest.audio, audioData);
  }

  // Step 1: Merge any bundled assets into current deck
  let nextDeck = [...deck];
  let replacedAssets = 0;
  let addedAssets = 0;

  const bundledAssets = Array.isArray(rootManifest?.assets) ? rootManifest.assets : [];
  if (bundledAssets.length > 0) {
    const idIndexMap = new Map();
    nextDeck.forEach((d, idx) => idIndexMap.set(d.id, idx));

    for (let i = 0; i < bundledAssets.length; i++) {
      const meta = bundledAssets[i];
      if (!meta) continue;
      const assetId = meta.id || `grp-asset-${i + 1}`;
      const assetName = meta.name || meta.file?.split('/').pop()?.replace(/\.[^.]+$/, '') || assetId;
      await report(0.16 + ((i + 1) / Math.max(1, bundledAssets.length)) * 0.44, `グループ素材を読み込み中 (${i + 1}/${bundledAssets.length})...`, assetName);

      const entry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
      let loadedItem = null;
      if (entry) {
        const blob = await entry.async('blob');
        const leaf = entry.name.split('/').pop() || assetName;
        const isVid = meta.mediaType === 'video' || meta.isVideo || /\.(mp4|webm|mov|m4v)$/i.test(leaf);
        const isAud = meta.mediaType === 'audio' || meta.isAudio || /\.(wav|mp3|m4a|ogg|aac)$/i.test(leaf);
        if (isVid) {
          loadedItem = await createVideoClipAsset(new File([blob], leaf, { type: blob.type || 'video/mp4' }), { id: assetId, name: assetName });
        } else if (isAud) {
          loadedItem = createLazyAudioClipAsset(blob, { id: assetId, name: assetName, duration: meta.duration, mediaExt: leaf.split('.').pop()?.toLowerCase() || 'wav' });
        } else {
          loadedItem = await blobToDeckAsset(blob, { id: assetId, name: assetName, isText: meta.isText, textStyle: meta.textStyle || null }, 1280);
          attachEntryBytesHint(loadedItem, blob.size);
        }
      } else if (meta.textStyle) {
        loadedItem = createTextDeckItem({ id: assetId, name: assetName, textStyle: meta.textStyle });
      }

      if (loadedItem) {
        if (idIndexMap.has(loadedItem.id)) {
          nextDeck[idIndexMap.get(loadedItem.id)] = loadedItem;
          replacedAssets++;
        } else {
          nextDeck.push(loadedItem);
          idIndexMap.set(loadedItem.id, nextDeck.length - 1);
          addedAssets++;
        }
      }
    }
  }

  // Step 2: Collect all group JSON files
  const groupEntries = [];
  const seenPaths = new Set();
  if (Array.isArray(rootManifest?.groupFiles)) {
    for (const gf of rootManifest.groupFiles) {
      const rel = typeof gf === 'string' ? gf : gf?.file;
      const entry = resolveZipEntry(zip, baseDir, rel);
      if (entry && !seenPaths.has(entry.name)) {
        seenPaths.add(entry.name);
        groupEntries.push(entry);
      }
    }
  }
  Object.keys(zip.files)
    .filter((p) => !zip.files[p].dir && p.startsWith(`${baseDir}groups/`) && /\.json$/i.test(p))
    .sort()
    .forEach((p) => {
      if (!seenPaths.has(p)) {
        seenPaths.add(p);
        groupEntries.push(zip.file(p));
      }
    });

  if (groupEntries.length === 0) {
    throw new Error('ZIP内にグループパッチJSON（groups/*.json）が見つかりませんでした。');
  }

  const assetById = new Map();
  const assetByName = new Map();
  nextDeck.forEach((item) => {
    assetById.set(item.id, item);
    if (item.name) assetByName.set(item.name.trim().toLowerCase(), item);
  });

  const nextGroupNames = { ...(groupNames || {}) };
  let nextEffectSets = normalizeEffectSets(currentState?.effectSets);
  let nextClips = [...clips];
  let updatedGroups = 0;
  let updatedClips = 0;

  await report(0.70, `グループ定義をマージ中 (${groupEntries.length}グループ)...`);
  for (const gEntry of groupEntries) {
    const gJson = JSON.parse(await gEntry.async('string'));
    verifyAudioMatch(gJson.audio, audioData);
    const gid = gJson.groupId ? String(gJson.groupId) : `grp-imp-${Date.now()}`;
    if (gJson.groupName) {
      nextGroupNames[gid] = String(gJson.groupName);
    }
    nextEffectSets = mergeEffectSetsPatch(nextEffectSets, readEffectSetsField(gJson), warnings);

    const rawGClips = Array.isArray(gJson.clips) ? gJson.clips : [];
    const normalized = [];
    rawGClips.forEach((raw, idx) => {
      const withGid = raw && typeof raw === 'object' ? { ...raw, groupId: raw.groupId || gid } : raw;
      const restored = normalizeRestoredClip(withGid, idx, { assetById, assetByName, maxDur, warnings });
      if (restored) normalized.push(restored);
    });

    nextClips = nextClips.filter((c) => c.groupId !== gid).concat(normalized);
    updatedGroups++;
    updatedClips += normalized.length;
  }

  // v7.0.28: determine the merged deck's byte sizes at import time.
  await ensureDeckAssetBytesDetermined(nextDeck);
  collectEffectSetWarnings(nextClips, nextDeck, nextEffectSets, warnings);
  return {
    deck: nextDeck,
    clips: nextClips,
    groupNames: nextGroupNames,
    effectSets: nextEffectSets,
    // v8.1.8: マニフェストに fileNameBase が書かれていればそれが正。
    fileNameBase:
      rootManifest && Object.prototype.hasOwnProperty.call(rootManifest, 'fileNameBase')
        ? sanitizeFileNameBase(rootManifest.fileNameBase)
        : sanitizeFileNameBase(currentState?.fileNameBase),
    replacedAssets,
    addedAssets,
    updatedGroups,
    updatedClips,
    warnings,
  };
}


/**
 * v4.14.0: AIが生成した「差分パッチ＋新規/更新アセット＋書き出し指示(exportRequest)同梱ZIP」を読み込み、
 * アセットをデッキへマージした上で差分パッチを適用し、exportRequest を返す。
 */
export async function importPatchPackZip(zipFile, currentState, { onProgress, preloadedZip = null } = {}) {
  const { audioData, deck = [] } = currentState || {};
  if (!audioData) {
    throw new Error('先にベースとなるプロジェクトZIP（または音源）を読み込んでください。');
  }

  const report = async (progress, step, detail = '') => {
    onProgress?.({ progress, step, detail });
    await yieldToUiFrame();
  };

  await report(0.08, 'AIパッチZIPを展開中...', zipFile.name);
  const zip = preloadedZip || (await JSZip.loadAsync(zipFile));
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);

  let patchEntry = zip.file('patch.json');
  let baseDir = '';
  if (!patchEntry) {
    const cand = paths.find((p) => /(^|\/)patch\.json$/i.test(p));
    if (cand) {
      patchEntry = zip.file(cand);
      const slash = cand.lastIndexOf('/');
      baseDir = slash >= 0 ? cand.slice(0, slash + 1) : '';
    }
  }
  if (!patchEntry) {
    for (const jp of paths.filter((p) => /\.json$/i.test(p))) {
      try {
        const obj = JSON.parse(await zip.file(jp).async('string'));
        if (obj?.format === 'vermilion-studio-patch') {
          patchEntry = zip.file(jp);
          const slash = jp.lastIndexOf('/');
          baseDir = slash >= 0 ? jp.slice(0, slash + 1) : '';
          break;
        }
      } catch (_) {}
    }
  }
  if (!patchEntry) {
    throw new Error('ZIP内に patch.json（vermilion-studio-patch）が見つかりませんでした。');
  }

  await report(0.20, 'patch.json を解析中...', patchEntry.name);
  const patchRawText = await patchEntry.async('string');
  const parsedPatch = extractJsonFromText(patchRawText);
  verifyAudioMatch(parsedPatch.audio, audioData);

  let nextDeck = [...deck];
  let replacedAssets = 0;
  let addedAssets = 0;
  const registeredPaths = new Set([patchEntry.name]);

  const idIndexMap = new Map();
  const nameIndexMap = new Map();
  nextDeck.forEach((d, idx) => {
    idIndexMap.set(d.id, idx);
    if (d.name) nameIndexMap.set(d.name.trim().toLowerCase(), idx);
  });

  const upsertDeckItem = (item) => {
    if (!item) return;
    if (idIndexMap.has(item.id)) {
      nextDeck[idIndexMap.get(item.id)] = item;
      replacedAssets++;
      return;
    }
    const key = (item.name || '').trim().toLowerCase();
    if (key && nameIndexMap.has(key)) {
      const idx = nameIndexMap.get(key);
      nextDeck[idx] = { ...item, id: nextDeck[idx].id };
      replacedAssets++;
      return;
    }
    nextDeck.push(item);
    const newIdx = nextDeck.length - 1;
    idIndexMap.set(item.id, newIdx);
    if (key) nameIndexMap.set(key, newIdx);
    addedAssets++;
  };

  const bundledAssets = Array.isArray(parsedPatch.assets) ? parsedPatch.assets : [];
  for (let i = 0; i < bundledAssets.length; i++) {
    const meta = bundledAssets[i];
    if (!meta) continue;
    const assetId = meta.id || `patch-asset-${i + 1}`;
    const assetName = meta.name || meta.file?.split('/').pop()?.replace(/\.[^.]+$/, '') || assetId;
    await report(
      0.26 + ((i + 1) / Math.max(1, bundledAssets.length)) * 0.42,
      `同梱アセットを読み込み中 (${i + 1}/${bundledAssets.length})...`,
      assetName
    );

    const entry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
    if (entry) {
      registeredPaths.add(entry.name);
      const blob = await entry.async('blob');
      const leaf = entry.name.split('/').pop() || assetName;
      const isVid = meta.mediaType === 'video' || meta.isVideo || /\.(mp4|webm|mov|m4v)$/i.test(leaf);
      const isAud = meta.mediaType === 'audio' || meta.isAudio || /\.(wav|mp3|m4a|ogg|aac)$/i.test(leaf);
      if (isVid) {
        const loaded = await createVideoClipAsset(new File([blob], leaf, { type: blob.type || 'video/mp4' }), { id: assetId, name: assetName });
        upsertDeckItem(loaded);
      } else if (isAud) {
        const loaded = createLazyAudioClipAsset(blob, { id: assetId, name: assetName, duration: meta.duration, mediaExt: leaf.split('.').pop()?.toLowerCase() || 'wav' });
        upsertDeckItem(loaded);
      } else {
        const loaded = await blobToDeckAsset(blob, { id: assetId, name: assetName, isText: meta.isText, textStyle: meta.textStyle || null }, 1280);
        attachEntryBytesHint(loaded, blob.size);
        upsertDeckItem(loaded);
      }
    } else if (meta.textStyle) {
      upsertDeckItem(createTextDeckItem({ id: assetId, name: assetName, textStyle: meta.textStyle }));
    }
  }

  // Also check any extra media files under assets/ not explicitly listed in patch.assets
  const extraMediaPaths = paths
    .filter(
      (p) =>
        !registeredPaths.has(p) &&
        !p.startsWith('__MACOSX/') &&
        p.startsWith(`${baseDir}assets/`) &&
        /\.(png|jpe?g|webp|gif|mp4|webm|mov|m4v|wav|mp3|m4a|ogg|aac)$/i.test(p)
    )
    .sort();

  for (let i = 0; i < extraMediaPaths.length; i++) {
    const p = extraMediaPaths[i];
    const leaf = p.split('/').pop() || `extra_${i + 1}`;
    const stem = leaf.replace(/\.[^.]+$/, '');
    await report(0.72 + ((i + 1) / Math.max(1, extraMediaPaths.length)) * 0.14, `追加素材を取り込み中...`, stem);
    const blob = await zip.file(p).async('blob');
    const isVid = /\.(mp4|webm|mov|m4v)$/i.test(leaf);
    const isAud = /\.(wav|mp3|m4a|ogg|aac)$/i.test(leaf);
    if (isVid) {
      upsertDeckItem(await createVideoClipAsset(new File([blob], leaf, { type: blob.type || 'video/mp4' }), { id: stem, name: stem }));
    } else if (isAud) {
      upsertDeckItem(createLazyAudioClipAsset(blob, { id: stem, name: stem, mediaExt: leaf.split('.').pop()?.toLowerCase() || 'wav' }));
    } else {
      const deckItem = await blobToDeckAsset(blob, { id: stem, name: stem }, 1280);
      attachEntryBytesHint(deckItem, blob.size);
      upsertDeckItem(deckItem);
    }
  }

  // v6.20.39: パッチZIPに同梱されたリファレンス実ファイルを解決する。
  // patch.json の references[].file が指すエントリだけが対象（assets/ の
  // 未記載メディア自動取り込みのようなことはしない。リファレンスは
  // 一覧への明示が契約）。解決結果は applyProjectOrPatchJson へ
  // referenceFiles として渡し、本文テキスト・画像Blobを取り込ませる。
  // v7.0.1: 上限判定は展開の前に行う。全項目（同梱ファイルはZIP目録の
  // 宣言サイズ、インラインテキストは本文バイト数、既存保持は既存サイズ）
  // で件数・1件・累計のプランを立て、弾いた同梱ファイルは展開せず
  // { dropped: true } と警告で落とす。パッチ適用自体は止めない。
  const referenceFiles = new Map();
  const referenceWarnings = [];
  if (Array.isArray(parsedPatch.references)) {
    const currentRefById = new Map(
      normalizeReferences(currentState?.references).map((r) => [r.id, r])
    );
    const candidates = [];
    for (const rawRef of parsedPatch.references) {
      const meta = normalizeReferenceMeta(rawRef);
      if (!meta) continue; // 対応外形式の警告は apply 側で出す
      const entry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
      let size = null;
      if (entry) {
        size = zipEntryDeclaredSize(entry);
      } else if (meta.kind === 'text' && typeof rawRef?.text === 'string') {
        size = referenceTextBytes(rawRef.text);
      } else if (currentRefById.get(meta.id)?.kind === meta.kind) {
        size = referenceEntrySize(currentRefById.get(meta.id));
      } else {
        size = 0;
      }
      candidates.push({ meta, entry, kind: meta.kind, size });
    }
    const plan = planReferenceImport(candidates);
    let capDropped = 0;
    for (let i = 0; i < candidates.length; i++) {
      const { meta, entry } = candidates[i];
      if (!plan[i].accept) {
        if (entry && meta.file && !referenceFiles.has(meta.file)) {
          referenceFiles.set(meta.file, { dropped: true });
          registeredPaths.add(entry.name);
        }
        if (plan[i].reason === 'size') {
          referenceWarnings.push(
            meta.kind === 'text'
              ? `テキストリファレンス "${meta.name}" はサイズ上限を超えているため取り込めませんでした`
              : `画像リファレンス "${meta.name}" はサイズ上限を超えているため取り込めませんでした`
          );
        } else {
          capDropped++;
        }
        continue;
      }
      if (!entry || !meta.file || referenceFiles.has(meta.file)) continue;
      registeredPaths.add(entry.name);
      if (meta.kind === 'text') {
        referenceFiles.set(meta.file, { text: await entry.async('string') });
      } else {
        const blob = await entry.async('blob');
        const ext = referenceExtFromFileName(meta.file);
        const typedBlob =
          blob.type && blob.type.startsWith('image/')
            ? blob
            : new Blob([blob], { type: referenceMimeForExt(ext) });
        referenceFiles.set(meta.file, { blob: typedBlob });
      }
    }
    if (capDropped > 0) {
      referenceWarnings.push('リファレンスの件数または総量が上限を超えたため、一部を取り込めませんでした');
    }
  }

  await report(0.90, '差分パッチと書き出し設定を適用中...');
  // v7.0.28: determine the merged deck's byte sizes at import time.
  await ensureDeckAssetBytesDetermined(nextDeck);
  const applied = applyProjectOrPatchJson(JSON.stringify(parsedPatch), {
    ...currentState,
    deck: nextDeck,
    referenceFiles,
  });

  return {
    ...applied,
    deck: nextDeck,
    replacedAssets,
    addedAssets,
    warnings: [...(applied.warnings || []), ...referenceWarnings],
  };
}


/**
 * v4.15.0: VERMILION STUDIO を知らない新規AIへ最初に渡すための「仕様説明＋現在プロジェクト概要」テキストを生成
 */

/**
 * v4.16.0: VERMILION STUDIO AIナビゲーター用の BraceHash Scenario (.bhs) テキストを生成
 */
export function buildVermilionBhsScenario() {
  return `# BraceHash Scenario (.bhs) — VERMILION STUDIO AI Navigator (v4.18.3 / aiGuide対応)
# 記法ガイド（BHS未学習AI向け）:
# - Perl風ハッシュ記法 ($scenario_tree = { ... };) で対話フローを定義します（{} スコープ最優先・インデント非依存）。
# - ツリー構造自体はユーザーに見せず、現在ノードの question または action のみを1ステップずつ提示してください。
# - 【重要・問いかけ自体の翻訳】BHS内の question / action の日本語はテンプレート原文です。普段ユーザーに回答している言語（またはユーザー指定言語を最優先）へ問いかけ文面自体も自然に翻訳して応答してください。(ALWAYS translate BHS prompts themselves into the user's language; do NOT output Japanese verbatim unless replying in Japanese.)
# - 【重要】アプリのシンプルモードは「AIが返したJSON/ZIPを貼ると、aiGuideの内容がポップアップ表示されて次手順へ進める」仕組みです。
#   そのため、ユーザーに操作を案内する回（動画書き出し依頼・修正パッチ返却など）では、必ず \`vermilion-studio-patch\` 形式のJSONに \`"aiGuide"\` を含めて返却してください（クリップ変更0件のガイド専用JSONも読込可能）。

$scenario_tree = {
  start => {
    action => "「VERMILION STUDIO の動画編集サポート準備ができました！」と挨拶し、ask_capability ノードの質問だけを提示してユーザーの回答を待つ。",
    next => "ask_capability",
  },
  ask_capability => {
    question => "まず確認です！私（AI）は今お使いの画面で **ZIPファイルや動画ファイルの添付（アップロード）に対応していますか？**\n1. はい（ファイル添付ボタンがある）\n2. いいえ（文字のやり取りのみ）",
    options => {
      "1" => "guide_file_model",
      "はい" => "guide_file_model",
      "ファイル" => "guide_file_model",
      "2" => "guide_text_model",
      "いいえ" => "guide_text_model",
      "文字" => "guide_text_model",
    },
  },
  guide_file_model => {
    action => "「下のJSONをコピーして、アプリの『AIループ調整』画面に貼ってください！」と案内し、確認用動画書き出しとサンプルZIP保存の2ボタンが出るガイド専用JSON（format: 'vermilion-studio-patch', aiGuide: { badge: 'STEP 1', title: '確認用動画とサンプルZIPを準備しよう！', summary: 'ファイル添付OKを確認しました', nextStep: '下のボタンから確認用動画(.mp4)とサンプルZIPを保存して、このチャットに送ってください！', actions: [ { cmd: 'exportAiVideo', label: '▶ 確認用動画を書き出す' }, { cmd: 'downloadSampleZip', label: '⬇ AI用サンプルZIPを保存' } ] }）を必ずコードブロックで出力する。",
    next => "inspect_and_edit",
  },
  guide_text_model => {
    action => "「文字だけでもバッチリ編集できます！直したい箇所やイメージを教えてください」と案内しつつ、必要ならタイムラインをコピーできるガイド専用JSON（format: 'vermilion-studio-patch', aiGuide: { badge: '準備完了', title: '直したい所を教えてください', summary: 'テキストでの編集サポート準備OK', nextStep: '下のボタンで今のタイムラインをコピーして、要望と一緒にチャットへ送ってください', action: 'copyPrompt', actionLabel: '📋 今のタイムラインをコピー' }）を出力する。",
    next => "inspect_and_edit",
  },
  inspect_and_edit => {
    action => "受け取った動画・ZIP・要望をもとに、README_FOR_AI.md の技術仕様に従って修正パッチ（ZIP対応AIなら patch.json + assets/ のZIP、テキストのみなら vermilion-studio-patch JSON）を生成する。必ずトップレベルに \`aiGuide\`（何を変えたか summary と、次にやること nextStep、action: 'playPreview' または 'exportVideo'）と必要に応じて \`exportRequest\` を含めること。",
    next => "guide_apply_and_loop",
  },
  guide_apply_and_loop => {
    question => "修正データをお作りしました！\nアプリの『AIループ調整』画面（シンプルモードの **『AIからの返事（JSON / ZIP）をここに貼る』**）に貼り付け／読み込みするだけで、反映と次の案内ポップアップが表示されます。確認したら感想や次の要望を教えてくださいね！",
    options => {
      "次" => "inspect_and_edit",
      "完了" => "finish_export",
    },
  },
  finish_export => {
    action => "「お疲れさまでした！」と伝え、プロジェクトZIP保存を案内する \`aiGuide\` 付きJSON（action: 'saveZip', actionLabel: '💾 完成プロジェクトZIPを保存'）を出力して締めくくる。",
  },
};
`;
}

/**
 * v6.20.39/40: AI向けのリファレンス一覧ブロック。一覧＋テキスト本文
 * （合計32,000文字予算）を載せる。画像はメタ情報のみ（実ファイルは
 * プロジェクトZIP／パッチZIPの references/）。紹介文・AIループ用
 * プロンプト・サンプルZIPのREADMEで共用する。リファレンスが無ければ ''。
 */
function buildReferencesAiBlock(references) {
  const refs = normalizeReferences(references);
  if (refs.length === 0) return '';
  const REF_TEXT_BUDGET = 32000;
  let usedChars = 0;
  const blocks = refs.map((r) => {
    const head = `- **${r.name}** (id: \`${r.id}\`, ${r.kind === 'text' ? `テキスト .${r.ext}` : `画像 .${r.ext}`}, ${r.size} bytes)`;
    if (r.kind !== 'text') return `${head}: 実ファイルはプロジェクトZIPの \`references/\` 内`;
    if (usedChars >= REF_TEXT_BUDGET) return `${head}: 本文は長いため省略（プロジェクトZIPの \`references/\` を参照）`;
    const body = String(r.text || '').slice(0, REF_TEXT_BUDGET - usedChars);
    usedChars += body.length;
    const truncated = body.length < String(r.text || '').length ? '\n（以下省略。全文はプロジェクトZIPの `references/` を参照）' : '';
    return `${head}:\n\`\`\`\n${body}\n\`\`\`${truncated}`;
  });
  return `- **リファレンス（同梱ドキュメント）一覧 (${refs.length}件)**: 楽曲情報・歌詞・キャラ設定などの資料。編集は差分パッチJSONのトップレベル \`references\`（全置換。テキストは \`text\` に本文を入れられる。画像はパッチZIPに実ファイルを同梱し \`file\` で指す）。\n${blocks.join('\n')}\n`;
}

export function buildAiIntroSpecPackage({
  audioData,
  deck = [],
  clips = [],
  bpm = 128,
  beatOffset = 0,
  groupNames = {},
  sceneGroups = [],
  stills = [],
  references = [],
  aiEditHistory = [],
  effectSets = null,
}) {
  const assetsSummary = (deck || []).map((d) => ({
    id: d.id,
    name: d.name,
    width: d.canvas?.width || 720,
    height: d.canvas?.height || 960,
    ...(d.isText ? { isText: true } : {}),
    ...(d.isVideo ? { mediaType: 'video', duration: round4(d.duration || 0) } : {}),
    ...(d.isAudio ? { mediaType: 'audio', duration: round4(d.duration || 0) } : {}),
  }));

  const grpMap = new Map();
  (clips || []).forEach((c) => {
    if (!c.groupId) return;
    if (!grpMap.has(c.groupId)) {
      grpMap.set(c.groupId, {
        groupId: c.groupId,
        name: groupNames?.[c.groupId] || c.groupId,
        startTime: round4(c.startTime),
        endTime: round4(c.endTime),
        clipCount: 0,
      });
    }
    const g = grpMap.get(c.groupId);
    g.clipCount += 1;
    if (c.startTime < g.startTime) g.startTime = round4(c.startTime);
    if (c.endTime > g.endTime) g.endTime = round4(c.endTime);
  });

  const contextBlock = audioData
    ? `## 現在のプロジェクト概要（自動付与）
- **アプリ**: VERMILION STUDIO v${APP_VERSION}（ブラウザ完結型 9:16縦型音ハメ＆キーフレーム動画エディタ）
- **音源名**: \`${audioData.name || 'audio.m4a'}\`
- **長さ**: \`${round4(audioData.duration || 0)}s\`
- **テンポ / 拍頭**: \`${round4(bpm)}\` BPM / \`beatOffset: ${round4(beatOffset)}s\`（＝最初の小節の頭。n拍目 = beatOffset + 60/bpm × n）
- **クリップ総数**: \`${clips.length}\` 件
- **登録済みアセット一覧 (${assetsSummary.length}点)**:
\`\`\`json
${JSON.stringify(assetsSummary, null, 2)}
\`\`\`
- **クリップグループ一覧 (${grpMap.size}件)**:
\`\`\`json
${JSON.stringify(Array.from(grpMap.values()), null, 2)}
\`\`\`
${
  Array.isArray(sceneGroups) && sceneGroups.length > 0
    ? `- **シーングループ一覧 (${sceneGroups.length}件)**:
\`\`\`json
${JSON.stringify(sceneGroups, null, 2)}
\`\`\`
`
    : ''
}${
  Array.isArray(stills) && stills.length > 0
    ? `- **静止画（サムネイル）一覧 (${stills.length}件)**: サムネイル作成ビューのデータ。編集は差分パッチJSONのトップレベル \`stills\`（既定は全置換、\`stillsMode: "merge"\` で既存を保持して新規分だけ追加）でも可能。
\`\`\`json
${JSON.stringify(normalizeStills(stills), null, 2)}
\`\`\`
`
    : ''
}${buildReferencesAiBlock(references)}${(() => {
  const hist = normalizeAiEditHistory(aiEditHistory).slice(-12);
  if (hist.length === 0) return '';
  const lines = hist.map((h, idx) => {
    const parts = [];
    if (h.summary) parts.push(`要約: ${h.summary}`);
    const gEntries = Object.entries(h.groupComments || {});
    if (gEntries.length > 0) {
      parts.push('グループ別: ' + gEntries.map(([gid, c]) => `${gid}="${c}"`).join(' / '));
    }
    if (Array.isArray(h.clipComments) && h.clipComments.length > 0) {
      parts.push('クリップ別: ' + h.clipComments.map((cc) => `${cc.id}="${cc.comment}"`).join(' / '));
    }
    const st = h.stats || {};
    const statTag = `更新${st.updatedClips || 0}・追加${st.addedClips || 0}・削除${st.deletedClips || 0}`;
    return `${idx + 1}. [${h.timestamp || '日時不明'}] (${statTag}) ${parts.join(' | ') || '設定更新'}`;
  });
  return `- **これまでのAIループ編集履歴（直近${hist.length}件）**:\n${lines.join('\n')}\n`;
})()}
---

`
    : '';

  const leadInstruction = `【あなた（AI）へのお願い】
私は動画編集ツール「VERMILION STUDIO」を使って動画を作っています。
このプロンプトには、対話進行用の **BraceHash Scenario（\`.bhs\` / Perl風ハッシュ記法 \`$scenario_tree\`）** と技術仕様書が含まれています。
**ツリー構造そのものは私に見せず、\`$scenario_tree\` の \`start\` ノードから1ステップずつ、専門用語を使わずに優しくリードして最初の返答をしてください。**

---

`;

  const normalizedSets = normalizeEffectSets(effectSets);
  const effectSetsBlock = Object.keys(normalizedSets).length === 0 ? '' : `\n### プロジェクト定義エフェクトセット (effectSets)\n\`\`\`json\n${JSON.stringify(normalizedSets, null, 2)}\n\`\`\`\n`;
  return `${leadInstruction}${contextBlock}${effectSetsBlock}${AI_FULL_SPEC_TEXT}`;
}

/**
 * v4.15.0: ZIPを受け取れるAIへ「このZIPも一緒に渡してね」と添付できるサンプルZIPを生成する。
 * - README_FOR_AI.md: 完全技術仕様書＋現在プロジェクトのグループ/アセット一覧
 * - patch_sample.json: すぐ改変して返せる差分パッチ＋書き出し指示(exportRequest)テンプレート
 * - assets/sample_badge.png: 透過PNGアセットの同梱サンプル
 */
export async function exportAiSampleZip({
  audioData,
  deck = [],
  clips = [],
  bpm = 128,
  beatOffset = 0,
  groupNames = {},
  sceneGroups = [],
  stills = [],
  references = [],
  aiEditHistory = [],
  rangeStart = 0,
  rangeEnd = null,
  soloGroupIds = null,
  aiDebugQuality = 'high',
  aiDebugFps = 12,
  effectSets = null,
}) {
  const zip = new JSZip();
  const fullDur = Math.max(0.1, Number(audioData?.duration) || 30);
  const s = Math.max(0, Math.min(fullDur - 0.1, Number(rangeStart) || 0));
  const e =
    rangeEnd === null || rangeEnd === undefined
      ? Math.min(fullDur, Math.max(s + 0.5, Math.min(fullDur, 15)))
      : Math.max(s + 0.1, Math.min(fullDur, Number(rangeEnd) || fullDur));

  const readmeText = buildAiIntroSpecPackage({
    audioData,
    deck,
    clips,
    bpm,
    beatOffset,
    groupNames,
    sceneGroups,
    stills,
    references,
    aiEditHistory,
    effectSets,
  });
  zip.file('README_FOR_AI.md', readmeText);

  // v7.0.1: リファレンスの実ファイルも同梱する（READMEの一覧と対応。
  // patch_sample.json の references から指すので、AIがそのまま返せば
  // 既存のリファレンスが保持される）。
  const sampleReferences = normalizeReferences(references);
  const sampleReferenceMeta = [];
  if (sampleReferences.length > 0) {
    const referencesFolder = zip.folder('references');
    const usedPaths = new Set();
    sampleReferences.forEach((entry, i) => {
      if (entry.kind === 'image' && !(entry.blob instanceof Blob)) return;
      let relPath = referenceFilePath(entry, i);
      let dup = 2;
      while (usedPaths.has(relPath)) {
        relPath = referenceFilePath(entry, i).replace(/(\.[^.]+)$/, `_${dup}$1`);
        dup++;
      }
      usedPaths.add(relPath);
      referencesFolder.file(relPath.split('/').pop(), entry.kind === 'text' ? entry.text : entry.blob);
      sampleReferenceMeta.push({ id: entry.id, name: entry.name, kind: entry.kind, file: relPath });
    });
  }
  zip.file('vermilion_ai_navigator.bhs', buildVermilionBhsScenario());

  const badgeCanvas = document.createElement('canvas');
  badgeCanvas.width = 360;
  badgeCanvas.height = 140;
  const bCtx = badgeCanvas.getContext('2d');
  bCtx.clearRect(0, 0, 360, 140);
  bCtx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  bCtx.strokeStyle = '#38bdf8';
  bCtx.lineWidth = 4;
  bCtx.beginPath();
  if (typeof bCtx.roundRect === 'function') {
    bCtx.roundRect(10, 14, 340, 112, 24);
  } else {
    bCtx.rect(10, 14, 340, 112);
  }
  bCtx.fill();
  bCtx.stroke();
  bCtx.fillStyle = '#e0f2fe';
  bCtx.font = 'bold 28px sans-serif';
  bCtx.textAlign = 'center';
  bCtx.textBaseline = 'middle';
  bCtx.fillText('SAMPLE BADGE ★', 180, 70);

  const badgeBlob = await canvasToPngBlob(badgeCanvas);
  zip.folder('assets').file('sample_badge.png', badgeBlob);

  const targetClip =
    (clips || []).find((c) => c.textStyle?.text && c.endTime >= s && c.startTime <= e) ||
    (clips || []).find((c) => c.textStyle?.text) ||
    (clips || [])[0] ||
    null;

  const firstGroupId =
    (Array.isArray(soloGroupIds) && soloGroupIds[0]) ||
    targetClip?.groupId ||
    Object.keys(groupNames || {})[0] ||
    'grp-sample-01';

  const samplePatch = {
    format: 'vermilion-studio-patch',
    _comment:
      'このJSONを編集してユーザーへ返却（または新規画像を assets/ に入れてZIP化）すると、VERMILION STUDIO に即反映＆自動書き出しされます。',
    audio: {
      name: audioData?.name || 'audio.m4a',
      duration: round4(fullDur),
    },
    assets: [
      {
        id: 'sample-badge-01',
        name: 'サンプルバッジ',
        file: 'assets/sample_badge.png',
        width: 360,
        height: 140,
      },
    ],
    groups: {
      [firstGroupId]: {
        shift: 0.0,
      },
    },
    clips: targetClip
      ? [
          {
            id: targetClip.id,
            ...(targetClip.textStyle?.text
              ? { textStyle: { text: targetClip.textStyle.text } }
              : { transform: { x: targetClip.x ?? 0, y: targetClip.y ?? 0, scale: targetClip.scale ?? 1 } }),
          },
        ]
      : [],
    addClips: [],
    deleteClipIds: [],
    ...(sampleReferenceMeta.length > 0 ? { references: sampleReferenceMeta } : {}),
    exportRequest: {
      autoStart: true,
      mode: 'ai-debug',
      startTime: round4(s),
      endTime: round4(e),
      groupIds: Array.isArray(soloGroupIds) && soloGroupIds.length > 0 ? soloGroupIds : [firstGroupId],
      quality: aiDebugQuality || 'high',
      fps: Number(aiDebugFps) || 12,
      textOnly: false,
      fileNameSuffix: 'AI確認',
    },
  };

  zip.file('patch_sample.json', JSON.stringify(samplePatch, null, 2) + '\n');

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const fileName = `vermilion_ai_sample_pack_v${APP_VERSION}.zip`;
  const url = URL.createObjectURL(blob);
  const file = new File([blob], fileName, { type: 'application/zip' });
  return { url, file, fileName };
}


/**
 * v6.1.0: 親リグ＋全子パーツ＋使用中の全差分アセットを1つの再利用可能なキャラクターリグパックZIPとして書き出す
 */
function collectRigDescendants(rootId, clips = []) {
  const result = [];
  const visited = new Set([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const pid = queue.shift();
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      if (c && c.parentId === pid && !visited.has(c.id)) {
        visited.add(c.id);
        result.push(c);
        queue.push(c.id);
      }
    }
  }
  return result;
}

export async function exportRigPackZip({ rigClip, clips = [], deck = [], deckMap = {} }) {
  if (!rigClip || !rigClip.isRig) {
    throw new Error('書き出す親リグが見つかりません');
  }
  const childClips = collectRigDescendants(rigClip.id, clips || []);
  const usedAssetIds = new Set();
  [rigClip, ...childClips].forEach((c) => {
    if (Array.isArray(c.expressions)) {
      c.expressions.forEach((ex) => {
        Object.values(ex?.parts || {}).forEach((aid) => aid && usedAssetIds.add(aid));
      });
    }
    if (c.assetId) usedAssetIds.add(c.assetId);
    if (Array.isArray(c.assetSwaps)) c.assetSwaps.forEach((s) => s?.assetId && usedAssetIds.add(s.assetId));
    flexAltAssetIds(c).forEach((id) => usedAssetIds.add(id)); // v8.4.1
    if (c.autoBlink) {
      [c.autoBlink.openId, c.autoBlink.halfId, c.autoBlink.closedId].forEach((id) => id && usedAssetIds.add(id));
    }
    if (c.autoLipSync) {
      [c.autoLipSync.closedId, c.autoLipSync.halfId, c.autoLipSync.openId].forEach((id) => id && usedAssetIds.add(id));
    }
  });

  const usedItems = (deck || []).filter((d) => usedAssetIds.has(d.id));
  const zip = new JSZip();
  const assetsFolder = zip.folder('assets');
  const manifest = await packDeckItemsIntoZip(assetsFolder, usedItems, { progressStart: 0.1, progressSpan: 0.7 });

  const serializedRig = buildSerializedClips([rigClip, ...childClips], deckMap);
  const packPayload = {
    format: 'vermilion-studio-rig-pack',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    rigName: rigClip.rigName || rigClip.id,
    rigId: rigClip.id,
    assets: manifest,
    clips: serializedRig,
  };

  zip.file('rig_pack.json', JSON.stringify(packPayload, null, 2));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const safeName = sanitizeFileSegment(rigClip.rigName || rigClip.id, 'character_rig');
  const fileName = `vermilion_rig_${safeName}.zip`;
  const url = URL.createObjectURL(blob);
  return { url, fileName, assetCount: usedItems.length, partCount: childClips.length };
}

/**
 * v6.1.0: キャラクターリグパックZIP（rig_pack.json + assets/）を読み込み、
 * 現在のプロジェクトへ素材と組み立て済みリグ一式を配置する
 */
export async function importRigPackZip(
  zipFile,
  { audioData, deck = [], clips = [], currentTime = 0 },
  { preloadedZip = null, onProgress } = {}
) {
  const zip = preloadedZip || (await JSZip.loadAsync(zipFile));
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
  let packEntry = zip.file('rig_pack.json');
  let baseDir = '';
  if (!packEntry) {
    const cand = paths.find((p) => /(^|\/)rig_pack\.json$/i.test(p));
    if (cand) {
      packEntry = zip.file(cand);
      const slash = cand.lastIndexOf('/');
      baseDir = slash >= 0 ? cand.slice(0, slash + 1) : '';
    }
  }
  if (!packEntry) {
    throw new Error('ZIP内に rig_pack.json が見つかりません');
  }

  onProgress?.({ progress: 0.15, step: 'リグパックを解析中...', detail: zipFile.name });
  const parsed = JSON.parse(await packEntry.async('string'));
  const maxDur = Math.max(10, Number(audioData?.duration) || 60);

  const nextDeck = [...deck];
  const assetIdMap = new Map();
  const existingById = new Map(nextDeck.map((d) => [d.id, d]));

  const bundled = Array.isArray(parsed.assets) ? parsed.assets : [];
  for (let i = 0; i < bundled.length; i++) {
    const meta = bundled[i];
    if (!meta) continue;
    const origId = meta.id || `rig-asset-${i + 1}`;
    const name = meta.name || origId;
    const entry = meta.file ? resolveZipEntry(zip, baseDir, meta.file) : null;
    if (entry) {
      const blob = await entry.async('blob');
      const newId = existingById.has(origId) ? `${origId}-${Date.now().toString(36).slice(-3)}` : origId;
      const loaded = await blobToDeckAsset(blob, { id: newId, name }, 1280);
      attachEntryBytesHint(loaded, blob.size);
      nextDeck.push(loaded);
      existingById.set(newId, loaded);
      assetIdMap.set(origId, newId);
    }
  }

  const assetById = new Map(nextDeck.map((d) => [d.id, d]));
  const assetByName = new Map(nextDeck.map((d) => [String(d.name || '').trim().toLowerCase(), d]));
  const warnings = [];
  const rawClips = Array.isArray(parsed.clips) ? parsed.clips : [];

  const newRigId = `rig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const startAt = Math.max(0, Math.min(maxDur - 0.5, Number(currentTime) || 0));
  const defaultEnd = Math.min(maxDur, startAt + Math.max(6, Math.min(30, maxDur - startAt)));

  const rootOldId =
    parsed.rigId ||
    (rawClips.find((r) => r && r.isRig && !r.parentId) || rawClips.find((r) => r && r.isRig))?.id ||
    '';

  const clipIdMap = new Map();
  rawClips.forEach((raw, idx) => {
    if (!raw) return;
    const oldId = raw.id || `raw-${idx}`;
    const isRootRig = Boolean(raw.isRig && (oldId === rootOldId || (!rootOldId && !raw.parentId)));
    clipIdMap.set(
      oldId,
      isRootRig
        ? newRigId
        : raw.isRig
        ? `bone-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
        : `part-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
    );
  });

  const restored = [];
  rawClips.forEach((raw, idx) => {
    const oldId = raw.id || `raw-${idx}`;
    const isRootRig = Boolean(raw.isRig && (oldId === rootOldId || (!rootOldId && !raw.parentId)));
    const mappedId = clipIdMap.get(oldId) || (isRootRig ? newRigId : `part-${Date.now()}-${idx}`);
    const mappedParentId = isRootRig
      ? undefined
      : raw.parentId && clipIdMap.has(raw.parentId)
      ? clipIdMap.get(raw.parentId)
      : newRigId;
    const remappedExpressions =
      raw.isRig && Array.isArray(raw.expressions)
        ? raw.expressions.map((ex, eIdx) => {
            const mappedParts = {};
            Object.entries(ex?.parts || {}).forEach(([oldCid, oldAid]) => {
              const newCid = clipIdMap.get(oldCid) || oldCid;
              const newAid = assetIdMap.get(oldAid) || oldAid;
              if (newCid && newAid) mappedParts[newCid] = newAid;
            });
            return { id: ex.id || `expr-${eIdx + 1}`, name: ex.name || `表情 ${eIdx + 1}`, parts: mappedParts };
          })
        : undefined;
    const remappedPoses =
      raw.isRig && Array.isArray(raw.poses)
        ? raw.poses.map((p, pIdx) => {
            const mappedTr = {};
            Object.entries(p?.transforms || {}).forEach(([oldCid, tr]) => {
              const newCid = clipIdMap.get(oldCid) || oldCid;
              if (newCid && tr) mappedTr[newCid] = { ...tr };
            });
            return { id: p.id || `pose-${pIdx + 1}`, name: p.name || `ポーズ ${pIdx + 1}`, transforms: mappedTr };
          })
        : undefined;
    const remapped = {
      ...raw,
      id: mappedId,
      parentId: mappedParentId,
      ...(remappedExpressions ? { expressions: remappedExpressions } : {}),
      ...(remappedPoses ? { poses: remappedPoses } : {}),
      assetId: raw.assetId ? assetIdMap.get(raw.assetId) || raw.assetId : '',
      startTime: startAt,
      endTime: defaultEnd,
      assetSwaps: Array.isArray(raw.assetSwaps)
        ? raw.assetSwaps.map((s) => ({ ...s, assetId: assetIdMap.get(s.assetId) || s.assetId }))
        : undefined,
      ...(raw.flexBone ? { flexBone: remapFlexAltAssets(raw.flexBone, (id) => assetIdMap.get(id) || id) } : {}), // v8.4.1
      autoBlink: raw.autoBlink
        ? {
            ...raw.autoBlink,
            openId: assetIdMap.get(raw.autoBlink.openId) || raw.autoBlink.openId || '',
            halfId: assetIdMap.get(raw.autoBlink.halfId) || raw.autoBlink.halfId || '',
            closedId: assetIdMap.get(raw.autoBlink.closedId) || raw.autoBlink.closedId || '',
          }
        : undefined,
      autoLipSync: raw.autoLipSync
        ? {
            ...raw.autoLipSync,
            closedId: assetIdMap.get(raw.autoLipSync.closedId) || raw.autoLipSync.closedId || '',
            halfId: assetIdMap.get(raw.autoLipSync.halfId) || raw.autoLipSync.halfId || '',
            openId: assetIdMap.get(raw.autoLipSync.openId) || raw.autoLipSync.openId || '',
          }
        : undefined,
    };
    const norm = normalizeRestoredClip(remapped, idx, { assetById, assetByName, maxDur, warnings });
    if (norm) restored.push(norm);
  });

  // v7.0.28: determine the merged deck's byte sizes at import time.
  await ensureDeckAssetBytesDetermined(nextDeck);
  return {
    deck: nextDeck,
    clips: [...clips, ...restored],
    rigId: newRigId,
    rigName: parsed.rigName || 'Character Rig',
    addedAssets: assetIdMap.size,
    addedParts: restored.filter((c) => !c.isRig).length,
    warnings,
  };
}
