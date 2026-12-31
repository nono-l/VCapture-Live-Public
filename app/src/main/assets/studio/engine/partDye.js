// VERMILION STUDIO — パーツを好きな色に染める（v8.2.0）
//
// 1枚の絵のうち「元の色」に近い所だけを「染める色」へ置き換える。明るさの差（陰影・つや・線画）は残す。
// 白・灰色・黒の布も、明るい色・暗い色・無彩色へ染められる（hue-rotate ではできない）。
//
// 仕組み（単一ソース。プレビュー・書き出し・AI確認用動画・並列ワーカーのすべてがこのモジュールを使う）:
// 1. 結果は画素の色だけで決まる純粋な関数（compileDye の map）。場所にも時刻にも画面の大きさにも依存しない。
// 2. 染めた絵は「素材 × 設定」ごとに1回だけ作って getDyedDrawable が保持する。毎フレームは計算しない。
// 計算は CPU だけ（WebGL も ctx.filter も使わない）。色の計算は OKLab で行う。
//
// データ: clip.dye = { enabled, colors: [{ from, to, range?, strength? }] }
//   from  … 元の絵の色（この色とその影・つやを対象にする）
//   to    … 染める色。"keep" なら染めずに残す（近い色を取り合うときの目印）
//   range … 0〜100（既定 50）。似た色をどこまで一緒に染めるか。100 で絵の全体
//   strength … 0〜100（既定 100）

export const DYE_MAX_COLORS = 6;
export const DYE_DEFAULT_RANGE = 50;
export const DYE_DEFAULT_STRENGTH = 100;
export const DYE_KEEP = 'keep';

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------
// 設定の正規化
// ------------------------------------------------------------------
const pct = (v, dflt) => {
  if (v === undefined || v === null || v === '') return dflt;
  const n = Number(v);
  return Number.isFinite(n) ? clamp(Math.round(n), 0, 100) : dflt;
};

/**
 * クリップの dye。書かれていない・使える色が1つも無いときは null（＝項目ごと無い扱い）。
 * 既定値の range / strength は書き出さない。
 */
export function normalizeDye(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const colors = [];
  for (const c of Array.isArray(raw.colors) ? raw.colors : []) {
    if (!c || typeof c !== 'object' || !HEX.test(String(c.from || ''))) continue;
    const keep = c.to === DYE_KEEP;
    if (!keep && !HEX.test(String(c.to || ''))) continue;
    const row = { from: String(c.from).toLowerCase(), to: keep ? DYE_KEEP : String(c.to).toLowerCase() };
    const range = pct(c.range, DYE_DEFAULT_RANGE);
    const strength = pct(c.strength, DYE_DEFAULT_STRENGTH);
    if (range !== DYE_DEFAULT_RANGE) row.range = range;
    if (strength !== DYE_DEFAULT_STRENGTH && !keep) row.strength = strength;
    colors.push(row);
    if (colors.length >= DYE_MAX_COLORS) break;
  }
  if (colors.length === 0) return null;
  return { enabled: raw.enabled !== false, colors };
}

const signatureCache = new WeakMap(); // dye オブジェクト -> 署名（'' = 効果なし）
/** 描画結果を決める文字列。染めないなら ''。 */
export function dyeSignature(dye) {
  if (!dye || typeof dye !== 'object') return '';
  const hit = signatureCache.get(dye);
  if (hit && hit.colors === dye.colors && hit.enabled === dye.enabled) return hit.sig;
  const n = normalizeDye(dye);
  const active = n && n.enabled && n.colors.some((c) => c.to !== DYE_KEEP && (c.strength ?? DYE_DEFAULT_STRENGTH) > 0);
  const sig = active
    ? n.colors.map((c) => `${c.from}>${c.to}:${c.range ?? DYE_DEFAULT_RANGE}:${c.strength ?? DYE_DEFAULT_STRENGTH}`).join('|')
    : '';
  signatureCache.set(dye, { colors: dye.colors, enabled: dye.enabled, sig });
  return sig;
}
export const clipUsesDye = (clip) => Boolean(clip?.dye) && dyeSignature(clip.dye) !== '';

// ------------------------------------------------------------------
// 色の計算（sRGB 0..255 ↔ OKLab）
// ------------------------------------------------------------------
const LIN = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const toSrgb = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

export function rgbToOklab(r, g, b, out = [0, 0, 0]) {
  const R = LIN[r];
  const G = LIN[g];
  const B = LIN[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return out;
}

const linOut = [0, 0, 0];
function oklabToLinear(L, a, b) {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l * l * l;
  const m3 = m * m * m;
  const s3 = s * s * s;
  linOut[0] = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  linOut[1] = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  linOut[2] = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;
  return Math.min(linOut[0], linOut[1], linOut[2]) >= -0.0005 && Math.max(linOut[0], linOut[1], linOut[2]) <= 1.0005;
}

// 画面で出せない鮮やかさになったら、色相と明るさを保って鮮やかさだけ下げる
function oklabToRgb(L, a, b, out) {
  const l = clamp(L, 0, 1);
  if (!oklabToLinear(l, a, b)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 7; i++) {
      const k = (lo + hi) / 2;
      if (oklabToLinear(l, a * k, b * k)) lo = k;
      else hi = k;
    }
    oklabToLinear(l, a * lo, b * lo);
  }
  for (let i = 0; i < 3; i++) out[i] = clamp(toSrgb(clamp(linOut[i], 0, 1)) * 255, 0, 255);
}

const hexRgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// 「色味」＝明るさで割った a, b。同じ布なら日なたでも影でもほぼ同じ値になる。
// 暗い所は割り算が不安定なので、分母に下駄を履かせて無彩色へ寄せる（黒い線を巻き込まない）。
const TINT_BIAS = 0.08;

function compileEntry(c, baseL) {
  const lab = rgbToOklab(...hexRgb(c.from));
  const d = lab[0] + TINT_BIAS;
  const u = lab[1] / d;
  const v = lab[2] / d;
  const sat = Math.hypot(u, v);
  const range = (c.range ?? DYE_DEFAULT_RANGE) / 100;
  const e = {
    keep: c.to === DYE_KEEP,
    all: range >= 0.995 && c.to !== DYE_KEEP,
    L: lab[0],
    baseL, // 明るさの基準。同じ色へ染める元の色が複数あれば、最初の1つ（＝布の地の色）で揃える
    u,
    v,
    sat,
    dirU: sat > 1e-6 ? u / sat : 0,
    dirV: sat > 1e-6 ? v / sat : 0,
    chromatic: smooth(0.045, 0.11, sat), // 0=白・灰・黒、1=はっきりした色
    tolAngle: 12 + 76 * range, // 度。既定 50°
    tolTint: 0.008 + 0.06 * range, // 無彩色まわりの許容。既定 0.038
    satLo: 0.3 * (1 - range), // これより色が薄い所（白い星・黒い線）は対象外
    strength: (c.strength ?? DYE_DEFAULT_STRENGTH) / 100,
  };
  if (!e.keep) {
    const t = rgbToOklab(...hexRgb(c.to));
    // 真っ黒を選んでも影と線が残るよう、布としての黒までは持ち上げる
    e.tL = t[0] < 0.22 ? 0.17 + (0.05 / 0.22) * t[0] : t[0];
    e.tA = t[1];
    e.tB = t[2];
    const diff = e.tL - baseL;
    // 明→暗では影の差が目立たなくなり、暗→明では影がきつくなるので、差の付き方を整える
    e.gamma = diff < 0 ? 1 + 0.5 * clamp(-diff / 0.7, 0, 1) : 1 - 0.4 * clamp(diff / 0.6, 0, 1);
    e.up = Math.min(1.25, (1 - e.tL) / Math.max(0.02, 1 - baseL));
  }
  return e;
}

// 元の色からの離れ具合（0=同じ、1=ここで対象外）
function membership(e, L, u, v) {
  if (e.all) return 0;
  const over = Math.max(0, L - e.L);
  const under = Math.max(0, e.L - L);
  let dc = 0;
  let dn = 0;
  if (e.chromatic > 0) {
    const par = u * e.dirU + v * e.dirV;
    const perp = Math.abs(u * e.dirV - v * e.dirU);
    const ang = (Math.atan2(perp, par) * 180) / Math.PI / e.tolAngle;
    const r = par / Math.max(1e-6, e.sat);
    const pale = r >= e.satLo + 0.3 ? 0 : (e.satLo + 0.3 - r) / 0.3; // 1 を超えたら対象外
    dc = Math.hypot(ang, pale);
  }
  if (e.chromatic < 1) {
    dn = Math.hypot((u - e.u) / e.tolTint, (v - e.v) / e.tolTint, (over * 0.09) / e.tolTint, (under * 0.012) / e.tolTint);
  }
  return dc * e.chromatic + dn * (1 - e.chromatic);
}

// 明るさの写し替え。元の色→染める色、影は比で、つやは差で写す。黒い線は黒いまま。
function tone(e, L) {
  if (L >= e.baseL) return e.tL + (L - e.baseL) * e.up;
  const x = L / Math.max(1e-4, e.baseL);
  const y = e.tL * Math.pow(x, e.gamma);
  if (y <= L) return y;
  return L + (y - L) * smooth(0.3, 0.85, x);
}

// 取り合いの近さ。membership と違い、明るさの差もそのまま見る（肌と、生成りの布の影を見分ける）
const nearness = (e, L, u, v) => (u - e.u) ** 2 + (v - e.v) ** 2 + ((L - e.L) * 0.12) ** 2;

/**
 * dye（正規化済み）→ (r,g,b) を最後まで染めた色を out に書き、染まり具合（0〜1）を返す関数。
 * できあがりは「元の色と out を染まり具合で混ぜた色」。対象外の画素でも out は書く（ふちの直しで使う）。
 */
export function compileDye(dye) {
  const baseOf = new Map(); // to -> 基準の明るさ
  for (const c of dye.colors) if (!baseOf.has(c.to)) baseOf.set(c.to, rgbToOklab(...hexRgb(c.from))[0]);
  const es = dye.colors.map((c) => compileEntry(c, baseOf.get(c.to)));
  // 同じ色へ染める行どうしは1つの布とみなし、どれかに入っていれば染まったとする（行の間の色を染め残さない）
  const mates = dye.colors.map((c) => dye.colors.map((x, i) => (x.to === c.to ? i : -1)).filter((i) => i >= 0));
  const lab = [0, 0, 0];
  const px = [0, 0, 0];
  const ds = new Float64Array(es.length);
  const ns = new Float64Array(es.length);
  return (r, g, b, out) => {
    rgbToOklab(r, g, b, lab);
    const L = lab[0];
    const k = 1 / (L + TINT_BIAS);
    const u = lab[1] * k;
    const v = lab[2] * k;
    let best = -1;
    let second = -1;
    if (es.length === 1) {
      ds[0] = membership(es[0], L, u, v);
      best = 0;
    } else {
      // 対象に入る色が複数あるときは、近い方が取る
      for (let i = 0; i < es.length; i++) {
        ds[i] = membership(es[i], L, u, v);
        ns[i] = ds[i] < 1 ? nearness(es[i], L, u, v) : 1e3 + ds[i];
        if (best < 0 || ns[i] < ns[best]) {
          second = best;
          best = i;
        } else if (second < 0 || ns[i] < ns[second]) second = i;
      }
    }
    // 境目は、近さに応じてなめらかに分ける
    let share = 1;
    if (second >= 0 && ds[second] < 1) {
      const p = Math.sqrt(ns[second]);
      const q = Math.sqrt(ns[best]);
      share = p + q < 1e-6 ? 1 : 0.5 + 0.5 * smooth(0, 0.3, (p - q) / (p + q));
    }
    let hit = 0;
    let wt = 0;
    let oR = 0;
    let oG = 0;
    let oB = 0;
    for (let n = 0; n < 2; n++) {
      const i = n === 0 ? best : second;
      const part = n === 0 ? share : 1 - share;
      if (i < 0 || part <= 0) continue;
      const e = es[i];
      if (e.keep) continue;
      let d = ds[i];
      for (const j of mates[i]) if (ds[j] < d) d = ds[j];
      hit += (1 - smooth(0.5, 1, d)) * part;
      const Lo = tone(e, L);
      const c = Lo <= e.tL ? Lo / e.tL : Math.max(0, (1 - Lo) / Math.max(0.02, 1 - e.tL));
      oklabToRgb(Lo, e.tA * c, e.tB * c, px);
      wt += part;
      oR += (r + (px[0] - r) * e.strength) * part;
      oG += (g + (px[1] - g) * e.strength) * part;
      oB += (b + (px[2] - b) * e.strength) * part;
    }
    if (wt > 0) {
      out[0] = Math.round(clamp(oR / wt, 0, 255));
      out[1] = Math.round(clamp(oG / wt, 0, 255));
      out[2] = Math.round(clamp(oB / wt, 0, 255));
    } else {
      out[0] = r;
      out[1] = g;
      out[2] = b;
    }
    return clamp(hit, 0, 1);
  };
}

const MEMO_BITS = 15;
/** 同じ map を使う間だけ使い回せる、計算済みの色の控え（約256KB） */
export function createDyeMemo() {
  return { keys: new Int32Array(1 << MEMO_BITS).fill(-1), vals: new Int32Array(1 << MEMO_BITS) };
}

const EDGE_REACH = 2; // ふちの直しで見る周りの画素数
const EVEN_REACH = 3; // 染まり具合のむら取りで見る周りの画素数
export const DYE_REACH = EDGE_REACH + EVEN_REACH; // 1画素の結果が依存する範囲（帯に分けて処理するときの重なり）

// 染まり具合のむら取り。まわりと差がある画素だけ、色の近い画素どうしで平均する
function evenMask(src, mask, w, h) {
  const out = mask.slice();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      if (src[i + 3] === 0) continue;
      const m = mask[p];
      const uneven =
        (m > 8 && m < 247) ||
        (x > 0 && src[i - 1] > 0 && Math.abs(mask[p - 1] - m) > 24) ||
        (x < w - 1 && src[i + 7] > 0 && Math.abs(mask[p + 1] - m) > 24) ||
        (y > 0 && src[i - w * 4 + 3] > 0 && Math.abs(mask[p - w] - m) > 24) ||
        (y < h - 1 && src[i + w * 4 + 3] > 0 && Math.abs(mask[p + w] - m) > 24);
      if (!uneven) continue;
      let sum = 0;
      let cnt = 0;
      for (let yy = Math.max(0, y - EVEN_REACH); yy <= y + EVEN_REACH && yy < h; yy++)
        for (let xx = Math.max(0, x - EVEN_REACH); xx <= x + EVEN_REACH && xx < w; xx++) {
          const j = (yy * w + xx) * 4;
          if (src[j + 3] < 64) continue;
          const d = (src[j] - src[i]) ** 2 + (src[j + 1] - src[i + 1]) ** 2 + (src[j + 2] - src[i + 2]) ** 2;
          if (d > 900) continue;
          const k = 1 - d / 900;
          sum += mask[yy * w + xx] * k;
          cnt += k;
        }
      if (cnt > 0) out[p] = Math.round(sum / cnt);
    }
  return out;
}

/**
 * RGBA（ストレートアルファ）を染めて dst へ書く。アルファは変えない。
 *  (1) 画素ごとに map で、最後まで染めた色と染まり具合（0〜255）を求める。
 *  (2) 色がゆるやかに変わる布では、対象の境目が画素ごとにばらついて斑点になる。色の近い
 *      周りの画素と染まり具合を平均して、なめらかな移り変わりにする。
 *  (3) 布と別の色（金の縁・線・肌）の境目の1〜2pxは、両方が混ざった色なので (1) では
 *      どちらとも判定できず、元の布の色がギザギザに残る。周りの「布の色」と「別の色」から
 *      混ざり具合を求め、布の分だけを染めた色に入れ替える。暗く染めた布の中の線も、ここで暗くする。
 */
export function dyePixels(src, dst, w, h, map, memo = createDyeMemo()) {
  const { keys, vals } = memo;
  const out = [0, 0, 0];
  const n = w * h;
  let mask = new Uint8Array(n);
  let lastKey = -1;
  let lastVal = 0;
  let any = false;
  let mixed = false;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const a = src[i + 3];
    dst[i + 3] = a;
    if (a === 0) {
      dst[i] = src[i];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[i + 2];
      continue;
    }
    const key = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
    let val;
    if (key === lastKey) val = lastVal;
    else {
      const slot = Math.imul(key, 0x9e3779b1) >>> (32 - MEMO_BITS);
      if (keys[slot] === key) val = vals[slot];
      else {
        const m = map(src[i], src[i + 1], src[i + 2], out);
        val = (Math.round(m * 255) << 24) | (out[0] << 16) | (out[1] << 8) | out[2];
        keys[slot] = key;
        vals[slot] = val;
      }
      lastKey = key;
      lastVal = val;
    }
    dst[i] = (val >> 16) & 255;
    dst[i + 1] = (val >> 8) & 255;
    dst[i + 2] = val & 255;
    const m = val >>> 24;
    mask[p] = m;
    if (m > 0) any = true;
    if (m < 242) mixed = true;
  }
  if (!any) {
    dst.set(src);
    return false;
  }
  if (!mixed) return true;
  mask = evenMask(src, mask, w, h);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const m = mask[p];
    if (m === 255) continue;
    const k = m / 255;
    dst[i] = src[i] + (dst[i] - src[i]) * k;
    dst[i + 1] = src[i + 1] + (dst[i + 1] - src[i + 1]) * k;
    dst[i + 2] = src[i + 2] + (dst[i + 2] - src[i + 2]) * k;
  }
  fixEdges(src, dst, mask, w, h);
  return true;
}

function touches(mask, w, h, x, y) {
  for (let yy = Math.max(0, y - 1); yy <= y + 1 && yy < h; yy++)
    for (let xx = Math.max(0, x - 1); xx <= x + 1 && xx < w; xx++) if (mask[yy * w + xx] >= 160) return true;
  return false;
}
const lumaOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

// (3) 布と別の色の境目を直す
function fixEdges(src, dst, mask, w, h) {
  const R = EDGE_REACH;
  // 近くに布がある画素だけを調べる（縦横に分けて広げた印）
  const n = w * h;
  const near = new Uint8Array(n);
  {
    const row = new Uint8Array(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (mask[y * w + x] < 160) continue;
        const x1 = Math.min(w - 1, x + R);
        for (let xx = Math.max(0, x - R); xx <= x1; xx++) row[y * w + xx] = 1;
      }
    for (let y = 0; y < h; y++) {
      const y1 = Math.min(h - 1, y + R);
      for (let x = 0; x < w; x++) {
        if (row[y * w + x] === 0) continue;
        for (let yy = Math.max(0, y - R); yy <= y1; yy++) near[yy * w + x] = 1;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R);
    const y1 = Math.min(h - 1, y + R);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (near[p] === 0 || mask[p] >= 242 || src[p * 4 + 3] === 0) continue;
      const x0 = Math.max(0, x - R);
      const x1 = Math.min(w - 1, x + R);
      let c0 = 0;
      let c1 = 0;
      let c2 = 0;
      let d0 = 0;
      let d1 = 0;
      let d2 = 0;
      let cn = 0;
      let all = 0;
      for (let yy = y0; yy <= y1; yy++)
        for (let xx = x0; xx <= x1; xx++) {
          const q = yy * w + xx;
          const j = q * 4;
          const wt = src[j + 3];
          if (wt < 64) continue;
          all += wt;
          if (mask[q] < 242) continue;
          c0 += src[j] * wt;
          c1 += src[j + 1] * wt;
          c2 += src[j + 2] * wt;
          d0 += dst[j] * wt;
          d1 += dst[j + 1] * wt;
          d2 += dst[j + 2] * wt;
          cn += wt;
        }
      if (cn === 0) continue;
      c0 /= cn;
      c1 /= cn;
      c2 /= cn;
      d0 /= cn;
      d1 /= cn;
      d2 /= cn;
      // 別の色は、布の色から一番遠いものを取る（途中の混ざった画素を拾わない）
      let far = 0;
      let o = -1;
      for (let yy = y0; yy <= y1; yy++)
        for (let xx = x0; xx <= x1; xx++) {
          const q = yy * w + xx;
          if (mask[q] >= 160) continue;
          const j = q * 4;
          if (src[j + 3] < 64) continue;
          const dist = (src[j] - c0) ** 2 + (src[j + 1] - c1) ** 2 + (src[j + 2] - c2) ** 2;
          if (dist > far) {
            far = dist;
            o = j;
          }
        }
      if (o < 0 || far < 2500) continue;
      const i = p * 4;
      const e0 = src[o] - c0;
      const e1 = src[o + 1] - c1;
      const e2 = src[o + 2] - c2;
      const t = clamp(((src[i] - c0) * e0 + (src[i + 1] - c1) * e1 + (src[i + 2] - c2) * e2) / far, 0, 1);
      const off = Math.sqrt((src[i] - c0 - t * e0) ** 2 + (src[i + 1] - c1 - t * e1) ** 2 + (src[i + 2] - c2 - t * e2) ** 2);
      // 2色の間に乗っていない画素（布より暗い線など）は、入れ替えの対象にしない
      // （混ざるのは布のすぐ隣だけ。2px 離れた画素は、金の縁の中の濃淡などなので触らない）
      const sure = touches(mask, w, h, x, y) ? 1 - smooth(12, 32, off) : 0;
      const keep = 1 - sure;
      const k = (1 - t) * sure;
      // 布の中の線（茶色の線など）は対象の色ではないので元の明るさのまま残る。布を暗く染めると
      // 線の方が明るく光って見えるため、布が暗くなった割合だけ線も暗くする。
      const lc = lumaOf(c0, c1, c2);
      const ld = lumaOf(d0, d1, d2);
      let dim = 0;
      if (ld < lc) {
        const lo = lumaOf(src[o], src[o + 1], src[o + 2]);
        dim = (1 - ld / lc) * (1 - smooth(0.65, 0.85, lo / lc)) * smooth(0.25, 0.5, cn / all);
      }
      const dimO = dim * t * sure;
      const dimP = 1 - dim * keep;
      dst[i] = clamp(dst[i] * keep * dimP + src[i] * sure + (d0 - c0) * k - src[o] * dimO, 0, 255);
      dst[i + 1] = clamp(dst[i + 1] * keep * dimP + src[i + 1] * sure + (d1 - c1) * k - src[o + 1] * dimO, 0, 255);
      dst[i + 2] = clamp(dst[i + 2] * keep * dimP + src[i + 2] * sure + (d2 - c2) * k - src[o + 2] * dimO, 0, 255);
    }
  }
}

// ------------------------------------------------------------------
// 染めた絵の保持
// ------------------------------------------------------------------
// 素材1枚と同じ大きさのキャンバスを、素材×設定ごとに1枚持つ。iPhone は画像が合計150MB前後で
// 落ちるため、上限を決めて古い物から手放す。直近の描画で使った物は、上限を超えても手放すと
// 毎フレーム作り直しになるので DYE_CACHE_HARD_PIXELS までは残し、それも超えた分は保持せず
// その場で染める（絵は同じ。遅くなるだけ）。
export const DYE_CACHE_MAX_PIXELS = 6 * 1024 * 1024; // 約24MiB
export const DYE_CACHE_HARD_PIXELS = 10 * 1024 * 1024; // 約40MiB
const PROTECT_FRAMES = 4;
const STRIP_ROWS = 256; // 一度に読み出す行数（読み出し用のメモリを小さく保つ）
const TRANSIENT_MAX = 3; // 変形中は2枚を同時に使う
const SPARE_MAX = 6;

const cache = new Map(); // key -> { canvas, pixels, frame }（挿入順＝古い順）
let cachePixels = 0;
let nextId = 1;
const ids = new WeakMap(); // 素材キャンバス -> 番号
const transients = [];
const spares = [];
const compiled = new Map(); // 署名 -> { map, memo }
let readCanvas = null;
export const dyeStats = { builds: 0, buildMs: 0, hits: 0, transientBuilds: 0 };

function newCanvas() {
  if (typeof document !== 'undefined' && document.createElement) return document.createElement('canvas');
  return new OffscreenCanvas(1, 1);
}
// 画素を描き直したことを、縮小・変形・エフェクトの各キャッシュへ知らせる
const bumpVersion = (c) => {
  c.__vsContentVersion = (c.__vsContentVersion || 0) + 1;
};
function dropEntry(key, e) {
  cache.delete(key);
  cachePixels -= e.pixels;
  e.canvas.width = 1;
  e.canvas.height = 1;
  bumpVersion(e.canvas);
  if (spares.length < SPARE_MAX) spares.push(e.canvas);
}

function compiledFor(sig, dye) {
  let hit = compiled.get(sig);
  if (hit) {
    compiled.delete(sig);
    compiled.set(sig, hit);
    return hit;
  }
  hit = { map: compileDye(normalizeDye(dye)), memo: createDyeMemo() };
  compiled.set(sig, hit);
  while (compiled.size > 4) compiled.delete(compiled.keys().next().value);
  return hit;
}

/** drawable を染めて out（同じ大きさ）へ描く。横の帯に分けて処理するが、結果は分け方によらない。 */
export function paintDyed(drawable, dye, out) {
  const w = drawable.width;
  const h = drawable.height;
  const { map, memo } = compiledFor(dyeSignature(dye), dye);
  if (out.width !== w || out.height !== h) {
    out.width = w;
    out.height = h;
  }
  const octx = out.getContext('2d');
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, w, h);
  if (!readCanvas) readCanvas = newCanvas();
  const rows = Math.min(h, STRIP_ROWS + DYE_REACH * 2);
  readCanvas.width = w;
  readCanvas.height = rows;
  const rctx = readCanvas.getContext('2d', { willReadFrequently: true });
  for (let y = 0; y < h; y += STRIP_ROWS) {
    const y0 = Math.max(0, y - DYE_REACH);
    const y1 = Math.min(h, y + STRIP_ROWS + DYE_REACH);
    rctx.clearRect(0, 0, w, rows);
    rctx.drawImage(drawable, 0, -y0);
    const src = rctx.getImageData(0, 0, w, y1 - y0);
    const dst = octx.createImageData(w, y1 - y0);
    dyePixels(src.data, dst.data, w, y1 - y0, map, memo);
    octx.putImageData(dst, 0, y0, 0, y - y0, w, Math.min(STRIP_ROWS, h - y));
  }
  readCanvas.width = 1;
  readCanvas.height = 1;
  bumpVersion(out);
}

/**
 * 染めた絵を返す（dye が効果なしなら null。呼び出し側は従来の絵をそのまま使う）。
 * base: 素材のキャンバス。getSource: 染める前の絵を返す関数（指定色の透明化を済ませた物）。
 * sourceKey: getSource の結果を区別する文字列。frame: 描画の通し番号。
 */
export function getDyedDrawable(base, dye, getSource, sourceKey = '', frame = 0) {
  const sig = dyeSignature(dye);
  if (!sig || !base || !(base.width > 0) || !(base.height > 0)) return null;
  let id = ids.get(base);
  if (!id) {
    id = nextId++;
    ids.set(base, id);
  }
  const key = `${id}.${base.__vsContentVersion || 0}|${base.width}x${base.height}|${sourceKey}|${sig}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    hit.frame = frame;
    dyeStats.hits++;
    return hit.canvas;
  }
  const source = getSource();
  if (!source) return null;
  const pixels = base.width * base.height;
  for (const [k, e] of cache) {
    if (cachePixels + pixels <= DYE_CACHE_MAX_PIXELS) break;
    if (frame - e.frame < PROTECT_FRAMES) continue;
    dropEntry(k, e);
  }
  const keep = cache.size === 0 || cachePixels + pixels <= DYE_CACHE_HARD_PIXELS;
  let canvas;
  if (keep) canvas = spares.pop() || newCanvas();
  else {
    canvas = transients.length >= TRANSIENT_MAX ? transients.shift() : newCanvas();
    transients.push(canvas);
    dyeStats.transientBuilds++;
  }
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  paintDyed(source, dye, canvas);
  dyeStats.builds++;
  if (t0) dyeStats.buildMs += performance.now() - t0;
  if (keep) {
    cache.set(key, { canvas, pixels, frame });
    cachePixels += pixels;
  }
  return canvas;
}

/** この素材×設定をもう1枚保持できるか。'cached' | 'room' | 'full' | ''（染める必要なし） */
export function dyeCacheState(base, dye) {
  const sig = dyeSignature(dye);
  if (!sig || !base || !(base.width > 0) || !(base.height > 0)) return '';
  const id = ids.get(base);
  const head = `${id}.${base.__vsContentVersion || 0}|`;
  const tail = `|${sig}`;
  if (id) for (const k of cache.keys()) if (k.startsWith(head) && k.endsWith(tail)) return 'cached';
  return cachePixels + base.width * base.height <= DYE_CACHE_MAX_PIXELS ? 'room' : 'full';
}

/** 染めた絵を全部手放す（書き出しの結合前・素材の入れ直しの後） */
export function clearDyeCache() {
  for (const [k, e] of [...cache]) dropEntry(k, e);
  cachePixels = 0;
  while (transients.length > 0) {
    const c = transients.pop();
    c.width = 1;
    c.height = 1;
    bumpVersion(c);
  }
  spares.length = 0;
  compiled.clear();
}
export function getDyeCacheStats() {
  return {
    entries: cache.size,
    pixels: cachePixels,
    transientPixels: transients.reduce((n, c) => n + c.width * c.height, 0),
    ...dyeStats,
  };
}

// ------------------------------------------------------------------
// 絵に使われている主な色（設定欄の候補）
// ------------------------------------------------------------------
/** 広い順に最大 max 件の { color, share }（share は塗られた面積に占める割合） */
export function detectDyeColors(drawable, max = 6) {
  const W = drawable?.width || 0;
  const H = drawable?.height || 0;
  if (!(W > 0) || !(H > 0)) return [];
  const k = Math.min(1, 160 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const c = newCanvas();
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false; // 混ざった色を候補にしない
  ctx.drawImage(drawable, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  c.width = 1;
  c.height = 1;
  const bins = new Map();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    total++;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = bins.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    b.r += data[i];
    b.g += data[i + 1];
    b.b += data[i + 2];
    b.n++;
    bins.set(key, b);
  }
  if (total === 0) return [];
  const hex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  const list = [...bins.values()].map((b) => {
    const color = `#${hex(b.r / b.n)}${hex(b.g / b.n)}${hex(b.b / b.n)}`;
    const lab = rgbToOklab(...hexRgb(color));
    const q = 1 / (lab[0] + TINT_BIAS);
    return { color, n: b.n, L: lab[0], u: lab[1] * q, v: lab[2] * q };
  });
  list.sort((a, b) => b.n - a.n || (a.color < b.color ? -1 : 1));
  const out = [];
  let rest = list;
  while (rest.length > 0 && out.length < max) {
    const e = compileEntry({ from: rest[0].color, to: DYE_KEEP }, rest[0].L);
    let n = 0;
    const next = [];
    const same = [];
    for (const b of rest) {
      if (b === rest[0] || membership(e, b.L, b.u, b.v) < 0.8) {
        n += b.n;
        same.push(b);
      } else next.push(b);
    }
    // 同じ系統のうち、影ではなく日の当たった地の色を代表にする（明るい側の3割の中で一番広い色）
    let acc = 0;
    const lit = [...same].sort((a, b) => b.L - a.L || b.n - a.n).filter((b) => {
      const inside = acc < n * 0.3;
      acc += b.n;
      return inside;
    });
    const color = lit.reduce((a, b) => (b.n > a.n ? b : a), lit[0]).color;
    if (n / total >= 0.015) out.push({ color, share: n / total });
    rest = next;
  }
  return out.sort((a, b) => b.share - a.share);
}

/**
 * ある絵で決めた染め設定を、別の絵（同じ衣装の別パーツ）へ合わせる。
 * 絵の中に同じ系統の色があれば、その絵の地の色に from を置き換える（明るさの基準がずれないように）。
 * 染める色が1つも見つからなければ null（＝このパーツは染めない）。
 */
export function fitDyeToImage(drawable, dye) {
  const n = normalizeDye(dye);
  if (!n) return null;
  const palette = detectDyeColors(drawable, 8).map((p) => {
    const lab = rgbToOklab(...hexRgb(p.color));
    const q = 1 / (lab[0] + TINT_BIAS);
    return { ...p, L: lab[0], u: lab[1] * q, v: lab[2] * q };
  });
  const used = new Set();
  const colors = [];
  for (const c of n.colors) {
    if ((c.range ?? DYE_DEFAULT_RANGE) >= 100 && c.to !== DYE_KEEP) {
      colors.push(palette[0] ? { ...c, from: palette[0].color } : c);
      continue;
    }
    // 描くときの範囲より狭く見る（影やコードなどの暗い小物、隣の色相の飾りを巻き込まない）
    const e = compileEntry({ from: c.from, to: DYE_KEEP, range: Math.min(17, c.range ?? DYE_DEFAULT_RANGE) }, 0.5);
    const hit = palette.find((p) => !used.has(p.color) && p.share >= 0.08 && Math.abs(p.L - e.L) < 0.22 && membership(e, p.L, p.u, p.v) < 0.7);
    if (!hit) continue;
    used.add(hit.color);
    colors.push({ ...c, from: hit.color });
  }
  return colors.some((c) => c.to !== DYE_KEEP) ? normalizeDye({ enabled: n.enabled, colors }) : null;
}

/** 既にある染め設定へ追加分を重ねる。元の色がほぼ同じ行は追加分で置き換える */
export function mergeDye(current, added) {
  const a = normalizeDye(added);
  const c = normalizeDye(current);
  if (!a || !c) return a || c;
  const labs = a.colors.map((x) => rgbToOklab(...hexRgb(x.from)));
  const rest = c.colors.filter((x) => {
    const p = rgbToOklab(...hexRgb(x.from));
    return !labs.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.06);
  });
  return normalizeDye({ enabled: true, colors: [...a.colors, ...rest] });
}

/** 絵の (x, y)（0〜1）の色。透明なら null */
export function pickDyeColor(drawable, x, y) {
  const c = newCanvas();
  c.width = 3;
  c.height = 3;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(drawable, 1 - Math.floor(clamp(x, 0, 0.99999) * drawable.width), 1 - Math.floor(clamp(y, 0, 0.99999) * drawable.height));
  const d = ctx.getImageData(1, 1, 1, 1).data;
  if (d[3] < 40) return null;
  return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
