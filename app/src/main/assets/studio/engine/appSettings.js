/**
 * v6.18.0: アプリ設定（旧 previewSettings.js を改名）。設定画面（settingsModal.js）から編集する。
 * - 自動保存: ON/OFF・編集が止まってから保存するまでの秒数
 * - 新バージョンのお知らせポップアップ: 表示する/しない
 * v7.0.3: センチネル常時表示: ON/OFF（既定OFF。ONでセッション記録バッジが常駐表示）
 * v6.17.2: プレビューの描画設定（fps上限・描画解像度）
 * - fps上限: 'auto'（画面のリフレッシュごと＝従来どおり）/ 60 / 30 / 24
 * - 解像度: 'fit'（表示サイズ×画面倍率で描く＝見た目は同じで軽い）/ 'full'（常に720×1280＝従来どおり）
 * 書き出し・全画面の本番確認・スナップショットには影響しない。
 */
import { useEffect, useRef, useState } from '/runtime/react.js';
import { STAGE_WIDTH, STAGE_HEIGHT } from './renderer.js?ver=8.4.2';

const FPS_KEY = 'vermilion_studio_preview_fps_cap';
const RES_KEY = 'vermilion_studio_preview_resolution';
const SHADOW_KEY = 'vermilion_studio_preview_shadow'; // v6.18.8
const SHADOW_AUTO_KEY = 'vermilion_studio_preview_shadow_auto'; // v6.18.12
export const PREVIEW_SHADOW_OPTIONS = ['full', 'lite', 'off'];
export const PREVIEW_FPS_OPTIONS = ['auto', 60, 30, 24];
export const PREVIEW_RES_OPTIONS = ['fit', 'full'];

function readStore(key, fallback) {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch (_) {
    return fallback;
  }
}
function writeStore(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch (_) {}
}
function normFps(v) {
  const n = Number(v);
  return n === 60 || n === 30 || n === 24 ? n : 'auto';
}
function normRes(v) {
  return v === 'full' ? 'full' : 'fit';
}
function normShadow(v) {
  return v === 'lite' || v === 'off' ? v : 'full';
}

export const previewSettings = {
  fpsCap: normFps(readStore(FPS_KEY, 'auto')),
  resolution: normRes(readStore(RES_KEY, 'fit')),
  shadow: normShadow(readStore(SHADOW_KEY, 'full')), // v6.18.8: プレビューの影（書き出しは常に本番どおり）
  shadowAuto: readStore(SHADOW_AUTO_KEY, '1') !== '0', // v6.18.12: 再生中に重いときだけ影を自動で「軽量」へ
  subs: new Set(),
  setShadowAuto(v) {
    this.shadowAuto = Boolean(v);
    writeStore(SHADOW_AUTO_KEY, this.shadowAuto ? '1' : '0');
    resetShadowAuto();
    this.emit();
  },
  setShadow(v) {
    this.shadow = normShadow(v);
    writeStore(SHADOW_KEY, this.shadow);
    this.emit();
  },
  setFpsCap(v) {
    this.fpsCap = normFps(v);
    writeStore(FPS_KEY, this.fpsCap);
    this.emit();
  },
  setResolution(v) {
    this.resolution = normRes(v);
    writeStore(RES_KEY, this.resolution);
    this.emit();
  },
  emit() {
    this.subs.forEach((fn) => {
      try {
        fn(this);
      } catch (_) {}
    });
  },
  subscribe(fn) {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  },
};

// ---- v6.18.0: 自動保存・お知らせポップアップ ----
const AUTOSAVE_ON_KEY = 'vermilion_studio_autosave_enabled';
const AUTOSAVE_DELAY_KEY = 'vermilion_studio_autosave_delay_sec';
const WHATSNEW_KEY = 'vermilion_studio_whatsnew_popup';
const DEBUG_MODE_KEY = 'vermilion_studio_debug_mode'; // v6.18.32: デバッグモード（この端末だけ）
const SENTINEL_ALWAYS_KEY = 'vermilion_studio_sentinel_always_visible'; // v7.0.3: センチネル常時表示（既定OFF）
export const AUTOSAVE_DELAY_OPTIONS = [1, 2, 5, 10, 30];
function normDelay(v) {
  const n = Number(v);
  return AUTOSAVE_DELAY_OPTIONS.includes(n) ? n : 2;
}

// v6.18.1: ヘッダーに出すクイック追加ボタン（既定はすべて非表示。読込メニューからはいつでも使える）
const HEADER_BTN_KEY = 'vermilion_studio_header_buttons';
// v6.18.3: 読込メニューと重なる「分割管理」「素材追加」も既定で非表示
export const HEADER_BUTTON_DEFS = [
  { id: 'modular', label: '分割管理' },
  { id: 'assetAdd', label: '素材追加' },
  { id: 'audio', label: '音源' },
  { id: 'image', label: '画像' },
  { id: 'video', label: '動画≤10s' },
  { id: 'se', label: 'SE≤3s' },
  { id: 'export', label: '動画出力・GIF' }, // v6.18.4: 保存メニューと重なる書き出しボタン列
];
function readHeaderButtons() {
  const raw = String(readStore(HEADER_BTN_KEY, '') || '');
  const set = new Set(raw.split(',').map((x) => x.trim()).filter(Boolean));
  const out = {};
  HEADER_BUTTON_DEFS.forEach((d) => {
    out[d.id] = set.has(d.id);
  });
  return out;
}

export const appSettings = {
  headerButtons: readHeaderButtons(),
  autoSaveEnabled: readStore(AUTOSAVE_ON_KEY, '1') !== '0',
  autoSaveDelaySec: normDelay(readStore(AUTOSAVE_DELAY_KEY, '2')),
  whatsNewPopup: readStore(WHATSNEW_KEY, '1') !== '0',
  debugMode: readStore(DEBUG_MODE_KEY, '0') === '1',
  sentinelAlwaysVisible: readStore(SENTINEL_ALWAYS_KEY, '0') === '1', // v7.0.3: 既定OFF（変化時だけ表示）
  subs: new Set(),
  set(patch) {
    if (patch.headerButtons && typeof patch.headerButtons === 'object') {
      this.headerButtons = { ...this.headerButtons, ...patch.headerButtons };
      writeStore(HEADER_BTN_KEY, Object.keys(this.headerButtons).filter((k) => this.headerButtons[k]).join(','));
    }
    if (patch.autoSaveEnabled !== undefined) {
      this.autoSaveEnabled = Boolean(patch.autoSaveEnabled);
      writeStore(AUTOSAVE_ON_KEY, this.autoSaveEnabled ? '1' : '0');
    }
    if (patch.autoSaveDelaySec !== undefined) {
      this.autoSaveDelaySec = normDelay(patch.autoSaveDelaySec);
      writeStore(AUTOSAVE_DELAY_KEY, this.autoSaveDelaySec);
    }
    if (patch.whatsNewPopup !== undefined) {
      this.whatsNewPopup = Boolean(patch.whatsNewPopup);
      writeStore(WHATSNEW_KEY, this.whatsNewPopup ? '1' : '0');
    }
    if (patch.debugMode !== undefined) {
      this.debugMode = Boolean(patch.debugMode);
      writeStore(DEBUG_MODE_KEY, this.debugMode ? '1' : '0');
    }
    if (patch.sentinelAlwaysVisible !== undefined) {
      this.sentinelAlwaysVisible = Boolean(patch.sentinelAlwaysVisible);
      writeStore(SENTINEL_ALWAYS_KEY, this.sentinelAlwaysVisible ? '1' : '0');
    }
    this.subs.forEach((fn) => {
      try {
        fn(this);
      } catch (_) {}
    });
  },
  subscribe(fn) {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  },
};

export function useAppSettings() {
  const pick = (s) => ({
    autoSaveEnabled: s.autoSaveEnabled,
    autoSaveDelaySec: s.autoSaveDelaySec,
    whatsNewPopup: s.whatsNewPopup,
    debugMode: s.debugMode,
    sentinelAlwaysVisible: s.sentinelAlwaysVisible,
    headerButtons: { ...s.headerButtons },
  });
  const [snap, setSnap] = useState(() => pick(appSettings));
  useEffect(() => appSettings.subscribe((s) => setSnap(pick(s))), []);
  return snap;
}

export function usePreviewSettings() {
  const pick = (s) => ({ fpsCap: s.fpsCap, resolution: s.resolution, shadow: s.shadow, shadowAuto: s.shadowAuto });
  const [snap, setSnap] = useState(() => pick(previewSettings));
  useEffect(() => previewSettings.subscribe((s) => setSnap(pick(s))), []);
  return snap;
}

/**
 * v6.18.12: 影の自動調整。影が「本番どおり」かつ自動調整ONのとき、再生中の1フレームの描画時間
 * （編集プレビュー＋小窓の合計）を見て、目標を超え続けたらその再生の間だけ影を「軽量」で描く。
 * 停止・一時停止すると「本番どおり」に戻る。書き出し・全画面の本番確認には関係しない。
 * 目標: fps上限があれば1フレームの間隔の8割、「自動」なら30fps相当（約26.7ms）。
 */
const shadowAutoState = { lite: false, ema: 0, n: 0, lastT: NaN, frameMs: 0 };
export function resetShadowAuto() {
  shadowAutoState.lite = false;
  shadowAutoState.ema = 0;
  shadowAutoState.n = 0;
  shadowAutoState.lastT = NaN;
  shadowAutoState.frameMs = 0;
}
function shadowAutoActive() {
  return previewSettings.shadow === 'full' && previewSettings.shadowAuto;
}
/** プレビュー描画に使う影の品質を返す（停止中は自動調整の状態を解除する） */
export function resolvePreviewShadow(isPlaying) {
  if (!shadowAutoActive()) return previewSettings.shadow;
  if (!isPlaying) {
    if (shadowAutoState.n || shadowAutoState.lite) resetShadowAuto();
    return 'full';
  }
  return shadowAutoState.lite ? 'lite' : 'full';
}
/** 再生中の描画時間を報告する。同じ時刻の描画（プレビュー＋小窓）は合算して1フレームとみなす */
export function reportPreviewFrameMs(t, ms, isPlaying) {
  if (!isPlaying || !shadowAutoActive() || shadowAutoState.lite) return;
  const st = shadowAutoState;
  if (t === st.lastT) {
    st.frameMs += ms;
    return;
  }
  if (st.lastT === st.lastT && st.frameMs > 0) {
    st.ema = st.n ? st.ema * 0.85 + st.frameMs * 0.15 : st.frameMs;
    st.n += 1;
    const cap = previewSettings.fpsCap;
    const budget = (cap === 'auto' ? 1000 / 30 : 1000 / cap) * 0.8;
    // 再生開始直後の数フレーム（画像の準備などで一時的に重い）は判定しない
    if (st.n >= 12 && st.ema > budget) st.lite = true;
  }
  st.lastT = t;
  st.frameMs = ms;
}
export function isShadowAutoLite() {
  return shadowAutoActive() && shadowAutoState.lite;
}

/**
 * fps上限の判定器。true を返したフレームだけ描く。'auto' のときは常に true（従来どおり）。
 */
export function createFrameGate() {
  let last = 0;
  return (now) => {
    const cap = previewSettings.fpsCap;
    if (cap === 'auto') {
      last = now;
      return true;
    }
    const iv = 1000 / cap;
    if (last && now - last < iv - 2) return false;
    // ずれを溜めずに一定間隔で刻む（大きく遅れた場合は今から数え直す）
    last = last && now - last < iv * 2 ? last + iv : now;
    return true;
  };
}

/**
 * canvas の描画ピクセル数を「表示サイズ × devicePixelRatio」に合わせる（上限はステージ寸法）。
 * resolution === 'full' のときは常にステージ寸法（v8.1.0: プロジェクトのステージに追従）。
 * canvas が後から表示された／差し替わった場合にも追従する。
 */
export function useCanvasRenderSize(canvasRef, resolution) {
  const [size, setSize] = useState({ w: STAGE_WIDTH, h: STAGE_HEIGHT });
  const obsRef = useRef({ el: null, mode: null, stageKey: null, ro: null, onWin: null });
  useEffect(() => {
    const st = obsRef.current;
    const el = resolution === 'full' ? null : canvasRef.current;
    // v8.1.0: ステージサイズが変わったら 'full' でも寸法を取り直す。
    const stageKey = `${STAGE_WIDTH}x${STAGE_HEIGHT}`;
    if (st.el === el && st.mode === resolution && st.stageKey === stageKey) return;
    if (st.ro) st.ro.disconnect();
    if (st.onWin) window.removeEventListener('resize', st.onWin);
    st.el = el;
    st.mode = resolution;
    st.stageKey = stageKey;
    st.ro = null;
    st.onWin = null;
    if (!el) {
      setSize((s) => (s.w === STAGE_WIDTH && s.h === STAGE_HEIGHT ? s : { w: STAGE_WIDTH, h: STAGE_HEIGHT }));
      return;
    }
    const update = () => {
      const cssW = el.clientWidth || 0;
      if (cssW <= 0) return;
      const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      // 8px単位で丸めて、ウィンドウを少し動かしただけで作り直さないようにする
      let w = Math.ceil((cssW * dpr) / 8) * 8;
      w = Math.max(120, Math.min(STAGE_WIDTH, w));
      const h = Math.round((w * STAGE_HEIGHT) / STAGE_WIDTH);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      st.ro = new ResizeObserver(update);
      st.ro.observe(el);
    }
    st.onWin = update;
    window.addEventListener('resize', update);
  });
  useEffect(
    () => () => {
      const st = obsRef.current;
      if (st.ro) st.ro.disconnect();
      if (st.onWin) window.removeEventListener('resize', st.onWin);
    },
    []
  );
  return size;
}
