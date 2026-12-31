import React, { useState, useEffect, useRef, useCallback, useMemo } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import JSZip from '/runtime/jszip.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete } from './deleteGuard.js?ver=8.4.2';
import { buildSectionsFromCutPoints, normalizePitchEdits } from './vocalSections.js?ver=8.4.2';
import { VocalPitchPanel } from './vocalPitch.js?ver=8.4.2';
export { buildSectionsFromCutPoints };
import { extractPeaks, audioBufferToWavBlob, ensureMainAudioBuffer, decodeMainSegmentWindow } from './audio.js?ver=8.4.2';
import { ensureAudioContextRunning } from './audioSession.js?ver=8.4.2';
import { getMainSegments } from './mainSegments.js?ver=8.4.2';
import { encodeAudioBufferToM4aBlob } from './exporter.js?ver=8.4.2';
import {
  DEFAULT_CLEAN_CONFIG,
  cleanVocalAudioBuffer,
  extractAndPitchShiftSegment,
  detectPhraseCutPoints,
  renderCompMasterVocalBuffer,
  buildSectionCentsCurve,
  buildVocalEffectChain,
  buildBgmVocalCancelChain,
} from './vocalMix.js?ver=8.4.2';

const html = htm.bind(React.createElement);

const CUT_TEMPLATE_STORAGE_KEY = 'vermilion_studio_cut_templates_v1';

const SECTION_COLORS = [
  'rgba(244, 63, 94, 0.35)',
  'rgba(56, 189, 248, 0.35)',
  'rgba(16, 185, 129, 0.35)',
  'rgba(245, 158, 11, 0.35)',
  'rgba(168, 85, 247, 0.35)',
  'rgba(236, 72, 153, 0.35)',
];

function loadSavedCutTemplates() {
  try {
    const raw = localStorage.getItem(CUT_TEMPLATE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveCutTemplates(list) {
  try {
    localStorage.setItem(CUT_TEMPLATE_STORAGE_KEY, JSON.stringify(list.slice(0, 12)));
  } catch (_) {}
}

function sanitizeProMixSlug(str, fallback = 'promix') {
  const cleaned = String(str || '')
    .trim()
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return cleaned || fallback;
}

function makeProMixTimestamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildProMixSettingsJson({
  audioData,
  vocalMixConfig,
  cleanCfg,
  vocalTakes = [],
  vocalSections = [],
  cutTemplates = [],
  takeFilesMap = null,
}) {
  return {
    format: 'vermilion-studio-promix',
    version: '4.11.0',
    exportedAt: new Date().toISOString(),
    audio: audioData
      ? {
          name: audioData.name || '',
          duration: Number((Number(audioData.duration) || 0).toFixed(4)),
        }
      : null,
    vocalMixConfig: { ...(vocalMixConfig || {}) },
    cleanConfig: { ...(cleanCfg || DEFAULT_CLEAN_CONFIG) },
    takes: (vocalTakes || []).map((tk) => ({
      id: tk.id,
      name: tk.name,
      file: takeFilesMap?.get(tk.id) || null,
      duration: Number((Number(tk.duration) || 0).toFixed(4)),
      cleaned: Boolean(tk.cleaned),
      cleanCfg: tk.cleanCfg ? { ...tk.cleanCfg } : null,
      createdAt: tk.createdAt || Date.now(),
    })),
    sections: (vocalSections || []).map((s) => ({
      id: s.id,
      label: s.label,
      startTime: Number((Number(s.startTime) || 0).toFixed(4)),
      endTime: Number((Number(s.endTime) || 0).toFixed(4)),
      selectedTakeId: s.selectedTakeId || '',
      pitchSemitones: Number(s.pitchSemitones) || 0,
      pitchCents: Number(s.pitchCents) || 0,
      gainDb: Number(s.gainDb) || 0,
      offsetMs: Number(s.offsetMs) || 0,
      muted: Boolean(s.muted),
      ...(Array.isArray(s.pitchEdits) && s.pitchEdits.length ? { pitchEdits: s.pitchEdits.map((e) => ({ ...e })) } : {}),
    })),
    cutTemplates: Array.isArray(cutTemplates) ? cutTemplates.slice(0, 12) : [],
  };
}

function buildProMixReadmeMd() {
  return `# VERMILION STUDIO — プロMIXスタジオ パッケージ (v4.11.0)

このZIPには、プロMIXスタジオの全ボーカルテイク音声と各種調整パラメーター（JSON）が含まれています。
プロMIXスタジオ上部の「ZIP/JSON読込」からそのまま復元できます。

## ファイル構成
- \`promix_project.json\`: 各種調整パラメーター一式
  - \`vocalMixConfig\`: 自動MIXプリセット・声量・伴奏音量・リバーブ・遅延補正(\`latencyMs\`)・伴奏ボーカルOFF設定
  - \`cleanConfig\`: 簡易クリーニング設定（\`dcRemove\`, \`lowCutHz\`, \`gateThresholdDb\`, \`deEsserAmount\`, \`normalize\`）
  - \`takes[]\`: 各テイクのファイル参照・名前・クリーニング適用状態（\`cleaned\`, \`cleanCfg\`）
  - \`sections[]\`: 切り出しフレーズ区間（\`startTime\`, \`endTime\`, 採用テイク \`selectedTakeId\`, ピッチシフト \`pitchSemitones\` / \`pitchCents\`, 音量 \`gainDb\`, タイミング \`offsetMs\`, \`muted\`）
  - \`cutTemplates[]\`: 保存済み切り出しタイミングテンプレート
- \`takes/*\`: 各テイクの原音音声ファイル（読込時に \`cleaned: true\` のテイクは \`cleanCfg\` を自動再適用し、「原音に戻す」も利用可能）
`;
}


export function ProMixModal({
  isOpen,
  onClose,
  audioData,
  vocalTakes = [],
  setVocalTakes,
  vocalSections = [],
  setVocalSections,
  vocalMixConfig,
  setVocalMixConfig,
  onOpenVocalRec,
  onRecordSection,
  onApplyCompMaster,
  onApplyJsonText,
  vocalReview = null,
  setVocalReview,
  // v6.20.35: app-wide playback-start guard (load / restore settling)
  guardPlaybackStart,
}) {
  const [tab, setTab] = useState('takes'); // 'takes' | 'slice' | 'comp'
  // v6.18.45: AIの確認依頼が届いたら「聞き比べ・採用」タブ（確認画面のある所）を開く
  useEffect(() => {
    if (vocalReview?.nonce && vocalReview.items?.length) setTab('comp');
  }, [vocalReview?.nonce]);
  const [selectedTakeId, setSelectedTakeId] = useState('');
  const [cleanCfg, setCleanCfg] = useState(() => ({ ...DEFAULT_CLEAN_CONFIG }));
  const [cursorTime, setCursorTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playingTag, setPlayingTag] = useState('');
  const [auditionWithBgm, setAuditionWithBgm] = useState(true);
  const [auditionWithAutoMix, setAuditionWithAutoMix] = useState(true);
  const [loopSectionAudition, setLoopSectionAudition] = useState(false);
  const [autoPlayOnNudge, setAutoPlayOnNudge] = useState(true);
  const [expandedSectionId, setExpandedSectionId] = useState(null);
  const [cutTemplates, setCutTemplates] = useState(() => loadSavedCutTemplates());
  const [templateName, setTemplateName] = useState('');
  const [notice, setNotice] = useState(null);
  const [ioState, setIoState] = useState({ active: false, progress: 0, label: '' });

  const actxRef = useRef(null);
  const activeNodesRef = useRef([]);
  const rafRef = useRef(null);
  const wallStartRef = useRef(0);
  const playOffsetRef = useRef(0);
  const playEndRef = useRef(0);
  const loopFnRef = useRef(null);

  const duration = Math.max(0.5, Number(audioData?.duration) || Number(vocalTakes[0]?.duration) || 10);

  const stopAudio = useCallback(() => {
    loopFnRef.current = null;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeNodesRef.current.length > 0) {
      activeNodesRef.current.forEach((n) => {
        try { n.stop?.(); } catch (_) {}
        try { n.disconnect?.(); } catch (_) {}
      });
      activeNodesRef.current = [];
    }
    setIsPlaying(false);
    setPlayingTag('');
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopAudio();
    } else {
      setNotice(null);
      if (vocalTakes.length > 0 && (!selectedTakeId || !vocalTakes.some((t) => t.id === selectedTakeId))) {
        setSelectedTakeId(vocalTakes[0].id);
      }
      if (vocalTakes.length > 0 && vocalSections.length === 0) {
        setVocalSections?.(buildSectionsFromCutPoints([0, Number(duration.toFixed(2))], vocalTakes[0].id));
      }
    }
  }, [isOpen, vocalTakes.length]);

  useEffect(() => {
    return () => stopAudio();
  }, [stopAudio]);

  const takeMap = useMemo(() => {
    const m = new Map();
    vocalTakes.forEach((t) => m.set(t.id, t));
    return m;
  }, [vocalTakes]);

  const activeTake = takeMap.get(selectedTakeId) || vocalTakes[0] || null;

  if (!isOpen) return null;

  const ensureAudioCtx = async () => {
    if (!actxRef.current) {
      actxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    }
    // v8.1.13: 着信後の 'interrupted' でも resume し、宣言も置き直す。
    await ensureAudioContextRunning(actxRef.current);
    return actxRef.current;
  };

  // Play BGM + a given vocal AudioBuffer over [startSec..endSec]
  const playSegmentAudition = async ({
    vocalBuffer,
    vocalIsPreSliced = false,
    startSec = 0,
    endSec = duration,
    offsetMs = 0,
    withBgm = auditionWithBgm,
    withAutoMix = auditionWithAutoMix,
    tag = '試聴中',
    enableLoop = false,
  }) => {
    // v6.20.35: no auditions while a load / restore is settling
    // (every audition path, including the loop restart, funnels
    // through here).
    if (guardPlaybackStart && !guardPlaybackStart('プロMIX試聴')) return;
    stopAudio();
    const actx = await ensureAudioCtx();
    const s = Math.max(0, Math.min(duration - 0.05, Number(startSec) || 0));
    const e = Math.max(s + 0.05, Math.min(duration, Number(endSec) || duration));
    const span = e - s;
    const now = actx.currentTime + 0.03;
    const nodes = [];

    // BGM track (v6.20.6: 遅延登録のメイン音源は試聴前にデコードする。
    // v6.20.32: 区間形式では全体デコード＋連結バッファ保持をせず、試聴範囲
    // [s, e) に重なる区間だけをデコードして、区間ごとのソースを従来と同じ
    // ゲイン／ボーカルキャンセルチェーンへ流す。単一バッファが既にある
    // 場合と従来形式は従来通り)
    if (withBgm && audioData) {
      const segWins =
        !audioData.audioBuffer && getMainSegments(audioData)
          ? await decodeMainSegmentWindow(audioData, s, e)
          : null;
      if (!audioData.audioBuffer && !segWins) await ensureMainAudioBuffer(audioData);
      const bgmBuffer = audioData.audioBuffer || null;
      if (bgmBuffer || (segWins && segWins.length > 0)) {
        const bgmGain = actx.createGain();
        bgmGain.gain.value = Math.max(0, Math.min(2, Number(vocalMixConfig?.bgmVolume ?? 0.82)));
        bgmGain.connect(actx.destination);
        nodes.push(bgmGain);
        let vc = null;
        const routeBgmSource = (src, channels) => {
          if (vocalMixConfig?.bgmVocalCancel) {
            if (!vc) {
              vc = buildBgmVocalCancelChain(actx, channels >= 2);
              vc.output.connect(bgmGain);
              nodes.push(vc.input, vc.output);
            }
            src.connect(vc.input);
          } else {
            src.connect(bgmGain);
          }
        };
        if (bgmBuffer) {
          const bgmSrc = actx.createBufferSource();
          bgmSrc.buffer = bgmBuffer;
          routeBgmSource(bgmSrc, bgmBuffer.numberOfChannels || 1);
          bgmSrc.start(now, s, span);
          nodes.push(bgmSrc);
        } else {
          for (const w of segWins) {
            const segSrc = actx.createBufferSource();
            segSrc.buffer = w.buffer;
            routeBgmSource(segSrc, w.buffer.numberOfChannels || 1);
            segSrc.start(now + (w.from - s), w.from - w.segmentStart, w.to - w.from);
            nodes.push(segSrc);
          }
        }
      }
    }

    // Vocal track
    if (vocalBuffer) {
      const vSrc = actx.createBufferSource();
      vSrc.buffer = vocalBuffer;

      let outDest = actx.destination;
      if (withAutoMix) {
        const vChain = buildVocalEffectChain(actx, vocalMixConfig || {});
        vSrc.connect(vChain.input);
        vChain.output.connect(actx.destination);
        nodes.push(vChain.input, vChain.output);
      } else {
        const g = actx.createGain();
        g.gain.value = Math.max(0, Math.min(2.5, Number(vocalMixConfig?.vocalVolume ?? 1.15)));
        vSrc.connect(g);
        g.connect(actx.destination);
        nodes.push(g);
      }

      const latSec = ((Number(vocalMixConfig?.latencyMs) || 0) + (Number(offsetMs) || 0)) / 1000;
      if (vocalIsPreSliced) {
        if (latSec >= 0) {
          vSrc.start(now + latSec, 0, Math.min(span, vocalBuffer.duration));
        } else {
          const skip = Math.min(vocalBuffer.duration - 0.02, Math.abs(latSec));
          vSrc.start(now, skip, Math.max(0.02, Math.min(span, vocalBuffer.duration - skip)));
        }
      } else {
        const vStart = Math.max(0, s - latSec);
        const delay = s - latSec < 0 ? Math.abs(s - latSec) : 0;
        if (vStart < vocalBuffer.duration - 0.02) {
          vSrc.start(now + delay, vStart, Math.min(span, vocalBuffer.duration - vStart));
        }
      }
      nodes.push(vSrc);
    }

    activeNodesRef.current = nodes;
    setIsPlaying(true);
    setPlayingTag(tag);
    setCursorTime(s);
    wallStartRef.current = performance.now() + 30;
    playOffsetRef.current = s;
    playEndRef.current = e;

    const restartPayload = { vocalBuffer, vocalIsPreSliced, startSec: s, endSec: e, offsetMs, withBgm, withAutoMix, tag, enableLoop };
    loopFnRef.current = enableLoop ? () => playSegmentAudition(restartPayload) : null;

    const tick = () => {
      const elapsed = Math.max(0, (performance.now() - wallStartRef.current) / 1000);
      const cur = playOffsetRef.current + elapsed;
      if (cur >= playEndRef.current) {
        if (loopFnRef.current) {
          loopFnRef.current();
          return;
        }
        setCursorTime(playEndRef.current);
        stopAudio();
        return;
      }
      setCursorTime(cur);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  // --- TAB 1 ACTIONS: Import Take & Cleaning ---
  const handleAddTakeFromFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopAudio();
    try {
      setNotice({ type: 'info', text: `音声ファイルをテイクとして読み込み中: ${file.name}` });
      const arr = await file.arrayBuffer();
      const decCtx = new (window.AudioContext || window.webkitAudioContext)();
      let decoded;
      try {
        decoded = await decCtx.decodeAudioData(arr.slice(0));
      } finally {
        await decCtx.close().catch(() => {});
      }
      const peaks = extractPeaks(decoded, 160);
      const nextNum = vocalTakes.length + 1;
      const newTake = {
        id: `take-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: `Take ${nextNum} (${file.name.replace(/\.[^.]+$/, '').slice(0, 14)})`,
        rawAudioBuffer: decoded,
        audioBuffer: decoded,
        peaks,
        duration: decoded.duration,
        cleaned: false,
        cleanCfg: null,
        createdAt: Date.now(),
      };
      setVocalTakes?.((prev) => [...prev, newTake]);
      setSelectedTakeId(newTake.id);
      if (vocalSections.length === 0) {
        setVocalSections?.(buildSectionsFromCutPoints([0, Number(duration.toFixed(2))], newTake.id));
      }
      setNotice({
        type: 'success',
        text: `「${newTake.name}」を追加しました（既存の切り出しタイミング ${vocalSections.length || 1}区間 にも即座に対応済み）`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: `読込エラー: ${err.message}` });
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyCleaning = (targetMode = 'selected') => {
    stopAudio();
    const targets = targetMode === 'all' ? vocalTakes : activeTake ? [activeTake] : [];
    if (targets.length === 0) return;
    const targetIdSet = new Set(targets.map((t) => t.id));
    setVocalTakes?.((prev) =>
      prev.map((tk) => {
        if (!targetIdSet.has(tk.id)) return tk;
        const src = tk.rawAudioBuffer || tk.audioBuffer;
        const cleanedBuf = cleanVocalAudioBuffer(src, cleanCfg);
        return {
          ...tk,
          audioBuffer: cleanedBuf,
          peaks: extractPeaks(cleanedBuf, 160),
          cleaned: true,
          cleanCfg: { ...cleanCfg },
        };
      })
    );
    setNotice({
      type: 'success',
      text:
        targetMode === 'all'
          ? `全${targets.length}テイクに簡易クリーニングを適用しました！`
          : `「${activeTake.name}」に簡易クリーニングを適用しました！`,
    });
  };

  const handleRevertCleaning = (takeId) => {
    stopAudio();
    setVocalTakes?.((prev) =>
      prev.map((tk) => {
        if (tk.id !== takeId || !tk.rawAudioBuffer) return tk;
        return {
          ...tk,
          audioBuffer: tk.rawAudioBuffer,
          peaks: extractPeaks(tk.rawAudioBuffer, 160),
          cleaned: false,
          cleanCfg: null,
        };
      })
    );
    setNotice({ type: 'info', text: 'クリーニング前の原音に戻しました' });
  };

  // --- TAB 2 ACTIONS: Slicing & Timing Reuse ---
  const getCurrentCutPoints = () => {
    if (vocalSections.length === 0) return [0, Number(duration.toFixed(2))];
    const pts = [0];
    vocalSections.forEach((s) => {
      pts.push(Number(s.startTime.toFixed(2)));
      pts.push(Number(s.endTime.toFixed(2)));
    });
    pts.push(Number(duration.toFixed(2)));
    return Array.from(new Set(pts)).sort((a, b) => a - b);
  };

  const handleSplitAtCursor = () => {
    const t = Number(cursorTime.toFixed(2));
    if (t <= 0.15 || t >= duration - 0.15) {
      setNotice({ type: 'error', text: '曲の端すぎます。もう少し内側で分割してください。' });
      return;
    }
    const pts = getCurrentCutPoints();
    if (pts.some((p) => Math.abs(p - t) < 0.2)) {
      setNotice({ type: 'info', text: '近くにすでに分割点があります。' });
      return;
    }
    const nextPts = [...pts, t].sort((a, b) => a - b);
    const defTake = vocalTakes[0]?.id || '';
    setVocalSections?.(buildSectionsFromCutPoints(nextPts, defTake, vocalSections));
    setNotice({ type: 'success', text: `${t.toFixed(2)}秒の位置で全テイク共通の切り出しポイントを追加しました！` });
  };

  const handleAutoDetectSlices = () => {
    const refBuf = activeTake?.audioBuffer || vocalTakes[0]?.audioBuffer || audioData?.audioBuffer;
    if (!refBuf) return;
    const pts = detectPhraseCutPoints(refBuf, { maxSections: 12, minSectionSec: 3.0 });
    const clampedPts = pts.map((p) => Math.min(Number(duration.toFixed(2)), p));
    if (clampedPts[clampedPts.length - 1] < duration - 0.2) clampedPts.push(Number(duration.toFixed(2)));
    const defTake = activeTake?.id || vocalTakes[0]?.id || '';
    const built = buildSectionsFromCutPoints(clampedPts, defTake, []);
    setVocalSections?.(built);
    setNotice({
      type: 'success',
      text: `無音区間から自動で ${built.length} フレーズに切り出しました（全テイク共通タイミングで使い回し可能）`,
    });
  };

  const handleEvenSplit = (count) => {
    const pts = [0];
    for (let i = 1; i < count; i++) {
      pts.push(Number(((duration * i) / count).toFixed(2)));
    }
    pts.push(Number(duration.toFixed(2)));
    const defTake = activeTake?.id || vocalTakes[0]?.id || '';
    setVocalSections?.(buildSectionsFromCutPoints(pts, defTake, vocalSections));
    setNotice({ type: 'success', text: `${count}区間に均等切り出ししました` });
  };

  const handleMergeWithPrev = (idx) => {
    if (idx <= 0 || idx >= vocalSections.length) return;
    const prevSec = vocalSections[idx - 1];
    const curSec = vocalSections[idx];
    const next = vocalSections.slice();
    next.splice(idx - 1, 2, {
      ...prevSec,
      endTime: curSec.endTime,
    });
    setVocalSections?.(next);
  };

  const handlePlaySliceSection = (sec, overrideStart = null, overrideEnd = null) => {
    if (!sec) return;
    const tag = `SLICE_SEC_${sec.id}`;
    if (overrideStart === null && overrideEnd === null && isPlaying && playingTag === tag) {
      stopAudio();
      return;
    }
    const s = overrideStart !== null ? overrideStart : sec.startTime;
    const e = overrideEnd !== null ? overrideEnd : sec.endTime;
    playSegmentAudition({
      vocalBuffer: activeTake?.audioBuffer || null,
      vocalIsPreSliced: false,
      startSec: s,
      endSec: e,
      withBgm: auditionWithBgm,
      withAutoMix: auditionWithAutoMix,
      tag,
    });
  };

  const handleNudgeSectionBoundary = (idx, edge, deltaSec) => {
    if (idx < 0 || idx >= vocalSections.length) return;
    const minSpan = 0.15;
    if (edge === 'start') {
      if (idx <= 0) return;
      const prevSec = vocalSections[idx - 1];
      const curSec = vocalSections[idx];
      const minT = prevSec.startTime + minSpan;
      const maxT = curSec.endTime - minSpan;
      const nextT = Number(Math.max(minT, Math.min(maxT, curSec.startTime + deltaSec)).toFixed(2));
      if (Math.abs(nextT - curSec.startTime) < 0.001) return;
      const nextList = vocalSections.map((s, i) => {
        if (i === idx - 1) return { ...s, endTime: nextT };
        if (i === idx) return { ...s, startTime: nextT };
        return s;
      });
      setVocalSections?.(nextList);
      setCursorTime(nextT);
      if (autoPlayOnNudge) {
        handlePlaySliceSection(curSec, nextT, curSec.endTime);
      }
    } else if (edge === 'end') {
      if (idx >= vocalSections.length - 1) return;
      const curSec = vocalSections[idx];
      const nextSec = vocalSections[idx + 1];
      const minT = curSec.startTime + minSpan;
      const maxT = nextSec.endTime - minSpan;
      const nextT = Number(Math.max(minT, Math.min(maxT, curSec.endTime + deltaSec)).toFixed(2));
      if (Math.abs(nextT - curSec.endTime) < 0.001) return;
      const nextList = vocalSections.map((s, i) => {
        if (i === idx) return { ...s, endTime: nextT };
        if (i === idx + 1) return { ...s, startTime: nextT };
        return s;
      });
      setVocalSections?.(nextList);
      setCursorTime(nextT);
      if (autoPlayOnNudge) {
        const previewFrom = Math.max(curSec.startTime, Number((nextT - 1.5).toFixed(2)));
        handlePlaySliceSection(curSec, previewFrom, nextT);
      }
    }
  };

  const handleSaveCutTemplate = () => {
    const pts = getCurrentCutPoints();
    const name =
      templateName.trim() ||
      `${(audioData?.name || '曲').replace(/\.[^.]+$/, '').slice(0, 14)} (${vocalSections.length}区間)`;
    const entry = {
      id: `ctpl-${Date.now()}`,
      name,
      cutPoints: pts,
      labels: vocalSections.map((s) => s.label),
      savedAt: Date.now(),
    };
    const nextList = [entry, ...cutTemplates.filter((t) => t.name !== name)].slice(0, 12);
    setCutTemplates(nextList);
    saveCutTemplates(nextList);
    setTemplateName('');
    setNotice({ type: 'success', text: `切り出しタイミング「${name}」を保存しました（別テイクや次回作業でもワンタップで使い回せます）` });
  };

  const handleApplyCutTemplate = (tpl) => {
    const clampedPts = (tpl.cutPoints || []).filter((p) => p <= duration + 0.05).map((p) => Math.min(Number(duration.toFixed(2)), p));
    if (clampedPts.length < 2) return;
    if (clampedPts[clampedPts.length - 1] < duration - 0.2) clampedPts.push(Number(duration.toFixed(2)));
    const defTake = activeTake?.id || vocalTakes[0]?.id || '';
    const built = buildSectionsFromCutPoints(clampedPts, defTake, vocalSections).map((s, idx) => ({
      ...s,
      label: tpl.labels?.[idx] || s.label,
    }));
    setVocalSections?.(built);
    setNotice({ type: 'success', text: `タイミングテンプレート「${tpl.name}」(${built.length}区間) を全テイクへ適用しました！` });
  };

  // --- TAB 3 ACTIONS: Comping, Pitch Shift & Master Bounce ---
  const updateSection = (secId, patch) => {
    setVocalSections?.((prev) => prev.map((s) => (s.id === secId ? { ...s, ...patch } : s)));
  };

  const handleAuditionTakeInSection = (sec, takeObj, applySectionFx = false) => {
    if (!sec || !takeObj?.audioBuffer) return;
    const tag = `${sec.label} / ${takeObj.name}`;
    if (isPlaying && playingTag === tag) {
      stopAudio();
      return;
    }
    const segBuf = extractAndPitchShiftSegment(
      takeObj.audioBuffer,
      sec.startTime,
      sec.endTime,
      applySectionFx
        ? {
            semitones: sec.pitchSemitones || 0,
            cents: sec.pitchCents || 0,
            gainDb: sec.gainDb || 0,
            centsAt: buildSectionCentsCurve(sec),
          }
        : { semitones: 0, cents: 0, gainDb: 0 }
    );
    playSegmentAudition({
      vocalBuffer: segBuf,
      vocalIsPreSliced: true,
      startSec: sec.startTime,
      endSec: sec.endTime,
      offsetMs: applySectionFx ? sec.offsetMs || 0 : 0,
      withBgm: auditionWithBgm,
      withAutoMix: auditionWithAutoMix,
      tag,
      enableLoop: loopSectionAudition,
    });
  };

  const handlePlayFullCompMaster = () => {
    if (isPlaying && playingTag === 'MASTER_COMP') {
      stopAudio();
      return;
    }
    if (vocalTakes.length === 0) return;
    const masterBuf = renderCompMasterVocalBuffer({
      takes: vocalTakes,
      sections: vocalSections,
      totalDuration: duration,
      sampleRate: audioData?.audioBuffer?.sampleRate || 48000,
    });
    playSegmentAudition({
      vocalBuffer: masterBuf,
      vocalIsPreSliced: false,
      startSec: 0,
      endSec: duration,
      offsetMs: 0,
      withBgm: auditionWithBgm,
      withAutoMix: auditionWithAutoMix,
      tag: 'MASTER_COMP',
      enableLoop: false,
    });
  };

  // --- v4.11.0 PRO MIX ZIP / JSON EXPORT & IMPORT ---
  const handleExportProMixJson = () => {
    try {
      const payload = buildProMixSettingsJson({
        audioData,
        vocalMixConfig,
        cleanCfg,
        vocalTakes,
        vocalSections,
        cutTemplates,
      });
      const jsonText = JSON.stringify(payload, null, 2) + '\n';
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const slug = sanitizeProMixSlug(audioData?.name, 'promix');
      const fileName = `vermilion_promix_settings_${slug}_${makeProMixTimestamp()}.json`;
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setNotice({
        type: 'success',
        text: `調整設定JSONを書き出しました (${fileName} | ${vocalSections.length}区間・ピッチ/音量/MIX/クリーニング設定)`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: `JSON書出エラー: ${err.message}` });
    }
  };

  const handleExportProMixZip = async () => {
    if (ioState.active) return;
    stopAudio();
    const yieldUi = () => new Promise((r) => setTimeout(r, 0));
    setIoState({ active: true, progress: 0.05, label: 'プロMIX ZIPを準備中...' });
    try {
      const zip = new JSZip();
      const takesFolder = zip.folder('takes');
      const takeFilesMap = new Map();
      const usedNames = new Set();
      const total = Math.max(1, vocalTakes.length);

      for (let i = 0; i < vocalTakes.length; i++) {
        const tk = vocalTakes[i];
        const srcBuf = tk.rawAudioBuffer || tk.audioBuffer;
        if (!srcBuf) continue;
        const baseProg = 0.08 + (i / total) * 0.68;
        setIoState({
          active: true,
          progress: baseProg,
          label: `テイク音声を変換中 (${i + 1}/${vocalTakes.length}): ${tk.name}`,
        });
        await yieldUi();

        let blob = null;
        let ext = 'm4a';
        try {
          blob = await encodeAudioBufferToM4aBlob(srcBuf, { bitrate: 192_000 });
        } catch (_) {
          blob = null;
        }
        if (!blob) {
          blob = audioBufferToWavBlob(srcBuf);
          ext = 'wav';
        }

        const safeName = sanitizeProMixSlug(tk.name, `take_${i + 1}`);
        let fname = `${String(i + 1).padStart(2, '0')}_${safeName}.${ext}`;
        let dup = 2;
        while (usedNames.has(fname)) {
          fname = `${String(i + 1).padStart(2, '0')}_${safeName}_${dup}.${ext}`;
          dup++;
        }
        usedNames.add(fname);
        takesFolder.file(fname, blob);
        takeFilesMap.set(tk.id, `takes/${fname}`);
      }

      setIoState({ active: true, progress: 0.80, label: '調整JSON (promix_project.json) を生成中...' });
      await yieldUi();

      const payload = buildProMixSettingsJson({
        audioData,
        vocalMixConfig,
        cleanCfg,
        vocalTakes,
        vocalSections,
        cutTemplates,
        takeFilesMap,
      });
      zip.file('promix_project.json', JSON.stringify(payload, null, 2) + '\n');
      zip.file('README_PROMIX.md', buildProMixReadmeMd());

      setIoState({ active: true, progress: 0.86, label: 'ZIPアーカイブを圧縮中...' });
      await yieldUi();

      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
        (meta) => {
          if (meta && typeof meta.percent === 'number') {
            setIoState({
              active: true,
              progress: 0.86 + (meta.percent / 100) * 0.13,
              label: `ZIPアーカイブを圧縮中... ${Math.round(meta.percent)}%`,
            });
          }
        }
      );

      const slug = sanitizeProMixSlug(audioData?.name, 'promix');
      const fileName = `vermilion_promix_${slug}_${makeProMixTimestamp()}.zip`;
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();

      const mb = (zipBlob.size / (1024 * 1024)).toFixed(2);
      setNotice({
        type: 'success',
        text: `プロMIX ZIPを保存しました (${fileName} | ${mb}MB / ${vocalTakes.length}テイク / ${vocalSections.length}区間＋全調整JSON)`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: `ZIP保存エラー: ${err.message}` });
    } finally {
      setIoState({ active: false, progress: 0, label: '' });
    }
  };

  const applyProMixSettingsPayload = (parsed, restoredTakesList) => {
    if (parsed.vocalMixConfig && typeof parsed.vocalMixConfig === 'object') {
      setVocalMixConfig?.((prev) => ({ ...prev, ...parsed.vocalMixConfig }));
    }
    if (parsed.cleanConfig && typeof parsed.cleanConfig === 'object') {
      setCleanCfg((prev) => ({ ...prev, ...parsed.cleanConfig }));
    }
    if (Array.isArray(parsed.cutTemplates) && parsed.cutTemplates.length > 0) {
      setCutTemplates((prev) => {
        const byName = new Map();
        [...parsed.cutTemplates, ...prev].forEach((t) => {
          if (t && t.name && Array.isArray(t.cutPoints) && !byName.has(t.name)) {
            byName.set(t.name, t);
          }
        });
        const merged = Array.from(byName.values()).slice(0, 12);
        saveCutTemplates(merged);
        return merged;
      });
    }

    const takesForResolve = restoredTakesList || vocalTakes;
    const takeIdSet = new Set(takesForResolve.map((t) => t.id));
    const takeNameMap = new Map(takesForResolve.map((t) => [String(t.name || '').trim().toLowerCase(), t.id]));
    const fallbackTakeId = takesForResolve[0]?.id || '';

    if (Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      const normalizedSecs = parsed.sections
        .filter((s) => s && typeof s === 'object')
        .map((s, idx) => {
          const st = Math.max(0, Number(s.startTime) || 0);
          const en = Math.max(st + 0.05, Number(s.endTime) || Math.min(duration, st + 5));
          let resolvedTakeId = s.selectedTakeId || '';
          if (resolvedTakeId && !takeIdSet.has(resolvedTakeId)) {
            const matchedMeta = (parsed.takes || []).find((mt) => mt.id === resolvedTakeId);
            const byName = matchedMeta?.name ? takeNameMap.get(String(matchedMeta.name).trim().toLowerCase()) : null;
            resolvedTakeId = byName || fallbackTakeId;
          }
          if (!resolvedTakeId) resolvedTakeId = fallbackTakeId;
          return {
            id: s.id || `vsec-${Date.now()}-${idx}`,
            label: s.label || `フレーズ ${idx + 1}`,
            startTime: Number(st.toFixed(4)),
            endTime: Number(en.toFixed(4)),
            selectedTakeId: resolvedTakeId,
            pitchSemitones: Math.max(-12, Math.min(12, Math.round(Number(s.pitchSemitones) || 0))),
            pitchCents: Math.max(-100, Math.min(100, Math.round(Number(s.pitchCents) || 0))),
            gainDb: Math.max(-12, Math.min(12, Number(s.gainDb) || 0)),
            offsetMs: Math.max(-150, Math.min(150, Math.round(Number(s.offsetMs) || 0))),
            muted: Boolean(s.muted),
            pitchEdits: normalizePitchEdits(s.pitchEdits, { startTime: st, endTime: en }),
          };
        })
        .sort((a, b) => a.startTime - b.startTime);
      setVocalSections?.(normalizedSecs);
    }
  };

  const handleImportProMixFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopAudio();
    const yieldUi = () => new Promise((r) => setTimeout(r, 0));
    const isJson = /\.json$/i.test(file.name) || (file.type && file.type.toLowerCase().includes('json'));

    try {
      if (isJson) {
        setIoState({ active: true, progress: 0.4, label: `調整JSONを読み込み中: ${file.name}` });
        await yieldUi();
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('有効なJSONオブジェクトではありません');
        }

        // Re-apply per-take cleaning settings if matching takes exist
        let updatedTakes = vocalTakes;
        if (Array.isArray(parsed.takes) && vocalTakes.length > 0) {
          const metaById = new Map(parsed.takes.map((t) => [t.id, t]));
          const metaByName = new Map(parsed.takes.map((t) => [String(t.name || '').trim().toLowerCase(), t]));
          updatedTakes = vocalTakes.map((tk) => {
            const m = metaById.get(tk.id) || metaByName.get(String(tk.name || '').trim().toLowerCase());
            if (!m) return tk;
            const raw = tk.rawAudioBuffer || tk.audioBuffer;
            if (m.cleaned && m.cleanCfg && raw) {
              const cleanedBuf = cleanVocalAudioBuffer(raw, m.cleanCfg);
              return {
                ...tk,
                name: m.name || tk.name,
                audioBuffer: cleanedBuf,
                peaks: extractPeaks(cleanedBuf, 160),
                cleaned: true,
                cleanCfg: { ...m.cleanCfg },
              };
            }
            if (m.cleaned === false && tk.rawAudioBuffer) {
              return {
                ...tk,
                name: m.name || tk.name,
                audioBuffer: tk.rawAudioBuffer,
                peaks: extractPeaks(tk.rawAudioBuffer, 160),
                cleaned: false,
                cleanCfg: null,
              };
            }
            return { ...tk, name: m.name || tk.name };
          });
          setVocalTakes?.(updatedTakes);
        }

        applyProMixSettingsPayload(parsed, updatedTakes);
        setNotice({
          type: 'success',
          text: `調整設定JSONを適用しました (${file.name} | 区間${parsed.sections?.length || 0}件・MIX/クリーニング設定反映)`,
        });
        return;
      }

      // ZIP Import
      setIoState({ active: true, progress: 0.08, label: `プロMIX ZIPを展開中: ${file.name}` });
      await yieldUi();
      const zip = await JSZip.loadAsync(file);

      let jsonEntry = zip.file('promix_project.json');
      let baseDir = '';
      if (!jsonEntry) {
        const cand = Object.keys(zip.files)
          .filter((p) => !zip.files[p].dir && /(^|\/)promix_project\.json$/i.test(p))
          .sort((a, b) => a.length - b.length)[0];
        if (cand) {
          jsonEntry = zip.file(cand);
          const slash = cand.lastIndexOf('/');
          baseDir = slash >= 0 ? cand.slice(0, slash + 1) : '';
        }
      }
      if (!jsonEntry) {
        throw new Error('ZIP内に promix_project.json が見つかりませんでした。');
      }

      const parsed = JSON.parse(await jsonEntry.async('string'));
      const metaTakes = Array.isArray(parsed.takes) ? parsed.takes : [];
      const restoredTakes = [];

      const decCtx = new (window.AudioContext || window.webkitAudioContext)();
      try {
        for (let i = 0; i < metaTakes.length; i++) {
          const mt = metaTakes[i];
          if (!mt || !mt.file) continue;
          const rel = String(mt.file).replace(/^\.\//, '').replace(/^\//, '');
          const entry = zip.file(baseDir ? `${baseDir}${rel}` : rel) || zip.file(rel);
          if (!entry) continue;

          setIoState({
            active: true,
            progress: 0.16 + ((i + 1) / Math.max(1, metaTakes.length)) * 0.68,
            label: `テイク音声を復元中 (${i + 1}/${metaTakes.length}): ${mt.name || rel}`,
          });
          await yieldUi();

          const arr = await entry.async('arraybuffer');
          const rawBuf = await decCtx.decodeAudioData(arr.slice(0));
          const finalBuf =
            mt.cleaned && mt.cleanCfg ? cleanVocalAudioBuffer(rawBuf, mt.cleanCfg) : rawBuf;

          restoredTakes.push({
            id: mt.id || `take-${Date.now()}-${i}`,
            name: mt.name || `Take ${i + 1}`,
            rawAudioBuffer: rawBuf,
            audioBuffer: finalBuf,
            peaks: extractPeaks(finalBuf, 160),
            duration: finalBuf.duration,
            cleaned: Boolean(mt.cleaned && mt.cleanCfg),
            cleanCfg: mt.cleaned && mt.cleanCfg ? { ...mt.cleanCfg } : null,
            createdAt: mt.createdAt || Date.now(),
          });
        }
      } finally {
        await decCtx.close().catch(() => {});
      }

      setIoState({ active: true, progress: 0.92, label: '区間・ピッチ・MIX調整を復元中...' });
      await yieldUi();

      if (restoredTakes.length > 0) {
        setVocalTakes?.(restoredTakes);
        setSelectedTakeId(restoredTakes[0].id);
      }
      applyProMixSettingsPayload(parsed, restoredTakes.length > 0 ? restoredTakes : vocalTakes);

      setNotice({
        type: 'success',
        text: `プロMIX ZIPを復元しました (${file.name} | ${restoredTakes.length}テイク / ${parsed.sections?.length || 0}区間・全調整設定復元)`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: `読込エラー: ${err.message}` });
    } finally {
      setIoState({ active: false, progress: 0, label: '' });
      e.target.value = '';
    }
  };

    const handleCommitMasterToVideo = () => {
    stopAudio();
    if (vocalTakes.length === 0) {
      setNotice({ type: 'error', text: '先に1つ以上のボーカルテイクを取り込んでください。' });
      return;
    }
    const masterBuf = renderCompMasterVocalBuffer({
      takes: vocalTakes,
      sections: vocalSections,
      totalDuration: duration,
      sampleRate: audioData?.audioBuffer?.sampleRate || 48000,
    });
    onApplyCompMaster?.({
      audioBuffer: masterBuf,
      blob: null,
      startOffsetSec: 0,
      duration: masterBuf.duration,
      recordedAt: Date.now(),
      isProMixMaster: true,
    });
  };

  const refPeaks = activeTake?.peaks || audioData?.peaks || [];

  return html`
    <div className="fixed inset-0 z-[100088] bg-black/92 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-3xl max-h-[95dvh] rounded-2xl bg-zinc-900 border border-amber-500/60 shadow-2xl flex flex-col overflow-hidden">
        <!-- Header -->
        <div className="px-3.5 py-2.5 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-amber-500 text-zinc-950 text-[10px] font-black whitespace-nowrap shrink-0 flex items-center gap-1">
              <${Icons.Sliders} className="w-3 h-3" />
              <span>プロMIXスタジオ</span>
            </span>
            <span className="text-[11px] font-mono text-zinc-300 truncate">
              ${vocalTakes.length}テイク / ${vocalSections.length}区間
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick=${() => {
                stopAudio();
                onOpenVocalRec?.();
              }}
              className="px-2 py-1 rounded-lg bg-fuchsia-600/80 hover:bg-fuchsia-500 text-white text-[10px] font-bold whitespace-nowrap flex items-center gap-1"
              title="新しくTakeを録音して追加"
            >
              <${Icons.Mic} className="w-3 h-3" />
              <span>+録音追加</span>
            </button>
            <button
              type="button"
              onClick=${() => {
                stopAudio();
                onClose?.();
              }}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 whitespace-nowrap"
            >
              閉じる
            </button>
          </div>
        </div>

        <!-- v4.11.0 Pro MIX ZIP / JSON I/O Bar -->
        <div className="px-3 py-1.5 bg-zinc-950/85 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
          <span className="text-[10px] text-zinc-400 font-semibold whitespace-nowrap">
            プロMIX保存・読込 (各種調整はJSON書き出し)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled=${ioState.active || (vocalTakes.length === 0 && vocalSections.length === 0)}
              onClick=${handleExportProMixZip}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap flex items-center gap-1 shadow"
              title="全テイク音声＋各種調整JSON (promix_project.json) をZIPで保存"
            >
              <${Icons.FolderArchive} className="w-3 h-3" />
              <span>ZIP保存</span>
            </button>

            <button
              type="button"
              disabled=${ioState.active}
              onClick=${handleExportProMixJson}
              className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap flex items-center gap-1"
              title="切り出し区間・ピッチ・音量・タイミング・クリーニング・自動MIX設定をJSON単体で書き出し"
            >
              <${Icons.Download} className="w-3 h-3" />
              <span>調整JSON書出</span>
            </button>

            <label
              className=${`px-2.5 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap flex items-center gap-1 ${
                ioState.active
                  ? 'bg-zinc-800 border-zinc-700 text-zinc-500 cursor-not-allowed'
                  : 'bg-amber-600 hover:bg-amber-500 border-amber-400/70 text-zinc-950 cursor-pointer shadow'
              }`}
              title="プロMIX ZIP（音声＋調整JSON）または調整設定JSONを読み込んで復元"
            >
              <${Icons.FolderOpen} className="w-3 h-3" />
              <span>ZIP / JSON読込</span>
              <input
                type="file"
                accept=".zip,.json,application/zip,application/json"
                disabled=${ioState.active}
                onChange=${handleImportProMixFile}
                className="hidden"
              />
            </label>
          </div>
        </div>

        ${ioState.active && html`
          <div className="px-3.5 py-2 bg-amber-950/70 border-b border-amber-600/50 space-y-1 shrink-0">
            <div className="flex items-center justify-between text-[11px] font-mono text-amber-200">
              <span className="truncate">${ioState.label || '処理中...'}</span>
              <span className="shrink-0 ml-2 font-bold">${Math.round((ioState.progress || 0) * 100)}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-zinc-900 overflow-hidden">
              <div
                style=${{ width: `${Math.max(4, Math.min(100, Math.round((ioState.progress || 0) * 100)))}%` }}
                className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150"
              />
            </div>
          </div>
        `}

                <!-- 3 Workflow Tabs -->
        <div className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick=${() => setTab('takes')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'takes' ? 'bg-amber-500 text-zinc-950 shadow' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Sparkles} className="w-3.5 h-3.5" />
            <span>1. テイク＆簡易クリーニング (${vocalTakes.length})</span>
          </button>

          <button
            type="button"
            onClick=${() => setTab('slice')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'slice' ? 'bg-sky-600 text-white shadow' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Scissors} className="w-3.5 h-3.5" />
            <span>2. 切り出し＆タイミング使い回し (${vocalSections.length})</span>
          </button>

          <button
            type="button"
            onClick=${() => setTab('comp')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'comp' ? 'bg-emerald-600 text-white shadow' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Star} className="w-3.5 h-3.5" />
            <span>3. 聞き比べ・採用＆ピッチシフト</span>
          </button>
        </div>

        ${notice && html`
          <div
            className=${`px-3.5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
              notice.type === 'error'
                ? 'bg-rose-950/90 border-rose-700/60 text-rose-200'
                : notice.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-700/60 text-emerald-200'
                : 'bg-sky-950/90 border-sky-700/60 text-sky-200'
            }`}
          >
            <span className="leading-snug min-w-0 break-words">${notice.text}</span>
            <button type="button" onClick=${() => setNotice(null)} className="px-2 py-0.5 rounded bg-black/30 text-[10px] shrink-0">
              閉じる
            </button>
          </div>
        `}

        <!-- Body -->
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">

          <!-- ========================================================= -->
          <!-- TAB 1: TAKES MANAGEMENT & VOCAL CLEANING -->
          <!-- ========================================================= -->
          ${tab === 'takes' && html`
            <div className="space-y-3">
              <!-- Take List Header -->
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-amber-200">ボーカルシーン素材（録音テイク一覧）</span>
                <div className="flex items-center gap-1.5">
                  <label className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-bold text-sky-200 cursor-pointer whitespace-nowrap">
                    + 音声からテイク追加
                    <input type="file" accept="audio/*" onChange=${handleAddTakeFromFile} className="hidden" />
                  </label>
                  <button
                    type="button"
                    onClick=${() => {
                      stopAudio();
                      onOpenVocalRec?.();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[11px] font-bold whitespace-nowrap"
                  >
                    🎤 新しく歌って追加
                  </button>
                </div>
              </div>

              ${vocalTakes.length === 0
                ? html`
                    <div className="p-6 rounded-xl bg-zinc-950 border border-zinc-800 text-center space-y-2.5">
                      <p className="text-zinc-300 font-semibold">まだボーカルテイクが取り込まれていません。</p>
                      <p className="text-[11px] text-zinc-400">
                        「歌って動画スタジオ」で録音した後に「＋ ボーカル素材として取込」を押すか、上のボタンから音声を追加してください。
                      </p>
                    </div>
                  `
                : html`
                    <div className="space-y-2">
                      ${vocalTakes.map((tk, idx) => {
                        const isSel = activeTake?.id === tk.id;
                        const isThisPlaying = isPlaying && playingTag === `TAKE_${tk.id}`;
                        return html`
                          <div
                            key=${tk.id}
                            onClick=${() => setSelectedTakeId(tk.id)}
                            className=${`p-2.5 rounded-xl border space-y-2 cursor-pointer transition-colors ${
                              isSel ? 'bg-amber-950/25 border-amber-400/70' : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-zinc-800 text-amber-300 font-mono text-[10px] font-bold shrink-0">
                                #${idx + 1}
                              </span>
                              <input
                                type="text"
                                value=${tk.name}
                                onClick=${(e) => e.stopPropagation()}
                                onChange=${(e) =>
                                  setVocalTakes?.((prev) =>
                                    prev.map((item) => (item.id === tk.id ? { ...item, name: e.target.value } : item))
                                  )
                                }
                                className="flex-1 min-w-[120px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-white font-bold text-xs select-text"
                              />
                              <span className="font-mono text-[10px] text-zinc-400 whitespace-nowrap">
                                ${Number(tk.duration || 0).toFixed(1)}s
                              </span>
                              ${tk.cleaned && html`
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-[9px] font-bold whitespace-nowrap">
                                  ✨ クリーン済
                                </span>
                              `}
                            </div>

                            <!-- Mini waveform bar -->
                            <div className="h-7 bg-zinc-900/90 rounded px-1 flex items-center gap-[1px] overflow-hidden">
                              ${(tk.peaks || []).slice(0, 120).map((p, pi) => html`
                                <div
                                  key=${pi}
                                  style=${{ height: `${Math.max(10, Math.round(p * 100))}%` }}
                                  className=${`flex-1 rounded-sm ${tk.cleaned ? 'bg-emerald-400/70' : 'bg-fuchsia-400/65'}`}
                                />
                              `)}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick=${(e) => {
                                    e.stopPropagation();
                                    if (isThisPlaying) {
                                      stopAudio();
                                    } else {
                                      playSegmentAudition({
                                        vocalBuffer: tk.audioBuffer,
                                        vocalIsPreSliced: false,
                                        startSec: 0,
                                        endSec: Math.min(duration, tk.duration || duration),
                                        withBgm: auditionWithBgm,
                                        withAutoMix: auditionWithAutoMix,
                                        tag: `TAKE_${tk.id}`,
                                      });
                                    }
                                  }}
                                  className=${`px-2.5 py-1 rounded-lg font-bold text-[10px] flex items-center gap-1 ${
                                    isThisPlaying ? 'bg-rose-600 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                  }`}
                                >
                                  ${isThisPlaying ? html`<${Icons.Pause} className="w-3 h-3" />` : html`<${Icons.Play} className="w-3 h-3" />`}
                                  <span>${isThisPlaying ? '停止' : '試聴'}</span>
                                </button>

                                ${tk.cleaned && html`
                                  <button
                                    type="button"
                                    onClick=${(e) => {
                                      e.stopPropagation();
                                      handleRevertCleaning(tk.id);
                                    }}
                                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]"
                                  >
                                    原音に戻す
                                  </button>
                                `}
                              </div>

                              <button
                                type="button"
                                onClick=${guardDelete((e) => {
                                  e.stopPropagation();
                                  stopAudio();
                                  setVocalTakes?.((prev) => prev.filter((item) => item.id !== tk.id));
                                })}
                                data-del-guard="1"
                                className="p-1.5 rounded bg-zinc-900 hover:bg-rose-950 text-rose-400"
                                title="このテイクを削除"
                              >
                                <${Icons.Trash2} className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        `;
                      })}
                    </div>
                  `}

              <!-- Vocal Cleaning Panel -->
              <div className="p-3 rounded-xl bg-zinc-950 border border-emerald-700/50 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-emerald-200 flex items-center gap-1">
                    <${Icons.Wand2} className="w-3.5 h-3.5 text-emerald-400" />
                    <span>録音素材の簡易クリーニング（ノイズ・吹かれ・サ行軽減＆整音）</span>
                  </span>
                  <button
                    type="button"
                    onClick=${() => setCleanCfg({ ...DEFAULT_CLEAN_CONFIG })}
                    className="px-2 py-0.5 rounded bg-emerald-950 hover:bg-emerald-900 border border-emerald-600/60 text-[10px] text-emerald-200 font-bold"
                  >
                    ✨ おすすめ値に戻す
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                      <span>ノイズゲート（無音時の背景ノイズ除去）</span>
                      <span className="font-mono text-emerald-300">
                        ${cleanCfg.gateThresholdDb <= -59.5 ? 'OFF' : `${cleanCfg.gateThresholdDb} dB`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min=${-60}
                      max=${-24}
                      step=${1}
                      value=${cleanCfg.gateThresholdDb}
                      onChange=${(e) => setCleanCfg((p) => ({ ...p, gateThresholdDb: Number(e.target.value) }))}
                      className="w-full accent-emerald-500"
                    />
                  </label>

                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                      <span>ローカット（吹かれ・空調の低音ノイズ除去）</span>
                      <span className="font-mono text-sky-300">
                        ${cleanCfg.lowCutHz < 20 ? 'OFF' : `${cleanCfg.lowCutHz} Hz`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${180}
                      step=${5}
                      value=${cleanCfg.lowCutHz}
                      onChange=${(e) => setCleanCfg((p) => ({ ...p, lowCutHz: Number(e.target.value) }))}
                      className="w-full accent-sky-500"
                    />
                  </label>

                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                      <span>ディエッサー（サ行のキツい歯擦音軽減）</span>
                      <span className="font-mono text-amber-300">${Math.round((cleanCfg.deEsserAmount || 0) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${100}
                      step=${5}
                      value=${Math.round((cleanCfg.deEsserAmount || 0) * 100)}
                      onChange=${(e) => setCleanCfg((p) => ({ ...p, deEsserAmount: Number(e.target.value) / 100 }))}
                      className="w-full accent-amber-500"
                    />
                  </label>

                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800 flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-[11px] font-bold text-zinc-200">自動ノーマライズ（声量揃え）</div>
                      <div className="text-[9px] text-zinc-400">テイク間の音量差を自動で均一化します</div>
                    </div>
                    <input
                      type="checkbox"
                      checked=${Boolean(cleanCfg.normalize)}
                      onChange=${(e) => setCleanCfg((p) => ({ ...p, normalize: e.target.checked }))}
                      className="w-4 h-4 accent-emerald-400 shrink-0"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled=${!activeTake}
                    onClick=${() => handleApplyCleaning('selected')}
                    className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs"
                  >
                    選択テイクにクリーニング適用
                  </button>
                  <button
                    type="button"
                    disabled=${vocalTakes.length === 0}
                    onClick=${() => handleApplyCleaning('all')}
                    className="flex-1 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-xs"
                  >
                    全${vocalTakes.length}テイクに一括クリーニング適用
                  </button>
                </div>
              </div>
            </div>
          `}

          <!-- ========================================================= -->
          <!-- TAB 2: PHRASE SLICING & TIMING REUSE -->
          <!-- ========================================================= -->
          ${tab === 'slice' && html`
            <div className="space-y-3">
              <div className="p-2.5 rounded-xl bg-sky-950/35 border border-sky-600/50 text-[11px] text-sky-100 leading-relaxed">
                ✨ <strong className="text-sky-200">タイミング使い回し対応：</strong>
                ここで設定した切り出しタイミングは <strong>Take 1・Take 2・Take 3... 全テイクに自動で共通適用</strong> されます。
                後から新しいテイクを録り直しても、同じタイミングですぐに聞き比べ・採用できます！
              </div>

              <!-- Interactive Waveform & Section Boundary Bar -->
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-sky-300 font-bold">
                    再生位置: ${cursorTime.toFixed(2)}s / ${duration.toFixed(2)}s
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick=${() => {
                        if (isPlaying && playingTag === 'SLICE_PREVIEW') {
                          stopAudio();
                        } else {
                          playSegmentAudition({
                            vocalBuffer: activeTake?.audioBuffer || null,
                            vocalIsPreSliced: false,
                            startSec: cursorTime >= duration - 0.2 ? 0 : cursorTime,
                            endSec: duration,
                            withBgm: true,
                            withAutoMix: auditionWithAutoMix,
                            tag: 'SLICE_PREVIEW',
                          });
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] flex items-center gap-1"
                    >
                      ${isPlaying && playingTag === 'SLICE_PREVIEW'
                        ? html`<${Icons.Pause} className="w-3.5 h-3.5" />`
                        : html`<${Icons.Play} className="w-3.5 h-3.5" />`}
                      <span>${isPlaying && playingTag === 'SLICE_PREVIEW' ? '停止' : 'ここから再生'}</span>
                    </button>

                    <button
                      type="button"
                      onClick=${handleSplitAtCursor}
                      className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-[11px] flex items-center gap-1 shadow"
                    >
                      <${Icons.Scissors} className="w-3.5 h-3.5" />
                      <span>現在位置で切り出す</span>
                    </button>
                  </div>
                </div>

                <!-- Waveform + Section Blocks -->
                <div
                  onClick=${(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                    setCursorTime(Number((ratio * duration).toFixed(2)));
                  }}
                  className="relative h-20 rounded-lg bg-zinc-900 border border-zinc-700 overflow-hidden cursor-pointer"
                >
                  <!-- Section colored overlays -->
                  ${vocalSections.map((sec, idx) => {
                    const leftPct = (sec.startTime / duration) * 100;
                    const widthPct = Math.max(0.5, ((sec.endTime - sec.startTime) / duration) * 100);
                    return html`
                      <div
                        key=${sec.id}
                        style=${{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          backgroundColor: SECTION_COLORS[idx % SECTION_COLORS.length],
                        }}
                        className="absolute inset-y-0 border-r border-white/60 pointer-events-none flex items-start p-0.5"
                      >
                        <span className="text-[9px] font-bold text-white drop-shadow truncate">${sec.label}</span>
                      </div>
                    `;
                  })}

                  <!-- Waveform bars -->
                  <div className="absolute inset-0 flex items-center gap-[1px] px-0.5 pointer-events-none opacity-80">
                    ${refPeaks.slice(0, 140).map((p, idx) => html`
                      <div
                        key=${idx}
                        style=${{ height: `${Math.max(8, Math.round(p * 88))}%` }}
                        className="flex-1 bg-white/75 rounded-sm"
                      />
                    `)}
                  </div>

                  <!-- Playhead -->
                  <div
                    style=${{ left: `${Math.max(0, Math.min(100, (cursorTime / duration) * 100))}%` }}
                    className="absolute inset-y-0 w-0.5 bg-amber-300 shadow-[0_0_8px_#fcd34d] pointer-events-none"
                  />
                </div>

                <!-- Fine Seek Slider -->
                <input
                  type="range"
                  min=${0}
                  max=${Number(duration.toFixed(2))}
                  step=${0.05}
                  value=${Math.min(duration, cursorTime)}
                  onChange=${(e) => setCursorTime(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />

                <!-- Auto-Slice & Quick Even Split Buttons -->
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick=${handleAutoDetectSlices}
                    className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] flex items-center gap-1"
                  >
                    <${Icons.Wand2} className="w-3 h-3" />
                    <span>無音から自動切り出し</span>
                  </button>
                  ${[4, 8, 12].map((n) => html`
                    <button
                      key=${n}
                      type="button"
                      onClick=${() => handleEvenSplit(n)}
                      className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-semibold"
                    >
                      ${n}等分
                    </button>
                  `)}
                  <button
                    type="button"
                    onClick=${() =>
                      setVocalSections?.(buildSectionsFromCutPoints([0, Number(duration.toFixed(2))], activeTake?.id || vocalTakes[0]?.id || ''))
                    }
                    className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-rose-950 border border-zinc-700 text-zinc-400 hover:text-rose-300 text-[10px] ml-auto"
                  >
                    分割をリセット
                  </button>
                </div>
              </div>

              <!-- Timing Template Save / Reuse Box -->
              <div className="p-3 rounded-xl bg-zinc-950 border border-violet-700/50 space-y-2">
                <div className="font-bold text-violet-200">切り出しタイミングの保存・使い回しテンプレート</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value=${templateName}
                    onChange=${(e) => setTemplateName(e.target.value)}
                    placeholder="テンプレート名（例: Aメロ〜サビ構成）"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-white text-xs select-text"
                  />
                  <button
                    type="button"
                    onClick=${handleSaveCutTemplate}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs whitespace-nowrap shrink-0"
                  >
                    タイミングを保存
                  </button>
                </div>

                ${cutTemplates.length > 0 && html`
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    ${cutTemplates.map((tpl) => html`
                      <div key=${tpl.id} className="flex items-center rounded-lg bg-zinc-900 border border-violet-700/50 overflow-hidden">
                        <button
                          type="button"
                          onClick=${() => handleApplyCutTemplate(tpl)}
                          className="px-2.5 py-1 hover:bg-violet-900/60 text-[10px] font-bold text-violet-200 whitespace-nowrap"
                          title="この切り出しタイミングを全テイクへ即座に適用"
                        >
                          ▶ ${tpl.name}
                        </button>
                        <button
                          type="button"
                          onClick=${guardDelete(() => {
                            const next = cutTemplates.filter((t) => t.id !== tpl.id);
                            setCutTemplates(next);
                            saveCutTemplates(next);
                          })}
                          data-del-guard="1"
                          className="px-1.5 py-1 hover:bg-rose-950 text-zinc-500 hover:text-rose-400 text-[10px]"
                        >
                          ✕
                        </button>
                      </div>
                    `)}
                  </div>
                `}
              </div>

              <!-- Section Boundary List (with Per-Section Play & Boundary Micro-Nudge) -->
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                  <span className="text-[11px] font-bold text-zinc-300">
                    切り出し区間一覧（再生＆境界の微調整）
                  </span>
                  <label className="flex items-center gap-1.5 text-[10px] text-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked=${autoPlayOnNudge}
                      onChange=${(e) => setAutoPlayOnNudge(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>微調整時に自動で即試聴</span>
                  </label>
                </div>

                ${vocalSections.map((sec, idx) => {
                  const isThisPlaying = isPlaying && playingTag === `SLICE_SEC_${sec.id}`;
                  const canNudgeStart = idx > 0;
                  const canNudgeEnd = idx < vocalSections.length - 1;
                  return html`
                    <div
                      key=${sec.id}
                      className=${`p-2.5 rounded-xl border space-y-2 ${
                        isThisPlaying
                          ? 'bg-emerald-950/30 border-emerald-500/70'
                          : 'bg-zinc-950 border-zinc-800'
                      }`}
                    >
                      <!-- Row 1: Color, Label, Time, Play, Cue, Merge -->
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          style=${{ backgroundColor: SECTION_COLORS[idx % SECTION_COLORS.length] }}
                          className="w-3 h-6 rounded shrink-0"
                        />
                        <input
                          type="text"
                          value=${sec.label}
                          onChange=${(e) => updateSection(sec.id, { label: e.target.value })}
                          className="w-28 sm:w-36 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-white font-bold text-[11px] select-text"
                        />
                        <span className="font-mono text-[10px] text-zinc-300 whitespace-nowrap">
                          ${sec.startTime.toFixed(2)}s 〜 ${sec.endTime.toFixed(2)}s (${(sec.endTime - sec.startTime).toFixed(1)}s)
                        </span>
                        <div className="flex items-center gap-1 ml-auto shrink-0">
                          <button
                            type="button"
                            onClick=${() => handlePlaySliceSection(sec)}
                            className=${`px-2.5 py-1 rounded-lg font-bold text-[10px] flex items-center gap-1 whitespace-nowrap ${
                              isThisPlaying
                                ? 'bg-rose-600 text-white'
                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            }`}
                            title="このフレーズ区間だけを再生して切り出し位置を確認"
                          >
                            ${isThisPlaying
                              ? html`<${Icons.Pause} className="w-3 h-3" />`
                              : html`<${Icons.Play} className="w-3 h-3" />`}
                            <span>${isThisPlaying ? '停止' : '再生'}</span>
                          </button>
                          <button
                            type="button"
                            onClick=${() => {
                              stopAudio();
                              onRecordSection?.(sec);
                            }}
                            className="px-2 py-1 rounded-lg bg-fuchsia-600/85 hover:bg-fuchsia-500 text-white font-bold text-[10px] flex items-center gap-0.5 whitespace-nowrap"
                            title="このフレーズ区間だけを歌って新テイクとして追加"
                          >
                            <${Icons.Mic} className="w-3 h-3" />
                            <span>区間録音</span>
                          </button>
                          <button
                            type="button"
                            onClick=${() => setCursorTime(sec.startTime)}
                            className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300 whitespace-nowrap"
                          >
                            頭出し
                          </button>
                          ${idx > 0 && html`
                            <button
                              type="button"
                              onClick=${() => handleMergeWithPrev(idx)}
                              className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-rose-950 text-[10px] text-rose-300 whitespace-nowrap"
                              title="前の区間と結合して境界を消す"
                            >
                              前と結合
                            </button>
                          `}
                        </div>
                      </div>

                      <!-- Row 2: Boundary Micro-Adjustment Buttons (Start & End) -->
                      ${(canNudgeStart || canNudgeEnd) && html`
                        <div className="pt-1.5 border-t border-zinc-800/80 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px]">
                          ${canNudgeStart && html`
                            <div className="flex items-center gap-1">
                              <span className="text-sky-300 font-semibold whitespace-nowrap">開始:</span>
                              ${[-0.1, -0.02, 0.02, 0.1].map((d) => html`
                                <button
                                  key=${`s_${d}`}
                                  type="button"
                                  onClick=${() => handleNudgeSectionBoundary(idx, 'start', d)}
                                  className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-sky-900/70 active:scale-95 border border-zinc-700 font-mono text-zinc-200 whitespace-nowrap"
                                  title=${`開始境界を ${d > 0 ? '+' : ''}${d}秒 微調整`}
                                >
                                  ${d > 0 ? `+${d}` : d}s
                                </button>
                              `)}
                            </div>
                          `}

                          ${canNudgeEnd && html`
                            <div className="flex items-center gap-1">
                              <span className="text-amber-300 font-semibold whitespace-nowrap">終了:</span>
                              ${[-0.1, -0.02, 0.02, 0.1].map((d) => html`
                                <button
                                  key=${`e_${d}`}
                                  type="button"
                                  onClick=${() => handleNudgeSectionBoundary(idx, 'end', d)}
                                  className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-amber-900/70 active:scale-95 border border-zinc-700 font-mono text-zinc-200 whitespace-nowrap"
                                  title=${`終了境界を ${d > 0 ? '+' : ''}${d}秒 微調整`}
                                >
                                  ${d > 0 ? `+${d}` : d}s
                                </button>
                              `)}
                            </div>
                          `}
                        </div>
                      `}
                    </div>
                  `;
                })}
              </div>
            </div>
          `}

          <!-- ========================================================= -->
          <!-- TAB 3: COMPING (A/B/C LISTEN, ADOPT, PITCH SHIFT & GAIN) -->
          <!-- ========================================================= -->
          ${tab === 'comp' && html`
            <div className="space-y-3">
              <${VocalPitchPanel}
                audioData=${audioData}
                vocalTakes=${vocalTakes}
                vocalSections=${vocalSections}
                setVocalSections=${setVocalSections}
                vocalMixConfig=${vocalMixConfig}
                onApplyJsonText=${onApplyJsonText}
                onNotice=${setNotice}
                vocalReview=${vocalReview}
                setVocalReview=${setVocalReview}
                onAudition=${(opt) =>
                  playSegmentAudition({
                    vocalBuffer: opt.vocalBuffer,
                    vocalIsPreSliced: true,
                    startSec: opt.startSec,
                    endSec: opt.endSec,
                    offsetMs: opt.offsetMs || 0,
                    withBgm: opt.withBgm !== false,
                    withAutoMix: auditionWithAutoMix,
                    tag: opt.tag,
                    enableLoop: true,
                  })}
                onStopAudition=${stopAudio}
                playingTag=${isPlaying ? playingTag : ''}
              />
              <!-- Audition Options Bar -->
              <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px] text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked=${auditionWithBgm}
                      onChange=${(e) => setAuditionWithBgm(e.target.checked)}
                      className="accent-sky-400"
                    />
                    <span>伴奏付き</span>
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-cyan-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked=${Boolean(vocalMixConfig?.bgmVocalCancel)}
                      onChange=${(e) => setVocalMixConfig?.((p) => ({ ...p, bgmVocalCancel: e.target.checked }))}
                      className="accent-cyan-400"
                    />
                    <span>伴奏ボーカルOFF</span>
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-fuchsia-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked=${auditionWithAutoMix}
                      onChange=${(e) => setAuditionWithAutoMix(e.target.checked)}
                      className="accent-fuchsia-400"
                    />
                    <span>自動MIX反映</span>
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked=${loopSectionAudition}
                      onChange=${(e) => setLoopSectionAudition(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>区間ループ</span>
                  </label>
                </div>

                ${isPlaying && html`
                  <button
                    type="button"
                    onClick=${stopAudio}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-[10px]"
                  >
                    ■ 試聴停止
                  </button>
                `}
              </div>

              ${vocalTakes.length === 0
                ? html`
                    <div className="p-6 rounded-xl bg-zinc-950 border border-zinc-800 text-center text-zinc-400">
                      先に「1. テイク＆簡易クリーニング」でボーカルテイクを追加してください。
                    </div>
                  `
                : html`
                    <div className="space-y-2.5">
                      ${vocalSections.map((sec, sIdx) => {
                        const chosenTake = takeMap.get(sec.selectedTakeId) || vocalTakes[0];
                        const hasFx =
                          (sec.pitchSemitones || 0) !== 0 ||
                          (sec.pitchCents || 0) !== 0 ||
                          (sec.gainDb || 0) !== 0 ||
                          (sec.offsetMs || 0) !== 0;
                        const isExpanded = expandedSectionId === sec.id;

                        return html`
                          <div
                            key=${sec.id}
                            className=${`p-2.5 rounded-xl border space-y-2 ${
                              sec.muted
                                ? 'bg-zinc-950/50 border-zinc-800 opacity-60'
                                : 'bg-zinc-950 border-zinc-800'
                            }`}
                          >
                            <!-- Section Header -->
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  style=${{ backgroundColor: SECTION_COLORS[sIdx % SECTION_COLORS.length] }}
                                  className="w-2.5 h-5 rounded shrink-0"
                                />
                                <span className="font-bold text-white text-xs truncate">${sec.label}</span>
                                <span className="font-mono text-[10px] text-zinc-400 whitespace-nowrap">
                                  ${sec.startTime.toFixed(1)}s〜${sec.endTime.toFixed(1)}s
                                </span>
                                ${hasFx && html`
                                  <span className="px-1.5 py-0.5 rounded bg-fuchsia-500/20 border border-fuchsia-400/60 text-fuchsia-200 font-mono text-[9px] font-bold whitespace-nowrap">
                                    ${(sec.pitchSemitones || 0) !== 0 ? `${sec.pitchSemitones > 0 ? '+' : ''}${sec.pitchSemitones}半音 ` : ''}
                                    ${(sec.pitchCents || 0) !== 0 ? `${sec.pitchCents > 0 ? '+' : ''}${sec.pitchCents}c ` : ''}
                                    ${(sec.gainDb || 0) !== 0 ? `${sec.gainDb > 0 ? '+' : ''}${sec.gainDb}dB` : ''}
                                  </span>
                                `}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick=${() => {
                                    stopAudio();
                                    onRecordSection?.(sec);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-fuchsia-600/85 hover:bg-fuchsia-500 text-white font-bold text-[10px] flex items-center gap-0.5 whitespace-nowrap"
                                  title="この区間だけを歌い直して新しいテイクとして追加"
                                >
                                  <${Icons.Mic} className="w-3 h-3" />
                                  <span>区間録り直し</span>
                                </button>
                                <button
                                  type="button"
                                  onClick=${() => setExpandedSectionId(isExpanded ? null : sec.id)}
                                  className=${`px-2 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap ${
                                    isExpanded || hasFx
                                      ? 'bg-fuchsia-600/30 border-fuchsia-400 text-fuchsia-100'
                                      : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                                  }`}
                                >
                                  🎛 ピッチ/音量補正 ${isExpanded ? '▲' : '▼'}
                                </button>
                                <button
                                  type="button"
                                  onClick=${() => updateSection(sec.id, { muted: !sec.muted })}
                                  className=${`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                                    sec.muted
                                      ? 'bg-rose-900/70 border-rose-500 text-rose-200'
                                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                                  }`}
                                >
                                  ${sec.muted ? 'ミュート中' : 'M'}
                                </button>
                              </div>
                            </div>

                            <!-- Take A/B/C Comparison & Adopt Pills -->
                            <div className="flex flex-wrap gap-1.5">
                              ${vocalTakes.map((tk) => {
                                const isAdopted = chosenTake?.id === tk.id;
                                const tag = `${sec.label} / ${tk.name}`;
                                const isThisPlaying = isPlaying && playingTag === tag;
                                return html`
                                  <div
                                    key=${tk.id}
                                    className=${`flex items-center rounded-lg border overflow-hidden ${
                                      isAdopted
                                        ? 'bg-emerald-950/60 border-emerald-400 shadow'
                                        : 'bg-zinc-900 border-zinc-800'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick=${() => handleAuditionTakeInSection(sec, tk, isAdopted)}
                                      className=${`px-2 py-1 text-[10px] font-bold flex items-center gap-1 whitespace-nowrap ${
                                        isThisPlaying
                                          ? 'bg-rose-600 text-white'
                                          : 'hover:bg-zinc-800 text-zinc-100'
                                      }`}
                                      title="このテイクのこの区間を試聴して聞き比べる"
                                    >
                                      ${isThisPlaying
                                        ? html`<${Icons.Pause} className="w-2.5 h-2.5" />`
                                        : html`<${Icons.Play} className="w-2.5 h-2.5 text-sky-400" />`}
                                      <span className="max-w-[96px] truncate">${tk.name}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick=${() => updateSection(sec.id, { selectedTakeId: tk.id })}
                                      className=${`px-2 py-1 text-[10px] font-bold border-l whitespace-nowrap flex items-center gap-0.5 ${
                                        isAdopted
                                          ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                                          : 'bg-zinc-950/70 hover:bg-emerald-900/60 text-zinc-400 hover:text-emerald-200 border-zinc-800'
                                      }`}
                                      title="この区間でこのテイクを採用する"
                                    >
                                      <${Icons.Star} className="w-2.5 h-2.5" />
                                      <span>${isAdopted ? '採用中' : '採用'}</span>
                                    </button>
                                  </div>
                                `;
                              })}
                            </div>

                            <!-- Expanded Pitch Shift, Gain & Timing Fine-Tuning -->
                            ${isExpanded && html`
                              <div className="pt-2 border-t border-zinc-800 space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <!-- Semitone Pitch Shift -->
                                  <div className="bg-zinc-900 p-2 rounded-lg border border-fuchsia-700/40 space-y-1">
                                    <div className="flex items-center justify-between text-[10px]">
                                      <span className="text-fuchsia-200 font-bold">ピッチシフト（半音・尺維持）</span>
                                      <span className="font-mono text-white font-bold">
                                        ${(sec.pitchSemitones || 0) > 0 ? '+' : ''}${sec.pitchSemitones || 0} 半音
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min=${-12}
                                      max=${12}
                                      step=${1}
                                      value=${sec.pitchSemitones || 0}
                                      onChange=${(e) => updateSection(sec.id, { pitchSemitones: Number(e.target.value) })}
                                      className="w-full accent-fuchsia-500"
                                    />
                                    <div className="flex items-center justify-between gap-1">
                                      ${[-12, -2, -1, 0, 1, 2, 12].map((st) => html`
                                        <button
                                          key=${st}
                                          type="button"
                                          onClick=${() => updateSection(sec.id, { pitchSemitones: st })}
                                          className=${`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                                            (sec.pitchSemitones || 0) === st
                                              ? 'bg-fuchsia-600 text-white font-bold'
                                              : 'bg-zinc-800 text-zinc-400 hover:text-white'
                                          }`}
                                        >
                                          ${st > 0 ? `+${st}` : st}
                                        </button>
                                      `)}
                                    </div>
                                  </div>

                                  <!-- Fine Pitch Shift (Cents) -->
                                  <div className="bg-zinc-900 p-2 rounded-lg border border-fuchsia-700/40 space-y-1">
                                    <div className="flex items-center justify-between text-[10px]">
                                      <span className="text-fuchsia-200 font-bold">ピッチ微調整（セント・音程ズレ補正）</span>
                                      <span className="font-mono text-white font-bold">
                                        ${(sec.pitchCents || 0) > 0 ? '+' : ''}${sec.pitchCents || 0} cent
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min=${-100}
                                      max=${100}
                                      step=${5}
                                      value=${sec.pitchCents || 0}
                                      onChange=${(e) => updateSection(sec.id, { pitchCents: Number(e.target.value) })}
                                      className="w-full accent-fuchsia-400"
                                    />
                                    <div className="flex justify-between text-[9px] text-zinc-500">
                                      <span>低い (-100c)</span>
                                      <button
                                        type="button"
                                        onClick=${() => updateSection(sec.id, { pitchCents: 0 })}
                                        className="text-fuchsia-300 hover:underline"
                                      >
                                        0cに戻す
                                      </button>
                                      <span>高い (+100c)</span>
                                    </div>
                                  </div>

                                  <!-- Section Gain dB -->
                                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                                      <span>区間音量補正</span>
                                      <span className="font-mono text-emerald-300">
                                        ${(sec.gainDb || 0) > 0 ? '+' : ''}${sec.gainDb || 0} dB
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min=${-12}
                                      max=${12}
                                      step=${0.5}
                                      value=${sec.gainDb || 0}
                                      onChange=${(e) => updateSection(sec.id, { gainDb: Number(e.target.value) })}
                                      className="w-full accent-emerald-500"
                                    />
                                  </label>

                                  <!-- Section Timing Offset ms -->
                                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                                      <span>区間タイミング微調整</span>
                                      <span className="font-mono text-amber-300">
                                        ${(sec.offsetMs || 0) > 0 ? '+' : ''}${sec.offsetMs || 0} ms
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      min=${-150}
                                      max=${150}
                                      step=${5}
                                      value=${sec.offsetMs || 0}
                                      onChange=${(e) => updateSection(sec.id, { offsetMs: Number(e.target.value) })}
                                      className="w-full accent-amber-500"
                                    />
                                  </label>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick=${() =>
                                      updateSection(sec.id, { pitchSemitones: 0, pitchCents: 0, gainDb: 0, offsetMs: 0 })
                                    }
                                    className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300"
                                  >
                                    この区間の補正をリセット
                                  </button>
                                  <button
                                    type="button"
                                    onClick=${() => handleAuditionTakeInSection(sec, chosenTake, true)}
                                    className="px-3 py-1 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-[11px] flex items-center gap-1"
                                  >
                                    <${Icons.Play} className="w-3 h-3" />
                                    <span>ピッチ・補正を反映して試聴</span>
                                  </button>
                                </div>
                              </div>
                            `}
                          </div>
                        `;
                      })}
                    </div>
                  `}
            </div>
          `}

        </div>

        <!-- Sticky Bottom Master Comping Bar -->
        <div className="px-3.5 py-2.5 bg-zinc-950 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled=${vocalTakes.length === 0}
            onClick=${handlePlayFullCompMaster}
            className=${`px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 ${
              isPlaying && playingTag === 'MASTER_COMP'
                ? 'bg-rose-600 text-white'
                : 'bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-zinc-100'
            }`}
          >
            ${isPlaying && playingTag === 'MASTER_COMP'
              ? html`<${Icons.Pause} className="w-4 h-4" />`
              : html`<${Icons.Play} className="w-4 h-4 text-emerald-400" />`}
            <span>${isPlaying && playingTag === 'MASTER_COMP' ? '通し試聴を停止' : '採用テイクを通し試聴'}</span>
          </button>

          <button
            type="button"
            disabled=${vocalTakes.length === 0}
            onClick=${handleCommitMasterToVideo}
            className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 disabled:opacity-40 text-white font-black text-xs shadow-lg flex items-center justify-center gap-1.5"
          >
            <${Icons.Star} className="w-4 h-4" />
            <span>採用ミックスを確定して動画書出へ反映</span>
          </button>
        </div>
      </div>
    </div>
  `;
}
