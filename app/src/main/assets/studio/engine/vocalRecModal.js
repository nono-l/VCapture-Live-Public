import React, { useState, useEffect, useRef, useCallback } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete } from './deleteGuard.js?ver=8.4.2';
import { STAGE_WIDTH, STAGE_HEIGHT, renderStageFrame } from './renderer.js?ver=8.4.2';
import { getAudioEnergyAtTime, ensureMainAudioBuffer, decodeMainSegmentWindow } from './audio.js?ver=8.4.2';
import { ensureAudioContextRunning, declareRecordAudioSession } from './audioSession.js?ver=8.4.2';
import { getMainSegments } from './mainSegments.js?ver=8.4.2';
import {
  VOCAL_MIX_PRESETS,
  getVocalMixPreset,
  buildVocalEffectChain,
  buildBgmVocalCancelChain,
  buildAlignedSectionVocalBuffer,
} from './vocalMix.js?ver=8.4.2';
import {
  MAX_SCROLL_TEXT_CHARS,
  INTRO_OUTRO_THEMES,
  renderCardSlideFrame,
  estimateScrollDuration,
} from './introOutro.js?ver=8.4.2';

const html = htm.bind(React.createElement);

function pickRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const cands = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const m of cands) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch (_) {}
  }
  return '';
}

export function VocalRecModal({
  isOpen,
  onClose,
  audioData,
  clips = [],
  deckMap = {},
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  recordedVocal = null,
  setRecordedVocal,
  vocalMixConfig,
  setVocalMixConfig,
  introOutroConfig,
  setIntroOutroConfig,
  exportState,
  vocalTakesCount = 0,
  vocalSections = [],
  initialSectionTarget = null,
  onClearInitialSectionTarget,
  onAddToVocalScene,
  onOpenProMix,
  onExportSungVideo,
  onCancelExport,
  onShareExport,
  // v6.20.35: app-wide playback-start guard (load / restore settling)
  guardPlaybackStart,
}) {
  const [tab, setTab] = useState('record'); // 'record' | 'cards' | 'export'
  const [cardSubTab, setCardSubTab] = useState('outro'); // 'intro' | 'outro'
  const [cardPreviewProgress, setCardPreviewProgress] = useState(0.35);

  const [countdownEnabled, setCountdownEnabled] = useState(true);
  const [countdownNum, setCountdownNum] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [isPreviewingMix, setIsPreviewingMix] = useState(false);
  const [recTime, setRecTime] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [notice, setNotice] = useState(null);

  // v4.10.0 Section / Punch-In Recording State
  const [recMode, setRecMode] = useState('full'); // 'full' | 'section'
  const [secStart, setSecStart] = useState(0);
  const [secEnd, setSecEnd] = useState(15);
  const [preRollSec, setPreRollSec] = useState(2); // 0 | 2 | 3 seconds pre-roll before punch-in
  const [punchIntoExisting, setPunchIntoExisting] = useState(true);
  const [targetSectionId, setTargetSectionId] = useState(null);
  const [targetSectionLabel, setTargetSectionLabel] = useState('');
  const [isPreRolling, setIsPreRolling] = useState(false);
  const [isAuditioningRange, setIsAuditioningRange] = useState(false);

  const liveCanvasRef = useRef(null);
  const cardCanvasRef = useRef(null);
  const actxRef = useRef(null);
  const bgmSrcRef = useRef(null);
  const bgmSegWinsRef = useRef(null); // v6.20.32: 区間形式BGMのデコード済み窓（呼び出し側が用意し setupBgmPlayback が使う）
  const bgmGainRef = useRef(null);
  const bgmDryRef = useRef(null);
  const bgmWetRef = useRef(null);
  const vocalSrcRef = useRef(null);
  const vocalChainRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const analyserRef = useRef(null);
  const recChunksRef = useRef([]);
  const rafRef = useRef(null);
  const wallStartRef = useRef(0);
  const countdownTimerRef = useRef(null);

  const stopAllAudioAndRec = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
      setCountdownNum(0);
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (bgmSrcRef.current) {
      try { bgmSrcRef.current.stop(); bgmSrcRef.current.disconnect(); } catch (_) {}
      bgmSrcRef.current = null;
    }
    bgmSegWinsRef.current = null;
    if (vocalSrcRef.current) {
      try { vocalSrcRef.current.stop(); vocalSrcRef.current.disconnect(); } catch (_) {}
      vocalSrcRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop(); } catch (_) {}
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch (_) {}
      });
      mediaStreamRef.current = null;
    }
    analyserRef.current = null;
    vocalChainRef.current = null;
    setIsRecording(false);
    setIsPreRolling(false);
    setIsPreviewingMix(false);
    setIsAuditioningRange(false);
    setMicLevel(0);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopAllAudioAndRec();
    } else {
      setNotice(null);
      const maxD = Math.max(0.5, Number(audioData?.duration) || 15);
      if (initialSectionTarget) {
        const s = Math.max(0, Math.min(maxD - 0.1, Number(initialSectionTarget.startTime) || 0));
        const e = Math.max(s + 0.1, Math.min(maxD, Number(initialSectionTarget.endTime) || maxD));
        setTab('record');
        setRecMode('section');
        setSecStart(Number(s.toFixed(2)));
        setSecEnd(Number(e.toFixed(2)));
        setRecTime(s);
        setTargetSectionId(initialSectionTarget.id || null);
        setTargetSectionLabel(initialSectionTarget.label || '');
        setPunchIntoExisting(false);
        setNotice({
          type: 'info',
          text: `区間録音モード：「${initialSectionTarget.label || '指定区間'}」(${s.toFixed(2)}s〜${e.toFixed(2)}s) だけを歌って新テイクとして追加できます！`,
        });
        onClearInitialSectionTarget?.();
      } else {
        setSecEnd((prev) => (prev > maxD || prev <= 0.1 ? Math.min(maxD, 15) : prev));
      }
    }
    return () => {
      if (!isOpen) stopAllAudioAndRec();
    };
  }, [isOpen, initialSectionTarget, audioData?.duration, stopAllAudioAndRec]);

  // Live update MIX sliders during audition
  useEffect(() => {
    if (!isPreviewingMix && !isAuditioningRange) return;
    if (vocalChainRef.current) {
      vocalChainRef.current.updateLive(vocalMixConfig);
    }
    if (bgmGainRef.current && actxRef.current) {
      const now = actxRef.current.currentTime;
      bgmGainRef.current.gain.setTargetAtTime(
        Math.max(0, Math.min(2, Number(vocalMixConfig?.bgmVolume ?? 0.85))),
        now,
        0.03
      );
    }
    if (bgmDryRef.current && bgmWetRef.current && actxRef.current) {
      const now = actxRef.current.currentTime;
      const vc = Boolean(vocalMixConfig?.bgmVocalCancel);
      bgmDryRef.current.gain.setTargetAtTime(vc ? 0 : 1, now, 0.03);
      bgmWetRef.current.gain.setTargetAtTime(vc ? 1 : 0, now, 0.03);
    }
  }, [vocalMixConfig, isPreviewingMix, isAuditioningRange]);

  // Render live 9:16 stage canvas in Record tab
  useEffect(() => {
    if (!isOpen || tab !== 'record' || !liveCanvasRef.current || !audioData) return;
    const ctx = liveCanvasRef.current.getContext('2d');
    const audioLevel = getAudioEnergyAtTime(audioData, recTime);
    renderStageFrame({
      ctx,
      width: STAGE_WIDTH,
      height: STAGE_HEIGHT,
      currentTime: recTime,
      clips,
      deckMap,
      mutedLanes,
      soloLanes,
      soloGroupIds,
      selectedClipId: null,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel,
      isExport: true,
    });
  }, [isOpen, tab, audioData, recTime, clips, deckMap, mutedLanes, soloLanes, soloGroupIds, bgConfig]);

  // Render live Intro/Outro card preview canvas in Cards tab
  useEffect(() => {
    if (!isOpen || tab !== 'cards' || !cardCanvasRef.current) return;
    const ctx = cardCanvasRef.current.getContext('2d');
    const cardCfg = cardSubTab === 'intro' ? introOutroConfig.intro : introOutroConfig.outro;
    renderCardSlideFrame({
      ctx,
      width: STAGE_WIDTH,
      height: STAGE_HEIGHT,
      cardConfig: cardCfg,
      themeId: introOutroConfig.theme || 'cinema',
      progress: cardPreviewProgress,
      kind: cardSubTab,
    });
  }, [isOpen, tab, cardSubTab, introOutroConfig, cardPreviewProgress]);

  if (!isOpen) return null;

  const ensureAudioCtx = async (sessionType = 'playback') => {
    if (!actxRef.current) {
      actxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    }
    // v8.1.13: 着信後の 'interrupted' でも resume し、宣言も置き直す。
    // 録音中は 'play-and-record'（'playback' 宣言のままだとマイクが拒否される）。
    await ensureAudioContextRunning(actxRef.current, { sessionType });
    return actxRef.current;
  };

  const setupBgmPlayback = (actx, startOffsetSec = 0) => {
    // v6.20.6: 遅延登録で未デコードの間は BGM を鳴らさない（呼び出し側で事前にデコードする）
    // v6.20.32: 区間形式では全体デコード＋連結バッファを使わず、呼び出し側が
    // decodeMainSegmentWindow でデコードした窓（bgmSegWinsRef）から区間ごとの
    // ソースを作り、従来と同じ dry/wet チェーンへ流す。戻り値と bgmSrcRef は
    // 単一ソースと同じ stop()/disconnect() で扱える形にする。
    const segWins =
      !audioData?.audioBuffer && getMainSegments(audioData)
        ? (bgmSegWinsRef.current || []).filter((w) => w.to > startOffsetSec)
        : null;
    if (!audioData?.audioBuffer && (!segWins || segWins.length === 0)) return null;
    const masterBgmGain = actx.createGain();
    masterBgmGain.gain.value = Math.max(0, Math.min(2, Number(vocalMixConfig?.bgmVolume ?? 0.85)));

    const dryG = actx.createGain();
    const wetG = actx.createGain();
    const vcOn = Boolean(vocalMixConfig?.bgmVocalCancel);
    dryG.gain.value = vcOn ? 0 : 1;
    wetG.gain.value = vcOn ? 1 : 0;

    const isStereo = ((audioData.audioBuffer || segWins[0].buffer)?.numberOfChannels || 1) >= 2;
    const vcChain = buildBgmVocalCancelChain(actx, isStereo);

    dryG.connect(masterBgmGain);
    vcChain.output.connect(wetG);
    wetG.connect(masterBgmGain);
    masterBgmGain.connect(actx.destination);

    bgmGainRef.current = masterBgmGain;
    bgmDryRef.current = dryG;
    bgmWetRef.current = wetG;

    if (audioData.audioBuffer) {
      const src = actx.createBufferSource();
      src.buffer = audioData.audioBuffer;
      src.connect(dryG);
      src.connect(vcChain.input);
      bgmSrcRef.current = src;
      src.start(0, startOffsetSec);
      return src;
    }

    const t0 = actx.currentTime;
    const sources = [];
    for (const w of segWins) {
      const src = actx.createBufferSource();
      src.buffer = w.buffer;
      src.connect(dryG);
      src.connect(vcChain.input);
      src.start(t0 + Math.max(0, w.from - startOffsetSec), w.from - w.segmentStart, w.to - w.from);
      sources.push(src);
    }
    const handle = {
      stop: (when) => {
        for (const s2 of sources) {
          try {
            if (typeof when === 'number') s2.stop(when);
            else s2.stop();
          } catch (_) {}
        }
      },
      disconnect: () => {
        for (const s2 of sources) {
          try { s2.disconnect(); } catch (_) {}
        }
      },
    };
    bgmSrcRef.current = handle;
    return handle;
  };

  const beginActualRecording = async (stream) => {
    // v6.20.35: recording starts the BGM playback too — not
    // while a load / restore is settling. The mic stream was
    // already acquired by the caller, so release it here.
    if (guardPlaybackStart && !guardPlaybackStart('ボーカル録音のBGM再生')) {
      try { stream?.getTracks?.().forEach((t) => t.stop()); } catch (_) {}
      if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      return;
    }
    const actx = await ensureAudioCtx('play-and-record');
    const mimeType = pickRecorderMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recChunksRef.current = [];

    const maxDur = Math.max(0.5, Number(audioData?.duration) || 10);
    const isSecMode = recMode === 'section';
    const pStart = isSecMode ? Math.max(0, Math.min(maxDur - 0.1, Number(secStart) || 0)) : 0;
    const pEnd = isSecMode ? Math.max(pStart + 0.1, Math.min(maxDur, Number(secEnd) || maxDur)) : maxDur;
    const effPreRoll = isSecMode ? Math.max(0, Math.min(5, Number(preRollSec) || 0)) : 0;
    const playStart = isSecMode ? Math.max(0, pStart - effPreRoll) : 0;
    // v6.20.6: 遅延登録のメイン音源は、録音と BGM を同時に始めるため先にデコードしておく
    // v6.20.32: 区間形式では全体デコードせず、再生範囲 [playStart, pEnd] に
    // 重なる区間だけをデコードして bgmSegWinsRef に置く（setupBgmPlayback が使う）
    if (audioData && !audioData.audioBuffer) {
      if (getMainSegments(audioData)) {
        bgmSegWinsRef.current = await decodeMainSegmentWindow(audioData, playStart, pEnd);
      } else {
        await ensureMainAudioBuffer(audioData);
      }
    }
    const baseBufSnapshot = isSecMode && punchIntoExisting && recordedVocal?.audioBuffer ? recordedVocal.audioBuffer : null;
    const secLabelSnapshot = targetSectionLabel;
    const secIdSnapshot = targetSectionId;

    // Mic input level analyser
    try {
      const micSource = actx.createMediaStreamSource(stream);
      const analyser = actx.createAnalyser();
      analyser.fftSize = 256;
      micSource.connect(analyser);
      analyserRef.current = analyser;
    } catch (_) {}

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
    };

    recorder.onstop = async () => {
      const chunks = recChunksRef.current;
      recChunksRef.current = [];
      if (chunks.length === 0) return;
      try {
        setNotice({ type: 'info', text: '録音したボーカルを解析中...' });
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/mp4' });
        const arrBuf = await blob.arrayBuffer();
        const decCtx = new (window.AudioContext || window.webkitAudioContext)();
        let decoded;
        try {
          decoded = await decCtx.decodeAudioData(arrBuf.slice(0));
        } finally {
          await decCtx.close().catch(() => {});
        }

        if (isSecMode) {
          const alignedBuf = buildAlignedSectionVocalBuffer({
            recordedBuffer: decoded,
            fullDuration: maxDur,
            recordStartSec: playStart,
            punchStartSec: pStart,
            punchEndSec: pEnd,
            baseVocalBuffer: baseBufSnapshot,
          });
          setRecordedVocal?.({
            audioBuffer: alignedBuf,
            blob: null,
            startOffsetSec: 0,
            duration: alignedBuf.duration,
            recordedAt: Date.now(),
            sectionRange: {
              start: pStart,
              end: pEnd,
              label: secLabelSnapshot || `${pStart.toFixed(1)}s〜${pEnd.toFixed(1)}s`,
              sectionId: secIdSnapshot || null,
              punchedIntoBase: Boolean(baseBufSnapshot),
            },
          });
          setNotice({
            type: 'success',
            text: baseBufSnapshot
              ? `区間 (${pStart.toFixed(2)}s〜${pEnd.toFixed(2)}s) を既存ボーカルへ綺麗に差し替え合成しました！「▶ この区間を試聴」で確認できます。`
              : `区間 (${pStart.toFixed(2)}s〜${pEnd.toFixed(2)}s) の録音が完了しました！「▶ この区間を試聴」で確認するか「ボーカル素材として取込」でプロMIXへ追加できます。`,
          });
        } else {
          setRecordedVocal?.({
            audioBuffer: decoded,
            blob,
            startOffsetSec: 0,
            duration: decoded.duration,
            recordedAt: Date.now(),
            sectionRange: null,
          });
          setNotice({
            type: 'success',
            text: `ボーカル録音完了 (${decoded.duration.toFixed(1)}秒)！「▶ 自動MIX付きで試聴する」で確認して、そのまま動画に書き出せます。`,
          });
        }
      } catch (err) {
        setNotice({ type: 'error', text: `録音データのデコードに失敗しました: ${err.message}` });
      }
    };

    mediaRecorderRef.current = recorder;
    setRecTime(playStart);
    setIsRecording(true);
    setIsPreRolling(isSecMode && playStart < pStart - 0.02);
    setNotice({
      type: 'info',
      text: isSecMode
        ? playStart < pStart - 0.02
          ? `助走再生中 (${playStart.toFixed(1)}s〜) → ${pStart.toFixed(1)}s から歌い始めてください（${pEnd.toFixed(1)}s で自動終了）`
          : `区間録音中 (${pStart.toFixed(1)}s〜${pEnd.toFixed(1)}s)！歌い終わると自動で終了します`
        : '録音中！歌詞を見ながら歌ってください（停止ボタンで終了）',
    });

    recorder.start(250);
    setupBgmPlayback(actx, playStart);
    wallStartRef.current = performance.now();

    const dataArr = new Uint8Array(128);
    const tick = () => {
      const elapsed = (performance.now() - wallStartRef.current) / 1000;
      const curPos = playStart + elapsed;
      if (analyserRef.current) {
        analyserRef.current.getByteTimeDomainData(dataArr);
        let peak = 0;
        for (let i = 0; i < dataArr.length; i++) {
          const v = Math.abs((dataArr[i] - 128) / 128);
          if (v > peak) peak = v;
        }
        setMicLevel(Math.min(1, peak * 1.8));
      }
      if (isSecMode) {
        setIsPreRolling(curPos < pStart - 0.02);
      }
      if (curPos >= pEnd) {
        setRecTime(pEnd);
        stopAllAudioAndRec();
        return;
      }
      setRecTime(curPos);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleStartRecordingClick = async () => {
    if (!audioData) return;
    if (isRecording) {
      stopAllAudioAndRec();
      return;
    }
    stopAllAudioAndRec();
    setNotice(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setNotice({
        type: 'error',
        text: 'このブラウザはマイク録音に対応していません（HTTPS接続のSafari/Chromeでお試しください）。',
      });
      return;
    }

    // v8.1.13: 再生用の 'playback' 宣言が残っているとマイク取得が
    // 拒否されるため、取得前に録音用の宣言へ置き直す。
    declareRecordAudioSession();
    let stream;
    try {
      // Request clean musical vocal capture (disable aggressive voice-call echo cancellation if allowed)
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (_) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err2) {
        setNotice({ type: 'error', text: `マイクの使用が許可されませんでした: ${err2.message}` });
        return;
      }
    }
    mediaStreamRef.current = stream;

    if (countdownEnabled) {
      let c = 3;
      setCountdownNum(c);
      countdownTimerRef.current = setInterval(() => {
        c -= 1;
        if (c <= 0) {
          clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
          setCountdownNum(0);
          beginActualRecording(stream);
        } else {
          setCountdownNum(c);
        }
      }, 900);
    } else {
      await beginActualRecording(stream);
    }
  };

  const handleToggleRangePreview = async (mode = 'range') => {
    if (!audioData) return;
    if (isAuditioningRange) {
      stopAllAudioAndRec();
      return;
    }
    // v6.20.35: no previews while a load / restore is settling
    // (the stop branch above stays reachable while one plays).
    if (guardPlaybackStart && !guardPlaybackStart('ボーカル録音の範囲試聴')) return;
    stopAllAudioAndRec();
    const actx = await ensureAudioCtx();
    const maxDur = Math.max(0.5, Number(audioData.duration) || 10);
    const pStart =
      mode === 'range' && recMode === 'section'
        ? Math.max(0, Math.min(maxDur - 0.05, Number(secStart) || 0))
        : Math.max(0, Math.min(maxDur - 0.05, Number(recTime) || 0));
    const pEnd =
      mode === 'range' && recMode === 'section'
        ? Math.max(pStart + 0.05, Math.min(maxDur, Number(secEnd) || maxDur))
        : maxDur;
    const span = Math.max(0.05, pEnd - pStart);

    setRecTime(pStart);
    setIsAuditioningRange(true);

    // v6.20.6: 遅延登録のメイン音源は試聴前にデコードしておく
    // v6.20.32: 区間形式では全体デコードせず、範囲 [pStart, pEnd] の区間だけ
    if (!audioData.audioBuffer) {
      if (getMainSegments(audioData)) {
        bgmSegWinsRef.current = await decodeMainSegmentWindow(audioData, pStart, pEnd);
      } else {
        await ensureMainAudioBuffer(audioData);
      }
    }
    const src = setupBgmPlayback(actx, pStart);
    try {
      src.stop(actx.currentTime + span + 0.02);
    } catch (_) {}

    wallStartRef.current = performance.now();
    const tick = () => {
      const elapsed = Math.max(0, (performance.now() - wallStartRef.current) / 1000);
      const curPos = pStart + elapsed;
      if (curPos >= pEnd) {
        setRecTime(pStart);
        stopAllAudioAndRec();
        return;
      }
      setRecTime(curPos);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

    const handleToggleMixPreview = async (previewMode = 'auto') => {
    if (!audioData || !recordedVocal?.audioBuffer) return;
    if (isPreviewingMix) {
      stopAllAudioAndRec();
      return;
    }
    // v6.20.35: no previews while a load / restore is settling
    // (the stop branch above stays reachable while one plays).
    if (guardPlaybackStart && !guardPlaybackStart('ボーカル録音のMIXプレビュー')) return;
    stopAllAudioAndRec();
    const actx = await ensureAudioCtx();

    const maxDur = Math.max(0.5, Number(audioData.duration) || 10);
    const useSecPreview =
      previewMode === 'section' || (previewMode === 'auto' && recMode === 'section');
    const pStart = useSecPreview
      ? Math.max(0, Math.min(maxDur - 0.1, (Number(secStart) || 0) - 0.5))
      : 0;
    const pEnd = useSecPreview
      ? Math.max(pStart + 0.1, Math.min(maxDur, (Number(secEnd) || maxDur) + 0.5))
      : maxDur;
    const span = Math.max(0.1, pEnd - pStart);

    setRecTime(pStart);
    setIsPreviewingMix(true);

    const now = actx.currentTime + 0.05;
    const latencySec = (Number(vocalMixConfig?.latencyMs) || 0) / 1000;

    // BGM (v6.20.6: 遅延登録のメイン音源はプレビュー前にデコードする。
    // v6.20.32: 区間形式では全体デコード＋連結バッファ保持をせず、プレビュー
    // 範囲 [pStart, pEnd] に重なる区間だけをデコードして、区間ごとのソースを
    // 従来と同じ dry/wet チェーンへ流す)
    let bgmWins = null;
    if (!audioData.audioBuffer) {
      if (getMainSegments(audioData)) {
        bgmWins = await decodeMainSegmentWindow(audioData, pStart, pEnd);
      } else {
        await ensureMainAudioBuffer(audioData);
      }
    }
    if (!audioData.audioBuffer && (!bgmWins || bgmWins.length === 0)) {
      setIsPreviewingMix(false);
      return;
    }
    const masterBgmGain = actx.createGain();
    masterBgmGain.gain.value = Math.max(0, Math.min(2, Number(vocalMixConfig?.bgmVolume ?? 0.85)));
    const dryG = actx.createGain();
    const wetG = actx.createGain();
    const vcOn = Boolean(vocalMixConfig?.bgmVocalCancel);
    dryG.gain.value = vcOn ? 0 : 1;
    wetG.gain.value = vcOn ? 1 : 0;
    const vcChain = buildBgmVocalCancelChain(actx, ((audioData.audioBuffer || bgmWins[0].buffer)?.numberOfChannels || 1) >= 2);
    dryG.connect(masterBgmGain);
    vcChain.output.connect(wetG);
    wetG.connect(masterBgmGain);
    masterBgmGain.connect(actx.destination);

    let bgmSrc = null;
    if (audioData.audioBuffer) {
      bgmSrc = actx.createBufferSource();
      bgmSrc.buffer = audioData.audioBuffer;
      bgmSrc.connect(dryG);
      bgmSrc.connect(vcChain.input);
      bgmSrcRef.current = bgmSrc;
    } else {
      const sources = [];
      for (const w of bgmWins) {
        const segSrc = actx.createBufferSource();
        segSrc.buffer = w.buffer;
        segSrc.connect(dryG);
        segSrc.connect(vcChain.input);
        segSrc.start(now + (w.from - pStart), w.from - w.segmentStart, w.to - w.from);
        sources.push(segSrc);
      }
      bgmSrcRef.current = {
        stop: () => {
          for (const s2 of sources) {
            try { s2.stop(); } catch (_) {}
          }
        },
        disconnect: () => {
          for (const s2 of sources) {
            try { s2.disconnect(); } catch (_) {}
          }
        },
      };
    }
    bgmGainRef.current = masterBgmGain;
    bgmDryRef.current = dryG;
    bgmWetRef.current = wetG;

    // Recorded Vocal through Auto-MIX Chain
    const vSrc = actx.createBufferSource();
    vSrc.buffer = recordedVocal.audioBuffer;
    const vChain = buildVocalEffectChain(actx, vocalMixConfig);
    vSrc.connect(vChain.input);
    vChain.output.connect(actx.destination);
    vocalSrcRef.current = vSrc;
    vocalChainRef.current = vChain;

    if (bgmSrc) bgmSrc.start(now, pStart, span);
    const vOffset = pStart - latencySec;
    if (vOffset >= 0) {
      if (vOffset < recordedVocal.audioBuffer.duration - 0.02) {
        vSrc.start(now, vOffset, Math.min(span, recordedVocal.audioBuffer.duration - vOffset));
      }
    } else {
      vSrc.start(now + Math.abs(vOffset), 0, Math.min(span, recordedVocal.audioBuffer.duration));
    }

    wallStartRef.current = performance.now() + 50;
    const tick = () => {
      const elapsed = Math.max(0, (performance.now() - wallStartRef.current) / 1000);
      const curPos = pStart + elapsed;
      if (curPos >= pEnd) {
        setRecTime(pStart);
        stopAllAudioAndRec();
        return;
      }
      setRecTime(curPos);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleImportVocalFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopAllAudioAndRec();
    try {
      setNotice({ type: 'info', text: `音声ファイルを読み込み中: ${file.name}` });
      const arrBuf = await file.arrayBuffer();
      const decCtx = new (window.AudioContext || window.webkitAudioContext)();
      let decoded;
      try {
        decoded = await decCtx.decodeAudioData(arrBuf.slice(0));
      } finally {
        await decCtx.close().catch(() => {});
      }
      setRecordedVocal?.({
        audioBuffer: decoded,
        blob: file,
        startOffsetSec: 0,
        duration: decoded.duration,
        recordedAt: Date.now(),
        fileName: file.name,
      });
      setNotice({
        type: 'success',
        text: `ボーカル音声「${file.name}」(${decoded.duration.toFixed(1)}s) を読み込みました！自動MIX試聴・書き出しが可能です。`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: `音声ファイル読込エラー: ${err.message}` });
    } finally {
      e.target.value = '';
    }
  };

  const updateCard = (which, patch) => {
    setIntroOutroConfig?.((prev) => ({
      ...prev,
      [which]: {
        ...prev[which],
        ...patch,
      },
    }));
  };

  const activeCard = cardSubTab === 'intro' ? introOutroConfig.intro : introOutroConfig.outro;
  const introDur = introOutroConfig.intro?.enabled ? Math.max(1, Number(introOutroConfig.intro.duration) || 4) : 0;
  const outroDur = introOutroConfig.outro?.enabled ? Math.max(1, Number(introOutroConfig.outro.duration) || 8) : 0;
  const mainDur = Number(audioData?.duration || 0);
  const totalExportDur = introDur + mainDur + outroDur;
  const activePreset = getVocalMixPreset(vocalMixConfig?.preset);

  return html`
    <div className="fixed inset-0 z-[100085] bg-black/90 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] pb-[max(0.6rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-2xl max-h-[94dvh] rounded-2xl bg-zinc-900 border border-fuchsia-500/60 shadow-2xl flex flex-col overflow-hidden">
        <!-- Header -->
        <div className="px-3.5 py-2.5 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-fuchsia-600 text-white text-[10px] font-bold whitespace-nowrap shrink-0">
              🎤 歌って動画スタジオ
            </span>
            <h2 className="text-xs sm:text-sm font-bold text-white truncate">
              マイク録音・自動MIX・最初/最後の情報＆QR
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick=${() => {
                stopAllAudioAndRec();
                onOpenProMix?.();
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/70 text-[11px] font-bold text-amber-200 whitespace-nowrap flex items-center gap-1"
              title="プロMIXスタジオ（簡易クリーニング・切り出し・聞き比べ・ピッチシフト）を開く"
            >
              <${Icons.Sliders} className="w-3.5 h-3.5 text-amber-300" />
              <span>プロMIX (${vocalTakesCount})</span>
            </button>
            <button
              type="button"
              onClick=${() => {
                stopAllAudioAndRec();
                onClose?.();
              }}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 whitespace-nowrap shrink-0"
            >
              閉じる
            </button>
          </div>
        </div>

        <!-- 3 Main Workflow Tabs -->
        <div className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick=${() => setTab('record')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'record'
                ? 'bg-fuchsia-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Mic} className="w-3.5 h-3.5" />
            <span>1. 歌って録音＆自動MIX</span>
            ${recordedVocal && html`<span className="w-2 h-2 rounded-full bg-emerald-400" />`}
          </button>

          <button
            type="button"
            onClick=${() => {
              stopAllAudioAndRec();
              setTab('cards');
            }}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'cards'
                ? 'bg-sky-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Type} className="w-3.5 h-3.5" />
            <span>2. 最初・最後の情報 / QR / 長文</span>
            ${(introOutroConfig.intro?.enabled || introOutroConfig.outro?.enabled) &&
              html`<span className="w-2 h-2 rounded-full bg-amber-400" />`}
          </button>

          <button
            type="button"
            onClick=${() => {
              stopAllAudioAndRec();
              setTab('export');
            }}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'export'
                ? 'bg-rose-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Download} className="w-3.5 h-3.5" />
            <span>3. 動画に書き出し</span>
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
            <button
              type="button"
              onClick=${() => setNotice(null)}
              className="px-2 py-0.5 rounded bg-black/30 text-[10px] whitespace-nowrap shrink-0"
            >
              閉じる
            </button>
          </div>
        `}

        <!-- Body -->
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">

          <!-- ========================================================= -->
          <!-- TAB 1: VOCAL RECORDING & ONE-TAP AUTO-MIX -->
          <!-- ========================================================= -->
          ${tab === 'record' && html`
            <div className="space-y-3">
              <!-- Live Preview Canvas + Recording Controls -->
              <div className="grid grid-cols-1 sm:grid-cols-[210px_1fr] gap-3 items-start">
                <!-- 9:16 Live Stage + Interactive Preview Slider & Range Audition -->
                <div className="mx-auto w-full max-w-[260px] sm:max-w-[210px] space-y-2">
                  <div style=${{ aspectRatio: `${STAGE_WIDTH} / ${STAGE_HEIGHT}` }} className=${`relative mx-auto ${STAGE_WIDTH > STAGE_HEIGHT ? 'w-full' : 'w-[170px] sm:w-[196px]'} rounded-xl overflow-hidden border border-zinc-700 bg-black shadow-xl`}>
                    <canvas
                      ref=${liveCanvasRef}
                      width=${STAGE_WIDTH}
                      height=${STAGE_HEIGHT}
                      className="w-full h-full block"
                    />
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono text-zinc-200 flex items-center justify-between pointer-events-none">
                      <span>${recTime.toFixed(2)}s</span>
                      <span className="text-zinc-400">/ ${mainDur.toFixed(2)}s</span>
                    </div>
                    ${countdownNum > 0 && html`
                      <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center">
                        <span className="text-6xl font-black text-fuchsia-400 animate-ping">${countdownNum}</span>
                        <span className="text-[11px] text-zinc-200 mt-3 font-bold">まもなく録音開始...</span>
                      </div>
                    `}
                    ${isRecording && html`
                      <div
                        className=${`absolute top-2 left-2 px-2 py-0.5 rounded-full text-white text-[10px] font-bold flex items-center gap-1 ${
                          isPreRolling ? 'bg-amber-500 text-zinc-950' : 'bg-rose-600 animate-pulse'
                        }`}
                      >
                        <span className=${`w-2 h-2 rounded-full ${isPreRolling ? 'bg-zinc-950' : 'bg-white'}`} />
                        <span>
                          ${isPreRolling
                            ? `助走中 あと${Math.max(0, secStart - recTime).toFixed(1)}s`
                            : `REC ${recTime.toFixed(1)}s`}
                        </span>
                      </div>
                    `}
                    ${isAuditioningRange && html`
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-sky-500 text-zinc-950 text-[10px] font-bold">
                        ▶ 範囲確認 ${recTime.toFixed(1)}s
                      </div>
                    `}
                    ${isPreviewingMix && html`
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                        ▶ MIX試聴 ${recTime.toFixed(1)}s
                      </div>
                    `}
                  </div>

                  <!-- Visual Preview Seek Bar + Waveform Range Highlight + Range Check Play -->
                  <div className="p-2 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
                    <!-- Clickable Waveform with Highlighted Section Range -->
                    <div
                      onClick=${(e) => {
                        if (isRecording || !mainDur) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                        setRecTime(Number((ratio * mainDur).toFixed(2)));
                      }}
                      className="relative h-9 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden cursor-pointer"
                      title="タップしてプレビュー位置を移動"
                    >
                      ${recMode === 'section' && mainDur > 0 && html`
                        <div
                          style=${{
                            left: `${Math.max(0, Math.min(100, (Number(secStart) / mainDur) * 100))}%`,
                            width: `${Math.max(1, ((Number(secEnd) - Number(secStart)) / mainDur) * 100)}%`,
                          }}
                          className="absolute inset-y-0 bg-sky-500/35 border-x-2 border-sky-400 pointer-events-none"
                        />
                      `}
                      <div className="absolute inset-0 flex items-center gap-[1px] px-0.5 pointer-events-none opacity-80">
                        ${(audioData?.peaks || []).filter((_, i) => i % 8 === 0).map((p, idx) => html`
                          <div
                            key=${idx}
                            style=${{ height: `${Math.max(10, Math.round(p * 90))}%` }}
                            className="flex-1 bg-fuchsia-300/75 rounded-sm"
                          />
                        `)}
                      </div>
                      <div
                        style=${{ left: `${Math.max(0, Math.min(100, (recTime / Math.max(0.1, mainDur)) * 100))}%` }}
                        className="absolute inset-y-0 w-0.5 bg-amber-300 shadow-[0_0_6px_#fcd34d] pointer-events-none"
                      />
                    </div>

                    <!-- Smooth Preview Scrubber Slider -->
                    <input
                      type="range"
                      min=${0}
                      max=${Number(Math.max(0.5, mainDur).toFixed(2))}
                      step=${0.05}
                      disabled=${isRecording}
                      value=${Math.min(Math.max(0.5, mainDur), recTime)}
                      onChange=${(e) => {
                        if (isAuditioningRange || isPreviewingMix) stopAllAudioAndRec();
                        setRecTime(Number(e.target.value));
                      }}
                      className="w-full accent-amber-400 cursor-pointer"
                    />

                    <!-- Range Play Check + Set Start / End from Current Preview Position -->
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled=${!audioData || isRecording}
                        onClick=${() => handleToggleRangePreview('range')}
                        className=${`flex-1 py-1 px-2 rounded-lg font-bold text-[10px] flex items-center justify-center gap-1 whitespace-nowrap ${
                          isAuditioningRange
                            ? 'bg-rose-600 text-white'
                            : 'bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white'
                        }`}
                        title="選択範囲の伴奏と映像を再生して位置が合っているか確認"
                      >
                        ${isAuditioningRange
                          ? html`<${Icons.Pause} className="w-3 h-3" />`
                          : html`<${Icons.Play} className="w-3 h-3" />`}
                        <span>${isAuditioningRange ? '停止' : recMode === 'section' ? '範囲を再生確認' : 'ここから再生'}</span>
                      </button>

                      ${recMode === 'section' && html`
                        <button
                          type="button"
                          disabled=${isRecording}
                          onClick=${() => {
                            const maxD = Math.max(0.5, mainDur);
                            const v = Number(Math.max(0, Math.min(maxD - 0.1, recTime)).toFixed(2));
                            setSecStart(v);
                            setTargetSectionId(null);
                            if (secEnd <= v + 0.1) setSecEnd(Number(Math.min(maxD, v + 5).toFixed(2)));
                          }}
                          className="py-1 px-1.5 rounded-lg bg-zinc-800 hover:bg-sky-900/70 border border-sky-500/50 text-[10px] font-bold text-sky-200 whitespace-nowrap"
                          title="今のプレビュー位置を開始位置に設定"
                        >
                          [ 開始に設定
                        </button>
                        <button
                          type="button"
                          disabled=${isRecording}
                          onClick=${() => {
                            const maxD = Math.max(0.5, mainDur);
                            const v = Number(Math.max(0.1, Math.min(maxD, recTime)).toFixed(2));
                            if (v <= secStart + 0.1) {
                              setSecStart(Number(Math.max(0, v - 5).toFixed(2)));
                            }
                            setSecEnd(v);
                            setTargetSectionId(null);
                          }}
                          className="py-1 px-1.5 rounded-lg bg-zinc-800 hover:bg-amber-900/70 border border-amber-500/50 text-[10px] font-bold text-amber-200 whitespace-nowrap"
                          title="今のプレビュー位置を終了位置に設定"
                        >
                          終了に設定 ]
                        </button>
                      `}
                    </div>
                  </div>
                </div>

                <!-- Right Controls -->
                <div className="space-y-2.5">
                  <div className="p-2.5 rounded-xl bg-zinc-950 border border-fuchsia-700/50 space-y-2">
                    <div className="text-[11px] text-zinc-300 leading-relaxed">
                      🎧 <strong className="text-fuchsia-200">イヤホン装着をおすすめします</strong>（伴奏の音漏れを防ぎ、歌声がクリアに録れます）。
                    </div>

                    <!-- v4.10.0 Full vs Section (Punch-In) Mode Toggle -->
                    <div className="grid grid-cols-2 gap-1 bg-zinc-900 p-1 rounded-lg border border-zinc-800">
                      <button
                        type="button"
                        disabled=${isRecording}
                        onClick=${() => {
                          setRecMode('full');
                          setTargetSectionId(null);
                          setTargetSectionLabel('');
                        }}
                        className=${`py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                          recMode === 'full'
                            ? 'bg-fuchsia-600 text-white shadow'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        フル録音 (最初から)
                      </button>
                      <button
                        type="button"
                        disabled=${isRecording}
                        onClick=${() => {
                          setRecMode('section');
                          const maxD = Math.max(0.5, Number(audioData?.duration) || 15);
                          if (secEnd <= secStart + 0.1 || secEnd > maxD) {
                            setSecStart(0);
                            setSecEnd(Number(Math.min(maxD, 15).toFixed(2)));
                          }
                        }}
                        className=${`py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                          recMode === 'section'
                            ? 'bg-sky-600 text-white shadow'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        ✂ 区間だけ録音
                      </button>
                    </div>

                    ${recMode === 'section' && html`
                      <div className="p-2 rounded-lg bg-sky-950/35 border border-sky-600/50 space-y-2 text-[11px]">
                        <!-- Quick Phrase Selector if Pro MIX sections exist -->
                        ${vocalSections.length > 0 && html`
                          <div className="space-y-1">
                            <span className="text-[10px] text-sky-200 font-semibold">切り出しフレーズから選択:</span>
                            <div className="flex flex-wrap gap-1">
                              ${vocalSections.map((sec) => {
                                const active = targetSectionId === sec.id;
                                return html`
                                  <button
                                    key=${sec.id}
                                    type="button"
                                    disabled=${isRecording}
                                    onClick=${() => {
                                      setSecStart(Number(sec.startTime.toFixed(2)));
                                      setSecEnd(Number(sec.endTime.toFixed(2)));
                                      setRecTime(sec.startTime);
                                      setTargetSectionId(sec.id);
                                      setTargetSectionLabel(sec.label);
                                    }}
                                    className=${`px-2 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${
                                      active
                                        ? 'bg-sky-500 border-sky-300 text-zinc-950'
                                        : 'bg-zinc-900 border-zinc-700 text-sky-200 hover:bg-zinc-800'
                                    }`}
                                  >
                                    ${sec.label} (${sec.startTime.toFixed(1)}〜${sec.endTime.toFixed(1)}s)
                                  </button>
                                `;
                              })}
                            </div>
                          </div>
                        `}

                        <!-- Start / End Live-Preview Sliders + Quick Nudge -->
                        <div className="space-y-1.5">
                          <!-- Start Position Slider -->
                          <div className="bg-zinc-900/90 p-1.5 rounded-lg border border-zinc-800 space-y-1">
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <span className="text-sky-300 font-bold">開始位置</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled=${isRecording}
                                  onClick=${() => {
                                    const v = Number(Math.max(0, Number(secStart) - 0.5).toFixed(2));
                                    setSecStart(v);
                                    setRecTime(v);
                                    setTargetSectionId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 font-mono text-zinc-200"
                                >
                                  -0.5s
                                </button>
                                <span className="font-mono text-white font-bold min-w-[44px] text-center">
                                  ${Number(secStart).toFixed(2)}s
                                </span>
                                <button
                                  type="button"
                                  disabled=${isRecording}
                                  onClick=${() => {
                                    const maxD = Math.max(0.5, Number(audioData?.duration) || 10);
                                    const v = Number(Math.min(Math.max(0, Number(secEnd) - 0.2), Number(secStart) + 0.5).toFixed(2));
                                    setSecStart(v);
                                    setRecTime(v);
                                    setTargetSectionId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 font-mono text-zinc-200"
                                >
                                  +0.5s
                                </button>
                              </div>
                            </div>
                            <input
                              type="range"
                              min=${0}
                              max=${Math.max(0.1, Number(((audioData?.duration || 10) - 0.1).toFixed(2)))}
                              step=${0.05}
                              disabled=${isRecording}
                              value=${Number(secStart)}
                              onChange=${(e) => {
                                if (isAuditioningRange || isPreviewingMix) stopAllAudioAndRec();
                                const maxD = Math.max(0.5, Number(audioData?.duration) || 10);
                                const v = Number(Math.max(0, Math.min(maxD - 0.1, Number(e.target.value) || 0)).toFixed(2));
                                setSecStart(v);
                                setRecTime(v);
                                setTargetSectionId(null);
                                if (secEnd <= v + 0.1) setSecEnd(Number(Math.min(maxD, v + 5).toFixed(2)));
                              }}
                              className="w-full accent-sky-400 cursor-pointer"
                            />
                          </div>

                          <!-- End Position Slider -->
                          <div className="bg-zinc-900/90 p-1.5 rounded-lg border border-zinc-800 space-y-1">
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <span className="text-amber-300 font-bold">
                                終了位置 <span className="text-zinc-400 font-normal">(${Math.max(0, Number(secEnd) - Number(secStart)).toFixed(1)}秒間)</span>
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled=${isRecording}
                                  onClick=${() => {
                                    const v = Number(Math.max(Number(secStart) + 0.2, Number(secEnd) - 0.5).toFixed(2));
                                    setSecEnd(v);
                                    setRecTime(v);
                                    setTargetSectionId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 font-mono text-zinc-200"
                                >
                                  -0.5s
                                </button>
                                <span className="font-mono text-white font-bold min-w-[44px] text-center">
                                  ${Number(secEnd).toFixed(2)}s
                                </span>
                                <button
                                  type="button"
                                  disabled=${isRecording}
                                  onClick=${() => {
                                    const maxD = Math.max(0.5, Number(audioData?.duration) || 10);
                                    const v = Number(Math.min(maxD, Number(secEnd) + 0.5).toFixed(2));
                                    setSecEnd(v);
                                    setRecTime(v);
                                    setTargetSectionId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 font-mono text-zinc-200"
                                >
                                  +0.5s
                                </button>
                              </div>
                            </div>
                            <input
                              type="range"
                              min=${Number((Number(secStart) + 0.1).toFixed(2))}
                              max=${Number(Math.max(0.5, audioData?.duration || 10).toFixed(2))}
                              step=${0.05}
                              disabled=${isRecording}
                              value=${Math.max(Number(secStart) + 0.1, Number(secEnd))}
                              onChange=${(e) => {
                                if (isAuditioningRange || isPreviewingMix) stopAllAudioAndRec();
                                const maxD = Math.max(0.5, Number(audioData?.duration) || 10);
                                const v = Number(Math.max(Number(secStart) + 0.1, Math.min(maxD, Number(e.target.value) || maxD)).toFixed(2));
                                setSecEnd(v);
                                setRecTime(v);
                                setTargetSectionId(null);
                              }}
                              className="w-full accent-amber-400 cursor-pointer"
                            />
                          </div>
                        </div>

                        <!-- Pre-roll & Punch-In Overwrite Options -->
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-zinc-300">助走再生:</span>
                            ${[0, 2, 3].map((pr) => html`
                              <button
                                key=${pr}
                                type="button"
                                disabled=${isRecording}
                                onClick=${() => setPreRollSec(pr)}
                                className=${`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                                  preRollSec === pr
                                    ? 'bg-sky-600 border-sky-400 text-white font-bold'
                                    : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                                }`}
                              >
                                ${pr === 0 ? 'なし' : `${pr}秒前`}
                              </button>
                            `)}
                          </div>

                          ${recordedVocal && html`
                            <label className="flex items-center gap-1 text-[10px] text-emerald-200 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled=${isRecording}
                                checked=${punchIntoExisting}
                                onChange=${(e) => setPunchIntoExisting(e.target.checked)}
                                className="accent-emerald-400"
                              />
                              <span>既存録音へ差し替え合成</span>
                            </label>
                          `}
                        </div>
                      </div>
                    `}

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-[11px] text-cyan-200 cursor-pointer bg-zinc-900 px-2 py-1 rounded border border-cyan-700/50">
                        <input
                          type="checkbox"
                          checked=${Boolean(vocalMixConfig?.bgmVocalCancel)}
                          onChange=${(e) =>
                            setVocalMixConfig?.((p) => ({ ...p, bgmVocalCancel: e.target.checked }))
                          }
                          className="accent-cyan-400"
                        />
                        <span>伴奏ボーカルOFF (カラオケ)</span>
                      </label>

                      <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer bg-zinc-900 px-2 py-1 rounded border border-zinc-700">
                        <input
                          type="checkbox"
                          checked=${countdownEnabled}
                          onChange=${(e) => setCountdownEnabled(e.target.checked)}
                          className="accent-fuchsia-400"
                        />
                        <span>3秒カウントダウン</span>
                      </label>
                    </div>

                    <!-- Mic Level Meter -->
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                        <span>マイク入力レベル</span>
                        <span>${isRecording ? `${Math.round(micLevel * 100)}%` : '待機中'}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
                        <div
                          style=${{ width: `${Math.round(micLevel * 100)}%` }}
                          className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all duration-75"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled=${!audioData || countdownNum > 0}
                        onClick=${handleStartRecordingClick}
                        className=${`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs shadow flex items-center justify-center gap-1.5 ${
                          isRecording
                            ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                            : 'bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 text-white'
                        }`}
                      >
                        <${Icons.Mic} className="w-4 h-4" />
                        <span>${
                          isRecording
                            ? '■ 録音を終了する'
                            : recMode === 'section'
                            ? `🎤 この区間だけ録音 (${Number(secStart).toFixed(1)}〜${Number(secEnd).toFixed(1)}s)`
                            : recordedVocal
                            ? '🎤 録り直す'
                            : '🎤 歌の録音を開始'
                        }</span>
                      </button>

                      <label className="py-2.5 px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-zinc-200 cursor-pointer whitespace-nowrap shrink-0">
                        音声読込
                        <input
                          type="file"
                          accept="audio/*"
                          onChange=${handleImportVocalFile}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <!-- Recorded Take Status & Audition -->
                  ${recordedVocal && html`
                    <div className="p-2.5 rounded-xl bg-emerald-950/35 border border-emerald-600/60 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-emerald-200">
                          録音済みボーカル (${Number(recordedVocal.duration || 0).toFixed(1)}秒)
                        </span>
                        <button
                          type="button"
                          onClick=${guardDelete(() => {
                            stopAllAudioAndRec();
                            setRecordedVocal?.(null);
                            setNotice({ type: 'info', text: '録音ボーカルを削除しました' });
                          })}
                          data-del-guard="1"
                          className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-rose-950 text-rose-400 text-[10px]"
                        >
                          削除
                        </button>
                      </div>

                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick=${() => handleToggleMixPreview(recMode === 'section' ? 'section' : 'full')}
                          className=${`flex-1 py-2 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 shadow ${
                            isPreviewingMix
                              ? 'bg-amber-600 hover:bg-amber-500 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          ${isPreviewingMix
                            ? html`<${Icons.Pause} className="w-4 h-4" />`
                            : html`<${Icons.Play} className="w-4 h-4" />`}
                          <span>
                            ${isPreviewingMix
                              ? '■ 試聴を停止'
                              : recMode === 'section'
                              ? '▶ この区間を試聴'
                              : '▶ 自動MIX付きで試聴する'}
                          </span>
                        </button>

                        ${recMode === 'section' && !isPreviewingMix && html`
                          <button
                            type="button"
                            onClick=${() => handleToggleMixPreview('full')}
                            className="px-2.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-bold text-zinc-200 whitespace-nowrap shrink-0"
                          >
                            全編試聴
                          </button>
                        `}
                      </div>

                      <!-- v4.9.0 / v4.10.0: Import recorded vocal into Vocal Scene Takes & open Pro MIX Studio -->
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-emerald-700/40">
                        <button
                          type="button"
                          onClick=${() => {
                            stopAllAudioAndRec();
                            const addedName = onAddToVocalScene?.(recordedVocal, {
                              adoptSectionId: targetSectionId || recordedVocal?.sectionRange?.sectionId || null,
                            });
                            if (addedName) {
                              setNotice({
                                type: 'success',
                                text: targetSectionId
                                  ? `「${addedName}」を取り込み、対象フレーズへ自動採用しました！「プロMIXスタジオ」で聞き比べできます。`
                                  : `「${addedName}」としてボーカルシーン素材に取り込みました！続けて別区間や別テイクも追加できます。`,
                              });
                            }
                          }}
                          className="py-2 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] flex items-center justify-center gap-1 shadow"
                          title="この録音をTake 1 / Take 2 / Take 3...としてボーカルシーンに取り込みます"
                        >
                          <${Icons.Plus} className="w-3.5 h-3.5" />
                          <span>${targetSectionId ? '素材取込＆この区間に採用' : 'ボーカル素材として取込'}</span>
                        </button>

                        <button
                          type="button"
                          onClick=${() => {
                            stopAllAudioAndRec();
                            onOpenProMix?.();
                          }}
                          className="py-2 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-[11px] flex items-center justify-center gap-1 shadow"
                          title="簡易クリーニング・切り出し・タイミング使い回し・聞き比べ＆採用・ピッチシフト"
                        >
                          <${Icons.Sliders} className="w-3.5 h-3.5" />
                          <span>プロMIXスタジオ (${vocalTakesCount}本)</span>
                        </button>
                      </div>
                    </div>
                  `}
                </div>
              </div>

              <!-- One-Tap Auto-MIX Presets & Beginner Sliders -->
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-fuchsia-200 flex items-center gap-1">
                    <${Icons.Sparkles} className="w-3.5 h-3.5 text-fuchsia-400" />
                    <span>ワンタップ自動MIXプリセット（MIX知識不要）</span>
                  </span>
                  <span className="text-[10px] text-zinc-400">試聴中もリアルタイム変化</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  ${VOCAL_MIX_PRESETS.map((pr) => {
                    const active = vocalMixConfig?.preset === pr.id;
                    return html`
                      <button
                        key=${pr.id}
                        type="button"
                        onClick=${() =>
                          setVocalMixConfig?.((p) => ({
                            ...p,
                            preset: pr.id,
                            reverbAmount: pr.reverbMix,
                          }))
                        }
                        className=${`p-2 rounded-lg border text-left space-y-0.5 transition-colors ${
                          active
                            ? 'bg-fuchsia-600/25 border-fuchsia-400 text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        <div className="font-bold text-[11px]">${pr.label}</div>
                        <div className="text-[9px] text-zinc-400 leading-snug">${pr.desc}</div>
                      </button>
                    `;
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                      <span>声の大きさ (ボーカル音量)</span>
                      <span className="font-mono text-fuchsia-300">${Math.round((vocalMixConfig?.vocalVolume ?? 1.15) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${200}
                      step=${5}
                      value=${Math.round((vocalMixConfig?.vocalVolume ?? 1.15) * 100)}
                      onChange=${(e) =>
                        setVocalMixConfig?.((p) => ({ ...p, vocalVolume: Number(e.target.value) / 100 }))
                      }
                      className="w-full accent-fuchsia-500"
                    />
                  </label>

                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                      <span>伴奏の大きさ (BGM音量)</span>
                      <span className="font-mono text-sky-300">${Math.round((vocalMixConfig?.bgmVolume ?? 0.82) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${150}
                      step=${5}
                      value=${Math.round((vocalMixConfig?.bgmVolume ?? 0.82) * 100)}
                      onChange=${(e) =>
                        setVocalMixConfig?.((p) => ({ ...p, bgmVolume: Number(e.target.value) / 100 }))
                      }
                      className="w-full accent-sky-500"
                    />
                  </label>

                  <label className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                    <div className="flex justify-between text-[10px] text-zinc-300 mb-1">
                      <span>エコー / リバーブの深さ</span>
                      <span className="font-mono text-emerald-300">${Math.round((vocalMixConfig?.reverbAmount ?? 0.26) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${100}
                      step=${2}
                      value=${Math.round((vocalMixConfig?.reverbAmount ?? 0.26) * 100)}
                      onChange=${(e) =>
                        setVocalMixConfig?.((p) => ({ ...p, reverbAmount: Number(e.target.value) / 100 }))
                      }
                      className="w-full accent-emerald-500"
                    />
                  </label>

                  <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800 space-y-1">
                    <div className="flex justify-between text-[10px] text-zinc-300">
                      <span>声のタイミング補正 (マイク遅延ズレ修正)</span>
                      <span className="font-mono text-amber-300">
                        ${(vocalMixConfig?.latencyMs || 0) > 0 ? '+' : ''}${Math.round(vocalMixConfig?.latencyMs || 0)}ms
                      </span>
                    </div>
                    <input
                      type="range"
                      min=${-300}
                      max=${300}
                      step=${10}
                      value=${Math.round(vocalMixConfig?.latencyMs || 0)}
                      onChange=${(e) =>
                        setVocalMixConfig?.((p) => ({ ...p, latencyMs: Number(e.target.value) }))
                      }
                      className="w-full accent-amber-500"
                    />
                    <div className="flex justify-between text-[9px] text-zinc-500">
                      <span>← 声を早く (-300ms)</span>
                      <button
                        type="button"
                        onClick=${() => setVocalMixConfig?.((p) => ({ ...p, latencyMs: 0 }))}
                        className="text-amber-300 hover:underline"
                      >
                        0msに戻す
                      </button>
                      <span>声を遅く (+300ms) →</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          `}

          <!-- ========================================================= -->
          <!-- TAB 2: INTRO & OUTRO CARDS (SINGER INFO, QR CODES, 20,000-CHAR SCROLL) -->
          <!-- ========================================================= -->
          ${tab === 'cards' && html`
            <div className="space-y-3">
              <!-- Intro / Outro Sub-Selector + Theme Picker -->
              <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick=${() => setCardSubTab('intro')}
                    className=${`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      cardSubTab === 'intro'
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    動画の最初 (イントロ) ${introOutroConfig.intro?.enabled ? '●ON' : ''}
                  </button>
                  <button
                    type="button"
                    onClick=${() => setCardSubTab('outro')}
                    className=${`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      cardSubTab === 'outro'
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    動画の最後 (アウトロ) ${introOutroConfig.outro?.enabled ? '●ON' : ''}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-zinc-400">テーマ:</span>
                  <select
                    value=${introOutroConfig.theme || 'cinema'}
                    onChange=${(e) => setIntroOutroConfig?.((p) => ({ ...p, theme: e.target.value }))}
                    className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white"
                  >
                    ${INTRO_OUTRO_THEMES.map((t) => html`<option key=${t.id} value=${t.id}>${t.label}</option>`)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[175px_1fr] gap-3 items-start">
                <!-- Live 9:16 Card Preview -->
                <div className="space-y-1.5 mx-auto w-[175px]">
                  <div style=${{ aspectRatio: `${STAGE_WIDTH} / ${STAGE_HEIGHT}` }} className="w-full rounded-xl overflow-hidden border border-zinc-700 bg-black shadow-xl">
                    <canvas
                      ref=${cardCanvasRef}
                      width=${STAGE_WIDTH}
                      height=${STAGE_HEIGHT}
                      className="w-full h-full block"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[9px] text-zinc-400 font-mono">
                      <span>スクロール確認</span>
                      <span>${Math.round(cardPreviewProgress * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min=${0}
                      max=${100}
                      value=${Math.round(cardPreviewProgress * 100)}
                      onChange=${(e) => setCardPreviewProgress(Number(e.target.value) / 100)}
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>

                <!-- Card Form Fields -->
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800">
                    <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked=${Boolean(activeCard.enabled)}
                        onChange=${(e) => updateCard(cardSubTab, { enabled: e.target.checked })}
                        className="w-4 h-4 accent-sky-400"
                      />
                      <span>${cardSubTab === 'intro' ? '動画の最初にイントロを追加する' : '動画の最後にアウトロを追加する'}</span>
                    </label>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400">表示時間:</span>
                      <input
                        type="number"
                        min="1"
                        max="180"
                        step="1"
                        value=${Number(activeCard.duration) || 5}
                        onChange=${(e) =>
                          updateCard(cardSubTab, {
                            duration: Math.max(1, Math.min(180, Number(e.target.value) || 4)),
                          })
                        }
                        className="w-16 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-center font-mono text-white"
                      />
                      <span className="text-[10px] text-zinc-400">秒</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">見出し（小タイトル）</span>
                      <input
                        type="text"
                        value=${activeCard.heading || ''}
                        onChange=${(e) => updateCard(cardSubTab, { heading: e.target.value, enabled: true })}
                        placeholder="例: COVERED BY / THANK YOU"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs select-text"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">歌った人の名前</span>
                      <input
                        type="text"
                        value=${activeCard.singerName || ''}
                        onChange=${(e) => updateCard(cardSubTab, { singerName: e.target.value, enabled: true })}
                        placeholder="例: 山田太郎 / @taro_sing"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs font-bold select-text"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[10px] text-zinc-400">サブクレジット・一言紹介</span>
                    <input
                      type="text"
                      value=${activeCard.subCredit || ''}
                      onChange=${(e) => updateCard(cardSubTab, { subCredit: e.target.value, enabled: true })}
                      placeholder="例: Vocal: ○○ / 聴いてくれてありがとう！"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs select-text"
                    />
                  </label>

                  <!-- QR Code Links (Up to 2) -->
                  <div className="p-2.5 rounded-xl bg-zinc-950 border border-sky-800/50 space-y-2">
                    <div className="text-[11px] font-bold text-sky-200">
                      リンクの自動QRコード化（URLを入れるとスマホで読み取れるQRコードを生成・最大2個）
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value=${activeCard.link1Label || ''}
                        onChange=${(e) => updateCard(cardSubTab, { link1Label: e.target.value })}
                        placeholder="ラベル1 (例: X / YouTube)"
                        className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-white text-[11px] select-text"
                      />
                      <input
                        type="url"
                        value=${activeCard.link1Url || ''}
                        onChange=${(e) => updateCard(cardSubTab, { link1Url: e.target.value, enabled: true })}
                        placeholder="https://x.com/..."
                        className="sm:col-span-2 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-sky-200 font-mono text-[11px] select-text"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value=${activeCard.link2Label || ''}
                        onChange=${(e) => updateCard(cardSubTab, { link2Label: e.target.value })}
                        placeholder="ラベル2 (任意)"
                        className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-white text-[11px] select-text"
                      />
                      <input
                        type="url"
                        value=${activeCard.link2Url || ''}
                        onChange=${(e) => updateCard(cardSubTab, { link2Url: e.target.value, enabled: true })}
                        placeholder="https://lit.link/..."
                        className="sm:col-span-2 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-sky-200 font-mono text-[11px] select-text"
                      />
                    </div>
                  </div>

                  <!-- Up to 20,000-character Scrolling Text -->
                  <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold text-zinc-200">
                        スクロール文章（エンドロール・プロフィール・解説など 最大20,000文字）
                      </span>
                      <span className="text-[10px] font-mono text-sky-300">
                        ${(activeCard.scrollText || '').length.toLocaleString()} / ${MAX_SCROLL_TEXT_CHARS.toLocaleString()} 文字
                      </span>
                    </div>

                    <textarea
                      rows="5"
                      maxLength=${MAX_SCROLL_TEXT_CHARS}
                      value=${activeCard.scrollText || ''}
                      onChange=${(e) => updateCard(cardSubTab, { scrollText: e.target.value, enabled: true })}
                      placeholder="ここに長い文章を入力すると、下から上へエンドロールのように滑らかにスクロール表示されます（2万文字まで対応・画面内だけ仮想描画するため高速書き出し可能です）。"
                      className="w-full p-2 rounded-lg bg-zinc-900 border border-zinc-700 focus:border-sky-500 outline-none text-white text-xs leading-relaxed select-text resize-y"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-[10px] text-zinc-400">
                        <span>文字サイズ: ${activeCard.fontSize || 26}px</span>
                        <input
                          type="range"
                          min=${18}
                          max=${44}
                          value=${activeCard.fontSize || 26}
                          onChange=${(e) => updateCard(cardSubTab, { fontSize: Number(e.target.value) })}
                          className="w-24 accent-sky-500"
                        />
                      </label>

                      <button
                        type="button"
                        onClick=${() => {
                          const est = estimateScrollDuration(activeCard.scrollText, activeCard.fontSize || 26);
                          updateCard(cardSubTab, { duration: est });
                          setNotice({ type: 'info', text: `文章量に合わせて表示時間を ${est}秒 に自動調整しました` });
                        }}
                        className="px-2.5 py-1 rounded bg-sky-950 hover:bg-sky-900 border border-sky-600/60 text-[10px] font-bold text-sky-200"
                      >
                        文字数に合わせて秒数を自動調整
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          `}

          <!-- ========================================================= -->
          <!-- TAB 3: EXPORT FINAL VIDEO -->
          <!-- ========================================================= -->
          ${tab === 'export' && html`
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2.5">
                <h3 className="text-sm font-bold text-white">書き出し内容の確認</h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800">
                    <div className="text-[10px] text-zinc-400">動画の最初 (イントロ)</div>
                    <div className="font-bold text-sky-300 mt-0.5">
                      ${introOutroConfig.intro?.enabled ? `ON (${introDur}秒)` : 'OFF'}
                    </div>
                    ${introOutroConfig.intro?.enabled && introOutroConfig.intro.singerName && html`
                      <div className="text-[10px] text-zinc-300 truncate">${introOutroConfig.intro.singerName}</div>
                    `}
                  </div>

                  <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800">
                    <div className="text-[10px] text-zinc-400">本編 (MV＋歌)</div>
                    <div className="font-bold text-fuchsia-300 mt-0.5">
                      ${mainDur.toFixed(1)}秒 / ${recordedVocal ? `録音あり (${activePreset.label})` : '録音なし (BGMのみ)'}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      伴奏ボーカルOFF: ${vocalMixConfig?.bgmVocalCancel ? 'ON (カラオケ)' : 'OFF (原曲)'}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800">
                    <div className="text-[10px] text-zinc-400">動画の最後 (アウトロ)</div>
                    <div className="font-bold text-amber-300 mt-0.5">
                      ${introOutroConfig.outro?.enabled ? `ON (${outroDur}秒)` : 'OFF'}
                    </div>
                    ${introOutroConfig.outro?.enabled && html`
                      <div className="text-[10px] text-zinc-300 truncate">
                        文章 ${(introOutroConfig.outro.scrollText || '').length.toLocaleString()}文字 / QR ${[introOutroConfig.outro.link1Url, introOutroConfig.outro.link2Url].filter((u) => String(u || '').trim()).length}個
                      </div>
                    `}
                  </div>
                </div>

                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-zinc-900/80 border border-zinc-800 font-mono text-xs">
                  <span className="text-zinc-400">合計動画時間</span>
                  <span className="text-white font-bold">${totalExportDur.toFixed(1)} 秒</span>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled=${!audioData || exportState?.active}
                    onClick=${() => onExportSungVideo?.()}
                    className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-sm shadow-lg flex items-center justify-center gap-2"
                  >
                    <${Icons.Download} className="w-4 h-4" />
                    <span>
                      ${exportState?.active
                        ? `書き出し中... ${Math.round((exportState.progress || 0) * 100)}%`
                        : 'この内容でMP4動画を書き出す'}
                    </span>
                  </button>

                  ${exportState?.active && html`
                    <button
                      type="button"
                      onClick=${onCancelExport}
                      className="py-3 px-3 rounded-xl bg-zinc-800 hover:bg-rose-900 border border-rose-500/60 text-rose-200 font-bold text-xs"
                    >
                      中止
                    </button>
                  `}
                </div>

                ${exportState?.active && html`
                  <div className="space-y-1">
                    <div className="w-full h-2.5 rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
                      <div
                        style=${{ width: `${Math.max(3, Math.round((exportState.progress || 0) * 100))}%` }}
                        className="h-full bg-gradient-to-r from-fuchsia-500 via-rose-500 to-amber-400 transition-all duration-150"
                      />
                    </div>
                    <div className="text-[10px] font-mono text-zinc-400 text-right">${exportState.label}</div>
                  </div>
                `}

                ${exportState?.url && html`
                  <div className="p-3 rounded-xl bg-emerald-950/80 border border-emerald-600/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-emerald-200 font-bold text-xs truncate">
                        書き出し完了: ${exportState.file?.name}
                      </div>
                      ${exportState.meta && html`
                        <div className="text-[10px] font-mono text-emerald-300/80">${exportState.meta}</div>
                      `}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href=${exportState.url}
                        download=${exportState.file?.name || 'vermilion_vocal_cover.mp4'}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                      >
                        動画を保存
                      </a>
                      <button
                        type="button"
                        onClick=${onShareExport}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs flex items-center gap-1"
                      >
                        <${Icons.Share2} className="w-3.5 h-3.5" />
                        <span>共有</span>
                      </button>
                    </div>
                  </div>
                `}
              </div>
            </div>
          `}

        </div>
      </div>
    </div>
  `;
}
