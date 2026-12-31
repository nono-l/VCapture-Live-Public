// VERMILION STUDIO — しなるボーン（v8.4.0）
//
// 1枚の絵の中に骨の列（根元 → 先）を置き、絵そのものをなめらかに曲げる。尻尾・耳・髪の束・リボンなど。
//
// 仕組み（単一ソース。プレビュー・書き出し・AI確認用動画・並列ワーカーのすべてがこのモジュールを使う）:
// 1. compileFlexRig: 骨の点を通る曲線（芯）を作り、絵の上の格子点ごとに「芯のどこに付いているか s」を決める。
// 2. evaluateFlexAngles: 時刻 → 骨ごとの曲がり（キー＋先の遅れ）。過去の時刻の動きから計算する純粋な関数なので、
//    どの順番でシークしても、どのワーカーで描いても同じ形になる（前のコマの状態を持たない）。
// 3. poseFlexRig: 曲がりを芯に沿ってなめらかに配り、格子点の行き先を決める。
//    折り返し（絵が裏返る）が起きる手前で、その場所の曲がりを自動で抑える。
// 4. renderFlex: 格子を三角形に分けて CPU で描く。芯に直角な向きの長さは変わらないので、線の太さが保たれる。
// WebGL も ctx.filter も使わない。
//
// 座標: 計算は「回転軸（アンカー）を原点にしたクリップ内の描画px」（assetMorph.js と同じ）。
//       保存する骨の点は絵の中心を 0 とした %（anchorX / anchorY と同じ単位）。

import { getMorphSource, newMorphCanvas } from './assetMorph.js?ver=8.4.2';

export const FLEX_MIN_BONES = 1;
export const FLEX_MAX_BONES = 10;
export const FLEX_DEFAULT_BONES = 5;
export const FLEX_LAG_DEFAULTS = { enabled: false, amount: 1, sec: 0.18, bounce: 0.3 };
const BEND_MAX_DEG = 180; // 骨1本あたり
export const FLEX_STRETCH_MIN = 0.5;
export const FLEX_STRETCH_MAX = 1.6;
export const FLEX_MAX_ALT = 4;
export const FLEX_ALT_BLEND = 0; // 入れ替わりの途中の幅（度）。0 はその場で切り替える
const EASINGS = new Set(['step', 'linear', 'easeIn', 'easeOut', 'easeInOut', 'expoOut', 'backOut', 'quartOut', 'cubicOut']);

const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, fallback) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const roundTo = (v, k) => Math.round(v * k) / k || 0; // -0 を出さない
const RAD = Math.PI / 180;

// ------------------------------------------------------------------
// 設定の正規化
// ------------------------------------------------------------------
/** 骨の曲がりの配列を n 本ぶんに揃える（足りない所は 0、数でない所も 0）。 */
export function normalizeFlexBends(list, n) {
  const src = Array.isArray(list) ? list : [];
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = roundTo(clampNum(num(src[i], 0), -BEND_MAX_DEG, BEND_MAX_DEG), 100);
  return out;
}

const normalizeStretch = (v) => roundTo(clampNum(num(v, 1), FLEX_STRETCH_MIN, FLEX_STRETCH_MAX), 1000);

/** クリップの flexBone。骨の点が2つ以上無ければ null（＝従来どおりの描画）。 */
export function normalizeFlexBone(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.points)) return null;
  const points = [];
  for (const p of raw.points) {
    const x = num(Array.isArray(p) ? p[0] : p?.x, NaN);
    const y = num(Array.isArray(p) ? p[1] : p?.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const q = { x: roundTo(clampNum(x, -100, 100), 100), y: roundTo(clampNum(y, -100, 100), 100) };
    const last = points[points.length - 1];
    if (last && Math.hypot(last.x - q.x, last.y - q.y) < 0.2) continue; // 同じ場所の点は1つにする
    points.push(q);
    if (points.length > FLEX_MAX_BONES) break;
  }
  if (points.length < FLEX_MIN_BONES + 1) return null;
  const n = points.length - 1;
  const out = { enabled: raw.enabled !== false, points };
  const bends = normalizeFlexBends(raw.bends, n);
  if (bends.some((b) => b !== 0)) out.bends = bends;
  const stretch = normalizeStretch(raw.stretch);
  if (stretch !== 1) out.stretch = stretch;
  if (Array.isArray(raw.keys)) {
    const keys = [];
    raw.keys.forEach((k, i) => {
      if (!k || typeof k !== 'object') return;
      const time = num(k.time, NaN);
      if (!Number.isFinite(time)) return;
      const key = { time: roundTo(clampNum(time, -60, 36000), 10000), bends: normalizeFlexBends(k.bends, n) };
      const ks = normalizeStretch(k.stretch);
      if (ks !== 1) key.stretch = ks;
      if (EASINGS.has(k.easing) && k.easing !== 'easeInOut') key.easing = k.easing;
      keys.push([key, i]);
    });
    keys.sort((a, b) => a[0].time - b[0].time || a[1] - b[1]);
    const uniq = [];
    for (const [k] of keys) {
      if (uniq.length && k.time - uniq[uniq.length - 1].time < 0.0005) uniq[uniq.length - 1] = k; // 同じ時刻は後の指定を使う
      else uniq.push(k);
    }
    if (uniq.length) out.keys = uniq;
  }
  if (raw.lag && typeof raw.lag === 'object' && !Array.isArray(raw.lag)) {
    const lag = {
      enabled: raw.lag.enabled !== false,
      amount: roundTo(clampNum(num(raw.lag.amount, FLEX_LAG_DEFAULTS.amount), 0, 3), 100),
      sec: roundTo(clampNum(num(raw.lag.sec, FLEX_LAG_DEFAULTS.sec), 0.03, 1), 1000),
      bounce: roundTo(clampNum(num(raw.lag.bounce, FLEX_LAG_DEFAULTS.bounce), 0, 1), 100),
    };
    // 分割・切り出しの切れ目で、遅れの続きを引き継ぐための値（利用者は触らない）
    if (Array.isArray(raw.lag.start)) {
      const start = normalizeFlexBends(raw.lag.start, n);
      if (start.some((v) => v !== 0)) lag.start = start;
    }
    out.lag = lag;
  }
  const alt = normalizeFlexAlt(raw.alt, n);
  if (alt.length) out.alt = alt;
  return out;
}

/**
 * v8.4.1: 曲がりに合わせて出す別の絵（立った耳など）。
 * { assetId, below | above, bones?, blend?, points, anchorX, anchorY, rest? }
 */
function normalizeFlexAlt(raw, n) {
  const out = [];
  for (const a of Array.isArray(raw) ? raw : []) {
    if (!a || typeof a !== 'object' || !a.assetId) continue;
    const below = num(a.below, NaN);
    const above = num(a.above, NaN);
    if (!Number.isFinite(below) && !Number.isFinite(above)) continue;
    const own = normalizeFlexBone({ points: a.points });
    if (!own) continue;
    const e = { assetId: String(a.assetId) };
    const deg = (v) => roundTo(clampNum(v, -BEND_MAX_DEG * FLEX_MAX_BONES, BEND_MAX_DEG * FLEX_MAX_BONES), 100);
    if (Number.isFinite(below)) e.below = deg(below);
    else e.above = deg(above);
    const bones = Math.round(num(a.bones, n));
    if (bones >= 1 && bones < n) e.bones = bones;
    const blend = roundTo(clampNum(num(a.blend, FLEX_ALT_BLEND), 0, 180), 100);
    if (blend !== FLEX_ALT_BLEND) e.blend = blend;
    e.points = own.points;
    e.anchorX = roundTo(clampNum(num(a.anchorX, own.points[0].x), -100, 100), 100);
    e.anchorY = roundTo(clampNum(num(a.anchorY, own.points[0].y), -100, 100), 100);
    if (Array.isArray(a.rest)) e.rest = normalizeFlexBends(a.rest, own.points.length - 1);
    out.push(e);
    if (out.length >= FLEX_MAX_ALT) break;
  }
  return out;
}

/** 設定の中の別の絵の素材 ID（未使用削除・保存・取り込みで「使用中」と数えるため）。 */
export function flexAltAssetIds(clip) {
  const list = clip?.flexBone?.alt;
  return Array.isArray(list) ? list.map((a) => a?.assetId).filter(Boolean).map(String) : [];
}
/** 別の絵の素材 ID を付け替える。map: (id) => 新しい id */
export function remapFlexAltAssets(flexBone, map) {
  if (!flexBone || !Array.isArray(flexBone.alt)) return flexBone;
  return { ...flexBone, alt: flexBone.alt.map((a) => (a?.assetId ? { ...a, assetId: map(a.assetId) } : a)) };
}

/** ポーズに保存する形 { bends, stretch? }。曲がりも伸びも無ければ null。 */
export function normalizeFlexShape(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.bends)) return null;
  const n = clampNum(raw.bends.length, FLEX_MIN_BONES, FLEX_MAX_BONES);
  const out = { bends: normalizeFlexBends(raw.bends, n) };
  const st = normalizeStretch(raw.stretch);
  if (st !== 1) out.stretch = st;
  return out;
}

/** 骨の本数が違う形を、合計の曲がりを保ったまま n 本ぶんに配り直す。 */
export function resampleFlexBends(bends, n) {
  const m = bends.length;
  if (m === n) return bends.slice();
  const at = (f) => {
    const x = clampNum(f * m, 0, m);
    let sum = 0;
    for (let i = 0; i < m; i++) sum += bends[i] * clampNum(x - i, 0, 1);
    return sum;
  };
  const out = [];
  for (let i = 0; i < n; i++) out.push(at((i + 1) / n) - at(i / n));
  return out;
}

/** relT に形 { bends, stretch } のキーを打った flexBone を返す（近くのキーは置き換える）。 */
export function stampFlexKey(raw, relT, shape, easing = undefined) {
  const cfg = normalizeFlexBone(raw);
  if (!cfg || !shape) return raw;
  const n = cfg.points.length - 1;
  const near = (cfg.keys || []).find((k) => Math.abs(k.time - relT) <= 0.03);
  const key = {
    time: Math.max(0, relT),
    bends: resampleFlexBends(shape.bends || [0], n),
    stretch: shape.stretch || 1,
    easing: easing || near?.easing,
  };
  return normalizeFlexBone({ ...cfg, keys: [...(cfg.keys || []).filter((k) => k !== near && Math.abs(k.time - relT) > 0.03), key] });
}

const normCache = new WeakMap();
/** 正規化済みの設定（同じオブジェクトなら使い回す）。 */
export function getFlexConfig(clip) {
  const raw = clip?.flexBone;
  if (!raw || typeof raw !== 'object') return null;
  let hit = normCache.get(raw);
  if (hit === undefined) {
    hit = normalizeFlexBone(raw);
    normCache.set(raw, hit);
  }
  return hit;
}

/**
 * このクリップの絵を曲げて描くか。骨を置いただけで曲がりも遅れも無いクリップは false
 * （従来の描画をそのまま通り、画素も変わらない）。
 */
export function clipUsesFlexBone(clip) {
  const cfg = getFlexConfig(clip);
  if (!cfg || !cfg.enabled || clip.isRig || clip.textStyle || clip.shapeStyle) return false;
  if (cfg.lag?.enabled && cfg.lag.amount > 0) return true;
  if (cfg.alt) return true;
  if (cfg.keys) return cfg.keys.some((k) => k.stretch || k.bends.some((b) => b !== 0));
  return Boolean(cfg.bends || cfg.stretch);
}

// ------------------------------------------------------------------
// 時刻 → 骨ごとの曲がり
// ------------------------------------------------------------------
/** キーから relT（クリップ先頭からの秒）の形を求める: { bends: 度・骨ごと, stretch: 伸び }。遅れは含まない。 */
export function evaluateFlexKeys(cfg, relT, applyEasing) {
  const n = cfg.points.length - 1;
  const keys = cfg.keys;
  if (!keys) return { bends: cfg.bends || new Array(n).fill(0), stretch: cfg.stretch || 1 };
  const whole = (k) => ({ bends: k.bends, stretch: k.stretch || 1 });
  if (relT <= keys[0].time) return whole(keys[0]);
  if (relT >= keys[keys.length - 1].time) return whole(keys[keys.length - 1]);
  let lo = 0;
  let hi = keys.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (keys[m].time <= relT) lo = m;
    else hi = m;
  }
  const a = keys[lo];
  const b = keys[hi];
  const t = applyEasing((relT - a.time) / Math.max(0.0001, b.time - a.time), b.easing || 'easeInOut');
  const bends = new Array(n);
  for (let i = 0; i < n; i++) bends[i] = a.bends[i] + (b.bends[i] - a.bends[i]) * t;
  return { bends, stretch: (a.stretch || 1) + ((b.stretch || 1) - (a.stretch || 1)) * t };
}

// 先の遅れ: 骨ごとに「ばねで根元に付いてくる」動きの応答を、過去の時刻の重み付き平均で表す。
// 重みの合計は 1 なので、止まっていれば遅れは 0 になる。
const LAG_TAPS = 36;
const lagCache = new Map();
function lagKernel(n, sec, bounce) {
  const key = `${n}|${sec}|${bounce}`;
  const hit = lagCache.get(key);
  if (hit) return hit;
  const zeta = 1 - 0.78 * bounce;
  const omegas = [];
  let window = 0;
  for (let i = 0; i < n; i++) {
    const delay = (sec * (i + 1)) / n; // 先の骨ほど遅れる
    const w = (2 * Math.sqrt(zeta)) / delay;
    omegas.push(w);
    window = Math.max(window, 6 / (zeta * w));
  }
  window = Math.min(3, window);
  const taus = new Float64Array(LAG_TAPS + 1);
  for (let k = 0; k <= LAG_TAPS; k++) taus[k] = window * (k / LAG_TAPS) ** 2;
  const weights = omegas.map((w) => {
    const wd = w * Math.sqrt(Math.max(0, 1 - zeta * zeta));
    const h = (t) => (wd > 1e-3 * w ? ((w * w) / wd) * Math.exp(-zeta * w * t) * Math.sin(wd * t) : w * w * t * Math.exp(-w * t));
    const out = new Float64Array(LAG_TAPS + 1);
    let sum = 0;
    // 時刻の間は直線で補間したとみなして積分する（動きの角が重みの間をなめらかに移る）
    for (let k = 0; k < LAG_TAPS; k++) {
      const a = taus[k];
      const span = taus[k + 1] - a;
      const SUB = 12;
      for (let j = 0; j < SUB; j++) {
        const f = (j + 0.5) / SUB;
        const v = (h(a + span * f) * span) / SUB;
        out[k] += v * (1 - f);
        out[k + 1] += v * f;
        sum += v;
      }
    }
    for (let k = 0; k <= LAG_TAPS; k++) out[k] /= sum;
    return out;
  });
  const kernel = { taus, weights, window };
  lagCache.set(key, kernel);
  if (lagCache.size > 64) lagCache.delete(lagCache.keys().next().value);
  return kernel;
}

const LAG_CAP = 80 * RAD; // 遅れだけで根元から曲がる上限（行き過ぎ防止。なめらかに頭打ちにする）
const softCap = (v, cap) => cap * Math.tanh(v / cap);

/** relT での「遅れの分」（根元から骨 i の先までの角度の差・度）。matrixAt(dt) は dt 秒だけずらした時刻の世界行列。 */
function lagOffsets(cfg, relT, matrixAt, geoPts, applyEasing) {
  const n = cfg.points.length - 1;
  const { taus, weights } = lagKernel(n, cfg.lag.sec, cfg.lag.bounce);
  const now = matrixAt(relT);
  const det = now[0] * now[3] - now[1] * now[2];
  const ang = new Float64Array(n);
  const mx = new Float64Array(n);
  const my = new Float64Array(n);
  const keyed = Boolean(cfg.keys);
  if (Math.abs(det) > 1e-9) {
    let prev = 0;
    for (let k = 0; k <= LAG_TAPS; k++) {
      const t = relT - taus[k];
      const m = k === 0 ? now : matrixAt(t);
      // いまの根元の座標から見た、過去の根元の向きと位置
      const ax = (now[3] * m[0] - now[2] * m[1]) / det;
      const ay = (now[0] * m[1] - now[1] * m[0]) / det;
      let a = Math.atan2(ay, ax);
      while (a - prev > Math.PI) a -= Math.PI * 2;
      while (a - prev < -Math.PI) a += Math.PI * 2;
      prev = a;
      const ex = m[4] - now[4];
      const ey = m[5] - now[5];
      const dx = (now[3] * ex - now[2] * ey) / det;
      const dy = (now[0] * ey - now[1] * ex) / det;
      const b = keyed ? evaluateFlexKeys(cfg, t, applyEasing).bends : null;
      let cum = 0;
      for (let i = 0; i < n; i++) {
        if (b) cum += b[i] * RAD;
        const w = weights[i][k];
        ang[i] += w * (a + cum);
        mx[i] += w * dx;
        my[i] += w * dy;
      }
    }
  }
  const base = evaluateFlexKeys(cfg, relT, applyEasing).bends;
  let len = 0;
  for (let i = 0; i < n; i++) len += Math.hypot(geoPts[i + 1].x - geoPts[i].x, geoPts[i + 1].y - geoPts[i].y);
  let cum = 0;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (keyed) cum += base[i] * RAD;
    const rx = geoPts[i + 1].x - geoPts[0].x;
    const ry = geoPts[i + 1].y - geoPts[0].y;
    const r = Math.hypot(rx, ry) || 1;
    // 根元が動いた分だけ、先が元の場所に取り残される
    const cr = Math.cos(cum);
    const sr = Math.sin(cum);
    const ux = (rx * cr - ry * sr) / r;
    const uy = (rx * sr + ry * cr) / r;
    const shift = (1.2 * (ux * my[i] - uy * mx[i])) / Math.max(1, len);
    out[i] = softCap((ang[i] - cum + shift) * cfg.lag.amount, LAG_CAP) / RAD;
  }
  return out;
}

/**
 * その時刻の形: { bends: 骨ごとの曲がり（度）, stretch: 長さの倍率 }。
 * relT: クリップ先頭からの秒 / geoPts: 骨の点（描画px・軸原点）
 * matrixAt(relT): その時刻のクリップの世界行列 [a,b,c,d,e,f]（遅れを使うときだけ呼ぶ）
 */
export function evaluateFlexAngles(cfg, relT, matrixAt, geoPts, applyEasing) {
  const n = cfg.points.length - 1;
  const shape = evaluateFlexKeys(cfg, relT, applyEasing);
  const base = shape.bends;
  if (!cfg.lag?.enabled || !(cfg.lag.amount > 0) || !matrixAt) return { bends: base.slice(), stretch: shape.stretch };
  const off = lagOffsets(cfg, relT, matrixAt, geoPts, applyEasing);
  if (cfg.lag.start && relT < cfg.lag.sec * 8) {
    // 切れ目の直前の遅れから始め、いまの計算へなめらかに戻す
    const at0 = lagOffsets(cfg, 0, matrixAt, geoPts, applyEasing);
    const q = Math.max(0, relT) / cfg.lag.sec;
    const k = (1 + 2 * q) * Math.exp(-2 * q) * (1 - clampNum(q / 8, 0, 1) ** 4);
    for (let i = 0; i < n; i++) off[i] += (cfg.lag.start[i] - at0[i]) * k;
  }
  const out = new Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    out[i] = base[i] + off[i] - prev;
    prev = off[i];
  }
  return { bends: out, stretch: shape.stretch };
}

/** 分割・切り出しの後ろ側へ渡す設定。cutT: 切る位置（クリップ先頭からの秒）。 */
export function sliceFlexBone(clip, cutT, lagAt = null) {
  const cfg = getFlexConfig(clip);
  if (!cfg) return clip?.flexBone;
  const out = { ...cfg };
  if (cfg.keys) {
    // 手前のキーも残す（切れ目の途中の形と、先の遅れの元になる動きを変えないため。時刻は負になる）
    const keep = Math.max(1, (cfg.lag?.sec || 0) * 8);
    let first = 0;
    cfg.keys.forEach((k, i) => {
      if (k.time <= cutT - keep) first = i;
    });
    out.keys = cfg.keys.slice(first).map((k) => ({ ...k, time: roundTo(k.time - cutT, 10000) }));
  }
  if (cfg.lag?.enabled && lagAt) {
    const off = lagAt(cutT);
    if (off) out.lag = { ...cfg.lag, start: off };
  }
  return normalizeFlexBone(out);
}

/** いまの遅れの分（度）。sliceFlexBone の lagAt 用。 */
export function flexLagAt(cfg, relT, matrixAt, geoPts, applyEasing) {
  if (!cfg.lag?.enabled || !(cfg.lag.amount > 0)) return null;
  const total = evaluateFlexAngles(cfg, relT, matrixAt, geoPts, applyEasing).bends;
  const base = evaluateFlexKeys(cfg, relT, applyEasing).bends;
  let cum = 0;
  return total.map((v, i) => {
    cum += v - base[i];
    return cum;
  });
}

// ------------------------------------------------------------------
// 骨組み（絵と骨の点だけで決まる。時刻に依存しない）
// ------------------------------------------------------------------
const SPINE = 96; // 芯の分割数
const GRID = 44; // 絵の長辺の格子数
const MIN_STRETCH = 0.22; // 曲がりの内側で、元の長さの何割まで縮めるか（これより縮む曲がりは抑える）

export function flexPointsToGeo(points, geo) {
  // geo.x = -w/2 - 軸のずれ なので、絵の中心は geo.x + w/2
  const cx = geo.x + geo.w / 2;
  const cy = geo.y + geo.h / 2;
  return points.map((p) => ({ x: cx + (p.x / 100) * geo.w, y: cy + (p.y / 100) * geo.h }));
}
export function geoToFlexPoint(x, y, geo) {
  return { x: ((x - geo.x - geo.w / 2) / geo.w) * 100, y: ((y - geo.y - geo.h / 2) / geo.h) * 100 };
}

// 点を通るなめらかな曲線（求心 Catmull-Rom）。点の間隔が不揃いでも輪を作らない。
function sampleSpine(pts) {
  const n = pts.length - 1;
  const raw = [];
  const knot = [0];
  const PER = 40;
  const ext = [
    { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y },
    ...pts,
    { x: 2 * pts[n].x - pts[n - 1].x, y: 2 * pts[n].y - pts[n - 1].y },
  ];
  const d = (a, b) => Math.max(1e-6, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  let len = 0;
  raw.push({ x: pts[0].x, y: pts[0].y, s: 0 });
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [ext[i], ext[i + 1], ext[i + 2], ext[i + 3]];
    const t1 = d(p0, p1);
    const t2 = t1 + d(p1, p2);
    const t3 = t2 + d(p2, p3);
    for (let j = 1; j <= PER; j++) {
      const t = t1 + ((t2 - t1) * j) / PER;
      const mix = (a, b, ta, tb) => ({ x: (a.x * (tb - t) + b.x * (t - ta)) / (tb - ta), y: (a.y * (tb - t) + b.y * (t - ta)) / (tb - ta) });
      const a1 = mix(p0, p1, 0, t1);
      const a2 = mix(p1, p2, t1, t2);
      const a3 = mix(p2, p3, t2, t3);
      const b1 = mix(a1, a2, 0, t2);
      const b2 = mix(a2, a3, t1, t3);
      const q = mix(b1, b2, t1, t2);
      const l = raw[raw.length - 1];
      len += Math.hypot(q.x - l.x, q.y - l.y);
      raw.push({ ...q, s: len });
    }
    knot.push(len);
  }
  const X = new Float64Array(SPINE + 1);
  const Y = new Float64Array(SPINE + 1);
  let k = 0;
  for (let m = 0; m <= SPINE; m++) {
    const s = (len * m) / SPINE;
    while (k < raw.length - 2 && raw[k + 1].s < s) k++;
    const a = raw[k];
    const b = raw[k + 1];
    const f = clampNum((s - a.s) / Math.max(1e-9, b.s - a.s), 0, 1);
    X[m] = a.x + (b.x - a.x) * f;
    Y[m] = a.y + (b.y - a.y) * f;
  }
  return { X, Y, len, knot };
}

// 骨 i の曲がりを芯に沿って配る割合（区間ごと、合計 1）。隣の骨へなめらかに移る山形。
function bendBasis(knot, len) {
  const n = knot.length - 1;
  const mid = [];
  for (let i = 0; i < n; i++) mid.push((knot[i] + knot[i + 1]) / 2);
  const out = [];
  for (let i = 0; i < n; i++) {
    const w = new Float64Array(SPINE);
    let sum = 0;
    for (let m = 0; m < SPINE; m++) {
      const s = ((m + 0.5) / SPINE) * len;
      let v = 0;
      if (s <= mid[i]) v = i === 0 ? 1 : clampNum((s - mid[i - 1]) / (mid[i] - mid[i - 1]), 0, 1);
      else v = i === n - 1 ? 1 : clampNum((mid[i + 1] - s) / (mid[i + 1] - mid[i]), 0, 1);
      w[m] = v;
      sum += v;
    }
    for (let m = 0; m < SPINE; m++) w[m] /= sum || 1;
    out.push(w);
  }
  return out;
}

function nearestOnSpine(X, Y, x, y) {
  let best = Infinity;
  let bs = 0;
  for (let m = 0; m < SPINE; m++) {
    const dx = X[m + 1] - X[m];
    const dy = Y[m + 1] - Y[m];
    const l2 = dx * dx + dy * dy || 1e-12;
    const f = clampNum(((x - X[m]) * dx + (y - Y[m]) * dy) / l2, 0, 1);
    const ex = x - X[m] - dx * f;
    const ey = y - Y[m] - dy * f;
    const d = ex * ex + ey * ey;
    if (d < best - 1e-9) {
      best = d;
      bs = m + f;
    }
  }
  return bs;
}

/**
 * 骨組みを作る。geo: 絵の範囲（軸原点の描画px） / pts: 骨の点（同じ座標）
 * src: 絵のある場所を知るための画素（packMorphSource の結果。無ければ全面にあるとみなす）
 */
export function compileFlexRig(geo, pts, src = null) {
  const spine = sampleSpine(pts);
  const { X, Y, len, knot } = spine;
  const h = Math.max(geo.w, geo.h) / GRID;
  const nx = Math.max(2, Math.ceil(geo.w / h));
  const ny = Math.max(2, Math.ceil(geo.h / h));
  // 絵のふちの1pxも格子に入るよう、少しだけ外へ広げる
  const m = h * 0.25;
  const x0 = geo.x - m;
  const y0 = geo.y - m;
  const gx = (geo.w + m * 2) / nx;
  const gy = (geo.h + m * 2) / ny;
  const W = nx + 1;
  const H = ny + 1;
  let S = new Float64Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) S[j * W + i] = nearestOnSpine(X, Y, x0 + i * gx, y0 + j * gy);
  // 芯の曲がりの内側で s が飛ぶ所をならす（三角形が裂けて伸びるのを防ぐ）
  for (let pass = 0; pass < 6; pass++) {
    const T = new Float64Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const a = S[j * W + i];
        const l = S[j * W + (i > 0 ? i - 1 : i)];
        const r = S[j * W + (i < W - 1 ? i + 1 : i)];
        const u = S[(j > 0 ? j - 1 : j) * W + i];
        const d = S[(j < H - 1 ? j + 1 : j) * W + i];
        T[j * W + i] = a * 0.4 + (l + r + u + d) * 0.15;
      }
    }
    S = T;
  }
  const rig = { geo, pts, len, knot, X, Y, S, nx, ny, x0, y0, gx, gy, basis: bendBasis(knot, len), lo: null, hi: null, order: null };
  const occ = flexOccupancy(rig, src);
  rig.occ = occ;
  // 場所ごとの曲がりの上限: 1 + 曲率 × g が MIN_STRETCH を下回ると、その場所の絵が潰れて裏返る
  const gMax = new Float64Array(SPINE);
  const gMin = new Float64Array(SPINE);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const near =
        (i > 0 && j > 0 && occ[(j - 1) * nx + i - 1]) ||
        (i < nx && j > 0 && occ[(j - 1) * nx + i]) ||
        (i > 0 && j < ny && occ[j * nx + i - 1]) ||
        (i < nx && j < ny && occ[j * nx + i]);
      if (!near) continue;
      const s = S[j * W + i];
      const il = Math.max(0, i - 1);
      const ir = Math.min(nx, i + 1);
      const jl = Math.max(0, j - 1);
      const jr = Math.min(ny, j + 1);
      const k = len / SPINE;
      const sx = ((S[j * W + ir] - S[j * W + il]) * k) / ((ir - il) * gx);
      const sy = ((S[jr * W + i] - S[jl * W + i]) * k) / ((jr - jl) * gy);
      if (Math.hypot(sx, sy) > 3) continue; // 芯の反対側へ飛ぶ境目（絵の無い所が普通）
      const mi = clampNum(Math.floor(s), 0, SPINE - 1);
      const f = s - mi;
      const dx = x0 + i * gx - (X[mi] + (X[mi + 1] - X[mi]) * f);
      const dy = y0 + j * gy - (Y[mi] + (Y[mi + 1] - Y[mi]) * f);
      const g = -dy * sx + dx * sy;
      for (let q = Math.max(0, mi - 3); q <= Math.min(SPINE - 1, mi + 3); q++) {
        if (g > gMax[q]) gMax[q] = g;
        if (g < gMin[q]) gMin[q] = g;
      }
    }
  }
  const blur = (a) => {
    const b = new Float64Array(SPINE);
    for (let q = 0; q < SPINE; q++) {
      let v = 0;
      let c = 0;
      for (let e = -4; e <= 4; e++) {
        const r = q + e;
        if (r < 0 || r >= SPINE) continue;
        v += a[r];
        c++;
      }
      b[q] = Math.max(a[q], v / c);
    }
    return b;
  };
  const gp = blur(gMax);
  const gn = blur(gMin.map((v) => -v));
  const soft = 6 / len; // 絵が細い所でも、これ以上きつい曲がりにはしない（約 340度/全長）× 余裕
  rig.lo = new Float64Array(SPINE);
  rig.hi = new Float64Array(SPINE);
  for (let q = 0; q < SPINE; q++) {
    rig.lo[q] = Math.min((1 - MIN_STRETCH) / Math.max(1e-6, gp[q]), soft * 3);
    rig.hi[q] = Math.min((1 - MIN_STRETCH) / Math.max(1e-6, gn[q]), soft * 3);
  }
  // 根元 → 先の順に描く（重なったら先が手前）
  const cells = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) cells.push(j * nx + i);
  const cs = (c) => {
    const i = c % nx;
    const j = (c - i) / nx;
    return S[j * W + i] + S[j * W + i + 1] + S[(j + 1) * W + i] + S[(j + 1) * W + i + 1];
  };
  cells.sort((a, b) => cs(a) - cs(b) || a - b);
  rig.order = Int32Array.from(cells);
  return rig;
}

/** 格子のます目ごとに、絵（透明でない画素）があるか。 */
function flexOccupancy(rig, src) {
  const { nx, ny, x0, y0, gx, gy, geo } = rig;
  const out = new Uint8Array(nx * ny);
  if (!src) return out.fill(1);
  if (src.empty) return out;
  const kx = src.width / geo.w;
  const ky = src.height / geo.h;
  const { p32, pw, ph, ox, oy } = src;
  for (let j = 0; j < ny; j++) {
    const ya = Math.max(0, Math.floor((y0 + j * gy - geo.y) * ky - oy - 1.5));
    const yb = Math.min(ph - 1, Math.ceil((y0 + (j + 1) * gy - geo.y) * ky - oy + 0.5));
    for (let i = 0; i < nx; i++) {
      const xa = Math.max(0, Math.floor((x0 + i * gx - geo.x) * kx - ox - 1.5));
      const xb = Math.min(pw - 1, Math.ceil((x0 + (i + 1) * gx - geo.x) * kx - ox + 0.5));
      let hit = 0;
      for (let y = ya; y <= yb && !hit; y++) {
        for (let o = y * pw + xa, e = y * pw + xb; o <= e; o++) {
          if (p32[o] >>> 24) {
            hit = 1;
            break;
          }
        }
      }
      out[j * nx + i] = hit;
    }
  }
  return out;
}

// 上限の手前から少しずつ効きを弱める（急に止まらない）
function limitBend(v, lim) {
  const a = Math.abs(v);
  const knee = lim * 0.6;
  if (a <= knee) return v;
  const room = lim - knee;
  return Math.sign(v) * (knee + room * Math.tanh((a - knee) / room));
}

/** 骨の曲がり（度）と伸び → 芯の行き先と向き。 */
export function poseFlexRig(rig, bends, stretch = 1) {
  const { X, Y, basis, len, lo, hi } = rig;
  const ds = len / SPINE;
  const A = new Float64Array(SPINE + 1); // 芯の各点の向きの変化（rad）
  const PX = new Float64Array(SPINE + 1);
  const PY = new Float64Array(SPINE + 1);
  PX[0] = X[0];
  PY[0] = Y[0];
  let wanted = 0;
  let given = 0;
  for (let m = 0; m < SPINE; m++) {
    let k = 0;
    for (let i = 0; i < basis.length; i++) k += (bends[i] || 0) * RAD * basis[i][m];
    k /= ds;
    const c = limitBend(k, k < 0 ? lo[m] : hi[m]);
    wanted += Math.abs(k);
    given += Math.abs(c);
    const mid = A[m] + (c * ds) / 2;
    A[m + 1] = A[m] + c * ds;
    const cx = (X[m + 1] - X[m]) * stretch;
    const cy = (Y[m + 1] - Y[m]) * stretch;
    const co = Math.cos(mid);
    const si = Math.sin(mid);
    PX[m + 1] = PX[m] + cx * co - cy * si;
    PY[m + 1] = PY[m] + cx * si + cy * co;
  }
  return { A, PX, PY, limited: wanted > 1e-9 ? 1 - given / wanted : 0 };
}

function applyAt(rig, pose, s, x, y, out) {
  const m = s >= SPINE ? SPINE - 1 : s | 0;
  const f = s - m;
  const cx = rig.X[m] + (rig.X[m + 1] - rig.X[m]) * f;
  const cy = rig.Y[m] + (rig.Y[m + 1] - rig.Y[m]) * f;
  const a = pose.A[m] + (pose.A[m + 1] - pose.A[m]) * f;
  const co = Math.cos(a);
  const si = Math.sin(a);
  const dx = x - cx;
  const dy = y - cy;
  out[0] = pose.PX[m] + (pose.PX[m + 1] - pose.PX[m]) * f + dx * co - dy * si;
  out[1] = pose.PY[m] + (pose.PY[m + 1] - pose.PY[m]) * f + dx * si + dy * co;
  out[2] = a;
  return out;
}

/** 絵の上の点（軸原点の描画px）が曲げた後にどこへ行くか: { x, y, rot }（rot は rad）。子パーツの追従に使う。 */
export function flexTransformPoint(rig, pose, x, y) {
  const { nx, ny, x0, y0, gx, gy, S } = rig;
  const fx = clampNum((x - x0) / gx, 0, nx - 1e-6);
  const fy = clampNum((y - y0) / gy, 0, ny - 1e-6);
  const i = fx | 0;
  const j = fy | 0;
  const u = fx - i;
  const v = fy - j;
  const o = j * (nx + 1) + i;
  const s = (S[o] * (1 - u) + S[o + 1] * u) * (1 - v) + (S[o + nx + 1] * (1 - u) + S[o + nx + 2] * u) * v;
  const out = applyAt(rig, pose, s, x, y, [0, 0, 0]);
  return { x: out[0], y: out[1], rot: out[2] };
}

/** 骨の点（関節）の、曲げた後の位置。編集画面の表示とつかむ場所に使う。 */
export function flexJointPositions(rig, pose) {
  return rig.knot.map((k) => {
    const s = clampNum((k / rig.len) * SPINE, 0, SPINE);
    const m = s >= SPINE ? SPINE - 1 : s | 0;
    const f = s - m;
    return { x: pose.PX[m] + (pose.PX[m + 1] - pose.PX[m]) * f, y: pose.PY[m] + (pose.PY[m + 1] - pose.PY[m]) * f };
  });
}

function deformGrid(rig, pose) {
  const { nx, ny, x0, y0, gx, gy, S } = rig;
  const W = nx + 1;
  const V = new Float64Array(W * (ny + 1) * 2);
  const t = [0, 0, 0];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const o = j * W + i;
      applyAt(rig, pose, S[o], x0 + i * gx, y0 + j * gy, t);
      V[o * 2] = t[0];
      V[o * 2 + 1] = t[1];
    }
  }
  return V;
}

function meshBounds(rig, V, occ) {
  const { nx } = rig;
  const W1 = nx + 1;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let c = 0; c < occ.length; c++) {
    if (!occ[c]) continue;
    const i = c % nx;
    const a = ((c - i) / nx) * W1 + i;
    for (const o of [a, a + 1, a + W1, a + W1 + 1]) {
      const x = V[o * 2];
      const y = V[o * 2 + 1];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

/** 見えている点 (x, y) が、出ている絵のどこか（スポイト用）: { x, y, part }。絵の外なら null。 */
export function flexUnmapPoint(view, x, y) {
  const name = view.b && view.w >= 0.5 ? 'b' : 'a';
  const { rig } = view[name];
  const V = viewGrids(view)[name];
  const { nx, order, x0, y0, gx, gy } = rig;
  const W = nx + 1;
  for (let q = order.length - 1; q >= 0; q--) {
    const c = order[q];
    const i = c % nx;
    const j = (c - i) / nx;
    const a = j * W + i;
    for (const [p0, p1, p2, u0, v0, u1, v1, u2, v2] of [
      [a, a + 1, a + W, 0, 0, 1, 0, 0, 1],
      [a + 1, a + W + 1, a + W, 1, 0, 1, 1, 0, 1],
    ]) {
      const ax = V[p0 * 2];
      const ay = V[p0 * 2 + 1];
      const bx = V[p1 * 2] - ax;
      const by = V[p1 * 2 + 1] - ay;
      const cx = V[p2 * 2] - ax;
      const cy = V[p2 * 2 + 1] - ay;
      const d = bx * cy - by * cx;
      if (Math.abs(d) < 1e-9) continue;
      const w1 = ((x - ax) * cy - (y - ay) * cx) / d;
      const w2 = (bx * (y - ay) - by * (x - ax)) / d;
      if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
      const w0 = 1 - w1 - w2;
      return { part: view[name], x: x0 + (i + u0 * w0 + u1 * w1 + u2 * w2) * gx, y: y0 + (j + v0 * w0 + v1 * w1 + v2 * w2) * gy };
    }
  }
  return null;
}

// ------------------------------------------------------------------
// 曲がりに合わせて別の絵に入れ替える（v8.4.1）
// ------------------------------------------------------------------
// 「見え方（view）」= いま出す絵1枚か、入れ替わりの途中の2枚:
//   { a: { rig, bends, asset }, b: 同じ形 | null, w: b の割合 0〜1, stretch }
// どちらの絵も「芯のどこか・芯からどれだけ離れているか」で場所が対応するので、2枚の格子を同じ形へ寄せながら
// 色を移す。w は曲がりの角度だけで決まる（前のコマの状態を持たない。境目で止まってもちらつかない）。

const smooth01 = (v) => {
  const x = clampNum(v, 0, 1);
  return x * x * (3 - 2 * x);
};

/** 曲がり（別の絵の番号, 割合）を選ぶ: { from: -1 か番号, to: 番号, w } / 元の絵だけなら null。 */
export function pickFlexAlt(cfg, bends) {
  const list = cfg?.alt;
  if (!list) return null;
  const seen = [];
  list.forEach((a, index) => {
    let sum = 0;
    for (let i = 0; i < Math.min(bends.length, a.bones || bends.length); i++) sum += bends[i];
    const under = a.below !== undefined;
    // しきい値からの行き過ぎ（度）。0 以上なら入れ替わり済み、-blend 以下なら元の絵
    const over = under ? a.below - sum : sum - a.above;
    const blend = a.blend ?? FLEX_ALT_BLEND;
    const w = blend > 0 ? clampNum(over / blend + 1, 0, 1) : over >= 0 ? 1 : 0;
    if (w > 0) seen.push({ index, w, over });
  });
  if (!seen.length) return null;
  // いちばん奥まで条件に入ったもの（行き過ぎが小さい方）が、いま向かっている絵
  seen.sort((p, q) => p.over - q.over || q.index - p.index);
  const top = seen[0];
  const under = seen.find((p, i) => i > 0 && p.w >= 1);
  return { from: under ? under.index : -1, to: top.index, w: top.w };
}

/** 別の絵の範囲（その絵の回転軸が原点）。k: 描画px / 素材px（元の絵と同じ倍率） */
export function flexAltGeo(alt, width, height, k) {
  const w = width * k;
  const h = height * k;
  return { x: -w / 2 - (alt.anchorX / 100) * w, y: -h / 2 - (alt.anchorY / 100) * h, w, h };
}

// 芯の向き（なめらか）。根元からの通し角度（rad）で返す
function spineAngles(rig) {
  if (rig.tan) return rig.tan;
  const T = new Float64Array(SPINE + 1);
  let prev = 0;
  for (let m = 0; m <= SPINE; m++) {
    const a = Math.max(0, m - 1);
    const b = Math.min(SPINE, m + 1);
    let v = Math.atan2(rig.Y[b] - rig.Y[a], rig.X[b] - rig.X[a]);
    if (m > 0) {
      while (v - prev > Math.PI) v -= Math.PI * 2;
      while (v - prev < -Math.PI) v += Math.PI * 2;
    }
    T[m] = v;
    prev = v;
  }
  rig.tan = T;
  return T;
}

/** 元の絵を「別の絵と同じ形」にする曲がり（別の絵の骨ごと・度）。rest を省いたときに使う。 */
export function autoFlexRest(baseRig, altRig) {
  const A = spineAngles(baseRig);
  const B = spineAngles(altRig);
  const n = altRig.knot.length - 1;
  const at = (m) => B[m] - A[m];
  let turn = 0;
  const mid = at(SPINE / 2);
  while (mid + turn > Math.PI) turn -= Math.PI * 2;
  while (mid + turn < -Math.PI) turn += Math.PI * 2;
  const out = [];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const v = (at(Math.round((altRig.knot[i + 1] / altRig.len) * SPINE)) + turn) / RAD;
    out.push(roundTo(v - prev, 10));
    prev = v;
  }
  return out;
}

/**
 * いま出す絵を決める。base: { rig, asset } / altRigOf(alt): { rig, asset } か null（素材が無いなど）
 */
export function buildFlexView(cfg, bends, stretch, base, altRigOf) {
  const plain = { a: { ...base, bends }, b: null, w: 0, stretch };
  const pick = pickFlexAlt(cfg, bends);
  if (!pick) return plain;
  const side = (index) => {
    if (index < 0) return plain.a;
    const alt = cfg.alt[index];
    const hit = altRigOf(alt);
    if (!hit) return null;
    const rest = alt.rest || autoFlexRest(base.rig, hit.rig);
    return { ...hit, bends: resampleFlexBends(bends, rest.length).map((v, i) => v - rest[i]) };
  };
  const to = side(pick.to);
  if (!to) return plain;
  if (pick.w >= 1) return { a: to, b: null, w: 0, stretch };
  return { a: side(pick.from) || plain.a, b: to, w: pick.w, stretch };
}

// 芯の両側の絵の幅と、根元・先のはみ出し（描画px）。2枚の輪郭を重ねるために使う
function flexWidths(rig, src) {
  if (rig.widths) return rig.widths;
  const T = spineAngles(rig);
  const P = new Float64Array(SPINE + 1);
  const N = new Float64Array(SPINE + 1);
  let root = 0;
  let tip = 0;
  const { nx, ny, x0, y0, gx, gy, S, geo } = rig;
  const step = Math.max(1, Math.round(Math.max(src.pw, src.ph) / 160));
  const kx = geo.w / src.width;
  const ky = geo.h / src.height;
  for (let py = 0; py < src.ph; py += step) {
    for (let px = 0; px < src.pw; px += step) {
      if (src.p32[py * src.pw + px] >>> 24 < 100) continue;
      const x = geo.x + (px + src.ox + 0.5) * kx;
      const y = geo.y + (py + src.oy + 0.5) * ky;
      const fx = clampNum((x - x0) / gx, 0, nx - 1e-6);
      const fy = clampNum((y - y0) / gy, 0, ny - 1e-6);
      const i = fx | 0;
      const j = fy | 0;
      const u = fx - i;
      const v = fy - j;
      const o = j * (nx + 1) + i;
      const s = (S[o] * (1 - u) + S[o + 1] * u) * (1 - v) + (S[o + nx + 1] * (1 - u) + S[o + nx + 2] * u) * v;
      const m = Math.round(s);
      const ca = Math.cos(T[m]);
      const sa = Math.sin(T[m]);
      const dx = x - rig.X[m];
      const dy = y - rig.Y[m];
      const along = dx * ca + dy * sa;
      const side = -dx * sa + dy * ca;
      if (s < 1.5) root = Math.max(root, -along);
      if (s > SPINE - 1.5) tip = Math.max(tip, along);
      if (side > P[m]) P[m] = side;
      if (-side > N[m]) N[m] = -side;
    }
  }
  const tidy = (a) => {
    // 抜けた所を隣で埋めてから、なだらかにする
    const g = a.map((v, m) => Math.max(v, a[Math.max(0, m - 1)], a[Math.min(SPINE, m + 1)]));
    return g.map((_, m) => {
      let v = 0;
      let c = 0;
      for (let e = -3; e <= 3; e++) {
        if (m + e < 0 || m + e > SPINE) continue;
        v += g[m + e];
        c++;
      }
      return v / c;
    });
  };
  rig.widths = { P: tidy(P), N: tidy(N), root, tip };
  return rig.widths;
}
const widthSrc = (part) => {
  let level = 0;
  for (let m = Math.max(part.asset.canvas.width, part.asset.canvas.height); m > 512; m /= 2) level++;
  return getMorphSource(part.asset.canvas, level);
};

// a の絵の点を、b の絵の同じ所へ w だけ寄せた行き先を返す関数を作る
function crossMapper(a, b, w, stretch) {
  const pa = poseFlexRig(a.rig, a.bends, stretch);
  const pb = poseFlexRig(b.rig, b.bends, stretch);
  const sa = widthSrc(a);
  const sb = widthSrc(b);
  const wa = flexWidths(a.rig, sa);
  const wb = flexWidths(b.rig, sb);
  const Ta = spineAngles(a.rig);
  const Tb = spineAngles(b.rig);
  const ratio = (q, p) => clampNum((q + 2) / (p + 2), 0.25, 4);
  const root = ratio(wb.root, wa.root);
  const tip = ratio(wb.tip, wa.tip);
  const k = smooth01(w);
  return (s, x, y, out) => {
    applyAt(a.rig, pa, s, x, y, out);
    const m = s >= SPINE ? SPINE - 1 : s | 0;
    const f = s - m;
    const mix = (v) => v[m] + (v[m + 1] - v[m]) * f;
    const t = mix(Ta);
    const ca = Math.cos(t);
    const si = Math.sin(t);
    const dx = x - mix(a.rig.X);
    const dy = y - mix(a.rig.Y);
    let u = dx * ca + dy * si;
    let v = -dx * si + dy * ca;
    // 根元と先の外側だけ、長さの向きも合わせる
    u *= s < 4 ? 1 + (root - 1) * (1 - s / 4) : s > SPINE - 4 ? 1 + (tip - 1) * (1 - (SPINE - s) / 4) : 1;
    const rp = ratio(mix(wb.P), mix(wa.P));
    const rn = ratio(mix(wb.N), mix(wa.N));
    // 芯をまたぐ所で倍率が急に変わらないよう、幅の1割でつなぐ
    const e = 0.1 * (mix(wa.P) + mix(wa.N)) + 1;
    v *= rn + (rp - rn) * smooth01((v + e) / (2 * e));
    const g = mix(pb.A) + mix(Tb); // 曲げた後の b の芯の向き
    const cb = Math.cos(g);
    const sb2 = Math.sin(g);
    const bx = mix(pb.PX) + u * cb - v * sb2;
    const by = mix(pb.PY) + u * sb2 + v * cb;
    let turn = g - t - out[2];
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    out[0] += (bx - out[0]) * k;
    out[1] += (by - out[1]) * k;
    out[2] += turn * k;
    return out;
  };
}

function gridS(rig, x, y) {
  const { nx, ny, x0, y0, gx, gy, S } = rig;
  const fx = clampNum((x - x0) / gx, 0, nx - 1e-6);
  const fy = clampNum((y - y0) / gy, 0, ny - 1e-6);
  const i = fx | 0;
  const j = fy | 0;
  const u = fx - i;
  const v = fy - j;
  const o = j * (nx + 1) + i;
  return (S[o] * (1 - u) + S[o + 1] * u) * (1 - v) + (S[o + nx + 1] * (1 - u) + S[o + nx + 2] * u) * v;
}

/** 見え方の格子: { a: 格子, b: 格子 | null }。同じ view では1回だけ計算する。 */
function viewGrids(view) {
  if (view.grids) return view.grids;
  const one = (p, map) => {
    if (!map) return deformGrid(p.rig, poseFlexRig(p.rig, p.bends, view.stretch));
    const { nx, ny, x0, y0, gx, gy, S } = p.rig;
    const V = new Float64Array((nx + 1) * (ny + 1) * 2);
    const t = [0, 0, 0];
    for (let j = 0, o = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++, o++) {
        map(S[o], x0 + i * gx, y0 + j * gy, t);
        V[o * 2] = t[0];
        V[o * 2 + 1] = t[1];
      }
    }
    return V;
  };
  view.grids = view.b
    ? { a: one(view.a, crossMapper(view.a, view.b, view.w, view.stretch)), b: one(view.b, crossMapper(view.b, view.a, 1 - view.w, view.stretch)) }
    : { a: one(view.a), b: null };
  return view.grids;
}

/** 元の絵の上の点（軸原点の描画px）の、いまの行き先。子パーツの追従用。base: 元の絵の { rig, bends } */
export function flexViewPoint(view, base, x, y) {
  if (view.a.rig === base.rig && !view.b) return flexTransformPoint(base.rig, poseFlexRig(base.rig, base.bends, view.stretch), x, y);
  const s = gridS(base.rig, x, y);
  // 元の絵の場所 → 出ている絵の同じ場所
  const to = (p, w) => (p.rig === base.rig ? applyAt(base.rig, poseFlexRig(base.rig, base.bends, view.stretch), s, x, y, [0, 0, 0]) : crossMapper({ ...base }, p, w, view.stretch)(s, x, y, [0, 0, 0]));
  const p = to(view.a, 1);
  if (view.b) {
    const q = to(view.b, 1);
    const k = smooth01(view.w);
    let turn = q[2] - p[2];
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    return { x: p[0] + (q[0] - p[0]) * k, y: p[1] + (q[1] - p[1]) * k, rot: p[2] + turn * k };
  }
  return { x: p[0], y: p[1], rot: p[2] };
}

/**
 * いま見えている絵の芯の線と関節: { line: [{x,y}…], joints: [{x,y}…] }。関節の数と並びは元の絵の骨と同じ
 * （別の絵が出ているときは、その絵の芯の同じ割合の所）。編集画面の表示とつかむ場所に使う。
 */
export function flexViewSpine(view, baseRig) {
  const pa = poseFlexRig(view.a.rig, view.a.bends, view.stretch);
  const pb = view.b ? poseFlexRig(view.b.rig, view.b.bends, view.stretch) : null;
  const k = smooth01(view.w);
  const at = (s) => {
    const m = s >= SPINE ? SPINE - 1 : s | 0;
    const f = s - m;
    const on = (p) => ({ x: p.PX[m] + (p.PX[m + 1] - p.PX[m]) * f, y: p.PY[m] + (p.PY[m + 1] - p.PY[m]) * f });
    const a = on(pa);
    if (!pb) return a;
    const b = on(pb);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  };
  return {
    line: Array.from({ length: SPINE + 1 }, (_, s) => at(s)),
    joints: baseRig.knot.map((v) => at(clampNum((v / baseRig.len) * SPINE, 0, SPINE))),
  };
}

/** いま見えている絵の範囲 [x0, y0, x1, y1]（軸原点の描画px）。無ければ null。 */
export function flexViewBounds(view) {
  const g = viewGrids(view);
  let out = null;
  for (const [p, V] of [[view.a, g.a], [view.b, g.b]]) {
    const b = p && meshBounds(p.rig, V, p.rig.occ);
    if (b) out = out ? [Math.min(out[0], b[0]), Math.min(out[1], b[1]), Math.max(out[2], b[2]), Math.max(out[3], b[3])] : b;
  }
  return out;
}

/** 見え方が元の枠 geo からはみ出す量（描画px・16px 刻み）。 */
export function flexViewOverflow(view, geo) {
  const g = viewGrids(view);
  let over = 0;
  for (const [p, V] of [[view.a, g.a], [view.b, g.b]]) {
    const b = p && meshBounds(p.rig, V, p.rig.occ);
    if (b) over = Math.max(over, geo.x - b[0], geo.y - b[1], b[2] - geo.x - geo.w, b[3] - geo.y - geo.h);
  }
  return over > 0.01 ? Math.ceil(over / 16) * 16 : 0;
}

// ------------------------------------------------------------------
// 描画
// ------------------------------------------------------------------
const OUT_MAX_ENTRIES = 12;
const OUT_MAX_PIXELS = 1.6 * 1024 * 1024;
const OUT_ONE_MAX_PIXELS = 1.2 * 1024 * 1024;
const RIG_MAX = 48; // 1つ約 60KB

let nextId = 1;
const ids = new WeakMap();
const idOf = (d) => {
  let id = ids.get(d);
  if (!id) ids.set(d, (id = nextId++));
  return `${id}.${d.__vsContentVersion || 0}`;
};
const rigs = new Map();
const outs = new Map();
let outPixels = 0;
export const flexStats = { rigBuilds: 0, renders: 0, renderMs: 0, outHits: 0 };

const levelFor = (density, want) => clampNum(Math.floor(Math.log2(Math.max(1, (density / want) * 1.05))), 0, 6);
const geoKey = (g) => `${g.x.toFixed(2)},${g.y.toFixed(2)},${g.w.toFixed(2)},${g.h.toFixed(2)}`;

/** 絵（drawable）と骨の点から骨組みを得る（使い回す）。drawable は染める前・透明化する前の素材でよい。 */
export function getFlexRig(drawable, geo, points) {
  const key = `${idOf(drawable)}|${geoKey(geo)}|${points.map((p) => `${p.x},${p.y}`).join(' ')}`;
  let rig = rigs.get(key);
  if (rig) {
    rigs.delete(key);
    rigs.set(key, rig);
    return rig;
  }
  let level = 0;
  for (let m = Math.max(drawable.width, drawable.height); m > 512; m /= 2) level++;
  rig = compileFlexRig(geo, flexPointsToGeo(points, geo), getMorphSource(drawable, level));
  rig.key = key;
  flexStats.rigBuilds++;
  rigs.set(key, rig);
  while (rigs.size > RIG_MAX) rigs.delete(rigs.keys().next().value);
  return rig;
}

/** 作った絵を手放す（骨組みは小さいので残す）。 */
export function clearFlexImageCaches() {
  for (const e of outs.values()) {
    e.canvas.width = 1;
    e.canvas.height = 1;
  }
  outs.clear();
  outPixels = 0;
}
export function getFlexCacheStats() {
  return { rigs: rigs.size, outs: outs.size, outBytes: outPixels * 4, ...flexStats };
}

/**
 * 曲げた絵を作って返す: { canvas, x, y, w, h }（軸原点の描画px）。描く物が無ければ null。
 * view: buildFlexView の結果
 * images: { a, b }。いま出す絵（染めた後・透明化した後）{ drawable, geo } か、変形の途中の絵などの画素 { raw: { src, geo, key } }
 * pxPerUnit: 描画px 1 あたりの表示画素数
 */
export function renderFlexView({ view, images, pxPerUnit = 1 }) {
  const want = Math.max(1e-4, pxPerUnit) * 1.5;
  // 入れ替わりの前半は元の絵だけ、後半は次の絵だけを描く（重なって見えるのは真ん中の短い間だけ）
  const fade = view.b ? smooth01((view.w - 0.3) / 0.4) : 0;
  const parts = [];
  for (const [name, weight] of [['a', 1 - fade], ['b', fade]]) {
    if (!view[name] || !(weight > 0)) continue;
    const { rig } = view[name];
    const { drawable, geo, raw } = images[name];
    let src;
    let srcGeo = geo || rig.geo;
    let srcKey;
    if (raw) {
      src = raw.src;
      srcGeo = raw.geo;
      srcKey = raw.key;
    } else {
      const level = levelFor(drawable.width / srcGeo.w, want);
      src = getMorphSource(drawable, level);
      srcKey = `${idOf(drawable)}@${level}|${geoKey(srcGeo)}`;
    }
    if (!src || src.empty) continue;
    const srcDensity = src.width / srcGeo.w;
    const V = viewGrids(view)[name];
    const occ = flexOccupancy(rig.geo === srcGeo ? rig : { ...rig, geo: srcGeo }, src);
    const box = meshBounds(rig, V, occ);
    if (!box) continue;
    parts.push({
      rig, V, occ, src, srcGeo, box, weight,
      density: Math.max(Math.min(srcDensity, want), Math.min(want / 1.5, srcDensity * 2)),
      key: `${srcKey}|${rig.key || ''}|${Array.from(view[name].bends, (b) => b.toFixed(4)).join(',')}*${view.stretch.toFixed(4)}`,
    });
  }
  if (!parts.length) return null;
  let density = Math.max(...parts.map((p) => p.density));
  const bx0 = Math.min(...parts.map((p) => p.box[0]));
  const by0 = Math.min(...parts.map((p) => p.box[1]));
  const bx1 = Math.max(...parts.map((p) => p.box[2]));
  const by1 = Math.max(...parts.map((p) => p.box[3]));
  const area = (bx1 - bx0) * (by1 - by0) * density * density;
  if (area > OUT_ONE_MAX_PIXELS) density *= Math.sqrt(OUT_ONE_MAX_PIXELS / area) * 0.98;
  // 画素の並びを軸に対して固定する（範囲が毎コマ変わっても、線がちらつかない）
  const STEP = 8;
  const ix0 = Math.floor((bx0 * density - 1) / STEP) * STEP;
  const iy0 = Math.floor((by0 * density - 1) / STEP) * STEP;
  const W = Math.max(STEP, Math.ceil((bx1 * density + 1 - ix0) / STEP) * STEP);
  const H = Math.max(STEP, Math.ceil((by1 * density + 1 - iy0) / STEP) * STEP);
  const rect = { x: ix0 / density, y: iy0 / density, w: W / density, h: H / density };

  const key = `${parts.map((p) => p.key).join('&')}|${view.b ? `${view.w.toFixed(5)}~${view.a.rig.key}~${view.b.rig.key}|` : ''}${ix0},${iy0},${W}x${H}@${density.toFixed(5)}`;
  const hit = outs.get(key);
  if (hit) {
    flexStats.outHits++;
    outs.delete(key);
    outs.set(key, hit);
    return { canvas: hit.canvas, ...rect };
  }
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let canvas = null;
  while (outs.size && (outs.size >= OUT_MAX_ENTRIES || outPixels + W * H > OUT_MAX_PIXELS)) {
    const k = outs.keys().next().value;
    const old = outs.get(k);
    outs.delete(k);
    outPixels -= old.pixels;
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    canvas = old.canvas;
  }
  if (!canvas) canvas = newMorphCanvas(W, H);
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const c2d = canvas.getContext('2d');
  const img = c2d.createImageData(W, H);
  const dst = new Uint32Array(img.data.buffer);
  const draw = (out, p) => drawMesh(out, W, H, p.rig, p.V, p.occ, p.src, p.srcGeo, density, ix0, iy0);
  draw(dst, parts[0]);
  if (parts.length > 1) {
    const other = new Uint32Array(W * H);
    draw(other, parts[1]);
    mixPixels(dst, other, Math.round(parts[1].weight * 256));
  }
  straighten(dst);
  c2d.putImageData(img, 0, 0);
  outs.set(key, { canvas, pixels: W * H });
  outPixels += W * H;
  flexStats.renders++;
  flexStats.renderMs += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return { canvas, ...rect };
}

// 2枚を割合 w（0〜256）で足し合わせる（アルファを掛けた画素のまま。重なった中身は透けない）
function mixPixels(dst, other, w) {
  const M = 0x00ff00ff;
  const v = 256 - w;
  for (let i = 0; i < dst.length; i++) {
    const a = dst[i];
    const b = other[i];
    if (a === b) continue;
    const rb = (((a & M) * v + (b & M) * w + 0x00800080) >>> 8) & M;
    const ga = (((a >>> 8) & M) * v + ((b >>> 8) & M) * w + 0x00800080) & 0xff00ff00;
    dst[i] = (rb | ga) >>> 0;
  }
}

function drawMesh(dst, W, H, rig, V, occ, src, geo, density, ix0, iy0) {
  const { nx, order, x0, y0, gx, gy } = rig;
  const W1 = nx + 1;
  const kx = src.width / geo.w;
  const ky = src.height / geo.h;
  const px = (o) => V[o * 2] * density - ix0;
  const py = (o) => V[o * 2 + 1] * density - iy0;
  for (let q = 0; q < order.length; q++) {
    const c = order[q];
    if (!occ[c]) continue;
    const i = c % nx;
    const j = (c - i) / nx;
    const a = j * W1 + i;
    const b = a + 1;
    const d = a + W1;
    const e = d + 1;
    // 元の絵の画素の座標（中心ぶん -0.5、切り出しの原点ぶんを引く）
    const u0 = (x0 + i * gx - geo.x) * kx - 0.5 - src.ox;
    const u1 = (x0 + (i + 1) * gx - geo.x) * kx - 0.5 - src.ox;
    const v0 = (y0 + j * gy - geo.y) * ky - 0.5 - src.oy;
    const v1 = (y0 + (j + 1) * gy - geo.y) * ky - 0.5 - src.oy;
    fillTri(dst, W, H, src, px(a), py(a), u0, v0, px(b), py(b), u1, v0, px(d), py(d), u0, v1);
    fillTri(dst, W, H, src, px(b), py(b), u1, v0, px(e), py(e), u1, v1, px(d), py(d), u0, v1);
  }
}

// アルファを割り戻す（ImageData はストレートアルファ）
function straighten(dst) {
  for (let i = 0, n = dst.length; i < n; i++) {
    const c = dst[i];
    const a = c >>> 24;
    if (a === 0) {
      if (c) dst[i] = 0;
    } else if (a < 255) {
      const k = 255 / a;
      const r = Math.min(255, ((c & 255) * k + 0.5) | 0);
      const g = Math.min(255, (((c >>> 8) & 255) * k + 0.5) | 0);
      const b = Math.min(255, (((c >>> 16) & 255) * k + 0.5) | 0);
      dst[i] = (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
    }
  }
}

// 辺 (ax,ay)-(bx,by) が高さ y を横切る x。隣り合う三角形が同じ値を得るよう、端の順番を揃えて計算する。
function edgeX(ax, ay, bx, by, y) {
  if (ay > by || (ay === by && ax > bx)) return bx + ((y - by) * (ax - bx)) / (ay - by);
  return ax + ((y - ay) * (bx - ax)) / (by - ay);
}

// 三角形1つを、一次補間で読んだ元の絵で塗る。境目の画素はどちらか片方だけが塗る（すき間も二重も出ない）。
function fillTri(dst, W, H, src, ax, ay, au, av, bx, by, bu, bv, cx, cy, cu, cv) {
  const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(det) < 1e-9) return;
  const ux = ((bu - au) * (cy - ay) - (cu - au) * (by - ay)) / det;
  const uy = ((cu - au) * (bx - ax) - (bu - au) * (cx - ax)) / det;
  const vx = ((bv - av) * (cy - ay) - (cv - av) * (by - ay)) / det;
  const vy = ((cv - av) * (bx - ax) - (bv - av) * (cx - ax)) / det;
  const top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
  const bot = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy) - 0.5) - 1);
  const { p32, pw, ph } = src;
  const maxX = (pw - 1) * 256;
  const maxY = (ph - 1) * 256;
  const M = 0x00ff00ff;
  for (let y = top; y <= bot; y++) {
    const yc = y + 0.5;
    let xl = Infinity;
    let xr = -Infinity;
    if (ay > yc !== by > yc) {
      const x = edgeX(ax, ay, bx, by, yc);
      if (x < xl) xl = x;
      if (x > xr) xr = x;
    }
    if (by > yc !== cy > yc) {
      const x = edgeX(bx, by, cx, cy, yc);
      if (x < xl) xl = x;
      if (x > xr) xr = x;
    }
    if (cy > yc !== ay > yc) {
      const x = edgeX(cx, cy, ax, ay, yc);
      if (x < xl) xl = x;
      if (x > xr) xr = x;
    }
    if (!(xr > xl)) continue;
    const from = Math.max(0, Math.ceil(xl - 0.5));
    const to = Math.min(W - 1, Math.ceil(xr - 0.5) - 1);
    if (to < from) continue;
    let u = (au + (from + 0.5 - ax) * ux + (yc - ay) * uy) * 256;
    let v = (av + (from + 0.5 - ax) * vx + (yc - ay) * vy) * 256;
    const du = ux * 256;
    const dv = vx * 256;
    for (let o = y * W + from, end = y * W + to; o <= end; o++, u += du, v += dv) {
      if (u < 0 || v < 0 || u >= maxX || v >= maxY) continue;
      const iu = u | 0;
      const iv = v | 0;
      const s = (iv >> 8) * pw + (iu >> 8);
      const c0 = p32[s];
      const c1 = p32[s + 1];
      const c2 = p32[s + pw];
      const c3 = p32[s + pw + 1];
      if ((c0 | c1 | c2 | c3) === 0) continue;
      let rb;
      let ga;
      if (c0 === c1 && c0 === c2 && c0 === c3) {
        rb = c0 & M;
        ga = (c0 >>> 8) & M;
      } else {
        const fx = iu & 255;
        const fy = iv & 255;
        const w3 = (fx * fy) >> 8;
        const w1 = fx - w3;
        const w2 = fy - w3;
        const w0 = 256 - fx - fy + w3;
        rb = (((c0 & M) * w0 + (c1 & M) * w1 + (c2 & M) * w2 + (c3 & M) * w3 + 0x00800080) >>> 8) & M;
        ga = ((((c0 >>> 8) & M) * w0 + ((c1 >>> 8) & M) * w1 + ((c2 >>> 8) & M) * w2 + ((c3 >>> 8) & M) * w3 + 0x00800080) >>> 8) & M;
      }
      const old = dst[o];
      const al = ga >>> 16;
      if (old && al < 255) {
        if (al === 0) continue;
        // 曲がって重なった所: 後から描く方（先に近い方）を手前に重ねる
        const inv = 255 - al;
        rb = (rb + ((((old & M) * inv + 0x00800080) >>> 8) & M)) >>> 0;
        ga = (ga + (((((old >>> 8) & M) * inv + 0x00800080) >>> 8) & M)) >>> 0;
      }
      dst[o] = (rb | (ga << 8)) >>> 0;
    }
  }
}

// ------------------------------------------------------------------
// 編集の手助け（自動で骨を置く・つかんで曲げる）
// ------------------------------------------------------------------
/**
 * 絵の形から、根元 → 先の骨の点を自動で置く（%）。曲がった尻尾や折れた耳にも沿う。
 * anchorX / anchorY: 回転軸（%）。そこに近い所を根元にする。絵が空なら null。
 */
export function autoPlaceFlexPoints(drawable, anchorX = 0, anchorY = 0, bones = FLEX_DEFAULT_BONES) {
  let level = 0;
  for (let m = Math.max(drawable.width, drawable.height); m > 160; m /= 2) level++;
  const src = getMorphSource(drawable, level);
  if (!src || src.empty) return null;
  const W = src.width + 2;
  const H = src.height + 2;
  const N = W * H;
  const mask = new Uint8Array(N);
  for (let y = 0; y < src.ph; y++) {
    for (let x = 0; x < src.pw; x++) {
      const X = x + src.ox + 1;
      const Y = y + src.oy + 1;
      if (X > 0 && Y > 0 && X < W - 1 && Y < H - 1 && src.p32[y * src.pw + x] >>> 24 > 90) mask[Y * W + X] = 1;
    }
  }
  const nb = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];
  // ふちからの距離（2回なぞる近似）
  const dist = new Float32Array(N);
  for (let i = 0; i < N; i++) dist[i] = mask[i] ? 1e6 : 0;
  for (const back of [false, true]) {
    for (let q = 0; q < N; q++) {
      const i = back ? N - 1 - q : q;
      if (!mask[i]) continue;
      const sg = back ? 1 : -1;
      dist[i] = Math.min(dist[i], dist[i + sg] + 1, dist[i + sg * W] + 1, dist[i + sg * (W - 1)] + Math.SQRT2, dist[i + sg * (W + 1)] + Math.SQRT2);
    }
  }
  // 重み付きの最短経路（小さな絵なので二分ヒープで十分）
  const search = (from, cost) => {
    const D = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const heap = [[0, from]];
    D[from] = 0;
    while (heap.length) {
      const top = heap[0];
      const end = heap.pop();
      if (heap.length) {
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[c][0] >= end[0]) break;
          heap[i] = heap[c];
          i = c;
        }
        heap[i] = end;
      }
      const [d, a] = top;
      if (d > D[a]) continue;
      for (const [dx, dy, l] of nb) {
        const b = a + dy * W + dx;
        if (!mask[b]) continue;
        const nd = d + l * cost(b);
        if (nd < D[b] - 1e-9) {
          D[b] = nd;
          prev[b] = a;
          let i = heap.length;
          heap.push(null);
          while (i > 0) {
            const p = (i - 1) >> 1;
            if (heap[p][0] <= nd) break;
            heap[i] = heap[p];
            i = p;
          }
          heap[i] = [nd, b];
        }
      }
    }
    return { D, prev };
  };
  const farthest = (D) => {
    let best = -1;
    for (let i = 0; i < N; i++) if (mask[i] && D[i] < Infinity && (best < 0 || D[i] > D[best])) best = i;
    return best;
  };
  const nearestTo = (x, y) => {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < N; i++) {
      if (!mask[i]) continue;
      const d = Math.hypot((i % W) - x, Math.floor(i / W) - y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };
  const flat = () => 1;
  let root;
  let rootXY = null;
  if (Math.abs(anchorX) < 1 && Math.abs(anchorY) < 1) {
    // 回転軸が真ん中のまま: いちばん遠い2つの端のうち、太い方を根元とみなす
    const mid = nearestTo(W / 2, H / 2);
    if (mid < 0) return null;
    const e1 = farthest(search(mid, flat).D);
    const s1 = search(e1, flat);
    const e2 = farthest(s1.D);
    const thick = (e) => {
      const r = Math.max(3, Math.max(W, H) * 0.12);
      let v = 0;
      for (let i = 0; i < N; i++) if (mask[i] && Math.hypot((i % W) - (e % W), Math.floor(i / W) - Math.floor(e / W)) < r) v++;
      return v;
    };
    root = thick(e1) >= thick(e2) ? e1 : e2;
  } else {
    const ax = (anchorX / 100 + 0.5) * src.width + 0.5;
    const ay = (anchorY / 100 + 0.5) * src.height + 0.5;
    root = nearestTo(ax, ay);
    if (root < 0) return null;
    rootXY = { x: ax, y: ay };
  }
  const tip = farthest(search(root, flat).D);
  if (tip < 0 || tip === root) return null;
  // 真ん中を通るほど安い道をたどる
  const { prev } = search(root, (b) => 1 + 40 / (1 + dist[b]) ** 1.5);
  let path = [];
  for (let i = tip; i >= 0; i = prev[i]) path.push({ x: i % W, y: Math.floor(i / W) });
  path.reverse();
  if (rootXY) path[0] = rootXY;
  // 道のぎざぎざをならす
  for (let pass = 0; pass < Math.ceil(path.length / 3); pass++) {
    path = path.map((p, i) =>
      i === 0 || i === path.length - 1 ? p : { x: (path[i - 1].x + p.x * 2 + path[i + 1].x) / 4, y: (path[i - 1].y + p.y * 2 + path[i + 1].y) / 4 }
    );
  }
  const pts = resamplePath(path, clampNum(Math.round(bones), FLEX_MIN_BONES, FLEX_MAX_BONES));
  return pts.map((p) => ({
    x: roundTo(((p.x - 0.5) / src.width - 0.5) * 100, 100),
    y: roundTo(((p.y - 0.5) / src.height - 0.5) * 100, 100),
  }));
}

function resamplePath(path, n) {
  const len = [0];
  for (let i = 1; i < path.length; i++) len.push(len[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = len[len.length - 1] || 1;
  const out = [];
  let k = 0;
  for (let j = 0; j <= n; j++) {
    const s = (total * j) / n;
    while (k < path.length - 2 && len[k + 1] < s) k++;
    const f = clampNum((s - len[k]) / Math.max(1e-9, len[k + 1] - len[k]), 0, 1);
    out.push({ x: path[k].x + (path[k + 1].x - path[k].x) * f, y: path[k].y + (path[k + 1].y - path[k].y) * f });
  }
  return out;
}

/** 骨の数を変える。道すじはそのまま、曲がりは合計を保って配り直す（キーも）。w / h は絵の縦横比。 */
export function changeFlexBoneCount(raw, bones, w = 1, h = 1) {
  const cfg = normalizeFlexBone(raw);
  if (!cfg) return raw;
  const n = clampNum(Math.round(bones), FLEX_MIN_BONES, FLEX_MAX_BONES);
  const sp = sampleSpine(cfg.points.map((p) => ({ x: p.x * w, y: p.y * h })));
  const path = Array.from(sp.X, (x, i) => ({ x, y: sp.Y[i] }));
  const points = resamplePath(path, n).map((p) => ({ x: p.x / w, y: p.y / h }));
  return normalizeFlexBone({
    ...cfg,
    points,
    bends: cfg.bends ? resampleFlexBends(cfg.bends, n) : undefined,
    keys: cfg.keys?.map((k) => ({ ...k, bends: resampleFlexBends(k.bends, n) })),
  });
}

/**
 * 関節 joint を (x, y) へ近づける曲がりを求める（つかんで曲げる）。手前の骨へなめらかに配る。
 * start: いまの曲がり（度）。joint より先の骨は変えない。jointsOf(bends): 関節の位置（省くと元の絵の芯）
 */
export function solveFlexDrag(rig, start, stretch, joint, x, y, jointsOf = null) {
  const n = start.length;
  const j = clampNum(joint, 1, n);
  const bends = start.slice();
  const at = (b) => (jointsOf ? jointsOf(b) : flexJointPositions(rig, poseFlexRig(rig, b, stretch)))[j];
  for (let it = 0; it < 14; it++) {
    const p = at(bends);
    const ex = x - p.x;
    const ey = y - p.y;
    if (Math.hypot(ex, ey) < 0.5) break;
    // 減衰付き最小二乗: (JJ^T + λI) z = e、Δ = J^T z
    const J = [];
    for (let i = 0; i < j; i++) {
      const b = bends.slice();
      b[i] += 1;
      const q = at(b);
      J.push([q.x - p.x, q.y - p.y]);
    }
    let a = 0;
    let b = 0;
    let c = 0;
    for (const [u, v] of J) {
      a += u * u;
      b += u * v;
      c += v * v;
    }
    const damp = (a + c) * 0.02 + 1e-6;
    a += damp;
    c += damp;
    const det = a * c - b * b;
    const zx = (c * ex - b * ey) / det;
    const zy = (a * ey - b * ex) / det;
    let big = 0;
    const step = J.map(([u, v]) => u * zx + v * zy);
    for (const s of step) big = Math.max(big, Math.abs(s));
    const k = big > 20 ? 20 / big : 1;
    for (let i = 0; i < j; i++) bends[i] = clampNum(bends[i] + step[i] * k, -BEND_MAX_DEG, BEND_MAX_DEG);
  }
  return bends.map((v) => roundTo(v, 10));
}
