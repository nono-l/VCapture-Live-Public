import React, { useState, useEffect, useRef, useMemo } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete, useDeleteMode, DeleteModeSwitch } from './deleteGuard.js?ver=8.4.2';
import {
  STAGE_WIDTH,
  STAGE_HEIGHT,
  renderStageFrame,
  getClipZIndex,
  normalizeAutoBlink,
  normalizeAutoLipSync,
  normalizeSpringFollow,
  normalizeAutoEyeSaccade,
  applyEasing,
} from './renderer.js?ver=8.4.2';
import { evaluateFlexKeys, getFlexConfig, resampleFlexBends, stampFlexKey } from './flexBone.js?ver=8.4.2'; // v8.4.0

const html = htm.bind(React.createElement);

// v6.15.1: Lightweight rig assembly preview (1/2 canvas resolution + cached 256px proxy thumbnails)
const RIG_PREVIEW_SCALE = 0.5;
// v8.1.0: ステージサイズは可変になったため、プレビュー寸法は定数で
// 捕まえず呼び出し時に計算する。
const rigPreviewWidth = () => Math.round(STAGE_WIDTH * RIG_PREVIEW_SCALE);
const rigPreviewHeight = () => Math.round(STAGE_HEIGHT * RIG_PREVIEW_SCALE);
const RIG_THUMB_MAX_DIM = 256;
const rigThumbCache = new WeakMap();

function getLightweightRigAsset(asset) {
  if (!asset || !asset.canvas || asset.isVideo) return asset;
  const src = asset.canvas;
  const w = src.width || 0;
  const h = src.height || 0;
  if (w <= RIG_THUMB_MAX_DIM && h <= RIG_THUMB_MAX_DIM) return asset;
  let thumb = rigThumbCache.get(src);
  if (!thumb) {
    const ratio = RIG_THUMB_MAX_DIM / Math.max(w, h);
    const tw = Math.max(1, Math.round(w * ratio));
    const th = Math.max(1, Math.round(h * ratio));
    thumb = document.createElement('canvas');
    thumb.width = tw;
    thumb.height = th;
    const tctx = thumb.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'medium';
      tctx.drawImage(src, 0, 0, tw, th);
    }
    rigThumbCache.set(src, thumb);
  }
  return {
    ...asset,
    canvas: thumb,
    logicalWidth: w,
    logicalHeight: h,
  };
}

export function RigAssemblyModal({
  isOpen,
  onClose,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  audioData,
  clips = [],
  deck = [],
  deckMap = {},
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  currentTime = 0,
  onCommitClips,
  onCreateRigClip,
  onExportRigPackZip,
  onImportRigPackZip,
  onImportPsdRig,
  onExportPsdRig,
  onAutoFitRigScale,
  onSetRigChildrenNativeFit,
  onSyncRigChildrenDuration,
  onDuplicateRigSet,
}) {
  const canvasRef = useRef(null);
  const dragRef = useRef(null);

  const rigClips = useMemo(() => {
    const allRigs = (clips || []).filter((c) => c.isRig);
    const roots = allRigs.filter((r) => !r.parentId);
    const subs = allRigs.filter((r) => Boolean(r.parentId));
    return [...roots, ...subs];
  }, [clips]);
  const [activeRigId, setActiveRigId] = useState('');
  const [selectedPartId, setSelectedPartId] = useState('');
  const [addAssetId, setAddAssetId] = useState('');
  const [testAudioLevel, setTestAudioLevel] = useState(0);
  const [testAnimActive, setTestAnimActive] = useState(false);
  const [testClockOffset, setTestClockOffset] = useState(0);
  const [notice, setNotice] = useState(null);
  const [exprDraftName, setExprDraftName] = useState('');
  const [poseDraftName, setPoseDraftName] = useState('');
  const [collapsedBoneIds, setCollapsedBoneIds] = useState({});
  // v6.18.51: 下へスクロールして大きいプレビューが隠れたら、右上に小さいプレビュー（小窓）を浮かせる。
  // 下のパネルでボタンやスライダーを触ったときに、どう変わったかをその場で見られるようにする
  const scrollBodyRef = useRef(null);
  const previewBoxRef = useRef(null);
  const miniCanvasRef = useRef(null);
  // v6.18.51: 削除モードOFFの間は × ボタン自体を出さない（誤タップ防止。切替はヘッダーのスイッチ）
  const delModeOn = useDeleteMode();
  const [previewOffscreen, setPreviewOffscreen] = useState(false);
  const [miniHidden, setMiniHidden] = useState(false);
  const [miniLarge, setMiniLarge] = useState(false);
  const [miniTop, setMiniTop] = useState(120);
  useEffect(() => {
    if (!isOpen) return undefined;
    const root = scrollBodyRef.current;
    const box = previewBoxRef.current;
    if (!root || !box || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        const ent = entries[entries.length - 1];
        if (!ent) return;
        const off = !ent.isIntersecting || ent.intersectionRatio < 0.65;
        setPreviewOffscreen(off);
        if (!off) setMiniHidden(false);
        const r = root.getBoundingClientRect();
        setMiniTop(Math.max(8, Math.round(r.top) + 8));
      },
      { root, threshold: [0, 0.35, 0.65, 0.9] }
    );
    io.observe(box);
    return () => io.disconnect();
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen || !previewOffscreen || miniHidden) return undefined;
    let raf = null;
    let last = -1e9;
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 50) return; // 約20fpsで写す（大きいキャンバスの絵をそのまま縮小コピー）
      last = t;
      const src = canvasRef.current;
      const dst = miniCanvasRef.current;
      if (!src || !dst || !src.width || !src.height) return;
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const tw = Math.max(1, Math.round((dst.clientWidth || 112) * dpr));
      const th = Math.max(1, Math.round((dst.clientHeight || 199) * dpr));
      if (dst.width !== tw) dst.width = tw;
      if (dst.height !== th) dst.height = th;
      const mctx = dst.getContext('2d');
      if (!mctx) return;
      mctx.clearRect(0, 0, tw, th);
      mctx.drawImage(src, 0, 0, tw, th);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, [isOpen, previewOffscreen, miniHidden, miniLarge]);
  const scrollToPreview = () => {
    previewBoxRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const [showGuideGrid, setShowGuideGrid] = useState(true);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [tapSelectMode, setTapSelectMode] = useState(true);
  const [testSwayActive, setTestSwayActive] = useState(false);
  const [nudgeStep, setNudgeStep] = useState(2);
  const [psdMaxDim, setPsdMaxDim] = useState(1280);
  const [psdBusy, setPsdBusy] = useState(false);
  const [psdFoldersAsBones, setPsdFoldersAsBones] = useState(true);
  const [psdExportOpen, setPsdExportOpen] = useState(false);
  const [psdExportBusy, setPsdExportBusy] = useState(false);
  const [psdExportScale, setPsdExportScale] = useState(2);
  const [psdExportMotionRef, setPsdExportMotionRef] = useState(true);
  const [psdExportSwaps, setPsdExportSwaps] = useState(true);
  const [psdExportMemo, setPsdExportMemo] = useState('');
  const [lightweightPreview, setLightweightPreview] = useState(true);
  const [shiftKeyframesOnMove, setShiftKeyframesOnMove] = useState(true);
  const [dragOverride, setDragOverride] = useState(null);
  const [dimUnselected, setDimUnselected] = useState(false);
  const [lockedPartIds, setLockedPartIds] = useState({});
  const dragRafRef = useRef(null);
  const dragPendingRef = useRef(null);
  const nudgeTimerRef = useRef(null);
  const nudgeIntervalRef = useRef(null);
  const nudgeStateRef = useRef(null);

  const activeRig = useMemo(
    () => rigClips.find((r) => r.id === activeRigId) || rigClips[0] || null,
    [rigClips, activeRigId]
  );

  // v6.10.0: Build multi-level DFS tree of all descendants under activeRig (sub-bones + leaf parts)
  const treeEntries = useMemo(() => {
    if (!activeRig) return [];
    const out = [];
    const visited = new Set([activeRig.id]);
    const walk = (parentId, depth) => {
      const children = (clips || [])
        .filter((c) => c && c.parentId === parentId && !visited.has(c.id))
        .sort((a, b) => {
          if (Boolean(a.isRig) !== Boolean(b.isRig)) return a.isRig ? -1 : 1;
          return getClipZIndex(b) - getClipZIndex(a) || a.startTime - b.startTime;
        });
      for (let i = 0; i < children.length; i++) {
        const ch = children[i];
        visited.add(ch.id);
        const childCount = (clips || []).filter((x) => x && x.parentId === ch.id && !visited.has(x.id)).length;
        out.push({ clip: ch, depth, hasChildren: childCount > 0 });
        if (depth < 10) walk(ch.id, depth + 1);
      }
    };
    walk(activeRig.id, 0);
    return out;
  }, [clips, activeRig]);

  const childParts = useMemo(() => treeEntries.map((e) => e.clip), [treeEntries]);
  const visibleTreeEntries = useMemo(() => {
    const out = [];
    let hiddenDepth = null;
    for (let i = 0; i < treeEntries.length; i++) {
      const entry = treeEntries[i];
      if (hiddenDepth !== null) {
        if (entry.depth > hiddenDepth) continue;
        hiddenDepth = null;
      }
      out.push(entry);
      if (entry.hasChildren && collapsedBoneIds[entry.clip.id]) {
        hiddenDepth = entry.depth;
      }
    }
    return out;
  }, [treeEntries, collapsedBoneIds]);
  const subtreeIdSet = useMemo(() => {
    const s = new Set();
    if (activeRig) s.add(activeRig.id);
    childParts.forEach((c) => s.add(c.id));
    return s;
  }, [activeRig, childParts]);

  // Helper to collect descendant IDs of a specific node (for cycle prevention on reparent)
  const getNodeDescendantSet = (nodeId) => {
    const set = new Set([nodeId]);
    const q = [nodeId];
    while (q.length > 0) {
      const pid = q.shift();
      for (let i = 0; i < childParts.length; i++) {
        const c = childParts[i];
        if (c.parentId === pid && !set.has(c.id)) {
          set.add(c.id);
          q.push(c.id);
        }
      }
    }
    return set;
  };

  const selectedPart = useMemo(
    () => childParts.find((p) => p.id === selectedPartId) || childParts[0] || null,
    [childParts, selectedPartId]
  );

  const selectedPartIndex = useMemo(() => {
    if (!selectedPart || childParts.length === 0) return -1;
    return childParts.findIndex((p) => p.id === selectedPart.id);
  }, [childParts, selectedPart]);

  const stepSelectedPart = (delta) => {
    if (childParts.length <= 1) return;
    const cur = selectedPartIndex >= 0 ? selectedPartIndex : 0;
    const nextIdx = (cur + delta + childParts.length) % childParts.length;
    setSelectedPartId(childParts[nextIdx].id);
  };

  // v6.15.2: Tab / Shift+Tab keyboard shortcut for cycling parts on desktop
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Tab' || childParts.length <= 1) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      e.preventDefault();
      stepSelectedPart(e.shiftKey ? -1 : 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, childParts, selectedPartIndex]);

  const imageDeck = useMemo(
    () => (deck || []).filter((d) => !d.isAudio && !d.isText),
    [deck]
  );

  const previewW = lightweightPreview ? rigPreviewWidth() : STAGE_WIDTH;
  const previewH = lightweightPreview ? rigPreviewHeight() : STAGE_HEIGHT;

  const previewDeckMap = useMemo(() => {
    if (!isOpen || !lightweightPreview || !deckMap) return deckMap;
    const out = {};
    const keys = Object.keys(deckMap);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      out[k] = getLightweightRigAsset(deckMap[k]);
    }
    return out;
  }, [isOpen, lightweightPreview, deckMap]);

  useEffect(() => {
    if (isOpen) {
      setNotice(null);
      if (rigClips.length > 0 && !rigClips.some((r) => r.id === activeRigId)) {
        setActiveRigId(rigClips[0].id);
      }
      if (!addAssetId && imageDeck.length > 0) {
        setAddAssetId(imageDeck[0].id);
      }
    } else {
      setTestAnimActive(false);
      setTestSwayActive(false);
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      if (nudgeTimerRef.current !== null) {
        clearTimeout(nudgeTimerRef.current);
        nudgeTimerRef.current = null;
      }
      if (nudgeIntervalRef.current !== null) {
        clearInterval(nudgeIntervalRef.current);
        nudgeIntervalRef.current = null;
      }
      nudgeStateRef.current = null;
      dragRef.current = null;
      dragPendingRef.current = null;
      setDragOverride(null);
    }
  }, [isOpen, rigClips, activeRigId, imageDeck, addAssetId]);

  useEffect(() => {
    if (activeRig && childParts.length > 0 && !childParts.some((p) => p.id === selectedPartId)) {
      setSelectedPartId(childParts[0].id);
    }
  }, [activeRig, childParts, selectedPartId]);

  // Optional test animation loop for previewing Auto-Blink & Auto-LipSync live
  useEffect(() => {
    if (!isOpen || (!testAnimActive && !testSwayActive)) return;
    let raf = null;
    const t0 = performance.now();
    const tick = () => {
      const elapsed = (performance.now() - t0) / 1000;
      setTestClockOffset(elapsed);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, [isOpen, testAnimActive, testSwayActive]);

  // Render preview canvas with only the active Rig + its child parts
  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, previewW, previewH);
    if (previewZoom !== 1) {
      ctx.translate(previewW / 2, previewH / 2);
      ctx.scale(previewZoom, previewZoom);
      ctx.translate(-previewW / 2, -previewH / 2);
    }

    const swayX = testSwayActive ? Math.sin(testClockOffset * 2.4) * 32 : 0;
    const swayY = testSwayActive ? Math.sin(testClockOffset * 4.8) * 8 : 0;
    const swayRot = testSwayActive ? Math.sin(testClockOffset * 2.4) * 7.5 : 0;
    const previewClips = activeRig
      ? [
          {
            ...activeRig,
            startTime: 0,
            endTime: Math.max(600, activeRig.endTime + 10),
            x: (dragOverride && dragOverride.partId === activeRig.id ? dragOverride.x : (Number(activeRig.x) || 0)) + swayX,
            y: (dragOverride && dragOverride.partId === activeRig.id ? dragOverride.y : (Number(activeRig.y) || 0)) + swayY,
            rotation: (Number(activeRig.rotation) || 0) + swayRot,
            keyframes: [],
          },
          ...(() => {
            const highlightSet =
              dimUnselected && selectedPart
                ? selectedPart.isRig
                  ? getNodeDescendantSet(selectedPart.id)
                  : new Set([selectedPart.id])
                : null;
            return childParts.map((c) => {
              const baseOp = c.opacity ?? 1;
              const dimmedOp = highlightSet && !highlightSet.has(c.id) ? baseOp * 0.25 : baseOp;
              return {
                ...c,
                startTime: 0,
                endTime: Math.max(600, c.endTime + 10),
                x: dragOverride && dragOverride.partId === c.id ? dragOverride.x : c.x,
                y: dragOverride && dragOverride.partId === c.id ? dragOverride.y : c.y,
                opacity: dimmedOp,
                keyframes: [],
              };
            });
          })(),
        ]
      : [];

    renderStageFrame({
      ctx,
      width: previewW,
      height: previewH,
      currentTime: testAnimActive || testSwayActive ? testClockOffset : 0.1,
      clips: previewClips,
      deckMap: previewDeckMap,
      mutedLanes: [false, false, false, false],
      soloLanes: [false, false, false, false],
      selectedClipId: selectedPart?.id || activeRig?.id || null,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel: testAudioLevel,
      isExport: false,
      fastMode: Boolean(dragOverride),
    });

    // v6.12.0: Draw Bone Hierarchy Skeleton Overlay (parent -> child bone links & joints)
    if (showSkeleton && activeRig) {
      ctx.save();
      if (previewW !== STAGE_WIDTH || previewH !== STAGE_HEIGHT) {
        ctx.scale(previewW / STAGE_WIDTH, previewH / STAGE_HEIGHT);
      }
      const byId = new Map();
      previewClips.forEach((c) => byId.set(c.id, c));

      const computeWorldPos = (node) => {
        const chain = [];
        const seen = new Set();
        let cur = node;
        while (cur && !seen.has(cur.id) && chain.length < 14) {
          seen.add(cur.id);
          chain.unshift(cur);
          cur = cur.parentId ? byId.get(cur.parentId) : null;
        }
        let wx = STAGE_WIDTH / 2;
        let wy = STAGE_HEIGHT / 2;
        let accRot = 0;
        let accScaleX = 1;
        let accScaleY = 1;
        for (let i = 0; i < chain.length; i++) {
          const n = chain[i];
          const lx = Number(n.x) || 0;
          const ly = Number(n.y) || 0;
          const cos = Math.cos(accRot);
          const sin = Math.sin(accRot);
          const sx = lx * accScaleX;
          const sy = ly * accScaleY;
          wx += sx * cos - sy * sin;
          wy += sx * sin + sy * cos;
          accRot += ((Number(n.rotation) || 0) * Math.PI) / 180;
          const sc = Number(n.scale ?? 1) || 1;
          accScaleX *= sc * (Number(n.scaleX ?? 1) || 1) * (n.flipX ? -1 : 1);
          accScaleY *= sc * (Number(n.scaleY ?? 1) || 1) * (n.flipY ? -1 : 1);
        }
        return { x: wx, y: wy };
      };

      const worldMap = new Map();
      previewClips.forEach((c) => worldMap.set(c.id, computeWorldPos(c)));

      ctx.save();
      // Draw bone connections
      previewClips.forEach((c) => {
        if (!c.parentId || !worldMap.has(c.parentId)) return;
        const pPos = worldMap.get(c.parentId);
        const cPos = worldMap.get(c.id);
        const isBone = Boolean(c.isRig);
        const isSel = selectedPart?.id === c.id;
        ctx.beginPath();
        ctx.moveTo(pPos.x, pPos.y);
        ctx.lineTo(cPos.x, cPos.y);
        ctx.strokeStyle = isSel ? '#facc15' : isBone ? 'rgba(34, 211, 238, 0.9)' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = isSel ? 3.5 : isBone ? 2.5 : 1.2;
        ctx.setLineDash(isBone ? [] : [4, 4]);
        ctx.stroke();
      });

      // Draw joint circles for root & all sub-bones
      ctx.setLineDash([]);
      previewClips.forEach((c) => {
        if (!c.isRig && selectedPart?.id !== c.id) return;
        const pos = worldMap.get(c.id);
        if (!pos) return;
        const isSel = selectedPart?.id === c.id;
        const isRoot = c.id === activeRig.id;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, isRoot ? 9 : isSel ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = isSel ? '#facc15' : isRoot ? '#06b6d4' : '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (c.isRig) {
          const label = String(c.rigName || c.id).slice(0, 14);
          ctx.font = 'bold 13px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(9, 9, 11, 0.8)';
          const tw = ctx.measureText(label).width + 10;
          ctx.fillRect(pos.x - tw / 2, pos.y - 26, tw, 18);
          ctx.fillStyle = isSel ? '#fde047' : '#67e8f9';
          ctx.fillText(label, pos.x, pos.y - 10);
        }
      });
      ctx.restore();
      ctx.restore();
    }
    ctx.restore();
  }, [isOpen, activeRig, childParts, selectedPart, previewDeckMap, previewW, previewH, bgConfig, testAudioLevel, testAnimActive, testSwayActive, testClockOffset, showSkeleton, previewZoom, dragOverride, dimUnselected]);

  if (!isOpen) return null;

  const updateClipById = (clipId, patch) => {
    if (!clipId) return;
    onCommitClips?.((prev) =>
      prev.map((c) => {
        if (c.id !== clipId) return c;
        const next = { ...c, ...patch };
        if (
          shiftKeyframesOnMove &&
          Array.isArray(c.keyframes) &&
          c.keyframes.length > 0 &&
          (patch.x !== undefined || patch.y !== undefined)
        ) {
          const dx = patch.x !== undefined ? Number(patch.x) - (Number(c.x) || 0) : 0;
          const dy = patch.y !== undefined ? Number(patch.y) - (Number(c.y) || 0) : 0;
          if (dx !== 0 || dy !== 0) {
            next.keyframes = c.keyframes.map((kf) => ({
              ...kf,
              ...(kf.x !== undefined && dx !== 0 ? { x: Math.round((Number(kf.x) + dx) * 100) / 100 } : {}),
              ...(kf.y !== undefined && dy !== 0 ? { y: Math.round((Number(kf.y) + dy) * 100) / 100 } : {}),
            }));
          }
        }
        return next;
      })
    );
  };

  const handleAddPartToRig = () => {
    if (!activeRig || !addAssetId) return;
    const maxZ = childParts.reduce((m, c) => Math.max(m, getClipZIndex(c)), 20);
    const newId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newPart = {
      id: newId,
      assetId: addAssetId,
      parentId: selectedPart?.isRig ? selectedPart.id : activeRig.id,
      lane: 1,
      zIndex: maxZ + 5,
      startTime: activeRig.startTime,
      endTime: activeRig.endTime,
      fitMode: Math.max(deckMap?.[addAssetId]?.canvas?.width || 0, deckMap?.[addAssetId]?.canvas?.height || 0) < 450 ? 'native' : 'contain',
      transitionIn: 'cut',
      transitionDuration: 0.1,
      fadeOutDuration: 0,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      keyframes: [],
    };
    onCommitClips?.((prev) => [...prev, newPart]);
    setSelectedPartId(newId);
    setNotice({ type: 'success', text: `パーツ「${deckMap?.[addAssetId]?.name || addAssetId}」を追加しました` });
  };

  const handleAddSubBone = () => {
    if (!activeRig) return;
    const parentBoneId = selectedPart?.isRig ? selectedPart.id : activeRig.id;
    const boneCount = childParts.filter((c) => c.isRig).length;
    const boneId = `bone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newBone = {
      id: boneId,
      isRig: true,
      rigName: `子ボーン ${boneCount + 1}`,
      parentId: parentBoneId,
      assetId: '',
      lane: 0,
      zIndex: 0,
      startTime: activeRig.startTime,
      endTime: activeRig.endTime,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      keyframes: [],
    };
    onCommitClips?.((prev) => [...prev, newBone]);
    setSelectedPartId(boneId);
    setNotice({ type: 'success', text: `子ボーン「${newBone.rigName}」を追加しました（下のパーツを親子付けできます）` });
  };

  const handleAutoSetupRigParts = () => {
    if (!activeRig || childParts.length === 0) return;
    let updatedCount = 0;
    onCommitClips?.((prev) =>
      prev.map((c) => {
        if (!subtreeIdSet.has(c.id) || c.isRig) return c;
        const name = String(deckMap?.[c.assetId]?.name || c.textStyle?.text || c.id).toLowerCase();
        const patch = {};
        if (/後ろ|back|rear|tail|ツイン|twin|ponytail|マント|cape/.test(name)) {
          patch.zIndex = 10;
          patch.parallaxDepth = -0.5;
          patch.anchorY = -35;
          patch.springFollow = normalizeSpringFollow({ enabled: true, intensity: 1.25, lagSec: 0.1, maxDeg: 20 });
        } else if (/体|body|服|cloth|neck|首/.test(name)) {
          patch.zIndex = 15;
          patch.parallaxDepth = -0.15;
        } else if (/顔|face|head|輪郭|skin|ベース|base/.test(name)) {
          patch.zIndex = 20;
          patch.parallaxDepth = 0;
        } else if (/チーク|頬|blush|cheek|赤み/.test(name)) {
          patch.zIndex = 25;
          patch.parallaxDepth = 0.15;
          patch.opacity = 0.65;
        } else if (/口|mouth|lip/.test(name)) {
          patch.zIndex = 30;
          patch.parallaxDepth = 0.2;
        } else if (/瞳|pupil|iris|黒目/.test(name)) {
          patch.zIndex = 38;
          patch.parallaxDepth = 0.25;
          patch.autoEyeSaccade = normalizeAutoEyeSaccade({ enabled: true, rangeX: 10, rangeY: 5, intervalSec: 2.8 });
        } else if (/目|eye/.test(name)) {
          patch.zIndex = 35;
          patch.parallaxDepth = 0.22;
        } else if (/眉|brow/.test(name)) {
          patch.zIndex = 42;
          patch.parallaxDepth = 0.28;
        } else if (/前髪|bang|front|アホ毛|ahoge/.test(name)) {
          patch.zIndex = 50;
          patch.parallaxDepth = 0.42;
          patch.anchorY = -35;
          patch.springFollow = normalizeSpringFollow({ enabled: true, intensity: 0.9, lagSec: 0.08, maxDeg: 14 });
        } else if (/髪|hair|リボン|ribbon|耳|ear|飾|acc|帽|hat|眼鏡|glass/.test(name)) {
          patch.zIndex = 55;
          patch.parallaxDepth = 0.45;
          patch.anchorY = -30;
          patch.springFollow = normalizeSpringFollow({ enabled: true, intensity: 1.1, lagSec: 0.09, maxDeg: 18 });
        }
        if (Object.keys(patch).length > 0) {
          updatedCount += 1;
          return { ...c, ...patch };
        }
        return c;
      })
    );
    setNotice({
      type: 'success',
      text:
        updatedCount > 0
          ? `名前から自動セットアップ完了（${updatedCount}パーツのZ順・2.5D視差・揺れ物理を最適化）`
          : '一致するパーツ名（顔/目/口/前髪/後ろ髪/リボン等）が見つかりませんでした',
    });
  };

  // v6.14.0: Compute accumulated parent world transform for hit-testing & accurate dragging
  const computeNodeWorldState = (node) => {
    const allNodes = activeRig ? [activeRig, ...childParts] : [];
    const byId = new Map();
    allNodes.forEach((n) => byId.set(n.id, n));
    const chain = [];
    const seen = new Set();
    let cur = node;
    while (cur && !seen.has(cur.id) && chain.length < 14) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
    let wx = STAGE_WIDTH / 2;
    let wy = STAGE_HEIGHT / 2;
    let accRot = 0;
    let accScaleX = 1;
    let accScaleY = 1;
    let parentRot = 0;
    let parentScaleX = 1;
    let parentScaleY = 1;
    for (let i = 0; i < chain.length; i++) {
      const n = chain[i];
      if (i === chain.length - 1) {
        parentRot = accRot;
        parentScaleX = accScaleX;
        parentScaleY = accScaleY;
      }
      const lx = Number(n.x) || 0;
      const ly = Number(n.y) || 0;
      const cos = Math.cos(accRot);
      const sin = Math.sin(accRot);
      const sx = lx * accScaleX;
      const sy = ly * accScaleY;
      wx += sx * cos - sy * sin;
      wy += sx * sin + sy * cos;
      accRot += ((Number(n.rotation) || 0) * Math.PI) / 180;
      const sc = Number(n.scale ?? 1) || 1;
      accScaleX *= sc * (Number(n.scaleX ?? 1) || 1) * (n.flipX ? -1 : 1);
      accScaleY *= sc * (Number(n.scaleY ?? 1) || 1) * (n.flipY ? -1 : 1);
    }
    return { wx, wy, accRot, accScaleX, accScaleY, parentRot, parentScaleX, parentScaleY };
  };

  const hitTestCanvasParts = (stageX, stageY) => {
    if (!activeRig || childParts.length === 0) return [];
    // Collect all visible image/text parts under (stageX, stageY) from highest Z-index (frontmost) to lowest
    const candidates = childParts
      .filter((c) => !c.isRig && !c.hidden && !lockedPartIds[c.id])
      .sort((a, b) => getClipZIndex(b) - getClipZIndex(a));

    const hits = [];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const asset = deckMap?.[c.assetId];
      if (!asset?.canvas && !c.textStyle && !c.shapeStyle) continue;
      const srcW = c.textStyle ? STAGE_WIDTH : c.shapeStyle ? Number(c.shapeStyle.width || STAGE_WIDTH) : asset.canvas.width;
      const srcH = c.textStyle ? 960 : c.shapeStyle ? Number(c.shapeStyle.height || STAGE_HEIGHT) : asset.canvas.height;
      const fm = c.fitMode || 'contain';
      const fsc = c.textStyle || c.shapeStyle || fm === 'native' || fm === 'none'
        ? 1
        : fm === 'cover'
        ? Math.max(STAGE_WIDTH / srcW, STAGE_HEIGHT / srcH)
        : Math.min((STAGE_WIDTH * 0.85) / srcW, (STAGE_HEIGHT * 0.85) / srcH);
      const st = computeNodeWorldState(c);
      const halfW = Math.max(24, (srcW * fsc * Math.abs(st.accScaleX)) / 2);
      const halfH = Math.max(24, (srcH * fsc * Math.abs(st.accScaleY)) / 2);
      const dx = stageX - st.wx;
      const dy = stageY - st.wy;
      const cos = Math.cos(-st.accRot);
      const sin = Math.sin(-st.accRot);
      const localX = dx * cos - dy * sin;
      const localY = dx * sin + dy * cos;
      if (Math.abs(localX) <= halfW && Math.abs(localY) <= halfH) {
        hits.push(c);
      }
    }
    return hits;
  };

  const handleCanvasPointerDown = (e) => {
    if (!activeRig || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = STAGE_WIDTH / Math.max(1, rect.width);
    const scaleY = STAGE_HEIGHT / Math.max(1, rect.height);
    const rawStageX = (e.clientX - rect.left) * scaleX;
    const rawStageY = (e.clientY - rect.top) * scaleY;
    const stageX = STAGE_WIDTH / 2 + (rawStageX - STAGE_WIDTH / 2) / previewZoom;
    const stageY = STAGE_HEIGHT / 2 + (rawStageY - STAGE_HEIGHT / 2) / previewZoom;

    let targetPart = selectedPart;
    let cycleHits = [];
    let selectedWasInHits = false;
    if (tapSelectMode) {
      const hits = hitTestCanvasParts(stageX, stageY);
      if (hits.length > 0) {
        cycleHits = hits;
        selectedWasInHits = Boolean(selectedPart && hits.some((h) => h.id === selectedPart.id));
        if (selectedWasInHits) {
          // Keep current selectedPart for immediate dragging; if released without dragging, cycle to next overlapping part
          targetPart = selectedPart;
        } else {
          targetPart = hits[0];
          if (hits[0].id !== selectedPart?.id) {
            setSelectedPartId(hits[0].id);
          }
        }
      }
    }
    if (!targetPart || lockedPartIds[targetPart.id]) return;

    const ws = computeNodeWorldState(targetPart);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      partId: targetPart.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      maxMovePx: 0,
      origX: Number(targetPart.x) || 0,
      origY: Number(targetPart.y) || 0,
      scaleX: scaleX / previewZoom,
      scaleY: scaleY / previewZoom,
      parentRot: ws.parentRot,
      parentScaleX: Math.abs(ws.parentScaleX) > 0.05 ? ws.parentScaleX : 1,
      parentScaleY: Math.abs(ws.parentScaleY) > 0.05 ? ws.parentScaleY : 1,
      cycleHits,
      selectedWasInHits,
    };
  };

  const handleCanvasPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const movePx = Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY);
    if (movePx > d.maxMovePx) d.maxMovePx = movePx;
    if (d.maxMovePx < 3) return;
    const worldDx = (e.clientX - d.startClientX) * d.scaleX;
    const worldDy = (e.clientY - d.startClientY) * d.scaleY;
    const cos = Math.cos(-d.parentRot);
    const sin = Math.sin(-d.parentRot);
    const rotDx = worldDx * cos - worldDy * sin;
    const rotDy = worldDx * sin + worldDy * cos;
    const dx = rotDx / d.parentScaleX;
    const dy = rotDy / d.parentScaleY;
    dragPendingRef.current = {
      partId: d.partId,
      x: Math.round(d.origX + dx),
      y: Math.round(d.origY + dy),
    };
    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        if (dragPendingRef.current) {
          setDragOverride(dragPendingRef.current);
        }
      });
    }
  };

  const handleCanvasPointerUp = () => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    const d = dragRef.current;
    const finalPos = dragPendingRef.current || dragOverride;
    dragRef.current = null;
    dragPendingRef.current = null;
    setDragOverride(null);
    if (!d) return;
    // v6.15.2: Overlap tap cycling — if user tapped same spot without dragging, cycle to the next underlying part
    if (d.maxMovePx <= 6 && d.selectedWasInHits && d.cycleHits && d.cycleHits.length >= 2) {
      const idx = d.cycleHits.findIndex((h) => h.id === d.partId);
      const nextPart = d.cycleHits[(idx + 1) % d.cycleHits.length];
      if (nextPart && nextPart.id !== d.partId) {
        setSelectedPartId(nextPart.id);
      }
      return;
    }
    if (finalPos && finalPos.partId === d.partId) {
      if (finalPos.x !== d.origX || finalPos.y !== d.origY) {
        updateClipById(d.partId, { x: finalPos.x, y: finalPos.y });
      }
    }
  };

  const togglePartLock = (partId) => {
    if (!partId) return;
    setLockedPartIds((prev) => ({ ...prev, [partId]: !prev[partId] }));
  };

  // v6.15.3: Hold-to-repeat D-pad nudge (local preview during hold, single commit on release)
  const stopNudgeHold = () => {
    if (nudgeTimerRef.current !== null) {
      clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
    if (nudgeIntervalRef.current !== null) {
      clearInterval(nudgeIntervalRef.current);
      nudgeIntervalRef.current = null;
    }
    const st = nudgeStateRef.current;
    nudgeStateRef.current = null;
    setDragOverride(null);
    if (st && (st.x !== st.origX || st.y !== st.origY)) {
      updateClipById(st.partId, { x: st.x, y: st.y });
    }
  };

  const startNudgeHold = (e, dx, dy) => {
    if (!selectedPart || lockedPartIds[selectedPart.id]) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stopNudgeHold();
    const origX = Math.round(Number(selectedPart.x) || 0);
    const origY = Math.round(Number(selectedPart.y) || 0);
    const st = { partId: selectedPart.id, origX, origY, x: origX + dx, y: origY + dy };
    nudgeStateRef.current = st;
    setDragOverride({ partId: st.partId, x: st.x, y: st.y });
    nudgeTimerRef.current = setTimeout(() => {
      nudgeTimerRef.current = null;
      nudgeIntervalRef.current = setInterval(() => {
        const cur = nudgeStateRef.current;
        if (!cur) return;
        cur.x += dx;
        cur.y += dy;
        setDragOverride({ partId: cur.partId, x: cur.x, y: cur.y });
      }, 70);
    }, 300);
  };

  const handleExportPack = async () => {
    if (!activeRig) return;
    try {
      const res = await onExportRigPackZip?.(activeRig.id);
      if (res?.ok) setNotice({ type: 'success', text: res.message });
      else if (res?.error) setNotice({ type: 'error', text: res.error });
    } catch (err) {
      setNotice({ type: 'error', text: `書き出しエラー: ${err.message}` });
    }
  };

  const handleImportPsdFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPsdBusy(true);
    setNotice({ type: 'info', text: `PSDを解析中 (${psdMaxDim}px)... しばらくお待ちください` });
    try {
      const res = await onImportPsdRig?.(file, { maxDim: psdMaxDim, foldersAsSubBones: psdFoldersAsBones });
      if (res?.ok) {
        if (res.rigId) setActiveRigId(res.rigId);
        setNotice({ type: 'success', text: res.message });
      } else if (res?.error) {
        setNotice({ type: 'error', text: res.error });
      }
    } catch (err) {
      setNotice({ type: 'error', text: `PSD読込エラー: ${err.message}` });
    } finally {
      setPsdBusy(false);
      e.target.value = '';
    }
  };

  const handleImportPackFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await onImportRigPackZip?.(file);
      if (res?.ok) {
        if (res.rigId) setActiveRigId(res.rigId);
        setNotice({ type: 'success', text: res.message });
      } else if (res?.error) {
        setNotice({ type: 'error', text: res.error });
      }
    } catch (err) {
      setNotice({ type: 'error', text: `読込エラー: ${err.message}` });
    } finally {
      e.target.value = '';
    }
  };

  return html`
    <div className="fixed inset-0 z-[100075] w-full max-w-full overflow-x-hidden bg-zinc-950/98 text-zinc-100 flex flex-col select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <!-- Top Header (v6.13.2: Mobile-safe 2-row layout with pinned Close button) -->
      <div className="px-3 py-2 bg-zinc-900/95 border-b border-zinc-800 shrink-0 w-full max-w-full overflow-x-hidden">
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="text-base shrink-0">🎭</span>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">リグ組立スタジオ（福笑い）</h2>
                <div className="text-[10px] text-zinc-400 truncate">
                  パーツをドラッグして顔を組み立て・Z順調整・キャラクターリグパック保存/読込
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <${DeleteModeSwitch} className="py-1.5" />
              <button
                type="button"
                disabled=${!canUndo}
                onClick=${() => onUndo?.()}
                title="元に戻す (Undo)"
                className=${`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${
                  canUndo
                    ? 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-zinc-100'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-600 opacity-50 cursor-not-allowed'
                }`}
              >
                ↩
              </button>
              <button
                type="button"
                disabled=${!canRedo}
                onClick=${() => onRedo?.()}
                title="やり直す (Redo)"
                className=${`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${
                  canRedo
                    ? 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-zinc-100'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-600 opacity-50 cursor-not-allowed'
                }`}
              >
                ↪
              </button>
              <button
                type="button"
                onClick=${onClose}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-xs font-bold text-white"
              >
                ✕ 閉じる
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full min-w-0">
            <div className="flex items-center rounded-lg bg-zinc-950 border border-fuchsia-600/70 overflow-hidden max-w-full">
              <select
                value=${psdMaxDim}
                onChange=${(e) => setPsdMaxDim(Number(e.target.value))}
                disabled=${psdBusy}
                title="PSDインポート時の最大解像度（スマホは1280px推奨）"
                className="px-1.5 py-1 bg-zinc-950 text-[10px] font-mono font-bold text-fuchsia-200 border-r border-fuchsia-800/70 cursor-pointer"
              >
                <option value=${1024}>1024px</option>
                <option value=${1280}>1280px</option>
                <option value=${1536}>1536px</option>
              </select>
              <button
                type="button"
                disabled=${psdBusy}
                onClick=${() => setPsdFoldersAsBones((v) => !v)}
                className=${`px-1.5 py-1 text-[9px] font-bold border-r border-fuchsia-800/70 ${
                  psdFoldersAsBones ? 'bg-fuchsia-950/90 text-fuchsia-200' : 'bg-zinc-950 text-zinc-500'
                }`}
                title="ON: PSDのフォルダ階層を自動で子ボーン（サブ階層リグ）に変換"
              >
                ${psdFoldersAsBones ? '📁→🦴' : '📁FLAT'}
              </button>
              <label
                className=${`px-2 py-1 text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                  psdBusy ? 'bg-fuchsia-950 text-fuchsia-400 opacity-60' : 'bg-fuchsia-900/80 hover:bg-fuchsia-800 text-fuchsia-100'
                }`}
                title="PSDファイルを直接読み込み、レイヤー座標・Z順・瞬き・口パク・2.5D視差を自動リグ化"
              >
                <span>📄</span>
                <span>${psdBusy ? 'PSD解析中...' : 'PSD読込'}</span>
                <input type="file" accept=".psd,image/vnd.adobe.photoshop" disabled=${psdBusy} onChange=${handleImportPsdFile} className="hidden" />
              </label>
            </div>

            <label className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-amber-600/60 text-[11px] font-bold text-amber-200 cursor-pointer flex items-center gap-1">
              <${Icons.FolderOpen} className="w-3.5 h-3.5" />
              <span>リグパック読込</span>
              <input type="file" accept=".zip,application/zip" onChange=${handleImportPackFile} className="hidden" />
            </label>

            <button
              type="button"
              onClick=${handleExportPack}
              disabled=${!activeRig}
              className="px-2 py-1 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-[11px] font-bold text-white flex items-center gap-1"
            >
              <${Icons.Download} className="w-3.5 h-3.5" />
              <span>リグパック保存</span>
            </button>

            <button
              type="button"
              onClick=${() => {
                if (!psdExportOpen && activeRig) {
                  setPsdExportMemo(String(activeRig.aiComment || ''));
                }
                setPsdExportOpen((v) => !v);
              }}
              disabled=${!activeRig || psdExportBusy}
              className=${`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 ${
                psdExportOpen
                  ? 'bg-fuchsia-700 border-fuchsia-400 text-white'
                  : 'bg-fuchsia-950/90 hover:bg-fuchsia-900 border-fuchsia-500/70 text-fuchsia-100'
              }`}
              title="選択中リグをレイヤー構造＋動きリファレンス＆AI引き継ぎメモ付きでPSD書き出し"
            >
              <span>📄</span>
              <span>${psdExportBusy ? 'PSD書出中...' : 'PSD書出'}</span>
            </button>
          </div>
        </div>
      </div>

      ${psdExportOpen && activeRig && html`
        <div className="px-3 py-2.5 bg-fuchsia-950/35 border-b border-fuchsia-700/60 space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-fuchsia-100">📄 リグをPSD書き出し（動きリファレンス＋AI引き継ぎメモ付き）</div>
            <button
              type="button"
              onClick=${() => setPsdExportOpen(false)}
              className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300"
            >
              閉じる
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <label className="flex items-center gap-1 text-zinc-200">
              <span>解像度:</span>
              <select
                value=${psdExportScale}
                disabled=${psdExportBusy}
                onChange=${(e) => setPsdExportScale(Number(e.target.value) === 1 ? 1 : 2)}
                className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] font-mono text-zinc-100"
              >
                <option value=${1}>720×1280（標準）</option>
                <option value=${2}>1440×2560（高画質2x）</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked=${psdExportMotionRef}
                disabled=${psdExportBusy}
                onChange=${(e) => setPsdExportMotionRef(e.target.checked)}
                className="accent-fuchsia-500"
              />
              <span>動きリファレンス＆AI引き継ぎメモを同梱</span>
            </label>
            <label className="flex items-center gap-1 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked=${psdExportSwaps}
                disabled=${psdExportBusy}
                onChange=${(e) => setPsdExportSwaps(e.target.checked)}
                className="accent-fuchsia-500"
              />
              <span>瞬き・口パク差分を非表示レイヤーで同梱</span>
            </label>
          </div>
          ${psdExportMotionRef && html`
            <div className="space-y-1">
              <div className="text-[10px] text-fuchsia-200/90">次のAIへの引き継ぎメモ（別プロジェクトへPSD読込時に自動復元され、軸・視差・ばね・関節カット・ポーズも引き継がれます）</div>
              <textarea
                rows="2"
                value=${psdExportMemo}
                disabled=${psdExportBusy}
                onInput=${(e) => setPsdExportMemo(e.target.value)}
                placeholder="例：サビで髪を大きく揺らす／笑顔ポーズを基準に腕を振る など"
                className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-fuchsia-700/60 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            </div>
          `}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled=${psdExportBusy}
              onClick=${async () => {
                if (!activeRig || psdExportBusy) return;
                setPsdExportBusy(true);
                setNotice({ type: 'info', text: 'リグをPSDに書き出し中...' });
                try {
                  const res = await onExportPsdRig?.(activeRig.id, {
                    scale: psdExportScale,
                    includeMotionRef: psdExportMotionRef,
                    includeSwapVariants: psdExportSwaps,
                    customMemo: psdExportMemo,
                  });
                  if (res?.ok) {
                    setNotice({ type: 'success', text: res.message });
                    setPsdExportOpen(false);
                  } else {
                    setNotice({ type: 'error', text: res?.error || 'PSD書き出しに失敗しました' });
                  }
                } catch (err) {
                  setNotice({ type: 'error', text: `PSD書き出しエラー: ${err.message}` });
                } finally {
                  setPsdExportBusy(false);
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1"
            >
              <${Icons.Download} className="w-3.5 h-3.5" />
              <span>${psdExportBusy ? 'PSD書き出し中...' : 'PSDを書き出す'}</span>
            </button>
          </div>
        </div>
      `}

      ${notice && html`
        <div
          className=${`px-3 py-1.5 border-b text-xs shrink-0 ${
            notice.type === 'error'
              ? 'bg-rose-950/90 border-rose-700 text-rose-200'
              : 'bg-emerald-950/90 border-emerald-700 text-emerald-200'
          }`}
        >
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
            <span>${notice.text}</span>
            <button onClick=${() => setNotice(null)} className="text-[10px] px-1.5 py-0.5 rounded bg-black/30">閉じる</button>
          </div>
        </div>
      `}

      ${previewOffscreen && !miniHidden && html`
        <div
          className="fixed right-2 z-[100080] rounded-lg overflow-hidden border border-cyan-500/70 bg-black shadow-lg shadow-black/60"
          style=${{ top: `${miniTop}px`, width: `${miniLarge ? 168 : 112}px` }}
        >
          <canvas
            ref=${miniCanvasRef}
            onClick=${scrollToPreview}
            title="タップで大きいプレビューへ戻る"
            style=${{ aspectRatio: `${STAGE_WIDTH} / ${STAGE_HEIGHT}` }}
            className="block w-full cursor-pointer"
          />
          ${selectedPart && html`
            <div data-no-i18n="1" className="px-1 py-0.5 text-[8px] font-mono text-cyan-200 bg-black/85 truncate">
              ${deckMap?.[selectedPart.assetId]?.name || selectedPart.rigName || selectedPart.id}
            </div>
          `}
          <div className="absolute top-0.5 right-0.5 flex gap-0.5">
            <button
              type="button"
              onClick=${() => setMiniLarge((v) => !v)}
              title="小窓の大きさを切り替え"
              className="w-6 h-6 rounded bg-black/75 border border-cyan-700/60 text-cyan-100 text-[11px] font-bold leading-none"
            >${miniLarge ? '−' : '+'}</button>
            <button
              type="button"
              onClick=${() => setMiniHidden(true)}
              title="小窓を閉じる（上へ戻ると再表示）"
              className="w-6 h-6 rounded bg-black/75 border border-zinc-600 text-zinc-200 text-[10px] leading-none"
            >✕</button>
          </div>
        </div>
      `}

      <!-- Main Body -->
      <div ref=${scrollBodyRef} className="flex-1 overflow-y-auto overflow-x-hidden p-2.5 sm:p-3 w-full max-w-full">
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-3">
          <!-- LEFT: Interactive Fukuwarai Canvas -->
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 sm:p-3 flex flex-col items-center gap-2.5 min-w-0 w-full">
            <div className="w-full flex flex-wrap items-center justify-between gap-1.5">
              <select
                value=${activeRig?.id || ''}
                onChange=${(e) => setActiveRigId(e.target.value)}
                className="flex-1 min-w-[140px] px-2 py-1 rounded bg-zinc-950 border border-cyan-700/60 text-xs font-bold text-cyan-200"
              >
                ${rigClips.length === 0 && html`<option value="">親リグがありません</option>`}
                ${rigClips.map((r) => html`<option key=${r.id} value=${r.id}>[RIG] ${r.rigName || r.id}</option>`)}
              </select>

              <button
                type="button"
                onClick=${() => setShowGuideGrid((v) => !v)}
                className=${`px-2 py-1 rounded text-[10px] font-bold border ${
                  showGuideGrid
                    ? 'bg-cyan-950/80 border-cyan-500/70 text-cyan-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
                title="中心線・グリッドガイドの表示切替"
              >
                ⊞ ガイド
              </button>

              <button
                type="button"
                onClick=${() => setShowSkeleton((v) => !v)}
                className=${`px-2 py-1 rounded text-[10px] font-bold border ${
                  showSkeleton
                    ? 'bg-amber-950/80 border-amber-500/70 text-amber-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
                title="親子ボーンのスケルトン線とジョイント点の表示切替"
              >
                🦴 ボーン
              </button>

              <button
                type="button"
                onClick=${() => setTapSelectMode((v) => !v)}
                className=${`px-2 py-1 rounded text-[10px] font-bold border ${
                  tapSelectMode
                    ? 'bg-emerald-950/80 border-emerald-500/70 text-emerald-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
                title="ON: キャンバス上のパーツを直接タップして選択＆ドラッグ移動"
              >
                👆 タップ選択
              </button>

              <button
                type="button"
                onClick=${() => setPreviewZoom((z) => (z === 1 ? 1.5 : z === 1.5 ? 2 : 1))}
                className=${`px-2 py-1 rounded text-[10px] font-mono font-bold border ${
                  previewZoom > 1
                    ? 'bg-fuchsia-950/80 border-fuchsia-500/70 text-fuchsia-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                }`}
                title="プレビュー拡大ズーム切替（1x / 1.5x / 2x）"
              >
                🔍 ${previewZoom}x
              </button>

              <button
                type="button"
                onClick=${() => setLightweightPreview((v) => !v)}
                className=${`px-2 py-1 rounded text-[10px] font-bold border ${
                  lightweightPreview
                    ? 'bg-amber-950/80 border-amber-500/70 text-amber-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
                title="ON: 組み立て専用に1/2解像度＋256px軽量サムネで高速描画"
              >
                ⚡ 軽量
              </button>

              <button
                type="button"
                onClick=${() => setShiftKeyframesOnMove((v) => !v)}
                className=${`px-2 py-1 rounded text-[10px] font-bold border ${
                  shiftKeyframesOnMove
                    ? 'bg-sky-950/80 border-sky-500/70 text-sky-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
                title="ON: キーフレーム付きパーツを動かした際、全キーフレームのX/Yも一緒にシフト"
              >
                🔑 KF追従
              </button>

              <button
                type="button"
                onClick=${() => setDimUnselected((v) => !v)}
                className=${`px-2 py-1 rounded text-[10px] font-bold border ${
                  dimUnselected
                    ? 'bg-violet-950/80 border-violet-400/80 text-violet-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
                title="ON: 選択中パーツ以外を半透明（25%）にして、重なった関節や奥のパーツを見やすくする"
              >
                👻 透過
              </button>

              <button
                type="button"
                onClick=${() => onCreateRigClip?.({ attachSelected: false })}
                className="px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-[11px] font-bold text-white"
              >
                + 新規親リグ作成
              </button>
            </div>

            <div ref=${previewBoxRef} style=${{ aspectRatio: `${STAGE_WIDTH} / ${STAGE_HEIGHT}` }} className="relative w-full max-w-[260px] rounded-lg overflow-hidden border border-zinc-700 bg-black touch-none scroll-mt-2">
              <canvas
                ref=${canvasRef}
                width=${previewW}
                height=${previewH}
                onPointerDown=${handleCanvasPointerDown}
                onPointerMove=${handleCanvasPointerMove}
                onPointerUp=${handleCanvasPointerUp}
                onPointerCancel=${handleCanvasPointerUp}
                className="w-full h-full object-contain block cursor-grab active:cursor-grabbing"
              />
              ${showGuideGrid && html`
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute left-1/2 top-0 bottom-0 w-px bg-cyan-400/35" />
                  <div className="absolute top-1/2 left-0 right-0 h-px bg-cyan-400/35" />
                  <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/10" />
                  <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/10" />
                  <div className="absolute top-1/3 left-0 right-0 h-px bg-white/10" />
                  <div className="absolute top-2/3 left-0 right-0 h-px bg-white/10" />
                </div>
              `}
              ${selectedPart && html`
                <div
                  onPointerDown=${(e) => e.stopPropagation()}
                  className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center gap-1 p-1 rounded bg-black/80 border border-cyan-500/50 text-[10px] font-mono text-cyan-200"
                >
                  <button
                    type="button"
                    disabled=${childParts.length <= 1}
                    onClick=${() => stepSelectedPart(-1)}
                    title="前のパーツを選択 (Shift+Tab)"
                    className="px-2 py-1 rounded bg-zinc-800/90 hover:bg-cyan-800 disabled:opacity-35 text-cyan-100 font-bold shrink-0"
                  >
                    ◀
                  </button>
                  <div className="flex-1 min-w-0 text-center leading-tight px-0.5 pointer-events-none">
                    <div className="truncate font-bold text-cyan-100">
                      ${lockedPartIds[selectedPart.id] ? '🔒 ' : ''}${selectedPartIndex >= 0 ? `${selectedPartIndex + 1}/${childParts.length} ` : ''}${deckMap?.[selectedPart.assetId]?.name || selectedPart.rigName || selectedPart.id}
                    </div>
                    <div className="text-[9px] text-cyan-300/90">
                      X:${Math.round((dragOverride?.partId === selectedPart.id ? dragOverride.x : selectedPart.x) || 0)} Y:${Math.round((dragOverride?.partId === selectedPart.id ? dragOverride.y : selectedPart.y) || 0)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled=${childParts.length <= 1}
                    onClick=${() => stepSelectedPart(1)}
                    title="次のパーツを選択 (Tab)"
                    className="px-2 py-1 rounded bg-zinc-800/90 hover:bg-cyan-800 disabled:opacity-35 text-cyan-100 font-bold shrink-0"
                  >
                    ▶
                  </button>
                </div>
              `}
            </div>

            <!-- Live Test Controls (Auto-Blink & Auto-LipSync) -->
            <div className="w-full p-2 rounded-lg bg-zinc-950 border border-zinc-800 space-y-1.5 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-zinc-300">瞬き・口パク 動作テスト</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick=${() => setTestAnimActive((v) => !v)}
                    className=${`px-2 py-0.5 rounded font-bold border ${
                      testAnimActive
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-200'
                    }`}
                  >
                    ${testAnimActive ? '■ 瞬き停止' : '👁 瞬きテスト'}
                  </button>
                  <button
                    type="button"
                    onClick=${() => setTestSwayActive((v) => !v)}
                    className=${`px-2 py-0.5 rounded font-bold border ${
                      testSwayActive
                        ? 'bg-cyan-600 border-cyan-400 text-white'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-200'
                    }`}
                    title="親リグを左右に揺らして2.5D立体視差＆揺れモノ物理をライブ確認"
                  >
                    ${testSwayActive ? '■ 首振り停止' : '🧊 首振り2.5D'}
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-rose-300 shrink-0">👄 口パク音圧:</span>
                <input
                  type="range"
                  min=${0}
                  max=${100}
                  value=${Math.round(testAudioLevel * 100)}
                  onChange=${(e) => setTestAudioLevel(Number(e.target.value) / 100)}
                  className="flex-1 accent-rose-500"
                />
                <span className="font-mono text-zinc-300 w-8 text-right">${Math.round(testAudioLevel * 100)}%</span>
              </div>
            </div>
          </div>

          <!-- RIGHT: Parts List & Relative Transform Controls -->
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 sm:p-3 space-y-3 min-w-0 w-full">
            ${!activeRig
              ? html`
                  <div className="p-6 text-center space-y-2 text-xs text-zinc-400">
                    <p>まだ親リグが作成されていません。</p>
                    <p>左上の「+ 新規親リグ作成」を押すか、「リグパック読込」からキャラクターを読み込んでください。</p>
                  </div>
                `
              : html`
                  <!-- Rig Name & Quick Actions (v6.13.2: Mobile-safe 2-row layout) -->
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-zinc-400 shrink-0">リグ名:</span>
                      <input
                        type="text"
                        value=${activeRig.rigName || ''}
                        onChange=${(e) => updateClipById(activeRig.id, { rigName: e.target.value })}
                        className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-white font-semibold"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick=${() => {
                        onSyncRigChildrenDuration?.(activeRig.id);
                        setNotice({ type: 'success', text: '全子パーツの尺を親リグに揃えました' });
                      }}
                      className="px-2 py-1 rounded bg-emerald-800 hover:bg-emerald-700 text-[10px] font-bold text-emerald-100 shrink-0"
                      title="全子パーツの開始/終了を親リグに一括同期"
                    >
                      📏 子パーツ尺を同期
                    </button>
                    <button
                      type="button"
                      onClick=${() => {
                        const newId = onDuplicateRigSet?.(activeRig.id);
                        if (newId) {
                          setActiveRigId(newId);
                          setNotice({ type: 'success', text: 'リグ一式を丸ごと複製しました' });
                        }
                      }}
                      className="px-2 py-1 rounded bg-indigo-800 hover:bg-indigo-700 text-[10px] font-bold text-indigo-100 shrink-0"
                      title="親リグと配下の全子パーツ・表情プリセットを丸ごと複製"
                    >
                      🎭 リグ一式複製
                    </button>
                    <button
                      type="button"
                      onClick=${handleAutoSetupRigParts}
                      disabled=${childParts.length === 0}
                      className="px-2 py-1 rounded bg-amber-700 hover:bg-amber-600 disabled:opacity-40 text-[10px] font-bold text-white shrink-0"
                      title="パーツ名（顔・目・口・前髪・後ろ髪・リボン等）からZ順・2.5D視差・揺れ物理を自動設定"
                    >
                      ⚡ 自動セットアップ
                    </button>
                    <button
                      type="button"
                      onClick=${() => {
                        const isOn = Number(activeRig.audioReactive?.zoom || 0) > 0.05;
                        updateClipById(activeRig.id, {
                          audioReactive: isOn
                            ? { ...(activeRig.audioReactive || {}), zoom: 0, shake: 0 }
                            : { ...(activeRig.audioReactive || {}), zoom: 0.28, shake: 0.1 },
                        });
                        setNotice({
                          type: 'success',
                          text: isOn ? '親リグの音圧バウンス連動をOFFにしました' : '親リグの音圧バウンス連動をONにしました',
                        });
                      }}
                      className=${`px-2 py-1 rounded text-[10px] font-bold shrink-0 border ${
                        Number(activeRig.audioReactive?.zoom || 0) > 0.05
                          ? 'bg-rose-600 border-rose-400 text-white'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                      }`}
                      title="親リグ全体を楽曲の音圧に合わせてバウンス連動"
                    >
                      🎵 音圧バウンス
                    </button>
                    </div>
                  </div>

                  <!-- v6.13.0: Root Rig Overall Scale & Auto-Fit Controls -->
                  <div className="p-2 rounded-lg bg-zinc-950 border border-cyan-800/60 space-y-1.5 text-[10px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-bold text-cyan-200">
                        📐 リグ全体の大きさ調整 (${Math.round((activeRig.scale ?? 1) * 100)}%)
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick=${() => {
                            onAutoFitRigScale?.(activeRig.id);
                            setNotice({ type: 'success', text: 'リグ全体を画面内へ自動フィットしました' });
                          }}
                          className="px-2 py-0.5 rounded bg-cyan-700 hover:bg-cyan-600 text-white font-bold"
                          title="見切れ防止：全パーツが画面内に収まる拡大率＆位置へ自動調整"
                        >
                          📐 画面自動フィット
                        </button>
                        <button
                          type="button"
                          onClick=${() => {
                            onSetRigChildrenNativeFit?.(activeRig.id, 'native');
                            setNotice({ type: 'success', text: '配下の全画像パーツを原寸(native)描画へ切り替えました' });
                          }}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-cyan-700/60 text-cyan-200 font-bold"
                          title="小さいパーツの強制拡大を解除して元ピクセルサイズ(native)で描画"
                        >
                          🧩 全パーツ原寸化
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <div className="flex justify-between text-zinc-400">
                          <span>全体拡大率</span>
                          <span className="font-mono text-cyan-300">${Math.round((activeRig.scale ?? 1) * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min=${20}
                          max=${200}
                          value=${Math.round((activeRig.scale ?? 1) * 100)}
                          onChange=${(e) => updateClipById(activeRig.id, { scale: Number(e.target.value) / 100 })}
                          className="w-full accent-cyan-400"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <div className="flex justify-between text-zinc-400">
                          <span>全体 Y 位置</span>
                          <span className="font-mono text-cyan-300">${Math.round(activeRig.y || 0)}</span>
                        </div>
                        <input
                          type="range"
                          min=${-450}
                          max=${450}
                          value=${Math.round(activeRig.y || 0)}
                          onChange=${(e) => updateClipById(activeRig.id, { y: Number(e.target.value) })}
                          className="w-full accent-cyan-400"
                        />
                      </label>
                    </div>
                  </div>

                  <!-- Add Part from Deck -->
                  <div className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 space-y-1.5">
                    <div className="text-[10px] font-bold text-cyan-300">デッキから顔パーツを追加</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value=${addAssetId}
                        onChange=${(e) => setAddAssetId(e.target.value)}
                        className="flex-1 min-w-[140px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-100"
                      >
                        ${imageDeck.length === 0 && html`<option value="">画像素材がありません</option>`}
                        ${imageDeck.map((d) => html`<option key=${d.id} value=${d.id}>${d.name}</option>`)}
                      </select>
                      <button
                        type="button"
                        onClick=${handleAddPartToRig}
                        disabled=${!addAssetId}
                        className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-[11px] font-bold text-white shrink-0"
                      >
                        + パーツ追加
                      </button>
                      <button
                        type="button"
                        onClick=${handleAddSubBone}
                        className="px-2 py-1 rounded bg-cyan-800 hover:bg-cyan-700 text-[11px] font-bold text-cyan-100 shrink-0"
                        title="頭・腕などの階層制御用サブボーン（子リグ）を追加"
                      >
                        + 子ボーン
                      </button>
                    </div>

                    <!-- v6.7.0: 1-Tap Emotion Stamp Child Parts -->
                    <div className="pt-1.5 border-t border-zinc-800/80 flex flex-wrap items-center gap-1">
                      <span className="text-[9px] text-amber-300 font-bold mr-0.5">✨ 感情スタンプ:</span>
                      ${[
                        ['💢', '#ef4444', 120, -180],
                        ['💧', '#38bdf8', 130, -140],
                        ['💖', '#f472b6', 125, -175],
                        ['✨', '#facc15', -130, -170],
                        ['🎵', '#a78bfa', 135, -165],
                        ['❗', '#fb7185', 115, -190],
                      ].map(([emoji, col, ox, oy]) => html`
                        <button
                          key=${emoji}
                          type="button"
                          onClick=${() => {
                            if (!activeRig) return;
                            const maxZ = childParts.reduce((m, c) => Math.max(m, getClipZIndex(c)), 40);
                            const newId = `emo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
                            const emoPart = {
                              id: newId,
                              assetId: '',
                              parentId: activeRig.id,
                              lane: 3,
                              zIndex: maxZ + 10,
                              startTime: activeRig.startTime,
                              endTime: activeRig.endTime,
                              textStyle: {
                                text: emoji,
                                fontSize: 88,
                                fontFamily: 'sans',
                                style: 'shadow',
                                color: col,
                                accentColor: '#000000',
                              },
                              textAnim: 'bounce',
                              animSpeed: 1.0,
                              x: ox,
                              y: oy,
                              scale: 1,
                              rotation: 0,
                              opacity: 1,
                              parallaxDepth: 0.45,
                              springFollow: { enabled: true, intensity: 1.2, lagSec: 0.09, maxDeg: 20 },
                              keyframes: [],
                            };
                            onCommitClips?.((prev) => [...prev, emoPart]);
                            setSelectedPartId(newId);
                            setNotice({ type: 'success', text: `感情スタンプ「${emoji}」を親リグへ追加しました` });
                          }}
                          className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-amber-950/70 border border-zinc-700 hover:border-amber-500 text-xs"
                          title=${`親リグ追従の感情スタンプ「${emoji}」を追加`}
                        >
                          ${emoji}
                        </button>
                      `)}
                    </div>
                  </div>

                  <!-- v6.3.0: Expression Presets (Save / Preview / Delete) -->
                  <div className="p-2 rounded-lg bg-zinc-950 border border-fuchsia-800/50 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-fuchsia-300">
                        😊 表情プリセット保存 (${(activeRig.expressions || []).length}件)
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value=${exprDraftName}
                        onChange=${(e) => setExprDraftName(e.target.value)}
                        placeholder="例: 笑顔 / 驚き / 通常"
                        className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled=${childParts.length === 0}
                        onClick=${() => {
                          const partsMap = {};
                          childParts.forEach((p) => {
                            if (!p.isRig && p.assetId) partsMap[p.id] = p.assetId;
                          });
                          const existing = Array.isArray(activeRig.expressions) ? activeRig.expressions : [];
                          const name = exprDraftName.trim() || `表情 ${existing.length + 1}`;
                          const nextExprs = [
                            ...existing,
                            { id: `expr-${Date.now().toString(36)}`, name, parts: partsMap },
                          ];
                          updateClipById(activeRig.id, { expressions: nextExprs });
                          setExprDraftName('');
                          setNotice({ type: 'success', text: `表情プリセット「${name}」を保存しました` });
                        }}
                        className="px-2 py-1 rounded bg-fuchsia-700 hover:bg-fuchsia-600 disabled:opacity-40 text-[10px] font-bold text-white shrink-0"
                      >
                        + 現在の顔を保存
                      </button>
                    </div>
                    ${Array.isArray(activeRig.expressions) && activeRig.expressions.length > 0 && html`
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        ${activeRig.expressions.map((ex, exIdx) => html`
                          <span
                            key=${ex.id || exIdx}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-fuchsia-950/70 border border-fuchsia-700/60 text-[10px] text-fuchsia-200"
                          >
                            <button
                              type="button"
                              onClick=${() => {
                                onCommitClips?.((prev) =>
                                  prev.map((c) => {
                                    if (subtreeIdSet.has(c.id) && !c.isRig && ex.parts?.[c.id]) {
                                      return { ...c, assetId: ex.parts[c.id] };
                                    }
                                    return c;
                                  })
                                );
                                setNotice({ type: 'success', text: `表情「${ex.name}」をプレビューに反映しました` });
                              }}
                              className="hover:text-white font-semibold"
                              title="クリックでこの表情をパーツの基本画像へ適用"
                            >
                              ${ex.name}
                            </button>
                            ${delModeOn && html`
                            <button
                              type="button"
                              onClick=${guardDelete(() => {
                                const nextExprs = activeRig.expressions.filter((_, i) => i !== exIdx);
                                updateClipById(activeRig.id, { expressions: nextExprs });
                              })}
                              data-del-guard="1"
                              className="text-rose-300 hover:text-white font-bold"
                            >
                              ×
                            </button>
                            `}
                          </span>
                        `)}
                      </div>
                    `}
                  </div>

                  <!-- v6.11.0: Bone Pose Presets (Save / Preview Apply / Delete) -->
                  <div className="p-2 rounded-lg bg-zinc-950 border border-emerald-800/50 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-emerald-300">
                        🕺 ポーズプリセット保存 (${(activeRig.poses || []).length}件)
                      </span>
                      <button
                        type="button"
                        onClick=${() => {
                          onCommitClips?.((prev) =>
                            prev.map((c) => {
                              if (c.id === activeRig.id) {
                                return { ...c, x: 0, y: 0, scale: 1, rotation: 0 };
                              }
                              if (subtreeIdSet.has(c.id) && c.isRig) {
                                return { ...c, rotation: 0, scale: 1 };
                              }
                              return c;
                            })
                          );
                          setNotice({ type: 'success', text: 'ルート＆全子ボーンの回転・拡大を初期姿勢へリセットしました' });
                        }}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] font-bold text-zinc-200"
                        title="ルートリグと全子ボーンの回転角度・拡大を0°/100%へリセット"
                      >
                        ↺ ボーン姿勢リセット
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value=${poseDraftName}
                        onChange=${(e) => setPoseDraftName(e.target.value)}
                        placeholder="例: 待機 / 首かしげ / ガッツ"
                        className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled=${childParts.length === 0}
                        onClick=${() => {
                          const trMap = {};
                          [activeRig, ...childParts].forEach((node) => {
                            trMap[node.id] = {
                              x: Math.round(Number(node.x) || 0),
                              y: Math.round(Number(node.y) || 0),
                              scale: Number(node.scale ?? 1) || 1,
                              rotation: Number(node.rotation) || 0,
                              // v8.4.0: しなるボーンの、いまの時刻の形も一緒に覚える
                              ...(getFlexConfig(node) ? { flex: evaluateFlexKeys(getFlexConfig(node), currentTime - node.startTime, applyEasing) } : {}),
                            };
                          });
                          const existing = Array.isArray(activeRig.poses) ? activeRig.poses : [];
                          const name = poseDraftName.trim() || `ポーズ ${existing.length + 1}`;
                          const nextPoses = [
                            ...existing,
                            { id: `pose-${Date.now().toString(36)}`, name, transforms: trMap },
                          ];
                          updateClipById(activeRig.id, { poses: nextPoses });
                          setPoseDraftName('');
                          setNotice({ type: 'success', text: `ポーズプリセット「${name}」を保存しました` });
                        }}
                        className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-[10px] font-bold text-white shrink-0"
                      >
                        + 現在のポーズを保存
                      </button>
                    </div>
                    ${Array.isArray(activeRig.poses) && activeRig.poses.length > 0 && html`
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        ${activeRig.poses.map((p, pIdx) => html`
                          <span
                            key=${p.id || pIdx}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/60 text-[10px] text-emerald-200"
                          >
                            <button
                              type="button"
                              onClick=${() => {
                                onCommitClips?.((prev) =>
                                  prev.map((c) => {
                                    if (subtreeIdSet.has(c.id) && p.transforms?.[c.id]) {
                                      const tr = p.transforms[c.id];
                                      return {
                                        ...c,
                                        x: tr.x,
                                        y: tr.y,
                                        scale: tr.scale,
                                        rotation: tr.rotation,
                                        ...(tr.flex && getFlexConfig(c)
                                          ? {
                                              flexBone: getFlexConfig(c).keys
                                                ? stampFlexKey(c.flexBone, Math.max(0, currentTime - c.startTime), tr.flex)
                                                : { ...getFlexConfig(c), bends: resampleFlexBends(tr.flex.bends, getFlexConfig(c).points.length - 1), stretch: tr.flex.stretch },
                                            }
                                          : {}),
                                      };
                                    }
                                    return c;
                                  })
                                );
                                setNotice({ type: 'success', text: `ポーズ「${p.name}」をプレビューに反映しました` });
                              }}
                              className="hover:text-white font-semibold"
                              title="クリックでこのポーズを全ボーン＆パーツへ適用"
                            >
                              ${p.name}
                            </button>
                            ${delModeOn && html`
                            <button
                              type="button"
                              onClick=${guardDelete(() => {
                                const nextPoses = activeRig.poses.filter((_, i) => i !== pIdx);
                                updateClipById(activeRig.id, { poses: nextPoses });
                              })}
                              data-del-guard="1"
                              className="text-rose-300 hover:text-white font-bold"
                            >
                              ×
                            </button>
                            `}
                          </span>
                        `)}
                      </div>
                    `}
                  </div>

                  <!-- Child Parts List -->
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold text-zinc-400">
                      リグ階層ツリー（ボーン＆パーツ / ${treeEntries.length}件）
                    </div>
                    <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                      ${treeEntries.length === 0 && html`
                        <div className="p-3 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-500 text-center">
                          上の「+ パーツ追加」または「+ 子ボーン」から構造を組み立ててください
                        </div>
                      `}
                      ${visibleTreeEntries.map(({ clip: part, depth, hasChildren }) => {
                        const isCollapsed = Boolean(collapsedBoneIds[part.id]);
                        const isSel = selectedPart?.id === part.id;
                        const label = part.isRig
                          ? part.rigName || part.id
                          : part.textStyle?.text
                          ? part.textStyle.text
                          : deckMap?.[part.assetId]?.name || part.id;
                        return html`
                          <div
                            key=${part.id}
                            onClick=${() => setSelectedPartId(part.id)}
                            style=${{ marginLeft: `${Math.min(depth, 5) * 14}px` }}
                            className=${`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer text-xs ${
                              isSel
                                ? 'bg-cyan-950/70 border-cyan-400 text-white'
                                : part.isRig
                                ? 'bg-cyan-950/25 border-cyan-800/60 text-cyan-100 hover:border-cyan-600'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              ${depth > 0 && html`<span className="text-cyan-400/80 font-mono text-[10px] shrink-0">↳</span>`}
                              ${hasChildren && html`
                                <button
                                  type="button"
                                  onClick=${(e) => {
                                    e.stopPropagation();
                                    setCollapsedBoneIds((prev) => ({ ...prev, [part.id]: !prev[part.id] }));
                                  }}
                                  className="px-1 rounded bg-zinc-800 hover:bg-zinc-700 text-cyan-300 font-mono text-[9px] shrink-0"
                                  title="配下を折りたたみ / 展開"
                                >
                                  ${isCollapsed ? '▸' : '▾'}
                                </button>
                              `}
                              ${part.isRig
                                ? html`<span className="px-1 py-0.5 rounded bg-cyan-800/80 text-cyan-100 font-bold text-[9px] shrink-0">🦴BONE</span>`
                                : html`<span className="px-1 py-0.5 rounded bg-zinc-800 text-amber-300 font-mono text-[9px] shrink-0">Z${getClipZIndex(part)}</span>`}
                              ${part.autoBlink?.enabled && html`<span className="text-[10px]">👁</span>`}
                              ${part.autoLipSync?.enabled && html`<span className="text-[10px]">👄</span>`}
                              ${part.springFollow?.enabled && html`<span className="text-[10px]">🎀</span>`}
                              <span className="truncate font-medium">${label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0" onClick=${(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick=${() => togglePartLock(part.id)}
                                className=${`px-1.5 py-0.5 rounded text-[10px] ${
                                  lockedPartIds[part.id]
                                    ? 'bg-amber-900/80 text-amber-200 border border-amber-500/60'
                                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400'
                                }`}
                                title="誤ドラッグ防止ロックを切替（ロック中はタップ選択・移動をブロック）"
                              >
                                ${lockedPartIds[part.id] ? '🔒' : '🔓'}
                              </button>
                              <button
                                type="button"
                                onClick=${() => updateClipById(part.id, { hidden: !part.hidden })}
                                className=${`px-1.5 py-0.5 rounded text-[10px] ${
                                  part.hidden ? 'bg-zinc-900 text-zinc-500 line-through' : 'bg-zinc-800 hover:bg-zinc-700 text-cyan-200'
                                }`}
                                title="表示 / 非表示を切替"
                              >
                                ${part.hidden ? '🙈' : '👁'}
                              </button>
                              <button
                                type="button"
                                onClick=${() => updateClipById(part.id, { zIndex: getClipZIndex(part) + 5 })}
                                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                                title="手前へ (Z+5)"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                onClick=${() => updateClipById(part.id, { zIndex: getClipZIndex(part) - 5 })}
                                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]"
                                title="奥へ (Z-5)"
                              >
                                ▼
                              </button>
                              ${delModeOn && html`
                              <button
                                type="button"
                                onClick=${guardDelete(() => onCommitClips?.((prev) => prev.filter((c) => c.id !== part.id)))}
                                data-del-guard="1"
                                className="px-1.5 py-0.5 rounded bg-rose-950/70 hover:bg-rose-800 text-rose-300 text-[10px]"
                                title="パーツを削除"
                              >
                                ×
                              </button>
                              `}
                            </div>
                          </div>
                        `;
                      })}
                    </div>
                  </div>

                  <!-- Selected Part Relative Controls -->
                  ${selectedPart && html`
                    <div className="p-2.5 rounded-lg bg-zinc-950 border border-cyan-800/50 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-cyan-200 truncate">
                          選択中パーツ: ${deckMap?.[selectedPart.assetId]?.name || selectedPart.id}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick=${() => togglePartLock(selectedPart.id)}
                            className=${`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              lockedPartIds[selectedPart.id]
                                ? 'bg-amber-900/80 border-amber-500/70 text-amber-200'
                                : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300'
                            }`}
                            title="ロック中はキャンバスでの誤タップ選択・ドラッグ移動を防止"
                          >
                            ${lockedPartIds[selectedPart.id] ? '🔒 ロック中' : '🔓 ロック'}
                          </button>
                          <button
                            type="button"
                            onClick=${() => {
                              const mirrorId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                              const mirrored = {
                                ...selectedPart,
                                id: mirrorId,
                                x: -Math.round(Number(selectedPart.x) || 0),
                                rotation: -(Number(selectedPart.rotation) || 0),
                                anchorX: -(Number(selectedPart.anchorX) || 0),
                                flipX: !Boolean(selectedPart.flipX),
                                keyframes: [],
                              };
                              onCommitClips?.((prev) => [...prev, mirrored]);
                              setSelectedPartId(mirrorId);
                              setNotice({ type: 'success', text: '左右対称にミラー複製しました' });
                            }}
                            className="px-1.5 py-0.5 rounded bg-indigo-800 hover:bg-indigo-700 text-[10px] font-bold text-indigo-100"
                            title="X位置・回転・ピボットX・左右反転を対称にして複製"
                          >
                            ↔ ミラー複製
                          </button>
                          <button
                            type="button"
                            onClick=${() => updateClipById(selectedPart.id, { x: 0, y: 0, scale: 1, rotation: 0, anchorX: 0, anchorY: 0 })}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300"
                          >
                            リセット
                          </button>
                        </div>
                      </div>

                      <!-- v6.10.0: Parent Bone Reparenting Dropdown (with cycle prevention) -->
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <span className="text-cyan-300 font-bold shrink-0">親ボーン:</span>
                        <select
                          value=${selectedPart.parentId || activeRig.id}
                          onChange=${(e) => updateClipById(selectedPart.id, { parentId: e.target.value })}
                          className="flex-1 px-1.5 py-0.5 rounded bg-zinc-900 border border-cyan-800/70 text-cyan-100"
                        >
                          <option value=${activeRig.id}>[ROOT] ${activeRig.rigName || activeRig.id}</option>
                          ${(() => {
                            const forbidden = getNodeDescendantSet(selectedPart.id);
                            return treeEntries
                              .filter(({ clip: c }) => !forbidden.has(c.id))
                              .map(({ clip: c, depth }) => {
                                const prefix = '　'.repeat(Math.min(depth, 4));
                                const tag = c.isRig ? '🦴' : '🧩';
                                const nm = c.isRig ? c.rigName || c.id : deckMap?.[c.assetId]?.name || c.id;
                                return html`<option key=${c.id} value=${c.id}>${prefix}${tag} ${nm}</option>`;
                              });
                          })()}
                        </select>
                      </div>

                      ${selectedPart.isRig
                        ? html`
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className="text-zinc-400 shrink-0">ボーン名:</span>
                              <input
                                type="text"
                                value=${selectedPart.rigName || ''}
                                onChange=${(e) => updateClipById(selectedPart.id, { rigName: e.target.value })}
                                className="flex-1 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-white"
                              />
                            </div>
                          `
                        : !selectedPart.textStyle && html`
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className="text-zinc-400 shrink-0">表示画像:</span>
                              <select
                                value=${selectedPart.assetId || ''}
                                onChange=${(e) => updateClipById(selectedPart.id, { assetId: e.target.value })}
                                className="flex-1 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-100"
                              >
                                ${imageDeck.map((d) => html`<option key=${d.id} value=${d.id}>${d.name}</option>`)}
                              </select>
                            </div>
                          `}

                      <!-- v6.7.0: Precision Position Nudge D-Pad -->
                      <div className="flex flex-wrap items-center justify-between gap-1.5 p-1.5 rounded bg-zinc-900/80 border border-zinc-800 text-[10px]">
                        <div className="flex items-center gap-1">
                          <span className="text-zinc-400">微調整:</span>
                          <button
                            type="button"
                            onClick=${() => setNudgeStep((s) => (s === 2 ? 10 : 2))}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 font-mono text-cyan-300"
                          >
                            ±${nudgeStep}px
                          </button>
                        </div>
                        <div className="flex items-center gap-1 touch-none select-none">
                          <button
                            type="button"
                            disabled=${Boolean(lockedPartIds[selectedPart.id])}
                            onPointerDown=${(e) => startNudgeHold(e, -nudgeStep, 0)}
                            onPointerUp=${stopNudgeHold}
                            onPointerCancel=${stopNudgeHold}
                            title="左へ微調整（長押しで連続移動）"
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-cyan-800 active:bg-cyan-700 disabled:opacity-35 text-zinc-100 font-bold"
                          >
                            ◀
                          </button>
                          <button
                            type="button"
                            disabled=${Boolean(lockedPartIds[selectedPart.id])}
                            onPointerDown=${(e) => startNudgeHold(e, 0, -nudgeStep)}
                            onPointerUp=${stopNudgeHold}
                            onPointerCancel=${stopNudgeHold}
                            title="上へ微調整（長押しで連続移動）"
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-cyan-800 active:bg-cyan-700 disabled:opacity-35 text-zinc-100 font-bold"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            disabled=${Boolean(lockedPartIds[selectedPart.id])}
                            onPointerDown=${(e) => startNudgeHold(e, 0, nudgeStep)}
                            onPointerUp=${stopNudgeHold}
                            onPointerCancel=${stopNudgeHold}
                            title="下へ微調整（長押しで連続移動）"
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-cyan-800 active:bg-cyan-700 disabled:opacity-35 text-zinc-100 font-bold"
                          >
                            ▼
                          </button>
                          <button
                            type="button"
                            disabled=${Boolean(lockedPartIds[selectedPart.id])}
                            onPointerDown=${(e) => startNudgeHold(e, nudgeStep, 0)}
                            onPointerUp=${stopNudgeHold}
                            onPointerCancel=${stopNudgeHold}
                            title="右へ微調整（長押しで連続移動）"
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-cyan-800 active:bg-cyan-700 disabled:opacity-35 text-zinc-100 font-bold"
                          >
                            ▶
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>相対 X</span>
                            <span className="font-mono text-cyan-300">${Math.round(selectedPart.x || 0)}</span>
                          </div>
                          <input
                            type="range"
                            min=${-360}
                            max=${360}
                            value=${Math.round(selectedPart.x || 0)}
                            onChange=${(e) => updateClipById(selectedPart.id, { x: Number(e.target.value) })}
                            className="w-full accent-cyan-500"
                          />
                        </label>

                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>相対 Y</span>
                            <span className="font-mono text-cyan-300">${Math.round(selectedPart.y || 0)}</span>
                          </div>
                          <input
                            type="range"
                            min=${-640}
                            max=${640}
                            value=${Math.round(selectedPart.y || 0)}
                            onChange=${(e) => updateClipById(selectedPart.id, { y: Number(e.target.value) })}
                            className="w-full accent-cyan-500"
                          />
                        </label>

                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>拡大率</span>
                            <span className="font-mono text-cyan-300">${Math.round((selectedPart.scale ?? 1) * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min=${10}
                            max=${300}
                            value=${Math.round((selectedPart.scale ?? 1) * 100)}
                            onChange=${(e) => updateClipById(selectedPart.id, { scale: Number(e.target.value) / 100 })}
                            className="w-full accent-cyan-500"
                          />
                        </label>

                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>回転</span>
                            <span className="font-mono text-cyan-300">${Math.round(selectedPart.rotation || 0)}°</span>
                          </div>
                          <input
                            type="range"
                            min=${-180}
                            max=${180}
                            value=${Math.round(selectedPart.rotation || 0)}
                            onChange=${(e) => updateClipById(selectedPart.id, { rotation: Number(e.target.value) })}
                            className="w-full accent-cyan-500"
                          />
                        </label>

                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>回転軸 X (ピボット)</span>
                            <span className="font-mono text-amber-300">${Math.round(selectedPart.anchorX || 0)}%</span>
                          </div>
                          <input
                            type="range"
                            min=${-50}
                            max=${50}
                            value=${Math.round(selectedPart.anchorX || 0)}
                            onChange=${(e) => updateClipById(selectedPart.id, { anchorX: Number(e.target.value) })}
                            className="w-full accent-amber-400"
                          />
                        </label>

                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>回転軸 Y (ピボット)</span>
                            <span className="font-mono text-amber-300">${Math.round(selectedPart.anchorY || 0)}%</span>
                          </div>
                          <input
                            type="range"
                            min=${-50}
                            max=${50}
                            value=${Math.round(selectedPart.anchorY || 0)}
                            onChange=${(e) => updateClipById(selectedPart.id, { anchorY: Number(e.target.value) })}
                            className="w-full accent-amber-400"
                          />
                        </label>

                        <label className="space-y-0.5 col-span-2">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>🧊 2.5D 立体視差 (奥 -1.0 〜 手前 +1.0)</span>
                            <span className="font-mono text-cyan-300">
                              ${(Number(selectedPart.parallaxDepth) || 0) >= 0 ? '+' : ''}${(Number(selectedPart.parallaxDepth) || 0).toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min=${-100}
                            max=${100}
                            value=${Math.round((Number(selectedPart.parallaxDepth) || 0) * 100)}
                            onChange=${(e) => updateClipById(selectedPart.id, { parallaxDepth: Number(e.target.value) / 100 })}
                            className="w-full accent-cyan-400"
                          />
                        </label>

                        <label className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>不透明度</span>
                            <span className="font-mono text-sky-300">${Math.round((selectedPart.opacity ?? 1) * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min=${0}
                            max=${100}
                            value=${Math.round((selectedPart.opacity ?? 1) * 100)}
                            onChange=${(e) => updateClipById(selectedPart.id, { opacity: Number(e.target.value) / 100 })}
                            className="w-full accent-sky-400"
                          />
                        </label>

                        <div className="flex items-end gap-1">
                          <button
                            type="button"
                            onClick=${() => updateClipById(selectedPart.id, { flipX: !selectedPart.flipX })}
                            className=${`flex-1 py-1 px-1.5 rounded text-[10px] font-bold border ${
                              selectedPart.flipX
                                ? 'bg-cyan-700 border-cyan-400 text-white'
                                : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            ↔ 反転
                          </button>
                          ${!selectedPart.isRig && !selectedPart.textStyle && html`
                            <button
                              type="button"
                              onClick=${() =>
                                updateClipById(selectedPart.id, {
                                  fitMode: selectedPart.fitMode === 'native' ? 'contain' : 'native',
                                })
                              }
                              className=${`flex-1 py-1 px-1.5 rounded text-[10px] font-bold border ${
                                selectedPart.fitMode === 'native' || selectedPart.fitMode === 'none'
                                  ? 'bg-emerald-700 border-emerald-400 text-white'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                              }`}
                              title="原寸(native)と全体収め(contain)を切替"
                            >
                              ${selectedPart.fitMode === 'native' || selectedPart.fitMode === 'none' ? '原寸ON' : '原寸OFF'}
                            </button>
                          `}
                        </div>
                      </div>

                      <!-- Quick Blink / LipSync toggle for selected part -->
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-zinc-800 text-[10px]">
                        <div className="p-1.5 rounded bg-zinc-900 border border-zinc-800 space-y-1">
                          <label className="flex items-center justify-between font-bold text-sky-200 cursor-pointer">
                            <span>👁 自動瞬き</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedPart.autoBlink?.enabled)}
                              onChange=${(e) =>
                                updateClipById(selectedPart.id, {
                                  autoBlink: normalizeAutoBlink({
                                    ...(selectedPart.autoBlink || {}),
                                    enabled: e.target.checked,
                                    openId: selectedPart.autoBlink?.openId || selectedPart.assetId || '',
                                  }),
                                })
                              }
                              className="accent-sky-400"
                            />
                          </label>
                          ${selectedPart.autoBlink?.enabled && html`
                            <select
                              value=${selectedPart.autoBlink.closedId || ''}
                              onChange=${(e) =>
                                updateClipById(selectedPart.id, {
                                  autoBlink: normalizeAutoBlink({ ...selectedPart.autoBlink, closedId: e.target.value }),
                                })
                              }
                              className="w-full px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200"
                            >
                              <option value="">閉じ目を選択</option>
                              ${imageDeck.map((d) => html`<option key=${d.id} value=${d.id}>${d.name}</option>`)}
                            </select>
                          `}
                        </div>

                        <div className="p-1.5 rounded bg-zinc-900 border border-zinc-800 space-y-1">
                          <label className="flex items-center justify-between font-bold text-rose-200 cursor-pointer">
                            <span>👄 音圧口パク</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedPart.autoLipSync?.enabled)}
                              onChange=${(e) =>
                                updateClipById(selectedPart.id, {
                                  autoLipSync: normalizeAutoLipSync({
                                    ...(selectedPart.autoLipSync || {}),
                                    enabled: e.target.checked,
                                    closedId: selectedPart.autoLipSync?.closedId || selectedPart.assetId || '',
                                  }),
                                })
                              }
                              className="accent-rose-400"
                            />
                          </label>
                          ${selectedPart.autoLipSync?.enabled && html`
                            <select
                              value=${selectedPart.autoLipSync.openId || ''}
                              onChange=${(e) =>
                                updateClipById(selectedPart.id, {
                                  autoLipSync: normalizeAutoLipSync({ ...selectedPart.autoLipSync, openId: e.target.value }),
                                })
                              }
                              className="w-full px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200"
                            >
                              <option value="">開き口を選択</option>
                              ${imageDeck.map((d) => html`<option key=${d.id} value=${d.id}>${d.name}</option>`)}
                            </select>
                          `}
                        </div>

                        <div className="p-1.5 rounded bg-zinc-900 border border-zinc-800 space-y-1">
                          <label className="flex items-center justify-between font-bold text-amber-200 cursor-pointer">
                            <span>🎀 揺れモノ物理追従</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedPart.springFollow?.enabled)}
                              onChange=${(e) =>
                                updateClipById(selectedPart.id, {
                                  springFollow: normalizeSpringFollow({
                                    ...(selectedPart.springFollow || {}),
                                    enabled: e.target.checked,
                                  }),
                                })
                              }
                              className="accent-amber-400"
                            />
                          </label>
                        </div>

                        <div className="p-1.5 rounded bg-zinc-900 border border-zinc-800 space-y-1">
                          <label className="flex items-center justify-between font-bold text-teal-200 cursor-pointer">
                            <span>👀 瞳の自動視線</span>
                            <input
                              type="checkbox"
                              checked=${Boolean(selectedPart.autoEyeSaccade?.enabled)}
                              onChange=${(e) =>
                                updateClipById(selectedPart.id, {
                                  autoEyeSaccade: normalizeAutoEyeSaccade({
                                    ...(selectedPart.autoEyeSaccade || {}),
                                    enabled: e.target.checked,
                                  }),
                                })
                              }
                              className="accent-teal-400"
                            />
                          </label>
                        </div>

                        ${!selectedPart.isRig && !selectedPart.textStyle && !selectedPart.shapeStyle && html`
                          <div className="sm:col-span-2 p-1.5 rounded bg-zinc-900 border border-sky-900/60 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="flex items-center gap-1.5 font-bold text-sky-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked=${Boolean(selectedPart.castShadow)}
                                  onChange=${(e) => updateClipById(selectedPart.id, { castShadow: e.target.checked })}
                                  className="accent-sky-400"
                                />
                                <span>🌓 影を落とす</span>
                              </label>
                              <label className="flex items-center gap-1.5 font-bold text-emerald-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked=${selectedPart.receiveShadow !== false}
                                  onChange=${(e) => updateClipById(selectedPart.id, { receiveShadow: e.target.checked })}
                                  className="accent-emerald-400"
                                />
                                <span>🛡 影を受ける</span>
                              </label>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-zinc-400 shrink-0">🏷 影グループ:</span>
                              <input
                                type="text"
                                maxLength=${32}
                                value=${selectedPart.shadowGroup || ''}
                                onChange=${(e) => updateClipById(selectedPart.id, { shadowGroup: e.target.value })}
                                placeholder="例: hair / arm-L（同グループ間は影スキップ）"
                                className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-100 text-[10px]"
                              />
                              ${selectedPart.shadowGroup && html`
                                <button
                                  type="button"
                                  onClick=${() => updateClipById(selectedPart.id, { shadowGroup: '' })}
                                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[9px]"
                                >
                                  ×
                                </button>
                              `}
                            </div>
                          </div>
                        `}
                      </div>
                    </div>
                  `}
                `}
          </div>
        </div>
      </div>
    </div>
  `;
}
