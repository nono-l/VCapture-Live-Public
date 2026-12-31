import { renderStyledTextToContext, measureStyledTextBounds, applyEffectSetToTextStyle, computeGlyphSignedDistance, setRenderEffectSets as setAudioRenderEffectSets, getRenderEffectSets, isTextCardItem, getDeckItemCanvas } from './audio.js?ver=8.4.2';
import { normalizeEffectSets, normalizeEffectSetName, resolveEffectSet, computeJellyWobbleScale, computeWaveOffset } from './effectSets.js?ver=8.4.2';
import { renderMidiStageCanvas } from './midiMain.js?ver=8.4.2';
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';
import { formatAiStateMarkHudLines } from './aiStateMark.js?ver=8.4.2';
import { canvasBlurFilterSupported, glBlurRegion, canvasBlurRegion, shadowCanvasCpu } from './glBlur.js?ver=8.4.2';
import {
  normalizeSwapMorphFields,
  clipUsesSwapMorph,
  evaluateSwapMorph,
  getMorphPlan,
  plainSideOf,
  clampToNode,
  renderMorph,
  getMorphField,
  hasMorphField,
  clearMorphImageCaches,
} from './assetMorph.js?ver=8.4.2';
import {
  buildFlexView,
  clearFlexImageCaches,
  clipUsesFlexBone,
  evaluateFlexAngles,
  flexAltAssetIds,
  flexAltGeo,
  flexLagAt,
  flexPointsToGeo,
  flexUnmapPoint,
  flexViewOverflow,
  flexViewPoint,
  getFlexConfig,
  getFlexRig,
  renderFlexView,
} from './flexBone.js?ver=8.4.2';
import { clearDyeCache, clipUsesDye, dyeCacheState, getDyedDrawable } from './partDye.js?ver=8.4.2';

// v8.1.0: ステージ (キャンバス) サイズはプロジェクトの属性になった。
// 既定は従来どおり 720x1280。モジュール状態として保持し、読み込み・
// サイズ変更のたびに setStageSize で差し替える。STAGE_WIDTH/HEIGHT は
// ライブバインディング (let) なので、呼び出し時に読む既存コードは
// そのまま追従する。ステージは座標系 (論理座標) であり、書き出し
// 解像度はその上に乗る出力ピクセルの倍率にすぎない。
export let STAGE_WIDTH = 720;
export let STAGE_HEIGHT = 1280;
export const DEFAULT_STAGE_SIZE = { width: 720, height: 1280 };
export const STAGE_PRESETS = [
  { id: 'portrait-9-16', width: 720, height: 1280, label: '720×1280 (9:16)' },
  { id: 'landscape-16-9', width: 1280, height: 720, label: '1280×720 (16:9)' },
  { id: 'square-1-1', width: 1080, height: 1080, label: '1080×1080 (1:1)' },
  { id: 'portrait-3-4', width: 960, height: 1280, label: '960×1280 (3:4)' },
  { id: 'landscape-4-3', width: 1280, height: 960, label: '1280×960 (4:3)' },
];

/**
 * 任意の形 ({width,height} / {w,h} / [w,h]) をステージサイズへ正規化する。
 * 各辺は 16..4096 に丸めてクランプ。使える値がなければ null。
 */
export function normalizeStageSize(value) {
  if (!value) return null;
  let w;
  let h;
  if (Array.isArray(value)) {
    w = Number(value[0]);
    h = Number(value[1]);
  } else if (typeof value === 'object') {
    w = Number(value.width ?? value.w);
    h = Number(value.height ?? value.h);
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const clampSide = (n) => Math.max(16, Math.min(4096, Math.round(n)));
  return { width: clampSide(w), height: clampSide(h) };
}

export function getStageSize() {
  return { width: STAGE_WIDTH, height: STAGE_HEIGHT };
}

/** ステージサイズを差し替える。正規化できない入力は無視し、現値を返す。 */
export function setStageSize(value) {
  const norm = normalizeStageSize(value);
  if (norm) {
    STAGE_WIDTH = norm.width;
    STAGE_HEIGHT = norm.height;
  }
  return getStageSize();
}
export const EXPORT_FPS = 30;
export const LANE_COUNT = 4;
export const LANE_NAMES = ['L1 BASE', 'L2 MID', 'L3 OVER', 'L4 FX'];
export const LANE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899'];

export const TRANSITIONS = [
  { id: 'cut', label: 'Cut' },
  { id: 'fade', label: 'Fade' },
  { id: 'zoomIn', label: 'Zoom In' },
  { id: 'zoomOut', label: 'Zoom Out' },
  { id: 'slideUp', label: 'Slide Up' },
  { id: 'slideDown', label: 'Slide Down' },
  { id: 'slideLeft', label: 'Slide Left' },
  { id: 'slideRight', label: 'Slide Right' },
  { id: 'spinIn', label: 'Spin In' },
  { id: 'flash', label: 'Flash' },
  { id: 'shake', label: 'Shake' },
  { id: 'glitch', label: 'Glitch' },
  // v8.1.6: 幾何学ワイプ（ラベルは日本語で持ち、en/zh/ko は i18n 辞書で訳す）
  { id: 'wipeDiagonal', label: '斜めワイプ' },
  { id: 'irisCircle', label: '円形アイリス' },
  { id: 'wipeDots', label: 'ドットワイプ' },
];

export const TEXT_ANIMATIONS = [
  { id: 'none', label: 'なし' },
  { id: 'typewriter', label: 'タイプライター' },
  { id: 'popChars', label: '1文字ずつ弾む' },
  { id: 'wave', label: 'ウェーブ揺れ' },
  { id: 'bounce', label: '全体バウンス' },
  { id: 'blink', label: 'ネオン点滅' },
  { id: 'karaoke', label: 'カラオケ色変化' },
  { id: 'trackingIn', label: '字間収束' },
  { id: 'charScatter', label: '文字バラバラ整列' },
  { id: 'charJitter', label: '文字ジッター揺らぎ' },
  { id: 'charDelay', label: 'ランダム遅延出現' },
];

export const BLEND_MODES = [
  { id: 'source-over', label: 'Normal' },
  { id: 'screen', label: 'Screen' },
  { id: 'lighter', label: 'Lighter' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'difference', label: 'Diff' },
  { id: 'exclusion', label: 'Excl(反転)' },
];

export const BG_PRESETS = [
  { id: 'obsidian', label: '漆黒', c1: '#09090b', c2: '#09090b' },
  { id: 'crimson', label: '深紅グラデ', c1: '#3f0d12', c2: '#09090b' },
  { id: 'cyber', label: 'サイバー藍', c1: '#0c2442', c2: '#09090b' },
  { id: 'violet', label: 'ネオン紫', c1: '#2e1065', c2: '#09090b' },
  { id: 'white', label: '純白', c1: '#f4f4f5', c2: '#e4e4e7' },
];

export const SHAPE_TYPES = [
  { id: 'rect', label: '矩形・枠' },
  { id: 'circle', label: '円・リング' },
  { id: 'triangle', label: '三角・V字' },
  { id: 'stripe', label: '斜線ストライプ' },
  { id: 'checker', label: 'チェッカー柄' },
  { id: 'halftone', label: '網点ドット' },
  { id: 'burst', label: '集中線・放射' },
  { id: 'hudFrame', label: 'HUDサイバー枠' },
  { id: 'waveform', label: '音圧波形リング' },
];

export function normalizeShapeStyle(sh) {
  if (!sh || typeof sh !== 'object') return null;
  const validType = SHAPE_TYPES.some((t) => t.id === sh.type) ? sh.type : 'stripe';
  return {
    type: validType,
    color: String(sh.color || '#f43f5e'),
    accentColor: String(sh.accentColor || '#38bdf8'),
    strokeWidth: Math.max(0, Math.min(32, Number(sh.strokeWidth ?? 6) || 0)),
    fillOpacity: Math.max(0, Math.min(1, Number(sh.fillOpacity ?? 0.85))),
    speed: Math.max(-5, Math.min(5, Number(sh.speed ?? 1) || 0)),
    density: Math.max(2, Math.min(32, Math.round(Number(sh.density ?? 8) || 8))),
    width: Math.max(40, Math.min(1600, Math.round(Number(sh.width ?? STAGE_WIDTH) || STAGE_WIDTH))),
    height: Math.max(40, Math.min(2000, Math.round(Number(sh.height ?? STAGE_HEIGHT) || STAGE_HEIGHT))),
  };
}

// v8.0.1: 画像・動画・MIDIステージクリップの枠線＋ドロップシャドウ（frameStyle）。
// textStyle / shapeStyle クリップには付けない（既存の縁取り・strokeWidth があるため）。
// 色は #rrggbb / #rgb / rgba(r,g,b,a) を受理し、不正値は既定へ戻す（呼び出し側が
// 警告を出す。無言フォールバックにしない方針は projectArchive 側の検証が担う）。
export const FRAME_STYLE_DEFAULTS = {
  borderWidth: 0,
  borderColor: '#ffffff',
  borderRadius: 0,
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  shadowColor: 'rgba(0,0,0,0.45)',
};

export function isFrameColorValue(v) {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{3}$/.test(s)) return true;
  const m = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/);
  if (!m) return false;
  return Number(m[1]) <= 255 && Number(m[2]) <= 255 && Number(m[3]) <= 255;
}

function frameColorOr(v, fallback) {
  return isFrameColorValue(v) ? String(v).trim() : fallback;
}

function clampFrameNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeFrameStyle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    borderWidth: Math.round(clampFrameNum(raw.borderWidth, 0, 64, FRAME_STYLE_DEFAULTS.borderWidth)),
    borderColor: frameColorOr(raw.borderColor, FRAME_STYLE_DEFAULTS.borderColor),
    borderRadius: Math.round(clampFrameNum(raw.borderRadius, 0, 128, FRAME_STYLE_DEFAULTS.borderRadius)),
    shadowBlur: Math.round(clampFrameNum(raw.shadowBlur, 0, 128, FRAME_STYLE_DEFAULTS.shadowBlur)),
    shadowOffsetX: Math.round(clampFrameNum(raw.shadowOffsetX, -256, 256, FRAME_STYLE_DEFAULTS.shadowOffsetX)),
    shadowOffsetY: Math.round(clampFrameNum(raw.shadowOffsetY, -256, 256, FRAME_STYLE_DEFAULTS.shadowOffsetY)),
    shadowColor: frameColorOr(raw.shadowColor, FRAME_STYLE_DEFAULTS.shadowColor),
  };
}

// v8.1.3: すりガラス（背景ぼかし）。クリップの背後にその時点で描かれている
// 下層をぼかしてから自クリップを描く。filters とは別の任意項目で、
// { px: 0〜40, tint: 0〜100 }（tint は乳白ティントの強さ %）。
// px が 0 以下なら未使用として null（保存時に項目ごと落ち、未使用
// プロジェクトの保存バイトは v8.1.2 と一致する。frameStyle と同じ流儀）。
export const BACKDROP_BLUR_DEFAULTS = { px: 0, tint: 40 };

export function normalizeBackdropBlur(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const px = clampFrameNum(raw.px, 0, 40, 0);
  if (!(px > 0)) return null;
  return {
    px: Math.round(px * 10) / 10,
    tint: Math.round(clampFrameNum(raw.tint, 0, 100, BACKDROP_BLUR_DEFAULTS.tint)),
  };
}

export function backdropBlurHasEffect(bb) {
  return Boolean(bb && typeof bb === 'object' && (Number(bb.px) || 0) > 0);
}

// v8.1.6: posterizeFps（コマ落とし）。クリップの任意項目で、KF補間・
// トランジション進行の評価時刻を 1/fps 秒の格子に量子化する。
// 未設定・不正値（1〜60 の範囲外）は null（= 従来動作、保存時に項目ごと落ちる）。
export function normalizePosterizeFps(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= 1 && r <= 60 ? r : null;
}

// v8.1.6: posterizeFps が設定されたクリップの評価時刻。
// クリップ開始を原点に floor で量子化する（開始直後は開始時刻そのもの）。
export function posterizeClipTime(clip, currentTime) {
  const fps = normalizePosterizeFps(clip?.posterizeFps);
  if (!fps) return currentTime;
  const start = Number(clip?.startTime) || 0;
  const local = Math.max(0, Number(currentTime) - start);
  return start + Math.floor(local * fps) / fps;
}

// v8.1.6: beatMod（拍連動モディファイア）。プロジェクトの bpm / beatOffset に
// 同期して transform を揺らすクリップの任意項目。
//   type: 'bounce'（拍ごとに上下）| 'pulse'（拍ごとに拡縮）| 'spin'（拍ごとに回転を累積）
//   amount: bounce=px（0〜400、既定24）/ pulse=%（0〜200、既定20）/ spin=度/拍（-720〜720、既定90）
//   perBeat: 何拍で1周期（または1回分）か（1〜16、既定1）
// 未設定・type 不正は null（保存時に項目ごと落ちる）。
export const BEAT_MOD_TYPES = ['bounce', 'pulse', 'spin'];
export const BEAT_MOD_DEFAULT_AMOUNT = { bounce: 24, pulse: 20, spin: 90 };
export function normalizeBeatMod(value) {
  if (!value || typeof value !== 'object') return null;
  const type = BEAT_MOD_TYPES.includes(value.type) ? value.type : null;
  if (!type) return null;
  const defAmount = BEAT_MOD_DEFAULT_AMOUNT[type];
  let amount = Number(value.amount);
  if (!Number.isFinite(amount)) amount = defAmount;
  amount =
    type === 'spin'
      ? Math.max(-720, Math.min(720, amount))
      : Math.max(0, Math.min(type === 'bounce' ? 400 : 200, amount));
  let perBeat = Number(value.perBeat);
  if (!Number.isFinite(perBeat) || perBeat <= 0) perBeat = 1;
  perBeat = Math.max(1, Math.min(16, Math.round(perBeat)));
  return { type, amount, perBeat };
}

// v8.1.6: 描画時の拍コンテキスト（bpm / beatOffset）。renderStageFrame の
// 引数で渡されない呼び出し（サムネイル等）向けのモジュール状態で、
// プレビュー／書き出しの本経路は引数で明示的に渡す。
let renderBeatContext = { bpm: 128, beatOffset: 0 };
export function setRenderBeatContext(bpm, beatOffset) {
  const b = Number(bpm);
  const o = Number(beatOffset);
  renderBeatContext = {
    bpm: Number.isFinite(b) && b > 0 ? b : 128,
    beatOffset: Number.isFinite(o) ? o : 0,
  };
}
export function getRenderBeatContext() {
  return renderBeatContext;
}

// v8.1.7: プロジェクト定義テキストエフェクトセットの描画コンテキスト。
// 本経路は renderStageFrame の effectSets 引数で明示的に渡し、
// 補助経路（サムネイル等）はこのモジュール状態にフォールバックする。
export function setRenderEffectSets(sets) {
  return setAudioRenderEffectSets(sets);
}
export { getRenderEffectSets };
export const setRenderTextEffectSets = setRenderEffectSets;
export const getRenderTextEffectSets = getRenderEffectSets;

// 効果が1つでもあるか（全て既定＝枠0・影なし・角丸0なら保存時に項目ごと落とす）
export function frameStyleHasEffect(fs) {
  if (!fs || typeof fs !== 'object') return false;
  return (
    (Number(fs.borderWidth) || 0) > 0 ||
    (Number(fs.borderRadius) || 0) > 0 ||
    (Number(fs.shadowBlur) || 0) > 0 ||
    (Number(fs.shadowOffsetX) || 0) !== 0 ||
    (Number(fs.shadowOffsetY) || 0) !== 0
  );
}

export function traceRoundedRectPath(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(Number(r) || 0, w / 2, h / 2));
  c.beginPath();
  if (rr <= 0) {
    c.rect(x, y, w, h);
    return;
  }
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.arcTo(x + w, y, x + w, y + rr, rr);
  c.lineTo(x + w, y + h - rr);
  c.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  c.lineTo(x + rr, y + h);
  c.arcTo(x, y + h, x, y + h - rr, rr);
  c.lineTo(x, y + rr);
  c.arcTo(x, y, x + rr, y, rr);
  c.closePath();
}

let frameShadowScratch = null;
function getFrameShadowScratch(w, h) {
  if (!frameShadowScratch) frameShadowScratch = createScratchCanvas();
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (frameShadowScratch.width !== cw || frameShadowScratch.height !== ch) {
    frameShadowScratch.width = cw;
    frameShadowScratch.height = ch;
  }
  return frameShadowScratch;
}

// v8.0.1: frameStyle の影だけを描く（本体はこの後に通常描画で覆われる）。
// シルエットを作業キャンバスに描き、ぼかしは rig 影と同じ Safari 安全な経路
// （canvasBlurRegion。ctx.filter の blur は iPhone Safari で無視されるため使わない）で作る。
// 座標はクリップのローカル系（中心原点・drawW×drawH）で、変形・回転に追従する。
export function drawFrameStyleShadow(ctx, drawW, drawH, fs) {
  const blur = Math.max(0, Number(fs.shadowBlur) || 0);
  const offX = Number(fs.shadowOffsetX) || 0;
  const offY = Number(fs.shadowOffsetY) || 0;
  if (blur <= 0 && offX === 0 && offY === 0) return;
  const radius = Math.max(0, Number(fs.borderRadius) || 0);
  const pad = Math.ceil(blur * 1.6) + Math.ceil(Math.max(Math.abs(offX), Math.abs(offY))) + 2;
  const sw = Math.max(1, Math.ceil(drawW + pad * 2));
  const sh = Math.max(1, Math.ceil(drawH + pad * 2));
  const scratch = getFrameShadowScratch(sw, sh);
  const sCtx = scratch.getContext('2d');
  sCtx.setTransform(1, 0, 0, 1, 0, 0);
  sCtx.globalCompositeOperation = 'source-over';
  sCtx.globalAlpha = 1;
  sCtx.filter = 'none';
  sCtx.clearRect(0, 0, sw, sh);
  sCtx.fillStyle = String(fs.shadowColor || FRAME_STYLE_DEFAULTS.shadowColor);
  traceRoundedRectPath(sCtx, pad, pad, drawW, drawH, radius);
  sCtx.fill();
  const dx = -drawW / 2 - pad + offX;
  const dy = -drawH / 2 - pad + offY;
  if (blur > 0) {
    const out = canvasBlurRegion(scratch, { x: 0, y: 0, w: sw, h: sh }, blur);
    if (out) {
      ctx.drawImage(out.canvas, out.sx, out.sy, out.sw, out.sh, dx - out.pad, dy - out.pad, out.sw * out.scale, out.sh * out.scale);
      return;
    }
  }
  ctx.drawImage(scratch, dx, dy, sw, sh);
}

// v8.1.3: すりガラス（背景ぼかし）の描画。呼び出し時点で ctx にはクリップの
// ローカル変換（中心原点・drawW×drawH）が適用済みで、このクリップ自身の
// 画素はまだ何も描かれていない前提。下層は ctx.canvas の現在内容から
// ローカル矩形ぶんを切り出し、ぼかし基盤（影と同じ backend 選択）で
// ぼかして、クリップ形状（角丸含む）でクリップして戻し、乳白ティントを
// 重ねる。本体（frameStyle の影・内容・枠線）はこの後に通常どおり描かれる。
export function drawBackdropBlur(ctx, drawW, drawH, bb, radius = 0) {
  const blurStage = Math.max(0, Number(bb?.px) || 0);
  if (!(blurStage > 0) || !ctx || !ctx.canvas || typeof ctx.getTransform !== 'function') return;
  const srcCanvas = ctx.canvas;
  const m = ctx.getTransform();
  const devScale = Math.max(0.05, (Math.hypot(m.a, m.b) + Math.hypot(m.c, m.d)) / 2);
  const blurDev = blurStage * devScale;
  const padDev = Math.ceil(blurDev * 2) + 2;
  const hw = drawW / 2;
  const hh = drawH / 2;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [px, py] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
    const X = m.a * px + m.c * py + m.e;
    const Y = m.b * px + m.d * py + m.f;
    if (X < x0) x0 = X;
    if (X > x1) x1 = X;
    if (Y < y0) y0 = Y;
    if (Y > y1) y1 = Y;
  }
  const rx = Math.max(0, Math.floor(x0 - padDev));
  const ry = Math.max(0, Math.floor(y0 - padDev));
  const rx1 = Math.min(srcCanvas.width, Math.ceil(x1 + padDev));
  const ry1 = Math.min(srcCanvas.height, Math.ceil(y1 + padDev));
  const rw = rx1 - rx;
  const rh = ry1 - ry;
  if (rw <= 0 || rh <= 0) return;
  // 下層スナップショット（デバイスpx）
  const snap = getFxScratch('content', rw, rh);
  const snapCtx = snap.getContext('2d');
  resetFxCtx(snapCtx, rw, rh);
  snapCtx.drawImage(srcCanvas, rx, ry, rw, rh, 0, 0, rw, rh);
  const blurred = blurCanvasCopy(snap, blurDev);
  const alphaBefore = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  // クリップ形状で切り取って戻す＋ティント
  ctx.save();
  traceRoundedRectPath(ctx, -hw, -hh, drawW, drawH, radius);
  ctx.clip();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alphaBefore;
  ctx.filter = 'none';
  ctx.drawImage(blurred, rx, ry);
  ctx.restore();
  const tint = Math.max(0, Math.min(100, Number(bb.tint ?? BACKDROP_BLUR_DEFAULTS.tint) || 0));
  if (tint > 0) {
    ctx.fillStyle = `rgba(245, 248, 255, ${((tint / 100) * 0.45).toFixed(3)})`;
    traceRoundedRectPath(ctx, -hw, -hh, drawW, drawH, radius);
    ctx.fill();
  }
  ctx.restore();
}

export function renderProceduralShapeToContext(ctx, drawW, drawH, rawShapeStyle, { elapsed = 0, clipProgress = 0, audioLevel = 0 } = {}) {
  const sh = normalizeShapeStyle(rawShapeStyle);
  if (!sh) return;
  const hw = drawW / 2;
  const hh = drawH / 2;
  const phase = elapsed * sh.speed;
  const energy = Math.max(0, Math.min(1, audioLevel));

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (sh.type) {
    case 'rect': {
      ctx.fillStyle = sh.color;
      ctx.globalAlpha *= sh.fillOpacity;
      ctx.fillRect(-hw, -hh, drawW, drawH);
      if (sh.strokeWidth > 0) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = sh.accentColor;
        ctx.lineWidth = sh.strokeWidth;
        ctx.strokeRect(-hw + sh.strokeWidth / 2, -hh + sh.strokeWidth / 2, drawW - sh.strokeWidth, drawH - sh.strokeWidth);
      }
      break;
    }
    case 'circle': {
      const r = Math.min(hw, hh) * 0.92;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      if (sh.fillOpacity > 0.01) {
        ctx.save();
        ctx.globalAlpha *= sh.fillOpacity;
        ctx.fillStyle = sh.color;
        ctx.fill();
        ctx.restore();
      }
      if (sh.strokeWidth > 0) {
        ctx.strokeStyle = sh.accentColor;
        ctx.lineWidth = sh.strokeWidth;
        ctx.stroke();
      }
      break;
    }
    case 'triangle': {
      const r = Math.min(hw, hh) * 0.92;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.95, r * 0.82);
      ctx.lineTo(-r * 0.95, r * 0.82);
      ctx.closePath();
      if (sh.fillOpacity > 0.01) {
        ctx.save();
        ctx.globalAlpha *= sh.fillOpacity;
        ctx.fillStyle = sh.color;
        ctx.fill();
        ctx.restore();
      }
      if (sh.strokeWidth > 0) {
        ctx.strokeStyle = sh.accentColor;
        ctx.lineWidth = sh.strokeWidth;
        ctx.stroke();
      }
      break;
    }
    case 'stripe': {
      ctx.beginPath();
      ctx.rect(-hw, -hh, drawW, drawH);
      ctx.clip();
      const diag = Math.hypot(drawW, drawH);
      const step = Math.max(24, diag / Math.max(2, sh.density));
      const scroll = ((phase * 90) % (step * 2) + step * 2) % (step * 2);
      ctx.rotate(-Math.PI / 4);
      ctx.globalAlpha *= sh.fillOpacity;
      let idx = 0;
      for (let x = -diag - step * 2 + scroll; x < diag + step * 2; x += step) {
        ctx.fillStyle = idx % 2 === 0 ? sh.color : sh.accentColor;
        ctx.fillRect(x, -diag, step * 0.55, diag * 2);
        idx++;
      }
      break;
    }
    case 'checker': {
      ctx.beginPath();
      ctx.rect(-hw, -hh, drawW, drawH);
      ctx.clip();
      const cell = Math.max(24, Math.min(drawW, drawH) / Math.max(2, sh.density));
      const offX = ((phase * 60) % (cell * 2) + cell * 2) % (cell * 2);
      const offY = ((phase * 40) % (cell * 2) + cell * 2) % (cell * 2);
      ctx.globalAlpha *= sh.fillOpacity;
      const startX = -hw - cell * 2 + offX;
      const startY = -hh - cell * 2 + offY;
      let row = 0;
      for (let y = startY; y < hh + cell * 2; y += cell) {
        let col = 0;
        for (let x = startX; x < hw + cell * 2; x += cell) {
          ctx.fillStyle = (row + col) % 2 === 0 ? sh.color : sh.accentColor;
          ctx.fillRect(x, y, cell + 0.5, cell + 0.5);
          col++;
        }
        row++;
      }
      break;
    }
    case 'halftone': {
      ctx.beginPath();
      ctx.rect(-hw, -hh, drawW, drawH);
      ctx.clip();
      const step = Math.max(22, Math.min(drawW, drawH) / Math.max(3, sh.density));
      const pulse = 0.72 + Math.sin(phase * 3.5) * 0.16 + energy * 0.28;
      const maxR = step * 0.38 * pulse;
      ctx.globalAlpha *= sh.fillOpacity;
      const offY = ((phase * 35) % step + step) % step;
      let row = 0;
      for (let y = -hh - step + offY; y < hh + step; y += step) {
        const shiftX = row % 2 === 0 ? 0 : step * 0.5;
        for (let x = -hw - step + shiftX; x < hw + step; x += step) {
          const distNorm = Math.min(1, Math.hypot(x, y) / Math.max(1, Math.hypot(hw, hh)));
          const r = Math.max(2, maxR * (1.1 - distNorm * 0.55));
          ctx.fillStyle = row % 2 === 0 ? sh.color : sh.accentColor;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        row++;
      }
      break;
    }
    case 'burst': {
      const rays = Math.max(6, sh.density * 2);
      const radius = Math.hypot(hw, hh) * 1.15;
      const rot = phase * 0.45;
      ctx.rotate(rot);
      ctx.globalAlpha *= sh.fillOpacity;
      const slice = (Math.PI * 2) / rays;
      for (let i = 0; i < rays; i++) {
        const a0 = i * slice;
        const a1 = a0 + slice * 0.48;
        ctx.fillStyle = i % 2 === 0 ? sh.color : sh.accentColor;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'hudFrame': {
      const pad = 28;
      const x0 = -hw + pad;
      const y0 = -hh + pad;
      const fw = drawW - pad * 2;
      const fh = drawH - pad * 2;
      const corner = Math.min(72, Math.min(fw, fh) * 0.18);
      const lw = Math.max(2, sh.strokeWidth || 4);

      if (sh.fillOpacity > 0.01) {
        ctx.save();
        ctx.globalAlpha *= sh.fillOpacity * 0.18;
        ctx.fillStyle = sh.color;
        ctx.fillRect(x0, y0, fw, fh);
        ctx.restore();
      }

      // Corner brackets
      ctx.strokeStyle = sh.color;
      ctx.lineWidth = lw;
      const corners = [
        [x0, y0, 1, 1],
        [x0 + fw, y0, -1, 1],
        [x0, y0 + fh, 1, -1],
        [x0 + fw, y0 + fh, -1, -1],
      ];
      corners.forEach(([cx, cy, dx, dy]) => {
        ctx.beginPath();
        ctx.moveTo(cx + dx * corner, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + dy * corner);
        ctx.stroke();
      });

      // Scanning horizontal bar & crosshairs
      const scanY = y0 + ((phase * 180) % fh + fh) % fh;
      ctx.strokeStyle = sh.accentColor;
      ctx.lineWidth = Math.max(1.5, lw * 0.45);
      ctx.beginPath();
      ctx.moveTo(x0, scanY);
      ctx.lineTo(x0 + fw, scanY);
      ctx.stroke();

      // Side ticks
      const ticks = Math.max(4, sh.density);
      for (let i = 1; i < ticks; i++) {
        const ty = y0 + (fh * i) / ticks;
        ctx.beginPath();
        ctx.moveTo(x0, ty);
        ctx.lineTo(x0 + 14, ty);
        ctx.moveTo(x0 + fw - 14, ty);
        ctx.lineTo(x0 + fw, ty);
        ctx.stroke();
      }
      break;
    }
    case 'waveform': {
      const bars = Math.max(16, sh.density * 4);
      const baseR = Math.min(hw, hh) * 0.48;
      const maxAmp = Math.min(hw, hh) * (0.28 + energy * 0.45);
      ctx.strokeStyle = sh.color;
      ctx.lineWidth = Math.max(3, sh.strokeWidth || 6);
      for (let i = 0; i < bars; i++) {
        const ang = (i / bars) * Math.PI * 2 + phase * 0.6;
        const wave =
          0.35 +
          0.35 * Math.sin(i * 0.9 + phase * 6.5) +
          0.3 * Math.cos(i * 1.7 - phase * 4.2);
        const len = Math.max(8, maxAmp * Math.abs(wave) * (0.45 + energy * 1.1));
        ctx.strokeStyle = i % 2 === 0 ? sh.color : sh.accentColor;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * baseR, Math.sin(ang) * baseR);
        ctx.lineTo(Math.cos(ang) * (baseR + len), Math.sin(ang) * (baseR + len));
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 0.92, 0, Math.PI * 2);
      ctx.strokeStyle = sh.accentColor;
      ctx.lineWidth = Math.max(2, (sh.strokeWidth || 6) * 0.5);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}



export function getDefaultZIndexForLane(lane = 0, isText = false) {
  const l = Number(lane) || 0;
  if (l === 0) return 0;
  if (l === 1) return 100;
  if (l === 2) return isText ? 310 : 200;
  return 250;
}

export function getClipZIndex(clip) {
  if (clip && clip.zIndex !== undefined && clip.zIndex !== null && clip.zIndex !== '' && !Number.isNaN(Number(clip.zIndex))) {
    return Math.round(Number(clip.zIndex));
  }
  return getDefaultZIndexForLane(clip?.lane, Boolean(clip?.textStyle));
}

export function normalizeZMode(mode) {
  return mode === 'step' ? 'step' : 'linear';
}

// v6.16.0: キーフレーム評価の高速化（結果は従来と同一）
// 既に時刻順に並んでいる配列はコピー・並べ替えをせずそのまま使う（並んでいない場合だけ従来どおり並べ替え）
// Export-only session cache. Preview remains live-editable.
let exportSession = null;
export function createExportRenderSession(clips) {
  return { clips, anyRigZ: clips.some(isRigZOrderEnabled), clipById: new Map(clips.map(c => [c.id, c])),
    sorted: new WeakMap(), subsets: new WeakMap(), effects: new WeakMap() };
}
function exportKeyframes(clip, key, predicate) {
  const source = clip?.keyframes;
  if (!Array.isArray(source)) return [];
  if (!exportSession) return source.filter(predicate);
  let fields = exportSession.subsets.get(source);
  if (!fields) exportSession.subsets.set(source, fields = new Map());
  if (!fields.has(key)) fields.set(key, source.filter(predicate));
  return fields.get(key);
}
function normalizedExportEffects(raw) {
  if (!exportSession || !raw || typeof raw !== 'object') return normalizeEffectSets(raw);
  if (!exportSession.effects.has(raw)) exportSession.effects.set(raw, normalizeEffectSets(raw));
  return exportSession.effects.get(raw);
}
function kfSorted(kfs) {
  if (!exportSession) return kfSortedRaw(kfs);
  if (!exportSession.sorted.has(kfs)) exportSession.sorted.set(kfs, kfSortedRaw(kfs));
  return exportSession.sorted.get(kfs);
}
function kfSortedRaw(kfs) {
  for (let i = 1; i < kfs.length; i++) {
    if (kfs[i].time < kfs[i - 1].time) return [...kfs].sort((a, b) => a.time - b.time);
  }
  return kfs;
}
// sorted[i].time <= relT <= sorted[i+1].time を満たす最初の i（無ければ -1）を二分探索で求める
function kfSegmentIndex(sorted, relT) {
  let lo = 1;
  let hi = sorted.length - 1;
  let j = sorted.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].time >= relT) {
      j = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (j >= sorted.length) return -1;
  const i = j - 1;
  return relT >= sorted[i].time ? i : -1;
}

// v6.16.0: 1フレーム内の変形評価キャッシュ（親リグを子パーツの数だけ再計算しない）
let frameTransformCache = null;

export function evaluateClipZMode(clip, currentTime) {
  const defaultMode = normalizeZMode(clip?.zMode);
  const kfs = exportKeyframes(clip, 'z', (k) => k && k.zIndex !== undefined && k.zIndex !== null && !Number.isNaN(Number(k.zIndex)));
  if (kfs.length === 0) return defaultMode;

  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;

  if (relT <= sorted[0].time) {
    return normalizeZMode(sorted[0].zMode ?? defaultMode);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return normalizeZMode(last.zMode ?? defaultMode);
  }
  {
    const i = kfSegmentIndex(sorted, relT); // v6.16.0: 二分探索（結果は従来の線形探索と同一）
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      return normalizeZMode(k1.zMode ?? defaultMode);
    }
  }
  return defaultMode;
}

/**
 * 指定時刻におけるクリップのZ-indexを評価する。
 * zMode === 'linear' の場合はキーフレーム間をリニア補間し、
 * zMode === 'step' の場合は次のキーフレーム時刻に到達した瞬間に切り替わる。
 */
// v6.17.0: リグ単位の表示優先度（rigZOrder）
// 親リグに rigZOrder: true を付けると、そのリグと同じレーンにある子孫パーツは
// 「リグのZ（その時刻の値。ZキーフレームとzModeがそのまま使える）」の位置にまとめて描かれ、
// リグ内では各パーツ自身のZ順で並ぶ（パーツのZはリグ内の相対順として追従する）。
// rigZOrder を付けていないリグ・別レーンの子（追従テロップ等）は従来どおり自分のZで全体と並ぶ。
export function isRigZOrderEnabled(clip) {
  return Boolean(clip && clip.isRig && clip.rigZOrder);
}

/**
 * 描画順キー（数値配列）を作る。rigZOrder の祖先リグを外側から順に並べ、最後に自分のZを置く。
 * zOf はクリップ→その時刻のZを返す関数（キャッシュ付きを渡す）。
 */
export function buildRenderOrderKey(clip, clipById, zOf) {
  const own = zOf(clip);
  if (!clip?.parentId || !clipById) return [own];
  const rigs = [];
  let cur = clip;
  const seen = new Set();
  while (cur && cur.parentId && !seen.has(cur.id) && seen.size < 32) {
    seen.add(cur.id);
    const p = clipById.get(cur.parentId);
    if (!p) break;
    if (isRigZOrderEnabled(p) && Number(p.lane) === Number(clip.lane)) rigs.push(p);
    cur = p;
  }
  if (rigs.length === 0) return [own];
  const key = [];
  for (let i = rigs.length - 1; i >= 0; i--) key.push(zOf(rigs[i]));
  key.push(own);
  return key;
}

export function compareRenderOrderKeys(ka, kb) {
  const n = Math.min(ka.length, kb.length);
  for (let i = 0; i < n; i++) {
    const d = ka[i] - kb[i];
    if (d) return d;
  }
  return ka.length - kb.length;
}

/**
 * 描画順（奥→手前）の比較関数を作る。従来の「Z → レーン → 開始時刻」に rigZOrder のまとまりを加えたもの。
 * rigZOrder を使うリグが無いプロジェクトでは従来と完全に同じ並び順になる。
 */
export function makeRenderOrderComparator(clips, currentTime, clipByIdIn = null) {
  const zCache = new Map();
  const zOf = (c) => {
    let z = zCache.get(c);
    if (z === undefined) {
      z = evaluateClipZIndex(c, currentTime);
      zCache.set(c, z);
    }
    return z;
  };
  const list = clips || [];
  const anyRigZ = exportSession?.clips === clips ? exportSession.anyRigZ : list.some(isRigZOrderEnabled);
  if (!anyRigZ) {
    const cmp = (a, b) => zOf(a) - zOf(b) || a.lane - b.lane || a.startTime - b.startTime;
    cmp.keyOnly = (a, b) => zOf(a) - zOf(b);
    return cmp;
  }
  let clipById = clipByIdIn;
  if (!clipById) {
    clipById = new Map();
    list.forEach((c) => clipById.set(c.id, c));
  }
  const keyCache = new Map();
  const keyOf = (c) => {
    let k = keyCache.get(c);
    if (k === undefined) {
      k = buildRenderOrderKey(c, clipById, zOf);
      keyCache.set(c, k);
    }
    return k;
  };
  const cmp = (a, b) => compareRenderOrderKeys(keyOf(a), keyOf(b)) || a.lane - b.lane || a.startTime - b.startTime;
  cmp.keyOnly = (a, b) => compareRenderOrderKeys(keyOf(a), keyOf(b));
  return cmp;
}

export function evaluateClipZIndex(clip, currentTime) {
  const baseZ = getClipZIndex(clip);
  const defaultMode = normalizeZMode(clip?.zMode);
  const kfs = exportKeyframes(clip, 'z', (k) => k && k.zIndex !== undefined && k.zIndex !== null && !Number.isNaN(Number(k.zIndex)));
  if (kfs.length === 0) return baseZ;

  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;

  if (relT <= sorted[0].time + 0.0001) {
    return Number(sorted[0].zIndex);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time - 0.0001) {
    return Number(last.zIndex);
  }

  {
    const i = kfSegmentIndex(sorted, relT); // v6.16.0: 二分探索（結果は従来の線形探索と同一）
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const mode = normalizeZMode(k1.zMode ?? defaultMode);
      const z0 = Number(k0.zIndex);
      if (mode === 'step') {
        return relT >= k1.time - 0.0001 ? Number(k1.zIndex) : z0;
      }
      const z1 = Number(k1.zIndex);
      const span = Math.max(0.0001, k1.time - k0.time);
      const t = Math.max(0, Math.min(1, (relT - k0.time) / span));
      return z0 + (z1 - z0) * t;
    }
  }
  return baseZ;
}

export function applyEasing(t, easing = 'easeOut') {
  const c = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'step':
      return c >= 1 ? 1 : 0;
    case 'linear':
      return c;
    case 'easeIn':
      return c * c * c;
    case 'easeInOut':
      return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
    // v7.0.33: イージング拡張（MV制作側の要望）。expoOut は勢いよく入って
    // ピタッと止まる指数カーブ、backOut は終端で行き過ぎて戻る
    // オーバーシュート、quartOut は easeOut（3次）より強い4次。
    // cubicOut は easeOut と同一関数（1-(1-t)^3）の別名として受理する。
    case 'expoOut':
      return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
    case 'backOut': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
    }
    case 'quartOut':
      return 1 - Math.pow(1 - c, 4);
    case 'cubicOut':
    case 'easeOut':
    default:
      return 1 - Math.pow(1 - c, 3);
  }
}

export function evaluateClipTransform(clip, currentTime) {
  const fc = frameTransformCache;
  if (fc && clip && currentTime === fc.time) {
    let hit = fc.map.get(clip);
    if (!hit) {
      hit = evaluateClipTransformRaw(clip, currentTime);
      fc.map.set(clip, hit);
    }
    return { ...hit };
  }
  return evaluateClipTransformRaw(clip, currentTime);
}

function evaluateClipTransformRaw(clip, currentTime) {
  const base = {
    x: clip.x ?? 0,
    y: clip.y ?? 0,
    scale: clip.scale ?? 1,
    scaleX: clip.scaleX ?? 1,
    scaleY: clip.scaleY ?? 1,
    rotation: clip.rotation ?? 0,
    skewX: clip.skewX ?? 0,
    skewY: clip.skewY ?? 0,
    opacity: clip.opacity ?? 1,
    flipX: Boolean(clip.flipX),
    flipY: Boolean(clip.flipY),
  };

  const kfs = clip.keyframes;
  if (!kfs || kfs.length === 0) return base;

  const sorted = kfSorted(kfs);
  // v8.1.6: posterizeFps 設定時は KF 評価時刻を量子化する（コマ落とし）
  const relT = posterizeClipTime(clip, currentTime) - clip.startTime;

  if (relT <= sorted[0].time) {
    return {
      ...base,
      x: sorted[0].x,
      y: sorted[0].y,
      scale: sorted[0].scale,
      scaleX: sorted[0].scaleX ?? base.scaleX,
      scaleY: sorted[0].scaleY ?? base.scaleY,
      rotation: sorted[0].rotation,
      skewX: sorted[0].skewX ?? base.skewX,
      skewY: sorted[0].skewY ?? base.skewY,
      opacity: sorted[0].opacity,
    };
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return {
      ...base,
      x: last.x,
      y: last.y,
      scale: last.scale,
      scaleX: last.scaleX ?? base.scaleX,
      scaleY: last.scaleY ?? base.scaleY,
      rotation: last.rotation,
      skewX: last.skewX ?? base.skewX,
      skewY: last.skewY ?? base.skewY,
      opacity: last.opacity,
    };
  }

  {
    const i = kfSegmentIndex(sorted, relT); // v6.16.0: 二分探索（結果は従来の線形探索と同一）
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(0.0001, k1.time - k0.time);
      const raw = (relT - k0.time) / span;
      const t = applyEasing(raw, k1.easing || 'easeOut');
      const sx0 = k0.skewX ?? base.skewX;
      const sx1 = k1.skewX ?? base.skewX;
      const sy0 = k0.skewY ?? base.skewY;
      const sy1 = k1.skewY ?? base.skewY;
      const scx0 = k0.scaleX ?? base.scaleX;
      const scx1 = k1.scaleX ?? base.scaleX;
      const scy0 = k0.scaleY ?? base.scaleY;
      const scy1 = k1.scaleY ?? base.scaleY;
      return {
        ...base,
        x: k0.x + (k1.x - k0.x) * t,
        y: k0.y + (k1.y - k0.y) * t,
        scale: k0.scale + (k1.scale - k0.scale) * t,
        scaleX: scx0 + (scx1 - scx0) * t,
        scaleY: scy0 + (scy1 - scy0) * t,
        rotation: k0.rotation + (k1.rotation - k0.rotation) * t,
        skewX: sx0 + (sx1 - sx0) * t,
        skewY: sy0 + (sy1 - sy0) * t,
        opacity: k0.opacity + (k1.opacity - k0.opacity) * t,
      };
    }
  }
  return base;
}


// v8.1.3: ピクセル処理フィルター群（grayscale / sepia / invert / temperature /
// vignette / pixelate / glow / posterize / grain）。ctx.filter 任せにせず
// ピクセル処理で実現するため iPhone Safari でも効く。いずれも既定値のときは
// キー自体を出さない（normalizeMask の feather と同じ流儀）ので、未使用
// プロジェクトの保存バイトは v8.1.2 と一致する。
export const PIXEL_FILTER_KEYS = [
  'grayscale',
  'sepia',
  'invert',
  'temperature',
  'vignette',
  'pixelate',
  'glow',
  'posterize',
  'grain',
];

function clampPixelFilterValue(key, v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  switch (key) {
    case 'temperature':
      return Math.max(-100, Math.min(100, n));
    case 'pixelate':
      return Math.max(0, Math.min(40, n));
    case 'posterize': {
      const r = Math.round(n);
      return r >= 2 ? Math.min(16, r) : 0;
    }
    default:
      return Math.max(0, Math.min(100, n));
  }
}

/** 新フィルター分だけを、既定値でない項目に限って取り出す（無ければ空オブジェクト）。 */
export function pickPixelFilters(f) {
  const src = f && typeof f === 'object' ? f : {};
  const out = {};
  for (const k of PIXEL_FILTER_KEYS) {
    if (src[k] === undefined || src[k] === null) continue;
    const v = clampPixelFilterValue(k, src[k]);
    if (v !== 0) out[k] = v;
  }
  return out;
}

/** 新フィルターが1つでも効いているか。 */
export function hasPixelFilters(f) {
  return Object.keys(pickPixelFilters(f)).length > 0;
}

export function normalizeFilters(flt) {
  const f = flt && typeof flt === 'object' ? flt : {};
  const rawSilCol = String(f.silhouetteColor || '').trim();
  return {
    brightness: Number(f.brightness ?? 100),
    contrast: Number(f.contrast ?? 100),
    saturate: Number(f.saturate ?? 100),
    hue: Number(f.hue ?? 0),
    blur: Number(f.blur ?? 0),
    rgbSplit: Math.max(0, Math.min(30, Number(f.rgbSplit ?? 0) || 0)),
    glitch: Math.max(0, Math.min(100, Number(f.glitch ?? 0) || 0)),
    waveDistort: Math.max(0, Math.min(100, Number(f.waveDistort ?? 0) || 0)),
    waveFreq: Math.max(1, Math.min(30, Number(f.waveFreq ?? 8) || 8)),
    silhouetteColor: /^#[0-9a-fA-F]{6}$/.test(rawSilCol) ? rawSilCol.toLowerCase() : '#000000',
    silhouetteStrength: Math.max(0, Math.min(100, Number(f.silhouetteStrength ?? 0) || 0)),
    // v8.1.3: 新フィルターは既定値でない項目だけが残る（バイト同一の担保）
    ...pickPixelFilters(f),
  };
}

/**
 * 指定時刻におけるクリップのカラーフィルター（明るさ・コントラスト・彩度・色相・ぼかし）を評価する。
 * キーフレームに filters が設定されている場合はイージング付きで補間する。
 */
export function evaluateClipFilters(clip, currentTime) {
  const base = normalizeFilters(clip?.filters);
  const kfs = exportKeyframes(clip, 'filters', (k) => k && k.filters && typeof k.filters === 'object');
  if (kfs.length === 0) return base;

  const sorted = kfSorted(kfs);
  // v8.1.6: posterizeFps 設定時はフィルターKFの評価時刻も量子化する
  const relT = posterizeClipTime(clip, currentTime) - clip.startTime;

  if (relT <= sorted[0].time) {
    return normalizeFilters(sorted[0].filters);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return normalizeFilters(last.filters);
  }

  {
    const i = kfSegmentIndex(sorted, relT); // v6.16.0: 二分探索（結果は従来の線形探索と同一）
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(0.0001, k1.time - k0.time);
      const raw = (relT - k0.time) / span;
      const t = applyEasing(raw, k1.easing || 'easeOut');
      const f0 = normalizeFilters(k0.filters);
      const f1 = normalizeFilters(k1.filters);
      const s0 = f0.silhouetteStrength;
      const s1 = f1.silhouetteStrength;
      const silRgb0 = hexToRgb(f0.silhouetteColor);
      const silRgb1 = hexToRgb(f1.silhouetteColor);
      const silCol =
        s0 > 0.01 && s1 > 0.01
          ? rgbToHex(
              silRgb0.r + (silRgb1.r - silRgb0.r) * t,
              silRgb0.g + (silRgb1.g - silRgb0.g) * t,
              silRgb0.b + (silRgb1.b - silRgb0.b) * t
            )
          : s0 > 0.01
          ? f0.silhouetteColor
          : f1.silhouetteColor;
      const interpolated = {
        brightness: f0.brightness + (f1.brightness - f0.brightness) * t,
        contrast: f0.contrast + (f1.contrast - f0.contrast) * t,
        saturate: f0.saturate + (f1.saturate - f0.saturate) * t,
        hue: f0.hue + (f1.hue - f0.hue) * t,
        blur: f0.blur + (f1.blur - f0.blur) * t,
        rgbSplit: f0.rgbSplit + (f1.rgbSplit - f0.rgbSplit) * t,
        glitch: f0.glitch + (f1.glitch - f0.glitch) * t,
        waveDistort: f0.waveDistort + (f1.waveDistort - f0.waveDistort) * t,
        waveFreq: f0.waveFreq + (f1.waveFreq - f0.waveFreq) * t,
        silhouetteColor: silCol,
        silhouetteStrength: s0 + (s1 - s0) * t,
      };
      // v8.1.3: 新フィルターも KF 補間する。どちらかの端点で効いている
      // 項目だけを補間結果に含める（両端とも既定ならキーを出さない）。
      for (const k of PIXEL_FILTER_KEYS) {
        const a = Number(f0[k] ?? 0) || 0;
        const b = Number(f1[k] ?? 0) || 0;
        if (a !== 0 || b !== 0) interpolated[k] = clampPixelFilterValue(k, a + (b - a) * t);
      }
      return interpolated;
    }
  }
  return base;
}

export function normalizeMask(mask) {
  const m = mask && typeof mask === 'object' ? mask : {};
  const validShapes = ['none', 'rect', 'circle', 'inset'];
  const shape = validShapes.includes(m.shape) ? m.shape : 'none';
  const validSpaces = ['self', 'parent', 'bisector'];
  const space = validSpaces.includes(m.space) ? m.space : 'self';
  return {
    shape,
    space,
    angle: Math.max(-180, Math.min(180, Number(m.angle ?? 0) || 0)),
    x: Math.max(-100, Math.min(100, Number(m.x ?? 0) || 0)),
    y: Math.max(-100, Math.min(100, Number(m.y ?? 0) || 0)),
    w: Math.max(1, Math.min(100, Number(m.w ?? 100) || 100)),
    h: Math.max(1, Math.min(100, Number(m.h ?? 100) || 100)),
    top: Math.max(0, Math.min(100, Number(m.top ?? 0) || 0)),
    right: Math.max(0, Math.min(100, Number(m.right ?? 0) || 0)),
    bottom: Math.max(0, Math.min(100, Number(m.bottom ?? 0) || 0)),
    left: Math.max(0, Math.min(100, Number(m.left ?? 0) || 0)),
    invert: Boolean(m.invert),
    // v6.18.48: 関節空間(parent/bisector)の inset の辺をぼかす幅（0 = 従来の硬い切り口）
    ...(Number(m.feather) > 0 ? { feather: Math.min(24, Number(m.feather)) } : {}),
  };
}

export function evaluateClipMask(clip, currentTime) {
  const base = normalizeMask(clip?.mask);
  const kfs = exportKeyframes(clip, 'mask', (k) => k && k.mask && typeof k.mask === 'object');
  if (kfs.length === 0) return base;
  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;
  if (relT <= sorted[0].time) return normalizeMask(sorted[0].mask);
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) return normalizeMask(last.mask);
  {
    const i = kfSegmentIndex(sorted, relT); // v6.16.0: 二分探索（結果は従来の線形探索と同一）
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(0.0001, k1.time - k0.time);
      const raw = (relT - k0.time) / span;
      const t = applyEasing(raw, k1.easing || 'easeOut');
      const m0 = normalizeMask(k0.mask);
      const m1 = normalizeMask(k1.mask);
      return {
        shape: t < 0.5 ? m0.shape : m1.shape,
        space: t < 0.5 ? m0.space : m1.space,
        angle: m0.angle + (m1.angle - m0.angle) * t,
        x: m0.x + (m1.x - m0.x) * t,
        y: m0.y + (m1.y - m0.y) * t,
        w: m0.w + (m1.w - m0.w) * t,
        h: m0.h + (m1.h - m0.h) * t,
        top: m0.top + (m1.top - m0.top) * t,
        right: m0.right + (m1.right - m0.right) * t,
        bottom: m0.bottom + (m1.bottom - m0.bottom) * t,
        left: m0.left + (m1.left - m0.left) * t,
        invert: t < 0.5 ? m0.invert : m1.invert,
        ...((m0.feather || m1.feather) ? { feather: (m0.feather || 0) + ((m1.feather || 0) - (m0.feather || 0)) * t } : {}),
      };
    }
  }
  return base;
}

export const MAX_COLOR_KEYS = 5;

export function hexToRgb(hex) {
  const clean = String(hex || '#00ff00').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean.split('').map((ch) => ch + ch).join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0, g: 255, b: 0 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function rgbToHex(r, g, b) {
  const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function normalizeColorKeys(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_COLOR_KEYS).map((k, idx) => ({
    id: k?.id || `ck-${idx + 1}`,
    enabled: k?.enabled !== undefined ? Boolean(k.enabled) : true,
    color: /^#[0-9a-fA-F]{6}$/.test(String(k?.color || '')) ? String(k.color).toLowerCase() : '#00ff00',
    tolerance: Math.max(0, Math.min(100, Number(k?.tolerance ?? 20) || 0)),
    strength: Math.max(0, Math.min(100, Number(k?.strength ?? 100) || 0)),
  }));
}

/**
 * 指定時刻におけるクリップの指定色透明化設定（最大5セット）を評価する。
 * キーフレーム間は常にリニア（線形）補間を行う。
 */
export function evaluateClipColorKeys(clip, currentTime) {
  const baseKeys = normalizeColorKeys(clip?.colorKeys);
  const kfs = exportKeyframes(clip, 'colorKeys', (k) => Array.isArray(k.colorKeys));
  if (kfs.length === 0) return baseKeys;

  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;

  if (relT <= sorted[0].time) {
    return normalizeColorKeys(sorted[0].colorKeys);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return normalizeColorKeys(last.colorKeys);
  }

  {
    const i = kfSegmentIndex(sorted, relT); // v6.16.0: 二分探索（結果は従来の線形探索と同一）
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(0.0001, k1.time - k0.time);
      const t = Math.max(0, Math.min(1, (relT - k0.time) / span));
      const list0 = normalizeColorKeys(k0.colorKeys);
      const list1 = normalizeColorKeys(k1.colorKeys);
      const count = Math.min(MAX_COLOR_KEYS, Math.max(list0.length, list1.length));
      const result = [];

      for (let slot = 0; slot < count; slot++) {
        const a = list0[slot];
        const b = list1[slot];
        if (a && b) {
          const rgbA = hexToRgb(a.color);
          const rgbB = hexToRgb(b.color);
          const sA = a.enabled ? a.strength : 0;
          const sB = b.enabled ? b.strength : 0;
          const r = a.enabled && b.enabled ? rgbA.r + (rgbB.r - rgbA.r) * t : a.enabled ? rgbA.r : rgbB.r;
          const g = a.enabled && b.enabled ? rgbA.g + (rgbB.g - rgbA.g) * t : a.enabled ? rgbA.g : rgbB.g;
          const bl = a.enabled && b.enabled ? rgbA.b + (rgbB.b - rgbA.b) * t : a.enabled ? rgbA.b : rgbB.b;
          const tol =
            a.enabled && b.enabled
              ? a.tolerance + (b.tolerance - a.tolerance) * t
              : a.enabled
              ? a.tolerance
              : b.tolerance;
          result.push({
            id: a.id || b.id || `ck-${slot + 1}`,
            enabled: Boolean(a.enabled || b.enabled),
            color: rgbToHex(r, g, bl),
            tolerance: Number(tol.toFixed(2)),
            strength: Number((sA + (sB - sA) * t).toFixed(2)),
          });
        } else if (a) {
          result.push({
            ...a,
            strength: Number(((a.enabled ? a.strength : 0) * (1 - t)).toFixed(2)),
          });
        } else if (b) {
          result.push({
            ...b,
            strength: Number(((b.enabled ? b.strength : 0) * t).toFixed(2)),
          });
        }
      }
      return result;
    }
  }
  return baseKeys;
}

const sourcePixelCache = new WeakMap();
const keyedCanvasCache = new WeakMap();
const clipTextBitmapCache = new WeakMap();

// v7.0.21: テキストビットマップキャッシュに上限＋LRU を導入する。
// 従来はクリップ単位で 720×960 canvas（1件 約2.64MiB）を保持するだけ
// で、件数・総画素数の上限も解放経路もなかった。テキストクリップの
// 多いプロジェクトでは再生が進むほど単調に増え続け、対象プロジェクト
// （テキスト43件）では最大 約113MiB まで貯まりうることが監査で確定
// した（アセット管理モーダル操作中のタブ終了、2026-12-15 .13 /
// 2026-12-16 .20 の2回への負荷軽減策）。縮小キャッシュ（v7.0.17）と
// 同方式で、総画素数 4M px（RGBA 換算 約16MiB）を上限とし、古い
// ものから追い出す。上限の根拠は監査の推奨レンジ（8–16MiB）の上限
// 側で、縮小キャッシュと揃えた。同時に画面へ出るテキストクリップは
// 通常1〜3件なので 720×960 換算で約6件分の保持でも通常再生の
// ヒット率はほぼ落ちない。追い出し時は canvas を 1×1 へ縮めて
// バッキングを即座に返し、クリップへの参照は WeakRef にして
// プロジェクト切替後もエントリが素材・クリップを掴み続けない。
const TEXT_BITMAP_CACHE_MAX_PIXELS = 4 * 1024 * 1024;

// v8.1.12: 追い出したキャンバス（1×1 へ縮めて画素メモリは返済み）の使い回し。
// 作っては捨てると、画素を返していてもキャンバス本体と 2D コンテキストの回収が
// GC 待ちになり、iPhone Safari では回収が追いつかない。捨てずに次の確保で使う。
const SPARE_CANVAS_MAX = 24;
const spareCanvases = [];
function takeSpareCanvas() {
  return spareCanvases.pop() || createScratchCanvas();
}
function giveSpareCanvas(canvas) {
  if (canvas && spareCanvases.length < SPARE_CANVAS_MAX) spareCanvases.push(canvas);
}
const textBitmapCacheLru = new Map(); // entry -> true（挿入順＝古い順）
let textBitmapCachePixels = 0;

function releaseTextBitmapCanvas(canvas) {
  try {
    canvas.width = 1;
    canvas.height = 1;
    giveSpareCanvas(canvas);
  } catch (_) {}
}
function removeTextBitmapCacheEntry(entry, { release = false } = {}) {
  if (textBitmapCacheLru.delete(entry)) textBitmapCachePixels -= entry.pixels || 0;
  const clip = entry.clipRef?.deref();
  if (clip && clipTextBitmapCache.get(clip) === entry) clipTextBitmapCache.delete(clip);
  if (release) releaseTextBitmapCanvas(entry.canvas);
}
// 署名変化でエントリを作り直す際、使い回す canvas は解放せずに
// 追跡だけを外す（画素数の二重計上を防ぐ）。
function untrackTextBitmapCacheEntry(entry) {
  if (textBitmapCacheLru.delete(entry)) textBitmapCachePixels -= entry.pixels || 0;
  entry.pixels = 0;
}
function trackTextBitmapCacheEntry(clip, entry) {
  const pixels = (entry.canvas?.width || 0) * (entry.canvas?.height || 0);
  if (textBitmapCacheLru.has(entry)) {
    textBitmapCachePixels += pixels - (entry.pixels || 0);
    entry.pixels = pixels;
    textBitmapCacheLru.delete(entry);
    textBitmapCacheLru.set(entry, true);
  } else {
    entry.pixels = pixels;
    entry.clipRef = weakRefTo(clip);
    textBitmapCacheLru.set(entry, true);
    textBitmapCachePixels += pixels;
  }
  entry.lastFrame = downscaleFrameSerial;
  while (textBitmapCachePixels > TEXT_BITMAP_CACHE_MAX_PIXELS) {
    let victim = null;
    for (const e of textBitmapCacheLru.keys()) {
      if (e !== entry) {
        victim = e;
        break;
      }
    }
    // v8.1.12: いちばん古い物まで直近の描画で使っている＝同時に出ている文字だけで
    // 上限を超えている。古い順に捨てると毎フレーム全部作り直しになるので、
    // 新しい側を1枠だけ入れ替えに使い、残りは保つ（縮小キャッシュと同じ考え方）。
    if (victim && downscaleFrameSerial - (victim.lastFrame || 0) < DOWNSCALE_PROTECT_FRAMES) {
      for (const e of textBitmapCacheLru.keys()) if (e !== entry) victim = e;
    }
    if (!victim) break;
    removeTextBitmapCacheEntry(victim, { release: true });
  }
}
function touchTextBitmapCacheEntry(entry) {
  if (!textBitmapCacheLru.has(entry)) return;
  textBitmapCacheLru.delete(entry);
  textBitmapCacheLru.set(entry, true);
  entry.lastFrame = downscaleFrameSerial; // v8.1.12
}
function pruneDeadTextBitmapEntries() {
  for (const entry of [...textBitmapCacheLru.keys()]) {
    if (!entry.clipRef?.deref()) removeTextBitmapCacheEntry(entry, { release: true });
  }
}
// 計測・診断用：現在のキャッシュ保持量（アセット管理モーダルの
// [アセット管理] 計測行が使う）。
export function getTextBitmapCacheStats() {
  pruneDeadTextBitmapEntries();
  return { entries: textBitmapCacheLru.size, pixels: textBitmapCachePixels };
}
// キャッシュを全解放する。書き出しの最終結合（メモリピーク）の
// 直前に exporter.js が縮小キャッシュとあわせて呼ぶ。
export function clearTextBitmapCache() {
  for (const entry of [...textBitmapCacheLru.keys()]) {
    removeTextBitmapCacheEntry(entry, { release: true });
  }
  textBitmapCachePixels = 0;
}

function getSourceImageData(srcCanvas) {
  const cached = sourcePixelCache.get(srcCanvas);
  // v8.1.12: 絵の入れ直し（canvasGuard.js）で版数が進んだら読み直す
  const version = srcCanvas.__vsContentVersion || 0;
  if (cached && cached.width === srcCanvas.width && cached.height === srcCanvas.height && cached.version === version) {
    return cached;
  }
  const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const imgData = sCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  const entry = { width: srcCanvas.width, height: srcCanvas.height, data: imgData.data, version };
  sourcePixelCache.set(srcCanvas, entry);
  return entry;
}

// v6.18.15: 書き出し用ワーカー（document が無い）でも動くよう、作業用キャンバスは OffscreenCanvas で代用する
function createScratchCanvas() {
  if (typeof document !== 'undefined' && document.createElement) return document.createElement('canvas');
  return new OffscreenCanvas(1, 1);
}

// v7.0.15: 画像素材の大きな縮小を滑らかに描く。
// 素材キャンバス（最大1280px）をステージ上の小さな矩形へ一発で drawImage すると、
// ブラウザの単一パス縮小（imageSmoothingQuality 未指定＝デフォルト）では標本化が
// 足りず、輪郭に強いジャギー（エイリアシング）が出ていた（実機 2026-12-15 指摘：
// メンバー画像を小さく並べた場面だけ汚く、大きく表示すると綺麗）。対策は2段構え：
//  (1) 縮小時は imageSmoothingQuality = 'high' をその描画だけに適用する。
//  (2) デバイスpx換算の縮小倍率が2倍を超える場合は、中間キャンバスへ半分ずつ
//      段階的に縮小してから本描画する（ステップダウン）。各段が高品質バイリニアで
//      2倍ずつ落とすため、実効的な標本範囲が広がり単一パスより滑らかになる。
// 対象は画像素材の本描画のみ。動画コマ・テキスト・図形は従来どおり。
// 中間キャンバスはモジュール共有の2枚（ピンポン）を使い回し、毎フレームの確保はしない。
const DOWNSCALE_STEP_TRIGGER = 2; // この倍率を超えたらステップダウンする
const DOWNSCALE_MAX_STEPS = 4; // 段階数の上限（2^4 = 16倍まで段階化。それ以上は最終段の直接縮小に任せる）
let downscaleScratchA = null;
let downscaleScratchB = null;
function getDownscaleScratch(which) {
  let c = which === 0 ? downscaleScratchA : downscaleScratchB;
  if (!c) {
    c = createScratchCanvas();
    if (which === 0) downscaleScratchA = c;
    else downscaleScratchB = c;
  }
  return c;
}

// v7.0.16: ステップダウン結果のキャッシュ。
// v7.0.15 の段階縮小は、表示サイズが変わらない画像でも毎フレーム全段を
// 描き直していた（代表シーン実測で宛先画素 約0.58M→約2.99M px/フレーム）。
// 再生中は同じ素材が同じサイズで何十〜何百フレームも続くため、その持続
// 負荷が再生中のタブ終了（メモリ圧迫）の素地になりうる。そこで素材×
// 段数バケットごとに縮小済みキャンバスを保持し、2フレーム目以降は最終
// 描画だけにする。バケットは「軸ごとの半減回数」で決まるため、表示
// サイズが多少揺れても（拡縮アニメーション等）同じバケットに収まる間は
// ヒットし、最終段の単一パス縮小も従来どおり 'high' で行うため画質は
// v7.0.15 と変わらない。保持量には上限（件数・総画素数）を設け、古い
// ものから捨てる。カラーキー済みキャンバスは同じオブジェクトへ画素が
// 描き直されることがあるため、getColorKeyedCanvas が再描画のたびに
// 進める __vsContentVersion が変わっていたらエントリを無効化する。
//
// v7.0.17（v7.0.16 実機確認前監査の修正）: 上限の数え方が実バイトと
// 合っていなかった。16M px は RGBA バッキングで約64MiB（GPU 側の複製が
// あればさらに増える）で、中サイズ表示（400px）の1280px素材が40点
// あれば上限まで常駐することが実測で確認できた。メモリ圧迫対策として
// 入れた仕組みが常駐メモリを増やすのは本末転倒なので、上限を 4M px
// （約16MiB）に下げる。代表シーンの保持量は約0.11M px で、プレビュー
// のワーキングセット（ステージ面積以下×最大4倍）にも収まる。あわせて
// エントリが素材キャンバスを強参照していたため、プロジェクト切替・
// 素材削除後も最大128点分の素材が解放されず次の読み込み中も残っていた
// （WeakMap の意図を LRU 側が打ち消していた）。素材への参照は WeakRef
// にし、解放済み素材のエントリは次のミス時に破棄する。破棄・追い出し
// 時はキャンバスを1×1へ縮めてバッキングを即座に返す（iOS のキャンバス
// メモリ回収は遅れることがあるため）。書き出しの結合直前には
// exporter.js が clearDownscaleCache() で全解放する。
const DOWNSCALE_CACHE_MAX_ENTRIES = 128;
const DOWNSCALE_CACHE_MAX_PIXELS = 4 * 1024 * 1024;
// v8.1.12: 「場面の必要量が上限を超えると、毎フレーム全部を追い出して全部作り直す」
// 空回りを止める。LRU は1フレームの使用順が一定（描画順）なので、必要量が上限を
// 少しでも超えると、使う直前の物から順に追い出されて命中率が 0 になる。182秒・
// 1278クリップの実プロジェクトでは、同時に出る明かりの絵がそろう所（iPhone 相当の
// 幅 392px のプレビューで再生 約19秒から）で、30fps 換算 1秒あたり約1,600枚・
// 約450MiB分のキャンバスを作っては捨てていた。直近 DOWNSCALE_PROTECT_FRAMES 回の描画で使った物は
// 追い出さず、入りきらない分だけを使い回しの作業キャンバスで縮小する（保持しない）。
// 上限（4M px）と縮小の手順は同じなので、描かれる画素は変わらない。
const DOWNSCALE_PROTECT_FRAMES = 4; // プレビューと全画面チェックが交互に描いても守れる回数
let downscaleFrameSerial = 0;
const DOWNSCALE_TRANSIENT_MAX = 6;
const DOWNSCALE_TRANSIENT_MAX_PIXELS = 2 * 1024 * 1024;
const downscaleTransient = []; // 使い回しの作業キャンバス（古い順）
function takeTransientDownCanvas(w, h) {
  let i = downscaleTransient.findIndex((c) => c.width === w && c.height === h);
  if (i < 0 && downscaleTransient.length >= DOWNSCALE_TRANSIENT_MAX) i = 0;
  const canvas = i >= 0 ? downscaleTransient.splice(i, 1)[0] : takeSpareCanvas();
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  downscaleTransient.push(canvas);
  let px = downscaleTransient.reduce((sum, c) => sum + c.width * c.height, 0);
  while (px > DOWNSCALE_TRANSIENT_MAX_PIXELS && downscaleTransient.length > 1) {
    const old = downscaleTransient.shift();
    px -= old.width * old.height;
    releaseDownscaleCanvas(old);
  }
  return canvas;
}
const downscaleCacheByDrawable = new WeakMap(); // drawable -> Map<bucketKey, entry>
const downscaleCacheLru = new Map(); // entry -> true（挿入順＝古い順）
let downscaleCachePixels = 0;

function downscaleStepCount(src, dev) {
  let k = 0;
  let cur = src;
  while (k < DOWNSCALE_MAX_STEPS && cur > dev * DOWNSCALE_STEP_TRIGGER) {
    const nw = Math.max(1, Math.round(cur / 2));
    if (nw === cur) break;
    cur = nw;
    k++;
  }
  return k;
}
function downscaleSteppedSize(src, k) {
  let cur = src;
  for (let i = 0; i < k; i++) cur = Math.max(1, Math.round(cur / 2));
  return cur;
}
function weakRefTo(obj) {
  return typeof WeakRef === 'function' ? new WeakRef(obj) : { deref: () => obj };
}
function releaseDownscaleCanvas(canvas) {
  try {
    canvas.width = 1;
    canvas.height = 1;
    giveSpareCanvas(canvas);
  } catch (_) {}
}
function removeDownscaleCacheEntry(entry, { release = false } = {}) {
  if (downscaleCacheLru.delete(entry)) downscaleCachePixels -= entry.pixels;
  const drawable = entry.drawableRef?.deref();
  if (drawable) {
    const byBucket = downscaleCacheByDrawable.get(drawable);
    if (byBucket && byBucket.get(entry.bucketKey) === entry) byBucket.delete(entry.bucketKey);
  }
  if (release) releaseDownscaleCanvas(entry.canvas);
}
// 素材キャンバスが解放済みのエントリを破棄する。ヒット経路（毎フレーム）
// では走らせず、ミス時と統計取得時にだけ呼ぶ（上限128件の走査）。
function pruneDeadDownscaleEntries() {
  for (const entry of [...downscaleCacheLru.keys()]) {
    if (!entry.drawableRef?.deref()) removeDownscaleCacheEntry(entry, { release: true });
  }
}
// テスト・診断用：現在のキャッシュ保持量。
export function getDownscaleCacheStats() {
  pruneDeadDownscaleEntries();
  return {
    entries: downscaleCacheLru.size,
    pixels: downscaleCachePixels,
    transientPixels: downscaleTransient.reduce((sum, c) => sum + c.width * c.height, 0), // v8.1.12
  };
}
// v7.0.17: キャッシュを全解放する。書き出しの最終結合（過去に実機が
// 落ちたメモリピークのフェーズ）の直前に exporter.js が呼ぶ。結合後は
// プレビューで必要になった素材から作り直される（1フレームだけ従来の
// 段階縮小コストが戻る）。
export function clearDownscaleCache() {
  clearDyeCache(); // v8.2.0: 染めた絵も同じく手放す
  clearFlexImageCaches(); // v8.4.0
  clearMorphImageCaches(); // v8.1.13: 変形の途中の絵も、書き出しの結合ピークに乗せない
  for (const entry of [...downscaleCacheLru.keys()]) {
    entry.cleared = true;
    removeDownscaleCacheEntry(entry, { release: true });
  }
  downscaleCachePixels = 0;
  while (downscaleTransient.length > 0) releaseDownscaleCanvas(downscaleTransient.pop());
}
// v8.1.12: 描画側が持つ「絵の写し」を全部捨てる。iPhone Safari が裏でキャンバスの
// 中身を手放したとき、素材だけ入れ直しても写しが空のままだと絵が戻らないため、
// canvasGuard.js の入れ直しの後に呼ぶ。
export function clearRendererImageCaches() {
  clearDownscaleCache();
  clearTextBitmapCache();
  while (rasterEffectCacheQueue.length > 0) {
    const e = rasterEffectCacheQueue.pop();
    e.byKey.delete(e.key);
  }
  rasterEffectCacheEntries = 0;
  rasterEffectCachePixels = 0;
  if (sharedVideoKeyOutEntry) sharedVideoKeyOutEntry.lastDrawable = null;
}
// drawable を (devW, devH) 向けに段階縮小したキャンバスを返す（キャッシュ付き）。
// 段数が不要（倍率 ≦ 2）なら null を返す。
function getSteppedDownCanvas(drawable, srcW, srcH, devW, devH) {
  const kW = downscaleStepCount(srcW, devW);
  const kH = downscaleStepCount(srcH, devH);
  if (kW === 0 && kH === 0) return null;
  const w = downscaleSteppedSize(srcW, kW);
  const h = downscaleSteppedSize(srcH, kH);
  const version = drawable.__vsContentVersion || 0;
  const bucketKey = `${kW}:${kH}`;
  let byBucket = downscaleCacheByDrawable.get(drawable);
  const existing = byBucket?.get(bucketKey);
  if (
    existing &&
    !existing.cleared &&
    existing.srcW === srcW &&
    existing.srcH === srcH &&
    existing.version === version &&
    existing.canvas.width === w &&
    existing.canvas.height === h
  ) {
    downscaleCacheLru.delete(existing);
    downscaleCacheLru.set(existing, true);
    existing.lastFrame = downscaleFrameSerial;
    return existing.canvas;
  }
  pruneDeadDownscaleEntries();
  if (existing) removeDownscaleCacheEntry(existing, { release: true });
  // v8.1.12: 先に場所を空ける。直近の描画で使った物しか残っていなければ保持を諦める。
  const pixels = w * h;
  while (
    downscaleCacheLru.size > 0 &&
    (downscaleCacheLru.size + 1 > DOWNSCALE_CACHE_MAX_ENTRIES ||
      downscaleCachePixels + pixels > DOWNSCALE_CACHE_MAX_PIXELS)
  ) {
    const oldest = downscaleCacheLru.keys().next().value;
    if (downscaleFrameSerial - oldest.lastFrame < DOWNSCALE_PROTECT_FRAMES) break;
    removeDownscaleCacheEntry(oldest, { release: true });
  }
  const keep =
    downscaleCacheLru.size === 0 ||
    (downscaleCacheLru.size + 1 <= DOWNSCALE_CACHE_MAX_ENTRIES &&
      downscaleCachePixels + pixels <= DOWNSCALE_CACHE_MAX_PIXELS);
  const canvas = keep ? takeSpareCanvas() : takeTransientDownCanvas(w, h);
  // 段階縮小して保持用キャンバスへ焼く（中間段は従来どおり共有スクラッチ）。
  let cur = drawable;
  let curW = srcW;
  let curH = srcH;
  const steps = Math.max(kW, kH);
  for (let step = 0; step < steps; step++) {
    const nw = step < kW ? Math.max(1, Math.round(curW / 2)) : curW;
    const nh = step < kH ? Math.max(1, Math.round(curH / 2)) : curH;
    const dest = step === steps - 1 ? canvas : getDownscaleScratch(step % 2);
    if (dest.width !== nw || dest.height !== nh) {
      dest.width = nw;
      dest.height = nh;
    }
    const dctx = dest.getContext('2d');
    dctx.globalCompositeOperation = 'source-over';
    dctx.globalAlpha = 1;
    dctx.filter = 'none';
    dctx.imageSmoothingEnabled = true;
    try {
      dctx.imageSmoothingQuality = 'high';
    } catch (_) {}
    dctx.clearRect(0, 0, nw, nh);
    dctx.drawImage(cur, 0, 0, nw, nh);
    cur = dest;
    curW = nw;
    curH = nh;
  }
  if (!keep) return canvas;
  const entry = {
    drawableRef: weakRefTo(drawable),
    bucketKey,
    canvas,
    srcW,
    srcH,
    version,
    pixels,
    lastFrame: downscaleFrameSerial,
  };
  if (!byBucket) {
    byBucket = new Map();
    downscaleCacheByDrawable.set(drawable, byBucket);
  }
  byBucket.set(bucketKey, entry);
  downscaleCacheLru.set(entry, true);
  downscaleCachePixels += pixels;
  return canvas;
}

// 画像素材を (-targetW/2, -targetH/2, targetW, targetH) へ描く。ctx の現在変換から
// デバイスpx換算の表示サイズを求め、倍率に応じて上記の対策を適用する。
// 拡大・等倍（倍率 ≦ 1.05）では従来どおり素の drawImage で、見た目もコストも変えない。
export function drawDownscaledImageSmooth(ctx, drawable, targetW, targetH) {
  const srcW = Number(drawable?.width) || 0;
  const srcH = Number(drawable?.height) || 0;
  if (!(srcW > 0) || !(srcH > 0) || !(targetW > 0) || !(targetH > 0)) {
    ctx.drawImage(drawable, -targetW / 2, -targetH / 2, targetW, targetH);
    return;
  }
  let devScaleX = 1;
  let devScaleY = 1;
  if (typeof ctx.getTransform === 'function') {
    try {
      const m = ctx.getTransform();
      if (m) {
        devScaleX = Math.hypot(m.a, m.b) || 1;
        devScaleY = Math.hypot(m.c, m.d) || 1;
      }
    } catch (_) {
      /* 変換が取れない環境ではステージpx基準（倍率1）で判定する */
    }
  }
  const devW = Math.max(1, targetW * devScaleX);
  const devH = Math.max(1, targetH * devScaleY);
  const ratio = Math.max(srcW / devW, srcH / devH);
  if (ratio <= 1.05) {
    ctx.drawImage(drawable, -targetW / 2, -targetH / 2, targetW, targetH);
    return;
  }

  // ステップダウン：目標の2倍を下回らない範囲で半分ずつ落とす。
  // v7.0.16: 結果は getSteppedDownCanvas がキャッシュし、同じ素材×同じ
  // 段数バケットでは2回目以降は中間描画が一切走らない（最終描画のみ）。
  let cur = drawable;
  const stepped = getSteppedDownCanvas(drawable, srcW, srcH, devW, devH);
  if (stepped) cur = stepped;

  // 本描画：この drawImage だけ平滑化を 'high' にし、終わったら元の設定へ戻す
  // （ctx.filter や globalAlpha 等は従来どおり本描画側にだけ効く）。
  const prevSmoothing = ctx.imageSmoothingEnabled;
  const prevQuality = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true;
  try {
    ctx.imageSmoothingQuality = 'high';
  } catch (_) {}
  ctx.drawImage(cur, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx.imageSmoothingEnabled = prevSmoothing;
  try {
    ctx.imageSmoothingQuality = prevQuality;
  } catch (_) {}
}

// v8.2.0: 画像素材の「染める前の絵」に、指定色の透明化 → 染める（partDye.js）の順で掛けた絵を返す。
// dye の無いクリップは従来どおり getColorKeyedCanvas の結果そのもの。
function getClipImageDrawable(srcCanvas, colorKeys, clip) {
  if (!clipUsesDye(clip)) return getColorKeyedCanvas(srcCanvas, colorKeys);
  const keySig = (colorKeys || [])
    .filter((k) => k.enabled && k.strength > 0.01)
    .map((k) => `${k.color}:${Math.round(k.tolerance)}:${Math.round(k.strength)}`)
    .join('|');
  return (
    getDyedDrawable(srcCanvas, clip.dye, () => getColorKeyedCanvas(srcCanvas, colorKeys), keySig, downscaleFrameSerial) ||
    getColorKeyedCanvas(srcCanvas, colorKeys)
  );
}

let sharedVideoKeySrcCanvas = null;
let sharedVideoKeyOutEntry = null;

function getColorKeyedCanvas(srcDrawable, colorKeys) {
  const active = (colorKeys || []).filter((k) => k.enabled && k.strength > 0.01);
  if (active.length === 0) return srcDrawable;

  const signature = active
    .map((k) => `${k.color}:${Math.round(k.tolerance)}:${Math.round(k.strength)}`)
    .join('|');

  const isCanvas = typeof srcDrawable.getContext === 'function';
  let src;
  let w;
  let h;
  let entry;

  if (isCanvas) {
    entry = keyedCanvasCache.get(srcDrawable);
    if (
      entry &&
      entry.signature === signature &&
      entry.srcVersion === (srcDrawable.__vsContentVersion || 0) &&
      entry.canvas.width === srcDrawable.width &&
      entry.canvas.height === srcDrawable.height
    ) {
      return entry.canvas;
    }
    src = getSourceImageData(srcDrawable);
    w = src.width;
    h = src.height;
    if (!entry || entry.canvas.width !== w || entry.canvas.height !== h) {
      const c = createScratchCanvas();
      c.width = w;
      c.height = h;
      const cCtx = c.getContext('2d');
      entry = { canvas: c, ctx: cCtx, outData: cCtx.createImageData(w, h), signature: '' };
      keyedCanvasCache.set(srcDrawable, entry);
    }
  } else {
    // HTMLImageElement (e.g. lightweight video frame): use 2 shared scratch canvases so
    // chroma-keying 120+ video frames NEVER allocates extra HTMLCanvasElements on iOS Safari!
    w = srcDrawable.naturalWidth || srcDrawable.width || 1;
    h = srcDrawable.naturalHeight || srcDrawable.height || 1;
    if (
      sharedVideoKeyOutEntry &&
      sharedVideoKeyOutEntry.lastDrawable === srcDrawable &&
      sharedVideoKeyOutEntry.signature === signature &&
      sharedVideoKeyOutEntry.canvas.width === w &&
      sharedVideoKeyOutEntry.canvas.height === h
    ) {
      return sharedVideoKeyOutEntry.canvas;
    }
    if (!sharedVideoKeySrcCanvas) {
      sharedVideoKeySrcCanvas = createScratchCanvas();
    }
    if (sharedVideoKeySrcCanvas.width !== w || sharedVideoKeySrcCanvas.height !== h) {
      sharedVideoKeySrcCanvas.width = w;
      sharedVideoKeySrcCanvas.height = h;
    }
    const sCtx = sharedVideoKeySrcCanvas.getContext('2d', { willReadFrequently: true });
    sCtx.clearRect(0, 0, w, h);
    sCtx.drawImage(srcDrawable, 0, 0, w, h);
    src = { width: w, height: h, data: sCtx.getImageData(0, 0, w, h).data };

    if (!sharedVideoKeyOutEntry || sharedVideoKeyOutEntry.canvas.width !== w || sharedVideoKeyOutEntry.canvas.height !== h) {
      const c = sharedVideoKeyOutEntry?.canvas || createScratchCanvas();
      c.width = w;
      c.height = h;
      const cCtx = c.getContext('2d');
      sharedVideoKeyOutEntry = { canvas: c, ctx: cCtx, outData: cCtx.createImageData(w, h), signature: '', lastDrawable: null };
    }
    entry = sharedVideoKeyOutEntry;
    entry.lastDrawable = srcDrawable;
  }

  const srcBytes = src.data;
  const dstBytes = entry.outData.data;
  const maxRgbDist = 441.67295593; // sqrt(255^2 * 3)

  const compiled = active.map((k) => {
    const { r, g, b } = hexToRgb(k.color);
    const fullAll = k.tolerance >= 100;
    const tolDist = (k.tolerance / 100) * maxRgbDist;
    const innerDist = tolDist * 0.78;
    return {
      r,
      g,
      b,
      fullAll,
      tolDist,
      tolDistSq: tolDist * tolDist,
      innerDist,
      featherSpan: Math.max(0.0001, tolDist - innerDist),
      strength: Math.max(0, Math.min(1, k.strength / 100)),
    };
  });

  const kLen = compiled.length;
  for (let i = 0; i < srcBytes.length; i += 4) {
    const r = srcBytes[i];
    const g = srcBytes[i + 1];
    const b = srcBytes[i + 2];
    const a = srcBytes[i + 3];

    dstBytes[i] = r;
    dstBytes[i + 1] = g;
    dstBytes[i + 2] = b;

    if (a === 0) {
      dstBytes[i + 3] = 0;
      continue;
    }

    let remainAlpha = 1;
    for (let j = 0; j < kLen; j++) {
      const ck = compiled[j];
      if (ck.fullAll) {
        remainAlpha *= 1 - ck.strength;
      } else {
        const dr = r - ck.r;
        const dg = g - ck.g;
        const db = b - ck.b;
        const distSq = dr * dr + dg * dg + db * db;
        if (distSq <= ck.tolDistSq) {
          let matchRatio = 1;
          if (ck.tolDist > 0) {
            const dist = Math.sqrt(distSq);
            if (dist > ck.innerDist) {
              matchRatio = Math.max(0, (ck.tolDist - dist) / ck.featherSpan);
            }
          }
          remainAlpha *= 1 - matchRatio * ck.strength;
        }
      }
      if (remainAlpha <= 0.001) {
        remainAlpha = 0;
        break;
      }
    }
    dstBytes[i + 3] = Math.round(a * remainAlpha);
  }

  entry.ctx.putImageData(entry.outData, 0, 0);
  entry.signature = signature;
  entry.srcVersion = srcDrawable.__vsContentVersion || 0;
  // v7.0.16: 同じ canvas オブジェクトへ画素を描き直したことを、段階縮小
  // キャッシュ（drawDownscaledImageSmooth 側）が検出して古い縮小結果を
  // 破棄できるよう、再描画のたびに版数を進める。
  entry.canvas.__vsContentVersion = (entry.canvas.__vsContentVersion || 0) + 1;
  return entry.canvas;
}


export function getVideoAssetFrameAt(asset, clip, elapsed, clipProgress) {
  if (!asset || !asset.isVideo || !Array.isArray(asset.frames) || asset.frames.length === 0) {
    return asset?.canvas || null;
  }
  const vidDur = Math.max(0.05, Number(asset.duration) || 1);
  const trimStart = Math.max(0, Math.min(vidDur - 0.02, Number(clip?.videoTrimStart ?? 0) || 0));
  const rawEnd = clip?.videoTrimEnd !== undefined && clip?.videoTrimEnd !== null ? Number(clip.videoTrimEnd) : vidDur;
  const trimEnd = Math.max(trimStart + 0.02, Math.min(vidDur, Number.isFinite(rawEnd) ? rawEnd : vidDur));
  const segDur = Math.max(0.02, trimEnd - trimStart);
  const loopMode = clip?.videoLoopMode || 'fit';
  let localT = 0;
  if (loopMode === 'fit') {
    localT = Math.max(0, Math.min(0.9999, clipProgress)) * segDur;
  } else if (loopMode === 'hold') {
    localT = Math.max(0, Math.min(segDur - 0.001, elapsed));
  } else {
    localT = ((elapsed % segDur) + segDur) % segDur;
  }
  const vidTime = Math.max(0, Math.min(vidDur - 0.0001, trimStart + localT));
  const idx = Math.min(asset.frames.length - 1, Math.max(0, Math.floor((vidTime / vidDur) * asset.frames.length)));
  return asset.frames[idx] || asset.canvas;
}

// 素材の寸法 → 描画pxの倍率（v8.1.13 で切り出し。変形でつなぐ2枚の寸法も同じ式で求める）
function clipFitScale(fitModeRaw, srcW, srcH, width, height) {
  const fitMode = fitModeRaw || 'contain';
  if (fitMode === 'native' || fitMode === 'none') return 1;
  return fitMode === 'cover'
    ? Math.max(width / srcW, height / srcH)
    : Math.min((width * 0.85) / srcW, (height * 0.85) / srcH);
}

function computeClipRenderState({ clip, asset, effectiveTextStyle, effectiveShapeStyle = null, currentTime, width, height, audioLevel = 0, beatCtx = null }) {
  const transform = evaluateClipTransform(clip, currentTime);
  // v8.1.6: posterizeFps 設定時は経過時間・トランジション進行も量子化時刻で評価する
  const evalTime = posterizeClipTime(clip, currentTime);
  const elapsed = evalTime - clip.startTime;
  const clipDuration = Math.max(0.01, clip.endTime - clip.startTime);
  const clipProgress = Math.max(0, Math.min(1, elapsed / clipDuration));
  const remaining = clip.endTime - currentTime;

  const inDur = Math.max(0.001, clip.transitionDuration || 0.16);
  const inRaw = Math.max(0, Math.min(1, elapsed / inDur));
  const inEase = applyEasing(inRaw, 'easeOut');

  const outDur = clip.fadeOutDuration || 0;
  const outFactor = outDur > 0 && remaining < outDur ? Math.max(0, remaining / outDur) : 1;

  // v7.0.9: a lazily-restored video asset has canvas === null until
  // its frames are extracted on first use — fall back to the stage
  // size for the layout math instead of dereferencing null (the draw
  // itself is skipped while there is no frame; see drawClipContentRaw).
  const srcW = effectiveTextStyle
    ? (width || STAGE_WIDTH)
    : effectiveShapeStyle
    ? Number(effectiveShapeStyle.width || STAGE_WIDTH)
    : (asset.logicalWidth || asset.canvas?.width || STAGE_WIDTH);
  const srcH = effectiveTextStyle
    ? 960
    : effectiveShapeStyle
    ? Number(effectiveShapeStyle.height || STAGE_HEIGHT)
    : (asset.logicalHeight || asset.canvas?.height || STAGE_HEIGHT);

  const fitScale = effectiveTextStyle || effectiveShapeStyle ? 1 : clipFitScale(clip.fitMode, srcW, srcH, width, height);
  const drawW = srcW * fitScale;
  const drawH = srcH * fitScale;

  const reactZoom = Number(clip.audioReactive?.zoom || 0);
  const reactGlow = Number(clip.audioReactive?.glow || 0);
  const reactGlitch = Number(clip.audioReactive?.glitch || 0);
  const reactShake = Number(clip.audioReactive?.shake || 0);
  const energy = Math.max(0, Math.min(1, audioLevel));

  let tx = width / 2 + transform.x;
  let ty = height / 2 + transform.y;
  let sc = transform.scale * (1 + reactZoom * energy * 0.35);
  let rot = (transform.rotation * Math.PI) / 180;
  let alpha = transform.opacity * outFactor;

  if (reactShake > 0.005 && energy > 0.05) {
    const shakeAmp = reactShake * energy * 34;
    const step = Math.floor(currentTime * 30);
    const px = Math.sin(step * 17.31 + clip.startTime * 5.1);
    const py = Math.cos(step * 23.77 + clip.startTime * 3.7);
    tx += px * shakeAmp;
    ty += py * shakeAmp * 0.85;
    rot += px * reactShake * energy * 0.06;
  }

  const textAnim = clip.textAnim || 'none';
  const animSpeed = Math.max(0.25, Number(clip.animSpeed) || 1);
  if (effectiveTextStyle) {
    if (textAnim === 'bounce') {
      ty -= Math.abs(Math.sin(elapsed * 6.5 * animSpeed)) * 28;
      sc *= 1 + Math.abs(Math.sin(elapsed * 6.5 * animSpeed)) * 0.06;
    } else if (textAnim === 'blink') {
      alpha *= 0.65 + 0.35 * Math.sin(elapsed * 12 * animSpeed);
    }
  }

  switch (clip.transitionIn) {
    case 'fade':
      alpha *= inEase;
      break;
    case 'zoomIn':
      sc *= 1.35 - 0.35 * inEase;
      break;
    case 'zoomOut':
      sc *= 0.65 + 0.35 * inEase;
      break;
    case 'slideUp':
      ty += (1 - inEase) * height * 0.22;
      alpha *= inEase;
      break;
    case 'slideDown':
      ty -= (1 - inEase) * height * 0.22;
      alpha *= inEase;
      break;
    case 'slideLeft':
      tx += (1 - inEase) * width * 0.35;
      alpha *= inEase;
      break;
    case 'slideRight':
      tx -= (1 - inEase) * width * 0.35;
      alpha *= inEase;
      break;
    case 'spinIn':
      rot += (1 - inEase) * Math.PI * 0.5;
      sc *= 0.45 + 0.55 * inEase;
      alpha *= inEase;
      break;
    case 'shake':
      if (inRaw < 1) {
        const decay = 1 - inRaw;
        tx += Math.sin(elapsed * 85) * 28 * decay;
        ty += Math.cos(elapsed * 70) * 18 * decay;
      }
      break;
    case 'glitch':
      if (inRaw < 1) {
        const decay = 1 - inRaw;
        const step = Math.floor(elapsed * 45);
        const pseudo = Math.sin(step * 12.9898) * 43758.5453;
        const jitter = (pseudo - Math.floor(pseudo) - 0.5) * 2;
        tx += jitter * 42 * decay;
        ty += (step % 2 === 0 ? 1 : -1) * 8 * decay;
      }
      break;
    case 'cut':
    default:
      break;
  }

  // v8.1.6: beatMod（拍連動モディファイア）。bounce / pulse はプロジェクトの
  // 拍グリッド（bpm / beatOffset）に位相同期し、spin はクリップ開始からの
  // 経過拍数で回転を累積する。すべて決定的で、プレビューと書き出しで一致する。
  const beatMod = normalizeBeatMod(clip.beatMod);
  if (beatMod) {
    const bpm = Math.max(1, Number(beatCtx?.bpm) || renderBeatContext.bpm);
    const beatOffset = Number.isFinite(Number(beatCtx?.beatOffset)) ? Number(beatCtx.beatOffset) : renderBeatContext.beatOffset;
    const beatsPerSec = bpm / 60;
    if (beatMod.type === 'spin') {
      rot += ((beatMod.amount * Math.PI) / 180) * ((elapsed * beatsPerSec) / beatMod.perBeat);
    } else {
      const gridBeats = Math.max(0, evalTime - beatOffset) * beatsPerSec;
      const phase = (gridBeats / beatMod.perBeat) % 1;
      if (beatMod.type === 'bounce') {
        ty -= Math.sin(Math.PI * phase) * beatMod.amount;
      } else if (beatMod.type === 'pulse') {
        sc *= 1 + (beatMod.amount / 100) * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase));
      }
    }
  }

  return {
    transform,
    elapsed,
    clipProgress,
    inRaw,
    inEase,
    drawW,
    drawH,
    tx,
    ty,
    sc,
    rot,
    alpha,
    reactGlow,
    reactGlitch,
    energy,
    textAnim,
    animSpeed,
  };
}

/**
 * ステージ座標 (sx, sy) から選択クリップ元画像の生RGBを逆変換で採取するスポイト用関数
 */
export function sampleClipColorAtStagePoint({
  clip,
  asset,
  currentTime,
  sx,
  sy,
  width = STAGE_WIDTH,
  height = STAGE_HEIGHT,
  audioLevel = 0,
  clipById = null,
  deckMap = null,
}) {
  if (!clip) return null;
  // v8.1.12: 文字素材はキャンバスを持たないので、スポイトのときだけカードを描き起こす
  if (asset && !asset.canvas && isTextCardItem(asset)) asset = { ...asset, canvas: getDeckItemCanvas(asset) };
  if (!asset?.canvas) return null;
  const st = computeClipRenderState({
    clip,
    asset,
    effectiveTextStyle: null,
    currentTime,
    width,
    height,
    audioLevel,
  });

  const safeSc = Math.max(0.0001, st.sc);

  const dx = sx - st.tx;
  const dy = sy - st.ty;
  const cos = Math.cos(-st.rot);
  const sin = Math.sin(-st.rot);
  let lx = (dx * cos - dy * sin) / safeSc;
  let ly = (dx * sin + dy * cos) / safeSc;
  if (st.transform.flipX) lx = -lx;
  if (st.transform.flipY) ly = -ly;

  // v8.4.0: 曲がった絵の見えている所を、元の絵の場所へ戻してから読む
  const flex = evaluateClipFlex(clip, clipById, asset, currentTime, null, deckMap);
  let boxW = st.drawW;
  let boxH = st.drawH;
  let srcCanvas = asset.canvas;
  if (flex) {
    const g0 = flex.base.rig.geo;
    const q = flexUnmapPoint(flex.view, lx + g0.x + st.drawW / 2, ly + g0.y + st.drawH / 2);
    if (!q) return null;
    const g = q.part.rig.geo;
    boxW = g.w;
    boxH = g.h;
    srcCanvas = q.part.asset.canvas;
    lx = q.x - g.x - g.w / 2;
    ly = q.y - g.y - g.h / 2;
  }

  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const u = (lx + boxW / 2) / boxW;
  const v = (ly + boxH / 2) / boxH;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;

  const px = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)));
  const py = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)));
  const src = getSourceImageData(srcCanvas);
  const idx = (py * srcW + px) * 4;
  return rgbToHex(src.data[idx], src.data[idx + 1], src.data[idx + 2]);
}


let silhouetteScratchCanvas = null;
function getSilhouetteScratchCanvas(w, h) {
  if (!silhouetteScratchCanvas) {
    silhouetteScratchCanvas = createScratchCanvas();
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (silhouetteScratchCanvas.width !== cw || silhouetteScratchCanvas.height !== ch) {
    silhouetteScratchCanvas.width = cw;
    silhouetteScratchCanvas.height = ch;
  }
  return silhouetteScratchCanvas;
}

let glitchScratchCanvas = null;
function getGlitchScratchCanvas(w, h) {
  if (!glitchScratchCanvas) {
    glitchScratchCanvas = createScratchCanvas();
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (glitchScratchCanvas.width !== cw || glitchScratchCanvas.height !== ch) {
    glitchScratchCanvas.width = cw;
    glitchScratchCanvas.height = ch;
  }
  return glitchScratchCanvas;
}

function drawSlicedGlitch(ctx, srcCanvas, drawW, drawH, glitchAmount, currentTime) {
  const intensity = Math.max(0, Math.min(1, glitchAmount / 100));
  const bands = 6 + Math.floor(intensity * 10);
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const bandSrcH = srcH / bands;
  const bandDstH = drawH / bands;
  const tick = Math.floor(currentTime * 24);

  for (let i = 0; i < bands; i++) {
    const seed = Math.sin((tick * 13.7 + i * 91.3) * 12.9898) * 43758.5453;
    const rnd = seed - Math.floor(seed);
    const trigger = rnd > 1 - intensity * 0.72;
    const shiftX = trigger ? (rnd - 0.5) * 2 * drawW * 0.14 * intensity : 0;
    const sy = i * bandSrcH;
    const dy = -drawH / 2 + i * bandDstH;
    ctx.drawImage(srcCanvas, 0, sy, srcW, bandSrcH, -drawW / 2 + shiftX, dy, drawW, bandDstH + 0.6);
  }
}

function drawWaveDistort(ctx, srcCanvas, drawW, drawH, waveAmount, waveFreq, currentTime) {
  const intensity = Math.max(0, Math.min(1, waveAmount / 100));
  const freq = Math.max(1, Math.min(30, Number(waveFreq) || 8));
  const strips = Math.min(160, Math.max(40, Math.round(drawH / 4)));
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const stripSrcH = srcH / strips;
  const stripDstH = drawH / strips;
  const ampX = drawW * 0.12 * intensity;
  const phase = currentTime * 5.2;

  for (let i = 0; i < strips; i++) {
    const normY = i / strips;
    const wave1 = Math.sin(normY * Math.PI * 2 * (freq * 0.45) + phase);
    const wave2 = Math.cos(normY * Math.PI * 2 * (freq * 0.95) - phase * 1.45) * 0.45;
    const shiftX = (wave1 + wave2) * ampX;
    const sy = i * stripSrcH;
    const dy = -drawH / 2 + i * stripDstH;
    ctx.drawImage(srcCanvas, 0, sy, srcW, stripSrcH, -drawW / 2 + shiftX, dy, drawW, stripDstH + 0.7);
  }
}

// ==============================================================================
// v6.18.48: 関節のぼかし（feather）とジョイントキャップ（cap）
// ==============================================================================
function affPlain(t) {
  return { a: t.a, b: t.b, c: t.c, d: t.d, e: t.e, f: t.f };
}
function affMul(m, n) {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}
function affInv(m) {
  const det = m.a * m.d - m.b * m.c;
  if (!det || !Number.isFinite(det)) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

let jointFeatherScratch = null;
function getJointFeatherScratch(w, h) {
  if (!jointFeatherScratch) jointFeatherScratch = createScratchCanvas();
  if (jointFeatherScratch.width !== w) jointFeatherScratch.width = w;
  if (jointFeatherScratch.height !== h) jointFeatherScratch.height = h;
  return jointFeatherScratch;
}

// 関節位置の腕の太さ（不透明部分の幅）を画像から測り、キャップ半径（描画単位）を返す。
// 親ピボット(px0,py0) → 子ピボット(cx,cy) を腕の向きとみなし、それに直交する方向で幅を測る。
const jointCapRadiusCache = new WeakMap();
const jointCapAlphaCache = new WeakMap();
const jointCapAlphaVersion = new WeakMap(); // v8.1.12
function measureJointCapRadius(srcCanvas, drawW, drawH, cx, cy, px0, py0) {
  const fallback = Math.max(2, Math.min(drawW, drawH) * 0.08);
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return fallback;
  const cw = srcCanvas.width;
  const ch = srcCanvas.height;
  const sx = cw / drawW;
  const sy = ch / drawH;
  const ix = (cx + drawW / 2) * sx;
  const iy = (cy + drawH / 2) * sy;
  let dx = (cx - px0) * sx;
  let dy = (cy - py0) * sy;
  let dl = Math.hypot(dx, dy);
  if (dl < 1e-3) {
    dx = 0;
    dy = 1;
    dl = 1;
  }
  const nx = -dy / dl;
  const ny = dx / dl;
  let byKey = jointCapRadiusCache.get(srcCanvas);
  if (!byKey) {
    byKey = new Map();
    jointCapRadiusCache.set(srcCanvas, byKey);
  }
  const srcVersion = srcCanvas.__vsContentVersion || 0; // v8.1.12: 絵の入れ直し後は測り直す
  const key = `${Math.round(ix)},${Math.round(iy)},${nx.toFixed(2)},${ny.toFixed(2)},${sx.toFixed(3)},${srcVersion}`;
  if (byKey.size > 512) byKey.clear();
  if (byKey.has(key)) return byKey.get(key);
  let result = fallback;
  try {
    if (typeof srcCanvas.getContext === 'function') {
      let data = jointCapAlphaCache.get(srcCanvas);
      if (!data || data.length !== cw * ch * 4 || jointCapAlphaVersion.get(srcCanvas) !== srcVersion) {
        jointCapAlphaVersion.set(srcCanvas, srcVersion);
        data = srcCanvas.getContext('2d').getImageData(0, 0, cw, ch).data;
        jointCapAlphaCache.set(srcCanvas, data);
      }
      const opaqueAt = (x, y) => {
        const xi = Math.round(x);
        const yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= cw || yi >= ch) return false;
        return data[(yi * cw + xi) * 4 + 3] > 40;
      };
      // 関節の少し手前（親側）で測る：子ピボット上は画像の端に近く細くなりがちなため
      const back = Math.min(dl * 0.15, 12);
      const ox = ix - (dx / dl) * back;
      const oy = iy - (dy / dl) * back;
      if (opaqueAt(ox, oy)) {
        let lo = 0;
        let hi = 0;
        const maxR = Math.max(cw, ch);
        while (lo < maxR && opaqueAt(ox - nx * (lo + 0.5), oy - ny * (lo + 0.5))) lo += 0.5;
        while (hi < maxR && opaqueAt(ox + nx * (hi + 0.5), oy + ny * (hi + 0.5))) hi += 0.5;
        const widthImg = lo + hi;
        const unit = Math.hypot(nx / sx, ny / sy);
        if (widthImg > 1) result = Math.max(1, (widthImg * unit) / 2);
      }
    }
  } catch (_) {
    result = fallback;
  }
  byKey.set(key, result);
  return result;
}

// 関節空間の inset マスクを、硬いクリップの代わりに「ぼかし付きの半平面」として集める
function collectJointInsetFades(ctx, drawW, drawH, mask, out) {
  const halfW = drawW / 2;
  const halfH = drawH / 2;
  const angRad = Math.abs(mask.angle || 0) > 0.05 ? ((mask.angle || 0) * Math.PI) / 180 : 0;
  if (angRad) ctx.rotate(angRad);
  const dev = affPlain(ctx.getTransform());
  if (angRad) ctx.rotate(-angRad);
  const f = mask.feather;
  if (mask.top > 0.01) out.push({ dev, axis: 'y', edge: -halfH + (drawH * mask.top) / 100, sign: -1, feather: f });
  if (mask.bottom > 0.01) out.push({ dev, axis: 'y', edge: halfH - (drawH * mask.bottom) / 100, sign: 1, feather: f });
  if (mask.left > 0.01) out.push({ dev, axis: 'x', edge: -halfW + (drawW * mask.left) / 100, sign: -1, feather: f });
  if (mask.right > 0.01) out.push({ dev, axis: 'x', edge: halfW - (drawW * mask.right) / 100, sign: 1, feather: f });
}

// base: コンテンツ座標 → スクラッチpx。各 fade.local: 辺の座標系 → コンテンツ座標
// 巨大な矩形を変形して destination-out すると一部の Canvas 実装で範囲が欠けるため、
// 消す領域は「スクラッチの矩形 ∩ 半平面」の多角形をピクセル座標で直接求めて塗る。
function eraseJointFades(sctx, base, fades) {
  const W = sctx.canvas.width;
  const H = sctx.canvas.height;
  for (const fd of fades) {
    if (!fd.local) continue;
    let M = affMul(base, fd.local);
    if (fd.axis === 'x') M = affMul(M, { a: 0, b: 1, c: 1, d: 0, e: 0, f: 0 });
    let e = fd.edge;
    if (fd.sign < 0) {
      M = affMul(M, { a: 1, b: 0, c: 0, d: -1, e: 0, f: 0 });
      e = -e;
    }
    // 辺の座標系で「y > e が消す側」。ピクセル空間での線と法線を求める
    const P0x = M.c * e + M.e;
    const P0y = M.d * e + M.f;
    const tx = M.a;
    const ty = M.b;
    const tl = Math.hypot(tx, ty);
    if (tl < 1e-9) continue;
    let nx = -ty / tl;
    let ny = tx / tl;
    if (nx * M.c + ny * M.d < 0) {
      nx = -nx;
      ny = -ny;
    }
    const fwPx = Math.max(0.35, Math.abs(nx * M.c + ny * M.d) * Math.max(0.01, fd.feather));
    const sd = (x, y) => (x - P0x) * nx + (y - P0y) * ny + fwPx; // >= 0 なら消す側（ぼかし帯を含む）
    const rect = [[0, 0], [W, 0], [W, H], [0, H]];
    const poly = [];
    for (let i = 0; i < rect.length; i++) {
      const A = rect[i];
      const B = rect[(i + 1) % rect.length];
      const da = sd(A[0], A[1]);
      const db = sd(B[0], B[1]);
      if (da >= 0) poly.push(A);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        poly.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      }
    }
    if (poly.length < 3) continue;
    sctx.save();
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = 'destination-out';
    if (fd.cap && fd.cap.r > 0) {
      // キャップ：関節まわりの円は消さずに残す（親の絵の丸い端がひじの外側の欠けを埋める）
      sctx.beginPath();
      sctx.rect(0, 0, W, H);
      sctx.setTransform(M.a, M.b, M.c, M.d, M.e, M.f);
      const cy = fd.sign < 0 ? -fd.cap.y : fd.cap.y;
      const cx0 = fd.axis === 'x' ? cy : fd.cap.x;
      const cy0 = fd.axis === 'x' ? fd.cap.x : cy;
      sctx.moveTo(cx0 + fd.cap.r, cy0);
      sctx.arc(cx0, cy0, fd.cap.r, 0, Math.PI * 2);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clip('evenodd');
    }
    const g = sctx.createLinearGradient(P0x - nx * fwPx, P0y - ny * fwPx, P0x + nx * fwPx, P0y + ny * fwPx);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    sctx.fillStyle = g;
    sctx.beginPath();
    sctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) sctx.lineTo(poly[i][0], poly[i][1]);
    sctx.closePath();
    sctx.fill();
    sctx.restore();
  }
}

function applyClipMaskPath(ctx, drawW, drawH, mask) {
  if (!mask || mask.shape === 'none') return;
  const halfW = drawW / 2;
  const halfH = drawH / 2;
  const isJointSpace = mask.space === 'parent' || mask.space === 'bisector';
  const angRad = Math.abs(mask.angle || 0) > 0.05 ? ((mask.angle || 0) * Math.PI) / 180 : 0;
  if (angRad) ctx.rotate(angRad);
  ctx.beginPath();
  if (mask.invert) {
    if (isJointSpace) {
      ctx.rect(-4096, -4096, 8192, 8192);
    } else {
      ctx.rect(-halfW - 2, -halfH - 2, drawW + 4, drawH + 4);
    }
  }
  if (mask.shape === 'rect') {
    const mw = (drawW * mask.w) / 100;
    const mh = (drawH * mask.h) / 100;
    const mx = (drawW * mask.x) / 100 - mw / 2;
    const my = (drawH * mask.y) / 100 - mh / 2;
    ctx.rect(mx, my, mw, mh);
  } else if (mask.shape === 'circle') {
    const rx = (drawW * mask.w) / 200;
    const ry = (drawH * mask.h) / 200;
    const mx = (drawW * mask.x) / 100;
    const my = (drawH * mask.y) / 100;
    ctx.ellipse(mx, my, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
  } else if (mask.shape === 'inset') {
    const tPx = (drawH * mask.top) / 100;
    const rPx = (drawW * mask.right) / 100;
    const bPx = (drawH * mask.bottom) / 100;
    const lPx = (drawW * mask.left) / 100;
    if (isJointSpace) {
      // v6.18.44: 親空間/二等分角では 0% の辺を開放し、子が回転しても先端が切れない半平面クリップにする
      const x0 = mask.left > 0.01 ? -halfW + lPx : -4000;
      const x1 = mask.right > 0.01 ? halfW - rPx : 4000;
      const y0 = mask.top > 0.01 ? -halfH + tPx : -4000;
      const y1 = mask.bottom > 0.01 ? halfH - bPx : 4000;
      ctx.rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    } else {
      const x0 = -halfW + lPx;
      const y0 = -halfH + tPx;
      const rw = Math.max(0, drawW - lPx - rPx);
      const rh = Math.max(0, drawH - tPx - bPx);
      ctx.rect(x0, y0, rw, rh);
    }
  }
  ctx.clip(mask.invert ? 'evenodd' : 'nonzero');
  if (angRad) ctx.rotate(-angRad);
}

// v8.1.6: 幾何学ワイプ。クリップのローカル座標系（中心原点、drawW×drawH）で
// 進行度 p（0〜1、inEase 済み）に応じた可視領域のパスを作って clip する。
export const WIPE_TRANSITION_IDS = ['wipeDiagonal', 'irisCircle', 'wipeDots'];
export function isWipeTransition(id) {
  return WIPE_TRANSITION_IDS.includes(id);
}

export function applyWipeClipPath(ctx, drawW, drawH, transitionId, p) {
  const prog = Math.max(0, Math.min(1, Number(p) || 0));
  const halfW = drawW / 2;
  const halfH = drawH / 2;
  ctx.beginPath();
  if (prog >= 1) {
    ctx.rect(-halfW, -halfH, drawW, drawH);
  } else if (transitionId === 'irisCircle') {
    // 円形アイリス: 中心から対角半径まで広がる
    const r = prog * 0.5 * Math.hypot(drawW, drawH);
    if (r > 0.01) ctx.arc(0, 0, r, 0, Math.PI * 2);
  } else if (transitionId === 'wipeDots') {
    // ハーフトーン: 格子状の円が、左上→右下の遅延つきで大きくなる
    const cell = Math.max(24, Math.min(drawW, drawH) / 12);
    const cols = Math.max(1, Math.ceil(drawW / cell));
    const rows = Math.max(1, Math.ceil(drawH / cell));
    const maxDelay = 0.5;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const diag = (gx + gy) / Math.max(1, cols + rows - 2);
        const local = Math.max(0, Math.min(1, (prog * (1 + maxDelay) - diag * maxDelay) / 1));
        const r = local * cell * 0.75;
        if (r <= 0.01) continue;
        const cx = -halfW + (gx + 0.5) * (drawW / cols);
        const cy = -halfH + (gy + 0.5) * (drawH / rows);
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
    }
  } else {
    // wipeDiagonal: s = (u + v) が 2p 以下（u,v は 0〜1 正規化）の半平面で
    // 矩形を切る（Sutherland–Hodgman、半平面は凸なので1パス）。左上から右下へ斜めに開く。
    const sOf = (x, y) => (x + halfW) / drawW + (y + halfH) / drawH;
    const limit = 2 * prog;
    let poly = [
      [-halfW, -halfH],
      [halfW, -halfH],
      [halfW, halfH],
      [-halfW, halfH],
    ];
    const out = [];
    for (let j = 0; j < poly.length; j++) {
      const p0 = poly[j];
      const p1 = poly[(j + 1) % poly.length];
      const s0 = sOf(p0[0], p0[1]);
      const s1 = sOf(p1[0], p1[1]);
      const in0 = s0 <= limit;
      const in1 = s1 <= limit;
      if (in0 !== in1) {
        const t = (limit - s0) / (s1 - s0 || 1e-9);
        out.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
      }
      if (in1) out.push(p1);
    }
    poly = out;
    if (poly.length >= 3) {
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let j = 1; j < poly.length; j++) ctx.lineTo(poly[j][0], poly[j][1]);
      ctx.closePath();
    }
  }
  ctx.clip();
}


// ==============================================================================
// v6.0.0: Parent Rig Hierarchy, Asset Swaps, Auto-Blink & Auto-LipSync
// ==============================================================================
export function normalizeAssetSwaps(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => s && typeof s === 'object' && s.assetId && Number.isFinite(Number(s.time)))
    .map((s) => ({
      time: Math.max(0, Number(s.time)),
      assetId: String(s.assetId),
      ...normalizeSwapMorphFields(s), // v8.1.13: morph（秒 / 0=カット）・morphTo（途中で止める）
    }))
    .sort((a, b) => a.time - b.time);
}

export function normalizeAutoBlink(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    return { enabled: false, openId: '', halfId: '', closedId: '', intervalSec: 3.6, jitterSec: 1.4, closeDur: 0.14 };
  }
  return {
    enabled: Boolean(cfg.enabled),
    openId: cfg.openId ? String(cfg.openId) : '',
    halfId: cfg.halfId ? String(cfg.halfId) : '',
    closedId: cfg.closedId ? String(cfg.closedId) : '',
    intervalSec: Math.max(0.8, Math.min(20, Number(cfg.intervalSec ?? 3.6) || 3.6)),
    jitterSec: Math.max(0, Math.min(10, Number(cfg.jitterSec ?? 1.4) || 0)),
    closeDur: Math.max(0.06, Math.min(0.6, Number(cfg.closeDur ?? 0.14) || 0.14)),
  };
}

export function normalizeAutoLipSync(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    return { enabled: false, closedId: '', halfId: '', openId: '', thresholdLow: 0.12, thresholdHigh: 0.34 };
  }
  const low = Math.max(0.01, Math.min(0.85, Number(cfg.thresholdLow ?? 0.12) || 0.12));
  const high = Math.max(low + 0.04, Math.min(0.95, Number(cfg.thresholdHigh ?? 0.34) || 0.34));
  return {
    enabled: Boolean(cfg.enabled),
    closedId: cfg.closedId ? String(cfg.closedId) : '',
    halfId: cfg.halfId ? String(cfg.halfId) : '',
    openId: cfg.openId ? String(cfg.openId) : '',
    thresholdLow: low,
    thresholdHigh: high,
  };
}

function deterministicHash01(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function resolveClipAssetId(clip, currentTime, audioLevel = 0) {
  if (!clip) return '';
  const relT = Math.max(0, currentTime - (clip.startTime || 0));
  const swaps = Array.isArray(clip.assetSwaps) && clip.assetSwaps.length > 0 ? clip.assetSwaps : null;

  let manualAssetId = null;
  if (swaps) {
    for (let i = swaps.length - 1; i >= 0; i--) {
      if (relT >= swaps[i].time - 0.0001) {
        manualAssetId = swaps[i].assetId;
        break;
      }
    }
  }

  // Auto LipSync (audioLevel driven)
  const lip = clip.autoLipSync;
  if (lip && lip.enabled) {
    const lipSet = new Set([lip.closedId, lip.halfId, lip.openId, clip.assetId].filter(Boolean));
    // If manual swap set a special expression outside lipSet, respect manual swap
    if (!manualAssetId || lipSet.has(manualAssetId)) {
      const e = Math.max(0, Math.min(1, Number(audioLevel) || 0));
      const low = Number(lip.thresholdLow ?? 0.12);
      const high = Number(lip.thresholdHigh ?? 0.34);
      if (e >= high && lip.openId) return lip.openId;
      if (e >= low && (lip.halfId || lip.openId)) return lip.halfId || lip.openId;
      if (lip.closedId) return lip.closedId;
    }
  }

  // Auto Blink (deterministic seeded timing so preview and export match 100%)
  const blink = clip.autoBlink;
  if (blink && blink.enabled && blink.closedId) {
    const blinkSet = new Set([blink.openId, blink.halfId, blink.closedId, clip.assetId].filter(Boolean));
    if (!manualAssetId || blinkSet.has(manualAssetId)) {
      const interval = Math.max(0.8, Number(blink.intervalSec ?? 3.6) || 3.6);
      const jitter = Math.max(0, Number(blink.jitterSec ?? 1.4) || 0);
      const closeDur = Math.max(0.06, Number(blink.closeDur ?? 0.14) || 0.14);
      const seedBase = (Number(clip.startTime) || 0) * 13.37 + 1.0;
      const cycleIdx = Math.floor(relT / interval);
      const cycleStart = cycleIdx * interval;
      const offsetFrac = 0.25 + deterministicHash01(seedBase + cycleIdx * 7.13) * 0.55;
      const blinkCenter = cycleStart + Math.min(interval - closeDur, interval * offsetFrac + (deterministicHash01(seedBase + cycleIdx * 3.7) - 0.5) * jitter * 0.35);
      const dist = Math.abs(relT - blinkCenter);
      if (dist <= closeDur * 0.38) {
        return blink.closedId;
      }
      if (dist <= closeDur * 0.72 && blink.halfId) {
        return blink.halfId;
      }
      return blink.openId || manualAssetId || clip.assetId;
    }
  }

  return manualAssetId || clip.assetId;
}



// ------------------------------------------------------------------
// v8.1.13: 差分画像を変形でつなぐ（計算の本体は assetMorph.js）
// ------------------------------------------------------------------
const isMorphableAsset = (a) =>
  Boolean(a && a.canvas && !a.isVideo && !a.isAudio && !a.isText && !a.textStyle && !a.shapeStyle && a.mediaType !== 'video' && a.mediaType !== 'midi');

function morphLayerFor(clip, asset, currentTime) {
  const w = asset.logicalWidth || asset.canvas.width;
  const h = asset.logicalHeight || asset.canvas.height;
  const k = clipFitScale(clip.fitMode, w, h, STAGE_WIDTH, STAGE_HEIGHT);
  const dw = w * k;
  const dh = h * k;
  const ax = Math.max(-50, Math.min(50, Number(clip.anchorX ?? 0) || 0)) / 100;
  const ay = Math.max(-50, Math.min(50, Number(clip.anchorY ?? 0) || 0)) / 100;
  const keys = evaluateClipColorKeys(clip, currentTime);
  return {
    id: asset.id,
    drawable: getClipImageDrawable(asset.canvas, keys, clip), // v8.2.0
    base: asset.canvas,
    geo: { x: -dw / 2 - ax * dw, y: -dh / 2 - ay * dh, w: dw, h: dh },
    dw,
    dh,
  };
}

// クリップの子座標（軸原点）→ 親の座標（親の軸原点）
function clipLocalMatrix(clip, currentTime) {
  const t = evaluateClipTransform(clip, currentTime);
  const r = (t.rotation * Math.PI) / 180;
  const kx = Math.tan((Math.max(-75, Math.min(75, Number(t.skewX) || 0)) * Math.PI) / 180);
  const ky = Math.tan((Math.max(-75, Math.min(75, Number(t.skewY) || 0)) * Math.PI) / 180);
  const sx = t.scale * Math.max(0.1, Math.min(4, Number(t.scaleX ?? 1) || 1)) * (t.flipX ? -1 : 1);
  const sy = t.scale * Math.max(0.1, Math.min(4, Number(t.scaleY ?? 1) || 1)) * (t.flipY ? -1 : 1);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [(c - s * ky) * sx, (s + c * ky) * sx, (c * kx - s) * sy, (s * kx + c) * sy, t.x, t.y];
}
const mulMatrix = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function morphStateAt(clip, currentTime) {
  const t = posterizeClipTime(clip, currentTime);
  const rel = Math.max(0, currentTime - (clip.startTime || 0));
  const st = evaluateSwapMorph(clip, rel);
  if (!st || t === currentTime) return st;
  // コマ落とし中は、動きの始まりより前へは戻さずに量子化した時刻で進める
  return evaluateSwapMorph(clip, Math.max(st.run.start, t - (clip.startTime || 0))) || st;
}

/**
 * このクリップがいま描く絵。null=従来どおり1枚（resolveClipAssetId の結果）。
 * { singleId } … 1枚だけだが、いつもと違う絵（親がまだ前の向きの途中にいる等）
 * { assetA, assetB, m, w, parent } … 2枚の途中
 */
export function resolveClipMorph(clip, clipById, deckMap, currentTime, audioLevel = 0) {
  if (!clip || clip.isRig || clip.textStyle || clip.shapeStyle || !Array.isArray(clip.assetSwaps) || clip.assetSwaps.length === 0) return null;
  // 1) 親（先祖）が絵を変形でつないでいる最中なら、その進み具合に合わせる
  if (clip.parentId && clipById && clip.swapMorph?.follow !== false) {
    let p = clipById.get(clip.parentId);
    for (let hop = 0; p && hop < 12; hop++) {
      if (clipUsesSwapMorph(p)) {
        const st = morphStateAt(p, currentTime);
        if (st) {
          const pStart = p.startTime || 0;
          const pRel = currentTime - pStart;
          const pick = (node) => resolveClipAssetId(clip, Math.max(clip.startTime || 0, pStart + clampToNode(node, pRel)), audioLevel);
          const aId = pick(st.a);
          const bId = pick(st.b);
          if (aId === bId) return { singleId: bId };
          const side = plainSideOf(st.m, st.wNew);
          if (side) return { singleId: side === 'a' ? aId : bId };
          const assetA = deckMap[aId];
          const assetB = deckMap[bId];
          if (!isMorphableAsset(assetA) || !isMorphableAsset(assetB)) return { singleId: st.wNew >= 0.5 ? bId : aId };
          const pA = deckMap[st.a.assetId];
          const pB = deckMap[st.b.assetId];
          let parent = null;
          if (isMorphableAsset(pA) && isMorphableAsset(pB)) {
            let matrix = clipLocalMatrix(clip, currentTime);
            for (let child = clipById.get(clip.parentId); child && child !== p; child = clipById.get(child.parentId)) {
              matrix = mulMatrix(clipLocalMatrix(child, currentTime), matrix);
            }
            parent = {
              layerA: morphLayerFor(p, pA, currentTime),
              layerB: morphLayerFor(p, pB, currentTime),
              m: st.m,
              matrix,
            };
          }
          return { assetA, assetB, m: st.m, w: st.wNew, parent };
        }
      }
      p = p.parentId ? clipById.get(p.parentId) : null;
    }
  }
  // 2) 自分の切替
  if (!clipUsesSwapMorph(clip)) return null;
  const st = morphStateAt(clip, currentTime);
  if (!st) return null;
  if (clip.autoLipSync?.enabled || clip.autoBlink?.enabled) {
    // 自動口パク・自動まばたきが絵を決めている間は、そちらを優先する
    const manual = resolveClipAssetId({ ...clip, autoLipSync: null, autoBlink: null }, currentTime, audioLevel);
    if (resolveClipAssetId(clip, currentTime, audioLevel) !== manual) return null;
  }
  const side = plainSideOf(st.m, st.w);
  if (side) return { singleId: side === 'a' ? st.a.assetId : st.b.assetId };
  const assetA = deckMap[st.a.assetId];
  const assetB = deckMap[st.b.assetId];
  if (!isMorphableAsset(assetA) || !isMorphableAsset(assetB)) return null;
  return { assetA, assetB, m: st.m, w: st.w, parent: null };
}

/**
 * v8.2.0: 染める絵を、手が空いているときに1枚ずつ作っておく（再生中に初めて出た差分画像で
 * 引っかかるのを避ける）。保持の上限に入る分だけ。残りがあれば true。
 */
export function prewarmDyedImages(clips, deckMap) {
  for (const clip of clips || []) {
    if (!clipUsesDye(clip) || clip.isRig || clip.textStyle || clip.shapeStyle) continue;
    const assetIds = [
      clip.assetId,
      ...(Array.isArray(clip.assetSwaps) ? clip.assetSwaps.map((s) => s?.assetId) : []),
      ...flexAltAssetIds(clip), // v8.4.1
      ...[clip.autoBlink, clip.autoLipSync].flatMap((a) => (a?.enabled ? [a.closedId, a.halfId, a.openId] : [])),
    ];
    for (const id of new Set(assetIds)) {
      const asset = deckMap?.[id];
      if (!isMorphableAsset(asset)) continue;
      const state = dyeCacheState(asset.canvas, clip.dye);
      if (state === 'full') return false;
      if (state !== 'room') continue;
      getClipImageDrawable(asset.canvas, evaluateClipColorKeys(clip, clip.startTime || 0), clip);
      return true;
    }
  }
  return false;
}

/**
 * 変形でつなぐ組の対応をあらかじめ計算する（最初の1回の引っかかりを避ける）。
 * budgetMs を超えたら残り件数を返す。0 なら全部済み。
 */
export function prewarmMorphFields(clips, deckMap, budgetMs = 12) {
  const t0 = Date.now();
  let left = 0;
  for (const clip of clips || []) {
    const plan = getMorphPlan(clip);
    if (!plan) continue;
    const pairs = new Set();
    for (const r of plan.runs) {
      const list = r.segs.slice();
      if (r.rest?.a && r.rest.m < 0.999) list.push(r.rest);
      for (const s of list) {
        const key = [s.a.assetId, s.b.assetId].sort().join('|');
        if (pairs.has(key)) continue;
        pairs.add(key);
        const a = deckMap?.[s.a.assetId];
        const b = deckMap?.[s.b.assetId];
        if (a === b || !isMorphableAsset(a) || !isMorphableAsset(b)) continue;
        const la = morphLayerFor(clip, a, clip.startTime || 0);
        const lb = morphLayerFor(clip, b, clip.startTime || 0);
        if (hasMorphField(la, lb)) continue;
        if (Date.now() - t0 >= budgetMs) left++;
        else getMorphField(la, lb);
      }
    }
  }
  return left;
}

export function normalizeAutoEyeSaccade(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    return { enabled: false, rangeX: 12, rangeY: 6, intervalSec: 2.8 };
  }
  return {
    enabled: Boolean(cfg.enabled),
    rangeX: Math.max(2, Math.min(48, Number(cfg.rangeX ?? 12) || 12)),
    rangeY: Math.max(1, Math.min(36, Number(cfg.rangeY ?? 6) || 6)),
    intervalSec: Math.max(0.8, Math.min(12, Number(cfg.intervalSec ?? 2.8) || 2.8)),
  };
}

function evaluateEyeSaccadeOffset(clip, currentTime, fastMode = false) {
  if (fastMode || !clip?.autoEyeSaccade?.enabled) return { dx: 0, dy: 0 };
  const cfg = normalizeAutoEyeSaccade(clip.autoEyeSaccade);
  const relT = Math.max(0, currentTime - (Number(clip.startTime) || 0));
  const interval = cfg.intervalSec;
  const idx = Math.floor(relT / interval);
  const localT = relT - idx * interval;
  const seedBase = (Number(clip.startTime) || 0) * 19.1 + 7.3;

  const targetAt = (k) => {
    const rCenter = deterministicHash01(seedBase + k * 5.31);
    // ~40% of the time look straight ahead (camera eye contact)
    if (rCenter < 0.4) return { x: 0, y: 0 };
    const rx = (deterministicHash01(seedBase + k * 11.73) * 2 - 1) * cfg.rangeX;
    const ry = (deterministicHash01(seedBase + k * 17.41) * 2 - 1) * cfg.rangeY;
    return { x: rx, y: ry };
  };

  const prev = targetAt(Math.max(0, idx - 1));
  const cur = targetAt(idx);
  const moveDur = Math.min(0.18, interval * 0.25);
  const rawP = moveDur > 0 ? Math.max(0, Math.min(1, localT / moveDur)) : 1;
  const p = 1 - Math.pow(1 - rawP, 3); // easeOutCubic saccade snap
  return {
    dx: prev.x + (cur.x - prev.x) * p,
    dy: prev.y + (cur.y - prev.y) * p,
  };
}

export function normalizeSpringFollow(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    return { enabled: false, intensity: 1.0, lagSec: 0.09, maxDeg: 18 };
  }
  return {
    enabled: Boolean(cfg.enabled),
    intensity: Math.max(0.1, Math.min(3.0, Number(cfg.intensity ?? 1.0) || 1.0)),
    lagSec: Math.max(0.03, Math.min(0.3, Number(cfg.lagSec ?? 0.09) || 0.09)),
    maxDeg: Math.max(2, Math.min(45, Number(cfg.maxDeg ?? 18) || 18)),
  };
}

function evaluateSpringOffset(clip, clipById, currentTime, audioLevel = 0, fastMode = false) {
  if (fastMode || !clip?.springFollow?.enabled || !clip?.parentId || !clipById) {
    return { dRotRad: 0, dY: 0 };
  }
  const pClip = clipById.get(clip.parentId);
  if (!pClip) return { dRotRad: 0, dY: 0 };

  const cfg = normalizeSpringFollow(clip.springFollow);
  const dt = cfg.lagSec;
  const tNow = evaluateClipTransform(pClip, currentTime);
  const tPrev1 = evaluateClipTransform(pClip, Math.max(0, currentTime - dt));
  const tPrev2 = evaluateClipTransform(pClip, Math.max(0, currentTime - dt * 2.1));

  const vx = (tNow.x - tPrev1.x) * 0.72 + (tPrev1.x - tPrev2.x) * 0.28;
  const vy = (tNow.y - tPrev1.y) * 0.72 + (tPrev1.y - tPrev2.y) * 0.28;
  const vRot = (tNow.rotation - tPrev1.rotation) * 0.72 + (tPrev1.rotation - tPrev2.rotation) * 0.28;

  const beatSway = Math.sin(currentTime * 5.2 + (Number(clip.x) || 0) * 0.03) * Math.min(1, audioLevel) * 2.4;

  const rawDeg = (-vx * 0.45 - vRot * 0.85 + beatSway) * cfg.intensity;
  const clampedDeg = Math.max(-cfg.maxDeg, Math.min(cfg.maxDeg, rawDeg));
  const dY = Math.max(-24, Math.min(24, -vy * 0.22 * cfg.intensity));

  return {
    dRotRad: (clampedDeg * Math.PI) / 180,
    dY,
  };
}

// ------------------------------------------------------------------
// v8.4.0: しなるボーン（計算の本体は flexBone.js）
// ------------------------------------------------------------------
// クリップの世界行列（軸原点 → ステージ中央原点）。先の遅れの計算用なので、
// 時刻だけで決まる動き（位置・KF と親子）だけを見る。音量で動く分は含めない。
function clipWorldMatrixAt(clip, clipById, time) {
  let m = clipLocalMatrix(clip, time);
  const seen = new Set([clip.id]);
  let p = clip.parentId && clipById ? clipById.get(clip.parentId) : null;
  for (let hop = 0; p && hop < 12 && !seen.has(p.id); hop++) {
    seen.add(p.id);
    m = mulMatrix(clipLocalMatrix(p, time), m);
    p = p.parentId ? clipById.get(p.parentId) : null;
  }
  return m;
}

function clipImageGeo(clip, asset) {
  const w = asset.logicalWidth || asset.canvas.width;
  const h = asset.logicalHeight || asset.canvas.height;
  const k = clipFitScale(clip.fitMode, w, h, STAGE_WIDTH, STAGE_HEIGHT);
  const ax = Math.max(-50, Math.min(50, Number(clip.anchorX ?? 0) || 0)) / 100;
  const ay = Math.max(-50, Math.min(50, Number(clip.anchorY ?? 0) || 0)) / 100;
  return { x: -(w * k) / 2 - ax * w * k, y: -(h * k) / 2 - ay * h * k, w: w * k, h: h * k };
}

/**
 * この時刻の曲がり: { view, base: { rig, bends, asset } }。使っていないクリップは null。
 * geo を省くとその素材の範囲。deckMap を渡すと、曲がりに合わせて出す別の絵（flexBone.alt）も選ぶ。
 */
export function evaluateClipFlex(clip, clipById, asset, currentTime, geo = null, deckMap = null) {
  if (!clipUsesFlexBone(clip) || !isMorphableAsset(asset)) return null;
  const g = geo || clipImageGeo(clip, asset);
  const cfg = getFlexConfig(clip);
  const memo = frameTransformCache && currentTime === frameTransformCache.time ? frameTransformCache.flex : null;
  let shape = memo?.get(clip);
  if (!shape || shape.w !== g.w || shape.h !== g.h) {
    const start = Number(clip.startTime) || 0;
    shape = evaluateFlexAngles(
      cfg,
      posterizeClipTime(clip, currentTime) - start,
      (rel) => clipWorldMatrixAt(clip, clipById, start + rel),
      flexPointsToGeo(cfg.points, g),
      applyEasing
    );
    shape.w = g.w;
    shape.h = g.h;
    if (memo) memo.set(clip, shape);
  }
  const rig = getFlexRig(asset.canvas, g, cfg.points);
  const base = { rig, bends: shape.bends, asset };
  // 別の絵は、元の絵と同じ倍率（素材 1px が同じ大きさ）で、回転軸どうしを重ねて出す
  const unit = g.w / (asset.logicalWidth || asset.canvas.width);
  const view = buildFlexView(cfg, shape.bends, shape.stretch, { rig, asset }, (alt) => {
    const other = deckMap?.[alt.assetId];
    if (!isMorphableAsset(other)) return null;
    const ag = flexAltGeo(alt, other.logicalWidth || other.canvas.width, other.logicalHeight || other.canvas.height, unit);
    return { rig: getFlexRig(other.canvas, ag, alt.points), asset: other };
  });
  return { view, base };
}

/** その時刻の「先の遅れ」（度・骨ごと）。分割・切り出しで続きを引き継ぐために使う。 */
export function evaluateClipFlexLag(clip, clipById, relT, asset = null) {
  const cfg = getFlexConfig(clip);
  if (!cfg) return null;
  const start = Number(clip.startTime) || 0;
  // 素材が手元に無いときは正方形とみなす（位置の遅れの向きが少し変わるだけ）
  const geo = asset?.canvas ? clipImageGeo(clip, asset) : { x: -256, y: -256, w: 512, h: 512 };
  return flexLagAt(cfg, relT, (rel) => clipWorldMatrixAt(clip, clipById, start + rel), flexPointsToGeo(cfg.points, geo), applyEasing);
}

function evaluateParentChain(clip, clipById, currentTime, audioLevel = 0, fastMode = false, deckMap = null) {
  if (!clip?.parentId || !clipById) return [];
  const chain = [];
  const visited = new Set([clip.id]);
  let curParentId = clip.parentId;
  let child = clip;
  while (curParentId && !visited.has(curParentId) && chain.length < 24 && visited.size <= 12) {
    const pClip = clipById.get(curParentId);
    if (!pClip) break;
    visited.add(pClip.id);
    // v8.4.0: 親の絵がしなるボーンで曲がっていれば、付いている場所ごと動く
    const pFlex = deckMap && clipUsesFlexBone(pClip) ? evaluateClipFlex(pClip, clipById, deckMap[pClip.assetId], currentTime, null, deckMap) : null;
    if (pFlex) {
      const ct = evaluateClipTransform(child, currentTime);
      const q = flexViewPoint(pFlex.view, pFlex.base, ct.x, ct.y);
      const co = Math.cos(q.rot);
      const si = Math.sin(q.rot);
      chain.unshift({
        flex: true,
        x: q.x - (ct.x * co - ct.y * si),
        y: q.y - (ct.x * si + ct.y * co),
        scale: 1,
        scaleX: 1,
        scaleY: 1,
        rotation: q.rot,
        skewX: 0,
        skewY: 0,
        flipX: false,
        flipY: false,
        opacity: 1,
      });
    }
    child = pClip;
    const pt = evaluateClipTransform(pClip, currentTime);
    const pReactZoom = fastMode ? 0 : Number(pClip.audioReactive?.zoom || 0);
    const pReactShake = fastMode ? 0 : Number(pClip.audioReactive?.shake || 0);
    const energy = fastMode ? 0 : Math.max(0, Math.min(1, audioLevel));
    let px = pt.x;
    let py = pt.y;
    let psc = pt.scale * (1 + pReactZoom * energy * 0.35);
    let prot = (pt.rotation * Math.PI) / 180;
    if (pReactShake > 0.005 && energy > 0.05) {
      const amp = pReactShake * energy * 34;
      const step = Math.floor(currentTime * 30);
      px += Math.sin(step * 17.31 + pClip.startTime * 5.1) * amp;
      py += Math.cos(step * 23.77 + pClip.startTime * 3.7) * amp * 0.85;
      prot += Math.sin(step * 17.31 + pClip.startTime * 5.1) * pReactShake * energy * 0.06;
    }
    chain.unshift({
      x: px,
      y: py,
      scale: psc,
      scaleX: Math.max(0.1, Math.min(4.0, Number(pt.scaleX ?? 1) || 1)),
      scaleY: Math.max(0.1, Math.min(4.0, Number(pt.scaleY ?? 1) || 1)),
      rotation: prot,
      skewX: Math.max(-75, Math.min(75, Number(pt.skewX) || 0)),
      skewY: Math.max(-75, Math.min(75, Number(pt.skewY) || 0)),
      flipX: Boolean(pt.flipX),
      flipY: Boolean(pt.flipY),
      opacity: Math.max(0, Math.min(1, pt.opacity)),
    });
    curParentId = pClip.parentId;
  }
  return chain;
}

// ==============================================================================
// v6.15.0: Pseudo Light Shadow (rigLight on root rig / castShadow on parts)
// ==============================================================================
export function normalizeRigLight(cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const ang = Number(c.angle ?? 315);
  const color = typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : '#1a1030';
  const blendMode = c.blendMode === 'multiply' ? 'multiply' : 'normal';
  return {
    enabled: Boolean(c.enabled),
    angle: ((Number.isFinite(ang) ? ang : 315) % 360 + 360) % 360,
    distance: Math.max(0, Math.min(120, Number(c.distance ?? 14) || 0)),
    opacity: Math.max(0, Math.min(1, Number(c.opacity ?? 0.35))),
    blur: Math.max(0, Math.min(40, Number(c.blur ?? 6) || 0)),
    color,
    blendMode,
  };
}

const shadowLayerPool = new Map();
function makeLayerCanvas(w, h) {
  const c = createScratchCanvas();
  c.width = w;
  c.height = h;
  return c;
}
// v6.18.30（実験）: globalThis.__VST_SHADOW_CPU が真のとき、影の作業キャンバスを
// willReadFrequently（CPU 描画）で作る。iPhone の Safari では、影の細かい描画命令のたびに
// GPU の処理単位が切り替わる負担が大きい可能性があり、CPU 描画の方が速いかをベンチマークで確かめるため
function shadowCtxOpts() {
  return shadowCanvasCpu(createScratchCanvas) ? { willReadFrequently: true } : undefined;
}
function getShadowLayerSet(w, h) {
  const key = `${w}x${h}${shadowCanvasCpu(createScratchCanvas) ? '|cpu' : ''}`;
  let set = shadowLayerPool.get(key);
  if (set) {
    // v6.17.2: 最近使ったサイズを末尾へ（プレビューの解像度が変わっても古いサイズを溜め込まない）
    shadowLayerPool.delete(key);
    shadowLayerPool.set(key, set);
  } else {
    while (shadowLayerPool.size >= 4) shadowLayerPool.delete(shadowLayerPool.keys().next().value);
    const layer = makeLayerCanvas(w, h);
    const part = makeLayerCanvas(w, h);
    const tint = makeLayerCanvas(w, h);
    const blurBuf = makeLayerCanvas(w, h);
    const shadowBuf = makeLayerCanvas(w, h);
    const blendBuf = makeLayerCanvas(w, h);
    const recvMask = makeLayerCanvas(w, h);
    set = {
      w,
      h,
      layer,
      part,
      tint,
      blurBuf,
      shadowBuf,
      blendBuf,
      recvMask,
      layerCtx: layer.getContext('2d', shadowCtxOpts()),
      partCtx: part.getContext('2d', shadowCtxOpts()),
      tintCtx: tint.getContext('2d', shadowCtxOpts()),
      blurBufCtx: blurBuf.getContext('2d', shadowCtxOpts()),
      shadowBufCtx: shadowBuf.getContext('2d', shadowCtxOpts()),
      blendBufCtx: blendBuf.getContext('2d', shadowCtxOpts()),
      recvMaskCtx: recvMask.getContext('2d', shadowCtxOpts()),
      groupMasks: new Map(),
      // v6.17.1: 各キャンバスの「中身があるかもしれない範囲」（null=空）。初回は全面扱い
      dirty: {
        layer: { x: 0, y: 0, w, h },
        part: { x: 0, y: 0, w, h },
        tint: { x: 0, y: 0, w, h },
        blurBuf: { x: 0, y: 0, w, h },
        shadowBuf: { x: 0, y: 0, w, h },
        blendBuf: { x: 0, y: 0, w, h },
        recvMask: { x: 0, y: 0, w, h },
      },
    };
    shadowLayerPool.set(key, set);
  }
  return set;
}
/** v6.18.35: 影の作業キャンバスの使用状況（デバッグ用） */
export function getShadowPoolStats() {
  let canvases = 0;
  let px = 0;
  for (const set of shadowLayerPool.values()) {
    const n = 7 + set.groupMasks.size;
    canvases += n;
    px += n * set.w * set.h;
  }
  return { sets: shadowLayerPool.size, canvases, megaPixels: px / 1e6, sizes: [...shadowLayerPool.keys()] };
}
function getShadowGroupMask(set, groupName) {
  let entry = set.groupMasks.get(groupName);
  if (!entry) {
    const canvas = makeLayerCanvas(set.w, set.h);
    entry = { canvas, ctx: canvas.getContext('2d', shadowCtxOpts()), dirty: { x: 0, y: 0, w: set.w, h: set.h } };
    set.groupMasks.set(groupName, entry);
  }
  return entry;
}
function prepareShadowCanvas(c, w, h, baseT) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.filter = 'none';
  c.clearRect(0, 0, w, h);
  c.setTransform(baseT || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
}

// v6.17.1: 擬似ライト影の軽量化（見た目は従来と同一）
// 影用レイヤーの各処理を「キャンバス全面」ではなく「そのパーツが描かれた範囲（デバイスpx矩形）」に限定する。
// 各キャンバスは「中身があるかもしれない範囲（dirty）」を覚えておき、クリアもその範囲だけ行う。
// 範囲外は必ず透明なので、全面で処理した場合と結果は一致する。
function srRect(x0, y0, x1, y1, w, h) {
  const x = Math.max(0, Math.floor(x0));
  const y = Math.max(0, Math.floor(y0));
  const r = Math.min(w, Math.ceil(x1));
  const b = Math.min(h, Math.ceil(y1));
  if (r <= x || b <= y) return null;
  return { x, y, w: r - x, h: b - y };
}
function srUnion(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
function srExpand(r, padX, padY, w, h) {
  if (!r) return null;
  return srRect(r.x - padX, r.y - padY, r.x + r.w + padX, r.y + r.h + padY, w, h);
}
function srShift(r, dx, dy, w, h) {
  if (!r) return null;
  return srRect(r.x + dx, r.y + dy, r.x + r.w + dx, r.y + r.h + dy, w, h);
}
function srResetCtx(c) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.filter = 'none';
}
// dirty範囲だけを透明にしてから、描画用の座標系（baseT）に戻す
function srClear(set, name, c, baseT) {
  srResetCtx(c);
  const d = set.dirty[name];
  if (d) c.clearRect(d.x, d.y, d.w, d.h);
  set.dirty[name] = null;
  if (baseT !== undefined) c.setTransform(baseT || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
}
function srDraw(c, src, r, dx = 0, dy = 0) {
  if (!r) return;
  c.drawImage(src, r.x, r.y, r.w, r.h, r.x + dx, r.y + dy, r.w, r.h);
}
// v6.18.23: 影のぼかし描画。ctx.filter の blur が効くブラウザは従来どおり（結果も従来と同一）。
// 効かないブラウザ（iPhone / iPad の Safari）では同じガウスぼかしをキャンバス2Dの重ね描きで作ってから描く（v6.18.28〜。v6.18.23〜27 は WebGL）。
// 以前の Safari は filter が無視され、影がぼけずにくっきり出ていた（PCで書き出した動画と見た目が違った）。
function blurShadowDraw(c, src, r, dx, dy, blurPx) {
  if (!r) return;
  if (!(blurPx > 0)) {
    c.filter = 'none';
    srDraw(c, src, r, dx, dy);
    return;
  }
  // 検証用：globalThis.__VST_FORCE_BLUR = 'canvas2d' | 'webgl' でネイティブ以外の経路を強制
  const forced = globalThis.__VST_FORCE_BLUR || (globalThis.__VST_FORCE_GL_BLUR ? 'webgl' : '');
  if (!forced && canvasBlurFilterSupported(createScratchCanvas)) {
    const pb0 = renderProfile.on ? profNow() : 0;
    c.filter = `blur(${blurPx.toFixed(2)}px)`;
    srDraw(c, src, r, dx, dy);
    c.filter = 'none';
    if (renderProfile.on) renderProfile.ms.blur += profNow() - pb0;
    return;
  }
  c.filter = 'none';
  const pb0 = renderProfile.on ? profNow() : 0;
  // v6.18.28: 既定はキャンバス2Dだけのぼかし（WebGL はキャンバスとの受け渡しで描画の完了待ちが起き、
  // iPhone で影1つ約11msかかっていた）
  const out = forced === 'webgl' ? glBlurRegion(src, r, blurPx) : canvasBlurRegion(src, r, blurPx);
  if (renderProfile.on) renderProfile.ms.blur += profNow() - pb0;
  if (!out) {
    srDraw(c, src, r, dx, dy);
    return;
  }
  c.drawImage(out.canvas, out.sx, out.sy, out.sw, out.sh, r.x + dx - out.pad, r.y + dy - out.pad, out.sw * out.scale, out.sh * out.scale);
}
// ==============================================================================
// v8.1.3: クリップのピクセル処理フィルター（ctx.filter に頼らない経路）
// ==============================================================================
// iPhone Safari は ctx.filter の blur を無視するため、ぼかしを含む色調系
// フィルターをクリップ描画サイズのオフスクリーンで処理する。プレビューも
// 書き出しも同じ renderStageFrame を通るため、両経路で同じ絵になる。
// 処理順は「pixelate → blur → 色調 (grayscale/sepia/invert/temperature) →
// posterize → grain → vignette → glow (スクリーン合成で下に敷く)」で固定。
// grain はフレーム番号をシードにした決定的ノイズなので、プレビューと
// 書き出しで同じフレームは同じノイズになる。

/**
 * 色調系のピクセル演算（純関数・テスト可能）。data は RGBA の
 * Uint8ClampedArray をインプレースで書き換える。アルファは変更しない
 * （vignette は呼び出し側でグラデーション合成として別途処理する）。
 */
export function applyClipColorPixelOps(data, f, frameIndex = 0) {
  const gray = Math.max(0, Math.min(100, Number(f?.grayscale ?? 0) || 0)) / 100;
  const sepia = Math.max(0, Math.min(100, Number(f?.sepia ?? 0) || 0)) / 100;
  const invert = Math.max(0, Math.min(100, Number(f?.invert ?? 0) || 0)) / 100;
  const temp = Math.max(-100, Math.min(100, Number(f?.temperature ?? 0) || 0));
  const posterizeRaw = Math.round(Number(f?.posterize ?? 0) || 0);
  const levels = posterizeRaw >= 2 ? Math.min(16, posterizeRaw) : 0;
  const grain = Math.max(0, Math.min(100, Number(f?.grain ?? 0) || 0));
  if (gray <= 0 && sepia <= 0 && invert <= 0 && temp === 0 && levels === 0 && grain <= 0) return;
  const tempR = temp * 0.28;
  const tempG = temp * 0.06;
  const tempB = -temp * 0.28;
  const step = levels > 0 ? 255 / (levels - 1) : 0;
  const grainAmp = grain * 1.27; // 100% で ±63.5
  let seed = (Math.floor(Math.abs(frameIndex) || 0) * 2654435761) >>> 0;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    if (gray > 0) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r += (lum - r) * gray;
      g += (lum - g) * gray;
      b += (lum - b) * gray;
    }
    if (sepia > 0) {
      const sr = 0.393 * r + 0.769 * g + 0.189 * b;
      const sg = 0.349 * r + 0.686 * g + 0.168 * b;
      const sb = 0.272 * r + 0.534 * g + 0.131 * b;
      r += (sr - r) * sepia;
      g += (sg - g) * sepia;
      b += (sb - b) * sepia;
    }
    if (invert > 0) {
      r += (255 - r - r) * invert;
      g += (255 - g - g) * invert;
      b += (255 - b - b) * invert;
    }
    if (temp !== 0) {
      r += tempR;
      g += tempG;
      b += tempB;
    }
    if (levels > 0) {
      r = Math.round(r / step) * step;
      g = Math.round(g / step) * step;
      b = Math.round(b / step) * step;
    }
    if (grainAmp > 0) {
      // xorshift32: 画素位置とフレーム番号から決定的に決まるノイズ
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      seed >>>= 0;
      const n = (seed / 4294967296 - 0.5) * 2 * grainAmp;
      r += n;
      g += n;
      b += n;
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

// 役割ごとの専用スクラッチ（処理は同期的なので使い回しで安全。
// 内容描画用・作業用・補助用・ぼかし出力用を分けて競合を避ける）
const fxScratchStore = { content: null, work: null, aux: null, blur: null, effectContent: null };
function getFxScratch(role, w, h) {
  let c = fxScratchStore[role];
  if (!c) {
    c = createScratchCanvas();
    fxScratchStore[role] = c;
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  return c;
}

function resetFxCtx(x, w, h) {
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'source-over';
  x.globalAlpha = 1;
  x.filter = 'none';
  x.clearRect(0, 0, w, h);
}

/**
 * キャンバス全体を σ=blurPx でぼかした新しいキャンバス（同寸）を返す。
 * ぼかし基盤は影と同じ選択（ネイティブ filter が効く環境ではそれを使い、
 * 効かない環境では canvasBlurRegion。__VST_FORCE_BLUR='webgl' で GL）。
 * 失敗したら元キャンバスをそのまま返す。
 */
export function blurCanvasCopy(src, blurPx) {
  const w = src.width;
  const h = src.height;
  if (!w || !h || !(blurPx > 0)) return src;
  const forced = globalThis.__VST_FORCE_BLUR || (globalThis.__VST_FORCE_GL_BLUR ? 'webgl' : '');
  const out = getFxScratch('blur', w, h);
  const octx = out.getContext('2d');
  resetFxCtx(octx, w, h);
  if (!forced && canvasBlurFilterSupported(createScratchCanvas)) {
    octx.filter = `blur(${blurPx.toFixed(2)}px)`;
    octx.drawImage(src, 0, 0);
    octx.filter = 'none';
    return out;
  }
  const blurred = forced === 'webgl'
    ? glBlurRegion(src, { x: 0, y: 0, w, h }, blurPx)
    : canvasBlurRegion(src, { x: 0, y: 0, w, h }, blurPx);
  if (!blurred) {
    octx.drawImage(src, 0, 0);
    return out;
  }
  octx.drawImage(
    blurred.canvas,
    blurred.sx,
    blurred.sy,
    blurred.sw,
    blurred.sh,
    -blurred.pad,
    -blurred.pad,
    blurred.sw * blurred.scale,
    blurred.sh * blurred.scale
  );
  return out;
}

/**
 * クリップ内容（srcCanvas）にピクセル処理フィルターを適用し、
 * { canvas, pad, glowCanvas } を返す。canvas は内容の四方に pad だけ
 * 余白を持ち、内容は (pad, pad) から始まる。呼び出し側は
 * drawImage(canvas, -w/2 - pad, -h/2 - pad) で元の位置に戻せる。
 * glowCanvas は glow 用のぼかしコピー（同寸・screen 合成で下に敷く）。
 */
export function renderClipFxCanvas(srcCanvas, f, frameIndex = 0) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const blurPx = Math.max(0, Number(f?.blur ?? 0) || 0);
  const glow = Math.max(0, Math.min(100, Number(f?.glow ?? 0) || 0));
  const glowRadius = glow > 0 ? 4 + glow * 0.16 : 0;
  const pad = Math.ceil(Math.max(blurPx, glowRadius) * 3) + 2;
  const cw = w + pad * 2;
  const ch = h + pad * 2;
  let work = getFxScratch('work', cw, ch);
  let wctx = work.getContext('2d');
  resetFxCtx(wctx, cw, ch);
  wctx.drawImage(srcCanvas, pad, pad);

  // 1. pixelate: 縮小→拡大（スムージングなし）でブロック化する
  const block = Math.max(0, Math.min(40, Number(f?.pixelate ?? 0) || 0));
  if (block > 1) {
    const small = getFxScratch('aux', Math.max(1, Math.round(cw / block)), Math.max(1, Math.round(ch / block)));
    const sctx = small.getContext('2d');
    resetFxCtx(sctx, small.width, small.height);
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(work, 0, 0, small.width, small.height);
    resetFxCtx(wctx, cw, ch);
    wctx.imageSmoothingEnabled = false;
    wctx.drawImage(small, 0, 0, small.width, small.height, 0, 0, cw, ch);
    wctx.imageSmoothingEnabled = true;
  }

  // 2. blur: ぼかし基盤で同寸コピーに差し替える
  if (blurPx > 0.05) {
    const blurred = blurCanvasCopy(work, blurPx);
    if (blurred !== work) {
      // blurCanvasCopy の出力（blur 専用スクラッチ）を作業用へ戻す
      resetFxCtx(wctx, cw, ch);
      wctx.drawImage(blurred, 0, 0);
    }
  }

  // 3〜6. 色調・階調・グレイン（ピクセル演算）と vignette（合成）
  const vignette = Math.max(0, Math.min(100, Number(f?.vignette ?? 0) || 0));
  const needsPixelOps =
    (Number(f?.grayscale ?? 0) || 0) > 0 ||
    (Number(f?.sepia ?? 0) || 0) > 0 ||
    (Number(f?.invert ?? 0) || 0) > 0 ||
    (Number(f?.temperature ?? 0) || 0) !== 0 ||
    (Number(f?.posterize ?? 0) || 0) >= 2 ||
    (Number(f?.grain ?? 0) || 0) > 0;
  if (needsPixelOps || vignette > 0) {
    try {
      const img = wctx.getImageData(0, 0, cw, ch);
      if (needsPixelOps) applyClipColorPixelOps(img.data, f, frameIndex);
      wctx.putImageData(img, 0, 0);
    } catch (_) {
      // getImageData が使えない環境では色調系だけ諦める（ぼかし等は効く）
    }
    if (vignette > 0) {
      const cx = cw / 2;
      const cy = ch / 2;
      const r0 = Math.min(cw, ch) * 0.36;
      const r1 = Math.hypot(cw, ch) / 2;
      const grad = wctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${((vignette / 100) * 0.85).toFixed(3)})`);
      wctx.save();
      wctx.globalCompositeOperation = 'source-atop';
      wctx.fillStyle = grad;
      wctx.fillRect(0, 0, cw, ch);
      wctx.restore();
    }
  }

  // glow: 処理後の内容をぼかしたコピーを下敷きにする（screen 合成は呼び出し側）
  let glowCanvas = null;
  if (glow > 0) {
    glowCanvas = blurCanvasCopy(work, glowRadius);
  }
  return { canvas: work, pad, glowCanvas, glowStrength: glow / 100 };
}


// ==============================================================================
// v8.1.7: エフェクトセットのラスター（画像・動画）チェーン。
// セットがあるクリップだけがこの経路を通り、列の順に現在の絵へ適用する。
// セットが無いクリップは従来の固定フィルター経路のまま（絵も保存も不変）。
// 結果は素材キャンバス×チェーン×描画サイズでキャッシュし、静止画と
// 抽出済み動画コマではフレーム毎コストを drawImage 1回に固定する。
// ==============================================================================
const rasterEffectCache = new WeakMap();
// 全体上限を素材横断で効かせるための LRU キュー（byKey Map への参照だけを持ち、
// 素材キャンバス自体は保持しない。件数・ピクセル上限で必ず間引かれる）。
const rasterEffectCacheQueue = [];
let rasterEffectCacheEntries = 0;
let rasterEffectCachePixels = 0;
const RASTER_EFFECT_CACHE_MAX_ENTRIES = 96;
const RASTER_EFFECT_CACHE_MAX_PIXELS = 24 * 1024 * 1024;

export function getRasterEffectCacheStats() {
  return { entries: rasterEffectCacheEntries, pixels: rasterEffectCachePixels };
}

function makeRasterCanvas(w, h) {
  const c = createScratchCanvas();
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function parseRasterEffectColor(value) {
  const raw = String(value || '').trim();
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(raw);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) return [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16)).concat(1);
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const fn = /^rgba?\(\s*([0-9.]+%?)\s*,\s*([0-9.]+%?)\s*,\s*([0-9.]+%?)\s*(?:,\s*([0-9.]+%?)\s*)?\)$/.exec(raw);
  if (fn) {
    const chan = (v) => (v.endsWith('%') ? (parseFloat(v) / 100) * 255 : parseFloat(v));
    const a = fn[4] === undefined ? 1 : fn[4].endsWith('%') ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
    return [chan(fn[1]), chan(fn[2]), chan(fn[3]), Math.max(0, Math.min(1, a))];
  }
  if (raw === 'transparent') return [0, 0, 0, 0];
  try {
    const c = makeRasterCanvas(1, 1);
    const x = c.getContext('2d');
    x.fillStyle = raw || '#000000';
    x.fillRect(0, 0, 1, 1);
    const d = x.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  } catch (_) {
    return [0, 0, 0, 1];
  }
}

function expandRasterState(state, left, top, right = left, bottom = top) {
  const l = Math.max(0, Math.ceil(left));
  const t = Math.max(0, Math.ceil(top));
  const r = Math.max(0, Math.ceil(right));
  const b = Math.max(0, Math.ceil(bottom));
  if (l === 0 && t === 0 && r === 0 && b === 0) return state;
  const canvas = makeRasterCanvas(state.canvas.width + l + r, state.canvas.height + t + b);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(state.canvas, l, t);
  return { canvas, padX: state.padX + l, padY: state.padY + t };
}

function applyRasterFilterEffect(state, filter, frameIndex) {
  const fx = renderClipFxCanvas(state.canvas, filter, frameIndex);
  const canvas = makeRasterCanvas(fx.canvas.width, fx.canvas.height);
  const ctx = canvas.getContext('2d');
  if (fx.glowCanvas && fx.glowStrength > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(1, fx.glowStrength);
    ctx.drawImage(fx.glowCanvas, 0, 0);
    ctx.restore();
  }
  ctx.drawImage(fx.canvas, 0, 0);
  return { canvas, padX: state.padX + fx.pad, padY: state.padY + fx.pad };
}

function applyRasterHalftone(state, scale) {
  const canvas = makeRasterCanvas(state.canvas.width, state.canvas.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(state.canvas, 0, 0);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = img.data;
  const pitch = Math.max(3, Math.min(40, Number(scale) || 8));
  const dotRadius = pitch * 0.34;
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  for (let y = 0; y < canvas.height; y++) {
    const gy = (((y - cy) % pitch) + pitch) % pitch - pitch / 2;
    for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      if (data[i + 3] === 0) continue;
      const gx = (((x - cx) % pitch) + pitch) % pitch - pitch / 2;
      const dot = Math.max(0, Math.min(1, dotRadius - Math.sqrt(gx * gx + gy * gy) + 0.5));
      const factor = 1 - 0.48 * dot;
      data[i] *= factor;
      data[i + 1] *= factor;
      data[i + 2] *= factor;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas, padX: state.padX, padY: state.padY };
}

function applyRasterSilhouette(state, fx) {
  const canvas = makeRasterCanvas(state.canvas.width, state.canvas.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(state.canvas, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = Math.max(0, Math.min(1, (Number(fx.strength) || 0) / 100));
  ctx.fillStyle = fx.color || '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  return { canvas, padX: state.padX, padY: state.padY };
}

function applyRasterOutline(state, width, color) {
  const w = Math.max(0, Math.min(48, Number(width) || 0));
  if (!(w > 0)) return state;
  const expanded = expandRasterState(state, Math.ceil(w) + 2, Math.ceil(w) + 2);
  const { canvas } = expanded;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const alpha = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
  const sdf = computeGlyphSignedDistance(alpha, canvas.width, canvas.height);
  const rgba = parseRasterEffectColor(color);
  const out = ctx.createImageData(canvas.width, canvas.height);
  const px = out.data;
  for (let i = 0; i < alpha.length; i++) {
    const layerA = Math.max(0, Math.min(1, w - sdf[i] + 0.5)) * rgba[3];
    const srcA = img.data[i * 4 + 3] / 255;
    const outA = srcA + layerA * (1 - srcA);
    if (outA <= 0) continue;
    const o = i * 4;
    px[o] = (img.data[o] * srcA + rgba[0] * layerA * (1 - srcA)) / outA;
    px[o + 1] = (img.data[o + 1] * srcA + rgba[1] * layerA * (1 - srcA)) / outA;
    px[o + 2] = (img.data[o + 2] * srcA + rgba[2] * layerA * (1 - srcA)) / outA;
    px[o + 3] = outA * 255;
  }
  ctx.putImageData(out, 0, 0);
  return expanded;
}

function applyRasterShadow(state, fx) {
  const dx = Math.max(-256, Math.min(256, Number(fx.dx) || 0));
  const dy = Math.max(-256, Math.min(256, Number(fx.dy) || 0));
  if (dx === 0 && dy === 0) return state;
  const expanded = expandRasterState(
    state,
    Math.max(0, -dx) + 2,
    Math.max(0, -dy) + 2,
    Math.max(0, dx) + 2,
    Math.max(0, dy) + 2
  );
  const src = state.canvas;
  const sil = makeRasterCanvas(src.width, src.height);
  const silCtx = sil.getContext('2d');
  silCtx.drawImage(src, 0, 0);
  silCtx.save();
  silCtx.globalCompositeOperation = 'source-in';
  silCtx.fillStyle = fx.color || 'rgba(0,0,0,0.55)';
  silCtx.fillRect(0, 0, sil.width, sil.height);
  silCtx.restore();
  const canvas = makeRasterCanvas(expanded.canvas.width, expanded.canvas.height);
  const ctx = canvas.getContext('2d');
  const originX = expanded.padX - state.padX;
  const originY = expanded.padY - state.padY;
  ctx.drawImage(sil, originX + dx, originY + dy);
  ctx.drawImage(src, originX, originY);
  return { canvas, padX: expanded.padX, padY: expanded.padY };
}

function applyRasterWave(state, fx, elapsed) {
  const amplitude = Math.max(0, Math.min(80, Number(fx.amplitude) || 0));
  if (!(amplitude > 0)) return state;
  const expanded = expandRasterState(state, Math.ceil(amplitude) + 2, 0);
  const canvas = makeRasterCanvas(expanded.canvas.width, expanded.canvas.height);
  const ctx = canvas.getContext('2d');
  const originX = expanded.padX - state.padX;
  const src = state.canvas;
  // 帯の高さは最低4px・最大160帯（iPhone でもフレーム毎コストを抑える）
  const sliceH = Math.max(4, Math.ceil(src.height / 160));
  for (let y = 0; y < src.height; y += sliceH) {
    const h = Math.min(sliceH, src.height - y);
    const offset = computeWaveOffset(fx, y + h / 2 - src.height / 2, elapsed);
    ctx.drawImage(src, 0, y, src.width, h, originX + offset, y, src.width, h);
  }
  return { canvas, padX: expanded.padX, padY: expanded.padY };
}

function applyRasterDilate(state, fx) {
  const amount = Math.max(0, Math.min(48, Number(fx.amount) || 0));
  if (!(amount > 0)) return state;
  if (fx.color) return applyRasterOutline(state, amount, fx.color);
  const expanded = expandRasterState(state, Math.ceil(amount) + 2, Math.ceil(amount) + 2);
  const canvas = makeRasterCanvas(expanded.canvas.width, expanded.canvas.height);
  const ctx = canvas.getContext('2d');
  const originX = expanded.padX - state.padX;
  const originY = expanded.padY - state.padY;
  const step = Math.max(1, amount / 8);
  for (let oy = -amount; oy <= amount; oy += step) {
    for (let ox = -amount; ox <= amount; ox += step) {
      if (ox * ox + oy * oy > amount * amount) continue;
      ctx.drawImage(state.canvas, originX + ox, originY + oy);
    }
  }
  ctx.drawImage(state.canvas, originX, originY);
  return { canvas, padX: expanded.padX, padY: expanded.padY };
}

/**
 * ラスター内容へエフェクト列を順に適用する。
 * srcCanvas は targetW×targetH で描かれた内容キャンバス。
 * 戻り値 { canvas, padX, padY } は内容原点が (padX, padY) にある形。
 */
export function renderRasterEffectChain(srcCanvas, effects, frameIndex = 0, elapsed = 0) {
  let state = { canvas: srcCanvas, padX: 0, padY: 0 };
  for (const fx of Array.isArray(effects) ? effects : []) {
    switch (fx.type) {
      case 'halftone':
        state = applyRasterHalftone(state, fx.scale);
        break;
      case 'outline':
      case 'outline2':
        state = applyRasterOutline(state, fx.width, fx.color);
        break;
      case 'shadow':
        state = applyRasterShadow(state, fx);
        break;
      case 'dilate':
        state = applyRasterDilate(state, fx);
        break;
      case 'wave':
        state = applyRasterWave(state, fx, elapsed);
        break;
      case 'silhouette':
        state = applyRasterSilhouette(state, fx);
        break;
      case 'grayscale':
      case 'sepia':
      case 'invert':
      case 'temperature':
      case 'vignette':
      case 'pixelate':
      case 'glow':
      case 'grain':
      case 'blur':
        state = applyRasterFilterEffect(state, { [fx.type]: fx.amount }, frameIndex);
        break;
      case 'posterize':
        state = applyRasterFilterEffect(state, { posterize: fx.levels }, frameIndex);
        break;
      default:
        break;
    }
  }
  if (state.canvas === srcCanvas) {
    const canvas = makeRasterCanvas(srcCanvas.width, srcCanvas.height);
    canvas.getContext('2d').drawImage(srcCanvas, 0, 0);
    state = { canvas, padX: state.padX, padY: state.padY };
  }
  return state;
}

function getCachedRasterEffectChain(sourceCanvas, contentCanvas, effects, frameIndex, elapsed = 0) {
  const hasGrain = effects.some((fx) => (fx.type === 'grain' && fx.amount > 0) || (fx.type === 'wave' && fx.amplitude > 0));
  const key = JSON.stringify([
    contentCanvas.width,
    contentCanvas.height,
    sourceCanvas?.__vsContentVersion || 0,
    hasGrain ? frameIndex : 0,
    effects,
  ]);
  let byKey = sourceCanvas ? rasterEffectCache.get(sourceCanvas) : null;
  if (byKey?.has(key)) {
    const hit = byKey.get(key);
    const qi = rasterEffectCacheQueue.findIndex((e) => e.byKey === byKey && e.key === key);
    if (qi >= 0) rasterEffectCacheQueue.push(rasterEffectCacheQueue.splice(qi, 1)[0]);
    return hit;
  }
  const result = renderRasterEffectChain(contentCanvas, effects, frameIndex, elapsed);
  if (!sourceCanvas) return result;
  if (!byKey) {
    byKey = new Map();
    rasterEffectCache.set(sourceCanvas, byKey);
  }
  const pixels = result.canvas.width * result.canvas.height;
  byKey.set(key, result);
  rasterEffectCacheQueue.push({ byKey, key, pixels });
  rasterEffectCacheEntries += 1;
  rasterEffectCachePixels += pixels;
  while (
    (rasterEffectCacheEntries > RASTER_EFFECT_CACHE_MAX_ENTRIES ||
      rasterEffectCachePixels > RASTER_EFFECT_CACHE_MAX_PIXELS) &&
    rasterEffectCacheQueue.length > 1
  ) {
    const victim = rasterEffectCacheQueue.shift();
    if (victim.byKey.delete(victim.key)) {
      rasterEffectCacheEntries -= 1;
      rasterEffectCachePixels -= victim.pixels;
    }
  }
  return result;
}

// 範囲外にも作用する合成（source-in / destination-in）は、範囲でクリップして実行する
function srClipped(c, r, fn) {
  if (!r) return;
  c.save();
  c.beginPath();
  c.rect(r.x, r.y, r.w, r.h);
  c.clip();
  fn();
  c.restore();
}

// v6.18.27: 描画の内訳を測る（ベンチマーク用。on のときだけ時間を数える）
// total: 1フレームの描画全体 / plain: 影と関係ないクリップ / rigBody: 影のリグ内のパーツ本体（影を落とさない物）
// castBody: 影を落とすパーツの本体描画 / castShadow: 影の計算と合成（ぼかし含む）/ blur: うちぼかし
// flush: リグのレイヤーを画面へ重ねる / other: 並べ替え・変形計算など
export const renderProfile = {
  on: false,
  frames: 0,
  ms: { total: 0, plain: 0, rigBody: 0, castBody: 0, castShadow: 0, blur: 0, flush: 0 },
  casters: 0,
  reset() {
    this.frames = 0;
    this.casters = 0;
    for (const k of Object.keys(this.ms)) this.ms[k] = 0;
  },
};
const profNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function renderStageFrame(opts) {
  const previousSession = exportSession;
  exportSession = opts?.isExport && opts?.exportSession?.clips === opts.clips ? opts.exportSession : null;
  frameTransformCache = { time: opts?.currentTime, map: new Map(), flex: new Map() };
  downscaleFrameSerial += 1; // v8.1.12
  const t0 = renderProfile.on ? profNow() : 0;
  try {
    return renderStageFrameImpl(opts);
  } finally {
    exportSession = previousSession;
    frameTransformCache = null;
    if (renderProfile.on) {
      renderProfile.ms.total += profNow() - t0;
      renderProfile.frames += 1;
    }
  }
}

function renderStageFrameImpl({
  ctx,
  width,
  height,
  currentTime,
  clips,
  deckMap,
  mutedLanes,
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  selectedClipId,
  snapGuides,
  showSafeZone = false,
  bgConfig = { c1: '#09090b', c2: '#09090b' },
  audioLevel = 0,
  vocalAudioLevel = null,
  isExport = false,
  fastMode = false,
  textOnly = false,
  transparentBg = false,
  stageWidth = null, // v8.1.0: 論理ステージ幅の明示指定 (省略時はモジュール状態)
  stageHeight = null, // v8.1.0: 論理ステージ高さの明示指定 (省略時はモジュール状態)
  bpm = null, // v8.1.6: beatMod 用の拍コンテキスト (省略時はモジュール状態)
  beatOffset = null, // v8.1.6: 同上
  effectSets = null, // v8.1.7: プロジェクト定義エフェクトセット (省略時はモジュール状態)
  textEffectSets = null, // 旧引数名の互換受け口
  shadowQuality = 'full', // v6.18.8: 'full'（本番どおり）| 'lite'（影だけ半分の解像度）| 'off'（影なし）。書き出しは常に 'full'
}) {
  // v8.1.6: beatMod の拍グリッド。引数で渡された値があればそれを使い、
  // 無ければモジュール状態（既定 128 / 0）にフォールバックする。
  const beatCtx = {
    bpm: Number.isFinite(Number(bpm)) && Number(bpm) > 0 ? Number(bpm) : renderBeatContext.bpm,
    beatOffset: Number.isFinite(Number(beatOffset)) ? Number(beatOffset) : renderBeatContext.beatOffset,
  };
  const projectEffectSets =
    effectSets !== null && effectSets !== undefined
      ? normalizedExportEffects(effectSets)
      : textEffectSets !== null && textEffectSets !== undefined
      ? normalizedExportEffects(textEffectSets)
      : getRenderEffectSets();
  const stageOverride = normalizeStageSize({ width: stageWidth, height: stageHeight });
  const stageW = stageOverride?.width ?? STAGE_WIDTH;
  const stageH = stageOverride?.height ?? STAGE_HEIGHT;
  const scaleX = width / stageW;
  const scaleY = height / stageH;
  const isScaledStage = Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001;
  ctx.save();
  if (isScaledStage) {
    ctx.scale(scaleX, scaleY);
  }
  if (transparentBg && !textOnly) {
    ctx.clearRect(0, 0, stageW, stageH);
  } else {
    const c1 = textOnly ? '#09090b' : (bgConfig?.c1 || '#09090b');
    const c2 = textOnly ? '#09090b' : (bgConfig?.c2 || c1);
    if (c1 === c2) {
      ctx.fillStyle = c1;
      ctx.fillRect(0, 0, stageW, stageH);
    } else {
      const bgGrad = ctx.createLinearGradient(0, 0, 0, stageH);
      bgGrad.addColorStop(0, c1);
      bgGrad.addColorStop(1, c2);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, stageW, stageH);
    }
  }

  if (!isExport) {
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 90; x < stageW; x += 90) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, stageH);
      ctx.stroke();
    }
    for (let y = 160; y < stageH; y += 160) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(stageW, y);
      ctx.stroke();
    }
  }

  const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
  const soloGroupSet = Array.isArray(soloGroupIds) && soloGroupIds.length > 0 ? new Set(soloGroupIds) : null;

  const clipById = exportSession?.clipById || new Map((clips || []).map(c => [c.id, c]));
  // v6.16.0: Z値は1クリップ1回だけ評価 / v6.17.0: rigZOrder のリグはパーツをまとめて並べる
  const renderOrder = makeRenderOrderComparator(clips, currentTime, clipById);
  const sortedClips = clips
    .filter((c) => {
      if (soloGroupSet && !soloGroupSet.has(c.groupId)) return false;
      if (hasSolo) {
        if (!soloLanes[c.lane]) return false;
      } else if (mutedLanes[c.lane]) {
        return false;
      }
      if (textOnly) {
        const a = deckMap[c.assetId];
        if (!c.textStyle && !a?.textStyle) return false;
      }
      return currentTime >= c.startTime && currentTime <= c.endTime;
    })
    .sort(renderOrder);

  // v6.15.0: 擬似ライト影（rigLight / castShadow）
  // 影を使うリグの子パーツは、いったんリグ専用レイヤーに描いてから本画面へ合成する。
  // 影はレイヤー上に既に描かれた下のパーツにだけ落ち（source-atop）、背景は暗くならない。
  // 影のずれは画面座標で付けるので、パーツが回転しても光の向きは一定に保たれる。
  const mainCtx = ctx;
  const shadowBaseT = typeof mainCtx.getTransform === 'function' ? mainCtx.getTransform() : null;
  const shadowSX = shadowBaseT ? Math.hypot(shadowBaseT.a, shadowBaseT.b) : (isScaledStage ? scaleX : 1);
  const shadowSY = shadowBaseT ? Math.hypot(shadowBaseT.c, shadowBaseT.d) : (isScaledStage ? scaleY : 1);
  const rigRootCache = new Map();
  const findShadowRig = (c) => {
    if (!c) return null; // AI確認用（fastMode）でも影は描く
    if (rigRootCache.has(c.id)) return rigRootCache.get(c.id);
    let cur = c;
    let root = c.isRig && !c.parentId ? c : null;
    const seen = new Set();
    while (cur && cur.parentId && !seen.has(cur.id) && seen.size < 16) {
      seen.add(cur.id);
      const p = clipById.get(cur.parentId);
      if (!p) break;
      if (p.isRig) root = p;
      cur = p;
    }
    const res = root && root.rigLight?.enabled && shadowQuality !== 'off' ? root : null;
    rigRootCache.set(c.id, res);
    return res;
  };
  let activeShadowRig = null;
  let shadowLayer = null;
  const flushShadowLayer = () => {
    if (!activeShadowRig || !shadowLayer) return;
    const pf0 = renderProfile.on ? profNow() : 0;
    mainCtx.save();
    mainCtx.setTransform(1, 0, 0, 1, 0, 0);
    mainCtx.globalAlpha = 1;
    mainCtx.globalCompositeOperation = 'source-over';
    mainCtx.filter = 'none';
    srDraw(mainCtx, shadowLayer.layer, shadowLayer.dirty.layer);
    mainCtx.restore();
    ctx = mainCtx;
    activeShadowRig = null;
    if (renderProfile.on) renderProfile.ms.flush += profNow() - pf0;
  };

  // v6.17.1: 直前の drawClipBody が描いた範囲（デバイスpx）。null=不明（全面扱い）、false=何も描いていない
  let lastDrawBounds = null;
  let profBodyMs = 0; // 直前の drawClipBody にかかった時間（内訳の計算用）
  const drawClipBody = (clip) => {
    if (!renderProfile.on) return drawClipBodyRaw(clip);
    const t = profNow();
    try {
      return drawClipBodyRaw(clip);
    } finally {
      profBodyMs = profNow() - t;
    }
  };
  const drawClipBodyRaw = (clip) => {
    lastDrawBounds = null;
    if (clip.hidden) {
      lastDrawBounds = false;
      return;
    }

    // v6.0.0: Virtual Parent Rig Clip (transparent in export; shows cyan crosshair marker when selected in preview)
    if (clip.isRig) {
      if (!isExport && clip.id === selectedClipId) {
        const rigParentChain = evaluateParentChain(clip, clipById, currentTime, audioLevel, fastMode, deckMap);
        const rigT = evaluateClipTransform(clip, currentTime);
        ctx.save();
        ctx.translate(stageW / 2, stageH / 2);
        for (const p of rigParentChain) {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.scale(p.scale * p.scaleX * (p.flipX ? -1 : 1), p.scale * p.scaleY * (p.flipY ? -1 : 1));
        }
        ctx.translate(rigT.x, rigT.y);
        ctx.rotate((rigT.rotation * Math.PI) / 180);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(26, 0);
        ctx.moveTo(0, -26);
        ctx.lineTo(0, 26);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(8, 51, 68, 0.85)';
        ctx.fillRect(-72, -52, 144, 24);
        ctx.fillStyle = '#67e8f9';
        ctx.font = 'bold 14px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`RIG: ${clip.rigName || clip.id}`.slice(0, 18), 0, -40);
        ctx.restore();
      } else {
        lastDrawBounds = false;
      }
      return;
    }

    const lipLevel = vocalAudioLevel !== null && vocalAudioLevel !== undefined ? vocalAudioLevel : audioLevel;
    const resolvedAssetId = resolveClipAssetId(clip, currentTime, fastMode ? 0 : lipLevel);
    // v8.1.13: 差分画像を変形でつなぐ最中なら { assetA, assetB, m, w }。使っていないクリップは常に null
    const morph = resolveClipMorph(clip, clipById, deckMap, currentTime, fastMode ? 0 : lipLevel);
    const asset =
      (morph && (morph.singleId ? deckMap[morph.singleId] : morph.w >= 0.5 ? morph.assetB : morph.assetA)) ||
      deckMap[resolvedAssetId] ||
      deckMap[clip.assetId];
    const morphPair = morph && !morph.singleId ? morph : null;
    const rawTextStyle = clip.textStyle || asset?.textStyle || null;
    const rawShapeStyle = !rawTextStyle ? (clip.shapeStyle || asset?.shapeStyle || null) : null;
    // v8.1.7: effectSet はクリップ直下の属性。種別ごとに適用可能な
    // エフェクトだけを解決し、合わないものは検証警告側で知らせる。
    const effectSetName = normalizeEffectSetName(clip.effectSet);
    const clipKind = rawTextStyle
      ? 'text'
      : rawShapeStyle || asset?.mediaType === 'midi' || asset?.isAudio
      ? null
      : asset?.isVideo || asset?.mediaType === 'video'
      ? 'video'
      : asset
      ? 'image'
      : null;
    const resolvedEffectSet = effectSetName
      ? resolveEffectSet(effectSetName, projectEffectSets, clipKind)
      : null;
    const rasterEffects =
      (clipKind === 'image' || clipKind === 'video') && resolvedEffectSet?.found
        ? resolvedEffectSet.applicable.filter((fx) => fx.type !== 'jellyWobble')
        : [];
    const jellyEffects = resolvedEffectSet?.found
      ? resolvedEffectSet.applicable.filter((fx) => fx.type === 'jellyWobble')
      : [];
    const textWaveEffects =
      clipKind === 'text' && resolvedEffectSet?.found
        ? resolvedEffectSet.applicable.filter((fx) => fx.type === 'wave')
        : [];
    const rasterEffectTypes = new Set(rasterEffects.map((fx) => fx.type));
    const rasterPadEstimate = rasterEffects.reduce((sum, fx) => {
      if (fx.type === 'outline' || fx.type === 'outline2' || fx.type === 'dilate') {
        return sum + Math.ceil(Number(fx.width ?? fx.amount) || 0) + 2;
      }
      if (fx.type === 'shadow') return sum + Math.max(Math.abs(fx.dx), Math.abs(fx.dy)) + 2;
      if (fx.type === 'wave') return sum + Math.ceil(Number(fx.amplitude) || 0) + 2;
      if (fx.type === 'blur') return sum + Math.ceil((Number(fx.amount) || 0) * 3) + 2;
      if (fx.type === 'glow') return sum + Math.ceil((4 + (Number(fx.amount) || 0) * 0.16) * 3) + 2;
      return sum;
    }, 0);
    // 展開後のフラット項目がテキストビットマップキャッシュの署名にも
    // 入るため、プロジェクト定義を書き換えれば絵も追従する。
    const effectiveTextStyle = rawTextStyle
      ? applyEffectSetToTextStyle(rawTextStyle, effectSetName, projectEffectSets)
      : null;
    const effectiveShapeStyle = rawShapeStyle;
    // v8.0.1: frameStyle は画像・動画・MIDIステージのクリップだけに効く
    // （テキスト・図形は既存の縁取りがあるため対象外。読み込み時に警告して落とす）
    const clipFrameStyle = !effectiveTextStyle && !effectiveShapeStyle ? normalizeFrameStyle(clip.frameStyle) : null;
    if (clipFrameStyle && rasterEffectTypes.has('shadow')) {
      // セット側の影が正。二重に影を落とさない（枠線・角丸は従来どおり）。
      clipFrameStyle.shadowBlur = 0;
      clipFrameStyle.shadowOffsetX = 0;
      clipFrameStyle.shadowOffsetY = 0;
    }
    if (!asset && !effectiveTextStyle && !effectiveShapeStyle) {
      lastDrawBounds = false;
      return;
    }
    if (asset?.isAudio && !effectiveTextStyle && !effectiveShapeStyle) {
      lastDrawBounds = false;
      return;
    }

    let morphLayers = null;
    if (morphPair) {
      morphLayers = [morphLayerFor(clip, morphPair.assetA, currentTime), morphLayerFor(clip, morphPair.assetB, currentTime)];
    }
    const {
      transform,
      elapsed,
      clipProgress,
      inRaw,
      inEase,
      drawW: assetDrawW,
      drawH: assetDrawH,
      tx,
      ty,
      sc,
      rot,
      alpha,
      reactGlow,
      reactGlitch,
      energy,
      textAnim,
      animSpeed,
    } = computeClipRenderState({
      clip,
      asset,
      effectiveTextStyle,
      effectiveShapeStyle,
      currentTime,
      width: stageW,
      height: stageH,
      audioLevel: fastMode ? 0 : audioLevel,
      beatCtx,
    });

    // 寸法の違う2枚の途中では、大きい方の枠で扱う（切れないように）。同じ寸法なら従来の値のまま
    const drawW = morphLayers ? Math.max(morphLayers[0].dw, morphLayers[1].dw) : assetDrawW;
    const drawH = morphLayers ? Math.max(morphLayers[0].dh, morphLayers[1].dh) : assetDrawH;

    ctx.save();
    // v8.1.12: AI確認用（fastMode）でも合成モードを反映する。通常合成にすると、加算の明かりの
    // 黒い余白が背景を塗りつぶし、本番と違う暗い画面をAIが見ることになる。
    ctx.globalCompositeOperation = clip.blendMode || 'source-over';

    // Color filters + RGB Split + Glitch (interpolated across keyframes + audioReactive)
    let effectiveRgbSplit = 0;
    let effectiveGlitch = 0;
    let effectiveWaveDistort = 0;
    let effectiveWaveFreq = 8;
    let effectiveSilhouetteColor = '#000000';
    let effectiveSilhouetteStrength = 0;
    let baseFilterStr = '';
    let filterPadStage = 0; // v6.17.1: ぼかし等で絵が矩形からはみ出す量（ステージpx）
    let fxPixelFilters = null; // v8.1.3: ピクセル処理経路で扱うフィルター一式
    if (!fastMode) {
      const flt = { ...evaluateClipFilters(clip, currentTime) };
      if (rasterEffects.length > 0) {
        // セットに書かれた型はチェーン側の順序で適用する。従来項目の
        // 同じ型を固定経路でも適用して二重にしない。
        for (const type of rasterEffectTypes) {
          if (type === 'blur') flt.blur = 0;
          else if (type === 'silhouette') flt.silhouetteStrength = 0;
          else if (PIXEL_FILTER_KEYS.includes(type)) delete flt[type];
        }
      }
      const brightness = flt.brightness + reactGlow * energy * 55;
      const contrast = flt.contrast;
      const saturate = flt.saturate;
      const hue = flt.hue;
      const blur = flt.blur;
      filterPadStage = Math.max(0, blur) * 3 + 2;
      // v8.1.3: 新フィルター（ピクセル処理系）がある場合と、ctx.filter の
      // blur が効かない環境（iPhone Safari）でぼかしがある場合は、blur を
      // フィルター文字列から外し、内容のオフスクリーン処理で適用する。
      const usePixelPath =
        hasPixelFilters(flt) || (blur > 0.05 && !canvasBlurFilterSupported(createScratchCanvas));
      if (usePixelPath) fxPixelFilters = flt;
      effectiveRgbSplit = Math.min(35, flt.rgbSplit + reactGlitch * energy * 18);
      effectiveGlitch = Math.min(100, flt.glitch + reactGlitch * energy * 85);
      effectiveWaveDistort = Math.max(0, Math.min(100, flt.waveDistort || 0));
      effectiveWaveFreq = Math.max(1, Math.min(30, flt.waveFreq || 8));
      effectiveSilhouetteColor = flt.silhouetteColor || '#000000';
      effectiveSilhouetteStrength = Math.max(0, Math.min(100, flt.silhouetteStrength || 0));

      const parts = [];
      const blurInString = blur > 0.05 && !usePixelPath;
      if (
        Math.abs(brightness - 100) > 0.5 ||
        Math.abs(contrast - 100) > 0.5 ||
        Math.abs(saturate - 100) > 0.5 ||
        Math.abs(hue) > 0.5 ||
        blurInString
      ) {
        parts.push(`brightness(${brightness.toFixed(1)}%) contrast(${contrast.toFixed(1)}%) saturate(${saturate.toFixed(1)}%) hue-rotate(${hue.toFixed(1)}deg) blur(${blurInString ? blur.toFixed(1) : '0'}px)`);
      }
      if (effectiveRgbSplit > 0.4) {
        filterPadStage += effectiveRgbSplit + 2;
        const dx = effectiveRgbSplit.toFixed(1);
        parts.push(`drop-shadow(${dx}px 0 0 rgba(255,20,90,0.72)) drop-shadow(-${dx}px 0 0 rgba(0,235,255,0.72))`);
      }
      if (parts.length > 0) {
        baseFilterStr = parts.join(' ');
        ctx.filter = baseFilterStr;
      }
    }

    const effectiveMask = !fastMode ? evaluateClipMask(clip, currentTime) : null;
    const hasMask = Boolean(effectiveMask && effectiveMask.shape !== 'none');
    const maskSpace = hasMask ? (effectiveMask.space || 'self') : 'self';
    const isJointSpaceMask = hasMask && (maskSpace === 'parent' || maskSpace === 'bisector');

    const parentChain = evaluateParentChain(clip, clipById, currentTime, audioLevel, fastMode, deckMap);
    let combinedAlpha = Math.max(0, Math.min(1, alpha));
    let totalRotRad = rot;
    if (parentChain.length > 0) {
      ctx.translate(stageW / 2, stageH / 2);
      for (const p of parentChain) {
        combinedAlpha *= p.opacity;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        if (Math.abs(p.skewX) > 0.05 || Math.abs(p.skewY) > 0.05) {
          ctx.transform(1, Math.tan((p.skewY * Math.PI) / 180), Math.tan((p.skewX * Math.PI) / 180), 1, 0, 0);
        }
        ctx.scale(p.scale * p.scaleX * (p.flipX ? -1 : 1), p.scale * p.scaleY * (p.flipY ? -1 : 1));
      }
      const springOff = evaluateSpringOffset(clip, clipById, currentTime, audioLevel, fastMode);
      const eyeOff = evaluateEyeSaccadeOffset(clip, currentTime, fastMode);
      // v6.6.0: 2.5D Pseudo-Parallax Depth (-1.0 back .. +1.0 front) driven by parent tilt/shift
      const pDepth = Math.max(-1, Math.min(1, Number(clip.parallaxDepth) || 0));
      let paraX = 0;
      let paraY = 0;
      if (Math.abs(pDepth) > 0.005) {
        const rootP = parentChain[parentChain.length - 1].flex ? parentChain[parentChain.length - 2] : parentChain[parentChain.length - 1];
        paraX = (rootP.x * 0.14 + rootP.rotation * 42) * pDepth;
        paraY = (rootP.y * 0.12) * pDepth;
      }
      ctx.globalAlpha = Math.max(0, Math.min(1, combinedAlpha));
      ctx.translate(tx - stageW / 2 + eyeOff.dx + paraX, ty - stageH / 2 + springOff.dY + eyeOff.dy + paraY);
      totalRotRad = rot + springOff.dRotRad;
    } else {
      const eyeOff = evaluateEyeSaccadeOffset(clip, currentTime, fastMode);
      ctx.globalAlpha = combinedAlpha;
      ctx.translate(tx + eyeOff.dx, ty + eyeOff.dy);
      totalRotRad = rot;
    }

    // Shear / Skew / Scale / Pivot parameters
    const skewXDeg = Math.max(-75, Math.min(75, Number(transform.skewX) || 0));
    const skewYDeg = Math.max(-75, Math.min(75, Number(transform.skewY) || 0));
    const scX = Math.max(0.1, Math.min(4.0, Number(transform.scaleX ?? 1) || 1));
    const scY = Math.max(0.1, Math.min(4.0, Number(transform.scaleY ?? 1) || 1));
    const anchorX = Math.max(-50, Math.min(50, Number(clip.anchorX ?? 0) || 0));
    const anchorY = Math.max(-50, Math.min(50, Number(clip.anchorY ?? 0) || 0));
    const pivotOffX = (anchorX / 100) * drawW;
    const pivotOffY = (anchorY / 100) * drawH;

    // v8.4.0: しなるボーン。使っていないクリップでは flex は null、contentW / contentH は drawW / drawH そのもの
    let flex = null;
    if (clipKind === 'image' && clipUsesFlexBone(clip)) {
      let geo = null;
      if (morphLayers) {
        const [ga, gb] = [morphLayers[0].geo, morphLayers[1].geo];
        const mix = (k) => ga[k] + (gb[k] - ga[k]) * morphPair.m;
        geo = { x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h') };
      }
      flex = evaluateClipFlex(clip, clipById, asset, currentTime, geo, deckMap);
    }
    // 曲げた絵は元の枠からはみ出すので、途中で使う作業用キャンバスをその分だけ広げる
    const flexPad = flex ? flexViewOverflow(flex.view, flex.base.rig.geo) : 0;
    const contentW = drawW + flexPad * 2;
    const contentH = drawH + flexPad * 2;

    const applyLocalTransform = (rotArg) => {
      if (rotArg) ctx.rotate(rotArg);
      if (Math.abs(skewXDeg) > 0.05 || Math.abs(skewYDeg) > 0.05) {
        ctx.transform(
          1,
          Math.tan((skewYDeg * Math.PI) / 180),
          Math.tan((skewXDeg * Math.PI) / 180),
          1,
          0,
          0
        );
      }
      ctx.scale(sc * scX * (transform.flipX ? -1 : 1), sc * scY * (transform.flipY ? -1 : 1));
      if (jellyEffects.length > 0) {
        // v8.1.7: ゼリー伸縮はアンカー中心。クリップローカル時刻だけの
        // 決定的関数なのでプレビューと書き出しで一致する。
        let jx = 1;
        let jy = 1;
        for (const fx of jellyEffects) {
          const js = computeJellyWobbleScale(fx, elapsed, beatCtx.bpm);
          jx *= js.scaleX;
          jy *= js.scaleY;
        }
        ctx.scale(jx, jy);
      }
      if (Math.abs(pivotOffX) > 0.1 || Math.abs(pivotOffY) > 0.1) {
        ctx.translate(-pivotOffX, -pivotOffY);
      }
    };

    // v6.18.47: 関節カット（jointCut）。親パーツ（上腕など）を、子パーツ（前腕など）の付け根を通る
    // 「曲げ角の二等分線」で切り、子の側にはみ出した先端を消す。子に mask { space: "bisector", shape: "inset", top: 50 }
    // を付けると、子は同じ線の反対側だけが残るので、ひじ・ひざが継ぎ目なくつながる（overlap は線の重ね幅px）。
    // v6.18.48: feather（切り口を数pxでぼかす）と cap（関節の丸パーツ＝親の絵を関節まわりの円だけ残す）を追加。
    const jointFades = [];
    if (!fastMode && clip.jointCut && clip.jointCut.enabled !== false && clip.jointCut.childId && clipById) {
      const jcChild = clipById.get(String(clip.jointCut.childId));
      if (jcChild && jcChild.parentId === clip.id) {
        const jt = evaluateClipTransform(jcChild, currentTime);
        let jcOverlap = Number.isFinite(Number(clip.jointCut.overlap)) ? Math.max(-20, Math.min(20, Number(clip.jointCut.overlap))) : 1.5;
        const jcFeather = Math.max(0, Math.min(24, Number(clip.jointCut.feather) || 0));
        // 子の関節マスクがぼかされているときは、親をぼかし帯の奥まで硬く残す（両方が半透明になって継ぎ目が透けるのを防ぐ）
        if (jcFeather <= 0.05) {
          const childMask = evaluateClipMask(jcChild, currentTime);
          const cf = childMask && childMask.shape === 'inset' && childMask.space === 'bisector' ? Number(childMask.feather) || 0 : 0;
          if (cf > 0.05) jcOverlap = Math.max(jcOverlap, cf + 0.5);
        }
        const jx = Number(jt.x) || 0;
        const jy = Number(jt.y) || 0;
        let capR = 0;
        const capSpec = clip.jointCut.cap;
        if (capSpec !== undefined && capSpec !== null && capSpec !== false && capSpec !== 0) {
          if (Number.isFinite(Number(capSpec)) && capSpec !== true) {
            capR = Math.max(0, Math.min(400, Number(capSpec)));
          } else if (!effectiveTextStyle && !effectiveShapeStyle && asset && !asset.isVideo) {
            capR = measureJointCapRadius(asset.canvas, drawW, drawH, jx + pivotOffX, jy + pivotOffY, pivotOffX, pivotOffY) * 0.9;
          }
          const capScale = Number(clip.jointCut.capScale);
          if (Number.isFinite(capScale) && capScale > 0) capR *= Math.min(3, capScale);
        }
        const savedT = ctx.getTransform();
        ctx.rotate(totalRotRad);
        if (Math.abs(skewXDeg) > 0.05 || Math.abs(skewYDeg) > 0.05) {
          ctx.transform(1, Math.tan((skewYDeg * Math.PI) / 180), Math.tan((skewXDeg * Math.PI) / 180), 1, 0, 0);
        }
        ctx.scale(sc * scX * (transform.flipX ? -1 : 1), sc * scY * (transform.flipY ? -1 : 1));
        ctx.translate(jx, jy);
        ctx.rotate((((Number(jt.rotation) || 0) * Math.PI) / 180) * 0.5);
        if (jcFeather > 0.05) {
          jointFades.push({
            dev: affPlain(ctx.getTransform()),
            axis: 'y',
            edge: jcOverlap,
            sign: 1,
            feather: jcFeather,
            cap: capR > 0 ? { x: 0, y: 0, r: capR } : null,
          });
        } else {
          ctx.beginPath();
          ctx.rect(-8192, -8192, 16384, 8192 + jcOverlap);
          if (capR > 0) {
            ctx.moveTo(capR, 0);
            ctx.arc(0, 0, capR, 0, Math.PI * 2);
          }
          ctx.clip();
        }
        ctx.setTransform(savedT);
      }
    }

    if (isJointSpaceMask) {
      // v6.18.44: 親固定 (parent) または二等分角 (bisector) で関節位置にマスクを固定
      ctx.save();
      if (maskSpace === 'bisector') {
        ctx.rotate(totalRotRad * 0.5);
      }
      if (effectiveMask.feather > 0.05 && effectiveMask.shape === 'inset' && !effectiveMask.invert && typeof ctx.getTransform === 'function') {
        collectJointInsetFades(ctx, drawW, drawH, effectiveMask, jointFades);
      } else {
        applyClipMaskPath(ctx, drawW, drawH, effectiveMask);
      }
      applyLocalTransform(maskSpace === 'bisector' ? totalRotRad * 0.5 : totalRotRad);
    } else {
      applyLocalTransform(totalRotRad);
    }

    let jointContentScale = 1;
    if (jointFades.length > 0) {
      const C = affPlain(ctx.getTransform());
      const Cinv = affInv(C);
      for (const fd of jointFades) fd.local = Cinv ? affMul(Cinv, fd.dev) : null;
      jointContentScale = Math.max(Math.hypot(C.a, C.b), Math.hypot(C.c, C.d));
    }

    let rasterSourceCanvas = null;
    const drawClipContentRaw = (targetCtx, targetW, targetH) => {
      if (effectiveTextStyle) {
        const hasMarquee = Math.abs(Number(effectiveTextStyle.marqueeSpeed || 0)) >= 0.5;
        const canCacheText = !hasMarquee && (textAnim === 'none' || textAnim === 'typewriter' || textAnim === 'karaoke' || textAnim === 'trackingIn');
        if (canCacheText) {
          const stepBucket = textAnim === 'none' ? 0 : Math.min(36, Math.floor(clipProgress * 36));
          const tSig = `${stepBucket}|${textAnim}|${animSpeed}|${JSON.stringify(effectiveTextStyle)}`;
          let tEntry = clipTextBitmapCache.get(clip);
          if (!tEntry || tEntry.sig !== tSig || tEntry.canvas.width !== targetW || tEntry.canvas.height !== targetH) {
            const tc = tEntry?.canvas || takeSpareCanvas();
            // v7.0.21: 作り直す旧エントリは canvas を使い回すため
            // 解放せず追跡だけ外し、新エントリを上限管理下に置く。
            if (tEntry) untrackTextBitmapCacheEntry(tEntry);
            tc.width = targetW;
            tc.height = targetH;
            const tCtx = tc.getContext('2d');
            tCtx.clearRect(0, 0, targetW, targetH);
            renderStyledTextToContext(tCtx, targetW, targetH, effectiveTextStyle, {
              progress: clipProgress,
              elapsed,
              textAnim,
              animSpeed,
            });
            tEntry = { sig: tSig, canvas: tc };
            clipTextBitmapCache.set(clip, tEntry);
            trackTextBitmapCacheEntry(clip, tEntry);
          } else {
            touchTextBitmapCacheEntry(tEntry);
          }
          targetCtx.drawImage(tEntry.canvas, -targetW / 2, -targetH / 2, targetW, targetH);
        } else {
          targetCtx.save();
          targetCtx.translate(-targetW / 2, -targetH / 2);
          renderStyledTextToContext(targetCtx, targetW, targetH, effectiveTextStyle, {
            progress: clipProgress,
            elapsed,
            textAnim,
            animSpeed,
          });
          targetCtx.restore();
        }
      } else if (effectiveShapeStyle) {
        renderProceduralShapeToContext(targetCtx, targetW, targetH, effectiveShapeStyle, {
          elapsed,
          clipProgress,
          audioLevel: fastMode ? 0 : audioLevel,
        });
      } else if (asset?.mediaType === 'midi') {
        // v8.0.0: MIDI ステージ。素材側のオフスクリーン (1920×1080) に
        // 本家 draw(t) で描いてから通常の画像と同じ転写経路に乗せる。
        // 曲時刻は「絶対時刻 − クリップ開始 + midiStageOffset」(設計書 §B.2)。
        const stageCanvas = renderMidiStageCanvas(
          asset,
          elapsed + (Number(clip.midiStageOffset) || 0)
        );
        if (stageCanvas) {
          targetCtx.drawImage(stageCanvas, -targetW / 2, -targetH / 2, targetW, targetH);
        }
      } else if (morphLayers || flex) {
        // v8.1.13: 2枚の途中の絵。できあがりは毎コマ違うので rasterSourceCanvas は null のまま（キャッシュしない）
        // v8.4.0: しなるボーンで曲げた絵も同じ。変形の途中なら、変形した画素をそのまま曲げる
        const kx = targetW / contentW;
        const ky = targetH / contentH;
        let dev = 1;
        if (typeof targetCtx.getTransform === 'function') {
          const mt = targetCtx.getTransform();
          dev = Math.max(Math.hypot(mt.a, mt.b), Math.hypot(mt.c, mt.d)) || 1;
        }
        const morphed = morphLayers
          ? renderMorph({
              layerA: morphLayers[0],
              layerB: morphLayers[1],
              m: morphPair.m,
              w: morphPair.w,
              parent: morphPair.parent,
              pxPerUnit: dev * kx,
              raw: Boolean(flex),
            })
          : null;
        const out = !flex
          ? morphed
          : morphLayers && !morphed
          ? null
          : renderFlexView({
              view: flex.view,
              images: Object.fromEntries(
                ['a', 'b'].map((name) => {
                  const part = flex.view[name];
                  if (!part) return [name, null];
                  const own = part.rig === flex.base.rig;
                  if (own && morphed) return [name, { raw: morphed }];
                  return [
                    name,
                    {
                      drawable: getClipImageDrawable(part.asset.canvas, evaluateClipColorKeys(clip, currentTime), clip),
                      geo: own ? { x: -drawW / 2 - pivotOffX, y: -drawH / 2 - pivotOffY, w: drawW, h: drawH } : part.rig.geo,
                    },
                  ];
                })
              ),
              pxPerUnit: dev * kx,
            });
        if (out) {
          const prevSmoothing = targetCtx.imageSmoothingEnabled;
          const prevQuality = targetCtx.imageSmoothingQuality;
          targetCtx.imageSmoothingEnabled = true;
          try {
            targetCtx.imageSmoothingQuality = 'high';
          } catch (_) {}
          targetCtx.drawImage(out.canvas, (out.x + pivotOffX) * kx, (out.y + pivotOffY) * ky, out.w * kx, out.h * ky);
          targetCtx.imageSmoothingEnabled = prevSmoothing;
          try {
            targetCtx.imageSmoothingQuality = prevQuality;
          } catch (_) {}
        }
      } else {
        const baseFrame = asset?.isVideo
          ? getVideoAssetFrameAt(asset, clip, elapsed, clipProgress)
          : asset.canvas;
        const activeKeys = evaluateClipColorKeys(clip, currentTime);
        // v7.0.9: baseFrame is null while a lazily-restored video's
        // frames are still being extracted — draw nothing for this
        // clip this frame (getColorKeyedCanvas/drawImage would throw
        // on null). The app's first-use triggers start the extraction
        // ahead of playback/export, so this is a transient state.
        const drawable = baseFrame
          ? asset?.isVideo
            ? getColorKeyedCanvas(baseFrame, activeKeys)
            : getClipImageDrawable(baseFrame, activeKeys, clip) // v8.2.0: パーツを好きな色に染める
          : null;
        rasterSourceCanvas = drawable || baseFrame || null;
        if (drawable) {
          // v7.0.15: 画像素材だけ大きな縮小を滑らかにする（ステップダウン＋
          // smoothing 'high'）。動画コマは従来どおり直接描画する。
          if (asset?.isVideo) {
            targetCtx.drawImage(drawable, -targetW / 2, -targetH / 2, targetW, targetH);
          } else {
            drawDownscaledImageSmooth(targetCtx, drawable, targetW, targetH);
          }
        }
      }
    };

    // v6.18.48: 関節のぼかしがあるときは、いったん小さなキャンバスに描いて切り口を透明グラデーションで消してから貼る
    const drawClipContentJoint = jointFades.length === 0
      ? drawClipContentRaw
      : (targetCtx, targetW, targetH) => {
          const k = Math.max(1, Math.min(3, (jointContentScale || 1) * 2)) * Math.max(1, targetW / Math.max(1, contentW));
          const sw = Math.max(1, Math.min(4096, Math.ceil(targetW * k)));
          const sh = Math.max(1, Math.min(4096, Math.ceil(targetH * (sw / targetW))));
          const fc = getJointFeatherScratch(sw, sh);
          const fctx = fc.getContext('2d');
          fctx.setTransform(1, 0, 0, 1, 0, 0);
          fctx.globalCompositeOperation = 'source-over';
          fctx.globalAlpha = 1;
          fctx.filter = 'none';
          fctx.clearRect(0, 0, sw, sh);
          fctx.setTransform(sw / targetW, 0, 0, sh / targetH, sw / 2, sh / 2);
          drawClipContentRaw(fctx, targetW, targetH);
          const base = { a: sw / contentW, b: 0, c: 0, d: sh / contentH, e: sw / 2, f: sh / 2 };
          eraseJointFades(fctx, base, jointFades);
          fctx.setTransform(1, 0, 0, 1, 0, 0);
          targetCtx.drawImage(fc, -targetW / 2, -targetH / 2, targetW, targetH);
        };

    // v8.1.3: ピクセル処理フィルター（blur の Safari 代替経路＋新フィルター群）。
    // 内容をいったんオフスクリーンに描いて処理してから貼る。グリッチ等の
    // スクラッチ経路もこのラッパーを通るため、内容への適用は一貫する。
    const drawClipContentFx = !fxPixelFilters
      ? drawClipContentJoint
      : (targetCtx, targetW, targetH) => {
          const sw = Math.max(1, Math.min(4096, Math.round(targetW)));
          const sh = Math.max(1, Math.min(4096, Math.round(targetH)));
          const srcC = getFxScratch('content', sw, sh);
          const sctx = srcC.getContext('2d');
          resetFxCtx(sctx, sw, sh);
          sctx.save();
          sctx.translate(sw / 2, sh / 2);
          drawClipContentJoint(sctx, targetW, targetH);
          sctx.restore();
          const fx = renderClipFxCanvas(srcC, fxPixelFilters, Math.floor(currentTime * EXPORT_FPS));
          if (fx.glowCanvas && fx.glowStrength > 0) {
            targetCtx.save();
            targetCtx.globalCompositeOperation = 'screen';
            targetCtx.globalAlpha = Math.min(1, fx.glowStrength);
            targetCtx.drawImage(fx.glowCanvas, -targetW / 2 - fx.pad, -targetH / 2 - fx.pad, fx.glowCanvas.width, fx.glowCanvas.height);
            targetCtx.restore();
          }
          targetCtx.drawImage(fx.canvas, -targetW / 2 - fx.pad, -targetH / 2 - fx.pad, fx.canvas.width, fx.canvas.height);
        };

    // v8.1.7: ラスターのエフェクトセットは、従来フィルターのうち
    // セットに書かれていないものを通した後の絵へ、列の順に適用する。
    const drawClipContentRaster = rasterEffects.length === 0
      ? drawClipContentFx
      : (targetCtx, targetW, targetH) => {
          const sw = Math.max(1, Math.min(4096, Math.round(targetW)));
          const sh = Math.max(1, Math.min(4096, Math.round(targetH)));
          const srcC = getFxScratch('effectContent', sw, sh);
          const sctx = srcC.getContext('2d');
          resetFxCtx(sctx, sw, sh);
          sctx.save();
          sctx.translate(sw / 2, sh / 2);
          drawClipContentFx(sctx, targetW, targetH);
          sctx.restore();
          const chainFrame = Math.floor(Math.max(0, elapsed) * EXPORT_FPS);
          const fx = getCachedRasterEffectChain(
            rasterSourceCanvas,
            srcC,
            rasterEffects,
            chainFrame,
            chainFrame / EXPORT_FPS
          );
          targetCtx.drawImage(
            fx.canvas,
            -targetW / 2 - fx.padX,
            -targetH / 2 - fx.padY,
            fx.canvas.width,
            fx.canvas.height
          );
        };

    // v8.1.7: テキストの wave は描かれた文字全体を横帯ごとにずらす。
    const drawClipContentTo = textWaveEffects.length === 0
      ? drawClipContentRaster
      : (targetCtx, targetW, targetH) => {
          const sw = Math.max(1, Math.min(4096, Math.round(targetW)));
          const sh = Math.max(1, Math.min(4096, Math.round(targetH)));
          let srcC = getFxScratch('effectContent', sw, sh);
          const sctx = srcC.getContext('2d');
          resetFxCtx(sctx, sw, sh);
          sctx.save();
          sctx.translate(sw / 2, sh / 2);
          drawClipContentRaster(sctx, targetW, targetH);
          sctx.restore();
          const chainFrame = Math.floor(Math.max(0, elapsed) * EXPORT_FPS);
          const waveElapsed = chainFrame / EXPORT_FPS;
          textWaveEffects.forEach((fx, idx) => {
            const isLast = idx === textWaveEffects.length - 1;
            const dstC = isLast ? null : getFxScratch('aux', sw, sh);
            const dctx = isLast ? targetCtx : dstC.getContext('2d');
            if (!isLast) resetFxCtx(dctx, sw, sh);
            const sliceH = Math.max(4, Math.ceil(sh / 160));
            for (let y = 0; y < sh; y += sliceH) {
              const h = Math.min(sliceH, sh - y);
              const offset = computeWaveOffset(fx, y + h / 2 - sh / 2, waveElapsed);
              if (isLast) {
                dctx.drawImage(srcC, 0, y, sw, h, -targetW / 2 + offset, -targetH / 2 + y, targetW, h);
              } else {
                dctx.drawImage(srcC, 0, y, sw, h, offset, y, sw, h);
              }
            }
            if (!isLast) srcC = dstC;
          });
        };

    // v6.17.1: 描画範囲（デバイスpx）を見積もる。矩形からはみ出しうる表現は「不明（全面）」のまま
    {
      const textNeedsFull = effectiveTextStyle
        ? !(
            Math.abs(Number(effectiveTextStyle.marqueeSpeed || 0)) < 0.5 &&
            (textAnim === 'none' || textAnim === 'typewriter' || textAnim === 'karaoke' || textAnim === 'trackingIn')
          )
        : false;
      const fxNeedsFull = !fastMode && (effectiveGlitch > 1 || effectiveWaveDistort > 0.5);
      if (!textNeedsFull && !fxNeedsFull && !effectiveShapeStyle && typeof ctx.getTransform === 'function') {
        const m = ctx.getTransform();
        const hw = contentW / 2;
        const hh = contentH / 2;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const [px, py] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
          const X = m.a * px + m.c * py + m.e;
          const Y = m.b * px + m.d * py + m.f;
          if (X < x0) x0 = X;
          if (X > x1) x1 = X;
          if (Y < y0) y0 = Y;
          if (Y > y1) y1 = Y;
        }
        const dev = Math.max(Math.hypot(shadowBaseT ? shadowBaseT.a : 1, shadowBaseT ? shadowBaseT.b : 0), 1e-6);
        // 余白: アンチエイリアス + フィルター + プレビューの選択枠/ピボット印
        // v8.0.1: frameStyle の影のはみ出し分も含める（rig 影の dirty 範囲で切れないように）
        const framePadStage = clipFrameStyle
          ? Math.ceil(Math.max(0, clipFrameStyle.shadowBlur) * 1.6) +
            Math.max(Math.abs(clipFrameStyle.shadowOffsetX), Math.abs(clipFrameStyle.shadowOffsetY)) +
            Math.max(0, clipFrameStyle.borderWidth)
          : 0;
        const pad = (4 + (!isExport ? 24 : 0)) * Math.max(dev, 0.25) + filterPadStage * Math.max(dev, 1) + framePadStage * Math.max(dev, 1) + rasterPadEstimate * Math.max(dev, 1) + 2;
        const cw = ctx.canvas ? ctx.canvas.width : 0;
        const ch = ctx.canvas ? ctx.canvas.height : 0;
        lastDrawBounds = srRect(x0 - pad, y0 - pad, x1 + pad, y1 + pad, cw, ch) || false;
      }
    }

    if (hasMask && !isJointSpaceMask) {
      ctx.save();
      applyClipMaskPath(ctx, drawW, drawH, effectiveMask);
    }

    // v8.1.6: 幾何学ワイプ（wipeDiagonal / irisCircle / wipeDots）。
    // entrance の進行度（inEase、posterizeFps 適用済み）で可視領域を
    // ローカル座標系にクリップする。マスク・frameStyle と同じく変形に
    // 追従し、fastMode（AI確認用）でも適用してプレビュー／書き出しと一致させる。
    const wipeActive = isWipeTransition(clip.transitionIn) && inRaw < 1;
    if (wipeActive) {
      ctx.save();
      applyWipeClipPath(ctx, drawW, drawH, clip.transitionIn, inEase);
    }

    // v8.0.1: frameStyle の描画順は「影 → 本体（角丸クリップ）→ 枠線」。
    // 影と角丸・枠はこのローカル座標系（変形適用後）で描くため、回転・skew・
    // flip・opacity・transition・blendMode のすべてに追従する。
    const frameRadius = clipFrameStyle
      ? Math.max(0, Math.min(clipFrameStyle.borderRadius, drawW / 2, drawH / 2))
      : 0;
    // v8.1.3: すりガラス（背景ぼかし）。本体（影・内容・枠線）より先に、
    // その時点で描かれている下層をぼかしてクリップ形状へ戻し、ティントを
    // 重ねる。角丸は frameStyle の borderRadius に追従する。
    const clipBackdropBlur = !fastMode ? normalizeBackdropBlur(clip.backdropBlur) : null;
    if (clipBackdropBlur) {
      drawBackdropBlur(ctx, drawW, drawH, clipBackdropBlur, frameRadius);
    }
    if (clipFrameStyle) {
      drawFrameStyleShadow(ctx, drawW, drawH, clipFrameStyle);
      if (frameRadius > 0) {
        ctx.save();
        traceRoundedRectPath(ctx, -drawW / 2, -drawH / 2, drawW, drawH, frameRadius);
        ctx.clip();
      }
    }

    const needsSilhouette = !fastMode && effectiveSilhouetteStrength > 0.5;
    const needsWave = !fastMode && effectiveWaveDistort > 0.5;
    if (!fastMode && (effectiveGlitch > 1 || needsSilhouette || needsWave)) {
      const scratchPad = rasterEffects.length > 0 ? rasterPadEstimate : 0;
      const scratchW = contentW + scratchPad * 2;
      const scratchH = contentH + scratchPad * 2;
      const scratch = needsSilhouette
        ? getSilhouetteScratchCanvas(scratchW, scratchH)
        : getGlitchScratchCanvas(scratchW, scratchH);
      const sCtx = scratch.getContext('2d');
      sCtx.globalCompositeOperation = 'source-over';
      sCtx.globalAlpha = 1;
      sCtx.clearRect(0, 0, scratch.width, scratch.height);
      sCtx.save();
      sCtx.translate(scratch.width / 2, scratch.height / 2);
      drawClipContentTo(sCtx, contentW, contentH);
      sCtx.restore();
      if (needsSilhouette) {
        sCtx.save();
        sCtx.globalCompositeOperation = 'source-atop';
        sCtx.globalAlpha = Math.max(0, Math.min(1, effectiveSilhouetteStrength / 100));
        sCtx.fillStyle = effectiveSilhouetteColor;
        sCtx.fillRect(0, 0, scratch.width, scratch.height);
        sCtx.restore();
      }
      if (needsWave && effectiveGlitch > 1) {
        const waveBuf = getSilhouetteScratchCanvas(scratchW, scratchH);
        if (waveBuf !== scratch) {
          const wCtx = waveBuf.getContext('2d');
          wCtx.clearRect(0, 0, waveBuf.width, waveBuf.height);
          wCtx.save();
          wCtx.translate(waveBuf.width / 2, waveBuf.height / 2);
          drawWaveDistort(wCtx, scratch, waveBuf.width, waveBuf.height, effectiveWaveDistort, effectiveWaveFreq, currentTime);
          wCtx.restore();
          drawSlicedGlitch(ctx, waveBuf, scratchW, scratchH, effectiveGlitch, currentTime);
        } else {
          drawWaveDistort(ctx, scratch, scratchW, scratchH, effectiveWaveDistort, effectiveWaveFreq, currentTime);
        }
      } else if (needsWave) {
        drawWaveDistort(ctx, scratch, scratchW, scratchH, effectiveWaveDistort, effectiveWaveFreq, currentTime);
      } else if (effectiveGlitch > 1) {
        drawSlicedGlitch(ctx, scratch, scratchW, scratchH, effectiveGlitch, currentTime);
      } else {
        ctx.drawImage(scratch, -scratchW / 2, -scratchH / 2, scratchW, scratchH);
      }
    } else {
      drawClipContentTo(ctx, contentW, contentH);
    }

    if (clipFrameStyle && frameRadius > 0) {
      ctx.restore();
    }

    // v8.1.6: ワイプのクリップを解除（適用した save と対）
    if (wipeActive) {
      ctx.restore();
    }

    if (hasMask) {
      ctx.restore();
      if (isJointSpaceMask) {
        // プレビュー選択枠・フラッシュ用に子ローカル変換を復元（クリップは解除済み）
        if (!isExport && clip.id === selectedClipId) {
          // 関節マスク境界ガイド（薄緑破線）を描画
          ctx.save();
          if (maskSpace === 'bisector') ctx.rotate(totalRotRad * 0.5);
          if (Math.abs(effectiveMask.angle || 0) > 0.05) ctx.rotate(((effectiveMask.angle || 0) * Math.PI) / 180);
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2 / Math.max(0.2, sc);
          ctx.setLineDash([6, 4]);
          if (effectiveMask.shape === 'inset') {
            const halfW = drawW / 2;
            const halfH = drawH / 2;
            const span = Math.max(drawW, drawH) * 0.75;
            ctx.beginPath();
            if (effectiveMask.top > 0.01) {
              const yLine = -halfH + (drawH * effectiveMask.top) / 100;
              ctx.moveTo(-span, yLine); ctx.lineTo(span, yLine);
            }
            if (effectiveMask.bottom > 0.01) {
              const yLine = halfH - (drawH * effectiveMask.bottom) / 100;
              ctx.moveTo(-span, yLine); ctx.lineTo(span, yLine);
            }
            if (effectiveMask.left > 0.01) {
              const xLine = -halfW + (drawW * effectiveMask.left) / 100;
              ctx.moveTo(xLine, -span); ctx.lineTo(xLine, span);
            }
            if (effectiveMask.right > 0.01) {
              const xLine = halfW - (drawW * effectiveMask.right) / 100;
              ctx.moveTo(xLine, -span); ctx.lineTo(xLine, span);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
        applyLocalTransform(totalRotRad);
      }
    }
    ctx.filter = 'none';

    if (clip.transitionIn === 'flash' && inRaw < 1) {
      ctx.fillStyle = `rgba(255,255,255,${(1 - inEase) * 0.85})`;
      if (clipFrameStyle && frameRadius > 0) {
        traceRoundedRectPath(ctx, -drawW / 2, -drawH / 2, drawW, drawH, frameRadius);
        ctx.fill();
      } else {
        ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
      }
    }

    // v8.0.1: frameStyle の枠線（矩形の内側に収まるよう半分内寄せで描く）
    if (clipFrameStyle && clipFrameStyle.borderWidth > 0) {
      const bw = Math.min(clipFrameStyle.borderWidth, drawW, drawH);
      ctx.save();
      ctx.strokeStyle = clipFrameStyle.borderColor;
      ctx.lineWidth = bw;
      traceRoundedRectPath(
        ctx,
        -drawW / 2 + bw / 2,
        -drawH / 2 + bw / 2,
        drawW - bw,
        drawH - bw,
        Math.max(0, frameRadius - bw / 2)
      );
      ctx.stroke();
      ctx.restore();
    }

    if (!isExport && clip.id === selectedClipId) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3 / Math.max(0.2, sc);
      ctx.setLineDash([10, 6]);
      if (effectiveTextStyle) {
        const repX = Math.max(1, Math.min(12, Math.round(Number(effectiveTextStyle.repeatX ?? 1) || 1)));
        const repY = Math.max(1, Math.min(12, Math.round(Number(effectiveTextStyle.repeatY ?? 1) || 1)));
        const hasMarq = Math.abs(Number(effectiveTextStyle.marqueeSpeed || 0)) >= 0.5;
        if (repX > 1 || repY > 1 || hasMarq) {
          const b = measureStyledTextBounds(ctx, effectiveTextStyle);
          const boxW = repX > 1 || hasMarq ? stageW * 0.96 : Math.min(stageW * 0.96, b.width + 24);
          const boxH = Math.min(stageH * 0.94, Math.max(80, b.height * repY + 24));
          ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
        } else {
          const b = measureStyledTextBounds(ctx, effectiveTextStyle);
          const boxW = Math.min(stageW * 0.94, Math.max(120, b.width + 28));
          const boxH = Math.min(stageH * 0.90, Math.max(72, b.height + 24));
          ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
        }
      } else {
        ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
      }
      if (Math.abs(pivotOffX) > 0.1 || Math.abs(pivotOffY) > 0.1) {
        ctx.setLineDash([]);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.5 / Math.max(0.2, sc);
        const r = 10 / Math.max(0.2, sc);
        ctx.beginPath();
        ctx.moveTo(pivotOffX - r, pivotOffY);
        ctx.lineTo(pivotOffX + r, pivotOffY);
        ctx.moveTo(pivotOffX, pivotOffY - r);
        ctx.lineTo(pivotOffX, pivotOffY + r);
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  // v6.16.1: Pre-scan rig shadow metadata (receiveShadow / shadowGroup / multiply)
  const rigShadowMeta = new Map();
  for (const clip of sortedClips) {
    if (clip.isRig || clip.hidden) continue;
    const sRig = findShadowRig(clip);
    if (!sRig) continue;
    let meta = rigShadowMeta.get(sRig.id);
    if (!meta) {
      const lt = normalizeRigLight(sRig.rigLight);
      meta = { light: lt, usesMask: lt.blendMode === 'multiply', groups: new Set() };
      rigShadowMeta.set(sRig.id, meta);
    }
    if (clip.receiveShadow === false) meta.usesMask = true;
    const sg = typeof clip.shadowGroup === 'string' ? clip.shadowGroup.trim() : '';
    if (sg) {
      meta.usesMask = true;
      meta.groups.add(sg);
    }
  }

  let activeShadowMeta = null;
  // v6.17.1: 描いた範囲（不明なら全面）
  const boundsOrFull = (cw, ch) => (lastDrawBounds === null ? { x: 0, y: 0, w: cw, h: ch } : lastDrawBounds || null);
  // v6.18.8: 影の計算解像度（'lite' はプレビュー専用で半分の解像度。パーツ本体は常にフル解像度）
  const shadowK = shadowQuality === 'lite' ? 0.5 : 1;
  let sset = null; // 影の計算用キャンバス（shadowK=1 のときは shadowLayer と同じ）
  const toS = (r) => (!r ? null : shadowK === 1 ? r : srRect(r.x * shadowK, r.y * shadowK, (r.x + r.w) * shadowK, (r.y + r.h) * shadowK, sset.w, sset.h));
  const fromS = (r, cw, ch) => (!r ? null : shadowK === 1 ? r : srRect(r.x / shadowK, r.y / shadowK, (r.x + r.w) / shadowK, (r.y + r.h) / shadowK, cw, ch));
  // フル解像度の範囲 r を、影キャンバスへ縮小して描く（shadowK=1 なら srDraw と同じ）
  const drawToS = (c, src, r) => {
    if (!r) return;
    if (shadowK === 1) c.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    else c.drawImage(src, r.x, r.y, r.w, r.h, r.x * shadowK, r.y * shadowK, r.w * shadowK, r.h * shadowK);
  };
  // 影キャンバスの範囲 rs を、フル解像度へ拡大して描く
  const drawFromS = (c, src, rs) => {
    if (!rs) return;
    if (shadowK === 1) c.drawImage(src, rs.x, rs.y, rs.w, rs.h, rs.x, rs.y, rs.w, rs.h);
    else c.drawImage(src, rs.x, rs.y, rs.w, rs.h, rs.x / shadowK, rs.y / shadowK, rs.w / shadowK, rs.h / shadowK);
  };
  // v6.18.8: 同じリグの続き（ひと続きの描画）の中で、このクリップより後に影を落とすパーツがあるか。
  // 無ければ「影を受ける範囲」「影グループ」の記録は以後読まれないので更新を省く（結果は同じ）。
  const needMaskAfter = new Array(sortedClips.length).fill(false);
  {
    let runRig;
    let later = false;
    for (let i = sortedClips.length - 1; i >= 0; i--) {
      const c = sortedClips[i];
      const r = findShadowRig(c);
      if (r !== runRig) {
        runRig = r;
        later = false;
      }
      needMaskAfter[i] = later;
      if (r && c.castShadow && !c.isRig && !c.hidden) later = true;
    }
  }
  // 内訳：前のクリップの処理時間を、そのクリップの種類に振り分ける
  let profT = renderProfile.on ? profNow() : 0;
  let profKind = null;
  const profClose = () => {
    if (!renderProfile.on || !profKind) return;
    const n = profNow();
    const dt = n - profT;
    const M = renderProfile.ms;
    if (profKind === 'cast') {
      M.castBody += profBodyMs;
      M.castShadow += Math.max(0, dt - profBodyMs);
      renderProfile.casters += 1;
    } else M[profKind] += dt;
    profT = n;
    profKind = null;
    profBodyMs = 0;
  };
  for (let ci = 0; ci < sortedClips.length; ci++) {
    const clip = sortedClips[ci];
    const shadowRig = findShadowRig(clip);
    if (renderProfile.on) {
      profClose();
      profT = profNow();
      profKind = shadowRig ? (clip.castShadow && !clip.isRig && !clip.hidden ? 'cast' : 'rigBody') : 'plain';
    }
    if (shadowRig !== activeShadowRig) {
      flushShadowLayer();
      activeShadowMeta = null;
      if (shadowRig) {
        const cw = mainCtx.canvas.width;
        const ch = mainCtx.canvas.height;
        shadowLayer = getShadowLayerSet(cw, ch);
        sset = shadowK === 1 ? shadowLayer : getShadowLayerSet(Math.max(1, Math.ceil(cw * shadowK)), Math.max(1, Math.ceil(ch * shadowK)));
        srClear(shadowLayer, 'layer', shadowLayer.layerCtx, shadowBaseT);
        activeShadowRig = shadowRig;
        activeShadowMeta = rigShadowMeta.get(shadowRig.id) || {
          light: normalizeRigLight(shadowRig.rigLight),
          usesMask: false,
          groups: new Set(),
        };
        if (activeShadowMeta.usesMask) {
          srClear(sset, 'recvMask', sset.recvMaskCtx, null);
          for (const gName of activeShadowMeta.groups) {
            const gm = getShadowGroupMask(sset, gName);
            srResetCtx(gm.ctx);
            if (gm.dirty) gm.ctx.clearRect(gm.dirty.x, gm.dirty.y, gm.dirty.w, gm.dirty.h);
            gm.dirty = null;
          }
        }
        ctx = shadowLayer.layerCtx;
      }
    }

    // v6.16.1: Full masked shadow pipeline (receiveShadow / shadowGroup / multiply)
    if (shadowRig && activeShadowMeta?.usesMask && !clip.isRig && !clip.hidden) {
      const cw = mainCtx.canvas.width;
      const ch = mainCtx.canvas.height;
      const sx = shadowSX;
      const sy = shadowSY;
      const light = activeShadowMeta.light;
      const cg = typeof clip.shadowGroup === 'string' ? clip.shadowGroup.trim() : '';
      const D = shadowLayer.dirty;
      const DS = sset.dirty;

      srClear(shadowLayer, 'part', shadowLayer.partCtx, shadowBaseT);
      ctx = shadowLayer.partCtx;
      drawClipBody(clip);
      const pr = boundsOrFull(cw, ch);
      D.part = pr;
      if (!pr) {
        ctx = shadowLayer.layerCtx;
        continue;
      }
      const prS = toS(pr);

      const lctx = shadowLayer.layerCtx;
      lctx.save();
      lctx.setTransform(1, 0, 0, 1, 0, 0);

      if (clip.castShadow && prS) {
        const rad = (light.angle * Math.PI) / 180;
        const dx = -Math.sin(rad) * light.distance * sx;
        const dy = Math.cos(rad) * light.distance * sy;
        const blurPx = light.blur > 0.05 ? light.blur * Math.max(sx, sy) : 0;
        const blurPad = blurPx > 0 ? Math.ceil(blurPx * 3) + 2 : 1;
        // 影が出る範囲 = パーツ範囲をずらしてぼかし分広げたもの
        const sr = srExpand(srRect(pr.x + dx, pr.y + dy, pr.x + pr.w + dx, pr.y + pr.h + dy, cw, ch), blurPad, blurPad, cw, ch);
        const srS = toS(sr);

        // 1. Tinted silhouette of the casting part
        const tctx = sset.tintCtx;
        srClear(sset, 'tint', tctx);
        drawToS(tctx, shadowLayer.part, pr);
        srClipped(tctx, prS, () => {
          tctx.globalCompositeOperation = 'source-in';
          tctx.fillStyle = light.color;
          tctx.fillRect(prS.x, prS.y, prS.w, prS.h);
        });
        tctx.globalCompositeOperation = 'source-over';
        DS.tint = prS;

        // 2a. Render blurred, shifted shadow on dedicated blurBuf (Safari-safe: never mix ctx.filter with destination-in/out on the same canvas)
        const bctx = sset.blurBufCtx;
        srClear(sset, 'blurBuf', bctx);
        // ぼかしは影の範囲でクリップして実行（全面ぼかしを避ける。範囲外は元々透明）
        srClipped(bctx, srS, () => {
          bctx.globalAlpha = light.opacity;
          blurShadowDraw(bctx, sset.tint, prS, dx * shadowK, dy * shadowK, blurPx * shadowK);
        });
        bctx.filter = 'none';
        bctx.globalAlpha = 1;
        DS.blurBuf = srS;

        // 2b. Clip shadow by recvMask and punch out same shadowGroup on clean filter='none' shadowBuf
        const sctx = sset.shadowBufCtx;
        srClear(sset, 'shadowBuf', sctx);
        srDraw(sctx, sset.blurBuf, srS);
        srClipped(sctx, srS, () => {
          sctx.globalCompositeOperation = 'destination-in';
          srDraw(sctx, sset.recvMask, srS);
        });
        if (cg && activeShadowMeta.groups.has(cg)) {
          const gm = getShadowGroupMask(sset, cg);
          sctx.globalCompositeOperation = 'destination-out';
          srDraw(sctx, gm.canvas, srS);
        }
        sctx.globalCompositeOperation = 'source-over';
        DS.shadowBuf = srS;

        // 3. Composite shadow onto rig layer (Safari-safe multiply via blendBuf + source-atop so transparent areas never bleed)
        const outR = shadowK === 1 ? sr : fromS(srS, cw, ch);
        lctx.globalAlpha = 1;
        lctx.filter = 'none';
        if (light.blendMode === 'multiply') {
          const mctx = shadowLayer.blendBufCtx;
          srClear(shadowLayer, 'blendBuf', mctx);
          srDraw(mctx, shadowLayer.layer, outR);
          mctx.globalCompositeOperation = 'multiply';
          drawFromS(mctx, sset.shadowBuf, srS);
          mctx.globalCompositeOperation = 'source-over';
          D.blendBuf = outR;
          lctx.globalCompositeOperation = 'source-atop';
          srDraw(lctx, shadowLayer.blendBuf, outR);
        } else {
          lctx.globalCompositeOperation = 'source-atop';
          drawFromS(lctx, sset.shadowBuf, srS);
        }
      }

      // 4. Draw part body onto rig layer
      lctx.filter = 'none';
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = clip.blendMode || 'source-over'; // v8.1.12: fastMode でも反映
      srDraw(lctx, shadowLayer.part, pr);
      lctx.restore();
      D.layer = srUnion(D.layer, pr);

      if (needMaskAfter[ci] && prS) {
        // 5. Update receiver mask (add if receiveShadow !== false, punch out if receiveShadow === false)
        const rctx = sset.recvMaskCtx;
        srResetCtx(rctx);
        rctx.globalCompositeOperation = clip.receiveShadow === false ? 'destination-out' : 'source-over';
        drawToS(rctx, shadowLayer.part, pr);
        if (clip.receiveShadow !== false) DS.recvMask = srUnion(DS.recvMask, prS);

        // 6. Update per-group topmost-visibility masks
        for (const gName of activeShadowMeta.groups) {
          const gm = getShadowGroupMask(sset, gName);
          srResetCtx(gm.ctx);
          gm.ctx.globalCompositeOperation = cg === gName ? 'source-over' : 'destination-out';
          drawToS(gm.ctx, shadowLayer.part, pr);
          if (cg === gName) gm.dirty = srUnion(gm.dirty, prS);
        }
      }

      ctx = lctx;
      continue;
    }

    // Fast path (no receiveShadow=false, no shadowGroup, normal blendMode)
    if (shadowRig && clip.castShadow && !clip.isRig && !clip.hidden) {
      const cw = mainCtx.canvas.width;
      const ch = mainCtx.canvas.height;
      const sx = shadowSX;
      const sy = shadowSY;
      const D = shadowLayer.dirty;
      srClear(shadowLayer, 'part', shadowLayer.partCtx, shadowBaseT);
      ctx = shadowLayer.partCtx;
      drawClipBody(clip);
      const pr = boundsOrFull(cw, ch);
      D.part = pr;
      if (!pr) {
        ctx = shadowLayer.layerCtx;
        continue;
      }
      const light = normalizeRigLight(shadowRig.rigLight);
      const rad = (light.angle * Math.PI) / 180;
      const dx = -Math.sin(rad) * light.distance * sx;
      const dy = Math.cos(rad) * light.distance * sy;
      const blurPx = light.blur > 0.05 ? light.blur * Math.max(sx, sy) : 0;
      const blurPad = blurPx > 0 ? Math.ceil(blurPx * 3) + 2 : 1;
      const sr = srExpand(srRect(pr.x + dx, pr.y + dy, pr.x + pr.w + dx, pr.y + pr.h + dy, cw, ch), blurPad, blurPad, cw, ch);
      const prS = toS(pr);
      // 影シルエット（パーツの形をライト色で塗りつぶし）
      const tctx = sset.tintCtx;
      srClear(sset, 'tint', tctx);
      drawToS(tctx, shadowLayer.part, pr);
      srClipped(tctx, prS, () => {
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = light.color;
        tctx.fillRect(prS.x, prS.y, prS.w, prS.h);
      });
      tctx.globalCompositeOperation = 'source-over';
      sset.dirty.tint = prS;
      const lctx = shadowLayer.layerCtx;
      lctx.save();
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      if (shadowK === 1) {
        srClipped(lctx, sr, () => {
          lctx.globalCompositeOperation = 'source-atop';
          lctx.globalAlpha = light.opacity;
          blurShadowDraw(lctx, shadowLayer.tint, pr, dx, dy, blurPx);
        });
      } else if (prS) {
        // 半分の解像度でぼかしてから拡大して重ねる
        const srS = toS(sr);
        const bctx = sset.blurBufCtx;
        srClear(sset, 'blurBuf', bctx);
        srClipped(bctx, srS, () => {
          blurShadowDraw(bctx, sset.tint, prS, dx * shadowK, dy * shadowK, blurPx * shadowK);
        });
        bctx.filter = 'none';
        sset.dirty.blurBuf = srS;
        lctx.globalCompositeOperation = 'source-atop';
        lctx.globalAlpha = light.opacity;
        drawFromS(lctx, sset.blurBuf, srS);
      }
      lctx.filter = 'none';
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = 'source-over';
      srDraw(lctx, shadowLayer.part, pr);
      lctx.restore();
      D.layer = srUnion(D.layer, pr);
      ctx = lctx;
      continue;
    }
    drawClipBody(clip);
    if (shadowRig && shadowLayer && ctx === shadowLayer.layerCtx) {
      // 影を落とさないパーツはリグレイヤーへ直接描かれる → その範囲を dirty に足す
      const cw = mainCtx.canvas.width;
      const ch = mainCtx.canvas.height;
      shadowLayer.dirty.layer = srUnion(shadowLayer.dirty.layer, boundsOrFull(cw, ch));
    }
  }
  profClose();
  flushShadowLayer();

  if (!isExport) {
    const sel = clips.find((c) => c.id === selectedClipId);
    if (sel && sel.keyframes && sel.keyframes.length >= 2) {
      const kfs = [...sel.keyframes].sort((a, b) => a.time - b.time);
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      kfs.forEach((kf, idx) => {
        const px = stageW / 2 + kf.x;
        const py = stageH / 2 + kf.y;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      kfs.forEach((kf) => {
        const px = stageW / 2 + kf.x;
        const py = stageH / 2 + kf.y;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#0ea5e9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.fillRect(-7, -7, 14, 14);
        ctx.strokeRect(-7, -7, 14, 14);
        ctx.restore();
      });
      ctx.restore();
    }

    if (snapGuides?.x) {
      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(stageW / 2, 0);
      ctx.lineTo(stageW / 2, stageH);
      ctx.stroke();
      ctx.restore();
    }
    if (snapGuides?.y) {
      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, stageH / 2);
      ctx.lineTo(stageW, stageH / 2);
      ctx.stroke();
      ctx.restore();
    }

  }
  if (showSafeZone) {
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(36, 140, stageW - 140, stageH - 390);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.75)';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('SNS SAFE ZONE', 48, 168);
    ctx.restore();
  }
  ctx.restore();
}


// v8.1.10: AI確認用動画の上下の帯はステージの外に付ける（絵を隠さない）。
// 帯の高さはステージ論理寸法の 720px 幅基準の値（上=時刻・小節・クリップ
// 176 + 状態の印 88、下=音量・波形・版 112）に出力倍率を掛けて偶数丸め。
// computeExportPlan / exportCanvasAnimatedImage と renderAiDebugHud が
// この関数の同じ値を使う（片方だけ変えないこと）。
export const AI_HUD_TOP_BASE_PX = 176;
export const AI_HUD_MARK_BASE_PX = 88;
export const AI_HUD_BOTTOM_BASE_PX = 112;
export function computeAiHudBands(outWidth, stageWidth) {
  const s = Math.max(0.01, Number(outWidth) || 0) / Math.max(1, Number(stageWidth) || STAGE_WIDTH);
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return {
    scale: s,
    top: even((AI_HUD_TOP_BASE_PX + AI_HUD_MARK_BASE_PX) * s),
    bottom: even(AI_HUD_BOTTOM_BASE_PX * s),
  };
}

export function renderAiDebugHud({
  ctx,
  width,
  height,
  currentTime,
  duration = 0,
  clips = [],
  deckMap = {},
  mutedLanes = [false, false, false, false],
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  bpm = 128,
  beatOffset = 0,
  audioData = null,
  audioLevel = 0,
  appVersion = APP_VERSION,
  textOnly = false,
  // v8.1.10: bands = computeAiHudBands(...) を渡すと「外付け」レイアウト。
  // キャンバスの高さ = 上の帯 + ステージ + 下の帯 で、帯はステージに重ならない。
  // 呼び出し側がステージを y = bands.top に描いておくこと。省略時は従来どおり
  // ステージの上に重ね描きする（状態の印の行は出さない）。
  bands = null,
  stateMark = null,
}) {
  const outside = Boolean(bands && bands.top > 0 && bands.bottom > 0);
  const s = outside ? bands.scale : width / STAGE_WIDTH; // scales cleanly for both 360x640 and 720x1280
  ctx.save();
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // --- TOP TELEMETRY BANNER ---
  const topH = outside ? bands.top : Math.round(176 * s);
  ctx.fillStyle = outside ? '#09090b' : 'rgba(9, 9, 11, 0.88)';
  ctx.fillRect(0, 0, width, topH);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = Math.max(1.5, 2 * s);
  // v8.1.10: 外付けでは境界線を帯の内側に引く（線の半分がステージへはみ出さないように）
  const topLineY = outside ? topH - ctx.lineWidth / 2 : topH;
  ctx.beginPath();
  ctx.moveTo(0, topLineY);
  ctx.lineTo(width, topLineY);
  ctx.stroke();

  const safeBpm = Math.max(40, Number(bpm) || 128);
  const beatDur = 60 / safeBpm;
  const totalBeats = Math.max(0, (currentTime - (beatOffset || 0)) / beatDur);
  const barNum = Math.floor(totalBeats / 4) + 1;
  const beatInBar = (totalBeats % 4) + 1;

  // Line 1: Absolute Timecode + Bar/Beat
  ctx.fillStyle = '#38bdf8';
  ctx.font = `bold ${Math.round(24 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    `T:${currentTime.toFixed(2)}s / ${Number(duration || 0).toFixed(2)}s`,
    Math.round(14 * s),
    Math.round(10 * s)
  );

  ctx.fillStyle = '#fde047';
  ctx.textAlign = 'right';
  const barLabel = `BAR ${barNum}:${beatInBar.toFixed(1)} (${safeBpm}BPM)`;
  ctx.fillText(barLabel, width - Math.round(14 * s), Math.round(10 * s));

  // v7.0.34: 画像ON/OFF（textOnly）を常時表示する。textOnly のまま書き出された
  // 確認用動画は、見た目では通常の書き出しと区別できず、受け取り側のAIが
  // 絵のない前提で演出を判断してしまう事故があったため、BAR表示の左隣に出す。
  const imgLabel = textOnly ? 'IMG:OFF' : 'IMG:ON';
  ctx.fillStyle = textOnly ? '#f87171' : '#4ade80';
  ctx.fillText(
    imgLabel,
    width - Math.round(14 * s) - ctx.measureText(barLabel).width - Math.round(12 * s),
    Math.round(10 * s)
  );
  ctx.textAlign = 'left';

  // Active Clips List (especially L2/L3/L4 foreground/subtitles)
  const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
  const soloGroupSet = Array.isArray(soloGroupIds) && soloGroupIds.length > 0 ? new Set(soloGroupIds) : null;
  const hudOrder = makeRenderOrderComparator(clips, currentTime);
  const activeClips = clips
    .filter((c) => {
      if (soloGroupSet && !soloGroupSet.has(c.groupId)) return false;
      if (hasSolo && !soloLanes[c.lane]) return false;
      if (!hasSolo && mutedLanes[c.lane]) return false;
      return currentTime >= c.startTime && currentTime <= c.endTime;
    })
    .sort((a, b) => hudOrder.keyOnly(b, a) || b.lane - a.lane || a.startTime - b.startTime);

  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(17 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  let rowY = Math.round(44 * s);
  const rowStep = Math.round(22 * s);
  const maxRows = 5;

  if (activeClips.length === 0) {
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText('[NO ACTIVE CLIPS]', Math.round(14 * s), rowY);
  } else {
    activeClips.slice(0, maxRows).forEach((c) => {
      const elapsed = Math.max(0, currentTime - c.startTime);
      const span = Math.max(0.01, c.endTime - c.startTime);
      const grpTag = c.groupId ? `G:${c.groupId} | ` : '';
      const rawTxt = c.textStyle?.text
        ? ` "${c.textStyle.text.replace(/\r?\n/g, ' ').slice(0, 14)}"`
        : '';
      const zVal = Math.round(evaluateClipZIndex(c, currentTime));
      const line = `L${c.lane + 1} Z:${zVal} ${grpTag}${c.id} [${c.startTime.toFixed(2)}-${c.endTime.toFixed(2)}s +${elapsed.toFixed(2)}s]${rawTxt}`;

      ctx.fillStyle = c.lane === 2 ? '#a5f3fc' : c.lane === 1 ? '#6ee7b7' : '#e4e4e7';
      ctx.fillText(line, Math.round(14 * s), rowY, width - Math.round(28 * s));
      rowY += rowStep;
    });
  }

  // v8.1.10: 状態の印（どのプロジェクトのどの状態か）。上の帯の最下段に3行。
  // 引き継ぎテキスト先頭の印と同じ文字列（formatAiStateMarkHudLines）を出す。
  if (outside) {
    const markTop = Math.round(AI_HUD_TOP_BASE_PX * s);
    ctx.fillStyle = 'rgba(88, 28, 135, 0.55)';
    ctx.fillRect(0, markTop, width, topH - markTop);
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.7)';
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.beginPath();
    ctx.moveTo(0, markTop);
    ctx.lineTo(width, markTop);
    ctx.stroke();
    const markLines = formatAiStateMarkHudLines(stateMark);
    const padX = Math.round(14 * s);
    const maxW = width - padX * 2;
    const fitText = (txt) => {
      if (ctx.measureText(txt).width <= maxW) return txt;
      let lo = 0;
      let hi = txt.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (ctx.measureText(`${txt.slice(0, mid)}…`).width <= maxW) lo = mid;
        else hi = mid - 1;
      }
      return `${txt.slice(0, lo)}…`;
    };
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `bold ${Math.round(24 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#f5d0fe';
    ctx.fillText(fitText(markLines[0]), padX, markTop + Math.round(6 * s));
    ctx.font = `600 ${Math.round(19 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#e4e4e7';
    ctx.fillText(fitText(markLines[1]), padX, markTop + Math.round(36 * s));
    ctx.fillStyle = '#fde68a';
    ctx.fillText(fitText(markLines[2]), padX, markTop + Math.round(61 * s));
  }

  // --- BOTTOM AUDIO WAVEFORM WINDOW (-1.5s .. +1.5s) & ENERGY METER ---
  const botH = outside ? bands.bottom : Math.round(112 * s);
  const botTop = height - botH;
  ctx.fillStyle = outside ? '#09090b' : 'rgba(9, 9, 11, 0.88)';
  ctx.fillRect(0, botTop, width, botH);
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = Math.max(1.5, 2 * s);
  const botLineY = outside ? botTop + ctx.lineWidth / 2 : botTop;
  ctx.beginPath();
  ctx.moveTo(0, botLineY);
  ctx.lineTo(width, botLineY);
  ctx.stroke();

  const energyPct = Math.round(Math.max(0, Math.min(1, audioLevel)) * 100);
  ctx.fillStyle = '#fda4af';
  ctx.font = `bold ${Math.round(17 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(`AUDIO LEVEL: ${String(energyPct).padStart(3, ' ')}%`, Math.round(14 * s), botTop + Math.round(8 * s));

  // v6.13.1: App version badge on right side of bottom banner (so exported AI sync videos clearly show version)
  const verLabel = `V-ST v${appVersion || APP_VERSION}`;
  const verReserveW = Math.round(176 * s);

  // Instant energy bar
  const barX = Math.round(212 * s);
  const barW = Math.max(Math.round(60 * s), width - barX - verReserveW);
  const barH = Math.round(14 * s);
  ctx.fillStyle = '#27272a';
  ctx.fillRect(barX, botTop + Math.round(10 * s), barW, barH);
  ctx.fillStyle = energyPct > 55 ? '#f43f5e' : energyPct > 25 ? '#fbbf24' : '#38bdf8';
  ctx.fillRect(barX, botTop + Math.round(10 * s), Math.round(barW * (energyPct / 100)), barH);

  // Version pill badge
  const badgeH = Math.round(22 * s);
  const badgeY = botTop + Math.round(6 * s);
  ctx.font = `bold ${Math.round(15 * s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const verTextW = ctx.measureText(verLabel).width;
  const badgeW = Math.round(verTextW + 16 * s);
  const badgeX = width - Math.round(14 * s) - badgeW;
  ctx.fillStyle = 'rgba(8, 51, 68, 0.92)';
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#67e8f9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(verLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + Math.round(0.5 * s));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Rolling 3-second waveform window centered on currentTime
  const peaks = audioData?.peaks || [];
  const totalDur = Math.max(0.1, audioData?.duration || duration || 1);
  if (peaks.length > 0) {
    const waveX = Math.round(14 * s);
    const waveY = botTop + Math.round(34 * s);
    const waveW = width - Math.round(28 * s);
    const waveH = Math.round(64 * s);
    const halfWin = 1.5; // +/- 1.5 seconds around playhead
    const bins = 90;
    const binW = waveW / bins;

    ctx.fillStyle = '#18181b';
    ctx.fillRect(waveX, waveY, waveW, waveH);

    for (let i = 0; i < bins; i++) {
      const sampleT = currentTime - halfWin + ((i + 0.5) / bins) * (halfWin * 2);
      if (sampleT < 0 || sampleT > totalDur) continue;
      const pIdx = Math.min(peaks.length - 1, Math.max(0, Math.floor((sampleT / totalDur) * peaks.length)));
      const amp = Math.max(0.06, peaks[pIdx] || 0);
      const hPx = Math.round(amp * (waveH - 6));
      const bx = waveX + i * binW;
      const by = waveY + (waveH - hPx) / 2;
      ctx.fillStyle = Math.abs(sampleT - currentTime) < 0.05 ? '#fde047' : 'rgba(244, 63, 94, 0.78)';
      ctx.fillRect(bx, by, Math.max(1, binW - 1), hPx);
    }

    // Center "NOW" playhead marker on rolling waveform
    const centerX = waveX + waveW / 2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, 2 * s);
    ctx.beginPath();
    ctx.moveTo(centerX, waveY);
    ctx.lineTo(centerX, waveY + waveH);
    ctx.stroke();
  }

  ctx.restore();
}
