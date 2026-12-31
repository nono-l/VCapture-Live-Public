/**
 * compareCanvasModal.js — 比較キャンバス（v8.1.15）。
 *
 * タイムライン編集とは独立した、複数動画の同時再生・画面分割比較と
 * 比較動画の書き出し専用画面。ローカル動画は objectURL で開くだけで、
 * プロジェクト保存には含めない（セッション限り）。保存形式には触れない。
 *
 * 書き出しはフレーム刻み方式（v8.1.17）: 全体時刻を 1/30 秒刻みで進め、
 * 各フレームで全動画を目標時刻へシークして seeked を待ってから描画し、
 * WebCodecs + mp4-muxer で MP4 にエンコードする。再生には頼らないので
 * 端末のデコード遅れを焼き込まない。音声は decodeAudioData で読み、
 * オフセットとミュートを反映してミックスし AAC で多重化する。
 * WebCodecs が使えない環境では理由を表示し、従来の実時間記録
 * （canvas.captureStream + MediaRecorder、ずれの可能性あり）を
 * 明示的に選んだ場合だけ使う。黙って劣化・失敗しない。
 */
import React, { useEffect, useMemo, useRef, useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { makeShareFile, canSharePreparedFile, sharePreparedFile, downloadBlobUrl } from './shareFile.js?ver=8.4.2';

const html = htm.bind(React.createElement);

export const COMPARE_MAX_VIDEOS = 9;
export const COMPARE_SYNC_THRESHOLD_SEC = 0.08;
export const COMPARE_SEEK_THRESHOLD_SEC = 0.5;
export const COMPARE_RATE_MIN = 0.92;
export const COMPARE_RATE_MAX = 1.08;

/**
 * 本数とレイアウト方式から正規化セル矩形（0..1）を返す。
 * mode: 'auto' | 'columns'（横並び）| 'rows'（縦並び）| 'grid'（格子）
 * auto: 1=全面 2=左右 3=上1下2 4=2x2 5-6=3x2 7-9=3x3
 */
export function compareLayout(count, mode = 'auto') {
  const n = Math.max(0, Math.min(COMPARE_MAX_VIDEOS, Math.floor(Number(count) || 0)));
  if (n === 0) return { cols: 0, rows: 0, cells: [] };
  if (mode === 'columns') {
    return {
      cols: n, rows: 1,
      cells: Array.from({ length: n }, (_, i) => ({ x: i / n, y: 0, w: 1 / n, h: 1 })),
    };
  }
  if (mode === 'rows') {
    return {
      cols: 1, rows: n,
      cells: Array.from({ length: n }, (_, i) => ({ x: 0, y: i / n, w: 1, h: 1 / n })),
    };
  }
  if (mode === 'auto' && n === 3) {
    return {
      cols: 2, rows: 2,
      cells: [
        { x: 0, y: 0, w: 1, h: 0.5 },
        { x: 0, y: 0.5, w: 0.5, h: 0.5 },
        { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
      ],
    };
  }
  let cols;
  if (n === 1) cols = 1;
  else if (n === 2) cols = 2;
  else if (n <= 4) cols = 2;
  else cols = 3;
  if (mode === 'grid' && n === 3) cols = 3;
  const rows = Math.ceil(n / cols);
  const cells = Array.from({ length: n }, (_, i) => ({
    x: (i % cols) / cols,
    y: Math.floor(i / cols) / rows,
    w: 1 / cols,
    h: 1 / rows,
  }));
  return { cols, rows, cells };
}

export function compareCellRects(count, width, height, mode = 'auto') {
  return compareLayout(count, mode).cells.map((c) => ({
    x: c.x * width, y: c.y * height, w: c.w * width, h: c.h * height,
  }));
}

/** 全体時刻 globalTime に対する1本の動画の再生位置（オフセット込み）。 */
export function compareSyncTarget(globalTime, offset, duration) {
  const dur = Math.max(0, Number(duration) || 0);
  const t = (Number(globalTime) || 0) - (Number(offset) || 0);
  return Math.max(0, Math.min(dur, t));
}

/** 全体尺 = max(オフセット + 尺)。 */
export function compareGlobalDuration(items) {
  let max = 0;
  for (const it of items || []) {
    const end = (Number(it?.offset) || 0) + (Number(it?.duration) || 0);
    if (end > max) max = end;
  }
  return max;
}

export function compareNeedsCorrection(currentTime, targetTime, threshold = COMPARE_SYNC_THRESHOLD_SEC) {
  return Math.abs((Number(currentTime) || 0) - (Number(targetTime) || 0)) > threshold;
}

/** 目標との差（目標-現在）から寄せるための再生速度。差0.08秒以内は等速。 */
export function comparePlaybackRate(currentTime, targetTime) {
  const diff = (Number(targetTime) || 0) - (Number(currentTime) || 0);
  if (Math.abs(diff) <= COMPARE_SYNC_THRESHOLD_SEC) return 1;
  const rate = 1 + Math.max(-0.16, Math.min(0.16, diff)) * 0.5;
  return Math.max(COMPARE_RATE_MIN, Math.min(COMPARE_RATE_MAX, rate));
}

/** 同期アクション決定: 大きな差だけシーク、小さな差は速度で寄せる。 */
export function compareSyncAction(currentTime, targetTime) {
  const diff = (Number(targetTime) || 0) - (Number(currentTime) || 0);
  if (Math.abs(diff) > COMPARE_SEEK_THRESHOLD_SEC) return { type: 'seek', diff };
  return { type: 'rate', diff, rate: comparePlaybackRate(currentTime, targetTime) };
}

/** アスペクト維持レターボックス矩形。 */
export function compareLetterboxRect(srcW, srcH, cell) {
  const sw = Math.max(1, Number(srcW) || 1);
  const sh = Math.max(1, Number(srcH) || 1);
  const scale = Math.min(cell.w / sw, cell.h / sh);
  const w = sw * scale;
  const h = sh * scale;
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
}

export const COMPARE_EXPORT_FPS = 30;
// シーク/メタデータ待ちがこの時間を超えたら失敗にせず、待つ/キャンセルを聞く（v8.1.18）。
export const COMPARE_WAIT_PROMPT_MS = 5000;
// 目標位置とほぼ同じならシークせず完了扱い（0.00秒へのシークで seeked が来ないケース対策）。
export const COMPARE_SEEK_TOLERANCE_SEC = 1 / 60;
// これを超える書き出し結果は、シェアシートが開けないことがある旨を事前に表示する（v8.1.21）。
// 実機で225.8MBの比較動画のシェアが無反応だった（AbortErrorをキャンセル扱いで黙っていた）。
export const COMPARE_SHARE_LARGE_BYTES = 100 * 1024 * 1024;

// 書き出し画質（v8.1.22）。実機で225.8MBのシェアが開けなかったため、
// ファイルサイズを落とす選択肢を足した。既定は従来どおり標準（12Mbps）で、
// 勝手に落とさない。選択は比較キャンバス内だけに留め（localStorageに前回値を
// 覚えるだけ）、プロジェクト保存形式には含めない。
export const COMPARE_QUALITY_OPTIONS = [
  { id: 'standard', label: '標準（12Mbps）', videoBitrate: 12_000_000 },
  { id: 'light', label: '軽量（4Mbps）', videoBitrate: 4_000_000 },
  { id: 'smallest', label: '最軽量（2Mbps）', videoBitrate: 2_000_000 },
];
export const COMPARE_AUDIO_BITRATE = 160_000;
export const COMPARE_QUALITY_STORAGE_KEY = 'vermilion_compare_quality';

export function normalizeCompareQuality(id) {
  return COMPARE_QUALITY_OPTIONS.some((o) => o.id === id) ? id : 'standard';
}

export function compareQualityBitrate(id) {
  const found = COMPARE_QUALITY_OPTIONS.find((o) => o.id === normalizeCompareQuality(id));
  return found.videoBitrate;
}

/** 長さ×ビットレートからの推定サイズ（バイト）。実際のサイズは映像の内容で変わる。 */
export function compareEstimateBytes(durationSec, qualityId, audioBitrate = COMPARE_AUDIO_BITRATE) {
  const dur = Math.max(0, Number(durationSec) || 0);
  const totalBitrate = compareQualityBitrate(qualityId) + Math.max(0, Number(audioBitrate) || 0);
  return Math.round((dur * totalBitrate) / 8);
}

export function compareSeekSatisfied(currentTime, targetTime, readyState, seeking) {
  if (seeking) return false;
  if ((Number(readyState) || 0) < 2) return false;
  return Math.abs((Number(currentTime) || 0) - (Number(targetTime) || 0)) <= COMPARE_SEEK_TOLERANCE_SEC;
}

/**
 * フレーム到着判定（v8.1.19）。seeked が返ってこない端末向けのフォールバックで、
 * readyState>=2 かつ現在位置が目標の1フレーム以内にあり、
 * requestVideoFrameCallback が使える環境では実際に表示されたフレームの時刻
 * （presentedTime）も目標の1フレーム以内にあることを条件にする。
 * 古い絵のまま描くことを避けるため、presentedTime が無い間は未到着。
 */
export function compareFrameArrived(currentTime, targetTime, readyState, presentedTime, hasRVFC) {
  if ((Number(readyState) || 0) < 2) return false;
  const tol = 1 / COMPARE_EXPORT_FPS;
  if (Math.abs((Number(currentTime) || 0) - (Number(targetTime) || 0)) > tol) return false;
  if (hasRVFC) {
    if (presentedTime === null || presentedTime === undefined) return false;
    // 前フレームの表示時刻（目標-1/30秒）で誤判定しないよう、下限は半フレームまで
    const presented = Number(presentedTime);
    const target = Number(targetTime) || 0;
    if (presented < target - tol / 2 || presented > target + tol) return false;
  }
  return true;
}

/** フレーム刻み書き出しの計画: 総フレーム数と1フレームの長さ。 */
export function compareFramePlan(globalDuration, fps = COMPARE_EXPORT_FPS) {
  const f = Math.max(1, Math.floor(Number(fps) || COMPARE_EXPORT_FPS));
  const dur = Math.max(0, Number(globalDuration) || 0);
  return { fps: f, totalFrames: Math.max(1, Math.ceil(dur * f)), frameDuration: 1 / f };
}

/**
 * フレーム書き出し時の1本の目標位置と状態。
 * before（開始前）= 黒画面、active = その時刻、after（終了後）= 最終フレーム保持。
 */
export function compareFrameTarget(globalTime, offset, duration) {
  const dur = Math.max(0, Number(duration) || 0);
  const t = (Number(globalTime) || 0) - (Number(offset) || 0);
  if (t < 0) return { state: 'before', time: 0 };
  if (dur > 0 && t >= dur) return { state: 'after', time: Math.max(0, dur - 0.001) };
  return { state: 'active', time: Math.max(0, Math.min(Math.max(0, dur - 0.001), t)) };
}

/**
 * 音声ミックス（純関数）。sources: [{ channels: [Float32Array..], offset, muted }]
 * 全体尺 globalDuration 秒、sampleRate でステレオ Float32Array を返す。
 * 音量は有効本数の平方根で割ってクリップを抑える。有効な音源が無ければ null。
 */
export function compareMixAudio(sources, globalDuration, sampleRate = 48000) {
  const sr = Math.max(1, Math.floor(Number(sampleRate) || 48000));
  const total = Math.max(0, Math.ceil((Number(globalDuration) || 0) * sr));
  const active = (sources || []).filter((src) => src && !src.muted && Array.isArray(src.channels) && src.channels.length > 0);
  if (active.length === 0 || total === 0) return null;
  const gain = 1 / Math.sqrt(active.length);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  for (const src of active) {
    const start = Math.round((Number(src.offset) || 0) * sr);
    const chL = src.channels[0];
    const chR = src.channels[1] || src.channels[0];
    const len = Math.min(chL.length, chR.length);
    for (let i = 0; i < len; i++) {
      const pos = start + i;
      if (pos < 0 || pos >= total) continue;
      left[pos] += chL[i] * gain;
      right[pos] += chR[i] * gain;
    }
  }
  for (let i = 0; i < total; i++) {
    left[i] = Math.max(-1, Math.min(1, left[i]));
    right[i] = Math.max(-1, Math.min(1, right[i]));
  }
  return { channels: [left, right], sampleRate: sr, length: total };
}

function fmtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}

let nextId = 1;

export function CompareCanvasModal({ isOpen, onClose }) {
  const [items, setItems] = useState([]);
  const [playing, setPlaying] = useState(false);
  const [globalTime, setGlobalTime] = useState(0);
  const [layoutMode, setLayoutMode] = useState('auto');
  const [orientation, setOrientation] = useState('landscape');
  const [quality, setQuality] = useState(() => {
    try { return normalizeCompareQuality(localStorage.getItem(COMPARE_QUALITY_STORAGE_KEY)); }
    catch { return 'standard'; }
  });
  const [burnLabels, setBurnLabels] = useState(true);
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [download, setDownload] = useState(null);
  const [sharing, setSharing] = useState(false);
  const [shareStatus, setShareStatus] = useState('');
  const [aligning, setAligning] = useState('');
  const [driftText, setDriftText] = useState('');
  const [exportFrame, setExportFrame] = useState(null);
  const [showFallback, setShowFallback] = useState(false);
  const [audioChoice, setAudioChoice] = useState(null);
  const [waitStatus, setWaitStatus] = useState('');
  const [waitPrompt, setWaitPrompt] = useState(null);
  const [frameExportMuted, setFrameExportMuted] = useState(false);
  const [loadStatus, setLoadStatus] = useState('');
  const decodedAudioRef = useRef(null);
  const downloadRef = useRef(null);
  const sharingRef = useRef(false);
  const mbSinksRef = useRef(null);
  const videoRefs = useRef(new Map());
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const playingRef = useRef(false);
  const globalRef = useRef(0);
  const fileInputRef = useRef(null);
  const audioGraphRef = useRef(null);
  const exportCancelRef = useRef(false);
  const alignSeqRef = useRef(0);
  const lastSeekRef = useRef(new Map());
  const waitPromptResolveRef = useRef(null);
  const waitPromptedRef = useRef(new Set());
  const presentedRef = useRef(new Map());
  const rvfcActiveRef = useRef(new Set());
  const loadQueueRef = useRef({ running: false, done: new Set() });
  const playFailedRef = useRef(new Set());

  const globalDuration = useMemo(() => compareGlobalDuration(items), [items]);
  const layout = useMemo(() => compareLayout(items.length, layoutMode), [items.length, layoutMode]);
  const outSize = orientation === 'portrait' ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  const estimatedBytes = compareEstimateBytes(globalDuration, quality);
  const changeQuality = (id) => {
    const next = normalizeCompareQuality(id);
    setQuality(next);
    try { localStorage.setItem(COMPARE_QUALITY_STORAGE_KEY, next); } catch { /* 覚えられなくても書き出しはできる */ }
  };

  const syncVideos = (g, shouldPlay) => {
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (!v) continue;
      const target = compareSyncTarget(g, item.offset, item.duration || v.duration || 0);
      const inRange = g >= item.offset && g <= item.offset + (item.duration || 0);
      if (shouldPlay && inRange) {
        const action = compareSyncAction(v.currentTime, target);
        if (action.type === 'seek') {
          const last = lastSeekRef.current.get(item.id) || 0;
          if (!v.seeking && performance.now() - last > 1000) {
            lastSeekRef.current.set(item.id, performance.now());
            try { v.currentTime = target; } catch { /* 次の同期で再試行 */ }
          }
          v.playbackRate = 1;
        } else {
          v.playbackRate = action.rate;
        }
        if (v.paused) {
          v.play().catch(() => {
            if (!playFailedRef.current.has(item.id)) {
              playFailedRef.current.add(item.id);
              setNotice(`再生できない動画があります（同時再生の制限の可能性があります）: ${item.name}`);
            }
          });
        }
      } else {
        v.playbackRate = 1;
        if (!v.paused) v.pause();
        if (!shouldPlay && compareNeedsCorrection(v.currentTime, target, 0.05) && !v.seeking) {
          try { v.currentTime = target; } catch { /* noop */ }
        }
      }
    }
  };

  // 条件が満たされるまで待つ。5秒超えたら失敗にせず「待つ/キャンセル」を非同期に出す。
  // 待つ・無回答なら待ち続け、経過秒数と対象名を表示し続ける。同じ対象では1回の書き出しで最大1回だけ聞く。
  // pendingNames() は未完了の [{id,name}] を返す。キャンセル時は Error('__wait_cancelled__') を投げる。
  const waitWithChoice = async (label, pendingNames) => {
    const startedAt = performance.now();
    let prompted = false;
    try {
      for (;;) {
        const pending = pendingNames();
        if (pending.length === 0) return;
        if (exportCancelRef.current) throw new Error('__cancelled__');
        const elapsed = (performance.now() - startedAt) / 1000;
        setWaitStatus(`${label}を待っています: ${pending.map((x) => x.name).join(', ')}（${elapsed.toFixed(0)}秒経過）。節電モードだと遅くなることがあります`);
        const unprompted = pending.filter((x) => !waitPromptedRef.current.has(x.id));
        if (!prompted && elapsed * 1000 >= COMPARE_WAIT_PROMPT_MS && unprompted.length > 0) {
          prompted = true;
          for (const x of unprompted) waitPromptedRef.current.add(x.id);
          const choice = await new Promise((resolve) => {
            waitPromptResolveRef.current = resolve;
            setWaitPrompt({
              message: `${pending.map((x) => x.name).join(', ')} が${Math.floor(elapsed)}秒応答していません。待ち続けますか？`,
            });
            // 無回答でも待ちは止めない: 解決はボタン操作のみ。ただし条件が満たされたら下のポーリングで抜けるため、
            // ここでは短い間隔で条件を確認しながらボタンを待つ。
            const poll = setInterval(() => {
              if (pendingNames().length === 0 || exportCancelRef.current) {
                clearInterval(poll);
                if (waitPromptResolveRef.current === resolve) {
                  waitPromptResolveRef.current = null;
                  setWaitPrompt(null);
                  resolve('done');
                }
              }
            }, 300);
          });
          setWaitPrompt(null);
          waitPromptResolveRef.current = null;
          if (choice === 'cancel') throw new Error('__wait_cancelled__');
          if (choice === 'done' && pendingNames().length === 0) return;
          // 'wait' ならそのまま待ち続ける（再度は聞かない）
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    } finally {
      setWaitStatus('');
      setWaitPrompt(null);
      waitPromptResolveRef.current = null;
    }
  };

  const answerWaitPrompt = (choice) => {
    const resolve = waitPromptResolveRef.current;
    waitPromptResolveRef.current = null;
    setWaitPrompt(null);
    if (resolve) resolve(choice);
  };

  // iOS Safari は止めたままの動画のシークで seeked を返さないことがある（節電モードで顕著）。
  // ミュートで短く再生してデコードを起こし、requestVideoFrameCallback で
  // 実際に表示されたフレームの時刻を記録する。書き出し中はこの到着を待って描く。
  const trackPresented = (item, v) => {
    if (!v || typeof v.requestVideoFrameCallback !== 'function') return;
    if (rvfcActiveRef.current.has(item.id)) return;
    rvfcActiveRef.current.add(item.id);
    const cb = (now, meta) => {
      if (meta && Number.isFinite(meta.mediaTime)) presentedRef.current.set(item.id, meta.mediaTime);
      if (rvfcActiveRef.current.has(item.id)) {
        try { v.requestVideoFrameCallback(cb); } catch { /* noop */ }
      }
    };
    try { v.requestVideoFrameCallback(cb); } catch { rvfcActiveRef.current.delete(item.id); }
  };

  const wakeVideo = (v) => {
    if (!v) return;
    try { v.muted = true; } catch { /* noop */ }
    if (v.paused) {
      try {
        const p = v.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* 再生できなくても seeked / ポーリング側で待つ */ }
    }
  };

  const endFrameExportWake = () => {
    rvfcActiveRef.current.clear();
    presentedRef.current.clear();
    setFrameExportMuted(false);
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (!v) continue;
      try { v.pause(); } catch { /* noop */ }
      try { v.muted = item.muted; } catch { /* noop */ }
    }
  };

  // 書き出し前に全動画のメタデータ（duration）が取れるまで待つ。取れない動画は名前を出して待つ/キャンセル選択。
  const waitForMetadata = async () => {
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (v && v.readyState === 0) { try { v.load(); } catch { /* noop */ } }
    }
    await waitWithChoice('動画の読み込み', () => itemsRef.current
      .filter((item) => {
        const v = videoRefs.current.get(item.id);
        const dur = item.duration || v?.duration || 0;
        return !(Number.isFinite(dur) && dur > 0);
      })
      .map((item) => ({ id: item.id, name: item.name })));
    // duration を items へ反映（onLoadedMetadata が来ていない場合の保険）
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (v && Number.isFinite(v.duration) && v.duration > 0 && !item.duration) {
        updateItem(item.id, { duration: v.duration, width: v.videoWidth || item.width, height: v.videoHeight || item.height });
      }
    }
  };

  // 開始バリア: 全員を目標時刻へシークし、seeked/canplay を待ってから返す。
  // 戻り値 { ok, timedOut: [名前], cancelled }
  const alignVideos = async (g) => {
    const seq = ++alignSeqRef.current;
    const waits = [];
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (!v) continue;
      try { v.pause(); } catch { /* noop */ }
      v.playbackRate = 1;
      const target = compareSyncTarget(g, item.offset, item.duration || v.duration || 0);
      waits.push(new Promise((resolve) => {
        let done = false;
        const finish = (ok) => { if (!done) { done = true; cleanup(); resolve({ name: item.name, ok }); } };
        const onSeeked = () => finish(true);
        const onCanPlay = () => { if (Math.abs(v.currentTime - target) < 0.1) finish(true); };
        const timer = setTimeout(() => finish(false), 8000);
        const cleanup = () => {
          clearTimeout(timer);
          v.removeEventListener('seeked', onSeeked);
          v.removeEventListener('canplay', onCanPlay);
        };
        v.addEventListener('seeked', onSeeked);
        v.addEventListener('canplay', onCanPlay);
        try { v.currentTime = target; } catch { finish(false); return; }
        if (!v.seeking && v.readyState >= 3 && Math.abs(v.currentTime - target) < 0.05) finish(true);
      }));
    }
    if (waits.length === 0) return { ok: true, timedOut: [], cancelled: false };
    setAligning('全動画の位置をそろえています…');
    // 同時シークは端末の同時デコード制限に当たるため1本ずつ直列に待つ
    const results = [];
    for (const w of waits) results.push(await w);
    if (seq !== alignSeqRef.current) return { ok: false, timedOut: [], cancelled: true };
    setAligning('');
    const timedOut = results.filter((r) => !r.ok).map((r) => r.name);
    if (timedOut.length > 0) {
      setNotice(`位置合わせが時間内に終わらなかった動画があります（そのまま開始します）: ${timedOut.join(', ')}`);
    }
    return { ok: timedOut.length === 0, timedOut, cancelled: false };
  };

  const startPlayback = async () => {
    const res = await alignVideos(globalRef.current);
    if (res.cancelled) return;
    setPlaying(true);
    playingRef.current = true;
    syncVideos(globalRef.current, true);
  };

  // 全体クロック
  useEffect(() => {
    if (!playing) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.max(0, (now - last) / 1000);
      last = now;
      const dur = compareGlobalDuration(itemsRef.current.map((item) => ({
      offset: item.offset,
      duration: item.duration || videoRefs.current.get(item.id)?.duration || 0,
    })));
      let g = globalRef.current + dt;
      if (dur > 0 && g >= dur) {
        g = dur;
        globalRef.current = g;
        setGlobalTime(g);
        syncVideos(g, false);
        setPlaying(false);
        playingRef.current = false;
        return;
      }
      globalRef.current = g;
      setGlobalTime(g);
      syncVideos(g, true);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  useEffect(() => {
    if (!isOpen) {
      setPlaying(false);
      playingRef.current = false;
      for (const v of videoRefs.current.values()) { try { v.pause(); } catch { /* noop */ } }
    }
  }, [isOpen]);

  // 動画の読み込みは1本ずつ直列に行う（同時読み込みは端末の同時デコード制限に当たるため）。
  useEffect(() => {
    if (!isOpen || loadQueueRef.current.running) return;
    const pending = items.filter((i) => !i.duration && !loadQueueRef.current.done.has(i.id));
    if (pending.length === 0) return;
    loadQueueRef.current.running = true;
    (async () => {
      let n = 0;
      for (const item of pending) {
        n++;
        setLoadStatus(`順番に読み込んでいます（${n}/${pending.length}）: ${item.name}`);
        const v = videoRefs.current.get(item.id);
        if (v && !(v.duration > 0)) {
          await new Promise((resolve) => {
            let settled = false;
            const done = () => { if (!settled) { settled = true; cleanup(); resolve(); } };
            const timer = setTimeout(done, 10000);
            const cleanup = () => {
              clearTimeout(timer);
              v.removeEventListener('canplay', done);
            };
            v.addEventListener('canplay', done);
            try { v.preload = 'auto'; v.load(); } catch { done(); return; }
            if (v.readyState >= 3) done();
          });
          if (!(v.duration > 0)) {
            setNotice(`読み込めない動画があります（同時読み込みの制限の可能性があります）: ${item.name}`);
          } else if (!itemsRef.current.find((i) => i.id === item.id)?.duration) {
            updateItem(item.id, { duration: v.duration, width: v.videoWidth || 0, height: v.videoHeight || 0 });
          }
        }
        loadQueueRef.current.done.add(item.id);
      }
      setLoadStatus('');
      loadQueueRef.current.running = false;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, isOpen]);

  // アンマウント時に objectURL を解放（書き出し結果の分も）
  useEffect(() => () => {
    for (const item of itemsRef.current) URL.revokeObjectURL(item.url);
    if (downloadRef.current) URL.revokeObjectURL(downloadRef.current.url);
    downloadRef.current = null;
    decodedAudioRef.current = null;
  }, []);

  if (!isOpen) return null;

  // 書き出し結果の受け渡し準備（v8.1.21）。シェア用 File は完了時に1回だけ
  // 事前生成し、押下時は同じ File を同期的に navigator.share へ渡す。
  // 前回の結果の objectURL はここで解放する（巨大な Blob を二重に保持しない）。
  const prepareDownload = (blob, name) => {
    if (downloadRef.current) URL.revokeObjectURL(downloadRef.current.url);
    const file = makeShareFile(blob, name);
    const entry = {
      url: URL.createObjectURL(blob),
      name,
      size: blob.size,
      blob,
      file,
      shareable: canSharePreparedFile(file),
    };
    downloadRef.current = entry;
    setDownload(entry);
    setShareStatus('');
    return entry;
  };

  const clearDownload = () => {
    if (downloadRef.current) URL.revokeObjectURL(downloadRef.current.url);
    downloadRef.current = null;
    setDownload(null);
    setShareStatus('');
  };

  // mediabunny の Input を閉じてデコーダ等の資源を解放する（v8.1.21）。
  // 書き出しが終わったらシェア用 Blob/File だけを残し、合成用の保持は手放す。
  const disposeMediabunnySinks = () => {
    const sinks = mbSinksRef.current;
    mbSinksRef.current = null;
    if (!sinks) return;
    for (const entry of sinks.values()) {
      try { entry.input?.dispose(); } catch { /* noop */ }
    }
    sinks.clear();
  };

  const addFiles = (fileList) => {
    const files = Array.from(fileList || []).filter((f) =>
      (f.type && f.type.startsWith('video/')) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name));
    if (files.length === 0) {
      setNotice('動画ファイルが見つかりませんでした');
      return;
    }
    const room = COMPARE_MAX_VIDEOS - itemsRef.current.length;
    if (room <= 0) {
      setNotice(`比較キャンバスは${COMPARE_MAX_VIDEOS}本までです`);
      return;
    }
    const accepted = files.slice(0, room);
    if (accepted.length < files.length) {
      setNotice(`比較キャンバスは${COMPARE_MAX_VIDEOS}本までのため、${files.length - accepted.length}本は追加しませんでした`);
    } else {
      setNotice('');
    }
    const added = accepted.map((f) => ({
      id: nextId++,
      name: f.name,
      url: URL.createObjectURL(f),
      file: f,
      offset: 0,
      muted: false,
      duration: 0,
      width: 0,
      height: 0,
    }));
    setItems((prev) => [...prev, ...added]);
  };

  const removeItem = (id) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((i) => i.id !== id);
    });
    videoRefs.current.delete(id);
  };

  const updateItem = (id, patch) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    if (patch.muted !== undefined) {
      const gain = audioGraphRef.current?.gains.get(id);
      if (gain) gain.gain.value = patch.muted ? 0 : 1;
    }
    // オフセット変更は即時反映
    requestAnimationFrame(() => syncVideos(globalRef.current, playingRef.current));
  };

  const togglePlay = async () => {
    if (items.length === 0) return;
    if (playing) {
      setPlaying(false);
      playingRef.current = false;
      alignSeqRef.current += 1;
      setAligning('');
      syncVideos(globalRef.current, false);
      return;
    }
    if (globalDuration > 0 && globalRef.current >= globalDuration - 0.01) {
      globalRef.current = 0;
      setGlobalTime(0);
    }
    await startPlayback();
  };

  const seek = async (g) => {
    const clamped = Math.max(0, Math.min(globalDuration || 0, Number(g) || 0));
    const wasPlaying = playingRef.current;
    if (wasPlaying) {
      setPlaying(false);
      playingRef.current = false;
    }
    globalRef.current = clamped;
    setGlobalTime(clamped);
    const res = await alignVideos(clamped);
    if (res.cancelled) return;
    if (wasPlaying) {
      setPlaying(true);
      playingRef.current = true;
      syncVideos(clamped, true);
    }
  };

  const ensureAudioGraph = () => {
    if (audioGraphRef.current) return audioGraphRef.current;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const dest = ctx.createMediaStreamDestination();
    const gains = new Map();
    audioGraphRef.current = { ctx, dest, gains };
    return audioGraphRef.current;
  };

  const connectAudio = (graph) => {
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (!v || graph.gains.has(item.id)) continue;
      try {
        const src = graph.ctx.createMediaElementSource(v);
        const gain = graph.ctx.createGain();
        gain.gain.value = item.muted ? 0 : 1;
        src.connect(gain);
        gain.connect(graph.ctx.destination);
        gain.connect(graph.dest);
        graph.gains.set(item.id, gain);
        v.muted = false;
      } catch (err) {
        // 既に接続済み等。音声なしでも映像書き出しは続けるが理由は出す
        setNotice(`音声を接続できない動画があります: ${item.name} (${err?.message || err})`);
      }
    }
  };

  const pickMimeType = () => {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    for (const c of candidates) {
      try { if (MediaRecorder.isTypeSupported(c)) return c; } catch { /* 次へ */ }
    }
    return '';
  };

  const drawFrame = (ctx, width, height, globalTime = null, frames = null) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    const rects = compareCellRects(itemsRef.current.length, width, height, layoutMode);
    itemsRef.current.forEach((item, idx) => {
      const cell = rects[idx];
      const v = videoRefs.current.get(item.id);
      ctx.strokeStyle = '#27272a';
      ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.w - 1, cell.h - 1);
      const decoded = frames ? frames.get(item.id) : null;
      const frameState = decoded ? decoded.state
        : globalTime === null ? 'active' : compareFrameTarget(globalTime, item.offset, item.duration || v?.duration || 0).state;
      if (frameState !== 'before' && decoded && decoded.source) {
        const r = compareLetterboxRect(decoded.width, decoded.height, cell);
        try { ctx.drawImage(decoded.source, r.x, r.y, r.w, r.h); } catch { /* フレーム未取得は黒のまま */ }
      } else if (frameState !== 'before' && !frames && v && v.readyState >= 2 && v.videoWidth > 0) {
        const r = compareLetterboxRect(v.videoWidth, v.videoHeight, cell);
        try { ctx.drawImage(v, r.x, r.y, r.w, r.h); } catch { /* フレーム未取得は黒のまま */ }
      }
      if (burnLabels) {
        const label = item.name;
        ctx.font = `600 ${Math.max(20, Math.round(height * 0.026))}px sans-serif`;
        const tw = Math.min(cell.w - 16, ctx.measureText(label).width + 20);
        const lh = Math.max(32, Math.round(height * 0.042));
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(cell.x + 8, cell.y + cell.h - lh - 8, tw, lh);
        ctx.fillStyle = '#fff';
        ctx.textBaseline = 'middle';
        ctx.save();
        ctx.beginPath();
        ctx.rect(cell.x + 8, cell.y + cell.h - lh - 8, tw, lh);
        ctx.clip();
        ctx.fillText(label, cell.x + 18, cell.y + cell.h - lh / 2 - 8);
        ctx.restore();
      }
    });
  };


  // --- フレーム刻み書き出し（v8.1.17） ---
  // フレーム書き出し用: 全動画を目標時刻へシークし、そろうまで待つ。
  // 目標とほぼ同じ位置で描画可能ならシークしない。5秒超えたら待つ/キャンセルを聞く（失敗にしない）。
  const seekFrameVideos = async (g) => {
    const targets = [];
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (!v) continue;
      const target = compareFrameTarget(g, item.offset, item.duration || v.duration || 0);
      if (target.state === 'before') continue;
      targets.push({ item, v, time: target.time });
    }
    const arrived = ({ item, v, time }) => compareFrameArrived(
      v.currentTime, time, v.readyState,
      presentedRef.current.has(item.id) ? presentedRef.current.get(item.id) : null,
      typeof v.requestVideoFrameCallback === 'function');
    // 同時シークは端末の同時デコード制限に当たるため、1本ずつ直列にそろえる
    for (const t of targets) {
      if (!itemsRef.current.some((i) => i.id === t.item.id)) continue;
      trackPresented(t.item, t.v);
      if (!arrived(t)) {
        if (!compareSeekSatisfied(t.v.currentTime, t.time, t.v.readyState, t.v.seeking)) {
          try { t.v.currentTime = t.time; } catch (err) {
            throw new Error(`シークに失敗しました: ${t.item.name}（${t.time.toFixed(2)}秒）: ${err?.message || err}`);
          }
        }
        // 止めたままでは seeked が返らない端末があるため、ミュート再生でデコードを起こす
        wakeVideo(t.v);
        try {
          await waitWithChoice('シーク', () => (
            itemsRef.current.some((i) => i.id === t.item.id) && !arrived(t)
              ? [{ id: t.item.id, name: t.item.name }] : []));
        } finally {
          try { t.v.pause(); } catch { /* noop */ }
        }
      }
    }
    if (itemsRef.current.length === 0) {
      throw new Error('動画がすべて削除されたため、書き出しを中止しました');
    }
  };

  // mediabunny（WebCodecsデコード）で各MP4を直接読み、video要素のシークに頼らない書き出し経路。
  // iOSの同時動画デコード制限を回避できる。1本ずつ直列に開く。失敗したら理由を投げ、呼び出し側でシーク方式へ落とす。
  const setupMediabunnySinks = async () => {
    const { Input, ALL_FORMATS, BlobSource, VideoSampleSink } = await import('/runtime/mediabunny.js');
    const sinks = new Map();
    try {
      for (const item of itemsRef.current) {
        if (!item.file) throw new Error(`${item.name}: ファイル本体がありません`);
        const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(item.file) });
        // 失敗時にも dispose できるよう、開いた時点で登録しておく
        sinks.set(item.id, { input, sink: null, duration: 0, width: 0, height: 0 });
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error(`${item.name}: 映像トラックがありません`);
        if (!(await track.canDecode())) throw new Error(`${item.name}: この環境ではデコードできません`);
        const duration = await input.computeDuration();
        const width = track.displayWidth || item.width || 0;
        const height = track.displayHeight || item.height || 0;
        sinks.set(item.id, { input, sink: new VideoSampleSink(track), duration, width, height });
        if (duration > 0 && !item.duration) updateItem(item.id, { duration, width, height });
      }
    } catch (err) {
      // 途中まで開いた Input はここで閉じる（デコーダを残さない）
      for (const entry of sinks.values()) {
        try { entry.input?.dispose(); } catch { /* noop */ }
      }
      sinks.clear();
      throw err;
    }
    mbSinksRef.current = sinks;
    return sinks;
  };

  // 各ファイルの音声をデコードしてミックスする。失敗は failures に集める（黙って無音にしない）。
  const decodeAndMixAudio = async (dur) => {
    const failures = [];
    const sources = [];
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      return { mixed: null, failures: ['WebAudio が使えないため音声を読み取れません'] };
    }
    const ctx = new AC({ sampleRate: 48000 });
    try {
      for (const item of itemsRef.current) {
        if (item.muted) continue;
        if (!item.file) {
          failures.push(`${item.name}: ファイル本体が無いため音声を読み取れません`);
          continue;
        }
        try {
          const buf = await item.file.arrayBuffer();
          const audioBuffer = await ctx.decodeAudioData(buf);
          const channels = [];
          for (let c = 0; c < Math.min(2, audioBuffer.numberOfChannels); c++) {
            channels.push(audioBuffer.getChannelData(c));
          }
          sources.push({ channels, offset: item.offset, muted: false });
        } catch (err) {
          failures.push(`${item.name}: 音声をデコードできませんでした（${err?.message || err}）`);
        }
      }
    } finally {
      try { await ctx.close(); } catch { /* noop */ }
    }
    return { mixed: compareMixAudio(sources, dur, 48000), failures };
  };

  const buildAacAsc = (sampleRate, channels) => {
    const freqTable = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    let freqIdx = freqTable.indexOf(Number(sampleRate));
    if (freqIdx < 0) freqIdx = 3;
    const ch = Math.max(1, Math.min(2, Number(channels) || 1));
    const val = (2 << 11) | (freqIdx << 7) | (ch << 3);
    return new Uint8Array([(val >> 8) & 0xff, val & 0xff]);
  };

  // Safari の AudioEncoder が返す ES_Descriptor / esds を生の AudioSpecificConfig に直す
  // （exporter.js の normalizeAacDescription と同じ理由。あちらは非公開関数のため最小限を複製）。
  const normalizeAacDesc = (rawDesc, sampleRate, channels) => {
    const readLen = (bytes, pos) => {
      let len = 0; let count = 0;
      while (pos < bytes.length && count < 4) {
        const b = bytes[pos++];
        len = (len << 7) | (b & 0x7f);
        count++;
        if ((b & 0x80) === 0) break;
      }
      return { len, nextPos: pos };
    };
    const findPayload = (bytes, start, end) => {
      let pos = start;
      while (pos < end) {
        const tag = bytes[pos++];
        const { len, nextPos } = readLen(bytes, pos);
        pos = nextPos;
        const payloadEnd = Math.min(end, pos + len);
        if (tag === 0x05 && payloadEnd > pos) return bytes.slice(pos, payloadEnd);
        if (tag === 0x03 && payloadEnd >= pos + 3) {
          const flags = bytes[pos + 2];
          let inner = pos + 3;
          if (flags & 0x80) inner += 2;
          if (flags & 0x40 && inner < payloadEnd) inner += 1 + bytes[inner];
          if (flags & 0x20) inner += 2;
          const found = findPayload(bytes, inner, payloadEnd);
          if (found) return found;
        } else if (tag === 0x04 && payloadEnd >= pos + 13) {
          const found = findPayload(bytes, pos + 13, payloadEnd);
          if (found) return found;
        }
        pos = payloadEnd;
      }
      return null;
    };
    if (rawDesc) {
      const bytes = rawDesc instanceof Uint8Array ? rawDesc
        : ArrayBuffer.isView(rawDesc) ? new Uint8Array(rawDesc.buffer, rawDesc.byteOffset, rawDesc.byteLength)
        : rawDesc instanceof ArrayBuffer ? new Uint8Array(rawDesc) : null;
      if (bytes && bytes.length >= 2) {
        if (bytes.length > 14 && bytes[4] === 0x65 && bytes[5] === 0x73 && bytes[6] === 0x64 && bytes[7] === 0x73) {
          const extracted = findPayload(bytes, 12, bytes.length);
          if (extracted && extracted.length >= 2 && extracted[0] !== 0x03) return extracted;
        }
        if (bytes[0] === 0x03 || bytes[0] === 0x04) {
          const extracted = findPayload(bytes, 0, bytes.length);
          if (extracted && extracted.length >= 2 && extracted[0] !== 0x03) return extracted;
        }
        if (bytes.length <= 8 && bytes[0] !== 0x03) return bytes;
      }
    }
    return buildAacAsc(sampleRate, channels);
  };

  const startFrameExport = async ({ skipAudio = false } = {}) => {
    if (items.length === 0 || exporting) return;
    setNotice('');
    clearDownload();
    setShowFallback(false);
    setAudioChoice(null);
    exportCancelRef.current = false;
    setPlaying(false);
    playingRef.current = false;
    alignSeqRef.current += 1;
    setAligning('');
    waitPromptedRef.current = new Set();
    // タップのジェスチャ内で全動画をミュート再生してデコードを起こしておく
    // （後段の非同期処理でジェスチャが切れると iOS で再生開始が拒否されるため）。
    setFrameExportMuted(true);
    for (const item of itemsRef.current) {
      const v = videoRefs.current.get(item.id);
      if (v) { trackPresented(item, v); wakeVideo(v); }
    }
    setExporting(true);
    // 本命: mediabunny で直接デコード（video要素のシーク・同時デコード制限を回避）。
    // 駄目なら理由を表示してシーク方式へ落とす（黙って劣化させない）。
    let mbSinks = null;
    try {
      mbSinks = await setupMediabunnySinks();
    } catch (err) {
      mbSinks = null;
      setNotice(`mediabunnyで読み取れないため、video要素のシーク方式で書き出します: ${err?.message || err}`);
    }
    if (exportCancelRef.current) { setExporting(false); setNotice('書き出しを中止しました'); return; }
    if (!mbSinks) {
      try {
        await waitForMetadata();
      } catch (err) {
        setExporting(false);
        setNotice(err?.message === '__wait_cancelled__' || err?.message === '__cancelled__'
          ? '動画の読み込み待ちをキャンセルしたため、書き出しを中止しました'
          : `書き出しに失敗しました: ${err?.message || err}`);
        return;
      }
    }
    const dur = compareGlobalDuration(itemsRef.current.map((i) => ({
      offset: i.offset,
      duration: i.duration || mbSinks?.get(i.id)?.duration || 0,
    })));
    const plan = compareFramePlan(dur, COMPARE_EXPORT_FPS);

    if (!(dur > 0)) {
      setExporting(false);
      setNotice('動画の長さを取得できなかったため、書き出しできません');
      return;
    }
    // 音声デコード（失敗したら映像のみで続けるか選んでもらう）
    let mixed = null;
    if (!skipAudio) {
      setExporting(true);
      setExportFrame({ frame: 0, total: plan.totalFrames, phase: '音声を読み取っています…' });
      const decoded = decodedAudioRef.current && decodedAudioRef.current.dur === dur
        ? decodedAudioRef.current
        : await decodeAndMixAudio(dur);
      decodedAudioRef.current = { ...decoded, dur };
      if (exportCancelRef.current) { setExporting(false); setExportFrame(null); setNotice('書き出しを中止しました'); return; }
      if (decoded.failures.length > 0) {
        setExporting(false);
        setExportFrame(null);
        setAudioChoice({ failures: decoded.failures });
        return;
      }
      mixed = decoded.mixed;
      if (!mixed) {
        setNotice('音声のある動画が無いため、無音で書き出します');
      }
    }

    let Muxer; let StreamTarget; let createMuxStreamReceiver;
    try {
      ({ Muxer, StreamTarget } = await import('/runtime/mp4-muxer.js'));
      ({ createMuxStreamReceiver } = await import('./exporter.js?ver=8.4.2'));
    } catch (err) {
      setExporting(false);
      setExportFrame(null);
      setNotice(`書き出し基盤を読み込めませんでした: ${err?.message || err}`);
      setShowFallback(true);
      return;
    }

    const width = outSize.w;
    const height = outSize.h;
    // 映像エンコーダ設定
    let videoCfg = null;
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.64001f']) {
      const cfg = { codec, width, height, bitrate: compareQualityBitrate(quality), framerate: plan.fps };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res && res.supported) { videoCfg = { ...cfg, ...(res.config || {}), width, height, bitrate: cfg.bitrate }; break; }
      } catch { /* 次の候補へ */ }
    }
    if (!videoCfg) {
      setExporting(false);
      setExportFrame(null);
      setNotice('この環境では H.264 の WebCodecs エンコードが使えないため、フレーム刻み書き出しができません');
      setShowFallback(true);
      return;
    }
    // 音声エンコーダ設定
    let audioCfg = null;
    if (mixed) {
      if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
        setExporting(false);
        setExportFrame(null);
        setAudioChoice({ failures: ['この環境は WebCodecs の音声エンコード（AAC）に対応していません'] });
        return;
      }
      const cfg = { codec: 'mp4a.40.2', numberOfChannels: 2, sampleRate: mixed.sampleRate, bitrate: COMPARE_AUDIO_BITRATE };
      try {
        const res = await AudioEncoder.isConfigSupported(cfg);
        if (res && res.supported) audioCfg = res.config || cfg;
      } catch { /* 下で選択肢を出す */ }
      if (!audioCfg) {
        setExporting(false);
        setExportFrame(null);
        setAudioChoice({ failures: ['この環境では AAC の WebCodecs エンコードが使えません'] });
        return;
      }
    }

    const muxReceiver = createMuxStreamReceiver();
    const muxer = new Muxer({
      target: new StreamTarget({ onData: muxReceiver.onData, chunked: true, chunkSize: 4 * 1024 * 1024 }),
      video: { codec: 'avc', width, height },
      ...(audioCfg ? { audio: { codec: 'aac', numberOfChannels: 2, sampleRate: mixed.sampleRate } } : {}),
      fastStart: false,
      firstTimestampBehavior: 'offset',
    });

    let encoderError = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (err) { encoderError = err; } },
      error: (err) => { encoderError = err || new Error('VideoEncoder error'); },
    });
    videoEncoder.configure(videoCfg);
    let audioEncoder = null;
    let audioChunksAdded = 0;
    if (audioCfg) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          let safeMeta = meta;
          if (meta && meta.decoderConfig) {
            safeMeta = { ...meta, decoderConfig: { ...meta.decoderConfig, description: normalizeAacDesc(meta.decoderConfig.description, mixed.sampleRate, 2) } };
          } else if (audioChunksAdded === 0) {
            safeMeta = { ...(meta || {}), decoderConfig: { codec: audioCfg.codec, sampleRate: mixed.sampleRate, numberOfChannels: 2, description: buildAacAsc(mixed.sampleRate, 2) } };
          }
          audioChunksAdded++;
          try { muxer.addAudioChunk(chunk, safeMeta); } catch (err) { encoderError = err; }
        },
        error: (err) => { encoderError = err || new Error('AudioEncoder error'); },
      });
      audioEncoder.configure(audioCfg);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    setExporting(true);
    setExportProgress(0);
    setExportFrame({ frame: 0, total: plan.totalFrames, phase: '' });
    for (const v of videoRefs.current.values()) { try { v.pause(); } catch { /* noop */ } }

    const yieldUi = () => new Promise((r) => setTimeout(r, 0));
    try {
      // 音声を先にエンコード（タイムスタンプは全体時刻基準）
      if (audioEncoder && mixed) {
        const chunkSamples = 1024;
        for (let offset = 0; offset < mixed.length; offset += chunkSamples) {
          if (exportCancelRef.current) throw new Error('__cancelled__');
          if (encoderError) throw encoderError;
          const len = Math.min(chunkSamples, mixed.length - offset);
          const planar = new Float32Array(len * 2);
          planar.set(mixed.channels[0].subarray(offset, offset + len), 0);
          planar.set(mixed.channels[1].subarray(offset, offset + len), len);
          const ad = new AudioData({
            format: 'f32-planar',
            sampleRate: mixed.sampleRate,
            numberOfFrames: len,
            numberOfChannels: 2,
            timestamp: Math.round((offset / mixed.sampleRate) * 1_000_000),
            data: planar,
          });
          audioEncoder.encode(ad);
          ad.close();
          if (audioEncoder.encodeQueueSize > 16) await yieldUi();
        }
        await audioEncoder.flush();
        audioEncoder.close();
        audioEncoder = null;
        if (audioChunksAdded === 0) throw new Error('音声エンコーダが出力を返しませんでした');
      }

      const frameDurUs = Math.round(1_000_000 / plan.fps);
      // mediabunny経路: 各動画の目標時刻列を samplesAtTimestamps で順に取り出す
      let mbIterators = null;
      if (mbSinks) {
        mbIterators = new Map();
        for (const item of itemsRef.current) {
          const entry = mbSinks.get(item.id);
          const timestamps = Array.from({ length: plan.totalFrames }, (_, f) =>
            compareFrameTarget(f / plan.fps, item.offset, item.duration || entry.duration || 0).time);
          mbIterators.set(item.id, entry.sink.samplesAtTimestamps(timestamps)[Symbol.asyncIterator]());
        }
      }
      for (let frame = 0; frame < plan.totalFrames; frame++) {
        if (exportCancelRef.current) throw new Error('__cancelled__');
        if (encoderError) throw encoderError;
        const g = frame / plan.fps;
        if (mbIterators) {
          // 1本ずつ直列にフレームを取り出して合成する（同時デコードを避ける）
          const frames = new Map();
          const closers = [];
          for (const item of itemsRef.current) {
            const entry = mbSinks.get(item.id);
            const state = compareFrameTarget(g, item.offset, item.duration || entry.duration || 0).state;
            const { value: sample } = await mbIterators.get(item.id).next();
            if (sample && state !== 'before') {
              const vf = sample.toVideoFrame();
              frames.set(item.id, { source: vf, width: entry.width || vf.displayWidth, height: entry.height || vf.displayHeight, state });
              closers.push(() => { try { vf.close(); } catch { /* noop */ } try { sample.close(); } catch { /* noop */ } });
            } else {
              frames.set(item.id, { source: null, width: entry.width, height: entry.height, state });
              if (sample) closers.push(() => { try { sample.close(); } catch { /* noop */ } });
            }
          }
          if (exportCancelRef.current) { closers.forEach((c) => c()); throw new Error('__cancelled__'); }
          drawFrame(ctx, width, height, g, frames);
          closers.forEach((c) => c());
        } else {
          // 全動画を目標時刻へシークし、フレーム到着を待ってから描く
          await seekFrameVideos(g);
          if (exportCancelRef.current) throw new Error('__cancelled__');
          drawFrame(ctx, width, height, g);
        }
        const vf = new VideoFrame(canvas, { timestamp: frame * frameDurUs, duration: frameDurUs });
        videoEncoder.encode(vf, { keyFrame: frame % (plan.fps * 2) === 0 });
        vf.close();
        if (frame % 5 === 0 || frame === plan.totalFrames - 1) {
          setExportFrame({ frame: frame + 1, total: plan.totalFrames, phase: '' });
          setExportProgress((frame + 1) / plan.totalFrames);
        }
        while (videoEncoder.encodeQueueSize > 4) {
          if (exportCancelRef.current) throw new Error('__cancelled__');
          if (encoderError) throw encoderError;
          await yieldUi();
        }
        if (frame % 10 === 9) await yieldUi();
      }
      await videoEncoder.flush();
      videoEncoder.close();
      if (encoderError) throw encoderError;
      muxer.finalize();
      const blob = muxReceiver.finish('video/mp4');
      if (blob.size === 0) throw new Error('書き出し結果が空でした');
      // シェア用 File はここで1回だけ事前生成する（押下時は同期的に渡すだけ）
      prepareDownload(blob, 'compare-canvas.mp4');
      // 合成用の保持は手放し、シェア用 Blob/File だけ残す（v8.1.21）。
      // デコード済み音声ミックスのキャッシュも完了時点で解放する
      // （次回書き出しでは音声を読み直す）。
      decodedAudioRef.current = null;
      mixed = null;
      setNotice('書き出しが終わりました。シェアボタンから保存・送信できます');
    } catch (err) {
      if (err && err.message === '__wait_cancelled__') {
        setNotice('応答待ちをキャンセルしたため、書き出しを中止しました');
      } else if (err && err.message === '__cancelled__') {
        setNotice('書き出しを中止しました');
      } else {
        setNotice(`書き出しに失敗しました: ${err?.message || err}`);
      }
    } finally {
      try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch { /* noop */ }
      try { if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close(); } catch { /* noop */ }
      // mediabunny の Input（デコーダ）と合成用キャンバスを解放する。
      // 残るのはシェア用 Blob/File とプレビュー用の動画だけ。
      disposeMediabunnySinks();
      try { canvas.width = 0; canvas.height = 0; } catch { /* noop */ }
      setExporting(false);
      setExportFrame(null);
      setDriftText('');
    }
  };

  const startExport = async () => {
    if (items.length === 0 || exporting) return;
    decodedAudioRef.current = null;
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
      setNotice('この環境は WebCodecs（VideoEncoder）に対応していないため、フレーム刻み書き出しができません');
      setShowFallback(true);
      return;
    }
    try { await startFrameExport(); } finally { disposeMediabunnySinks(); endFrameExportWake(); }
  };

  const startRealtimeExport = async () => {
    if (items.length === 0 || exporting) return;
    if (typeof MediaRecorder === 'undefined') {
      setNotice('この環境は MediaRecorder に対応していないため、比較動画を書き出せません');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = outSize.w;
    canvas.height = outSize.h;
    if (typeof canvas.captureStream !== 'function') {
      setNotice('この環境は canvas.captureStream に対応していないため、比較動画を書き出せません');
      return;
    }
    const mimeType = pickMimeType();
    if (mimeType === null) {
      setNotice('この環境は MediaRecorder に対応していないため、比較動画を書き出せません');
      return;
    }
    setNotice('');
    clearDownload();
    exportCancelRef.current = false;
    const graph = ensureAudioGraph();
    if (graph) {
      connectAudio(graph);
      try { await graph.ctx.resume(); } catch { /* 音声なしで続行 */ }
    } else {
      setNotice('WebAudio が使えないため、音声なしで書き出します');
    }
    const stream = canvas.captureStream(30);
    if (graph) {
      for (const track of graph.dest.stream.getAudioTracks()) stream.addTrack(track);
    }
    let recorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: compareQualityBitrate(quality) } : undefined);
    } catch (err) {
      setNotice(`書き出しを開始できませんでした: ${err?.message || err}`);
      return;
    }
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const ctx = canvas.getContext('2d');
    const dur = globalDuration;
    setExporting(true);
    setExportProgress(0);
    setPlaying(false);
    playingRef.current = false;
    globalRef.current = 0;
    setGlobalTime(0);
    // 開始バリア: 全員そろってから記録開始
    const aligned = await alignVideos(0);
    if (aligned.cancelled || exportCancelRef.current) { setExporting(false); return; }
    recorder.start(250);
    setPlaying(true);
    playingRef.current = true;
    syncVideos(0, true);
    const startedAt = performance.now();
    let lastDriftAt = 0;
    const drawLoop = () => {
      drawFrame(ctx, canvas.width, canvas.height);
      const g = globalRef.current;
      setExportProgress(dur > 0 ? Math.min(1, g / dur) : 0);
      const elapsed = (performance.now() - startedAt) / 1000;
      if (performance.now() - lastDriftAt > 500) {
        lastDriftAt = performance.now();
        const parts = itemsRef.current.map((item) => {
          const v = videoRefs.current.get(item.id);
          if (!v) return `${item.name}: -`;
          const target = compareSyncTarget(g, item.offset, item.duration || v.duration || 0);
          const diff = v.currentTime - target;
          return `${item.name}: ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}秒`;
        });
        setDriftText(`ずれ（現在-目標） ${parts.join(' / ')}`);
      }
      if (exportCancelRef.current || g >= dur - 0.02 || elapsed > dur + 10) {
        setPlaying(false);
        playingRef.current = false;
        syncVideos(g, false);
        recorder.onstop = () => {
          setExporting(false);
          setDriftText('');
          if (exportCancelRef.current) {
            setNotice('書き出しを中止しました');
            return;
          }
          const type = recorder.mimeType || mimeType || 'video/webm';
          const ext = type.includes('mp4') ? 'mp4' : 'webm';
          const blob = new Blob(chunks, { type });
          // 記録用チャンク・ストリーム・キャンバスを解放し、シェア用だけ残す
          chunks.length = 0;
          for (const track of stream.getTracks()) { try { track.stop(); } catch { /* noop */ } }
          try { canvas.width = 0; canvas.height = 0; } catch { /* noop */ }
          decodedAudioRef.current = null;
          prepareDownload(blob, `compare-canvas.${ext}`);
          setNotice('書き出しが終わりました。シェアボタンから保存・送信できます');
        };
        try { recorder.stop(); } catch { setExporting(false); }
        return;
      }
      requestAnimationFrame(drawLoop);
    };
    requestAnimationFrame(drawLoop);
  };

  // シェア押下（v8.1.21）。事前生成済みの File を、await を挟まず同期的に
  // navigator.share へ渡す（ユーザー操作の文脈を切らない）。
  // 結果は成功・キャンセル・失敗のいずれも必ず画面に表示する。
  // iOS ではシートが出る前に AbortError になることがあり、本当の
  // キャンセルと区別できないため、その旨も書く（黙って無反応にしない）。
  const handleShareResult = () => {
    if (!download || sharingRef.current) return;
    sharingRef.current = true;
    const promise = sharePreparedFile(download.file, '比較動画');
    setSharing(true);
    setShareStatus('シェアシートを開いています…');
    promise.then((res) => {
      sharingRef.current = false;
      setSharing(false);
      if (res.status === 'shared') {
        setShareStatus('シェアが完了しました');
      } else if (res.status === 'cancelled') {
        setShareStatus(`シェアはキャンセルされました（${res.errorName}）。シートが出ずにこの表示になった場合は、ファイルが大きすぎる等で開けなかった可能性があります。ダウンロードも試してください`);
      } else {
        setShareStatus(`シェアできませんでした（${res.errorName}: ${res.message}）。ダウンロードボタンから保存してください`);
      }
    });
  };

  return html`
    <div className="fixed inset-0 z-[90] bg-black/80 flex items-stretch justify-center p-2 sm:p-4"
      onDragOver=${(e) => e.preventDefault()}
      onDrop=${(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
      <div className="bg-zinc-950 border border-zinc-700 rounded-xl w-full max-w-6xl flex flex-col overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800">
          <span className="font-bold text-sm">比較キャンバス</span>
          <span className="text-[11px] text-zinc-400">複数動画を同時再生して画面分割で比較・書き出し。プロジェクトには保存されません（この画面を開いている間だけ）</span>
          <div className="flex-1"></div>
          <button className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs" onClick=${onClose}>閉じる</button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-zinc-800 text-xs">
          <button className="px-3 py-1.5 rounded bg-sky-700 hover:bg-sky-600 font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            disabled=${exporting}
            title=${exporting ? '書き出し中は動画を追加・削除できません' : ''}
            onClick=${() => fileInputRef.current?.click()}>動画を追加</button>
          ${exporting && html`<span className="text-amber-300">書き出し中は動画を追加・削除できません（中止すると操作できます）</span>`}
          <input ref=${fileInputRef} type="file" accept="video/*" multiple className="hidden"
            onChange=${(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <span className="text-zinc-400">ドラッグ&ドロップでも追加できます（最大${COMPARE_MAX_VIDEOS}本）</span>
          <div className="flex-1"></div>
          <label className="flex items-center gap-1">並び
            <select className="bg-zinc-800 rounded px-1 py-1" value=${layoutMode}
              onChange=${(e) => setLayoutMode(e.target.value)}>
              <option value="auto">自動</option>
              <option value="columns">横並び</option>
              <option value="rows">縦並び</option>
              <option value="grid">格子</option>
            </select>
          </label>
          <label className="flex items-center gap-1">書き出し解像度
            <select className="bg-zinc-800 rounded px-1 py-1" value=${orientation}
              onChange=${(e) => setOrientation(e.target.value)}>
              <option value="landscape">1920×1080（横）</option>
              <option value="portrait">1080×1920（縦）</option>
            </select>
          </label>
          <label className="flex items-center gap-1">書き出し画質
            <select className="bg-zinc-800 rounded px-1 py-1" value=${quality}
              disabled=${exporting}
              onChange=${(e) => changeQuality(e.target.value)}>
              ${COMPARE_QUALITY_OPTIONS.map((o) => html`<option key=${o.id} value=${o.id}>${o.label}</option>`)}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked=${burnLabels} onChange=${(e) => setBurnLabels(e.target.checked)} />
            ファイル名ラベルを焼き込む
          </label>
        </div>

        ${aligning && html`<div className="px-3 py-1.5 text-xs bg-sky-950 text-sky-200 border-b border-sky-800">${aligning}</div>`}
        ${loadStatus && html`<div className="px-3 py-1.5 text-xs bg-sky-950 text-sky-200 border-b border-sky-800 tabular-nums">${loadStatus}</div>`}
        ${notice && html`<div className="px-3 py-1.5 text-xs bg-amber-950 text-amber-200 border-b border-amber-800">${notice}</div>`}
        ${waitStatus && html`<div className="px-3 py-1.5 text-xs bg-sky-950 text-sky-200 border-b border-sky-800 tabular-nums">${waitStatus}</div>`}
        ${waitPrompt && html`
          <div className="px-3 py-2 text-xs bg-amber-950 text-amber-100 border-b border-amber-800 flex flex-wrap items-center gap-2">
            <span>${waitPrompt.message}</span>
            <button className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 font-bold" onClick=${() => answerWaitPrompt('wait')}>待つ</button>
            <button className="px-3 py-1.5 rounded bg-rose-700 hover:bg-rose-600 font-bold" onClick=${() => answerWaitPrompt('cancel')}>キャンセル</button>
          </div>`}

        <div className="flex-1 overflow-auto p-3 flex flex-col gap-3">
          <div className="relative w-full bg-black rounded overflow-hidden mx-auto sticky top-0 z-10 shrink-0"
            style=${{ aspectRatio: `${outSize.w} / ${outSize.h}`, maxHeight: '62vh' }}>
            ${items.length === 0 && html`
              <div className="absolute inset-0 flex items-center justify-center text-zinc-500 text-sm">
                動画を追加してください
              </div>`}
            ${items.map((item, idx) => {
              const cell = layout.cells[idx] || { x: 0, y: 0, w: 1, h: 1 };
              return html`
                <div key=${item.id} className="absolute border border-zinc-800 bg-black"
                  style=${{
                    left: `${cell.x * 100}%`, top: `${cell.y * 100}%`,
                    width: `${cell.w * 100}%`, height: `${cell.h * 100}%`,
                  }}>
                  <video
                    ref=${(el) => { if (el) videoRefs.current.set(item.id, el); }}
                    src=${item.url}
                    muted=${item.muted || frameExportMuted}
                    playsInline
                    preload="none"
                    className="w-full h-full object-contain"
                    onLoadedMetadata=${(e) => {
                      const el = e.currentTarget;
                      updateItem(item.id, {
                        duration: el.duration || 0,
                        width: el.videoWidth || 0,
                        height: el.videoHeight || 0,
                      });
                      // 最初のフレームを表示させるため現在位置へ一度シークする（真っ黒対策）
                      if (!playingRef.current) {
                        const target = compareSyncTarget(globalRef.current, item.offset, el.duration || 0);
                        try { el.currentTime = Math.min(Math.max(target, 0.001), Math.max(0.001, (el.duration || 0.002) - 0.001)); } catch { /* noop */ }
                      }
                    }}
                    onLoadedData=${(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0) updateItem(item.id, { duration: el.duration, width: el.videoWidth || item.width, height: el.videoHeight || item.height });
                    }}
                  ></video>
                  ${burnLabels && html`
                    <div className="absolute left-1 bottom-1 max-w-[95%] truncate bg-black/65 text-white text-[11px] px-1.5 py-0.5 rounded">
                      ${item.name}
                    </div>`}
                </div>`;
            })}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button className="px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-600 font-bold disabled:opacity-40"
              disabled=${items.length === 0} onClick=${togglePlay}>
              ${playing ? '一時停止' : '再生'}
            </button>
            <span className="tabular-nums">${fmtTime(globalTime)} / ${fmtTime(globalDuration)}</span>
            <input type="range" className="flex-1" min="0" max=${Math.max(0.01, globalDuration)} step="0.01"
              value=${Math.min(globalTime, globalDuration || 0)}
              onInput=${(e) => seek(Number(e.target.value))} />
            ${exporting
              ? html`<button className="px-3 py-2 rounded bg-rose-700 hover:bg-rose-600 font-bold"
                  onClick=${() => { exportCancelRef.current = true; answerWaitPrompt('cancel'); }}>書き出し中止</button>`
              : html`<button className="px-3 py-2 rounded bg-violet-700 hover:bg-violet-600 font-bold disabled:opacity-40"
                  disabled=${items.length === 0} onClick=${startExport}>比較動画を書き出す</button>`}
          </div>
          <div className="text-[11px] text-zinc-400">
            プレビューが真っ黒な場合は一度再生してください。プレビュー再生は実時間再生のため端末によってずれが見えることがあります。書き出しは1/30秒刻みで全動画をそろえてから描くため、フレーム単位で同期します（実時間より遅くなることがあります）。
          </div>
          ${items.length > 0 && globalDuration > 0 && html`
            <div className="text-[11px] text-zinc-400 tabular-nums">
              <span>推定サイズ</span>: <span>約${(estimatedBytes / 1048576).toFixed(1)}MB</span>
              ${estimatedBytes > COMPARE_SHARE_LARGE_BYTES && (quality === 'smallest'
                ? html`<span className="text-amber-300"> 推定100MB超のためシェアできない場合があります。ダウンロードも試してください</span>`
                : html`<span className="text-amber-300"> 推定100MB超のためシェアできない場合があります。軽量も選べます</span>`)}
            </div>`}
          ${audioChoice && html`
            <div className="text-xs bg-amber-950 border border-amber-800 rounded px-3 py-2 flex flex-col gap-2">
              <div>音声を読み取れない動画があります。黙って無音にはしません。</div>
              ${audioChoice.failures.map((f) => html`<div className="text-amber-200">${f}</div>`)}
              <div className="flex gap-2">
                <button className="px-3 py-1.5 rounded bg-violet-700 hover:bg-violet-600 font-bold"
                  onClick=${async () => { try { await startFrameExport({ skipAudio: true }); } finally { disposeMediabunnySinks(); endFrameExportWake(); } }}>映像のみで書き出す</button>
                <button className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700"
                  onClick=${() => setAudioChoice(null)}>中止</button>
              </div>
            </div>`}
          ${showFallback && !exporting && html`
            <div className="text-xs flex items-center gap-2">
              <button className="px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-600 font-bold"
                onClick=${() => { setShowFallback(false); startRealtimeExport(); }}>
                実時間記録で書き出す（ずれの可能性あり）
              </button>
            </div>`}
          ${exporting && html`
            <div className="text-xs text-zinc-300">
              ${exportFrame
                ? html`書き出し中… ${exportFrame.phase || `${exportFrame.frame} / ${exportFrame.total} フレーム（${Math.round(exportProgress * 100)}%）`}（1/30秒刻みで全動画をそろえて描きます。実時間より遅くなることがあります。終わるまでこの画面を開いたままにしてください）`
                : html`書き出し中… ${Math.round(exportProgress * 100)}%（実時間で記録します。終わるまでこの画面を開いたままにしてください）`}${driftText && html`<div className="tabular-nums text-zinc-400">${driftText}</div>`}
              <div className="h-2 bg-zinc-800 rounded mt-1">
                <div className="h-2 bg-violet-500 rounded" style=${{ width: `${exportProgress * 100}%` }}></div>
              </div>
            </div>`}
          ${download && (() => {
            const shareable = download.shareable;
            const sizeMb = (download.size / 1048576).toFixed(1);
            const large = download.size > COMPARE_SHARE_LARGE_BYTES;
            const shareBtn = html`
              <button className=${shareable
                  ? 'px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-600 font-bold disabled:opacity-40'
                  : 'px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40'}
                disabled=${sharing} onClick=${handleShareResult}>
                ${sharing ? 'シェア中…' : `シェアする（${sizeMb}MB）`}
              </button>`;
            const dlBtn = html`
              <button className=${shareable
                  ? 'px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700'
                  : 'px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-600 font-bold'}
                onClick=${() => downloadBlobUrl(download.url, download.name)}>
                ダウンロード（${sizeMb}MB）
              </button>`;
            return html`
              <div className="flex flex-col gap-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-zinc-300">${download.name}</span>
                  ${shareable ? html`${shareBtn}${dlBtn}` : html`${dlBtn}`}
                </div>
                ${large && shareable && html`<div className="text-amber-300">大きいためシェアできない場合があります。ダウンロードも試してください</div>`}
                ${shareStatus && html`<div className="text-zinc-200">${shareStatus}</div>`}
              </div>`;
          })()}

          <div className="flex flex-col gap-1">
            ${items.map((item) => html`
              <div key=${item.id} className="flex flex-wrap items-center gap-2 bg-zinc-900 border border-zinc-800 rounded px-2 py-1.5 text-xs">
                <span className="font-medium truncate max-w-[40%]">${item.name}</span>
                <span className="text-zinc-400 tabular-nums">${item.width ? `${item.width}×${item.height} / ` : ''}${fmtTime(item.duration)}</span>
                <div className="flex-1"></div>
                <span>開始オフセット（秒）</span>
                <button className="px-1.5 py-0.5 rounded bg-zinc-800" onClick=${() => updateItem(item.id, { offset: Math.round((item.offset - 0.1) * 10) / 10 })}>-0.1</button>
                <input type="number" step="0.1" className="w-20 bg-zinc-800 rounded px-1 py-0.5 tabular-nums"
                  value=${item.offset}
                  onChange=${(e) => updateItem(item.id, { offset: Number(e.target.value) || 0 })} />
                <button className="px-1.5 py-0.5 rounded bg-zinc-800" onClick=${() => updateItem(item.id, { offset: Math.round((item.offset + 0.1) * 10) / 10 })}>+0.1</button>
                <button className="px-2 py-0.5 rounded bg-zinc-800" onClick=${() => updateItem(item.id, { muted: !item.muted })}>
                  ${item.muted ? 'ミュート解除' : 'ミュート'}
                </button>
                <button className="px-2 py-0.5 rounded bg-rose-900 hover:bg-rose-800 disabled:opacity-40 disabled:cursor-not-allowed"
                  disabled=${exporting}
                  title=${exporting ? '書き出し中は動画を追加・削除できません' : ''}
                  onClick=${() => removeItem(item.id)}>削除</button>
              </div>`)}
          </div>
        </div>
      </div>
    </div>
  `;
}
