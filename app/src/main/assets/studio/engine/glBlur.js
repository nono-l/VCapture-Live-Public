/**
 * v6.18.23: キャンバスの ctx.filter（blur）が使えないブラウザ（iPhone / iPad の Safari など）向けの
 * WebGL ガウスぼかし。擬似ライト影のぼかしに使う。
 *
 * - CSS の blur(σpx) と同じガウス分布（標準偏差 σ、半径 3σ）で、横→縦の2回に分けてぼかす
 * - 画素は「乗算済みアルファ」のまま扱う（キャンバスの合成と同じ）
 * - σ が大きいときは縮小してからぼかし、描くときに拡大する（見た目はほぼ同じ）
 * - WebGL が使えない場合は null を返す（呼び出し側はぼかし無しで描く＝従来の Safari と同じ）
 */

let nativeFilterOk = null;
/** ctx.filter の blur が実際に効くか（プロパティがあっても効かないブラウザがあるので描いて確かめる） */
export function canvasBlurFilterSupported(makeCanvas) {
  if (nativeFilterOk !== null) return nativeFilterOk;
  try {
    const c = makeCanvas();
    c.width = 24;
    c.height = 24;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.filter = 'blur(3px)';
    x.fillStyle = '#000';
    x.fillRect(9, 9, 6, 6);
    x.filter = 'none';
    const a = x.getImageData(4, 12, 1, 1).data[3];
    nativeFilterOk = a > 0;
  } catch (_) {
    nativeFilterOk = false;
  }
  return nativeFilterOk;
}

/** v6.18.25: 影のぼかしの方式（ベンチマーク表示用）'native'＝キャンバスの blur / 'webgl' / 'none'＝ぼかし無し */
export function shadowBlurBackend(makeCanvas) {
  if (canvasBlurFilterSupported(makeCanvas)) return 'native';
  return 'canvas2d';
}

/**
 * v6.18.36: 影の作業キャンバスを CPU 描画（willReadFrequently）にするか。
 * globalThis.__VST_SHADOW_CPU が true / false ならそれに従い、未指定なら自動：
 * キャンバスの blur（ctx.filter）が効かないブラウザ（iPhone / iPad の Safari）では CPU 描画にする。
 * iPhone の実測で、影の細かい描画命令が GPU だと1フレーム約122ms、CPU だと約33ms（3.7倍速）だったため。
 */
let autoShadowCpu = null;
export function shadowCanvasCpu(makeCanvas) {
  const f = globalThis.__VST_SHADOW_CPU;
  if (f === true || f === false) return f;
  if (autoShadowCpu === null) {
    autoShadowCpu = !canvasBlurFilterSupported(
      makeCanvas || (() => (typeof document !== 'undefined' && document.createElement ? document.createElement('canvas') : new OffscreenCanvas(1, 1)))
    );
  }
  return autoShadowCpu;
}

const MAX_TAPS = 32; // 片側のサンプル数（σ ≒ 10.6 まで縮小なし）

// u_uvScale：テクスチャの一部（左上 w×h）だけを使うための縮尺
const VS = `
attribute vec2 a_pos;
uniform float u_flip;
uniform vec2 u_uvScale;
varying vec2 v_uv;
void main() {
  vec2 uv = vec2(a_pos.x * 0.5 + 0.5, u_flip > 0.5 ? 0.5 - a_pos.y * 0.5 : a_pos.y * 0.5 + 0.5);
  v_uv = uv * u_uvScale;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_tex;
uniform vec2 u_dir;
uniform float u_w[${MAX_TAPS + 1}];
uniform int u_n;
varying vec2 v_uv;
void main() {
  vec4 c = texture2D(u_tex, v_uv) * u_w[0];
  for (int i = 1; i <= ${MAX_TAPS}; i++) {
    if (i > u_n) break;
    vec2 o = u_dir * float(i);
    c += (texture2D(u_tex, v_uv + o) + texture2D(u_tex, v_uv - o)) * u_w[i];
  }
  gl_FragColor = c;
}`;

let G = null; // { canvas, gl, prog, loc, buf, texSrc, texMid, fbo, w, h, scratch, sctx }
let glFailed = false;

function makeCanvas(w, h) {
  // メインスレッドでは通常のキャンバス（drawImage で他のキャンバスへ写す互換性が高い）
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

function initGL() {
  if (G || glFailed) return G;
  try {
    const canvas = makeCanvas(64, 64);
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl unavailable');
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader error');
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link error');
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const mkTex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const texSrc = mkTex();
    const texMid = mkTex();
    const fbo = gl.createFramebuffer();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.disable(gl.BLEND);
    G = {
      canvas,
      gl,
      prog,
      texSrc,
      texMid,
      fbo,
      midW: 0,
      midH: 0,
      scratch: null,
      scratchPool: new Map(),
      loc: {
        flip: gl.getUniformLocation(prog, 'u_flip'),
        tex: gl.getUniformLocation(prog, 'u_tex'),
        dir: gl.getUniformLocation(prog, 'u_dir'),
        w: gl.getUniformLocation(prog, 'u_w'),
        n: gl.getUniformLocation(prog, 'u_n'),
        uvScale: gl.getUniformLocation(prog, 'u_uvScale'),
      },
    };
    gl.uniform1i(G.loc.tex, 0);
    return G;
  } catch (err) {
    console.warn('[VERMILION] WebGLぼかしを使えません（影はぼかし無しになります）:', err);
    glFailed = true;
    G = null;
    return null;
  }
}

function getScratch(g, w, h) {
  const key = `${w}x${h}`;
  let e = g.scratchPool.get(key);
  if (e) {
    g.scratchPool.delete(key);
    g.scratchPool.set(key, e); // 最近使った順
    return e;
  }
  while (g.scratchPool.size >= 24) g.scratchPool.delete(g.scratchPool.keys().next().value);
  const canvas = makeCanvas(w, h);
  e = { canvas, ctx: canvas.getContext('2d') };
  g.scratchPool.set(key, e);
  return e;
}

const weightCache = new Map();
function gaussWeights(sigma, taps) {
  const key = `${sigma.toFixed(3)}|${taps}`;
  let w = weightCache.get(key);
  if (w) return w;
  w = new Float32Array(MAX_TAPS + 1);
  let sum = 0;
  for (let i = 0; i <= taps; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    w[i] = v;
    sum += i === 0 ? v : 2 * v;
  }
  for (let i = 0; i <= taps; i++) w[i] /= sum;
  if (weightCache.size > 64) weightCache.clear();
  weightCache.set(key, w);
  return w;
}

/**
 * src の範囲 r（x,y,w,h）を σ=blurPx でぼかした画像を返す。
 * 戻り値 { canvas, sx, sy, sw, sh, pad, scale }：canvas の (sx,sy,sw,sh) に、
 * r を四方に pad だけ広げた範囲のぼかし結果が 1/scale の大きさで入っている。
 */
export function glBlurRegion(src, r, blurPx) {
  const g = initGL();
  if (!g || !r || r.w <= 0 || r.h <= 0) return null;
  const { gl } = g;
  if (gl.isContextLost && gl.isContextLost()) {
    G = null;
    return null;
  }
  const pad = Math.ceil(blurPx * 3) + 1;
  // v6.18.24: σ がおよそ3px以下になるまで縮小してからぼかす（ガウスぼかしは縮小しても形が変わらない。
  // ネイティブ blur との差はアルファで最大 5/255 程度、影の不透明度を掛けるとさらに小さい）。
  // GPU へ送る画素とぼかしの計算量が 1/scale² になる。片側 MAX_TAPS にも必ず収める
  const scale = Math.max(1, Math.floor(blurPx / 3), Math.ceil((blurPx * 3) / MAX_TAPS));
  const sigma = blurPx / scale;
  const taps = Math.min(MAX_TAPS, Math.ceil(sigma * 3));
  const fullW = r.w + pad * 2;
  const fullH = r.h + pad * 2;
  const w = Math.max(1, Math.ceil(fullW / scale));
  const h = Math.max(1, Math.ceil(fullH / scale));

  // 1. 範囲（＋透明の余白）を小さなキャンバスへ写す。
  // v6.18.24: 作業キャンバスは 32px 刻みの大きさごとに使い回す（小さなパーツで、大きなパーツ用の
  // 広いキャンバスを丸ごと GPU へ送らないように）
  const scr = getScratch(g, Math.ceil(w / 32) * 32, Math.ceil(h / 32) * 32);
  g.scratch = scr.canvas;
  const sctx = scr.ctx;
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalAlpha = 1;
  sctx.globalCompositeOperation = 'source-over';
  // 全面を消す（ぼかしの端が、前回の残りを拾わないように）
  sctx.clearRect(0, 0, g.scratch.width, g.scratch.height);
  sctx.imageSmoothingEnabled = scale > 1;
  sctx.drawImage(src, r.x, r.y, r.w, r.h, pad / scale, pad / scale, r.w / scale, r.h / scale);

  // 2. GL キャンバスと中間テクスチャを必要な大きさに
  if (g.canvas.width < w || g.canvas.height < h) {
    g.canvas.width = Math.max(g.canvas.width, w);
    g.canvas.height = Math.max(g.canvas.height, h);
  }
  gl.activeTexture(gl.TEXTURE0);
  if (g.midW < w || g.midH < h) {
    g.midW = Math.max(g.midW, w);
    g.midH = Math.max(g.midH, h);
    gl.bindTexture(gl.TEXTURE_2D, g.texMid);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, g.midW, g.midH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.texMid, 0);
  }
  // 写したキャンバス全体を元テクスチャに（大きさは scratch 全体。使うのは左上 w×h）
  gl.bindTexture(gl.TEXTURE_2D, g.texSrc);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.scratch);
  const tw = g.scratch.width;
  const th = g.scratch.height;

  const wts = gaussWeights(sigma, taps);
  gl.uniform1fv(g.loc.w, wts);
  gl.uniform1i(g.loc.n, taps);

  // 3. 横方向：scratch（左上 w×h）→ 中間テクスチャ（左下原点の w×h）
  //    テクスチャ座標は「上が 0」なので、中間テクスチャの行 k ＝ 元画像の行 k になるよう uv を合わせる
  gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
  // 中間テクスチャも全面を消す（縦方向のぼかしが範囲外の古い内容を拾わないように）
  gl.viewport(0, 0, g.midW, g.midH);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.viewport(0, 0, w, h);
  gl.uniform1f(g.loc.flip, 0);
  gl.uniform2f(g.loc.dir, 1 / tw, 0);
  gl.uniform2f(g.loc.uvScale, w / tw, h / th);
  gl.bindTexture(gl.TEXTURE_2D, g.texSrc);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // 4. 縦方向：中間テクスチャ → GL キャンバス（上下を戻して、キャンバスの左上 w×h に置く）
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const ch = g.canvas.height;
  gl.viewport(0, ch - h, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, ch - h, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.SCISSOR_TEST);
  gl.uniform1f(g.loc.flip, 1);
  gl.uniform2f(g.loc.dir, 0, 1 / g.midH);
  gl.uniform2f(g.loc.uvScale, w / g.midW, h / g.midH);
  gl.bindTexture(gl.TEXTURE_2D, g.texMid);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  return { canvas: g.canvas, sx: 0, sy: 0, sw: w, sh: h, pad, scale };
}

// ============================================================================
// v6.18.28: キャンバス2Dだけで行うガウスぼかし（WebGL を使わない）
// iPhone の実測で、WebGL ぼかしは「キャンバス→WebGL→キャンバス」の受け渡しのたびに描画の完了待ちが
// 起き、影1つあたり約11ms（1フレームの大半）かかっていた。
// こちらは縮小した影をずらしながら重みを付けて足し合わせる（'lighter' 合成）ことで、
// 横→縦の分離ガウスをキャンバス2Dの描画命令だけで行う。GPU 上で完結し、完了待ちが起きない。
// ============================================================================
const C2D_POOL = new Map();
function getC2D(key, w, h) {
  const cpu = shadowCanvasCpu(); // v6.18.30〜: CPU 描画の作業キャンバス（v6.18.36〜 Safari では自動で ON）
  const k = `${key}|${w}x${h}${cpu ? '|cpu' : ''}`;
  let e = C2D_POOL.get(k);
  if (e) {
    C2D_POOL.delete(k);
    C2D_POOL.set(k, e);
    return e;
  }
  while (C2D_POOL.size >= 48) C2D_POOL.delete(C2D_POOL.keys().next().value);
  const canvas = makeCanvas(w, h);
  e = { canvas, ctx: canvas.getContext('2d', cpu ? { willReadFrequently: true } : undefined) };
  C2D_POOL.set(k, e);
  return e;
}

const c2dWeightCache = new Map();
function c2dWeights(sigma, radius) {
  const key = `${sigma.toFixed(3)}|${radius}`;
  let w = c2dWeightCache.get(key);
  if (w) return w;
  w = [];
  let sum = 0;
  for (let i = 0; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    w.push(v);
    sum += i === 0 ? v : 2 * v;
  }
  for (let i = 0; i <= radius; i++) w[i] /= sum;
  if (c2dWeightCache.size > 64) c2dWeightCache.clear();
  c2dWeightCache.set(key, w);
  return w;
}

/**
 * src の範囲 r を σ=blurPx でぼかした画像を返す（戻り値の形は glBlurRegion と同じ）。
 * σ が約1.5〜3px になるまで縮小してから、横・縦それぞれ 2×半径+1 回ずらして重ねる。
 */
export function canvasBlurRegion(src, r, blurPx) {
  if (!r || r.w <= 0 || r.h <= 0 || !(blurPx > 0)) return null;
  const pad = Math.ceil(blurPx * 3) + 1;
  const scale = Math.max(1, Math.floor(blurPx / 1.5));
  const sigma = blurPx / scale;
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const fullW = r.w + pad * 2;
  const fullH = r.h + pad * 2;
  const w = Math.max(1, Math.ceil(fullW / scale));
  const h = Math.max(1, Math.ceil(fullH / scale));
  const bw = Math.ceil(w / 16) * 16;
  const bh = Math.ceil(h / 16) * 16;
  const A = getC2D('a', bw, bh);
  const B = getC2D('b', bw, bh);
  const C = getC2D('c', bw, bh);
  const reset = (x) => {
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'source-over';
    x.filter = 'none';
    x.clearRect(0, 0, bw, bh);
  };
  // 1. 縮小して写す（余白は透明）
  reset(A.ctx);
  A.ctx.imageSmoothingEnabled = scale > 1;
  A.ctx.drawImage(src, r.x, r.y, r.w, r.h, pad / scale, pad / scale, r.w / scale, r.h / scale);
  const wt = c2dWeights(sigma, radius);
  // 2. 横方向：A を左右にずらして重み付きで足す
  reset(B.ctx);
  B.ctx.globalCompositeOperation = 'lighter';
  for (let k = -radius; k <= radius; k++) {
    B.ctx.globalAlpha = wt[Math.abs(k)];
    B.ctx.drawImage(A.canvas, 0, 0, w, h, k, 0, w, h);
  }
  // 3. 縦方向：B を上下にずらして足す
  reset(C.ctx);
  C.ctx.globalCompositeOperation = 'lighter';
  for (let k = -radius; k <= radius; k++) {
    C.ctx.globalAlpha = wt[Math.abs(k)];
    C.ctx.drawImage(B.canvas, 0, 0, w, h, 0, k, w, h);
  }
  B.ctx.globalCompositeOperation = 'source-over';
  C.ctx.globalCompositeOperation = 'source-over';
  B.ctx.globalAlpha = 1;
  C.ctx.globalAlpha = 1;
  return { canvas: C.canvas, sx: 0, sy: 0, sw: w, sh: h, pad, scale };
}

/** v6.18.35: ぼかし用作業キャンバスの使用状況（デバッグ用） */
export function getBlurPoolStats() {
  let px = 0;
  for (const e of C2D_POOL.values()) px += e.canvas.width * e.canvas.height;
  return { canvases: C2D_POOL.size, megaPixels: px / 1e6, gl: Boolean(G) };
}
