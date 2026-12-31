// VERMILION STUDIO — 差分画像の「変形でつなぐ」（v8.1.13）
//
// 2枚の絵 A・B の対応（どの点がどこへ動くか）を自動で求め、両方を同じ途中の形まで
// 変形してから重ねる。差分画像切替（assetSwaps）のカットを、描き足しなしでなめらかにする。
//
// 仕組み（単一ソース。プレビュー・書き出し・並列ワーカーのすべてがこのモジュールを使う）:
// 1. buildMorphField: 2枚の中間の面 p に置いた変位 v(p) を1つだけ求める（A は p−v、B は p+v に対応）。
//    A→B と B→A は符号が逆なだけの同じ場なので、行きと帰りが必ず同じ形を通る。
// 2. renderMorph: 出力の格子点ごとに p を逆算し、格子の間は一次補間で両方の絵を読む。
// 計算は CPU だけ（WebGL も ctx.filter も使わない）。同じ絵からは必ず同じ結果になる。
//
// 座標: すべて「回転軸（アンカー）を原点にしたクリップ内の描画px」。寸法の違う2枚でも軸が揃う。

// ------------------------------------------------------------------
// 設定の正規化
// ------------------------------------------------------------------
export const SWAP_MORPH_DEFAULT_SEC = 0.2;
export const SWAP_MORPH_MIN_SEC = 0.03;
export const SWAP_MORPH_MAX_SEC = 3;

const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** クリップの swapMorph。書かれていなければ null（従来どおりカット）。 */
export function normalizeSwapMorph(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const d = Number(raw.duration);
  const out = {
    enabled: raw.enabled === true,
    duration: Number.isFinite(d) && d > 0 ? clampNum(d, SWAP_MORPH_MIN_SEC, SWAP_MORPH_MAX_SEC) : SWAP_MORPH_DEFAULT_SEC,
    easing: raw.easing === 'linear' ? 'linear' : 'smooth',
  };
  if (raw.follow === false) out.follow = false; // 親の変形に合わせない
  return out;
}

/** 切替1件ごとの任意項目（morph: 秒または false／morphTo: 0〜1）。無ければ空。 */
export function normalizeSwapMorphFields(s) {
  const out = {};
  if (s.morph === false || (s.morph !== null && s.morph !== '' && s.morph !== undefined && Number(s.morph) === 0)) out.morph = 0;
  else if (Number.isFinite(Number(s.morph)) && Number(s.morph) > 0 && s.morph !== true) {
    out.morph = clampNum(Number(s.morph), SWAP_MORPH_MIN_SEC, SWAP_MORPH_MAX_SEC);
  }
  const to = Number(s.morphTo);
  if (s.morphTo !== null && s.morphTo !== undefined && s.morphTo !== '' && Number.isFinite(to) && to < 0.999) {
    out.morphTo = clampNum(to, 0.01, 1);
  }
  return out;
}

// ------------------------------------------------------------------
// 対応の計算
// ------------------------------------------------------------------
const WORK_MAX = 128; // 対応を求める作業画像の長辺px
const WORK_MIN = 20;
const FLOW_SMOOTHNESS = 0.4; // 大きいほど面全体がなめらかに動く（小さいと髪の線などが波打つ）

/**
 * RGBA（ストレートアルファ）を、対応の計算と描画に使う形へ変える。
 * 透明でない範囲だけを切り出し、周りに透明1pxを足し、アルファを掛けた32bitの画素にする。
 * 何も描かれていない絵は { empty: true }。
 */
export function packMorphSource(data, w, h) {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    let o = y * w * 4 + 3;
    for (let x = 0; x < w; x++, o += 4) {
      if (data[o] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return { empty: true, width: w, height: h, bytes: 0 };
  // 薄いふち（alpha<=8）も落とさないよう1px広げてから、透明の1pxで囲む
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  x1 = Math.min(w - 1, x1 + 1);
  y1 = Math.min(h - 1, y1 + 1);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const pw = cw + 2;
  const ph = ch + 2;
  const p32 = new Uint32Array(pw * ph);
  for (let y = 0; y < ch; y++) {
    let o = ((y + y0) * w + x0) * 4;
    let q = (y + 1) * pw + 1;
    for (let x = 0; x < cw; x++, o += 4, q++) {
      const a = data[o + 3];
      if (a === 0) continue;
      if (a === 255) p32[q] = (data[o] | (data[o + 1] << 8) | (data[o + 2] << 16) | 0xff000000) >>> 0;
      else {
        const r = (data[o] * a + 127) / 255;
        const g = (data[o + 1] * a + 127) / 255;
        const b = (data[o + 2] * a + 127) / 255;
        p32[q] = ((r & 255) | ((g & 255) << 8) | ((b & 255) << 16) | (a << 24)) >>> 0;
      }
    }
  }
  // ox, oy: 元画像の (ox, oy) が p32 の (0, 0) にあたる
  return { empty: false, width: w, height: h, p32, pw, ph, ox: x0 - 1, oy: y0 - 1, bounds: { x: x0, y: y0, w: cw, h: ch }, bytes: p32.byteLength };
}

// 4面（R,G,B を灰色地に重ねた値・A）を 0..1 で持つ作業画像。箱平均で縮小する。
const CH = 4;
function samplePlanes(px, rect, W, H) {
  const out = new Float32Array(W * H * CH);
  const { p32, pw: sw, ph: sh, ox, oy } = px;
  const kx = rect.w / W;
  const ky = rect.h / H;
  const nx = clampNum(Math.ceil(kx), 1, 8);
  const ny = clampNum(Math.ceil(ky), 1, 8);
  const div = 1 / (nx * ny * 255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < ny; j++) {
        const syf = rect.y - oy + (y + (j + 0.5) / ny) * ky - 0.5;
        const sy = Math.floor(syf);
        if (sy < 0 || sy >= sh - 1) continue;
        const fy = syf - sy;
        for (let i = 0; i < nx; i++) {
          const sxf = rect.x - ox + (x + (i + 0.5) / nx) * kx - 0.5;
          const sx = Math.floor(sxf);
          if (sx < 0 || sx >= sw - 1) continue;
          const fx = sxf - sx;
          const o = sy * sw + sx;
          const w11 = fx * fy;
          const w10 = fx - w11;
          const w01 = fy - w11;
          const w00 = 1 - fx - fy + w11;
          const c0 = p32[o];
          const c1 = p32[o + 1];
          const c2 = p32[o + sw];
          const c3 = p32[o + sw + 1];
          r += (c0 & 255) * w00 + (c1 & 255) * w10 + (c2 & 255) * w01 + (c3 & 255) * w11;
          g += ((c0 >>> 8) & 255) * w00 + ((c1 >>> 8) & 255) * w10 + ((c2 >>> 8) & 255) * w01 + ((c3 >>> 8) & 255) * w11;
          b += ((c0 >>> 16) & 255) * w00 + ((c1 >>> 16) & 255) * w10 + ((c2 >>> 16) & 255) * w01 + ((c3 >>> 16) & 255) * w11;
          a += (c0 >>> 24) * w00 + (c1 >>> 24) * w10 + (c2 >>> 24) * w01 + (c3 >>> 24) * w11;
        }
      }
      const o = (y * W + x) * CH;
      const bg = 0.5 * (1 - a * div);
      out[o] = r * div + bg;
      out[o + 1] = g * div + bg;
      out[o + 2] = b * div + bg;
      out[o + 3] = a * div;
    }
  }
  return out;
}

function halve(src, W, H) {
  const w = Math.max(1, Math.round(W / 2));
  const h = Math.max(1, Math.round(H / 2));
  const out = new Float32Array(w * h * CH);
  for (let y = 0; y < h; y++) {
    const ya = Math.min(H - 1, Math.floor((y * H) / h));
    const yb = Math.min(H - 1, Math.max(ya, Math.ceil(((y + 1) * H) / h) - 1));
    for (let x = 0; x < w; x++) {
      const xa = Math.min(W - 1, Math.floor((x * W) / w));
      const xb = Math.min(W - 1, Math.max(xa, Math.ceil(((x + 1) * W) / w) - 1));
      const n = (yb - ya + 1) * (xb - xa + 1);
      for (let c = 0; c < CH; c++) {
        let s = 0;
        for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) s += src[(yy * W + xx) * CH + c];
        out[(y * w + x) * CH + c] = s / n;
      }
    }
  }
  return { p: out, W: w, H: h };
}

function gradients(p, W, H) {
  const gx = new Float32Array(W * H * CH);
  const gy = new Float32Array(W * H * CH);
  for (let y = 0; y < H; y++) {
    const yu = y > 0 ? y - 1 : 0;
    const yd = y < H - 1 ? y + 1 : H - 1;
    for (let x = 0; x < W; x++) {
      const xl = x > 0 ? x - 1 : 0;
      const xr = x < W - 1 ? x + 1 : W - 1;
      for (let c = 0; c < CH; c++) {
        const o = (y * W + x) * CH + c;
        gx[o] = (p[(y * W + xr) * CH + c] - p[(y * W + xl) * CH + c]) * 0.5;
        gy[o] = (p[(yd * W + x) * CH + c] - p[(yu * W + x) * CH + c]) * 0.5;
      }
    }
  }
  return { gx, gy };
}

/** 1段ぶんの反復（中間面の変位 u,v を画素単位で更新する）。 */
function refineLevel(A, B, W, H, u, v, { warps, sweeps, alpha }) {
  const n = W * H;
  const ga = gradients(A, W, H);
  const gb = gradients(B, W, H);
  const a11 = new Float32Array(n);
  const a12 = new Float32Array(n);
  const a22 = new Float32Array(n);
  const b1 = new Float32Array(n);
  const b2 = new Float32Array(n);
  const du = new Float32Array(n);
  const dv = new Float32Array(n);
  const wx = new Float32Array(n);
  const wy = new Float32Array(n);
  const EPS_D = 0.03 * 0.03;
  const EPS_S = 0.15 * 0.15;
  for (let k = 0; k < warps; k++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        // A は p−v、B は p+v を一次補間で読む（端は端の値）
        const ax = clampNum(x - u[i], 0, W - 1);
        const ay = clampNum(y - v[i], 0, H - 1);
        const bx = clampNum(x + u[i], 0, W - 1);
        const by = clampNum(y + v[i], 0, H - 1);
        const ax0 = Math.min(W - 1, ax | 0);
        const ay0 = Math.min(H - 1, ay | 0);
        const bx0 = Math.min(W - 1, bx | 0);
        const by0 = Math.min(H - 1, by | 0);
        const ax1 = Math.min(W - 1, ax0 + 1);
        const ay1 = Math.min(H - 1, ay0 + 1);
        const bx1 = Math.min(W - 1, bx0 + 1);
        const by1 = Math.min(H - 1, by0 + 1);
        const afx = ax - ax0;
        const afy = ay - ay0;
        const bfx = bx - bx0;
        const bfy = by - by0;
        const w00 = (1 - afx) * (1 - afy);
        const w10 = afx * (1 - afy);
        const w01 = (1 - afx) * afy;
        const w11 = afx * afy;
        const z00 = (1 - bfx) * (1 - bfy);
        const z10 = bfx * (1 - bfy);
        const z01 = (1 - bfx) * bfy;
        const z11 = bfx * bfy;
        const a00 = (ay0 * W + ax0) * CH;
        const a10 = (ay0 * W + ax1) * CH;
        const a01 = (ay1 * W + ax0) * CH;
        const a11i = (ay1 * W + ax1) * CH;
        const b00 = (by0 * W + bx0) * CH;
        const b10 = (by0 * W + bx1) * CH;
        const b01 = (by1 * W + bx0) * CH;
        const b11 = (by1 * W + bx1) * CH;
        let s11 = 0;
        let s12 = 0;
        let s22 = 0;
        let t1 = 0;
        let t2 = 0;
        let e2 = 0;
        for (let c = 0; c < CH; c++) {
          const r =
            z00 * B[b00 + c] + z10 * B[b10 + c] + z01 * B[b01 + c] + z11 * B[b11 + c] -
            (w00 * A[a00 + c] + w10 * A[a10 + c] + w01 * A[a01 + c] + w11 * A[a11i + c]);
          const gX =
            z00 * gb.gx[b00 + c] + z10 * gb.gx[b10 + c] + z01 * gb.gx[b01 + c] + z11 * gb.gx[b11 + c] +
            w00 * ga.gx[a00 + c] + w10 * ga.gx[a10 + c] + w01 * ga.gx[a01 + c] + w11 * ga.gx[a11i + c];
          const gY =
            z00 * gb.gy[b00 + c] + z10 * gb.gy[b10 + c] + z01 * gb.gy[b01 + c] + z11 * gb.gy[b11 + c] +
            w00 * ga.gy[a00 + c] + w10 * ga.gy[a10 + c] + w01 * ga.gy[a01 + c] + w11 * ga.gy[a11i + c];
          e2 += r * r;
          // 勾配の大きい所ほど1画素あたりの重みを抑える（強い輪郭だけに引っぱられない）
          const nrm = 1 / (gX * gX + gY * gY + 0.01);
          s11 += gX * gX * nrm;
          s12 += gX * gY * nrm;
          s22 += gY * gY * nrm;
          t1 += gX * r * nrm;
          t2 += gY * r * nrm;
        }
        const psi = 1 / Math.sqrt(e2 + EPS_D);
        const sc = psi * 0.1;
        a11[i] = s11 * sc;
        a12[i] = s12 * sc;
        a22[i] = s22 * sc;
        b1[i] = -t1 * sc;
        b2[i] = -t2 * sc;
        du[i] = 0;
        dv[i] = 0;
      }
    }
    // なめらかさの重み（変位が急に変わる所だけ少し弱める）
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (x < W - 1) {
          const p = u[i + 1] - u[i];
          const q = v[i + 1] - v[i];
          wx[i] = alpha / Math.sqrt(1 + (p * p + q * q) / EPS_S);
        } else wx[i] = 0;
        if (y < H - 1) {
          const p = u[i + W] - u[i];
          const q = v[i + W] - v[i];
          wy[i] = alpha / Math.sqrt(1 + (p * p + q * q) / EPS_S);
        } else wy[i] = 0;
      }
    }
    const omega = 1.85;
    for (let s = 0; s < sweeps; s++) {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          let sw = 0;
          let su = 0;
          let sv = 0;
          if (x > 0) {
            const w = wx[i - 1];
            sw += w;
            su += w * (u[i - 1] + du[i - 1]);
            sv += w * (v[i - 1] + dv[i - 1]);
          }
          if (x < W - 1) {
            const w = wx[i];
            sw += w;
            su += w * (u[i + 1] + du[i + 1]);
            sv += w * (v[i + 1] + dv[i + 1]);
          }
          if (y > 0) {
            const w = wy[i - W];
            sw += w;
            su += w * (u[i - W] + du[i - W]);
            sv += w * (v[i - W] + dv[i - W]);
          }
          if (y < H - 1) {
            const w = wy[i];
            sw += w;
            su += w * (u[i + W] + du[i + W]);
            sv += w * (v[i + W] + dv[i + W]);
          }
          const nu = (b1[i] - a12[i] * dv[i] + su - sw * u[i]) / (a11[i] + sw + 1e-9);
          du[i] += omega * (nu - du[i]);
          const nv = (b2[i] - a12[i] * du[i] + sv - sw * v[i]) / (a22[i] + sw + 1e-9);
          dv[i] += omega * (nv - dv[i]);
        }
      }
    }
    const lim = 1.5;
    for (let i = 0; i < n; i++) {
      u[i] += clampNum(du[i], -lim, lim);
      v[i] += clampNum(dv[i], -lim, lim);
    }
  }
}

function upsampleField(u, W, H, w2, h2, k) {
  const out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    const yf = clampNum(((y + 0.5) * H) / h2 - 0.5, 0, H - 1);
    const y0 = yf | 0;
    const y1 = Math.min(H - 1, y0 + 1);
    const fy = yf - y0;
    for (let x = 0; x < w2; x++) {
      const xf = clampNum(((x + 0.5) * W) / w2 - 0.5, 0, W - 1);
      const x0 = xf | 0;
      const x1 = Math.min(W - 1, x0 + 1);
      const fx = xf - x0;
      out[y * w2 + x] =
        k *
        ((u[y0 * W + x0] * (1 - fx) + u[y0 * W + x1] * fx) * (1 - fy) +
          (u[y1 * W + x0] * (1 - fx) + u[y1 * W + x1] * fx) * fy);
    }
  }
  return out;
}

function meanResidual(A, B, W, H, u, v) {
  let sum = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const ax = Math.round(clampNum(x - u[i], 0, W - 1));
      const ay = Math.round(clampNum(y - v[i], 0, H - 1));
      const bx = Math.round(clampNum(x + u[i], 0, W - 1));
      const by = Math.round(clampNum(y + v[i], 0, H - 1));
      for (let c = 0; c < CH; c++) sum += Math.abs(A[(ay * W + ax) * CH + c] - B[(by * W + bx) * CH + c]);
    }
  }
  return sum / (W * H * CH);
}

const rectUnion = (a, b) => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

function solve(pxA, pxB, rectA, rectB, W, H, full) {
  const pyr = [{ a: samplePlanes(pxA, rectA, W, H), b: samplePlanes(pxB, rectB, W, H), W, H }];
  while (Math.max(pyr[pyr.length - 1].W, pyr[pyr.length - 1].H) > 18 && Math.min(pyr[pyr.length - 1].W, pyr[pyr.length - 1].H) > 7) {
    const l = pyr[pyr.length - 1];
    const a = halve(l.a, l.W, l.H);
    const b = halve(l.b, l.W, l.H);
    pyr.push({ a: a.p, b: b.p, W: a.W, H: a.H });
  }
  let u = null;
  let v = null;
  let pw = 0;
  let ph = 0;
  let score = 0;
  const stop = full ? 0 : Math.max(0, pyr.length - 2);
  for (let li = pyr.length - 1; li >= stop; li--) {
    const l = pyr[li];
    if (!u) {
      u = new Float32Array(l.W * l.H);
      v = new Float32Array(l.W * l.H);
    } else {
      u = upsampleField(u, pw, ph, l.W, l.H, l.W / pw);
      v = upsampleField(v, pw, ph, l.W, l.H, l.H / ph);
    }
    refineLevel(l.a, l.b, l.W, l.H, u, v, { warps: li === 0 ? 5 : 10, sweeps: li === 0 ? 18 : 24, alpha: FLOW_SMOOTHNESS });
    pw = l.W;
    ph = l.H;
    score = meanResidual(l.a, l.b, l.W, l.H, u, v);
  }
  return { u, v, W: pw, H: ph, score };
}


/**
 * 2枚の対応を求める。
 * pxA / pxB: packMorphSource の結果、geoA / geoB: { x, y, w, h }＝その絵の左上と大きさ（軸原点の描画px）。
 * どちらかが完全に透明なら null。
 */
export function buildMorphField(pxA, pxB, geoA, geoB) {
  if (!pxA || !pxB || pxA.empty || pxB.empty) return null;
  const ba = pxA.bounds;
  const bb = pxB.bounds;
  // 画素の範囲 → 描画px の範囲
  const toLocal = (r, px, g) => ({
    x: g.x + (r.x / px.width) * g.w,
    y: g.y + (r.y / px.height) * g.h,
    w: (r.w / px.width) * g.w,
    h: (r.h / px.height) * g.h,
  });
  const toPx = (r, px, g) => ({
    x: ((r.x - g.x) / g.w) * px.width,
    y: ((r.y - g.y) / g.h) * px.height,
    w: (r.w / g.w) * px.width,
    h: (r.h / g.h) * px.height,
  });
  const pad = (r, k) => ({ x: r.x - r.w * k, y: r.y - r.h * k, w: r.w * (1 + 2 * k), h: r.h * (1 + 2 * k) });
  const la = toLocal(ba, pxA, geoA);
  const lb = toLocal(bb, pxB, geoB);
  const un = rectUnion(la, lb);
  // 出発点: 絵のある範囲どうしを重ねる。範囲がほぼ重なっている2枚だけ「そのままの位置」も試し、はっきり合う方を使う
  // （離れた2枚をそのままの位置で合わせると、絵を縮めて消す答えになりやすい）
  const cands = [[pad(la, 0.06), pad(lb, 0.06)]];
  const ix = Math.max(0, Math.min(la.x + la.w, lb.x + lb.w) - Math.max(la.x, lb.x));
  const iy = Math.max(0, Math.min(la.y + la.h, lb.y + lb.h) - Math.max(la.y, lb.y));
  const iou = (ix * iy) / Math.max(1e-9, la.w * la.h + lb.w * lb.h - ix * iy);
  if (iou > 0.6 && iou < 0.97) cands.push([pad(un, 0.06), pad(un, 0.06)]);
  const sizeFor = (ra, rb, max) => {
    const w = (ra.w + rb.w) / 2;
    const h = (ra.h + rb.h) / 2;
    const pa = toPx(ra, pxA, geoA);
    const pb = toPx(rb, pxB, geoB);
    const srcMax = Math.max((pa.w + pb.w) / 2, (pa.h + pb.h) / 2);
    const m = clampNum(Math.min(max, srcMax), WORK_MIN, max);
    const k = m / Math.max(w, h);
    return [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k))];
  };
  let pick = cands[0];
  if (cands.length > 1) {
    let best = Infinity;
    for (const c of cands) {
      const [w, h] = sizeFor(c[0], c[1], 48);
      const s = solve(pxA, pxB, toPx(c[0], pxA, geoA), toPx(c[1], pxB, geoB), w, h, false).score * (c[0].w * c[0].h + c[1].w * c[1].h);
      if (s < best * 0.85) {
        best = s;
        pick = c;
      }
    }
  }
  const [W, H] = sizeFor(pick[0], pick[1], WORK_MAX);
  const r = solve(pxA, pxB, toPx(pick[0], pxA, geoA), toPx(pick[1], pxB, geoB), W, H, true);
  // 保持するのは粗い格子だけ（1組あたり数KB）
  const gw = Math.min(W, Math.max(2, Math.round(W / 3)));
  const gh = Math.min(H, Math.max(2, Math.round(H / 3)));
  const u = upsampleField(smooth3(r.u, W, H), W, H, gw, gh, 1 / W); // 0..1 の割合で持つ
  const v = upsampleField(smooth3(r.v, W, H), W, H, gw, gh, 1 / H);
  preventFolds(u, v, gw, gh);
  return { ra: pick[0], rb: pick[1], gw, gh, u, v, score: r.score };
}

// 隣どうしの変位の差が大きすぎると、面が折り返して絵が裂ける（逆算も収束しない）。
// その場所だけをならして、必ず一対一の対応にする。
const FOLD_LIMIT = 0.62;
function preventFolds(u, v, gw, gh) {
  const mark = new Uint8Array(gw * gh);
  for (let pass = 0; pass < 60; pass++) {
    mark.fill(0);
    let bad = 0;
    const test = (i, k) => {
      const d = Math.abs(u[k] - u[i]) * gw + Math.abs(v[k] - v[i]) * gh;
      if (d > FOLD_LIMIT) {
        mark[i] = 1;
        mark[k] = 1;
        bad++;
      }
    };
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        if (x < gw - 1) test(i, i + 1);
        if (y < gh - 1) test(i, i + gw);
      }
    }
    if (!bad) return pass;
    const su = smooth3(u, gw, gh);
    const sv = smooth3(v, gw, gh);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        // 印の付いた点とその隣をならす
        if (mark[i] || (x > 0 && mark[i - 1]) || (x < gw - 1 && mark[i + 1]) || (y > 0 && mark[i - gw]) || (y < gh - 1 && mark[i + gw])) {
          u[i] = su[i];
          v[i] = sv[i];
        }
      }
    }
  }
  return 60;
}

function smooth3(u, W, H) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      let n = 0;
      for (let j = -1; j <= 1; j++) {
        const yy = y + j;
        if (yy < 0 || yy >= H) continue;
        for (let i = -1; i <= 1; i++) {
          const xx = x + i;
          if (xx < 0 || xx >= W) continue;
          const w = (i ? 1 : 2) * (j ? 1 : 2);
          s += u[yy * W + xx] * w;
          n += w;
        }
      }
      out[y * W + x] = s / n;
    }
  }
  return out;
}

/** A↔B を入れ替えた場（配列は共有） */
export function reverseMorphField(f) {
  return { ...f, ra: f.rb, rb: f.ra, sign: -(f.sign || 1) };
}

/**
 * 途中 t の画面上の点 (x,y) が、A と B のどの点にあたるかを返す（out = [ax, ay, bx, by]）。
 */
export function mapMorphPoint(f, t, x, y, out) {
  const rx = f.ra.x + (f.rb.x - f.ra.x) * t;
  const ry = f.ra.y + (f.rb.y - f.ra.y) * t;
  const rw = f.ra.w + (f.rb.w - f.ra.w) * t;
  const rh = f.ra.h + (f.rb.h - f.ra.h) * t;
  const qx = (x - rx) / rw;
  const qy = (y - ry) / rh;
  const k = 2 * t - 1;
  let px = qx;
  let py = qy;
  let du = 0;
  let dv = 0;
  const s = f.sign || 1;
  const { gw, gh, u, v } = f;
  for (let it = 0; it < 7; it++) {
    let gx = px * gw - 0.5;
    let gy = py * gh - 0.5;
    gx = gx < 0 ? 0 : gx > gw - 1 ? gw - 1 : gx;
    gy = gy < 0 ? 0 : gy > gh - 1 ? gh - 1 : gy;
    const x0 = gx | 0;
    const y0 = gy | 0;
    const x1 = x0 < gw - 1 ? x0 + 1 : x0;
    const y1 = y0 < gh - 1 ? y0 + 1 : y0;
    const fx = gx - x0;
    const fy = gy - y0;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    du = s * (u[y0 * gw + x0] * w00 + u[y0 * gw + x1] * w10 + u[y1 * gw + x0] * w01 + u[y1 * gw + x1] * w11);
    dv = s * (v[y0 * gw + x0] * w00 + v[y0 * gw + x1] * w10 + v[y1 * gw + x0] * w01 + v[y1 * gw + x1] * w11);
    const nx = qx - k * du;
    const ny = qy - k * dv;
    // 振動を抑えるため後半は半分ずつ寄せる
    if (it < 3) {
      px = nx;
      py = ny;
    } else {
      px = (px + nx) * 0.5;
      py = (py + ny) * 0.5;
    }
  }
  out[0] = f.ra.x + (px - du) * f.ra.w;
  out[1] = f.ra.y + (py - dv) * f.ra.h;
  out[2] = f.rb.x + (px + du) * f.rb.w;
  out[3] = f.rb.y + (py + dv) * f.rb.h;
  return out;
}

/** 絵のある範囲（描画px）。空なら null。 */
export function morphLocalBounds(px, geo) {
  if (!px || px.empty) return null;
  const kx = geo.w / px.width;
  const ky = geo.h / px.height;
  return { x: geo.x + px.bounds.x * kx, y: geo.y + px.bounds.y * ky, w: px.bounds.w * kx, h: px.bounds.h * ky };
}

/**
 * 途中の絵を dst（ImageData の Uint32Array ビュー・ストレートアルファ）へ描く。
 * A / B: { px, geo } または null（null 側は描かない）
 * mapFn(x, y, out): 画面の点 → [ax, ay, bx, by]
 * rect: 出力の範囲（描画px）、W,H: 出力の画素数、wB: B の割合（0〜1）
 */
export function warpBlend(dst, W, H, rect, layerA, layerB, wB, mapFn) {
  const CELL = 8;
  const nx = Math.max(1, Math.ceil(W / CELL));
  const ny = Math.max(1, Math.ceil(H / CELL));
  const nodes = new Float64Array((nx + 1) * (ny + 1) * 4);
  const tmp = [0, 0, 0, 0];
  const A = layerA && !layerA.px.empty && wB < 0.998 ? layerA : null;
  const B = layerB && !layerB.px.empty && wB > 0.002 ? layerB : null;
  dst.fill(0);
  if (!A && !B) return;
  const kax = A ? A.px.width / A.geo.w : 0;
  const kay = A ? A.px.height / A.geo.h : 0;
  const kbx = B ? B.px.width / B.geo.w : 0;
  const kby = B ? B.px.height / B.geo.h : 0;
  for (let j = 0; j <= ny; j++) {
    const yy = rect.y + (Math.min(H, j * CELL) / H) * rect.h;
    for (let i = 0; i <= nx; i++) {
      mapFn(rect.x + (Math.min(W, i * CELL) / W) * rect.w, yy, tmp);
      const o = (j * (nx + 1) + i) * 4;
      // 画素の中心ぶん（-0.5）を引き、16.8 の固定小数で持つ
      if (A) {
        nodes[o] = ((tmp[0] - A.geo.x) * kax - 0.5 - A.px.ox) * 256;
        nodes[o + 1] = ((tmp[1] - A.geo.y) * kay - 0.5 - A.px.oy) * 256;
      }
      if (B) {
        nodes[o + 2] = ((tmp[2] - B.geo.x) * kbx - 0.5 - B.px.ox) * 256;
        nodes[o + 3] = ((tmp[3] - B.geo.y) * kby - 0.5 - B.px.oy) * 256;
      }
    }
  }
  if (A) warpInto(dst, W, H, CELL, nx, ny, nodes, 0, A.px, 256, false);
  if (B) {
    if (!A) warpInto(dst, W, H, CELL, nx, ny, nodes, 2, B.px, 256, false);
    else warpInto(dst, W, H, CELL, nx, ny, nodes, 2, B.px, Math.round(clampNum(wB, 0, 1) * 256), true);
  }
  // アルファを割り戻す（ImageData はストレートアルファ）
  const n = W * H;
  for (let i = 0; i < n; i++) {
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

// 1枚を変形して dst へ書く（mix=true なら、いまの dst と w256/256 の割合で混ぜる）。
// 2色ずつまとめて掛ける整数演算の一次補間。
function warpInto(dst, W, H, CELL, nx, ny, nodes, k, px, w256, mix) {
  const { p32, pw, ph } = px;
  const maxX = (pw - 1) * 256;
  const maxY = (ph - 1) * 256;
  const inv = 256 - w256;
  const M = 0x00ff00ff;
  for (let j = 0; j < ny; j++) {
    const y0 = j * CELL;
    const y1 = Math.min(H, y0 + CELL);
    const chInv = 1 / (y1 - y0);
    for (let i = 0; i < nx; i++) {
      const x0 = i * CELL;
      const x1 = Math.min(W, x0 + CELL);
      const cw = x1 - x0;
      const a = (j * (nx + 1) + i) * 4 + k;
      const c = a + (nx + 1) * 4;
      const ax = nodes[a];
      const ay = nodes[a + 1];
      const bx = nodes[a + 4];
      const by = nodes[a + 5];
      const cx = nodes[c];
      const cy = nodes[c + 1];
      const dx = nodes[c + 4];
      const dy = nodes[c + 5];
      // セル全体が絵の外なら飛ばす
      const outside =
        (ax < 0 && bx < 0 && cx < 0 && dx < 0) ||
        (ay < 0 && by < 0 && cy < 0 && dy < 0) ||
        (ax >= maxX && bx >= maxX && cx >= maxX && dx >= maxX) ||
        (ay >= maxY && by >= maxY && cy >= maxY && dy >= maxY);
      if (outside && !mix) continue;
      for (let y = y0; y < y1; y++) {
        const fy = (y - y0 + 0.5) * chInv;
        const lx = ax + (cx - ax) * fy;
        const ly = ay + (cy - ay) * fy;
        const sx = (bx + (dx - bx) * fy - lx) / cw;
        const sy = (by + (dy - by) * fy - ly) / cw;
        let px8 = lx + sx * 0.5;
        let py8 = ly + sy * 0.5;
        let o = y * W + x0;
        for (let x = 0; x < cw; x++, o++, px8 += sx, py8 += sy) {
          let rb = 0;
          let ag = 0;
          if (px8 >= 0 && py8 >= 0 && px8 < maxX && py8 < maxY) {
            const ix = px8 | 0;
            const iy = py8 | 0;
            const q = (iy >> 8) * pw + (ix >> 8);
            const c0 = p32[q];
            const c1 = p32[q + 1];
            const c2 = p32[q + pw];
            const c3 = p32[q + pw + 1];
            if (c0 === c1 && c0 === c2 && c0 === c3) {
              rb = c0 & M;
              ag = (c0 >>> 8) & M;
            } else {
              const ffx = ix & 255;
              const ffy = iy & 255;
              const w11 = (ffx * ffy + 128) >> 8;
              const w10 = ffx - w11;
              const w01 = ffy - w11;
              const w00 = 256 - ffx - ffy + w11;
              rb = ((Math.imul(c0 & M, w00) + Math.imul(c1 & M, w10) + Math.imul(c2 & M, w01) + Math.imul(c3 & M, w11) + 0x00800080) >>> 8) & M;
              ag =
                ((Math.imul((c0 >>> 8) & M, w00) + Math.imul((c1 >>> 8) & M, w10) + Math.imul((c2 >>> 8) & M, w01) + Math.imul((c3 >>> 8) & M, w11) + 0x00800080) >>> 8) & M;
            }
          }
          if (mix) {
            const e = dst[o];
            rb = ((Math.imul(e & M, inv) + Math.imul(rb, w256) + 0x00800080) >>> 8) & M;
            ag = ((Math.imul((e >>> 8) & M, inv) + Math.imul(ag, w256) + 0x00800080) >>> 8) & M;
          }
          dst[o] = (rb | (ag << 8)) >>> 0;
        }
      }
    }
  }
}

// ------------------------------------------------------------------
// いつ・どの2枚の・どの途中か（時刻 → 変形の状態）
// ------------------------------------------------------------------
// 切替を「道のり」として扱う。変形でつなぐ切替が続けて来たときは1つの動きにまとめ、
// 最初の切替時刻から「つなぐ時間」で最後の絵まで進む（正面→15°→30° が途中で止まらない。
// 切替の列が長いときは、最後の切替からその半分の時間まで延ばす）。
//   node: { assetId, t0, t1 } … その絵が出ている時間帯（クリップ内の秒）
//   run : { start, end, segs, cut } … segs は {a,b,m0,m1,app0,app1,len} の列
const EPS = 0.001;

/** 切替1件のつなぐ秒数（0=カット）。 */
export function swapMorphSeconds(clip, sw) {
  if (sw.morph === 0 || sw.morph === false) return 0;
  if (Number(sw.morph) > 0) return clampNum(Number(sw.morph), SWAP_MORPH_MIN_SEC, SWAP_MORPH_MAX_SEC);
  const cfg = clip.swapMorph;
  return cfg && cfg.enabled === true ? normalizeSwapMorph(cfg).duration : 0;
}

/** このクリップ自身の切替に、変形でつなぐ所（または途中で止める所）があるか */
export function clipUsesSwapMorph(clip) {
  const swaps = clip?.assetSwaps;
  if (!Array.isArray(swaps) || swaps.length === 0) return false;
  if (clip.swapMorph?.enabled === true) return true;
  for (const s of swaps) if (Number(s.morph) > 0 || Number(s.morphTo) < 0.999) return true;
  return false;
}

const planCache = new WeakMap(); // assetSwaps の配列 -> { morph, assetId, runs }

/** クリップの切替を run の列にする（配列ごとにキャッシュ） */
export function getMorphPlan(clip) {
  if (!clipUsesSwapMorph(clip)) return null;
  const swaps = clip.assetSwaps;
  const hit = planCache.get(swaps);
  if (hit && hit.cfg === clip.swapMorph && hit.assetId === clip.assetId) return hit;
  const runs = [];
  let state = { a: null, b: { assetId: clip.assetId, t0: 0, t1: Infinity }, m: 1, app: 1 };
  const pushTo = (segs, node, to) => {
    if (node.assetId === state.b.assetId) {
      if (!state.a) to = 1; // 相手の絵が無い（ずっと同じ絵）ので、途中で止める指定は意味を持たない
      // 同じ絵へ（途中で止めていた続き、または何も変わらない）
      const app1 = to >= 0.5 ? 1 : 0;
      if (Math.abs(to - state.m) > 1e-6) segs.push({ a: state.a, b: node, m0: state.m, m1: to, app0: state.app, app1, cont: true });
      state = { a: state.a, b: node, m: to, app: app1 };
      return;
    }
    if (state.a && state.m < 0.999 && node.assetId === state.a.assetId) {
      // 来た道を戻る
      const app1 = to >= 0.5 ? 1 : 0;
      segs.push({ a: state.b, b: node, m0: 1 - state.m, m1: to, app0: 1 - state.app, app1 });
      state = { a: state.b, b: node, m: to, app: app1 };
      return;
    }
    if (state.a && state.m < 0.999) {
      segs.push({ a: state.a, b: state.b, m0: state.m, m1: 1, app0: state.app, app1: 1, cont: true });
    }
    const app1 = to >= 0.5 ? 1 : 0;
    segs.push({ a: state.b, b: node, m0: 0, m1: to, app0: 0, app1 });
    state = { a: state.b, b: node, m: to, app: app1 };
  };
  let run = null;
  for (let i = 0; i < swaps.length; i++) {
    const sw = swaps[i];
    const t = Math.max(0, Number(sw.time) || 0);
    const to = Number(sw.morphTo) < 0.999 ? clampNum(Number(sw.morphTo), 0.01, 1) : 1;
    const dur = t <= EPS ? 0 : swapMorphSeconds(clip, sw);
    state.b.t1 = t;
    const node = { assetId: sw.assetId, t0: t, t1: Infinity };
    const overlaps = dur > 0 && run && !run.cut && t < run.end - EPS;
    // すぐ引き返す切替（右へ向いて、すぐ正面へ戻る）は、行きをその時刻までに終わらせて別の動きにする
    const turnsBack = overlaps && state.m >= 0.999 && state.a && node.assetId === state.a.assetId && t - run.start >= 0.06;
    if (turnsBack) run.end = t;
    if (overlaps && !turnsBack) {
      const n = run.segs.length;
      pushTo(run.segs, node, to);
      if (run.segs.length > n) run.end = Math.max(run.end, t + dur / 2);
    } else {
      run = { start: t, end: t + dur, segs: [], cut: dur <= 0, first: i };
      if (dur <= 0) {
        // カット。途中で止める指定（morphTo）だけは守る
        const same = node.assetId === state.b.assetId;
        const a = same ? state.a : state.b;
        const m = a ? to : 1;
        state = { a, b: node, m, app: m >= 0.5 ? 1 : 0 };
      } else {
        pushTo(run.segs, node, to);
        // 同じ絵への切替は動きにならない（ここから時間を数え始めない）
        if (run.segs.length === 0) {
          run.end = t;
          run.cut = true;
        }
      }
      runs.push(run);
    }
    run.rest = state;
    run.last = i;
  }
  for (const r of runs) {
    r.total = 0;
    r.segs = r.segs.filter((s) => s.a && Math.abs(s.m1 - s.m0) > 1e-6);
    for (const s of r.segs) {
      s.from = r.total;
      r.total += Math.abs(s.m1 - s.m0);
    }
  }
  const plan = { cfg: clip.swapMorph, assetId: clip.assetId, runs, linear: clip.swapMorph?.easing === 'linear' };
  planCache.set(swaps, plan);
  return plan;
}

const smooth01 = (x) => x * x * (3 - 2 * x);

// 途中 m での B の濃さ。形は揃っているので、中ほどの短い間だけで入れ替える（二重に見えるコマを減らす）。
function mixAt(m, m0, m1, app0, app1) {
  if (app0 === app1) return app1;
  const lo = Math.min(m0, m1);
  const hi = Math.max(m0, m1);
  const hw = Math.min(0.1, (hi - lo) / 2);
  const c = clampNum(0.5, lo + hw, hi - hw);
  const k = smooth01(clampNum((m - (c - hw)) / (2 * hw || 1e-6), 0, 1));
  return app1 > app0 === m1 > m0 ? k : 1 - k;
}

/**
 * 時刻 relT（クリップ内の秒）の変形の状態。変形していなければ null（従来どおりの1枚）。
 * { a, b: node, m: 0〜1, w: B の濃さ, wNew: 新しい絵を基準にした濃さ（子パーツ用）, run }
 */
export function evaluateSwapMorph(clip, relT) {
  const plan = getMorphPlan(clip);
  if (!plan) return null;
  const { runs } = plan;
  let run = null;
  for (let i = runs.length - 1; i >= 0; i--) {
    if (relT >= runs[i].start - 0.0001) {
      run = runs[i];
      break;
    }
  }
  if (!run) return null;
  if (relT >= run.end - 0.0001 || run.segs.length === 0) {
    const s = run.rest;
    if (!s.a || s.m >= 0.999) return null;
    return { a: s.a, b: s.b, m: s.m, w: s.app, wNew: 1, run };
  }
  let u = clampNum((relT - run.start) / Math.max(1e-6, run.end - run.start), 0, 1);
  if (!plan.linear) u = smooth01(u);
  const d = u * run.total;
  let seg = run.segs[run.segs.length - 1];
  for (const s of run.segs) {
    if (d <= s.from + Math.abs(s.m1 - s.m0)) {
      seg = s;
      break;
    }
  }
  const len = Math.abs(seg.m1 - seg.m0);
  const m = seg.m0 + (seg.m1 - seg.m0) * clampNum((d - seg.from) / len, 0, 1);
  return { a: seg.a, b: seg.b, m, w: mixAt(m, seg.m0, seg.m1, seg.app0, seg.app1), wNew: seg.cont ? 1 : mixAt(m, seg.m0, seg.m1, 0, 1), run };
}

/** 切り分けの位置で表示中の状態を、0秒の切替として書き直す（分割・区間の切り出し用） */
export function carrySwapsAtCut(clip, relT) {
  const swaps = (Array.isArray(clip?.assetSwaps) ? clip.assetSwaps : []).slice().sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
  let active = null;
  for (const sw of swaps) if ((Number(sw.time) || 0) <= relT + 0.0001) active = sw;
  if (!active) return [];
  const out = { ...active, time: 0 };
  delete out.morph; // 0秒の切替は動きにならない
  if (!(Number(active.morphTo) < 0.999)) return [out];
  // 切り口より後の切替は見ない（同じ動きにまとまっていると、相手の絵が後の物に変わるため）
  const plan = getMorphPlan({ ...clip, assetSwaps: swaps.filter((sw) => (Number(sw.time) || 0) <= relT + 0.0001) });
  let rest = null;
  for (const r of plan?.runs || []) if (r.start <= relT + 0.0001) rest = r.rest;
  // 途中で止めた絵は、相手の絵が無いと形が決まらないので一緒に持っていく
  return rest?.a ? [{ time: 0, assetId: rest.a.assetId }, out] : [out];
}

// ------------------------------------------------------------------
// 絵の画素・対応の場・できあがりのキャッシュ
// ------------------------------------------------------------------
const SOURCE_BUDGET_BYTES = 12 * 1024 * 1024; // 読み出した画素の保持上限（使っている組は超えても残す）
const FIELD_MAX = 240; // 1組あたり最大 約15KB
const OUT_MAX_ENTRIES = 12;
const OUT_MAX_PIXELS = 1.6 * 1024 * 1024;
const OUT_ONE_MAX_PIXELS = 1.2 * 1024 * 1024;
const FIELD_SRC_MAX = 1024;

let useClock = 0;
let nextId = 1;
const drawableIds = new WeakMap();
const idOf = (d) => {
  let id = drawableIds.get(d);
  if (!id) {
    id = nextId++;
    drawableIds.set(d, id);
  }
  return `${id}.${d.__vsContentVersion || 0}`;
};

const sources = new Map(); // `${idOf}@${level}` -> { src, used }
let sourceBytes = 0;
const fields = new Map(); // key -> field|null（挿入順＝古い順）
const outs = new Map(); // key -> { canvas, pixels }
let outPixels = 0;
export const morphStats = { fieldBuilds: 0, fieldMs: 0, renders: 0, renderMs: 0, outHits: 0 };

/** 画面でもワーカーでも使える空のキャンバス（v8.4.0 から flexBone.js も使う）。 */
export function newMorphCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
let readCanvas = null;

export function getMorphSource(drawable, level) {
  const key = `${idOf(drawable)}@${level}`;
  const hit = sources.get(key);
  if (hit) {
    hit.used = ++useClock;
    return hit.src;
  }
  const w = Math.max(1, Math.round(drawable.width / 2 ** level));
  const h = Math.max(1, Math.round(drawable.height / 2 ** level));
  if (!readCanvas) readCanvas = newMorphCanvas(w, h);
  readCanvas.width = w;
  readCanvas.height = h;
  const c = readCanvas.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingEnabled = true;
  try {
    c.imageSmoothingQuality = 'high';
  } catch (_) {}
  c.drawImage(drawable, 0, 0, w, h);
  const src = packMorphSource(c.getImageData(0, 0, w, h).data, w, h);
  readCanvas.width = 1; // 読み出し用の大きなキャンバスを持ち続けない
  readCanvas.height = 1;
  sources.set(key, { src, used: ++useClock });
  sourceBytes += src.bytes;
  if (sourceBytes > SOURCE_BUDGET_BYTES) {
    const list = [...sources.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of list) {
      if (sourceBytes <= SOURCE_BUDGET_BYTES || e.used > useClock - 4) break;
      sources.delete(k);
      sourceBytes -= e.src.bytes;
    }
  }
  return src;
}

/** 読み出した画素・途中の絵を手放す（対応の場は小さいので残す）。 */
export function clearMorphImageCaches({ fields: alsoFields = false } = {}) {
  sources.clear();
  sourceBytes = 0;
  for (const e of outs.values()) {
    e.canvas.width = 1;
    e.canvas.height = 1;
  }
  outs.clear();
  outPixels = 0;
  if (alsoFields) fields.clear();
}

export function getMorphCacheStats() {
  return { sources: sources.size, sourceBytes, fields: fields.size, outs: outs.size, outBytes: outPixels * 4, ...morphStats };
}

const fieldLevel = (d) => {
  let l = 0;
  let m = Math.max(d.width, d.height);
  while (m > FIELD_SRC_MAX) {
    m /= 2;
    l++;
  }
  return l;
};
// 色の透明化を使うクリップでは、対応は元の絵から求める（キーが動いても毎コマ計算し直さない）
const fieldDrawable = (layer) => layer.base || layer.drawable;
const geoKey = (g) => `${g.x.toFixed(2)},${g.y.toFixed(2)},${g.w.toFixed(2)},${g.h.toFixed(2)}`;

/** layer = { id: 素材ID, drawable, geo, base? }。A→B の対応（どちらかが空なら null）。 */
export function getMorphField(layerA, layerB) {
  const ka = `${idOf(fieldDrawable(layerA))}/${geoKey(layerA.geo)}`;
  const kb = `${idOf(fieldDrawable(layerB))}/${geoKey(layerB.geo)}`;
  // 向きによらず同じ場を使う（行きと帰りで同じ形を通る）
  // 並べ方は素材IDで決める。読み込み順で決めると、プレビューと並列ワーカーで僅かに違う場になる
  const flip = layerA.id !== undefined && layerB.id !== undefined && layerA.id !== layerB.id ? String(layerA.id) > String(layerB.id) : ka > kb;
  const key = flip ? `${kb}|${ka}` : `${ka}|${kb}`;
  let f;
  if (fields.has(key)) {
    f = fields.get(key);
    fields.delete(key);
    fields.set(key, f);
  } else {
    const t0 = Date.now();
    const A = flip ? layerB : layerA;
    const B = flip ? layerA : layerB;
    f = buildMorphField(
      getMorphSource(fieldDrawable(A), fieldLevel(fieldDrawable(A))),
      getMorphSource(fieldDrawable(B), fieldLevel(fieldDrawable(B))),
      A.geo,
      B.geo
    );
    if (f) f.key = key;
    morphStats.fieldBuilds++;
    morphStats.fieldMs += Date.now() - t0;
    fields.set(key, f);
    while (fields.size > FIELD_MAX) fields.delete(fields.keys().next().value);
  }
  return f && flip ? reverseMorphField(f) : f;
}

export function hasMorphField(layerA, layerB) {
  const ka = `${idOf(fieldDrawable(layerA))}/${geoKey(layerA.geo)}`;
  const kb = `${idOf(fieldDrawable(layerB))}/${geoKey(layerB.geo)}`;
  return fields.has(`${ka}|${kb}`) || fields.has(`${kb}|${ka}`);
}

const affApply = (M, x, y, out) => {
  out[0] = M[0] * x + M[2] * y + M[4];
  out[1] = M[1] * x + M[3] * y + M[5];
  return out;
};
const affInverse = (M) => {
  const d = M[0] * M[3] - M[1] * M[2];
  if (Math.abs(d) < 1e-9) return null;
  return [M[3] / d, -M[1] / d, -M[2] / d, M[0] / d, (M[2] * M[5] - M[3] * M[4]) / d, (M[1] * M[4] - M[0] * M[5]) / d];
};

/** 子パーツの2枚が、親の動きで説明できる位置にあるか（範囲の重なりで見る） */
function followsParentField(f, M, Mi, A, B) {
  const ba = morphLocalBounds(A.src, A.geo);
  const bb = morphLocalBounds(B.src, B.geo);
  if (!ba || !bb) return true; // 片方が空の絵なら、親の動きに合わせるしかない
  const p = [0, 0, 0, 0];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 9; i++) {
    affApply(M, bb.x + (bb.w * (i % 3)) / 2, bb.y + (bb.h * Math.floor(i / 3)) / 2, p);
    mapMorphPoint(f, 1, p[0], p[1], p);
    affApply(Mi, p[0], p[1], p);
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  const ix = Math.max(0, Math.min(x1, ba.x + ba.w) - Math.max(x0, ba.x));
  const iy = Math.max(0, Math.min(y1, ba.y + ba.h) - Math.max(y0, ba.y));
  return (ix * iy) / Math.max(1e-6, (x1 - x0) * (y1 - y0) + ba.w * ba.h - ix * iy) >= 0.45;
}

/**
 * 途中の絵を作って返す: { canvas, x, y, w, h }（軸原点の描画px）。描く物が無ければ null。
 * layerA / layerB: { drawable, geo }、m: 途中（0=A, 1=B）、w: B の濃さ
 * parent: { layerA, layerB, m, matrix } … 親の変形に合わせる子パーツのとき（matrix は子→親の座標）
 * pxPerUnit: 描画px 1 あたりの表示画素数
 * raw: true なら絵の代わりに画素を返す { src, geo, key }（この後しなるボーンで曲げるとき, v8.4.0）
 */
export function renderMorph({ layerA, layerB, m, w, parent = null, pxPerUnit = 1, raw = false }) {
  const dA = layerA.drawable.width / layerA.geo.w;
  const dB = layerB.drawable.width / layerB.geo.w;
  const want = Math.max(1e-4, pxPerUnit) * 1.5;
  const levelOf = (d) => clampNum(Math.floor(Math.log2(Math.max(1, (d / want) * 1.05))), 0, 6);
  const lA = levelOf(dA);
  const lB = levelOf(dB);
  // 縮小表示では表示の1.5倍まで、拡大表示では表示と同じ細かさで作る（元の絵の細かさで作って
  // 引き伸ばすと、補間が2回掛かって動いている間だけ甘く見える）
  const srcDensity = Math.max(dA / 2 ** lA, dB / 2 ** lB);
  let density = Math.max(Math.min(srcDensity, want), Math.min(want / 1.5, srcDensity * 2));
  const A = { ...layerA, src: getMorphSource(layerA.drawable, lA) };
  const B = { ...layerB, src: getMorphSource(layerB.drawable, lB) };
  if (A.src.empty && B.src.empty) return null;
  if ((A.src.empty && w < 0.002) || (B.src.empty && w > 0.998)) return null;

  let mapFn = null;
  let mapKey = '';
  let bounds = null;
  if (parent) {
    const pf = getMorphField(parent.layerA, parent.layerB);
    const M = parent.matrix;
    const Mi = affInverse(M);
    if (pf && Mi && followsParentField(pf, M, Mi, A, B)) {
      const pm = parent.m;
      mapFn = (x, y, out) => {
        const X = M[0] * x + M[2] * y + M[4];
        const Y = M[1] * x + M[3] * y + M[5];
        mapMorphPoint(pf, pm, X, Y, out);
        const ax = out[0];
        const ay = out[1];
        const bx = out[2];
        const by = out[3];
        out[0] = Mi[0] * ax + Mi[2] * ay + Mi[4];
        out[1] = Mi[1] * ax + Mi[3] * ay + Mi[5];
        out[2] = Mi[0] * bx + Mi[2] * by + Mi[4];
        out[3] = Mi[1] * bx + Mi[3] * by + Mi[5];
        return out;
      };
      mapKey = `P${pf.key}${pf.sign || 1}@${pm.toFixed(5)}@${M.map((v) => v.toFixed(3)).join(',')}`;
    }
  }
  if (!mapFn) {
    const f = getMorphField(layerA, layerB);
    if (f) {
      mapFn = (x, y, out) => mapMorphPoint(f, m, x, y, out);
      mapKey = `O@${m.toFixed(5)}`;
    } else {
      // 対応が無い（片方が空）: 形はそのままで濃さだけ替える
      mapFn = (x, y, out) => {
        out[0] = x;
        out[1] = y;
        out[2] = x;
        out[3] = y;
        return out;
      };
      mapKey = 'I';
    }
  }
  const ba = morphLocalBounds(A.src, A.geo);
  const bb = morphLocalBounds(B.src, B.geo);
  bounds = ba && bb ? rectUnion(ba, bb) : ba || bb;
  if (parent && (!ba || !bb)) {
    // 片方が空なら、もう片方が動いて行く先まで含める
    const g = rectUnion(parentTravel(bounds), bounds);
    bounds = g;
  }
  const px = Math.max(2 / density, (bounds.w + bounds.h) * 0.02);
  const rect = { x: bounds.x - px, y: bounds.y - px, w: bounds.w + px * 2, h: bounds.h + px * 2 };
  const area = rect.w * rect.h * density * density;
  if (area > OUT_ONE_MAX_PIXELS) density *= Math.sqrt(OUT_ONE_MAX_PIXELS / area);
  const W = Math.max(1, Math.ceil(rect.w * density));
  const H = Math.max(1, Math.ceil(rect.h * density));

  const key = `${idOf(layerA.drawable)}|${idOf(layerB.drawable)}|${geoKey(layerA.geo)}|${geoKey(layerB.geo)}|${mapKey}|${w.toFixed(4)}|${W}x${H}`;
  if (raw) {
    const data = new Uint8ClampedArray(W * H * 4);
    warpBlend(new Uint32Array(data.buffer), W, H, rect, { px: A.src, geo: A.geo }, { px: B.src, geo: B.geo }, w, mapFn);
    return { src: packMorphSource(data, W, H), geo: rect, key };
  }
  let e = outs.get(key);
  if (e) {
    morphStats.outHits++;
    outs.delete(key);
    outs.set(key, e);
    return { canvas: e.canvas, ...rect };
  }
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  // 古いできあがりを捨て、キャンバスは使い回す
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
  const c = canvas.getContext('2d');
  const img = c.createImageData(W, H);
  warpBlend(new Uint32Array(img.data.buffer), W, H, rect, { px: A.src, geo: A.geo }, { px: B.src, geo: B.geo }, w, mapFn);
  c.putImageData(img, 0, 0);
  outs.set(key, { canvas, pixels: W * H });
  outPixels += W * H;
  morphStats.renders++;
  morphStats.renderMs += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return { canvas, ...rect };

  function parentTravel(r) {
    const pf = getMorphField(parent.layerA, parent.layerB);
    const M = parent.matrix;
    const Mi = affInverse(M);
    if (!pf || !Mi) return r;
    // 空でない側の端を、親の反対側の絵の位置へ写す
    const from = ba ? 0 : 1;
    const p = [0, 0, 0, 0];
    let out = null;
    for (let i = 0; i < 9; i++) {
      affApply(M, r.x + (r.w * (i % 3)) / 2, r.y + (r.h * Math.floor(i / 3)) / 2, p);
      mapMorphPoint(pf, from, p[0], p[1], p);
      const q = from === 0 ? [p[2], p[3]] : [p[0], p[1]];
      affApply(Mi, q[0], q[1], q);
      const one = { x: q[0], y: q[1], w: 0, h: 0 };
      out = out ? rectUnion(out, one) : one;
    }
    return out;
  }
}

/** 変形なしで1枚だけ描けばよい状態か（始まりの瞬間など）。'a' | 'b' | null */
export function plainSideOf(m, w) {
  if (m <= 0.0015 && w <= 0.002) return 'a';
  if (m >= 0.9985 && w >= 0.998) return 'b';
  return null;
}

/** 親の絵 node が出ている間の、時刻 relT にいちばん近い時刻（子パーツの絵を選ぶため） */
export function clampToNode(node, relT) {
  const span = node.t1 - node.t0;
  const d = Math.min(0.02, span / 3);
  return clampNum(relT, node.t0 + d, node.t1 - d);
}
