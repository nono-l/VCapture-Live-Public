// VERMILION STUDIO — PSD to Character Rig Importer (v6.9.0)
// Parses .psd layers client-side via ag-psd, resizes to safe memory bounds (1024/1280/1536px),
// computes exact relative coordinates & scale for 720x1280 stage, and auto-configures Rig properties.

import {
  STAGE_WIDTH,
  STAGE_HEIGHT,
  getClipZIndex,
  evaluateClipTransform,
  normalizeAutoBlink,
  normalizeAutoLipSync,
  normalizeSpringFollow,
  normalizeAutoEyeSaccade,
  normalizeMask,
  normalizeRigLight,
} from './renderer.js?ver=8.4.2';
import { registerCanvasSource } from './canvasGuard.js?ver=8.4.2';

const PSD_BLEND_MAP = {
  normal: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color dodge': 'color-dodge',
  'color burn': 'color-burn',
  'hard light': 'hard-light',
  'soft light': 'soft-light',
  difference: 'difference',
  exclusion: 'exclusion',
  'linear dodge': 'lighter',
};

const CANVAS_TO_PSD_BLEND_MAP = {
  'source-over': 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'color-burn': 'color burn',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  difference: 'difference',
  exclusion: 'exclusion',
  lighter: 'linear dodge',
};

export const VST_RIG_REF_FOLDER = '__VST_RIG_REF__';
export const VST_RIG_META_LAYER = '__VST_RIG_META__';
export const VST_MOTION_GUIDE_LAYER = '__VST_MOTION_GUIDE__';
export const VST_RIG_META_PREFIX = 'VST_RIG_REF_V1:';

function createThumbDataUrl(srcCanvas, maxDim = 180) {
  const sw = Math.max(1, srcCanvas.width);
  const sh = Math.max(1, srcCanvas.height);
  const sc = Math.min(1, maxDim / Math.max(sw, sh));
  const tw = Math.max(1, Math.round(sw * sc));
  const th = Math.max(1, Math.round(sh * sc));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d');
  ctx.drawImage(srcCanvas, 0, 0, tw, th);
  try {
    return c.toDataURL('image/png');
  } catch (_) {
    return '';
  }
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    } else {
      resolve(null);
    }
  });
}

async function loadAgPsd() {
  try {
    const mod = await import('/runtime/ag-psd.js');
    if (mod?.readPsd) return mod;
  } catch (_) {}
  try {
    const mod = await import('https://esm.sh/ag-psd@28.1.0');
    if (mod?.readPsd) return mod;
  } catch (err) {
    throw new Error(`PSDパーサー(ag-psd)の読み込みに失敗しました: ${err.message}`);
  }
  throw new Error('PSDパーサー(ag-psd)の読み込みに失敗しました');
}

function collectPsdLayers(nodes, parentPath = [], parentHidden = false, parentOpacity = 1, out = []) {
  if (!Array.isArray(nodes)) return out;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    const nodeName = String(node.name || `Layer_${i + 1}`).trim();
    if (
      nodeName === VST_RIG_REF_FOLDER ||
      nodeName === VST_RIG_META_LAYER ||
      nodeName === VST_MOTION_GUIDE_LAYER
    ) {
      continue;
    }
    const isHidden = parentHidden || Boolean(node.hidden);
    const nodeOp = node.opacity !== undefined ? Math.max(0, Math.min(1, Number(node.opacity))) : 1;
    const effOpacity = parentOpacity * nodeOp;

    if (Array.isArray(node.children) && node.children.length > 0) {
      collectPsdLayers(node.children, [...parentPath, nodeName], isHidden, effOpacity, out);
    } else if (node.canvas && node.canvas.width > 0 && node.canvas.height > 0) {
      out.push({
        node,
        name: nodeName,
        fullPath: parentPath.length > 0 ? `${parentPath.join('/')}/${nodeName}` : nodeName,
        folderPath: parentPath.join('/'),
        hidden: isHidden,
        opacity: effOpacity,
        blendMode: PSD_BLEND_MAP[String(node.blendMode || 'normal').toLowerCase()] || 'source-over',
        left: Number(node.left) || 0,
        top: Number(node.top) || 0,
        width: node.canvas.width,
        height: node.canvas.height,
        canvas: node.canvas,
      });
    }
  }
  return out;
}

function inferAutoRigPropsFromName(fullPath) {
  const n = String(fullPath || '').toLowerCase();
  const props = {};
  if (/後ろ|back|rear|tail|ツイン|twin|ponytail|マント|cape/.test(n)) {
    props.parallaxDepth = -0.5;
    props.anchorY = -35;
    props.springFollow = normalizeSpringFollow({ enabled: true, intensity: 1.25, lagSec: 0.1, maxDeg: 20 });
  } else if (/体|body|服|cloth|neck|首/.test(n)) {
    props.parallaxDepth = -0.15;
  } else if (/顔|face|head|輪郭|skin|ベース|base/.test(n)) {
    props.parallaxDepth = 0;
  } else if (/チーク|頬|blush|cheek|赤み/.test(n)) {
    props.parallaxDepth = 0.15;
  } else if (/口|mouth|lip/.test(n)) {
    props.parallaxDepth = 0.2;
  } else if (/瞳|pupil|iris|黒目/.test(n)) {
    props.parallaxDepth = 0.25;
    props.autoEyeSaccade = normalizeAutoEyeSaccade({ enabled: true, rangeX: 10, rangeY: 5, intervalSec: 2.8 });
  } else if (/目|eye/.test(n)) {
    props.parallaxDepth = 0.22;
  } else if (/眉|brow/.test(n)) {
    props.parallaxDepth = 0.28;
  } else if (/前髪|bang|front|アホ毛|ahoge/.test(n)) {
    props.parallaxDepth = 0.42;
    props.anchorY = -35;
    props.springFollow = normalizeSpringFollow({ enabled: true, intensity: 0.9, lagSec: 0.08, maxDeg: 14 });
  } else if (/髪|hair|リボン|ribbon|耳|ear|飾|acc|帽|hat|眼鏡|glass/.test(n)) {
    props.parallaxDepth = 0.45;
    props.anchorY = -30;
    props.springFollow = normalizeSpringFollow({ enabled: true, intensity: 1.1, lagSec: 0.09, maxDeg: 18 });
  }
  return props;
}

/**
 * PSDファイルを解析してデッキ素材と親子リグ一式（親リグ + 全表示パーツ + 非表示差分アセット）を生成する
 */
export async function importPsdAsRig(
  psdFile,
  { audioData, currentTime = 0, maxDim = 1280, includeHiddenAsClips = false, foldersAsSubBones = true } = {},
  { onProgress } = {}
) {
  if (!psdFile) throw new Error('PSDファイルが指定されていません');
  onProgress?.({ progress: 0.08, step: 'PSDパーサーを準備中...' });

  const { readPsd } = await loadAgPsd();
  onProgress?.({ progress: 0.18, step: 'PSDファイルを読み込み中...' });

  const buffer = await psdFile.arrayBuffer();
  const psd = readPsd(buffer, {
    skipCompositeImageData: true,
    skipThumbnail: true,
  });
  const embeddedRigRef = extractRigMotionRefFromPsd(psd);

  const psdW = Math.max(1, Number(psd?.width) || 1000);
  const psdH = Math.max(1, Number(psd?.height) || 1000);
  const clampedMaxDim = Math.max(512, Math.min(2048, Number(maxDim) || 1280));

  const flatLayers = collectPsdLayers(psd?.children || []);
  if (flatLayers.length === 0) {
    throw new Error('有効な画像レイヤーが見つかりませんでした（8bit RGB のPSDか確認してください）');
  }

  // Unified resize scale for memory safety & stage coordinate mapping
  const imgScale = Math.min(1, clampedMaxDim / Math.max(psdW, psdH));
  const worldScale = Math.min((STAGE_WIDTH * 0.85) / psdW, (STAGE_HEIGHT * 0.85) / psdH);

  const maxDur = Math.max(10, Number(audioData?.duration) || 60);
  const startAt = Math.max(0, Math.min(maxDur - 0.5, Number(currentTime) || 0));
  const endAt = Math.min(maxDur, startAt + Math.max(8, Math.min(60, maxDur - startAt)));

  const baseName = String(psdFile.name || 'Character').replace(/\.psd$/i, '').trim() || 'PSD Rig';
  const ts = Date.now().toString(36);
  const rigId = `rig-psd-${ts}-${Math.random().toString(36).slice(2, 5)}`;

  const rigClip = {
    id: rigId,
    isRig: true,
    rigName: baseName,
    assetId: '',
    lane: 0,
    zIndex: 0,
    startTime: startAt,
    endTime: endAt,
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: 1,
    flipX: false,
    flipY: false,
    keyframes: [],
  };

  const addedDeckAssets = [];
  const childClips = [];

  // Track candidate assets for Auto-Blink & Auto-LipSync pairing
  const eyeCandidates = { open: [], half: [], closed: [] };
  const mouthCandidates = { closed: [], half: [], open: [] };

  for (let i = 0; i < flatLayers.length; i++) {
    const item = flatLayers[i];
    if (i % 4 === 0) {
      onProgress?.({
        progress: 0.25 + (i / flatLayers.length) * 0.65,
        step: `レイヤー変換中 (${i + 1}/${flatLayers.length}): ${item.name}`,
      });
    }

    const outW = Math.max(1, Math.round(item.width * imgScale));
    const outH = Math.max(1, Math.round(item.height * imgScale));
    const resized = document.createElement('canvas');
    resized.width = outW;
    resized.height = outH;
    const rctx = resized.getContext('2d');
    rctx.imageSmoothingEnabled = true;
    rctx.imageSmoothingQuality = 'high';
    rctx.drawImage(item.canvas, 0, 0, outW, outH);

    const blob = await canvasToPngBlob(resized);
    if (blob) await registerCanvasSource(resized, blob, outW, outH); // v8.1.12
    const assetId = `psd-${ts}-${i + 1}`;
    const displayName = item.name;
    const deckAsset = {
      id: assetId,
      name: displayName,
      isText: false,
      textStyle: null,
      canvas: resized,
      sourceBlob: blob,
      thumbUrl: createThumbDataUrl(resized, 180),
    };
    addedDeckAssets.push(deckAsset);

    // Classify eye / mouth variants from fullPath + name
    const lowerPath = item.fullPath.toLowerCase();
    if (/目|eye/.test(lowerPath) && !/眉|brow|瞳|pupil|iris/.test(lowerPath)) {
      if (/閉|close|blink|笑|smile|瞑/.test(lowerPath)) eyeCandidates.closed.push(assetId);
      else if (/半|half|mid/.test(lowerPath)) eyeCandidates.half.push(assetId);
      else eyeCandidates.open.push(assetId);
    } else if (/口|mouth|lip/.test(lowerPath)) {
      if (/開|open|あ|a\b|大/.test(lowerPath)) mouthCandidates.open.push(assetId);
      else if (/半|half|mid|い|う|え|お|小/.test(lowerPath)) mouthCandidates.half.push(assetId);
      else mouthCandidates.closed.push(assetId);
    }

    // Skip adding hidden variant layers as visible timeline clips (keep them in deck for swaps/blink/lipSync)
    if (item.hidden && !includeHiddenAsClips) {
      continue;
    }

    // Compensate renderer.js fitMode='contain' scale so each cropped layer keeps exact PSD proportions!
    const containFitScale = Math.min((STAGE_WIDTH * 0.85) / outW, (STAGE_HEIGHT * 0.85) / outH);
    const baseDrawW = outW * containFitScale;
    const targetDrawW = item.width * worldScale;
    const exactScale = Number((targetDrawW / Math.max(0.001, baseDrawW)).toFixed(4));

    const layerCenterX = item.left + item.width / 2 - psdW / 2;
    const layerCenterY = item.top + item.height / 2 - psdH / 2;
    const relX = Math.round(layerCenterX * worldScale);
    const relY = Math.round(layerCenterY * worldScale);

    const autoProps = inferAutoRigPropsFromName(item.fullPath);

    childClips.push({
      id: `part-psd-${ts}-${i + 1}`,
      assetId,
      parentId: rigId,
      lane: 1,
      zIndex: 10 + i * 5,
      startTime: startAt,
      endTime: endAt,
      fitMode: 'contain',
      transitionIn: 'cut',
      transitionDuration: 0.1,
      fadeOutDuration: 0,
      blendMode: item.blendMode,
      x: relX,
      y: relY,
      scale: exactScale,
      rotation: 0,
      opacity: Number(item.opacity.toFixed(3)),
      flipX: false,
      flipY: false,
      hidden: Boolean(item.hidden),
      ...autoProps,
      keyframes: [],
      _psdPath: item.fullPath,
      _psdFolder: item.folderPath || '',
      // v6.20.1: 引き継ぎメモで軸・親子を組み直すための一時情報（読込の最後に削除）
      _absCX: relX,
      _absCY: relY,
      _dispW: item.width * worldScale,
      _dispH: item.height * worldScale,
    });
  }

  // v6.10.0: Convert PSD folder hierarchy into nested sub-bones (child Rigs) centered on their layers
  const subBoneClips = [];
  if (foldersAsSubBones) {
    const folderBounds = new Map(); // folderPath -> { minX, maxX, minY, maxY }
    childClips.forEach((ch) => {
      const fp = ch._psdFolder || '';
      if (!fp) return;
      const segs = fp.split('/').filter(Boolean);
      let acc = '';
      for (let s = 0; s < segs.length; s++) {
        acc = acc ? `${acc}/${segs[s]}` : segs[s];
        const b = folderBounds.get(acc) || { minX: ch.x, maxX: ch.x, minY: ch.y, maxY: ch.y };
        b.minX = Math.min(b.minX, ch.x);
        b.maxX = Math.max(b.maxX, ch.x);
        b.minY = Math.min(b.minY, ch.y);
        b.maxY = Math.max(b.maxY, ch.y);
        folderBounds.set(acc, b);
      }
    });

    const folderPaths = Array.from(folderBounds.keys()).sort((a, b) => a.split('/').length - b.split('/').length);
    const folderBoneMap = new Map(); // folderPath -> { id, absX, absY }

    folderPaths.forEach((fp, fIdx) => {
      const segs = fp.split('/');
      const boneName = segs[segs.length - 1];
      const parentFp = segs.length > 1 ? segs.slice(0, -1).join('/') : '';
      const parentInfo = parentFp ? folderBoneMap.get(parentFp) : null;
      const b = folderBounds.get(fp);
      const absX = Math.round((b.minX + b.maxX) / 2);
      const absY = Math.round((b.minY + b.maxY) / 2);
      const relX = parentInfo ? absX - parentInfo.absX : absX;
      const relY = parentInfo ? absY - parentInfo.absY : absY;
      const boneId = `bone-psd-${ts}-${fIdx + 1}`;
      folderBoneMap.set(fp, { id: boneId, absX, absY });
      subBoneClips.push({
        id: boneId,
        isRig: true,
        rigName: boneName,
        parentId: parentInfo ? parentInfo.id : rigId,
        assetId: '',
        lane: 0,
        zIndex: 0,
        startTime: startAt,
        endTime: endAt,
        x: relX,
        y: relY,
        scale: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
        flipY: false,
        keyframes: [],
      });
    });

    // Reparent each leaf clip to its immediate folder bone and adjust x, y relative to that bone
    childClips.forEach((ch) => {
      const fp = ch._psdFolder || '';
      delete ch._psdFolder;
      if (fp && folderBoneMap.has(fp)) {
        const boneInfo = folderBoneMap.get(fp);
        ch.parentId = boneInfo.id;
        ch.x = Math.round(ch.x - boneInfo.absX);
        ch.y = Math.round(ch.y - boneInfo.absY);
      }
    });
  } else {
    childClips.forEach((ch) => {
      delete ch._psdFolder;
    });
  }

  // Auto-wire Auto-Blink & Auto-LipSync onto the primary visible eye & mouth clips when variants exist
  let autoBlinkWired = false;
  let autoLipWired = false;
  for (let i = 0; i < childClips.length; i++) {
    const ch = childClips[i];
    const lp = String(ch._psdPath || '').toLowerCase();
    delete ch._psdPath;

    if (!autoBlinkWired && /目|eye/.test(lp) && !/眉|brow|瞳|pupil|iris/.test(lp) && eyeCandidates.closed.length > 0) {
      ch.autoBlink = normalizeAutoBlink({
        enabled: true,
        openId: ch.assetId,
        halfId: eyeCandidates.half[0] || '',
        closedId: eyeCandidates.closed[0],
        intervalSec: 3.6,
        jitterSec: 1.4,
        closeDur: 0.14,
      });
      autoBlinkWired = true;
    }

    if (!autoLipWired && /口|mouth|lip/.test(lp) && (mouthCandidates.open.length > 0 || mouthCandidates.half.length > 0)) {
      ch.autoLipSync = normalizeAutoLipSync({
        enabled: true,
        closedId: ch.assetId,
        halfId: mouthCandidates.half[0] || '',
        openId: mouthCandidates.open[0] || mouthCandidates.half[0] || '',
        thresholdLow: 0.12,
        thresholdHigh: 0.34,
      });
      autoLipWired = true;
    }
  }

  // v6.20.0: Restore embedded motion reference & AI handoff memo if present in PSD
  let restoredRigRef = { hasRef: false, restoredParts: 0, restoredPoses: 0, restoredExpressions: 0, memo: '' };
  if (embeddedRigRef) {
    restoredRigRef = applyRigMotionRefToImportedRig(embeddedRigRef, rigClip, subBoneClips, childClips, addedDeckAssets, {
      psdW,
      psdH,
      worldScale,
    });
  }
  childClips.forEach((ch) => {
    delete ch._absCX;
    delete ch._absCY;
    delete ch._dispW;
    delete ch._dispH;
  });

  // Create an Asset Group for this PSD character so 1-Tap Swap Palette works immediately!
  const assetGroup = {
    id: `ag-psd-${ts}`,
    name: `PSD: ${baseName}`,
    assetIds: addedDeckAssets.map((a) => a.id),
  };

  onProgress?.({ progress: 1, step: 'PSDインポート完了' });

  return {
    rigClip,
    childClips: [...subBoneClips, ...childClips],
    addedDeckAssets,
    assetGroup,
    stats: {
      psdWidth: psdW,
      psdHeight: psdH,
      maxDim: clampedMaxDim,
      totalLayers: flatLayers.length,
      subBones: subBoneClips.length,
      visibleParts: childClips.length,
      hiddenVariants: flatLayers.length - childClips.length,
      autoBlinkWired,
      autoLipWired,
      restoredRigRef,
    },
  };
}


// ---------------------------------------------------------------------------
// v6.20.0: リグのPSD書き出し＆動きリファレンス・AI引き継ぎメモ
// ---------------------------------------------------------------------------

function collectRigSubtree(rootRigId, allClips) {
  const byParent = new Map();
  for (const c of allClips || []) {
    if (!c?.parentId) continue;
    if (!byParent.has(c.parentId)) byParent.set(c.parentId, []);
    byParent.get(c.parentId).push(c);
  }
  const visited = new Set([rootRigId]);
  const queue = [rootRigId];
  const descendants = [];
  while (queue.length) {
    const pid = queue.shift();
    const children = byParent.get(pid) || [];
    for (const ch of children) {
      if (visited.has(ch.id)) continue;
      visited.add(ch.id);
      descendants.push(ch);
      queue.push(ch.id);
    }
  }
  return descendants;
}

function getClipDisplayName(clip, deckMap) {
  if (!clip) return 'Layer';
  if (clip.isRig) return String(clip.rigName || clip.id || 'Bone').trim();
  const asset = clip.assetId ? deckMap?.[clip.assetId] : null;
  return String(asset?.name || clip.name || clip.id || 'Part').trim();
}

export function buildRigMotionReference(
  rigClip,
  allClips = [],
  deckMap = {},
  { customMemo = '', currentTime = 0, psdScale = 0 } = {}
) {
  const descendants = collectRigSubtree(rigClip.id, allClips);
  const clipById = new Map([[rigClip.id, rigClip]]);
  descendants.forEach((c) => clipById.set(c.id, c));

  const nameById = new Map();
  nameById.set(rigClip.id, getClipDisplayName(rigClip, deckMap));
  descendants.forEach((c) => nameById.set(c.id, getClipDisplayName(c, deckMap)));

  const bones = [];
  const parts = [];
  const motionLines = [];

  for (const ch of descendants) {
    const name = nameById.get(ch.id);
    const parentName = ch.parentId && ch.parentId !== rigClip.id ? nameById.get(ch.parentId) || '' : '';
    const kfList = Array.isArray(ch.keyframes) ? ch.keyframes : [];
    const kfSummary =
      kfList.length > 0
        ? {
            count: kfList.length,
            startSec: Number(kfList[0]?.time ?? 0),
            endSec: Number(kfList[kfList.length - 1]?.time ?? 0),
          }
        : null;

    if (ch.isRig) {
      bones.push({
        name,
        parentName,
        x: Math.round(Number(ch.x) || 0),
        y: Math.round(Number(ch.y) || 0),
        ...(ch.rotation ? { rotation: Number(ch.rotation) } : {}),
        ...(ch.springFollow?.enabled ? { springFollow: ch.springFollow } : {}),
        ...(ch.aiComment ? { aiComment: String(ch.aiComment).slice(0, 200) } : {}),
        ...(kfSummary ? { keyframes: kfSummary } : {}),
      });
      if (ch.springFollow?.enabled) motionLines.push(`ボーン[${name}]: ばね追従ON`);
      continue;
    }

    // v6.20.1: 書き出し時の回転とピボット（PSD座標）を記録し、読込側で親子・軸・ポーズを正しく組み直せるようにする
    const parentClip = ch.parentId ? clipById.get(ch.parentId) : null;
    const exportT = evaluateClipTransform(ch, currentTime);
    const pivot = psdScale > 0 ? getClipWorldPivot(ch, clipById, currentTime, psdScale) : null;
    const partEntry = {
      name,
      parentName,
      parentKind: parentClip && parentClip.id !== rigClip.id ? (parentClip.isRig ? 'bone' : 'part') : 'root',
      zIndex: getClipZIndex(ch),
      exportRotation: Number(exportT.rotation) || 0,
      ...(pivot ? { pivot: { x: Math.round(pivot.px * 10) / 10, y: Math.round(pivot.py * 10) / 10 } } : {}),
      ...(ch.anchorX ? { anchorX: Number(ch.anchorX) } : {}),
      ...(ch.anchorY ? { anchorY: Number(ch.anchorY) } : {}),
      ...(ch.parallaxDepth ? { parallaxDepth: Number(ch.parallaxDepth) } : {}),
      ...(ch.castShadow ? { castShadow: true } : {}),
      ...(ch.springFollow?.enabled ? { springFollow: ch.springFollow } : {}),
      ...(ch.autoBlink?.enabled ? { autoBlink: { intervalSec: ch.autoBlink.intervalSec, closeDur: ch.autoBlink.closeDur } } : {}),
      ...(ch.autoLipSync?.enabled ? { autoLipSync: { thresholdLow: ch.autoLipSync.thresholdLow, thresholdHigh: ch.autoLipSync.thresholdHigh } } : {}),
      ...(ch.autoEyeSaccade?.enabled ? { autoEyeSaccade: ch.autoEyeSaccade } : {}),
      ...(ch.mask && ch.mask.shape && ch.mask.shape !== 'none' ? { mask: ch.mask } : {}),
      ...(ch.jointCut?.enabled && ch.jointCut.childId
        ? {
            jointCut: {
              ...ch.jointCut,
              childName: nameById.get(ch.jointCut.childId) || '',
            },
          }
        : {}),
      ...(ch.aiComment ? { aiComment: String(ch.aiComment).slice(0, 200) } : {}),
      ...(kfSummary ? { keyframes: kfSummary } : {}),
    };
    parts.push(partEntry);

    const tags = [];
    if (ch.anchorX || ch.anchorY) tags.push(`軸(${ch.anchorX || 0}%,${ch.anchorY || 0}%)`);
    if (ch.parallaxDepth) tags.push(`視差${ch.parallaxDepth}`);
    if (ch.springFollow?.enabled) tags.push('ばね追従');
    if (ch.autoBlink?.enabled) tags.push('自動瞬き');
    if (ch.autoLipSync?.enabled) tags.push('自動口パク');
    if (ch.autoEyeSaccade?.enabled) tags.push('視線揺れ');
    if (ch.jointCut?.enabled) tags.push(`関節カット→${nameById.get(ch.jointCut.childId) || '?'}`);
    if (ch.mask && ch.mask.shape && ch.mask.shape !== 'none') tags.push(`マスク(${ch.mask.space || 'self'})`);
    if (kfSummary) tags.push(`KF×${kfSummary.count}`);
    if (tags.length) motionLines.push(`${name}: ${tags.join(' / ')}`);
  }

  // v6.20.1: ポーズは transforms（パーツID→{x,y,scale,rotation}）、表情は parts（パーツID→素材ID）。
  // 旧版はどちらも overrides/parts をオブジェクトとして読んでいたため、ポーズ・表情が空で書き出されていた。
  const poses = (Array.isArray(rigClip.poses) ? rigClip.poses : [])
    .filter((p) => p && typeof p === 'object')
    .slice(0, 32)
    .map((p) => {
      const transformsByName = {};
      for (const [pid, tr] of Object.entries(p.transforms || p.overrides || {})) {
        const pname = nameById.get(pid);
        if (pname && tr && typeof tr === 'object') {
          transformsByName[pname] = {
            x: Number(tr.x) || 0,
            y: Number(tr.y) || 0,
            scale: Number(tr.scale ?? 1) || 1,
            rotation: Number(tr.rotation) || 0,
          };
        }
      }
      return { name: String(p.name || p.label || 'Pose').slice(0, 60), transformsByName };
    })
    .filter((p) => Object.keys(p.transformsByName).length > 0);
  const expressions = (Array.isArray(rigClip.expressions) ? rigClip.expressions : [])
    .filter((ex) => ex && typeof ex === 'object')
    .slice(0, 32)
    .map((ex) => {
      const partsByName = {};
      for (const [pid, assetId] of Object.entries(ex.parts || {})) {
        const pname = nameById.get(pid);
        const aname = typeof assetId === 'string' ? String(deckMap?.[assetId]?.name || '').trim() : '';
        if (pname && aname) partsByName[pname] = aname;
      }
      return { name: String(ex.name || 'Expression').slice(0, 60), partsByName };
    })
    .filter((ex) => Object.keys(ex.partsByName).length > 0);

  const userMemoClean = String(customMemo || rigClip.aiComment || '').trim().slice(0, 400);
  const autoSummary = [
    `リグ「${getClipDisplayName(rigClip, deckMap)}」(ボーン${bones.length} / パーツ${parts.length}${
      poses.length ? ` / ポーズ${poses.length}` : ''
    }${expressions.length ? ` / 表情${expressions.length}` : ''})`,
    ...motionLines.slice(0, 10),
  ].join(' | ');

  const aiHandoffMemo = userMemoClean
    ? `${userMemoClean} || [自動リグメモ] ${autoSummary}`
    : `[自動リグメモ] ${autoSummary}`;

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    rigName: getClipDisplayName(rigClip, deckMap),
    customMemo: userMemoClean,
    ...(rigClip.rigLight?.enabled ? { rigLight: { ...rigClip.rigLight } } : {}),
    ...(rigClip.rigZOrder ? { rigZOrder: true } : {}),
    aiHandoffMemo: aiHandoffMemo.slice(0, 900),
    bones,
    parts,
    poses,
    expressions,
  };
}

export function parseRigMotionRefString(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const idx = rawText.indexOf(VST_RIG_META_PREFIX);
  if (idx < 0) return null;
  const jsonPart = rawText.slice(idx + VST_RIG_META_PREFIX.length).trim();
  try {
    const parsed = JSON.parse(jsonPart);
    if (parsed && typeof parsed === 'object' && parsed.version === 1) return parsed;
  } catch (_) {}
  return null;
}

export function extractRigMotionRefFromPsd(psd) {
  if (!psd || typeof psd !== 'object') return null;
  // 1. Check __VST_RIG_META__ text layer inside PSD tree
  const stack = Array.isArray(psd.children) ? [...psd.children] : [];
  while (stack.length) {
    const node = stack.shift();
    if (!node) continue;
    const nName = String(node.name || '').trim();
    if (nName === VST_RIG_META_LAYER && node.text?.text) {
      const parsed = parseRigMotionRefString(String(node.text.text));
      if (parsed) return parsed;
    }
    if (Array.isArray(node.children)) {
      stack.push(...node.children);
    }
  }
  // 2. Fallback: IPTC caption in imageResources
  const cap = psd.imageResources?.caption;
  if (typeof cap === 'string') {
    const parsed = parseRigMotionRefString(cap);
    if (parsed) return parsed;
  }
  return null;
}

function applyRigMotionRefToImportedRig(
  refMeta,
  rigClip,
  subBoneClips,
  childClips,
  addedDeckAssets,
  { psdW = 0, psdH = 0, worldScale = 0 } = {}
) {
  const assetNameById = new Map();
  const assetIdByName = new Map();
  for (const a of addedDeckAssets || []) {
    const nm = String(a.name || '').trim();
    assetNameById.set(a.id, nm);
    if (nm && !assetIdByName.has(nm)) assetIdByName.set(nm, a.id);
  }

  const boneByName = new Map();
  for (const b of subBoneClips || []) boneByName.set(String(b.rigName || '').trim(), b);

  const partByName = new Map();
  for (const ch of childClips || []) {
    const nm = assetNameById.get(ch.assetId) || '';
    if (nm && !partByName.has(nm)) partByName.set(nm, ch);
  }

  // ボーンの絶対位置（ステージ中心基準）。subBoneClips は浅い順に並んでいる
  const boneAbs = new Map();
  for (const b of subBoneClips || []) {
    const p = boneAbs.get(b.parentId) || { x: 0, y: 0 };
    boneAbs.set(b.id, { x: p.x + (Number(b.x) || 0), y: p.y + (Number(b.y) || 0) });
  }

  for (const bRef of refMeta.bones || []) {
    const b = boneByName.get(String(bRef.name || '').trim());
    if (!b) continue;
    if (bRef.springFollow?.enabled) b.springFollow = normalizeSpringFollow(bRef.springFollow);
    if (bRef.aiComment) b.aiComment = String(bRef.aiComment);
  }

  // v6.20.1: パーツはレイヤーの中心に置かれているので、軸（anchor）を戻すときは位置も同じだけずらす。
  // 旧版は軸だけ戻して位置を直さず、胴体とズボンの間が空くなど絵がずれていた。
  const clampPct = (v) => Math.max(-50, Math.min(50, Math.round(v * 100) / 100));
  const absPivot = new Map(); // part id -> {x, y}（ステージ中心基準）
  const exportRotById = new Map();
  const refById = new Map();
  for (const ch of childClips || []) {
    absPivot.set(ch.id, { x: Number(ch._absCX) || 0, y: Number(ch._absCY) || 0 });
  }

  let restoredParts = 0;
  for (const pRef of refMeta.parts || []) {
    const ch = partByName.get(String(pRef.name || '').trim());
    if (!ch) continue;
    refById.set(ch.id, pRef);
    const cx = Number(ch._absCX) || 0;
    const cy = Number(ch._absCY) || 0;
    const dw = Math.max(1, Number(ch._dispW) || 1);
    const dh = Math.max(1, Number(ch._dispH) || 1);
    let ax = 0;
    let ay = 0;
    if (pRef.pivot && worldScale > 0 && psdW > 0 && psdH > 0) {
      const px = (Number(pRef.pivot.x) - psdW / 2) * worldScale;
      const py = (Number(pRef.pivot.y) - psdH / 2) * worldScale;
      ax = clampPct(((px - cx) / dw) * 100);
      ay = clampPct(((py - cy) / dh) * 100);
    } else {
      ax = clampPct(Number(pRef.anchorX) || 0);
      ay = clampPct(Number(pRef.anchorY) || 0);
    }
    if (ax) ch.anchorX = ax;
    if (ay) ch.anchorY = ay;
    absPivot.set(ch.id, { x: cx + (ax / 100) * dw, y: cy + (ay / 100) * dh });
    exportRotById.set(ch.id, Number(pRef.exportRotation) || 0);

    if (pRef.parallaxDepth !== undefined) ch.parallaxDepth = Number(pRef.parallaxDepth) || 0;
    if (pRef.castShadow) ch.castShadow = true;
    if (pRef.springFollow?.enabled) ch.springFollow = normalizeSpringFollow(pRef.springFollow);
    if (pRef.autoEyeSaccade?.enabled) ch.autoEyeSaccade = normalizeAutoEyeSaccade(pRef.autoEyeSaccade);
    if (pRef.mask) ch.mask = normalizeMask(pRef.mask);
    if (pRef.jointCut?.enabled && pRef.jointCut.childName) {
      const targetChild = partByName.get(String(pRef.jointCut.childName).trim());
      if (targetChild) {
        ch.jointCut = {
          enabled: true,
          childId: targetChild.id,
          overlap: Number(pRef.jointCut.overlap ?? 1.5),
          ...(pRef.jointCut.feather ? { feather: Number(pRef.jointCut.feather) } : {}),
          ...(pRef.jointCut.cap !== undefined ? { cap: pRef.jointCut.cap } : {}),
          ...(pRef.jointCut.capScale ? { capScale: Number(pRef.jointCut.capScale) } : {}),
        };
      }
    }
    if (pRef.aiComment) ch.aiComment = String(pRef.aiComment);
    restoredParts++;
  }

  // 位置を「ピボット」基準にし直す（いまの親＝フォルダのボーン or リグ直下）
  const absScale = new Map();
  for (const ch of childClips || []) {
    const base = boneAbs.get(ch.parentId) || { x: 0, y: 0 };
    const pv = absPivot.get(ch.id);
    ch.x = Math.round((pv.x - base.x) * 10) / 10;
    ch.y = Math.round((pv.y - base.y) * 10) / 10;
    absScale.set(ch.id, Number(ch.scale) || 1);
  }

  // v6.20.1: 元の親子関係（パーツの子パーツ：胴体→頭→目 など）を parentName から組み直す。
  // 同じフォルダ（ボーン）の中にいるパーツ同士だけをつなぐ。回転は書き出し時に絵へ焼き込み済みなので 0 のまま。
  const origParentId = new Map((childClips || []).map((c) => [c.id, c.parentId]));
  let relinkedParts = 0;
  for (const ch of childClips || []) {
    const pRef = refById.get(ch.id);
    if (!pRef || !pRef.parentName || pRef.parentKind === 'bone' || pRef.parentKind === 'root') continue;
    const parent = partByName.get(String(pRef.parentName).trim());
    if (!parent || parent.id === ch.id) continue;
    if (origParentId.get(parent.id) !== origParentId.get(ch.id)) continue;
    // 循環防止
    let cur = parent;
    let loop = false;
    const seen = new Set();
    while (cur && !seen.has(cur.id)) {
      if (cur.id === ch.id) {
        loop = true;
        break;
      }
      seen.add(cur.id);
      cur = (childClips || []).find((c) => c.id === cur.parentId) || null;
    }
    if (loop) continue;
    const pp = absPivot.get(parent.id);
    const cp = absPivot.get(ch.id);
    const ps = absScale.get(parent.id) || 1;
    ch.parentId = parent.id;
    ch.x = Math.round(((cp.x - pp.x) / ps) * 10) / 10;
    ch.y = Math.round(((cp.y - pp.y) / ps) * 10) / 10;
    ch.scale = Number(((absScale.get(ch.id) || 1) / ps).toFixed(4));
    relinkedParts++;
  }

  // v6.20.1: ポーズは「回転だけ」を引き継ぐ。書き出し時の回転は絵に焼き込まれているので、その差分を入れる。
  // 位置・大きさは読込後のパーツの値（座標系が元と違うため、元のx/yはそのまま使えない）。
  const restoredPoses = [];
  for (const pr of refMeta.poses || []) {
    const transforms = {};
    for (const [pname, tr] of Object.entries(pr.transformsByName || {})) {
      const target = partByName.get(pname) || boneByName.get(pname);
      if (!target || !tr || typeof tr !== 'object') continue;
      const baseRot = exportRotById.get(target.id) || 0;
      transforms[target.id] = {
        x: Number(target.x) || 0,
        y: Number(target.y) || 0,
        scale: Number(target.scale ?? 1) || 1,
        rotation: Math.round(((Number(tr.rotation) || 0) - baseRot) * 100) / 100,
      };
    }
    if (Object.keys(transforms).length > 0) {
      restoredPoses.push({
        id: `pose-psd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: String(pr.name || 'Pose'),
        transforms,
      });
    }
  }

  // v6.20.1: 表情は「パーツ名→素材名」から、読込んだパーツID→素材IDへ戻す
  const restoredExpressions = [];
  for (const ex of refMeta.expressions || []) {
    const parts = {};
    for (const [pname, aname] of Object.entries(ex.partsByName || {})) {
      const target = partByName.get(pname);
      const aid = assetIdByName.get(String(aname || '').trim());
      if (target && aid) parts[target.id] = aid;
    }
    if (Object.keys(parts).length > 0) {
      restoredExpressions.push({
        id: `expr-psd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: String(ex.name || 'Expression'),
        parts,
      });
    }
  }
  if (refMeta.rigLight && typeof refMeta.rigLight === 'object') rigClip.rigLight = normalizeRigLight(refMeta.rigLight);
  if (refMeta.rigZOrder) rigClip.rigZOrder = true;
  if (restoredPoses.length > 0) rigClip.poses = restoredPoses;
  if (restoredExpressions.length > 0) rigClip.expressions = restoredExpressions;

  const memo = String(refMeta.aiHandoffMemo || refMeta.customMemo || '').trim();
  if (memo) {
    rigClip.aiComment = `[PSD引継] ${memo}`.slice(0, 300);
  }

  return {
    hasRef: true,
    restoredParts,
    relinkedParts,
    restoredPoses: restoredPoses.length,
    restoredExpressions: restoredExpressions.length,
    memo,
  };
}

function cropTransparentCanvas(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d').drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);
  return { canvas: out, left: minX, top: minY, width: cw, height: ch };
}

function computeAncestorChain(clip, clipById) {
  const chain = [];
  let cur = clip;
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? clipById.get(cur.parentId) : null;
  }
  return chain;
}

function renderPartToStageCanvas(clip, asset, clipById, currentTime, psdW, psdH, scale) {
  const img = asset?.canvas || asset?.img;
  if (!img) return null;
  const srcW = Math.max(1, Number(img.naturalWidth || img.width) || 1);
  const srcH = Math.max(1, Number(img.naturalHeight || img.height) || 1);

  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = psdW;
  stageCanvas.height = psdH;
  const ctx = stageCanvas.getContext('2d');

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(STAGE_WIDTH / 2, STAGE_HEIGHT / 2);

  const chain = computeAncestorChain(clip, clipById);
  for (const node of chain) {
    const t = evaluateClipTransform(node, currentTime);
    ctx.translate(Number(t.x) || 0, Number(t.y) || 0);
    if (t.rotation) ctx.rotate((Number(t.rotation) * Math.PI) / 180);
    const sc = Number(t.scale ?? 1);
    const sx = sc * Number(t.scaleX ?? 1) * (node.flipX ? -1 : 1);
    const sy = sc * Number(t.scaleY ?? 1) * (node.flipY ? -1 : 1);
    ctx.scale(sx, sy);
  }

  let drawW = srcW;
  let drawH = srcH;
  if (clip.fitMode !== 'native') {
    const fit = Math.min((STAGE_WIDTH * 0.85) / srcW, (STAGE_HEIGHT * 0.85) / srcH);
    drawW = srcW * fit;
    drawH = srcH * fit;
  }
  const ax = ((Number(clip.anchorX) || 0) / 100) * drawW;
  const ay = ((Number(clip.anchorY) || 0) / 100) * drawH;
  ctx.drawImage(img, -drawW / 2 - ax, -drawH / 2 - ay, drawW, drawH);
  ctx.restore();

  return cropTransparentCanvas(stageCanvas);
}

function getClipWorldPivot(clip, clipById, currentTime, scale) {
  // Compute world pixel position of the clip's pivot on (psdW, psdH)
  let x = 0;
  let y = 0;
  let rot = 0;
  let sx = 1;
  let sy = 1;
  const chain = computeAncestorChain(clip, clipById);
  for (const node of chain) {
    const t = evaluateClipTransform(node, currentTime);
    const lx = Number(t.x) || 0;
    const ly = Number(t.y) || 0;
    const rad = (rot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    x += (lx * sx * cos - ly * sy * sin);
    y += (lx * sx * sin + ly * sy * cos);
    rot += Number(t.rotation) || 0;
    const sc = Number(t.scale ?? 1);
    sx *= sc * Number(t.scaleX ?? 1) * (node.flipX ? -1 : 1);
    sy *= sc * Number(t.scaleY ?? 1) * (node.flipY ? -1 : 1);
  }
  return {
    px: (STAGE_WIDTH / 2 + x) * scale,
    py: (STAGE_HEIGHT / 2 + y) * scale,
  };
}

function renderMotionGuideCanvas(rigClip, descendants, clipById, deckMap, currentTime, psdW, psdH, scale, refMeta) {
  const c = document.createElement('canvas');
  c.width = psdW;
  c.height = psdH;
  const ctx = c.getContext('2d');

  // 1. Draw parent -> child bone lines
  ctx.lineWidth = Math.max(2, 2 * scale);
  for (const ch of descendants) {
    const parent = ch.parentId ? clipById.get(ch.parentId) : null;
    if (!parent) continue;
    const p1 = getClipWorldPivot(parent, clipById, currentTime, scale);
    const p2 = getClipWorldPivot(ch, clipById, currentTime, scale);
    ctx.strokeStyle = ch.isRig ? 'rgba(244, 63, 94, 0.85)' : 'rgba(56, 189, 248, 0.65)';
    ctx.setLineDash(ch.isRig ? [] : [6 * scale, 4 * scale]);
    ctx.beginPath();
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 2. Draw pivot crosshairs & labels
  const fontSize = Math.round(12 * scale);
  ctx.font = `bold ${fontSize}px sans-serif`;
  for (const ch of [rigClip, ...descendants]) {
    const pt = getClipWorldPivot(ch, clipById, currentTime, scale);
    const r = (ch.isRig ? 8 : 5) * scale;
    ctx.strokeStyle = ch.isRig ? '#fbbf24' : '#22d3ee';
    ctx.lineWidth = Math.max(1.5, 1.5 * scale);
    ctx.beginPath();
    ctx.arc(pt.px, pt.py, r, 0, Math.PI * 2);
    ctx.moveTo(pt.px - r * 1.6, pt.py);
    ctx.lineTo(pt.px + r * 1.6, pt.py);
    ctx.moveTo(pt.px, pt.py - r * 1.6);
    ctx.lineTo(pt.px, pt.py + r * 1.6);
    ctx.stroke();

    const tags = [];
    if (ch.springFollow?.enabled) tags.push('SPRING');
    if (ch.autoBlink?.enabled) tags.push('BLINK');
    if (ch.autoLipSync?.enabled) tags.push('LIP');
    if (ch.jointCut?.enabled) tags.push('JCUT');
    if (ch.isRig || tags.length > 0) {
      const label = `${getClipDisplayName(ch, deckMap)}${tags.length ? ` [${tags.join(',')}]` : ''}`;
      ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
      const tw = ctx.measureText(label).width;
      ctx.fillRect(pt.px + r + 3 * scale, pt.py - fontSize * 0.7, tw + 8 * scale, fontSize * 1.25);
      ctx.fillStyle = ch.isRig ? '#fde68a' : '#a5f3fc';
      ctx.fillText(label, pt.px + r + 7 * scale, pt.py + fontSize * 0.25);
    }
  }

  // 3. Draw top-left AI Handoff Memo box
  const pad = 12 * scale;
  const boxW = Math.min(psdW - pad * 2, 520 * scale);
  const memoLines = [
    `VERMILION RIG MOTION REF // ${refMeta.rigName}`,
    `Bones: ${refMeta.bones.length} | Parts: ${refMeta.parts.length} | Poses: ${refMeta.poses.length} | Expr: ${refMeta.expressions.length}`,
  ];
  if (refMeta.customMemo) {
    memoLines.push(`MEMO: ${refMeta.customMemo.slice(0, 80)}`);
  }
  const lh = Math.round(16 * scale);
  const boxH = pad * 1.5 + memoLines.length * lh;
  ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
  ctx.fillRect(pad, pad, boxW, boxH);
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = Math.max(1.5, 1.5 * scale);
  ctx.strokeRect(pad, pad, boxW, boxH);
  ctx.fillStyle = '#f4f4f5';
  ctx.font = `bold ${Math.round(11 * scale)}px monospace`;
  memoLines.forEach((line, idx) => {
    ctx.fillText(line, pad + 8 * scale, pad + (idx + 1) * lh);
  });

  return c;
}

export async function exportRigAsPsd({
  rigClip,
  clips = [],
  deckMap = {},
  currentTime = 0,
  scale = 2,
  includeMotionRef = true,
  includeSwapVariants = true,
  customMemo = '',
} = {}) {
  if (!rigClip || !rigClip.isRig) {
    throw new Error('書き出す親リグが選択されていません');
  }
  const mod = await loadAgPsd();
  if (typeof mod?.writePsd !== 'function') {
    throw new Error('PSD書き出し機能(writePsd)を読み込めませんでした');
  }

  const safeScale = scale === 1 ? 1 : 2;
  const psdW = STAGE_WIDTH * safeScale;
  const psdH = STAGE_HEIGHT * safeScale;

  const descendants = collectRigSubtree(rigClip.id, clips);
  const clipById = new Map([[rigClip.id, rigClip]]);
  descendants.forEach((c) => clipById.set(c.id, c));

  const refMeta = buildRigMotionReference(rigClip, clips, deckMap, {
    customMemo,
    currentTime,
    psdScale: safeScale,
  });

  // v6.20.1: 表情プリセットで使う差分素材もパーツごとに集める（非表示レイヤーとして同梱し、読込側で表情を復元する）
  const exprAssetIdsByPart = new Map();
  for (const ex of Array.isArray(rigClip.expressions) ? rigClip.expressions : []) {
    for (const [pid, aid] of Object.entries(ex?.parts || {})) {
      if (typeof aid !== 'string' || !aid) continue;
      if (!exprAssetIdsByPart.has(pid)) exprAssetIdsByPart.set(pid, new Set());
      exprAssetIdsByPart.get(pid).add(aid);
    }
  }

  // v6.20.1: ボーン（isRig）だけをフォルダにし、その中のパーツは「パーツの子パーツ」（頭→目、胴体→腕 など）も
  // すべてたどって、Z順（奥→手前）に1列で並べる。旧版はボーンの子しかたどらず、パーツの子パーツが丸ごと抜けていた。
  // 親子関係は __VST_RIG_META__ の parentName / pivot から読込時に組み直す。
  const collectLevelItems = (boneId) => {
    const items = [];
    const walk = (pid) => {
      for (const ch of descendants) {
        if (ch.parentId !== pid) continue;
        items.push(ch);
        if (!ch.isRig) walk(ch.id); // サブボーンの中身はそのボーンのフォルダで扱う
      }
    };
    walk(boneId);
    return items
      .map((c, idx) => ({ c, idx }))
      .sort((p, q) => getClipZIndex(p.c) - getClipZIndex(q.c) || p.idx - q.idx)
      .map((p) => p.c);
  };

  const buildChildrenForParent = (parentId) => {
    const nodes = [];
    for (const ch of collectLevelItems(parentId)) {
      if (ch.isRig) {
        const subChildren = buildChildrenForParent(ch.id);
        if (subChildren.length > 0) {
          nodes.push({
            name: getClipDisplayName(ch, deckMap),
            opened: true,
            hidden: Boolean(ch.hidden),
            children: subChildren,
          });
        }
        continue;
      }

      const asset = ch.assetId ? deckMap?.[ch.assetId] : null;
      const rendered = renderPartToStageCanvas(ch, asset, clipById, currentTime, psdW, psdH, safeScale);
      if (rendered) {
        const t = evaluateClipTransform(ch, currentTime);
        nodes.push({
          name: getClipDisplayName(ch, deckMap),
          left: rendered.left,
          top: rendered.top,
          canvas: rendered.canvas,
          opacity: Math.max(0, Math.min(1, Number(t.opacity ?? ch.opacity ?? 1))),
          blendMode: CANVAS_TO_PSD_BLEND_MAP[ch.blendMode || 'source-over'] || 'normal',
          hidden: Boolean(ch.hidden),
        });
      } else if (asset) {
        missingParts.push(getClipDisplayName(ch, deckMap));
      }

      // Optionally include blink / lip-sync / expression swap variant assets as hidden layers
      if (includeSwapVariants) {
        const variantIds = new Set();
        if (ch.autoBlink?.halfId) variantIds.add(ch.autoBlink.halfId);
        if (ch.autoBlink?.closedId) variantIds.add(ch.autoBlink.closedId);
        if (ch.autoLipSync?.halfId) variantIds.add(ch.autoLipSync.halfId);
        if (ch.autoLipSync?.openId) variantIds.add(ch.autoLipSync.openId);
        for (const aid of exprAssetIdsByPart.get(ch.id) || []) variantIds.add(aid);
        variantIds.delete(ch.assetId);
        for (const vid of variantIds) {
          if (exportedVariantIds.has(vid)) continue;
          const vAsset = deckMap?.[vid];
          if (!vAsset) continue;
          const vRendered = renderPartToStageCanvas(ch, vAsset, clipById, currentTime, psdW, psdH, safeScale);
          if (vRendered) {
            exportedVariantIds.add(vid);
            nodes.push({
              name: String(vAsset.name || vid),
              left: vRendered.left,
              top: vRendered.top,
              canvas: vRendered.canvas,
              opacity: 1,
              blendMode: 'normal',
              hidden: true,
            });
          }
        }
      }
    }
    return nodes;
  };

  const missingParts = [];
  const exportedVariantIds = new Set();
  const rootChildren = buildChildrenForParent(rigClip.id);
  if (rootChildren.length === 0) {
    throw new Error('書き出せる画像パーツがリグ内に見つかりませんでした');
  }

  let layerCount = 0;
  const countLayers = (arr) => {
    for (const n of arr) {
      if (Array.isArray(n.children)) countLayers(n.children);
      else layerCount++;
    }
  };
  countLayers(rootChildren);

  const metaPayload = `${VST_RIG_META_PREFIX}${JSON.stringify(refMeta)}`;

  if (includeMotionRef) {
    const guideCanvas = renderMotionGuideCanvas(
      rigClip,
      descendants,
      clipById,
      deckMap,
      currentTime,
      psdW,
      psdH,
      safeScale,
      refMeta
    );
    rootChildren.push({
      name: VST_RIG_REF_FOLDER,
      hidden: true,
      opened: false,
      children: [
        {
          name: VST_MOTION_GUIDE_LAYER,
          left: 0,
          top: 0,
          canvas: guideCanvas,
          opacity: 0.9,
          hidden: true,
        },
        {
          name: VST_RIG_META_LAYER,
          hidden: true,
          text: {
            text: metaPayload,
            style: { fontSize: 12 },
          },
        },
      ],
    });
  }

  // v6.20.1: 合成画像（PSDの統合イメージ）を作る。無いと iPhone のプレビュー等で真っ黒に見える。
  const composite = document.createElement('canvas');
  composite.width = psdW;
  composite.height = psdH;
  const cctx = composite.getContext('2d');
  const drawNodes = (arr, parentAlpha) => {
    for (const n of arr) {
      if (!n || n.hidden) continue;
      if (Array.isArray(n.children)) {
        drawNodes(n.children, parentAlpha);
        continue;
      }
      if (!n.canvas) continue;
      cctx.globalAlpha = Math.max(0, Math.min(1, parentAlpha * Number(n.opacity ?? 1)));
      cctx.globalCompositeOperation = PSD_BLEND_MAP[String(n.blendMode || 'normal')] || 'source-over';
      cctx.drawImage(n.canvas, Number(n.left) || 0, Number(n.top) || 0);
    }
  };
  drawNodes(rootChildren, 1);
  cctx.globalAlpha = 1;
  cctx.globalCompositeOperation = 'source-over';

  const psdDoc = {
    width: psdW,
    height: psdH,
    canvas: composite,
    children: rootChildren,
    ...(includeMotionRef
      ? {
          imageResources: {
            caption: metaPayload,
          },
        }
      : {}),
  };

  const arrayBuffer = mod.writePsd(psdDoc, { generateThumbnail: false });
  const blob = new Blob([arrayBuffer], { type: 'image/vnd.adobe.photoshop' });
  const url = URL.createObjectURL(blob);
  const safeName = String(rigClip.rigName || 'vermilion_rig')
    .replace(/[\/:*?"<>|\s]+/g, '_')
    .slice(0, 48);
  const fileName = `${safeName}_rig_${psdW}x${psdH}.psd`;

  return {
    blob,
    url,
    fileName,
    layerCount,
    missingParts,
    psdWidth: psdW,
    psdHeight: psdH,
    hasMotionRef: Boolean(includeMotionRef),
    refSummary: refMeta.aiHandoffMemo,
  };
}
