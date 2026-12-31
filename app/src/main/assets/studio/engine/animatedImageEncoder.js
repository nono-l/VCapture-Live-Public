/**
 * VERMILION STUDIO v5.0.0 — Client-side Animated Image Encoders (GIF89a / APNG / Animated WebP)
 *
 * - Animated GIF  : Pure JS GIF89a encoder (Median-Cut quantization, optional Floyd-Steinberg dithering,
 *                   1-bit transparency, dirty-rect diff cropping, fast typed-array LZW, NETSCAPE2.0 loop).
 * - APNG          : Pure JS APNG muxer combining native canvas PNG frames (16.7M colors + smooth 8-bit alpha)
 *                   with IHDR uniformity guard & CompressionStream('deflate') fallback. Works natively on iOS Safari.
 * - Animated WebP : Hybrid encoder — uses native canvas.toBlob('image/webp') when supported (Chrome/Android/Firefox),
 *                   and automatically falls back to on-demand @jsquash/webp WASM on iPhone/macOS Safari,
 *                   muxed into a spec-compliant RIFF VP8X + ANIM + ANMF container in pure JS.
 */

export const ANIMATED_IMAGE_FORMATS = [
  {
    id: 'gif',
    label: 'GIF',
    ext: 'gif',
    mime: 'image/gif',
    badge: '汎用最強・iOS写真OK',
    description: '256色・全SNS/iPhone写真アプリ対応（完全オフライン生成）',
  },
  {
    id: 'apng',
    label: 'APNG',
    ext: 'png',
    mime: 'image/png',
    badge: 'フルカラー無劣化・透過◎',
    description: '1,677万色＋滑らかな半透明透過・Safari/LINE/Discord対応（完全オフライン生成）',
  },
  {
    id: 'webp',
    label: 'WebP',
    ext: 'webp',
    mime: 'image/webp',
    badge: '高圧縮フルカラー・透過◎',
    description: 'フルカラー＆高圧縮軽量・Safariは初回のみWASM自動読込で生成',
  },
];

function yieldToUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function checkSignal(signal) {
  if (signal?.aborted) {
    const err = new Error('書き出しを中止しました');
    err.name = 'AbortError';
    throw err;
  }
}

class ByteWriter {
  constructor(initialCapacity = 65536) {
    this.buf = new Uint8Array(initialCapacity);
    this.pos = 0;
  }
  ensure(extra) {
    if (this.pos + extra <= this.buf.length) return;
    let next = this.buf.length;
    while (next < this.pos + extra) next *= 2;
    const grown = new Uint8Array(next);
    grown.set(this.buf.subarray(0, this.pos), 0);
    this.buf = grown;
  }
  writeByte(b) {
    this.ensure(1);
    this.buf[this.pos++] = b & 0xff;
  }
  writeBytes(arr) {
    this.ensure(arr.length);
    this.buf.set(arr, this.pos);
    this.pos += arr.length;
  }
  writeAscii(str) {
    this.ensure(str.length);
    for (let i = 0; i < str.length; i++) {
      this.buf[this.pos++] = str.charCodeAt(i) & 0xff;
    }
  }
  writeU16LE(v) {
    this.ensure(2);
    this.buf[this.pos++] = v & 0xff;
    this.buf[this.pos++] = (v >>> 8) & 0xff;
  }
  writeU24LE(v) {
    this.ensure(3);
    this.buf[this.pos++] = v & 0xff;
    this.buf[this.pos++] = (v >>> 8) & 0xff;
    this.buf[this.pos++] = (v >>> 16) & 0xff;
  }
  writeU32LE(v) {
    this.ensure(4);
    this.buf[this.pos++] = v & 0xff;
    this.buf[this.pos++] = (v >>> 8) & 0xff;
    this.buf[this.pos++] = (v >>> 16) & 0xff;
    this.buf[this.pos++] = (v >>> 24) & 0xff;
  }
  writeU16BE(v) {
    this.ensure(2);
    this.buf[this.pos++] = (v >>> 8) & 0xff;
    this.buf[this.pos++] = v & 0xff;
  }
  writeU32BE(v) {
    this.ensure(4);
    this.buf[this.pos++] = (v >>> 24) & 0xff;
    this.buf[this.pos++] = (v >>> 16) & 0xff;
    this.buf[this.pos++] = (v >>> 8) & 0xff;
    this.buf[this.pos++] = v & 0xff;
  }
  toUint8Array() {
    return this.buf.subarray(0, this.pos);
  }
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(parts) {
  let c = 0xffffffff;
  for (let p = 0; p < parts.length; p++) {
    const arr = parts[p];
    for (let i = 0; i < arr.length; i++) {
      c = CRC32_TABLE[(c ^ arr[i]) & 0xff] ^ (c >>> 8);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32BE(bytes, offset) {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readU32LE(bytes, offset) {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error(`canvas.toBlob(${mime}) returned null`));
        },
        mime,
        quality
      );
    } catch (err) {
      reject(err);
    }
  });
}

function rgbaEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  const a32 = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >>> 2);
  const b32 = new Uint32Array(b.buffer, b.byteOffset, b.byteLength >>> 2);
  for (let i = 0; i < a32.length; i++) {
    if (a32[i] !== b32[i]) return false;
  }
  return true;
}

// ============================================================================
// 1. PURE JS GIF89a ENCODER (Median-Cut + Optional Floyd-Steinberg + Fast LZW)
// ============================================================================

function buildMedianCutPalette(rgba, maxOpaqueColors, transparentBg) {
  const pixelCount = rgba.length >>> 2;
  const step = Math.max(1, Math.floor(pixelCount / 32000));
  const hist = new Uint32Array(32768);
  const sumR = new Uint32Array(32768);
  const sumG = new Uint32Array(32768);
  const sumB = new Uint32Array(32768);

  for (let p = 0; p < pixelCount; p += step) {
    const idx = p << 2;
    if (transparentBg && rgba[idx + 3] < 128) continue;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    hist[key]++;
    sumR[key] += r;
    sumG[key] += g;
    sumB[key] += b;
  }

  const bins = [];
  for (let k = 0; k < 32768; k++) {
    const c = hist[k];
    if (c > 0) {
      bins.push({
        r: Math.round(sumR[k] / c),
        g: Math.round(sumG[k] / c),
        b: Math.round(sumB[k] / c),
        count: c,
      });
    }
  }

  if (bins.length === 0) {
    return new Uint8Array([0, 0, 0]);
  }

  function makeBox(items) {
    let rMin = 255, rMax = 0;
    let gMin = 255, gMax = 0;
    let bMin = 255, bMax = 0;
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.r < rMin) rMin = it.r;
      if (it.r > rMax) rMax = it.r;
      if (it.g < gMin) gMin = it.g;
      if (it.g > gMax) gMax = it.g;
      if (it.b < bMin) bMin = it.b;
      if (it.b > bMax) bMax = it.b;
      count += it.count;
    }
    const rRange = rMax - rMin;
    const gRange = gMax - gMin;
    const bRange = bMax - bMin;
    const maxRange = Math.max(rRange, gRange, bRange);
    return {
      items,
      count,
      rRange,
      gRange,
      bRange,
      maxRange,
      score: maxRange * Math.sqrt(count),
    };
  }

  const boxes = [makeBox(bins)];
  while (boxes.length < maxOpaqueColors) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i];
      if (bx.items.length > 1 && bx.maxRange > 0 && bx.score > bestScore) {
        bestScore = bx.score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;

    const target = boxes.splice(bestIdx, 1)[0];
    const items = target.items;
    if (target.gRange >= target.rRange && target.gRange >= target.bRange) {
      items.sort((a, b) => a.g - b.g);
    } else if (target.rRange >= target.bRange) {
      items.sort((a, b) => a.r - b.r);
    } else {
      items.sort((a, b) => a.b - b.b);
    }

    const half = target.count / 2;
    let acc = 0;
    let split = 1;
    for (let i = 0; i < items.length - 1; i++) {
      acc += items[i].count;
      if (acc >= half) {
        split = i + 1;
        break;
      }
    }
    const left = items.slice(0, split);
    const right = items.slice(split);
    if (left.length > 0) boxes.push(makeBox(left));
    if (right.length > 0) boxes.push(makeBox(right));
  }

  const palette = new Uint8Array(boxes.length * 3);
  for (let i = 0; i < boxes.length; i++) {
    const items = boxes[i].items;
    let sr = 0, sg = 0, sb = 0, sc = 0;
    for (let j = 0; j < items.length; j++) {
      const it = items[j];
      sr += it.r * it.count;
      sg += it.g * it.count;
      sb += it.b * it.count;
      sc += it.count;
    }
    palette[i * 3] = Math.round(sr / sc);
    palette[i * 3 + 1] = Math.round(sg / sc);
    palette[i * 3 + 2] = Math.round(sb / sc);
  }
  return palette;
}

function mapPixelsToPalette({
  rgba,
  fullWidth,
  cropX,
  cropY,
  cropW,
  cropH,
  palette,
  opaqueCount,
  transparentBg,
  transparentIdx,
  dither,
}) {
  const out = new Uint8Array(cropW * cropH);
  const lut = new Int16Array(32768);
  lut.fill(-1);

  const findNearest = (r, g, b) => {
    const cr = r < 0 ? 0 : r > 255 ? 255 : r;
    const cg = g < 0 ? 0 : g > 255 ? 255 : g;
    const cb = b < 0 ? 0 : b > 255 ? 255 : b;
    const key = ((cr >> 3) << 10) | ((cg >> 3) << 5) | (cb >> 3);
    const cached = lut[key];
    if (cached >= 0) return cached;

    let best = 0;
    let bestDist = 0x7fffffff;
    for (let i = 0; i < opaqueCount; i++) {
      const p3 = i * 3;
      const dr = cr - palette[p3];
      const dg = cg - palette[p3 + 1];
      const db = cb - palette[p3 + 2];
      const dist = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
        if (dist === 0) break;
      }
    }
    lut[key] = best;
    return best;
  };

  if (!dither) {
    let dst = 0;
    for (let y = 0; y < cropH; y++) {
      let src = ((cropY + y) * fullWidth + cropX) << 2;
      for (let x = 0; x < cropW; x++) {
        if (transparentBg && rgba[src + 3] < 128) {
          out[dst++] = transparentIdx;
        } else {
          out[dst++] = findNearest(rgba[src], rgba[src + 1], rgba[src + 2]);
        }
        src += 4;
      }
    }
    return out;
  }

  const rowStride = (cropW + 2) * 3;
  let curErr = new Int16Array(rowStride);
  let nxtErr = new Int16Array(rowStride);
  let dst = 0;

  for (let y = 0; y < cropH; y++) {
    nxtErr.fill(0);
    let src = ((cropY + y) * fullWidth + cropX) << 2;
    for (let x = 0; x < cropW; x++) {
      if (transparentBg && rgba[src + 3] < 128) {
        out[dst++] = transparentIdx;
        src += 4;
        continue;
      }
      const eOff = (x + 1) * 3;
      const r = rgba[src] + (curErr[eOff] >> 4);
      const g = rgba[src + 1] + (curErr[eOff + 1] >> 4);
      const b = rgba[src + 2] + (curErr[eOff + 2] >> 4);
      const idx = findNearest(r, g, b);
      out[dst++] = idx;

      const p3 = idx * 3;
      const er = Math.max(-64, Math.min(64, (r < 0 ? 0 : r > 255 ? 255 : r) - palette[p3]));
      const eg = Math.max(-64, Math.min(64, (g < 0 ? 0 : g > 255 ? 255 : g) - palette[p3 + 1]));
      const eb = Math.max(-64, Math.min(64, (b < 0 ? 0 : b > 255 ? 255 : b) - palette[p3 + 2]));

      const rOff = eOff + 3;
      curErr[rOff] += er * 7;
      curErr[rOff + 1] += eg * 7;
      curErr[rOff + 2] += eb * 7;

      const blOff = eOff - 3;
      nxtErr[blOff] += er * 3;
      nxtErr[blOff + 1] += eg * 3;
      nxtErr[blOff + 2] += eb * 3;

      nxtErr[eOff] += er * 5;
      nxtErr[eOff + 1] += eg * 5;
      nxtErr[eOff + 2] += eb * 5;

      nxtErr[rOff] += er;
      nxtErr[rOff + 1] += eg;
      nxtErr[rOff + 2] += eb;

      src += 4;
    }
    const tmp = curErr;
    curErr = nxtErr;
    nxtErr = tmp;
  }
  return out;
}

function lzwEncodeGif(indices, minCodeSize, writer) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let maxCode = (1 << codeSize) - 1;

  const HASH_SIZE = 8192;
  const HASH_MASK = HASH_SIZE - 1;
  const hashKeys = new Int32Array(HASH_SIZE);
  const hashVals = new Int16Array(HASH_SIZE);
  hashKeys.fill(-1);

  writer.writeByte(minCodeSize);

  const subBlock = new Uint8Array(256);
  let subPos = 0;
  let bitAcc = 0;
  let bitCount = 0;

  const flushSubBlock = () => {
    if (subPos > 0) {
      writer.writeByte(subPos);
      writer.writeBytes(subBlock.subarray(0, subPos));
      subPos = 0;
    }
  };

  const emitCode = (code) => {
    bitAcc |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      subBlock[subPos++] = bitAcc & 0xff;
      bitAcc >>>= 8;
      bitCount -= 8;
      if (subPos === 255) flushSubBlock();
    }
  };

  emitCode(clearCode);

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      let slot = ((prefix << 5) ^ k ^ (prefix >>> 3)) & HASH_MASK;
      let found = -1;
      while (hashKeys[slot] !== -1) {
        if (hashKeys[slot] === key) {
          found = hashVals[slot];
          break;
        }
        slot = (slot + 1) & HASH_MASK;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        emitCode(prefix);
        if (nextCode < 4096) {
          hashKeys[slot] = key;
          hashVals[slot] = nextCode;
          nextCode++;
          if (nextCode > maxCode + 1 && codeSize < 12) {
            codeSize++;
            maxCode = (1 << codeSize) - 1;
          }
        } else {
          emitCode(clearCode);
          hashKeys.fill(-1);
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
          maxCode = (1 << codeSize) - 1;
        }
        prefix = k;
      }
    }
    emitCode(prefix);
  }

  emitCode(eoiCode);
  if (bitCount > 0) {
    subBlock[subPos++] = bitAcc & 0xff;
    if (subPos === 255) flushSubBlock();
  }
  flushSubBlock();
  writer.writeByte(0x00);
}

function computeDirtyRect(prevRgba, currRgba, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowOff + (x << 2);
      if (
        prevRgba[i] !== currRgba[i] ||
        prevRgba[i + 1] !== currRgba[i + 1] ||
        prevRgba[i + 2] !== currRgba[i + 2] ||
        prevRgba[i + 3] !== currRgba[i + 3]
      ) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export async function encodeAnimatedGif({
  width,
  height,
  totalFrames,
  fps,
  loopCount = 0,
  maxColors = 256,
  dither = true,
  transparentBg = false,
  renderFrameRgba,
  onProgress,
  signal,
  checkpoint = null, // v6.18.17: 途中保存 { restore(), maybeSave(nextI, snapshot) }
}) {
  const safeMaxColors = Math.max(16, Math.min(256, Number(maxColors) || 256));
  const writer = new ByteWriter(Math.max(131072, width * height * 2));

  writer.writeAscii('GIF89a');
  writer.writeU16LE(width);
  writer.writeU16LE(height);
  writer.writeByte(0x70);
  writer.writeByte(0x00);
  writer.writeByte(0x00);

  const safeLoop = Math.max(0, Math.min(65535, Math.round(Number(loopCount) || 0)));
  if (safeLoop !== 1) {
    const netscapeRepeats = safeLoop === 0 ? 0 : Math.max(1, safeLoop - 1);
    writer.writeBytes([0x21, 0xff, 0x0b]);
    writer.writeAscii('NETSCAPE2.0');
    writer.writeBytes([0x03, 0x01]);
    writer.writeU16LE(netscapeRepeats);
    writer.writeByte(0x00);
  }

  const frameDurMs = 1000 / Math.max(1, fps);
  let targetAccumMs = 0;
  let emittedCs = 0;

  let pendingRgba = null;
  let pendingDelayCs = 0;
  let lastCommittedRgba = null;
  let emittedFrameCount = 0;

  const commitFrame = (rgba, delayCs) => {
    let cropX = 0;
    let cropY = 0;
    let cropW = width;
    let cropH = height;

    if (!transparentBg && lastCommittedRgba) {
      const dirty = computeDirtyRect(lastCommittedRgba, rgba, width, height);
      if (dirty) {
        cropX = dirty.x;
        cropY = dirty.y;
        cropW = dirty.w;
        cropH = dirty.h;
      } else {
        cropX = 0;
        cropY = 0;
        cropW = 1;
        cropH = 1;
      }
    }

    const maxOpaque = transparentBg ? Math.min(255, safeMaxColors - 1) : safeMaxColors;
    const rawPalette = buildMedianCutPalette(rgba, maxOpaque, transparentBg);
    const opaqueCount = Math.max(1, rawPalette.length / 3);
    const totalColorsNeeded = opaqueCount + (transparentBg ? 1 : 0);

    let tableBits = 1;
    while ((1 << tableBits) < totalColorsNeeded && tableBits < 8) {
      tableBits++;
    }
    const tableSize = 1 << tableBits;
    const transparentIdx = transparentBg ? tableSize - 1 : 0;

    const lct = new Uint8Array(tableSize * 3);
    lct.set(rawPalette.subarray(0, Math.min(rawPalette.length, tableSize * 3)), 0);

    const disposal = transparentBg ? 2 : 1;
    const gcePacked = (disposal << 2) | (transparentBg ? 0x01 : 0x00);
    writer.writeBytes([0x21, 0xf9, 0x04, gcePacked]);
    writer.writeU16LE(Math.max(2, Math.min(65535, delayCs)));
    writer.writeByte(transparentIdx);
    writer.writeByte(0x00);

    writer.writeByte(0x2c);
    writer.writeU16LE(cropX);
    writer.writeU16LE(cropY);
    writer.writeU16LE(cropW);
    writer.writeU16LE(cropH);
    writer.writeByte(0x80 | (tableBits - 1));

    writer.writeBytes(lct);

    const indices = mapPixelsToPalette({
      rgba,
      fullWidth: width,
      cropX,
      cropY,
      cropW,
      cropH,
      palette: lct,
      opaqueCount,
      transparentBg,
      transparentIdx,
      dither,
    });
    const minCodeSize = Math.max(2, tableBits);
    lzwEncodeGif(indices, minCodeSize, writer);

    lastCommittedRgba = rgba;
    emittedFrameCount++;
  };

  // v6.18.17: 途中保存から再開（書き込み済みのバイト列は前回の続き。ヘッダーも含む）
  let startI = 0;
  let savedPos = 0;
  const saved = checkpoint ? await checkpoint.restore() : null;
  if (saved) {
    writer.pos = 0;
    for (const seg of saved.segments) writer.writeBytes(seg);
    const st = saved.state;
    targetAccumMs = st.targetAccumMs;
    emittedCs = st.emittedCs;
    pendingRgba = st.pendingRgba;
    pendingDelayCs = st.pendingDelayCs;
    lastCommittedRgba = st.lastCommittedRgba;
    emittedFrameCount = st.emittedFrameCount;
    startI = saved.nextI;
  }
  savedPos = saved ? writer.pos : 0;
  const snapshot = () => {
    const segment = writer.pos > savedPos ? writer.buf.slice(savedPos, writer.pos) : null;
    savedPos = writer.pos;
    return {
      segment,
      state: { targetAccumMs, emittedCs, pendingRgba, pendingDelayCs, lastCommittedRgba, emittedFrameCount },
    };
  };

  for (let i = startI; i < totalFrames; i++) {
    checkSignal(signal);
    const frameRgba = new Uint8ClampedArray(await renderFrameRgba(i));
    targetAccumMs += frameDurMs;
    const desiredCs = Math.max(2, Math.round(targetAccumMs / 10 - emittedCs));
    emittedCs += desiredCs;

    if (pendingRgba && rgbaEqual(pendingRgba, frameRgba) && pendingDelayCs + desiredCs <= 65000) {
      pendingDelayCs += desiredCs;
    } else {
      if (pendingRgba) {
        commitFrame(pendingRgba, pendingDelayCs);
      }
      pendingRgba = frameRgba;
      pendingDelayCs = desiredCs;
    }

    checkpoint?.maybeSave(i + 1, snapshot);
    if (i % 2 === 0 || i === totalFrames - 1) {
      onProgress?.((i + 1) / totalFrames, i + 1, totalFrames);
      await yieldToUi();
    }
  }

  if (pendingRgba) {
    commitFrame(pendingRgba, pendingDelayCs);
  }

  writer.writeByte(0x3b);
  return {
    blob: new Blob([writer.toUint8Array()], { type: 'image/gif' }),
    encodedFrames: emittedFrameCount,
    engineLabel: 'GIF89a純JS',
  };
}

// ============================================================================
// 2. PURE JS APNG ENCODER (Native Canvas PNG + W3C APNG Chunk Muxer)
// ============================================================================

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function parsePngChunks(bytes) {
  if (bytes.length < 24) throw new Error('Invalid PNG buffer');
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('Invalid PNG signature');
  }
  const chunks = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = readU32BE(bytes, pos);
    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7]
    );
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;
    chunks.push({
      type,
      data: bytes.subarray(dataStart, dataEnd),
    });
    pos = dataEnd + 4;
    if (type === 'IEND') break;
  }
  return chunks;
}

function writePngChunk(writer, typeStr, dataParts) {
  let totalLen = 0;
  for (let i = 0; i < dataParts.length; i++) totalLen += dataParts[i].length;
  const typeBytes = new Uint8Array([
    typeStr.charCodeAt(0),
    typeStr.charCodeAt(1),
    typeStr.charCodeAt(2),
    typeStr.charCodeAt(3),
  ]);
  writer.writeU32BE(totalLen);
  writer.writeBytes(typeBytes);
  for (let i = 0; i < dataParts.length; i++) {
    writer.writeBytes(dataParts[i]);
  }
  const crc = crc32Bytes([typeBytes, ...dataParts]);
  writer.writeU32BE(crc);
}

async function encodeRgbaToStandardPng(rgba, width, height) {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }

  let compressed;
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    w.write(raw);
    w.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    compressed = new Uint8Array(buf);
  } else {
    const maxBlock = 65535;
    const numBlocks = Math.ceil(raw.length / maxBlock);
    const zWriter = new ByteWriter(raw.length + numBlocks * 5 + 6);
    zWriter.writeBytes([0x78, 0x01]);
    for (let b = 0; b < numBlocks; b++) {
      const start = b * maxBlock;
      const len = Math.min(maxBlock, raw.length - start);
      const isFinal = b === numBlocks - 1 ? 1 : 0;
      zWriter.writeByte(isFinal);
      zWriter.writeU16LE(len);
      zWriter.writeU16LE((~len) & 0xffff);
      zWriter.writeBytes(raw.subarray(start, start + len));
    }
    let s1 = 1;
    let s2 = 0;
    for (let i = 0; i < raw.length; i++) {
      s1 = (s1 + raw[i]) % 65521;
      s2 = (s2 + s1) % 65521;
    }
    zWriter.writeU32BE(((s2 << 16) | s1) >>> 0);
    compressed = zWriter.toUint8Array();
  }

  const ihdr = new Uint8Array(13);
  const ihdrDv = new DataView(ihdr.buffer);
  ihdrDv.setUint32(0, width, false);
  ihdrDv.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const out = new ByteWriter(compressed.length + 128);
  out.writeBytes(PNG_SIGNATURE);
  writePngChunk(out, 'IHDR', [ihdr]);
  writePngChunk(out, 'IDAT', [compressed]);
  writePngChunk(out, 'IEND', []);
  return out.toUint8Array();
}

export async function encodeAnimatedPng({
  width,
  height,
  totalFrames,
  fps,
  loopCount = 0,
  transparentBg = false,
  renderFrameCanvas,
  onProgress,
  signal,
  checkpoint = null, // v6.18.17: 途中保存
}) {
  const frameDurMs = 1000 / Math.max(1, fps);
  let targetAccumMs = 0;
  let emittedMs = 0;

  let frames = [];
  let masterIhdr = null;
  let prevRgba = null;
  let forceRgbaFallback = false;

  // v6.18.17: 途中保存から再開。最後のフレームは表示時間が伸びうるので state 側に持つ
  let startI = 0;
  let savedCount = 0;
  const saved = checkpoint ? await checkpoint.restore() : null;
  if (saved) {
    const st = saved.state;
    frames = saved.segments.flat();
    if (st.last) frames.push(st.last);
    masterIhdr = st.masterIhdr;
    prevRgba = st.prevRgba;
    forceRgbaFallback = st.forceRgbaFallback;
    targetAccumMs = st.targetAccumMs;
    emittedMs = st.emittedMs;
    startI = saved.nextI;
    savedCount = Math.max(0, frames.length - 1);
  }
  const snapshot = () => {
    const fixedEnd = Math.max(savedCount, frames.length - 1);
    const segment = fixedEnd > savedCount ? frames.slice(savedCount, fixedEnd) : null;
    savedCount = fixedEnd;
    return {
      segment,
      state: { last: frames.length ? { ...frames[frames.length - 1] } : null, // 表示時間が後で伸びるのでコピー
      masterIhdr, prevRgba, forceRgbaFallback, targetAccumMs, emittedMs },
    };
  };

  for (let i = startI; i < totalFrames; i++) {
    checkSignal(signal);
    const { canvas, rgba } = await renderFrameCanvas(i);
    const copyRgba = new Uint8ClampedArray(rgba);

    targetAccumMs += frameDurMs;
    const delayMs = Math.max(10, Math.round(targetAccumMs - emittedMs));
    emittedMs += delayMs;

    if (prevRgba && frames.length > 0 && rgbaEqual(prevRgba, copyRgba) && frames[frames.length - 1].delayMs + delayMs <= 65000) {
      frames[frames.length - 1].delayMs += delayMs;
    } else {
      let pngBytes;
      if (!forceRgbaFallback) {
        const blob = await canvasToBlob(canvas, 'image/png');
        pngBytes = new Uint8Array(await blob.arrayBuffer());
      } else {
        pngBytes = await encodeRgbaToStandardPng(copyRgba, width, height);
      }

      let chunks = parsePngChunks(pngBytes);
      let ihdrChunk = chunks.find((c) => c.type === 'IHDR');
      if (!ihdrChunk) throw new Error('PNGフレームにIHDRが見つかりませんでした');

      if (!masterIhdr) {
        if (transparentBg && ihdrChunk.data[9] !== 6) {
          forceRgbaFallback = true;
          pngBytes = await encodeRgbaToStandardPng(copyRgba, width, height);
          chunks = parsePngChunks(pngBytes);
          ihdrChunk = chunks.find((c) => c.type === 'IHDR');
        }
        masterIhdr = new Uint8Array(ihdrChunk.data);
      } else {
        let same = ihdrChunk.data.length === masterIhdr.length;
        if (same) {
          for (let b = 0; b < masterIhdr.length; b++) {
            if (ihdrChunk.data[b] !== masterIhdr[b]) {
              same = false;
              break;
            }
          }
        }
        if (!same) {
          pngBytes = await encodeRgbaToStandardPng(copyRgba, width, height);
          chunks = parsePngChunks(pngBytes);
          ihdrChunk = chunks.find((c) => c.type === 'IHDR');
        }
      }

      const idatParts = chunks.filter((c) => c.type === 'IDAT').map((c) => new Uint8Array(c.data));
      frames.push({ idatParts, delayMs });
      prevRgba = copyRgba;
    }

    checkpoint?.maybeSave(i + 1, snapshot);
    if (i % 2 === 0 || i === totalFrames - 1) {
      onProgress?.((i + 1) / totalFrames, i + 1, totalFrames);
      await yieldToUi();
    }
  }

  if (frames.length === 0 || !masterIhdr) {
    throw new Error('APNGフレームが生成されませんでした');
  }

  let estBytes = 256;
  for (let i = 0; i < frames.length; i++) {
    for (let j = 0; j < frames[i].idatParts.length; j++) {
      estBytes += frames[i].idatParts[j].length + 64;
    }
  }
  const writer = new ByteWriter(estBytes);
  writer.writeBytes(PNG_SIGNATURE);
  writePngChunk(writer, 'IHDR', [masterIhdr]);

  const actl = new Uint8Array(8);
  const actlDv = new DataView(actl.buffer);
  actlDv.setUint32(0, frames.length, false);
  actlDv.setUint32(4, Math.max(0, Math.round(Number(loopCount) || 0)), false);
  writePngChunk(writer, 'acTL', [actl]);

  const disposeOp = transparentBg ? 1 : 0;
  const blendOp = 0;
  let seq = 0;

  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    const fctl = new Uint8Array(26);
    const dv = new DataView(fctl.buffer);
    dv.setUint32(0, seq++, false);
    dv.setUint32(4, width, false);
    dv.setUint32(8, height, false);
    dv.setUint32(12, 0, false);
    dv.setUint32(16, 0, false);
    dv.setUint16(20, Math.max(1, Math.min(65535, fr.delayMs)), false);
    dv.setUint16(22, 1000, false);
    fctl[24] = disposeOp;
    fctl[25] = blendOp;
    writePngChunk(writer, 'fcTL', [fctl]);

    if (i === 0) {
      for (let j = 0; j < fr.idatParts.length; j++) {
        writePngChunk(writer, 'IDAT', [fr.idatParts[j]]);
      }
    } else {
      for (let j = 0; j < fr.idatParts.length; j++) {
        const seqBuf = new Uint8Array(4);
        new DataView(seqBuf.buffer).setUint32(0, seq++, false);
        writePngChunk(writer, 'fdAT', [seqBuf, fr.idatParts[j]]);
      }
    }
  }

  writePngChunk(writer, 'IEND', []);

  return {
    blob: new Blob([writer.toUint8Array()], { type: 'image/png' }),
    encodedFrames: frames.length,
    engineLabel: 'APNGネイティブ純JS',
  };
}

// ============================================================================
// 3. HYBRID ANIMATED WEBP ENCODER (Native + iOS Safari WASM Fallback + RIFF Muxer)
// ============================================================================

let cachedNativeWebpSupport = null;
let cachedWasmWebpEncoderPromise = null;

export async function detectNativeWebpEncodeSupport() {
  if (cachedNativeWebpSupport !== null) return cachedNativeWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, 2, 2);
    }
    const blob = await canvasToBlob(c, 'image/webp', 0.8);
    if (!blob || blob.type !== 'image/webp') {
      cachedNativeWebpSupport = false;
      return false;
    }
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const isWebp =
      head.length >= 12 &&
      head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
    cachedNativeWebpSupport = isWebp;
    return isWebp;
  } catch (_) {
    cachedNativeWebpSupport = false;
    return false;
  }
}

async function loadSafariWasmWebpEncoder(onStatus) {
  if (cachedWasmWebpEncoderPromise) return cachedWasmWebpEncoderPromise;

  cachedWasmWebpEncoderPromise = (async () => {
    const candidates = [
      {
        label: 'unpkg',
        jsUrl: 'https://unpkg.com/@jsquash/webp@1.5.0/encode.js?module',
        wasmUrl: 'https://unpkg.com/@jsquash/webp@1.5.0/codec/enc/webp_enc.wasm',
      },
      {
        label: 'jsdelivr',
        jsUrl: 'https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/encode.js/+esm',
        wasmUrl: 'https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/codec/enc/webp_enc.wasm',
      },
      {
        label: 'esm.sh',
        jsUrl: 'https://esm.sh/@jsquash/webp@1.5.0/encode',
        wasmUrl: 'https://esm.sh/@jsquash/webp@1.5.0/codec/enc/webp_enc.wasm',
      },
    ];

    let lastErr = null;
    for (const cand of candidates) {
      try {
        onStatus?.(`Safari用WebPエンコーダ読込中 (${cand.label})...`);
        const [mod, wasmResp] = await Promise.all([
          import(/* @vite-ignore */ cand.jsUrl),
          fetch(cand.wasmUrl, { mode: 'cors' }),
        ]);
        if (!wasmResp.ok) {
          throw new Error(`WASM fetch failed: HTTP ${wasmResp.status}`);
        }
        const wasmBuf = await wasmResp.arrayBuffer();
        const wasmModule = await WebAssembly.compile(wasmBuf);
        const encodeFn = mod.default || mod.encode;
        const initFn = mod.init;
        if (typeof encodeFn !== 'function') {
          throw new Error('WebP encode function not exported');
        }
        if (typeof initFn === 'function') {
          await initFn(wasmModule);
        }
        return encodeFn;
      } catch (err) {
        lastErr = err;
        console.warn(`[VERMILION] WebP WASM load failed (${cand.label}):`, err);
      }
    }
    cachedWasmWebpEncoderPromise = null;
    throw new Error(
      `Safari用WebP WASMエンコーダの読込に失敗しました（オフラインまたはCDN制限）。代わりに完全オフライン対応の「APNG」または「GIF」をお試しください。(${lastErr?.message || ''})`
    );
  })();

  return cachedWasmWebpEncoderPromise;
}

function extractWebpFrameBitstreamChunks(webpBytes) {
  if (
    webpBytes.length < 20 ||
    webpBytes[0] !== 0x52 || webpBytes[1] !== 0x49 || webpBytes[2] !== 0x46 || webpBytes[3] !== 0x46 ||
    webpBytes[8] !== 0x57 || webpBytes[9] !== 0x45 || webpBytes[10] !== 0x42 || webpBytes[11] !== 0x50
  ) {
    throw new Error('有効なWebPフレームではありません');
  }

  const outChunks = [];
  let hasAlpha = false;
  let pos = 12;

  while (pos + 8 <= webpBytes.length) {
    const fourcc = String.fromCharCode(
      webpBytes[pos],
      webpBytes[pos + 1],
      webpBytes[pos + 2],
      webpBytes[pos + 3]
    );
    const size = readU32LE(webpBytes, pos + 4);
    const paddedSize = size + (size & 1);
    const chunkEnd = pos + 8 + paddedSize;
    if (pos + 8 + size > webpBytes.length) break;

    if (fourcc === 'ALPH' || fourcc === 'VP8 ' || fourcc === 'VP8L') {
      if (fourcc === 'ALPH' || fourcc === 'VP8L') hasAlpha = true;
      const chunkBytes = new Uint8Array(8 + paddedSize);
      chunkBytes.set(webpBytes.subarray(pos, pos + 8 + size), 0);
      outChunks.push(chunkBytes);
    }
    pos = chunkEnd;
  }

  if (outChunks.length === 0) {
    throw new Error('WebPフレーム内に映像チャンク(VP8/VP8L)が見つかりませんでした');
  }
  return { chunks: outChunks, hasAlpha };
}

function parseHexToBgra(hex = '#09090b') {
  const clean = String(hex || '#09090b').replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return [b, g, r, 255];
  }
  return [11, 9, 9, 255];
}

export async function encodeAnimatedWebp({
  width,
  height,
  totalFrames,
  fps,
  loopCount = 0,
  quality = 80,
  transparentBg = false,
  bgHex = '#09090b',
  renderFrameCanvas,
  onProgress,
  onStatus,
  signal,
  checkpoint = null, // v6.18.17: 途中保存
}) {
  const safeQuality = Math.max(30, Math.min(100, Math.round(Number(quality) || 80)));
  const nativeOk = await detectNativeWebpEncodeSupport();
  let wasmEncodeFn = null;
  if (!nativeOk) {
    wasmEncodeFn = await loadSafariWasmWebpEncoder(onStatus);
  }

  const frameDurMs = 1000 / Math.max(1, fps);
  let targetAccumMs = 0;
  let emittedMs = 0;

  let frames = [];
  let anyAlpha = Boolean(transparentBg);
  let prevRgba = null;

  // v6.18.17: 途中保存から再開。最後のフレームは表示時間が伸びうるので state 側に持つ
  let startI = 0;
  let savedCount = 0;
  const saved = checkpoint ? await checkpoint.restore() : null;
  if (saved) {
    const st = saved.state;
    frames = saved.segments.flat();
    if (st.last) frames.push(st.last);
    anyAlpha = st.anyAlpha;
    prevRgba = st.prevRgba;
    targetAccumMs = st.targetAccumMs;
    emittedMs = st.emittedMs;
    startI = saved.nextI;
    savedCount = Math.max(0, frames.length - 1);
  }
  const snapshot = () => {
    const fixedEnd = Math.max(savedCount, frames.length - 1);
    const segment = fixedEnd > savedCount ? frames.slice(savedCount, fixedEnd) : null;
    savedCount = fixedEnd;
    return {
      segment,
      state: { last: frames.length ? { ...frames[frames.length - 1] } : null, // 表示時間が後で伸びるのでコピー
      anyAlpha, prevRgba, targetAccumMs, emittedMs },
    };
  };

  for (let i = startI; i < totalFrames; i++) {
    checkSignal(signal);
    const { canvas, rgba, imageData } = await renderFrameCanvas(i);
    const copyRgba = new Uint8ClampedArray(rgba);

    targetAccumMs += frameDurMs;
    const delayMs = Math.max(10, Math.round(targetAccumMs - emittedMs));
    emittedMs += delayMs;

    if (prevRgba && frames.length > 0 && rgbaEqual(prevRgba, copyRgba) && frames[frames.length - 1].delayMs + delayMs <= 16000000) {
      frames[frames.length - 1].delayMs += delayMs;
    } else {
      let webpBytes;
      if (nativeOk) {
        const blob = await canvasToBlob(canvas, 'image/webp', safeQuality / 100);
        webpBytes = new Uint8Array(await blob.arrayBuffer());
      } else {
        const encodedBuf = await wasmEncodeFn(imageData, {
          quality: safeQuality,
          method: 3,
        });
        webpBytes = new Uint8Array(encodedBuf);
      }

      const { chunks: subChunks, hasAlpha } = extractWebpFrameBitstreamChunks(webpBytes);
      if (hasAlpha) anyAlpha = true;
      frames.push({ subChunks, delayMs });
      prevRgba = copyRgba;
    }

    checkpoint?.maybeSave(i + 1, snapshot);
    if (i % 2 === 0 || i === totalFrames - 1) {
      onProgress?.((i + 1) / totalFrames, i + 1, totalFrames);
      await yieldToUi();
    }
  }

  if (frames.length === 0) {
    throw new Error('WebPフレームが生成されませんでした');
  }

  const body = new ByteWriter(Math.max(65536, width * height * 2));
  body.writeAscii('WEBP');

  body.writeAscii('VP8X');
  body.writeU32LE(10);
  const vp8xFlags = 0x02 | (anyAlpha ? 0x10 : 0x00);
  body.writeByte(vp8xFlags);
  body.writeBytes([0x00, 0x00, 0x00]);
  body.writeU24LE(width - 1);
  body.writeU24LE(height - 1);

  body.writeAscii('ANIM');
  body.writeU32LE(6);
  const bgra = transparentBg ? [0, 0, 0, 0] : parseHexToBgra(bgHex);
  body.writeBytes(bgra);
  body.writeU16LE(Math.max(0, Math.min(65535, Math.round(Number(loopCount) || 0))));

  const anmfFlags = (transparentBg ? 0x01 : 0x00) | 0x02;
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    let subLen = 0;
    for (let j = 0; j < fr.subChunks.length; j++) subLen += fr.subChunks[j].length;
    const payloadSize = 16 + subLen;

    body.writeAscii('ANMF');
    body.writeU32LE(payloadSize);
    body.writeU24LE(0);
    body.writeU24LE(0);
    body.writeU24LE(width - 1);
    body.writeU24LE(height - 1);
    body.writeU24LE(Math.max(1, Math.min(0xffffff, fr.delayMs)));
    body.writeByte(anmfFlags);
    for (let j = 0; j < fr.subChunks.length; j++) {
      body.writeBytes(fr.subChunks[j]);
    }
    if ((payloadSize & 1) === 1) {
      body.writeByte(0x00);
    }
  }

  const bodyBytes = body.toUint8Array();
  const riff = new ByteWriter(8 + bodyBytes.length);
  riff.writeAscii('RIFF');
  riff.writeU32LE(bodyBytes.length);
  riff.writeBytes(bodyBytes);

  return {
    blob: new Blob([riff.toUint8Array()], { type: 'image/webp' }),
    encodedFrames: frames.length,
    engineLabel: nativeOk ? 'WebPネイティブ' : 'WebP WASM(Safari対応)',
  };
}
