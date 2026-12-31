// Zero-dependency ISO/IEC 18004 QR Code Generator (Byte Mode, UTF-8, EC Level M, Versions 1..10)
// Pure client-side Canvas rendering with zero external API calls / zero CORS taint.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenPoly(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const nxt = new Array(poly.length + 1).fill(0);
    const f = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      nxt[j] ^= poly[j];
      nxt[j + 1] ^= gfMul(poly[j], f);
    }
    poly = nxt;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGenPoly(ecLen);
  const res = data.slice();
  for (let i = 0; i < ecLen; i++) res.push(0);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// [version, totalDataCodewords, ecPerBlock, [[blockCount, dataCwPerBlock], ...], alignmentCoords]
const QR_M_SPECS = [
  [1, 16, 10, [[1, 16]], []],
  [2, 28, 16, [[1, 28]], [6, 18]],
  [3, 44, 26, [[1, 44]], [6, 22]],
  [4, 64, 18, [[2, 32]], [6, 26]],
  [5, 86, 24, [[2, 43]], [6, 30]],
  [6, 108, 16, [[4, 27]], [6, 34]],
  [7, 124, 18, [[4, 31]], [6, 22, 38]],
  [8, 154, 22, [[2, 38], [2, 39]], [6, 24, 42]],
  [9, 182, 22, [[3, 36], [2, 37]], [6, 26, 46]],
  [10, 216, 26, [[4, 43], [1, 44]], [6, 28, 50]],
];

const FORMAT_INFO_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
const VERSION_INFO = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

const qrMatrixCache = new Map();

export function generateQrMatrix(text) {
  const str = String(text || '').trim();
  if (!str) return null;
  if (qrMatrixCache.has(str)) return qrMatrixCache.get(str);

  let raw = Array.from(new TextEncoder().encode(str));
  let spec = null;
  for (const s of QR_M_SPECS) {
    const [ver, totalDcw] = s;
    const ccBits = ver < 10 ? 8 : 16;
    if (4 + ccBits + raw.length * 8 <= totalDcw * 8) {
      spec = s;
      break;
    }
  }
  if (!spec) {
    raw = raw.slice(0, 210);
    spec = QR_M_SPECS[QR_M_SPECS.length - 1];
  }

  const [ver, totalDcw, ecLen, blocks, align] = spec;
  const ccBits = ver < 10 ? 8 : 16;

  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(raw.length, ccBits);
  for (let i = 0; i < raw.length; i++) {
    pushBits(raw[i], 8);
  }

  const maxBits = totalDcw * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataCw.push(v);
  }

  const padBytes = [0xec, 0x11];
  let pIdx = 0;
  while (dataCw.length < totalDcw) {
    dataCw.push(padBytes[pIdx & 1]);
    pIdx++;
  }

  const dataBlocks = [];
  const ecBlocks = [];
  let pos = 0;
  for (const [cnt, dcw] of blocks) {
    for (let k = 0; k < cnt; k++) {
      const blk = dataCw.slice(pos, pos + dcw);
      pos += dcw;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }
  }

  const finalCw = [];
  let maxDcw = 0;
  for (const b of dataBlocks) if (b.length > maxDcw) maxDcw = b.length;
  for (let i = 0; i < maxDcw; i++) {
    for (const b of dataBlocks) {
      if (i < b.length) finalCw.push(b[i]);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (const b of ecBlocks) {
      finalCw.push(b[i]);
    }
  }

  const size = ver * 4 + 17;
  const mat = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      mat[r][c] = val ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (border || inner));
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (const r0 of align) {
    for (const c0 of align) {
      if (isFunc[r0][c0]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setFunc(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  setFunc(size - 8, 8, true);

  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][size - 1 - i] = 1;
    isFunc[size - 1 - i][8] = 1;
  }

  if (VERSION_INFO[ver] !== undefined) {
    const vbits = VERSION_INFO[ver];
    for (let i = 0; i < 18; i++) {
      const bit = (vbits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  const bitStream = [];
  for (let i = 0; i < finalCw.length; i++) {
    const cw = finalCw[i];
    for (let b = 7; b >= 0; b--) {
      bitStream.push((cw >> b) & 1);
    }
  }

  let bi = 0;
  let up = true;
  for (let c = size - 1; c > 0; c -= 2) {
    if (c === 6) c -= 1;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc >= -1; dc--) {
        const cc = c + dc;
        if (!isFunc[r][cc]) {
          mat[r][cc] = bi < bitStream.length ? bitStream[bi] : 0;
          bi++;
        }
      }
    }
    up = !up;
  }

  let bestMat = null;
  let bestPen = 1e9;

  for (let mId = 0; mId < 8; mId++) {
    const cand = mat.map((row) => row.slice());
    let dark = 0;
    for (let r = 0; r < size; r++) {
      for (let col = 0; col < size; col++) {
        if (!isFunc[r][col]) {
          let inv = false;
          if (mId === 0) inv = (r + col) % 2 === 0;
          else if (mId === 1) inv = r % 2 === 0;
          else if (mId === 2) inv = col % 3 === 0;
          else if (mId === 3) inv = (r + col) % 3 === 0;
          else if (mId === 4) inv = (Math.floor(r / 2) + Math.floor(col / 3)) % 2 === 0;
          else if (mId === 5) inv = ((r * col) % 2) + ((r * col) % 3) === 0;
          else if (mId === 6) inv = (((r * col) % 2) + ((r * col) % 3)) % 2 === 0;
          else inv = (((r + col) % 2) + ((r * col) % 3)) % 2 === 0;
          if (inv) cand[r][col] ^= 1;
        }
        dark += cand[r][col];
      }
    }

    const fmt = FORMAT_INFO_M[mId];
    for (let i = 0; i < 6; i++) cand[8][i] = (fmt >> (14 - i)) & 1;
    cand[8][7] = (fmt >> 8) & 1;
    cand[8][8] = (fmt >> 7) & 1;
    cand[7][8] = (fmt >> 6) & 1;
    for (let i = 0; i < 6; i++) cand[5 - i][8] = (fmt >> (5 - i)) & 1;
    for (let i = 0; i < 8; i++) cand[8][size - 1 - i] = (fmt >> i) & 1;
    for (let i = 0; i < 7; i++) cand[size - 1 - i][8] = (fmt >> (14 - i)) & 1;

    let pen = Math.abs(dark * 2 - size * size) * 2;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let col = 1; col < size; col++) {
        if (cand[r][col] === cand[r][col - 1]) {
          run++;
          if (run === 5) pen += 3;
          else if (run > 5) pen += 1;
        } else {
          run = 1;
        }
      }
    }
    if (pen < bestPen) {
      bestPen = pen;
      bestMat = cand;
    }
  }

  if (qrMatrixCache.size > 40) qrMatrixCache.clear();
  qrMatrixCache.set(str, bestMat);
  return bestMat;
}

export function drawQrCodeToCanvas(
  ctx,
  text,
  x,
  y,
  size,
  { fgColor = '#09090b', bgColor = '#ffffff', quietZone = 2, borderRadius = 10 } = {}
) {
  const mat = generateQrMatrix(text);
  if (!mat) return false;
  const n = mat.length;
  const totalModules = n + quietZone * 2;
  const cell = size / totalModules;

  ctx.save();
  // Rounded white background card
  ctx.fillStyle = bgColor;
  if (borderRadius > 0 && typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, borderRadius);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, size, size);
  }

  ctx.fillStyle = fgColor;
  for (let r = 0; r < n; r++) {
    const row = mat[r];
    for (let c = 0; c < n; c++) {
      if (row[c]) {
        const px = x + (c + quietZone) * cell;
        const py = y + (r + quietZone) * cell;
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
  ctx.restore();
  return true;
}
