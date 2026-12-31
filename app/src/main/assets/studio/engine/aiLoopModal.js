import React, { useState, useEffect, useMemo, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { ExportProgressBox, formatClock as fmtEtaClock } from './exportProgress.js?ver=8.4.2';
import { Icons } from './icons.js?ver=8.4.2';
import { computeExportPlan } from './exporter.js?ver=8.4.2';
import { parseAssetRequest, formatBytesMB } from './projectSplit.js?ver=8.4.2';

const html = htm.bind(React.createElement);

function formatClock(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function AiLoopModal({
  isOpen,
  onClose,
  audioData,
  clips,
  deck,
  deckMap,
  groupNames = {},
  sceneGroups = [],
  aiEditHistory = [],
  soloGroupIds = null,
  setSoloGroupIds,
  selectedClip,
  lockedLanes,
  currentTime,
  isPlaying,
  playbackRate,
  setPlaybackRate,
  onTogglePlay,
  onPlayFromTime,
  floatingPreviewOpen,
  setFloatingPreviewOpen,
  canUndo,
  onUndo,
  exportConfig,
  setExportConfig,
  exportRange,
  setExportRange,
  exportState,
  onExportVideo,
  onExportAnimatedImage,
  onCancelExport,
  onShareExport,
  onBuildAiPrompt,
  onCopyAiIntroSpec,
  onCopyAiBhsScenario,
  onDownloadAiSampleZip,
  onExportProjectJson,
  onSaveProjectZip,
  onApplyJsonText,
  onImportPackageFile,
  onOpenFullSpec,
  // v7.0.22: AIリクエストJSON（素材の差分パック／使用箇所動画）の計画と実行
  onPlanAssetRequest,
  onExecuteAssetRequest,
}) {
  const [jsonInput, setJsonInput] = useState('');
  // v7.0.22: AIリクエストの実行計画（読み込んだだけでは実行しない）
  const [assetRequestState, setAssetRequestState] = useState(null);
  const [onlyUnlockedInPrompt, setOnlyUnlockedInPrompt] = useState(true);
  const [modalNotice, setModalNotice] = useState(null);
  const [isDragOverPatch, setIsDragOverPatch] = useState(false);

  // v4.17.0: Simple Mode (beginner wizard + next-step popup) vs Advanced Mode (full classic view)
  const [uiMode, setUiMode] = useState(() => {
    try {
      const saved = localStorage.getItem('vermilion_studio_ailoop_ui_mode');
      return saved === 'advanced' ? 'advanced' : 'simple';
    } catch (_) {
      return 'simple';
    }
  });
  const [hasUsedAiLoop, setHasUsedAiLoop] = useState(() => {
    try {
      return localStorage.getItem('vermilion_studio_ailoop_started') === '1';
    } catch (_) {
      return false;
    }
  });
  const [simplePopup, setSimplePopup] = useState(null);

  const markAiLoopStarted = () => {
    setHasUsedAiLoop(true);
    try {
      localStorage.setItem('vermilion_studio_ailoop_started', '1');
    } catch (_) {}
  };

  const resetAiLoopFirstVisit = () => {
    setHasUsedAiLoop(false);
    try {
      localStorage.removeItem('vermilion_studio_ailoop_started');
    } catch (_) {}
  };

  // v4.19.0: Unified JSON command executor for Simple Mode & aiGuide.actions
  const runAiCommand = async (cmdObj) => {
    if (!cmdObj) return;
    const cmd = typeof cmdObj === 'string' ? cmdObj : (cmdObj.cmd || cmdObj.action || 'none');
    const p = (cmdObj && typeof cmdObj === 'object' && cmdObj.params && typeof cmdObj.params === 'object')
      ? cmdObj.params
      : {};

    if (cmd === 'exportAiVideo' || cmd === 'exportVideo') {
      markAiLoopStarted();
      setSimplePopup(null);
      if (!audioData) {
        setModalNotice({ type: 'error', text: '音源が読み込まれていないため動画を書き出せません。' });
        return;
      }
      if (exportState?.active) {
        setModalNotice({ type: 'info', text: '現在ほかの動画を書き出し中です。完了までお待ちください。' });
        return;
      }

      let overrideSolo = activeScopeGroupIds;
      const gSet = new Set();
      if (Array.isArray(p.groupIds)) {
        p.groupIds.forEach((id) => { if (id) gSet.add(String(id)); });
      }
      if (Array.isArray(p.sceneGroupIds)) {
        p.sceneGroupIds.forEach((sgId) => {
          const sg = (sceneGroups || []).find((s) => s.id === sgId);
          if (sg && Array.isArray(sg.groupIds)) sg.groupIds.forEach((id) => gSet.add(String(id)));
        });
      }
      if (gSet.size > 0) overrideSolo = Array.from(gSet);

      const hasRange = Number.isFinite(Number(p.startTime)) && Number.isFinite(Number(p.endTime)) && Number(p.endTime) > Number(p.startTime);
      if (hasRange) {
        setExportRange({
          enabled: true,
          start: Math.max(0, Number(p.startTime)),
          end: Math.min(maxDuration, Number(p.endTime)),
        });
      }

      onExportVideo?.({
        aiDebugMode: true,
        overrideStartTime: hasRange ? Math.max(0, Number(p.startTime)) : null,
        overrideEndTime: hasRange ? Math.min(maxDuration, Number(p.endTime)) : null,
        overrideSoloGroupIds: overrideSolo && overrideSolo.length > 0 ? overrideSolo : null,
        overrideAiDebugQuality: p.quality || null,
        overrideAiDebugFps: Number.isFinite(Number(p.fps)) ? Number(p.fps) : null,
        overrideAiTextOnly: typeof p.textOnly === 'boolean' ? p.textOnly : null,
        fileNameSuffix: activeScopeLabel ? activeScopeLabel.slice(0, 24) : '',
      });
      return;
    }

    if (cmd === 'exportFinalVideo') {
      markAiLoopStarted();
      setSimplePopup(null);
      if (!audioData || exportState?.active) return;
      onExportVideo?.({ aiDebugMode: false });
      return;
    }

    if (cmd === 'exportGif' || cmd === 'exportApng' || cmd === 'exportWebp' || cmd === 'exportAnimatedImage') {
      markAiLoopStarted();
      setSimplePopup(null);
      if (!audioData || exportState?.active) return;
      const fmt =
        cmd === 'exportApng'
          ? 'apng'
          : cmd === 'exportWebp'
          ? 'webp'
          : cmd === 'exportGif'
          ? 'gif'
          : String(p.format || exportConfig?.animFormat || 'gif').toLowerCase();
      const hasRange = Number.isFinite(Number(p.startTime)) && Number.isFinite(Number(p.endTime)) && Number(p.endTime) > Number(p.startTime);
      let overrideSolo = null;
      const gSet = new Set();
      if (Array.isArray(p.groupIds)) p.groupIds.forEach((id) => id && gSet.add(String(id)));
      if (Array.isArray(p.sceneGroupIds)) {
        p.sceneGroupIds.forEach((sid) => {
          const sg = (sceneGroups || []).find((s) => s.id === sid);
          if (sg && Array.isArray(sg.groupIds)) sg.groupIds.forEach((gid) => gSet.add(gid));
        });
      }
      if (gSet.size > 0) overrideSolo = Array.from(gSet);
      onExportAnimatedImage?.({
        format: fmt,
        overrideStartTime: hasRange ? Math.max(0, Number(p.startTime)) : null,
        overrideEndTime: hasRange ? Math.min(maxDuration, Number(p.endTime)) : null,
        overrideSoloGroupIds: overrideSolo,
        overrideResolution: p.resolution || null,
        overrideFps: Number.isFinite(Number(p.fps)) ? Number(p.fps) : null,
        overrideLoopCount: Number.isFinite(Number(p.loopCount)) ? Number(p.loopCount) : null,
        overrideTransparentBg: typeof p.transparentBg === 'boolean' ? p.transparentBg : null,
        overrideGifColors: Number.isFinite(Number(p.gifColors)) ? Number(p.gifColors) : null,
        overrideGifDither: typeof p.gifDither === 'boolean' ? p.gifDither : null,
        overrideWebpQuality: Number.isFinite(Number(p.webpQuality)) ? Number(p.webpQuality) : null,
      });
      return;
    }

    if (cmd === 'downloadSampleZip') {
      markAiLoopStarted();
      const res = await onDownloadAiSampleZip?.();
      if (res?.ok) {
        setModalNotice({ type: 'success', text: `AI用サンプルZIPを保存しました (${res.fileName || 'sample.zip'})` });
      }
      return;
    }

    if (cmd === 'saveProjectZip') {
      markAiLoopStarted();
      setSimplePopup(null);
      onSaveProjectZip?.();
      return;
    }

    if (cmd === 'copyPrompt') {
      markAiLoopStarted();
      setSimplePopup(null);
      await handleCopyPrompt();
      return;
    }

    if (cmd === 'playPreview') {
      setSimplePopup(null);
      setFloatingPreviewOpen?.(true);
      const t = Number.isFinite(Number(p.time)) ? Math.max(0, Number(p.time)) : rangeStart;
      onPlayFromTime?.(t);
      return;
    }

    if (cmd === 'setRange') {
      const enabled = p.enabled !== undefined ? Boolean(p.enabled) : true;
      const st = Number.isFinite(Number(p.startTime)) ? Math.max(0, Number(p.startTime)) : rangeStart;
      const en = Number.isFinite(Number(p.endTime)) ? Math.min(maxDuration, Number(p.endTime)) : rangeEnd;
      setExportRange({ enabled, start: st, end: Math.max(st + 0.1, en) });
      setModalNotice({ type: 'info', text: enabled ? `書き出し範囲を ${st.toFixed(1)}s〜${en.toFixed(1)}s に設定しました` : '書き出し範囲をフル尺に設定しました' });
      return;
    }

    if (cmd === 'setScope') {
      const gIds = Array.isArray(p.groupIds) ? p.groupIds.map(String) : [];
      if (gIds.length > 0) {
        setScopeMode('clipGroup');
        setSelectedClipGroupIds(gIds);
        setSoloGroupIds?.(gIds);
        setModalNotice({ type: 'info', text: `対象グループを ${gIds.length}件 に絞り込みました` });
      } else {
        setScopeMode('all');
        setSelectedClipGroupIds([]);
        setSoloGroupIds?.(null);
        setModalNotice({ type: 'info', text: '対象グループの絞り込みを解除しました' });
      }
    }
  };
  const lastExportUrlRef = useRef(exportState?.url || '');

  // v4.19.1: Detect mobile portrait viewport so Share Sheet is prioritized over <a download> on iPhone
  const [includeFullSpecInShare, setIncludeFullSpecInShare] = useState(true);
  const [isMobilePortrait, setIsMobilePortrait] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerHeight > window.innerWidth || window.innerWidth <= 640;
  });
  useEffect(() => {
    const onResize = () => {
      setIsMobilePortrait(window.innerHeight > window.innerWidth || window.innerWidth <= 640);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleChangeUiMode = (mode) => {
    setUiMode(mode);
    setSimplePopup(null);
    try {
      localStorage.setItem('vermilion_studio_ailoop_ui_mode', mode);
    } catch (_) {}
  };

  // Detect newly finished export in Simple Mode -> show celebratory "Next Step" popup
  useEffect(() => {
    const curUrl = exportState?.url || '';
    if (curUrl && curUrl !== lastExportUrlRef.current) {
      lastExportUrlRef.current = curUrl;
      if (isOpen && uiMode === 'simple' && !exportState?.active) {
        setSimplePopup({
          badge: '動画の書き出し完了！',
          title: 'AIに見せる確認用動画ができました',
          change: `${exportState.file?.name || 'vermilion_ai_sync.mp4'}${exportState.meta ? ` (${exportState.meta})` : ''}`,
          nextText: isMobilePortrait
            ? 'スマホ（iPhone等）では「シェア」からAIアプリへ送るか「ビデオを保存」するのが確実です（試験的にプロンプト＆対象範囲JSONも同時に送れます）。'
            : '下の「確認用動画を保存する」で保存してAIチャットに送ってください。AIから返ってきたJSONやZIPをこの画面に貼ると、次の手順が表示されます。',
          showDownload: true,
          aiActions: [
            { cmd: 'copyPrompt', label: '📋 一緒に送るプロンプトもコピー', params: {} },
            { cmd: 'downloadSampleZip', label: '⬇ AI用サンプルZIPも保存', params: {} },
          ],
        });
      }
    } else if (!curUrl) {
      lastExportUrlRef.current = '';
    }
  }, [exportState?.url, exportState?.active, exportState?.file, exportState?.meta, isOpen, uiMode]);

  // v4.14.0: Scope filter ('all' | 'clipGroup' | 'sceneGroup') & auto range sync
  const [scopeMode, setScopeMode] = useState('all');
  const [selectedClipGroupIds, setSelectedClipGroupIds] = useState([]);
  const [selectedSceneGroupIds, setSelectedSceneGroupIds] = useState([]);
  const [autoSyncRangeWithScope, setAutoSyncRangeWithScope] = useState(true);

  const availableClipGroups = useMemo(() => {
    const map = new Map();
    (clips || []).forEach((c) => {
      if (!c.groupId) return;
      if (!map.has(c.groupId)) {
        map.set(c.groupId, {
          id: c.groupId,
          name: groupNames?.[c.groupId] || c.groupId,
          count: 0,
          minStart: c.startTime,
          maxEnd: c.endTime,
        });
      }
      const g = map.get(c.groupId);
      g.count += 1;
      if (c.startTime < g.minStart) g.minStart = c.startTime;
      if (c.endTime > g.maxEnd) g.maxEnd = c.endTime;
    });
    return Array.from(map.values()).sort((a, b) => a.minStart - b.minStart);
  }, [clips, groupNames]);

  const availableSceneGroups = useMemo(() => {
    const grpMap = new Map(availableClipGroups.map((g) => [g.id, g]));
    return (sceneGroups || []).map((sg) => {
      const validIds = (sg.groupIds || []).filter((id) => grpMap.has(id));
      const matched = validIds.map((id) => grpMap.get(id));
      const count = matched.reduce((sum, g) => sum + g.count, 0);
      const minStart = matched.length > 0 ? Math.min(...matched.map((g) => g.minStart)) : 0;
      const maxEnd = matched.length > 0 ? Math.max(...matched.map((g) => g.maxEnd)) : 0;
      return {
        id: sg.id,
        name: sg.name || sg.id,
        groupIds: validIds,
        groupCount: validIds.length,
        count,
        minStart,
        maxEnd,
      };
    });
  }, [sceneGroups, availableClipGroups]);

  const activeScopeGroupIds = useMemo(() => {
    if (scopeMode === 'clipGroup') {
      const valid = selectedClipGroupIds.filter((id) => availableClipGroups.some((g) => g.id === id));
      return valid.length > 0 ? valid : null;
    }
    if (scopeMode === 'sceneGroup') {
      const ids = new Set();
      selectedSceneGroupIds.forEach((sgId) => {
        const sg = availableSceneGroups.find((s) => s.id === sgId);
        if (sg) sg.groupIds.forEach((gid) => ids.add(gid));
      });
      return ids.size > 0 ? Array.from(ids) : null;
    }
    return null;
  }, [scopeMode, selectedClipGroupIds, selectedSceneGroupIds, availableClipGroups, availableSceneGroups]);

  const activeScopeSpan = useMemo(() => {
    if (!activeScopeGroupIds || activeScopeGroupIds.length === 0) return null;
    const set = new Set(activeScopeGroupIds);
    const matched = (clips || []).filter((c) => c.groupId && set.has(c.groupId));
    if (matched.length === 0) return null;
    return {
      minStart: Math.max(0, Math.min(...matched.map((c) => c.startTime))),
      maxEnd: Math.max(...matched.map((c) => c.endTime)),
      clipCount: matched.length,
    };
  }, [activeScopeGroupIds, clips]);

  const activeScopeLabel = useMemo(() => {
    if (scopeMode === 'clipGroup' && activeScopeGroupIds?.length) {
      return activeScopeGroupIds.map((id) => groupNames?.[id] || id).join(' + ');
    }
    if (scopeMode === 'sceneGroup' && selectedSceneGroupIds.length > 0) {
      return selectedSceneGroupIds
        .map((id) => availableSceneGroups.find((s) => s.id === id)?.name || id)
        .join(' + ');
    }
    return '';
  }, [scopeMode, activeScopeGroupIds, selectedSceneGroupIds, groupNames, availableSceneGroups]);

  useEffect(() => {
    if (isOpen) {
      setModalNotice(null);
      const hasAnyLocked = Array.isArray(lockedLanes) && lockedLanes.some(Boolean);
      setOnlyUnlockedInPrompt(hasAnyLocked);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const maxDuration = Math.max(0.1, audioData?.duration || 1);
  const useSubRange = Boolean(exportRange?.enabled);
  const rangeStart = useSubRange ? Math.max(0, Math.min(maxDuration - 0.1, Number(exportRange.start) || 0)) : 0;
  const rangeEnd = useSubRange
    ? Math.max(rangeStart + 0.1, Math.min(maxDuration, Number(exportRange.end) || maxDuration))
    : maxDuration;
  const rangeDur = Math.max(0.1, rangeEnd - rangeStart);

  const aiQuality = exportConfig?.aiDebugQuality || 'high';
  const aiFps = Number(exportConfig?.aiDebugFps) || 12;
  const aiPlan = computeExportPlan({
    durationSec: rangeDur,
    aiDebugMode: true,
    aiDebugFps: aiFps,
    aiDebugQuality: aiQuality,
  });

  const activeScopeSet = activeScopeGroupIds ? new Set(activeScopeGroupIds) : null;
  const clipsInRangeCount = (clips || []).filter((c) => {
    if (activeScopeSet && !activeScopeSet.has(c.groupId)) return false;
    if (onlyUnlockedInPrompt && lockedLanes?.[c.lane]) return false;
    return c.endTime >= rangeStart - 0.5 && c.startTime <= rangeEnd + 0.5;
  }).length;

  const imageAssetCount = (deck || []).filter((d) => !d.isText && !d.textStyle).length;

  const applySpanToExportRange = (minStart, maxEnd) => {
    const s = Math.max(0, Number(minStart.toFixed(2)));
    const en = Math.min(maxDuration, Math.max(Number((s + 0.2).toFixed(2)), Number(maxEnd.toFixed(2))));
    setExportRange?.({ enabled: true, start: s, end: en });
  };

  const handleSelectClipGroup = (gid) => {
    if (!gid) {
      setSelectedClipGroupIds([]);
      return;
    }
    setSelectedClipGroupIds([gid]);
    if (autoSyncRangeWithScope) {
      const grp = availableClipGroups.find((g) => g.id === gid);
      if (grp) applySpanToExportRange(grp.minStart, grp.maxEnd);
    }
  };

  const handleToggleClipGroupChip = (gid) => {
    setSelectedClipGroupIds((prev) => {
      const exists = prev.includes(gid);
      const next = exists ? prev.filter((x) => x !== gid) : [...prev, gid];
      if (autoSyncRangeWithScope && next.length > 0) {
        const matched = availableClipGroups.filter((g) => next.includes(g.id));
        if (matched.length > 0) {
          applySpanToExportRange(
            Math.min(...matched.map((g) => g.minStart)),
            Math.max(...matched.map((g) => g.maxEnd))
          );
        }
      }
      return next;
    });
  };

  const handleSelectSceneGroup = (sgId) => {
    if (!sgId) {
      setSelectedSceneGroupIds([]);
      return;
    }
    setSelectedSceneGroupIds([sgId]);
    if (autoSyncRangeWithScope) {
      const sg = availableSceneGroups.find((s) => s.id === sgId);
      if (sg && sg.count > 0) applySpanToExportRange(sg.minStart, sg.maxEnd);
    }
  };

  const handleToggleSceneGroupChip = (sgId) => {
    setSelectedSceneGroupIds((prev) => {
      const exists = prev.includes(sgId);
      const next = exists ? prev.filter((x) => x !== sgId) : [...prev, sgId];
      if (autoSyncRangeWithScope && next.length > 0) {
        const matched = availableSceneGroups.filter((s) => next.includes(s.id) && s.count > 0);
        if (matched.length > 0) {
          applySpanToExportRange(
            Math.min(...matched.map((s) => s.minStart)),
            Math.max(...matched.map((s) => s.maxEnd))
          );
        }
      }
      return next;
    });
  };

  const syncUiWithExportRequest = (req) => {
    if (!req) return;
    if (Array.isArray(req.sceneGroupIds) && req.sceneGroupIds.length > 0) {
      setScopeMode('sceneGroup');
      setSelectedSceneGroupIds(req.sceneGroupIds);
    } else if (Array.isArray(req.groupIds) && req.groupIds.length > 0) {
      setScopeMode('clipGroup');
      setSelectedClipGroupIds(req.groupIds);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      const promptText = onBuildAiPrompt?.({
        rangeStart,
        rangeEnd,
        onlyUnlocked: onlyUnlockedInPrompt,
        soloGroupIds: activeScopeGroupIds,
        targetScopeLabel: activeScopeLabel,
        includeFullSpec: includeFullSpecInShare,
      });
      if (!promptText) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(promptText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = promptText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      const scopeMsg = activeScopeLabel ? `【${activeScopeLabel}】` : '';
      setModalNotice({
        type: 'success',
        text: `${scopeMsg}AI依頼プロンプト＋対象範囲定義（${clipsInRangeCount}件）をコピーしました。確認用動画と一緒にAIへ貼り付けてください。`,
      });

    } catch (err) {
      setModalNotice({ type: 'error', text: `コピー失敗: ${err.message}` });
    }
  };

  // v4.19.1: Experimental Web Share for Video + AI Prompt + Target Range JSON
  const handleShareVideoWithPrompt = async ({ mode = 'combined' } = {}) => {
    try {
      const promptText = onBuildAiPrompt?.({
        rangeStart,
        rangeEnd,
        onlyUnlocked: onlyUnlockedInPrompt,
        soloGroupIds: activeScopeGroupIds,
        targetScopeLabel: activeScopeLabel,
      });

      // Best-effort clipboard copy as a safety net in case iOS target app drops share text
      let copiedBackup = false;
      if (promptText && navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(promptText);
          copiedBackup = true;
        } catch (_) {}
      }

      if (!navigator.share) {
        setModalNotice({
          type: 'info',
          text: copiedBackup
            ? 'このブラウザはWeb Share非対応のため、依頼プロンプト＋対象範囲JSONをクリップボードにコピーしました。'
            : 'このブラウザはWeb Share APIに対応していません。',
        });
        return;
      }

      const title = 'VERMILION STUDIO AI確認依頼';

      const handoffName = includeFullSpecInShare
        ? 'vermilion_ai_handoff_spec_history.txt'
        : 'vermilion_ai_prompt_range.txt';
      const promptFile = promptText
        ? new File([promptText], handoffName, { type: 'text/plain;charset=utf-8' })
        : null;

      if (mode === 'promptOnly') {
        if (!promptText || !promptFile) {
          setModalNotice({ type: 'error', text: '共有するプロンプトの生成に失敗しました。' });
          return;
        }
        // v4.19.3: Prioritize .txt file share to avoid plain-text splitting/delimiter issues
        if (navigator.canShare && navigator.canShare({ files: [promptFile] })) {
          try {
            await navigator.share({ title, files: [promptFile] });
            setModalNotice({
              type: 'success',
              text: `依頼プロンプト＋対象範囲JSONをテキストファイル（.txt）としてシェアしました！${copiedBackup ? '（コピー保険済）' : ''}`,
            });
            return;
          } catch (err) {
            if (err?.name === 'AbortError') return;
          }
        }
        // Fallback to plain text share
        await navigator.share({ title, text: promptText });
        setModalNotice({
          type: 'success',
          text: '依頼プロンプト＋対象範囲JSONをテキストとしてシェアしました！',
        });
        return;
      }

      const vidFile = exportState?.file;
      if (!vidFile) {
        setModalNotice({ type: 'error', text: '先に確認用動画を書き出してください。' });
        return;
      }

      // Pattern 1 (v4.19.3): Prioritize 2-file share (video + .txt prompt/JSON) to avoid plain-text delimiter issues
      if (promptFile && navigator.canShare && navigator.canShare({ files: [vidFile, promptFile] })) {
        try {
          await navigator.share({ title, files: [vidFile, promptFile] });
          setModalNotice({
            type: 'success',
            text: `動画＋プロンプトJSON(.txt)を2ファイル同時シェアしました！${copiedBackup ? '（クリップボードにもコピー済み）' : ''}`,
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }

      // Pattern 2: Fallback to files + text together
      if (promptText && navigator.canShare && navigator.canShare({ files: [vidFile], text: promptText })) {
        try {
          await navigator.share({ title, text: promptText, files: [vidFile] });
          setModalNotice({
            type: 'success',
            text: `動画＋依頼プロンプト/対象範囲JSONを一括シェアしました！${copiedBackup ? '（念のためプロンプトはコピー済み）' : ''}`,
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }

      // Pattern 3: Fallback to video-only share (with prompt already copied to clipboard)
      if (navigator.canShare && navigator.canShare({ files: [vidFile] })) {
        try {
          await navigator.share({ title, files: [vidFile] });
          setModalNotice({
            type: 'success',
            text: copiedBackup
              ? '動画をシェアしました！OS制限のため依頼プロンプト＋対象範囲JSONはクリップボードへ自動コピー済みなので、そのまま貼り付けてください。'
              : '動画をシェアしました！',
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
          throw err;
        }
      }

      setModalNotice({
        type: 'info',
        text: 'このブラウザではファイル共有が制限されています。下の「直接保存」をお試しください。',
      });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setModalNotice({ type: 'error', text: `シェアエラー: ${err.message}` });
    }
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        setModalNotice({
          type: 'info',
          text: 'ブラウザの制限により自動貼付できません。下の入力欄を長押しして貼り付けてください。',
        });
        return;
      }
      const txt = await navigator.clipboard.readText();
      if (!txt || !txt.trim()) {
        setModalNotice({ type: 'info', text: 'クリップボードが空です。' });
        return;
      }
      setJsonInput(txt);
      setModalNotice({ type: 'info', text: `クリップボードから ${txt.length.toLocaleString()} 文字を読み込みました。「JSONの定義を即リロード適用」で反映できます。` });
    } catch (err) {
      setModalNotice({
        type: 'info',
        text: 'クリップボード読み取りが許可されませんでした。入力欄に直接ペーストしてください。',
      });
    }
  };

  // v7.0.22: AIリクエストJSON（vermilion-studio-asset-request）の検出。
  // 該当すれば計画を作って表示し、true を返す（通常のパッチ適用には進まない）。
  // 実行は計画パネルの「実行する」を押したときだけ。
  const tryAssetRequest = async (text) => {
    const parsed = parseAssetRequest(text);
    if (!parsed) return false;
    if (!parsed.ok) {
      setAssetRequestState({ status: 'error', error: parsed.error });
      setModalNotice({ type: 'error', text: `AIリクエストの形式エラー: ${parsed.error}` });
      return true;
    }
    if (!onPlanAssetRequest) {
      setModalNotice({ type: 'error', text: 'この画面ではAIリクエストを実行できません' });
      return true;
    }
    setAssetRequestState({ status: 'planning' });
    const planned = await onPlanAssetRequest(parsed);
    if (!planned?.ok) {
      const msg = planned?.error || 'AIリクエストの計画を作れませんでした';
      setAssetRequestState({ status: 'error', error: msg });
      setModalNotice({ type: 'error', text: msg });
      return true;
    }
    setAssetRequestState({ status: 'planned', planned });
    setModalNotice({
      type: 'info',
      text: 'AIリクエストを読み込みました。下の実行計画を確認して「実行する」を押してください（読み込んだだけでは実行されません）',
    });
    return true;
  };

  const handleExecuteAssetRequestUi = async () => {
    if (assetRequestState?.status !== 'planned' || !onExecuteAssetRequest) return;
    const planned = assetRequestState.planned;
    setAssetRequestState({ status: 'executing', planned });
    const res = await onExecuteAssetRequest(planned);
    if (res?.ok) {
      setAssetRequestState({ status: 'done', summary: res.summary || '' });
      setModalNotice({ type: 'success', text: res.summary || 'AIリクエストを実行しました' });
    } else {
      setAssetRequestState({ status: 'planned', planned });
      setModalNotice({ type: 'error', text: res?.error || 'AIリクエストの実行に失敗しました' });
    }
  };

  const processSelectedFile = async (file) => {
    if (!file) return;
    const isZip = /\.zip$/i.test(file.name) || (file.type && file.type.toLowerCase().includes('zip'));
    if (isZip) {
      if (onImportPackageFile) {
        await onImportPackageFile(file, (res) => {
          if (res?.exportRequest) syncUiWithExportRequest(res.exportRequest);
          if (res?.message) setModalNotice({ type: 'success', text: res.message });
        });
      }
      return;
    }
    try {
      const text = await file.text();
      setJsonInput(text);
      if (await tryAssetRequest(text)) return;
      const res = onApplyJsonText?.(text, { sourceLabel: file.name });
      if (res?.ok) {
        if (res.exportRequest) syncUiWithExportRequest(res.exportRequest);
        setModalNotice({ type: 'success', text: res.message });
      } else if (res?.error) {
        setModalNotice({ type: 'error', text: res.error });
      }
    } catch (err) {
      setModalNotice({ type: 'error', text: `ファイル読込エラー: ${err.message}` });
    }
  };

  const handleLoadJsonOrZipFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await processSelectedFile(file);
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyPasted = async () => {
    if (!jsonInput.trim()) {
      setModalNotice({ type: 'error', text: '適用するJSONを入力欄に貼り付けるか、.json / .zip ファイルを選択してください。' });
      return;
    }
    if (await tryAssetRequest(jsonInput)) {
      setJsonInput('');
      return;
    }
    const res = onApplyJsonText?.(jsonInput, { sourceLabel: '貼付JSON' });
    if (res?.ok) {
      markAiLoopStarted();
      if (res.exportRequest) syncUiWithExportRequest(res.exportRequest);
      setJsonInput('');
      setModalNotice({ type: 'success', text: res.message });
      if (uiMode === 'simple') {
        const g = res.aiGuide;
        const gActions = Array.isArray(g?.actions) && g.actions.length > 0
          ? g.actions
          : g?.action && g.action !== 'none'
          ? [{ cmd: g.action, label: g.actionLabel || '', params: {} }]
          : [];
        setSimplePopup({
          badge: g?.badge || 'AIからの返事を反映しました',
          title: g?.title || 'AIの指示をタイムラインに反映しました！',
          change: g?.summary || res.message || 'タイムラインが最新の状態に更新されました',
          nextText:
            g?.nextStep ||
            (res.exportRequest
              ? 'AIの指定通りに確認用動画の書き出しを開始しました。完了したら保存してAIに送ってください。'
              : '「▶ 再生して確認」で変化をチェックしましょう。さらに直したい所があればAIに伝えてください！'),
          aiActions: gActions,
          showPlaybackActions: gActions.length === 0 || gActions.some((a) => a.cmd === 'playPreview'),
        });
      }
    } else if (res?.error) {
      setModalNotice({ type: 'error', text: res.error });
    }
  };

  const isSoloPreviewActive =
    Array.isArray(soloGroupIds) &&
    soloGroupIds.length > 0 &&
    Array.isArray(activeScopeGroupIds) &&
    activeScopeGroupIds.length === soloGroupIds.length &&
    activeScopeGroupIds.every((id) => soloGroupIds.includes(id));

  return html`
    <div className="fixed inset-0 z-[100050] bg-zinc-950/98 text-zinc-100 flex flex-col select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <!-- Sticky Top Header -->
      <div className="px-3 py-2.5 bg-zinc-900/95 border-b border-zinc-800 shrink-0">
        <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold tracking-wide text-white truncate">AIループ調整</h2>
              <div className="text-[10px] font-mono text-zinc-400 truncate">
                ${audioData?.name || '音源未読込'} (${maxDuration.toFixed(1)}s / 画像${imageAssetCount}点 / クリップ${clips.length}個)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center bg-zinc-950 border border-zinc-700 rounded-lg p-0.5 text-[10px]">
              <button
                type="button"
                onClick=${() => handleChangeUiMode('simple')}
                className=${`px-2 py-0.5 rounded-md font-bold transition ${
                  uiMode === 'simple'
                    ? 'bg-cyan-600 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="初心者向け：次やることが1つずつ分かるガイド表示"
              >
                ✨シンプル
              </button>
              <button
                type="button"
                onClick=${() => handleChangeUiMode('advanced')}
                className=${`px-2 py-0.5 rounded-md font-bold transition ${
                  uiMode === 'advanced'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="上級者向け：全機能を1画面に一覧表示"
              >
                ⚙アドバンス
              </button>
            </div>

            <button
              onClick=${() => setFloatingPreviewOpen?.((v) => !v)}
              className=${`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 ${
                floatingPreviewOpen
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
              }`}
              title="小窓プレビューを表示してその場で確認"
            >
              <${Icons.Eye} className="w-3.5 h-3.5 text-sky-400" />
              <span>小窓PV</span>
            </button>

            <button
              onClick=${() => {
                onUndo?.();
                setModalNotice({ type: 'info', text: '直前の状態に戻しました（Undo）' });
              }}
              disabled=${!canUndo}
              className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 border border-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1"
              title="直前の適用を元に戻す"
            >
              <${Icons.Undo2} className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">戻す</span>
            </button>

            <button
              onClick=${onClose}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100"
            >
              閉じる
            </button>
          </div>
        </div>
      </div>

      <!-- Modal Notification Banner -->
      ${modalNotice && html`
        <div
          className=${`px-3 py-2 border-b text-xs shrink-0 ${
            modalNotice.type === 'error'
              ? 'bg-rose-950/95 border-rose-700/70 text-rose-200'
              : modalNotice.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-700/70 text-emerald-200'
              : 'bg-sky-950/95 border-sky-700/70 text-sky-200'
          }`}
        >
          <div className="max-w-2xl mx-auto flex items-start justify-between gap-2">
            <span className="leading-snug break-words">${modalNotice.text}</span>
            <button
              onClick=${() => setModalNotice(null)}
              className="px-1.5 py-0.5 rounded bg-black/30 text-[10px] shrink-0"
            >
              閉じる
            </button>
          </div>
        </div>
      `}

      <!-- v7.0.22: AIリクエストの実行計画（確認してから実行する） -->
      ${assetRequestState && html`
        <div className="px-3 py-2 border-b border-sky-700/60 bg-sky-950/60 shrink-0">
          <div className="max-w-2xl mx-auto space-y-1.5 text-[11px] text-sky-100">
            <div className="flex items-center gap-2">
              <span className="font-bold">AIリクエストの実行計画</span>
              ${assetRequestState.status === 'planning' && html`<span className="text-sky-300">計画を作成中...</span>`}
              <button
                onClick=${() => setAssetRequestState(null)}
                className="ml-auto px-1.5 py-0.5 rounded bg-black/30 text-[10px] shrink-0"
              >閉じる</button>
            </div>
            ${assetRequestState.status === 'error' && html`
              <div className="text-rose-200">${assetRequestState.error}</div>
            `}
            ${assetRequestState.status === 'done' && html`
              <div className="text-emerald-200">${assetRequestState.summary}</div>
            `}
            ${(assetRequestState.status === 'planned' || assetRequestState.status === 'executing') && (() => {
              const plan = assetRequestState.planned.plan;
              const canRun =
                (plan.pack && plan.pack.assetIds.length > 0) ||
                plan.usageVideos.some((v) => v.found && v.rangeCount > 0);
              return html`
                <div className="space-y-1">
                  ${plan.pack && html`
                    <div className="font-mono text-[10px] leading-relaxed">
                      ${`差分パック: ${plan.pack.fileName}（素材 ${plan.pack.assetIds.length}点${plan.pack.ranges.length > 0 ? ` / 指定区間の使用クリップ ${plan.pack.clipCount}件` : ''} / 約${formatBytesMB(plan.pack.estimatedBytes)}）`}
                      ${plan.pack.missingIds.length > 0 && html`<div className="text-amber-300">${`見つからない素材ID: ${plan.pack.missingIds.join(', ')}`}</div>`}
                    </div>
                  `}
                  ${plan.usageVideos.map((v) => html`
                    <div key=${v.assetId} className="font-mono text-[10px] leading-relaxed">
                      ${v.found
                        ? `${`使用箇所動画: ${v.fileNameStem}.mp4（「${v.name}」使用箇所 ${v.clipCount}件・${v.rangeCount}区間・合計 ${Number(v.totalSec).toFixed(1)}秒 / 約${formatBytesMB(v.estimatedBytes)}）`}`
                        : html`<span className="text-amber-300">${`使用箇所動画: 素材ID ${v.assetId} は見つかりません`}</span>`}
                      ${v.found && v.rangeCount === 0 && html`<span className="text-amber-300">（タイムラインで未使用のため作れません）</span>`}
                    </div>
                  `)}
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      onClick=${handleExecuteAssetRequestUi}
                      disabled=${!canRun || assetRequestState.status === 'executing'}
                      className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[11px] font-bold text-white"
                    >${assetRequestState.status === 'executing' ? '生成中...' : '実行する'}</button>
                    ${!canRun && html`<span className="text-amber-300">実行できる項目がありません</span>`}
                  </div>
                </div>
              `;
            })()}
          </div>
        </div>
      `}

      <!-- Scrollable Workflow Cards -->
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="max-w-2xl mx-auto space-y-3">

          ${uiMode === 'simple'
            ? html`
                <!-- SIMPLE MODE: FIRST-TIME SEND-FIRST / RETURNING RECEIVE-FIRST -->
                ${(() => {
                  const isFirstTime = !hasUsedAiLoop;
                  const receiveCard = html`
                    <section
                      key="simple-receive"
                      onDragOver=${(e) => {
                        e.preventDefault();
                        setIsDragOverPatch(true);
                      }}
                      onDragLeave=${() => setIsDragOverPatch(false)}
                      onDrop=${async (e) => {
                        e.preventDefault();
                        setIsDragOverPatch(false);
                        const f = e.dataTransfer?.files?.[0];
                        if (f) {
                          // v7.0.23 (audit F2): a dropped asset-request
                          // JSON (plain, fenced or prefaced) goes to
                          // the execution-plan flow, never straight to
                          // the project/patch importer.
                          const isZipDrop = /\.zip$/i.test(f.name) || (f.type && f.type.toLowerCase().includes('zip'));
                          if (!isZipDrop) {
                            try {
                              const dropText = await f.text();
                              if (await tryAssetRequest(dropText)) return;
                            } catch (_) {}
                          }
                          const res = await onImportPackageFile?.(f);
                          if (res?.ok) {
                            markAiLoopStarted();
                            const g = res.aiGuide;
                            const gActions = Array.isArray(g?.actions) && g.actions.length > 0
                              ? g.actions
                              : g?.action && g.action !== 'none'
                              ? [{ cmd: g.action, label: g.actionLabel || '', params: {} }]
                              : [];
                            setSimplePopup({
                              badge: g?.badge || 'AIからの返事を反映しました',
                              title: g?.title || 'AIの修正ファイルを反映しました！',
                              change: g?.summary || res.message || `${f.name} をタイムラインに適用しました`,
                              nextText: g?.nextStep || '「▶ 再生して確認」で変化をチェックしましょう！',
                              aiActions: gActions,
                              showPlaybackActions: gActions.length === 0 || gActions.some((a) => a.cmd === 'playPreview'),
                            });
                          }
                        }
                      }}
                      className=${`rounded-2xl bg-zinc-900/95 p-4 space-y-3.5 ${
                        isDragOverPatch
                          ? 'border-2 border-emerald-400 ring-2 ring-emerald-400/50 shadow-xl'
                          : isFirstTime
                          ? 'border border-zinc-800'
                          : 'border-2 border-emerald-600/60 shadow-xl'
                      }`}
                    >
                      <div className="space-y-1">
                        <span
                          className=${`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isFirstTime
                              ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                              : 'bg-emerald-600/25 border-emerald-500/40 text-emerald-200'
                          }`}
                        >
                          ${isFirstTime ? '② AIから返事が来たらこちら' : '🤖 AIナビゲーション（シンプルモード）'}
                        </span>
                        <h3 className="text-base font-bold text-white">AIからの返事（JSON / ZIP）をここに貼る</h3>
                        <p className="text-xs text-zinc-300 leading-relaxed">
                          AIが返してくれたJSONやZIPを貼り付けるだけで、修正の反映と<strong>「次にやること」</strong>がポップアップで案内されます。
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick=${handlePasteClipboard}
                          className="py-3 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow flex items-center justify-center gap-1.5"
                        >
                          <${Icons.Copy} className="w-4 h-4 shrink-0" />
                          <span>📋 クリップボード貼付</span>
                        </button>
                        <label className="py-3 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow flex items-center justify-center gap-1.5 cursor-pointer">
                          <${Icons.FolderOpen} className="w-4 h-4 shrink-0" />
                          <span>📂 JSON/ZIP読込</span>
                          <input
                            type="file"
                            accept=".json,.zip,application/json,application/zip"
                            onChange=${async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              if (/\.zip$/i.test(f.name)) {
                                const res = await onImportPackageFile?.(f);
                                e.target.value = '';
                                if (res?.ok) {
                                  markAiLoopStarted();
                                  const g = res.aiGuide;
                                  const gActions = Array.isArray(g?.actions) && g.actions.length > 0
                                    ? g.actions
                                    : g?.action && g.action !== 'none'
                                    ? [{ cmd: g.action, label: g.actionLabel || '', params: {} }]
                                    : [];
                                  setSimplePopup({
                                    badge: g?.badge || 'AIからの返事を反映しました',
                                    title: g?.title || 'AIのパッチZIPを反映しました！',
                                    change: g?.summary || res.message || `${f.name} をタイムラインに適用しました`,
                                    nextText: g?.nextStep || '「▶ 再生して確認」で変化をチェックしましょう！',
                                    aiActions: gActions,
                                    showPlaybackActions: gActions.length === 0 || gActions.some((a) => a.cmd === 'playPreview'),
                                  });
                                }
                                return;
                              }
                              await handleLoadJsonOrZipFile(e);
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <textarea
                        rows=${isFirstTime ? '3' : '4'}
                        value=${jsonInput}
                        onChange=${(e) => setJsonInput(e.target.value)}
                        placeholder="ここにAIの返事（JSON）を貼り付け（上の「クリップボード貼付」でもOK）"
                        className="w-full p-2.5 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-emerald-500 outline-none font-mono text-xs text-zinc-100 select-text resize-y"
                      />

                      <button
                        type="button"
                        onClick=${handleApplyPasted}
                        disabled=${!jsonInput.trim()}
                        className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-sm font-bold text-white shadow-lg"
                      >
                        ✅ AIの返事を反映して次へ進む
                      </button>
                    </section>
                  `;

                  const sendCard = html`
                    <section
                      key="simple-send"
                      className=${`rounded-2xl bg-zinc-900/95 p-4 space-y-3 ${
                        isFirstTime
                          ? 'border-2 border-cyan-500/70 shadow-xl'
                          : 'border border-zinc-800'
                      }`}
                    >
                      ${isFirstTime
                        ? html`
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-block px-2.5 py-0.5 rounded-full bg-cyan-600/30 border border-cyan-400/50 text-cyan-200 text-[10px] font-bold">
                                  🚀 はじめてのAIループ — まずはここから！
                                </span>
                                <button
                                  type="button"
                                  onClick=${() => handleChangeUiMode('advanced')}
                                  className="text-[10px] text-zinc-400 hover:text-zinc-200 underline shrink-0"
                                >
                                  ⚙ アドバンスへ
                                </button>
                              </div>
                              <h3 className="text-base font-bold text-white">① AIに説明文を送って始めよう</h3>
                              <p className="text-xs text-zinc-300 leading-relaxed">
                                まずは下のボタンを押してコピーし、AIチャット（Gemini / ChatGPT等）に貼り付けて送信してください。AIから返事が届いたら、下の欄に貼るだけで進みます！
                              </p>
                            </div>
                          `
                        : html`
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-bold text-cyan-200">📤 AIに送る（はじめての時・動画を見せたい時）</h3>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick=${resetAiLoopFirstVisit}
                                  className="text-[10px] text-zinc-500 hover:text-zinc-300 underline"
                                >
                                  初回表示に戻す
                                </button>
                                <button
                                  type="button"
                                  onClick=${() => handleChangeUiMode('advanced')}
                                  className="text-[10px] text-zinc-400 hover:text-zinc-200 underline"
                                >
                                  ⚙ 細かい設定はアドバンスへ
                                </button>
                              </div>
                            </div>
                          `}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick=${async () => {
                            const ok = await onCopyAiIntroSpec?.();
                            if (ok) {
                              markAiLoopStarted();
                              setModalNotice({
                                type: 'success',
                                text: 'AI向け説明文をコピーしました！AIチャットに貼り付けて送信し、返ってきたJSON/ZIPを上の欄に貼ってください。',
                              });
                            }
                          }}
                          className=${`py-3 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 ${
                            isFirstTime
                              ? 'bg-cyan-600 hover:bg-cyan-500 text-white text-sm shadow-lg'
                              : 'bg-cyan-950/70 hover:bg-cyan-900/70 border border-cyan-600/50 text-cyan-100 text-xs'
                          }`}
                        >
                          <${Icons.Copy} className="w-4 h-4 shrink-0" />
                          <span>はじめてのAIに説明文をコピー</span>
                        </button>

                        <button
                          type="button"
                          disabled=${exportState.active || !audioData}
                          onClick=${() => runAiCommand({ cmd: 'exportAiVideo', params: {} })}
                          className="py-2.5 px-3 rounded-xl bg-indigo-950/70 hover:bg-indigo-900/70 disabled:opacity-45 border border-indigo-600/50 text-indigo-100 text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <${Icons.Sparkles} className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            ${exportState.active
                              ? `書き出し中... ${Math.round((exportState.progress || 0) * 100)}%`
                              : `確認用動画を書き出す (${rangeDur.toFixed(1)}s)`}
                          </span>
                        </button>
                      </div>
                      ${exportState.active && html`<${ExportProgressBox} exportState=${exportState} onCancel=${onCancelExport} />`}

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick=${async () => {
                            markAiLoopStarted();
                            await handleCopyPrompt();
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-semibold"
                        >
                          📋 今のタイムラインをコピー
                        </button>
                        <button
                          type="button"
                          onClick=${() => {
                            markAiLoopStarted();
                            onDownloadAiSampleZip?.();
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-amber-200 text-[11px] font-semibold"
                        >
                          ⬇ サンプルZIP保存
                        </button>
                        <button
                          type="button"
                          onClick=${onSaveProjectZip}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-semibold"
                        >
                          💾 プロジェクトZIP保存
                        </button>
                      </div>
                    </section>
                  `;

                  return isFirstTime ? html`${sendCard}${receiveCard}` : html`${receiveCard}${sendCard}`;
                })()}
              `
            : html`
          <!-- STEP 1: TARGET GROUP/SCENE, RANGE & QUALITY AI DEBUG VIDEO EXPORT -->
          <section className="rounded-xl bg-zinc-900/95 border border-cyan-800/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-cyan-600 text-white text-[11px] font-bold flex items-center justify-center">1</span>
                <h3 className="text-xs sm:text-sm font-bold text-cyan-200">AI確認用動画を書き出し</h3>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick=${() => setExportRange?.((r) => ({ ...r, enabled: false }))}
                  className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                    !useSubRange
                      ? 'bg-cyan-600 border-cyan-500 text-white'
                      : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                  }`}
                >
                  フル尺
                </button>
                <button
                  onClick=${() => setExportRange?.((r) => ({ ...r, enabled: true }))}
                  className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                    useSubRange
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                  }`}
                >
                  指定範囲のみ
                </button>
              </div>
            </div>

            <!-- v4.15.0: First-time AI Onboarding Kit (Copy Spec & Sample ZIP for AI) -->
            <div className="p-2 rounded-lg bg-cyan-950/35 border border-cyan-700/45 flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[10px] text-cyan-200/90 font-semibold">
                初見のAIへ渡すスターターキット:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick=${async () => {
                    const res = await onCopyAiIntroSpec?.();
                    if (res?.ok) setModalNotice({ type: 'success', text: res.message });
                    else if (res?.error) setModalNotice({ type: 'error', text: res.error });
                  }}
                  className="px-2 py-1 rounded bg-cyan-900/80 hover:bg-cyan-800 border border-cyan-500/60 text-[10px] font-bold text-cyan-100 flex items-center gap-1"
                  title="バーミリオンスタジオを知らないAIに最初に貼り付ける仕様説明＋現在のプロジェクト情報をコピー"
                >
                  <${Icons.Copy} className="w-3 h-3 text-cyan-300" />
                  <span>AI向け説明文をコピー</span>
                </button>

                <button
                  type="button"
                  onClick=${async () => {
                    const res = await onCopyAiBhsScenario?.();
                    if (res?.ok) setModalNotice({ type: 'success', text: res.message });
                    else if (res?.error) setModalNotice({ type: 'error', text: res.error });
                  }}
                  className="px-2 py-1 rounded bg-violet-900/75 hover:bg-violet-800/80 border border-violet-500/60 text-[10px] font-bold text-violet-100 flex items-center gap-1"
                  title="BraceHash Scenario (.bhs) 形式のAI誘導シナリオ単体をコピー"
                >
                  <${Icons.Copy} className="w-3 h-3 text-violet-300" />
                  <span>.bhsコピー</span>
                </button>

                <button
                  type="button"
                  onClick=${async () => {
                    const res = await onDownloadAiSampleZip?.({
                      rangeStart,
                      rangeEnd,
                      soloGroupIds: activeScopeGroupIds,
                    });
                    if (res?.ok) setModalNotice({ type: 'success', text: res.message });
                    else if (res?.error) setModalNotice({ type: 'error', text: res.error });
                  }}
                  className="px-2 py-1 rounded bg-amber-900/70 hover:bg-amber-800/80 border border-amber-500/60 text-[10px] font-bold text-amber-100 flex items-center gap-1"
                  title="ZIPを受け取れるAIに添付できる仕様書＋サンプルパッチ＋サンプルPNG入りのZIPを保存"
                >
                  <${Icons.Download} className="w-3 h-3 text-amber-300" />
                  <span>AI用サンプルZIP保存</span>
                </button>
              </div>
            </div>

            <!-- v4.14.0: Target Scope Filter (All / Clip Group / Scene Group) -->
            <div className="p-2 rounded-lg bg-zinc-950/90 border border-zinc-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[10px] font-bold text-zinc-300">有効にする対象グループ・シーン:</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick=${() => setScopeMode('all')}
                    className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                      scopeMode === 'all'
                        ? 'bg-cyan-600 border-cyan-500 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    すべて
                  </button>
                  <button
                    onClick=${() => {
                      setScopeMode('clipGroup');
                      if (selectedClipGroupIds.length === 0 && availableClipGroups.length > 0) {
                        handleSelectClipGroup(availableClipGroups[0].id);
                      }
                    }}
                    disabled=${availableClipGroups.length === 0}
                    className=${`px-2 py-0.5 rounded text-[10px] font-semibold border disabled:opacity-35 ${
                      scopeMode === 'clipGroup'
                        ? 'bg-amber-600 border-amber-500 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    クリップグループ (${availableClipGroups.length})
                  </button>
                  <button
                    onClick=${() => {
                      setScopeMode('sceneGroup');
                      if (selectedSceneGroupIds.length === 0 && availableSceneGroups.length > 0) {
                        handleSelectSceneGroup(availableSceneGroups[0].id);
                      }
                    }}
                    disabled=${availableSceneGroups.length === 0}
                    className=${`px-2 py-0.5 rounded text-[10px] font-semibold border disabled:opacity-35 ${
                      scopeMode === 'sceneGroup'
                        ? 'bg-violet-600 border-violet-500 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    シーングループ (${availableSceneGroups.length})
                  </button>
                </div>
              </div>

              ${scopeMode === 'clipGroup' && html`
                <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value=${selectedClipGroupIds[0] || ''}
                      onChange=${(e) => handleSelectClipGroup(e.target.value)}
                      className="flex-1 min-w-[180px] px-2 py-1 rounded bg-zinc-900 border border-amber-600/60 text-[11px] text-amber-100"
                    >
                      <option value="">-- クリップグループを選択 --</option>
                      ${availableClipGroups.map(
                        (g) => html`
                          <option key=${g.id} value=${g.id}>
                            ${g.name} (${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s / ${g.count}件)
                          </option>
                        `
                      )}
                    </select>

                    <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked=${autoSyncRangeWithScope}
                        onChange=${(e) => setAutoSyncRangeWithScope(e.target.checked)}
                        className="accent-amber-400"
                      />
                      <span>選択時に開始/終了も自動セット</span>
                    </label>
                  </div>

                  ${availableClipGroups.length > 1 && html`
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-0.5">
                      ${availableClipGroups.map((g) => {
                        const checked = selectedClipGroupIds.includes(g.id);
                        return html`
                          <button
                            key=${g.id}
                            type="button"
                            onClick=${() => handleToggleClipGroupChip(g.id)}
                            className=${`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                              checked
                                ? 'bg-amber-500/25 border-amber-400 text-amber-100 font-semibold'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            ${checked ? '✓ ' : ''}${g.name}
                          </button>
                        `;
                      })}
                    </div>
                  `}
                </div>
              `}

              ${scopeMode === 'sceneGroup' && html`
                <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value=${selectedSceneGroupIds[0] || ''}
                      onChange=${(e) => handleSelectSceneGroup(e.target.value)}
                      className="flex-1 min-w-[180px] px-2 py-1 rounded bg-zinc-900 border border-violet-600/60 text-[11px] text-violet-100"
                    >
                      <option value="">-- シーングループを選択 --</option>
                      ${availableSceneGroups.map(
                        (sg) => html`
                          <option key=${sg.id} value=${sg.id}>
                            ${sg.name} (${sg.groupCount}グループ / ${sg.minStart.toFixed(1)}s〜${sg.maxEnd.toFixed(1)}s / ${sg.count}件)
                          </option>
                        `
                      )}
                    </select>

                    <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked=${autoSyncRangeWithScope}
                        onChange=${(e) => setAutoSyncRangeWithScope(e.target.checked)}
                        className="accent-violet-400"
                      />
                      <span>選択時に開始/終了も自動セット</span>
                    </label>
                  </div>

                  ${availableSceneGroups.length > 1 && html`
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-0.5">
                      ${availableSceneGroups.map((sg) => {
                        const checked = selectedSceneGroupIds.includes(sg.id);
                        return html`
                          <button
                            key=${sg.id}
                            type="button"
                            onClick=${() => handleToggleSceneGroupChip(sg.id)}
                            className=${`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                              checked
                                ? 'bg-violet-500/25 border-violet-400 text-violet-100 font-semibold'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            ${checked ? '✓ ' : ''}${sg.name}
                          </button>
                        `;
                      })}
                    </div>
                  `}
                </div>
              `}

              ${activeScopeGroupIds && activeScopeSpan && html`
                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[10px] text-emerald-300 font-mono">
                  <span>
                    有効中: ${activeScopeGroupIds.length}グループ / ${activeScopeSpan.clipCount}クリップ (${activeScopeSpan.minStart.toFixed(2)}s〜${activeScopeSpan.maxEnd.toFixed(2)}s)
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick=${() => applySpanToExportRange(activeScopeSpan.minStart, activeScopeSpan.maxEnd)}
                      className="px-2 py-0.5 rounded bg-emerald-900/70 hover:bg-emerald-800 border border-emerald-600/60 text-emerald-100 font-sans font-semibold"
                    >
                      開始/終了へ反映
                    </button>
                    <button
                      type="button"
                      onClick=${() => {
                        if (isSoloPreviewActive) {
                          setSoloGroupIds?.(null);
                        } else {
                          setSoloGroupIds?.(activeScopeGroupIds);
                          setFloatingPreviewOpen?.(true);
                        }
                      }}
                      className=${`px-2 py-0.5 rounded border font-sans font-semibold ${
                        isSoloPreviewActive
                          ? 'bg-amber-600 border-amber-400 text-white'
                          : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-zinc-200'
                      }`}
                    >
                      ${isSoloPreviewActive ? 'ソロ確認解除' : 'この対象だけ小窓確認'}
                    </button>
                  </div>
                </div>
              `}
            </div>

            ${useSubRange && html`
              <div className="p-2 rounded-lg bg-zinc-950 border border-emerald-800/50 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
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
                    className="w-20 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 font-mono text-white text-center"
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
                    className="w-20 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 font-mono text-white text-center"
                  />
                  <span className="font-mono text-emerald-300 ml-auto font-semibold">
                    ${rangeDur.toFixed(1)}秒間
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
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                  >
                    現在位置→開始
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
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                  >
                    現在位置→終了
                  </button>
                  <button
                    onClick=${() => {
                      const s = Math.max(0, Number((currentTime - 15).toFixed(2)));
                      const en = Math.min(maxDuration, Number((currentTime + 15).toFixed(2)));
                      setExportRange({ enabled: true, start: s, end: Math.max(s + 0.2, en) });
                    }}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-cyan-200"
                  >
                    現在±15s
                  </button>
                  <button
                    onClick=${() => {
                      const s = Number(currentTime.toFixed(2));
                      const en = Math.min(maxDuration, Number((s + 30).toFixed(2)));
                      setExportRange({ enabled: true, start: s, end: Math.max(s + 0.2, en) });
                    }}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-cyan-200"
                  >
                    現在から+30s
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
                      className="px-2 py-1 rounded bg-emerald-900/60 hover:bg-emerald-800/70 border border-emerald-600/50 text-[10px] text-emerald-200"
                    >
                      選択クリップ
                    </button>
                  `}
                </div>
              </div>
            `}

            <!-- v4.14.0: Quality / Resolution / FPS Controls -->
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value=${aiQuality}
                onChange=${(e) => setExportConfig((p) => ({ ...p, aiDebugQuality: e.target.value }))}
                className="px-2 py-1 rounded bg-zinc-950 border border-cyan-600/70 text-[10px] font-bold text-cyan-200"
                title="AI確認用動画の解像度・画質（滲み防止には高精細720p以上を推奨）"
              >
                <option value="high">画質: 高精細 720p (3.8Mbps・推奨)</option>
                <option value="ultra">画質: 最高画質 720p (6.5Mbps)</option>
                <option value="medium">画質: 標準 540p (1.8Mbps)</option>
                <option value="low">画質: 軽量 360p (750kbps)</option>
              </select>

              <select
                value=${aiFps}
                onChange=${(e) => setExportConfig((p) => ({ ...p, aiDebugFps: Number(e.target.value) }))}
                className="px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[10px] font-mono text-cyan-200"
              >
                <option value=${8}>8fps</option>
                <option value=${10}>10fps</option>
                <option value=${12}>12fps (推奨)</option>
                <option value=${15}>15fps (滑らか)</option>
                <option value=${24}>24fps (高滑らか)</option>
              </select>

              <select
                value=${exportConfig?.exportEngine || 'auto'}
                onChange=${(e) => setExportConfig((p) => ({ ...p, exportEngine: e.target.value }))}
                className="px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[10px] font-semibold text-zinc-300"
              >
                <option value="auto">自動高速 (WebCodecs)</option>
                <option value="realtime">互換リアルタイム</option>
              </select>

              <label
                className=${`px-2 py-1 rounded border text-[10px] flex items-center gap-1 cursor-pointer ${
                  exportConfig?.aiTextOnly
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-semibold'
                    : 'bg-zinc-950 border-zinc-700 text-zinc-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked=${Boolean(exportConfig?.aiTextOnly)}
                  onChange=${(e) => setExportConfig((p) => ({ ...p, aiTextOnly: e.target.checked }))}
                  className="accent-cyan-400"
                />
                <span>文字特化(背景省略)</span>
              </label>

              <span className="text-[10px] font-mono text-zinc-400 ml-auto">
                ${aiPlan.resolutionLabel} / 推定約${aiPlan.estimatedMb.toFixed(1)}MB
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick=${() =>
                  onExportVideo?.({
                    aiDebugMode: true,
                    overrideSoloGroupIds: activeScopeGroupIds,
                    fileNameSuffix: activeScopeLabel ? activeScopeLabel.slice(0, 24) : '',
                  })
                }
                disabled=${exportState?.active}
                className="flex-1 py-2 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow"
              >
                <${Icons.Sparkles} className="w-4 h-4" />
                <span>
                  ${exportState?.active
                    ? `書き出し中... ${Math.round((exportState.progress || 0) * 100)}%`
                    : `${activeScopeLabel ? `【${activeScopeLabel}】` : ''}${
                        useSubRange
                          ? `${rangeStart.toFixed(1)}s〜${rangeEnd.toFixed(1)}s`
                          : 'フル尺'
                      } をAI確認用書き出し (${aiPlan.resolutionLabel})`}
                </span>
              </button>
            </div>
            ${exportState?.active && html`<${ExportProgressBox} exportState=${exportState} onCancel=${onCancelExport} />`}

            ${exportState?.url && html`
              <div className="p-2 rounded-lg bg-emerald-950/75 border border-emerald-700/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="text-emerald-200 font-semibold truncate">${exportState.file?.name}</div>
                  ${exportState.meta && html`
                    <div className="text-[10px] font-mono text-emerald-300/80">${exportState.meta}</div>
                  `}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  ${isMobilePortrait
                    ? html`
                        <button
                          onClick=${() => handleShareVideoWithPrompt({ mode: 'combined' })}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 shadow"
                          title="動画と依頼プロンプト＋対象範囲JSONを一括シェア（試験・コピー保険付）"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5" />
                          <span>動画+JSON共有(試)</span>
                        </button>
                        <button
                          onClick=${onShareExport}
                          className="px-2.5 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white font-semibold text-[11px] flex items-center gap-1"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5" />
                          <span>動画共有</span>
                        </button>
                        <a
                          href=${exportState.url}
                          download=${exportState.file?.name || 'vermilion_ai_sync.mp4'}
                          className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 text-[10px]"
                          title="iPhone Safariでは直接保存が機能しない場合があります"
                        >
                          直接保存(非推奨)
                        </a>
                      `
                    : html`
                        <a
                          href=${exportState.url}
                          download=${exportState.file?.name || 'vermilion_ai_sync.mp4'}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]"
                        >
                          保存
                        </a>
                        <button
                          onClick=${() => handleShareVideoWithPrompt({ mode: 'combined' })}
                          className="px-2.5 py-1 rounded bg-cyan-800 hover:bg-cyan-700 text-cyan-100 text-[11px] flex items-center gap-1"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5" />
                          <span>動画+JSON共有(試)</span>
                        </button>
                        <button
                          onClick=${onShareExport}
                          className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] flex items-center gap-1"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5" />
                          <span>共有</span>
                        </button>
                      `}
                </div>
              </div>
            `}
          </section>

          <!-- STEP 2: EXPORT LIGHTWEIGHT DEFINITION / AI PROMPT -->
          <section className="rounded-xl bg-zinc-900/95 border border-indigo-800/50 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">2</span>
                <h3 className="text-xs sm:text-sm font-bold text-indigo-200">AIへ渡す定義データ（トークン削減）</h3>
                <button
                  onClick=${onOpenFullSpec}
                  className="px-2 py-0.5 rounded bg-cyan-950 hover:bg-cyan-900 border border-cyan-600/60 text-[10px] font-bold text-cyan-200"
                  title="新規スレッドのAIへ渡す全仕様プロンプトを開く"
                >
                  全仕様コピー
                </button>
              </div>
              <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked=${onlyUnlockedInPrompt}
                  onChange=${(e) => setOnlyUnlockedInPrompt(e.target.checked)}
                  className="accent-indigo-400"
                />
                <span>ロック解除レーンのみ抽出 (${clipsInRangeCount}件)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <button
                onClick=${handleCopyPrompt}
                className="sm:col-span-2 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
              >
                <${Icons.Copy} className="w-3.5 h-3.5" />
                <span>
                  ${activeScopeLabel
                    ? `【${activeScopeLabel}】AI依頼プロンプトをコピー (${clipsInRangeCount}件)`
                    : `AI依頼プロンプト＋対象範囲JSONをコピー (${clipsInRangeCount}件)`}
                </span>
              </button>

              <button
                onClick=${() => {
                  const res = onExportProjectJson?.();
                  if (res?.ok) setModalNotice({ type: 'success', text: res.message });
                  else if (res?.error) setModalNotice({ type: 'error', text: res.error });
                }}
                className="py-2 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[11px] font-semibold flex items-center justify-center gap-1"
                title="音源・画像を含めない軽量な project.json 単体を保存"
              >
                <${Icons.Download} className="w-3.5 h-3.5 text-sky-400" />
                <span>project.json保存</span>
              </button>
            </div>

            <div className="flex items-center justify-between text-[10px] text-zinc-400">
              <span>※プロンプトコピーならAIの入出力トークンを最小限（差分パッチ返却）に抑えられます</span>
              <button
                onClick=${onSaveProjectZip}
                className="text-emerald-300 hover:underline shrink-0 ml-2 font-semibold"
              >
                ZIP一式を保存
              </button>
            </div>
          </section>

          <!-- STEP 3: HOT-RELOAD JSON OR AI PATCH+ASSETS+EXPORT ZIP -->
          <section
            onDragOver=${(e) => {
              e.preventDefault();
              setIsDragOverPatch(true);
            }}
            onDragLeave=${() => setIsDragOverPatch(false)}
            onDrop=${async (e) => {
              e.preventDefault();
              setIsDragOverPatch(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) {
                await processSelectedFile(file);
                return;
              }
              const droppedText = e.dataTransfer?.getData('text/plain');
              if (droppedText) setJsonInput(droppedText);
            }}
            className=${`rounded-xl bg-zinc-900/95 border p-3 space-y-2.5 transition-colors ${
              isDragOverPatch ? 'border-amber-400 bg-amber-950/20' : 'border-emerald-800/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center">3</span>
                <h3 className="text-xs sm:text-sm font-bold text-emerald-200">AIの修正JSON / ZIPを即リロード＆自動書き出し</h3>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-amber-600/60 text-[11px] font-semibold text-amber-300 cursor-pointer flex items-center gap-1">
                  <${Icons.FolderOpen} className="w-3.5 h-3.5" />
                  <span>.json / .zip読込</span>
                  <input
                    type="file"
                    accept=".json,.zip,application/json,application/zip"
                    onChange=${handleLoadJsonOrZipFile}
                    className="hidden"
                  />
                </label>

                <button
                  onClick=${handlePasteClipboard}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-sky-300"
                >
                  貼付
                </button>

                ${jsonInput && html`
                  <button
                    onClick=${() => setJsonInput('')}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-400"
                  >
                    クリア
                  </button>
                `}
              </div>
            </div>

            <p className="text-[10px] text-zinc-400 leading-relaxed">
              AIが返した<strong className="text-emerald-300">差分パッチJSON</strong>、または新規アセット＋<code className="text-amber-200">patch.json</code>入りの<strong className="text-amber-300">AIパッチZIP</strong>を読み込めます。中に <code className="text-cyan-200">"exportRequest"</code> が含まれていれば、適用直後に<strong>指定グループ・開始/終了秒・高精細画質での動画書き出しを自動開始</strong>します。
            </p>

            <textarea
              rows="6"
              value=${jsonInput}
              onChange=${(e) => setJsonInput(e.target.value)}
              placeholder='ここにAIの出力したJSONを貼り付け（または .zip / .json を上のボタン・ドラッグ＆ドロップで読込）'
              className="w-full p-2 rounded-lg bg-zinc-950 border border-zinc-700 focus:border-emerald-500 outline-none font-mono text-[11px] text-zinc-100 select-text resize-y"
            />

            <button
              onClick=${handleApplyPasted}
              disabled=${!jsonInput.trim()}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-bold text-white shadow"
            >
              JSONの定義を即リロード適用
            </button>
          </section>
          `}

        </div>
      </div>

      <!-- v6.18.41: 書き出し中の大きな進捗表示は app.js の ExportProgressOverlay（exportProgress.js）に移動。どの書き出しでも出る -->

      <!-- Simple Mode: Next-Step Guided Popup -->
      ${simplePopup && html`
        <div className="fixed inset-0 z-[100070] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-zinc-900 border-2 border-cyan-500/70 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-600/25 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold">
                ✅ ${simplePopup.badge || '完了'}
              </span>
              <h3 className="text-base font-bold text-white">${simplePopup.title}</h3>
            </div>

            ${simplePopup.change && html`
              <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-cyan-200 font-mono break-all">
                ${simplePopup.change}
              </div>
            `}

            <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-700/50 space-y-1">
              <div className="text-[11px] font-bold text-cyan-300">👉 次にやること</div>
              <p className="text-xs text-zinc-100 leading-relaxed">${simplePopup.nextText}</p>
            </div>

            ${simplePopup.showDownload && exportState?.url && html`
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-cyan-800/50 text-[11px] text-cyan-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked=${includeFullSpecInShare}
                  onChange=${(e) => setIncludeFullSpecInShare(e.target.checked)}
                  className="accent-cyan-500 shrink-0"
                />
                <span>
                  新規セッション用に<strong>全仕様＋編集履歴(${aiEditHistory.length}件)</strong>を.txtに同梱（推奨）
                </span>
              </label>
              ${isMobilePortrait
                ? html`
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick=${() => handleShareVideoWithPrompt({ mode: 'combined' })}
                        className="w-full py-3 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg"
                      >
                        <${Icons.Share2} className="w-4 h-4 shrink-0" />
                        <span>📤 動画＋プロンプト/JSONをシェア（試験・推奨）</span>
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick=${onShareExport}
                          className="py-2 px-2 rounded-xl bg-cyan-950/80 hover:bg-cyan-900/80 border border-cyan-600/60 text-cyan-100 text-[11px] font-bold flex items-center justify-center gap-1"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5 shrink-0" />
                          <span>動画だけシェア</span>
                        </button>
                        <button
                          type="button"
                          onClick=${() => handleShareVideoWithPrompt({ mode: 'promptOnly' })}
                          className="py-2 px-2 rounded-xl bg-indigo-950/80 hover:bg-indigo-900/80 border border-indigo-600/60 text-indigo-100 text-[11px] font-bold flex items-center justify-center gap-1"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5 shrink-0" />
                          <span>JSON(.txt)シェア</span>
                        </button>
                      </div>
                      <a
                        href=${exportState.url}
                        download=${exportState.file?.name || 'vermilion_ai_sync.mp4'}
                        className="w-full py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-500 text-[10px] flex items-center justify-center gap-1"
                      >
                        <${Icons.Download} className="w-3 h-3" />
                        <span>直接保存（iPhoneでは非推奨）</span>
                      </a>
                    </div>
                  `
                : html`
                    <div className="space-y-2">
                      <a
                        href=${exportState.url}
                        download=${exportState.file?.name || 'vermilion_ai_sync.mp4'}
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                      >
                        <${Icons.Download} className="w-4 h-4" />
                        <span>確認用動画を保存する</span>
                      </a>
                      <button
                        type="button"
                        onClick=${() => handleShareVideoWithPrompt({ mode: 'combined' })}
                        className="w-full py-2 px-3 rounded-xl bg-cyan-950/80 hover:bg-cyan-900/80 border border-cyan-600/60 text-cyan-100 text-[11px] font-bold flex items-center justify-center gap-1.5"
                      >
                        <${Icons.Share2} className="w-3.5 h-3.5" />
                        <span>📤 動画＋プロンプト/JSONをシェア（試験）</span>
                      </button>
                    </div>
                  `}
            `}

            ${simplePopup.showPlaybackActions && html`
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick=${() => {
                    setSimplePopup(null);
                    setFloatingPreviewOpen?.(true);
                    onPlayFromTime?.(rangeStart);
                  }}
                  className="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow"
                >
                  ▶ 再生して確認
                </button>
                <button
                  type="button"
                  disabled=${!canUndo}
                  onClick=${() => {
                    onUndo?.();
                    setSimplePopup(null);
                    setModalNotice({ type: 'info', text: '直前の状態に戻しました（Undo）' });
                  }}
                  className="py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-zinc-200 text-xs font-bold"
                >
                  ↺ やり直す (戻す)
                </button>
              </div>
            `}

            ${Array.isArray(simplePopup.aiActions) && simplePopup.aiActions.filter((a) => a.cmd !== 'playPreview').length > 0 && html`
              <div className="space-y-2">
                ${simplePopup.aiActions
                  .filter((a) => a.cmd !== 'playPreview')
                  .map((act, idx) => {
                    const defaultLabels = {
                      exportAiVideo: `▶ AI確認用動画を書き出す (${rangeDur.toFixed(1)}s)`,
                      exportFinalVideo: '🎬 本番用動画を書き出す',
                      exportGif: '🎞 アニメーションGIFを書き出す',
                      exportApng: '✨ APNG（高画質アニメPNG）を書き出す',
                      exportWebp: '⚡ アニメーションWebPを書き出す',
                      exportAnimatedImage: '🎞 アニメーション画像を書き出す',
                      downloadSampleZip: '⬇ AI用サンプルZIPを保存する',
                      saveProjectZip: '💾 プロジェクトZIPを保存する',
                      copyPrompt: '📋 AIに送るプロンプトをコピーする',
                      setRange: '✂ 書き出し範囲を適用する',
                      setScope: '🎯 対象グループを絞り込む',
                    };
                    const isAnimCmd =
                      act.cmd === 'exportGif' ||
                      act.cmd === 'exportApng' ||
                      act.cmd === 'exportWebp' ||
                      act.cmd === 'exportAnimatedImage';
                    const colorCls =
                      act.cmd === 'exportAiVideo' || act.cmd === 'exportFinalVideo'
                        ? 'bg-cyan-600 hover:bg-cyan-500'
                        : isAnimCmd
                        ? 'bg-fuchsia-600 hover:bg-fuchsia-500'
                        : act.cmd === 'downloadSampleZip' || act.cmd === 'saveProjectZip'
                        ? 'bg-amber-600 hover:bg-amber-500'
                        : act.cmd === 'copyPrompt'
                        ? 'bg-indigo-600 hover:bg-indigo-500'
                        : 'bg-emerald-600 hover:bg-emerald-500';
                    const isExpCmd = act.cmd === 'exportAiVideo' || act.cmd === 'exportFinalVideo' || isAnimCmd;
                    return html`
                      <button
                        key=${`${act.cmd}-${idx}`}
                        type="button"
                        disabled=${isExpCmd && (exportState.active || !audioData)}
                        onClick=${() => runAiCommand(act)}
                        className=${`w-full py-2.5 px-3 rounded-xl ${colorCls} disabled:opacity-45 text-white text-xs font-bold shadow`}
                      >
                        ${act.label || defaultLabels[act.cmd] || act.cmd}
                      </button>
                    `;
                  })}
              </div>
            `}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick=${() => setSimplePopup(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
              >
                OK（閉じる）
              </button>
            </div>
          </div>
        </div>
      `}

      <!-- Bottom Quick Audition Bar -->
      <div className="px-3 py-2 bg-zinc-900/95 border-t border-zinc-800 shrink-0">
        <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick=${onTogglePlay}
              className="w-8 h-8 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center text-white shadow"
              title="再生 / 一時停止"
            >
              ${isPlaying
                ? html`<${Icons.Pause} className="w-4 h-4" />`
                : html`<${Icons.Play} className="w-4 h-4 ml-0.5" />`}
            </button>

            <button
              onClick=${() => onPlayFromTime?.(rangeStart)}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-emerald-300"
            >
              ${useSubRange ? `範囲先頭 (${rangeStart.toFixed(1)}s) から再生` : '先頭から再生'}
            </button>

            <span className="font-mono text-xs text-zinc-300">
              ${formatClock(currentTime)} <span className="text-[10px] text-zinc-500">(${currentTime.toFixed(2)}s)</span>
            </span>
          </div>

          <div className="flex items-center gap-1">
            ${[0.5, 0.75, 1.0].map((r) => html`
              <button
                key=${r}
                onClick=${() => setPlaybackRate?.(r)}
                className=${`px-2 py-0.5 rounded border text-[10px] font-mono ${
                  Math.abs(playbackRate - r) < 0.02
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                ${r}x
              </button>
            `)}
          </div>
        </div>
      </div>
    </div>
  `;
}
