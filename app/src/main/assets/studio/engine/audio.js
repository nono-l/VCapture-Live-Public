import { extractZipEntryBytes, crc32, createCrc32Counter } from './zipEntries.js?ver=8.4.2';
import { registerCanvasSource } from './canvasGuard.js?ver=8.4.2';
import {
  readVideoFrames,
  videoLoadOf,
  emitVideoLoad,
  waitForGesture,
  forgetGestureWait,
  setGestureRetryHandler,
} from './videoFrames.js?ver=8.4.2';
import {
  normalizeEffectSets,
  normalizeEffectSetName,
  resolveEffectSet,
} from './effectSets.js?ver=8.4.2';
import { bakeMidiSong, midiBakeKey, setMidiBakeEventSink } from './midiMain.js?ver=8.4.2';
import {
  createMainSegment,
  getMainSegments,
  mainSegmentsTotalDuration,
  composeMainPeaks,
  analyzeMp3Blob,
  segmentRangesInWindow,
  planWholeFileDecode,
  estimateWholeTrackPcmBytes,
  WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES,
  MAIN_SEGMENT_TARGET_SEC,
} from './mainSegments.js?ver=8.4.2';

export function quantizeTime(time, bpm, offset, enabled) {
  if (!enabled || bpm <= 0) return Math.max(0, time);
  const sixteenth = 60 / bpm / 4;
  const rel = time - offset;
  const snapped = Math.round(rel / sixteenth) * sixteenth + offset;
  return Math.max(0, Number(snapped.toFixed(4)));
}

/**
 * v6.18.40: 楽曲の音量エンベロープ（peaks）の本数。1秒あたり約4本（従来の約3分の曲と同じ細かさ）、最低720本。
 * 従来は長さに関係なく720本で、30分の動画だと2.5秒に1本になり、口パク・音圧連動がほとんど動かなかった。
 * 3分以下の曲は従来どおり720本なので見た目は変わらない。
 */
export function peakSamplesForDuration(durationSec) {
  const d = Number(durationSec) || 0;
  return Math.max(720, Math.min(28800, Math.ceil(d * 4)));
}

export function extractPeaks(audioBuffer, samples = 240) {
  const raw = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(raw.length / samples));
  const peaks = [];
  for (let i = 0; i < samples; i++) {
    let max = 0;
    const start = i * blockSize;
    for (let j = 0; j < blockSize && start + j < raw.length; j++) {
      const v = Math.abs(raw[start + j]);
      if (v > max) max = v;
    }
    peaks.push(max);
  }
  return peaks;
}

export function getAudioEnergyAtTime(audioData, time) {
  if (!audioData || !audioData.peaks || !audioData.peaks.length || !audioData.duration) return 0;
  const ratio = Math.max(0, Math.min(0.9999, time / audioData.duration));
  const idx = Math.floor(ratio * audioData.peaks.length);
  return audioData.peaks[idx] || 0;
}

export function playMetronomeClick(audioCtx, isDownbeat = false) {
  if (!audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDownbeat ? 1320 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 660 : 440, now + 0.045);

    gain.gain.setValueAtTime(isDownbeat ? 0.25 : 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  } catch (_) {}
}

export function audioBufferToWavBlob(buffer) {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const out = new ArrayBuffer(length);
  const view = new DataView(out);
  const channels = [];
  let pos = 0;

  const setUint16 = (data) => {
    view.setUint16(pos, data, true);
    pos += 2;
  };
  const setUint32 = (data) => {
    view.setUint32(pos, data, true);
    pos += 4;
  };

  setUint32(0x46464952);
  setUint32(length - 8);
  setUint32(0x45564157);
  setUint32(0x20746d66);
  setUint32(16);
  setUint16(1);
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * 2 * numOfChan);
  setUint16(numOfChan * 2);
  setUint16(16);
  setUint32(0x61746164);
  setUint32(length - pos - 4);

  for (let i = 0; i < numOfChan; i++) channels.push(buffer.getChannelData(i));
  let offset = 0;
  while (pos < length) {
    for (let i = 0; i < numOfChan; i++) {
      let sample = Math.max(-1, Math.min(1, channels[i][offset]));
      sample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(pos, sample, true);
      pos += 2;
    }
    offset++;
  }
  return new Blob([out], { type: 'audio/wav' });
}

export async function createDemoAudio(bpm = 128, bars = 4) {
  const sampleRate = 44100;
  const beatDur = 60 / bpm;
  const duration = beatDur * 4 * bars;
  const offlineCtx = new OfflineAudioContext(1, Math.ceil(sampleRate * duration), sampleRate);

  const totalBeats = 4 * bars;
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beatDur;
    const kickOsc = offlineCtx.createOscillator();
    const kickGain = offlineCtx.createGain();
    kickOsc.type = 'sine';
    kickOsc.frequency.setValueAtTime(145, t);
    kickOsc.frequency.exponentialRampToValueAtTime(38, t + 0.14);
    kickGain.gain.setValueAtTime(0.85, t);
    kickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    kickOsc.connect(kickGain);
    kickGain.connect(offlineCtx.destination);
    kickOsc.start(t);
    kickOsc.stop(t + 0.24);

    const hatTime = t + beatDur * 0.5;
    if (hatTime < duration) {
      const bufferSize = Math.floor(sampleRate * 0.05);
      const noiseBuffer = offlineCtx.createBuffer(1, bufferSize, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

      const noise = offlineCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = offlineCtx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 7500;
      const hatGain = offlineCtx.createGain();
      hatGain.gain.setValueAtTime(0.28, hatTime);
      hatGain.gain.exponentialRampToValueAtTime(0.001, hatTime + 0.05);

      noise.connect(filter);
      filter.connect(hatGain);
      hatGain.connect(offlineCtx.destination);
      noise.start(hatTime);
    }

    if (b % 2 === 0) {
      const freqs = b % 4 === 0 ? [220, 261.63, 329.63] : [196, 246.94, 293.66];
      freqs.forEach((f) => {
        const osc = offlineCtx.createOscillator();
        const gain = offlineCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.11, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + beatDur * 0.85);
        osc.connect(gain);
        gain.connect(offlineCtx.destination);
        osc.start(t);
        osc.stop(t + beatDur * 0.9);
      });
    }
  }

  const audioBuffer = await offlineCtx.startRendering();
  const peaks = extractPeaks(audioBuffer, 720);
  const wavBlob = audioBufferToWavBlob(audioBuffer);
  const demoFile = new File([wavBlob], 'vermilion_demo_128bpm.wav', { type: 'audio/wav' });

  return { audioBuffer, peaks, duration: audioBuffer.duration, file: demoFile, name: 'DEMO 128 BPM BEAT' };
}

export function createDemoDeck() {
  const cards = [
    { id: 'demo-1', label: '01 CRIMSON', c1: '#ef4444', c2: '#7f1d1d', accent: '#fca5a5', shape: 'diamond' },
    { id: 'demo-2', label: '02 CYAN', c1: '#06b6d4', c2: '#164e63', accent: '#67e8f9', shape: 'ring' },
    { id: 'demo-3', label: '03 AMBER', c1: '#f59e0b', c2: '#78350f', accent: '#fcd34d', shape: 'grid' },
    { id: 'demo-4', label: '04 VIOLET', c1: '#a855f7', c2: '#4c1d95', accent: '#d8b4fe', shape: 'cross' },
  ];

  return cards.map((card, idx) => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 960;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 720, 960);
    grad.addColorStop(0, card.c1);
    grad.addColorStop(1, card.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 720, 960);

    ctx.save();
    ctx.strokeStyle = card.accent;
    ctx.lineWidth = 8;
    ctx.translate(360, 440);
    if (card.shape === 'diamond') {
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-140, -140, 280, 280);
    } else if (card.shape === 'ring') {
      ctx.beginPath();
      ctx.arc(0, 0, 175, 0, Math.PI * 2);
      ctx.stroke();
    } else if (card.shape === 'grid') {
      for (let g = -150; g <= 150; g += 75) {
        ctx.beginPath();
        ctx.moveTo(g, -170);
        ctx.lineTo(g, 170);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(-170, 0);
      ctx.lineTo(170, 0);
      ctx.moveTo(0, -170);
      ctx.lineTo(0, 170);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(card.label, 360, 760);

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '600 24px monospace';
    ctx.fillText(`VERMILION DECK // CARD 0${idx + 1}`, 360, 815);

    return {
      id: card.id,
      name: card.label,
      canvas,
      thumbUrl: canvas.toDataURL('image/jpeg', 0.75),
    };
  });
}

export function resolveFontFamily(fontKey = 'sans') {
  switch (fontKey) {
    case 'serif':
      return '"Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
    case 'mono':
      return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    case 'rounded':
      return '"Hiragino Maru Gothic ProN", "Rounded Mplus 1c", "Trebuchet MS", sans-serif';
    case 'sans':
    default:
      return '"Hiragino Kaku Gothic ProN", "Noto Sans JP", system-ui, sans-serif';
  }
}

function parseSingleTokenContent(inner) {
  let scaleMult = 1;
  let body = inner;
  const scaleMatch = /^([0-9]+(?:\.[0-9]+)?):([\s\S]+)$/.exec(body);
  if (scaleMatch) {
    scaleMult = Math.max(0.25, Math.min(2.5, Number(scaleMatch[1]) || 1));
    body = scaleMatch[2];
  }
  const pipeIdx = body.indexOf('|');
  if (pipeIdx > 0 && pipeIdx < body.length - 1) {
    return { baseText: body.slice(0, pipeIdx), rubyText: body.slice(pipeIdx + 1), scaleMult };
  }
  return { baseText: body, rubyText: '', scaleMult };
}

function findMatchingBraceEnd(str, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findTopLevelPipe(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (c === '|' && depth === 0) return i;
  }
  return -1;
}

export function parseRichTextLine(line) {
  const str = String(line || '');
  const tokens = [];
  let rubyGroupCounter = 0;

  const parseSegment = (seg, inheritedScale = 1) => {
    let i = 0;
    while (i < seg.length) {
      if (seg[i] === '{') {
        const closeIdx = findMatchingBraceEnd(seg, i);
        if (closeIdx > i + 1) {
          const inner = seg.slice(i + 1, closeIdx);
          const scaleMatch = /^([0-9]+(?:\.[0-9]+)?):([\s\S]+)$/.exec(inner);
          const topPipeIdx = findTopLevelPipe(inner);

          if (scaleMatch) {
            const mult = Math.max(0.25, Math.min(2.5, Number(scaleMatch[1]) || 1));
            const nextScale = Math.max(0.25, Math.min(2.5, inheritedScale * mult));
            const body = scaleMatch[2];
            const bodyPipeIdx = findTopLevelPipe(body);
            if (bodyPipeIdx > 0 && bodyPipeIdx < body.length - 1) {
              const baseText = body.slice(0, bodyPipeIdx);
              const rubyText = body.slice(bodyPipeIdx + 1);
              const chars = Array.from(baseText);
              const gid = rubyText ? ++rubyGroupCounter : -1;
              chars.forEach((ch, idx) => {
                tokens.push({
                  ch,
                  scaleMult: nextScale,
                  ruby: idx === 0 ? rubyText : '',
                  rubyGroupId: gid,
                  rubySpan: chars.length,
                  rubyPos: idx,
                });
              });
            } else {
              parseSegment(body, nextScale);
            }
            i = closeIdx + 1;
            continue;
          }

          if (topPipeIdx > 0 && topPipeIdx < inner.length - 1) {
            const baseText = inner.slice(0, topPipeIdx);
            const rubyText = inner.slice(topPipeIdx + 1);
            const chars = Array.from(baseText);
            const gid = rubyText ? ++rubyGroupCounter : -1;
            chars.forEach((ch, idx) => {
              tokens.push({
                ch,
                scaleMult: inheritedScale,
                ruby: idx === 0 ? rubyText : '',
                rubyGroupId: gid,
                rubySpan: chars.length,
                rubyPos: idx,
              });
            });
            i = closeIdx + 1;
            continue;
          }
        }
      }
      const cp = seg.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      tokens.push({ ch, scaleMult: inheritedScale, ruby: '', rubyGroupId: -1, rubySpan: 1, rubyPos: 0 });
      i += ch.length;
    }
  };

  parseSegment(str, 1);
  return tokens;
}

export function stripRichTextMarkup(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => parseRichTextLine(line).map((tk) => tk.ch).join(''))
    .join('\n');
}

function deterministicHash(idx, seed = 1) {
  const s = Math.sin((idx + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

let textTileScratch = null;
function getTextTileScratch(w, h) {
  if (!textTileScratch) {
    // v6.18.15: 書き出し用ワーカーでは OffscreenCanvas
    textTileScratch = typeof document !== 'undefined' && document.createElement ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (textTileScratch.width !== cw || textTileScratch.height !== ch) {
    textTileScratch.width = cw;
    textTileScratch.height = ch;
  }
  return textTileScratch;
}

function wrapTokensByMaxWidth(ctx, tokens, safeSize, fontFamily, extraSpacing, maxWidth) {
  if (!maxWidth || maxWidth <= 40) return [tokens];
  const lines = [];
  let curLine = [];
  let curW = 0;

  // Group ruby tokens together so a ruby word isn't split mid-group
  const units = [];
  let i = 0;
  while (i < tokens.length) {
    const tk = tokens[i];
    if (tk.rubyGroupId > 0) {
      const gid = tk.rubyGroupId;
      const grp = [];
      while (i < tokens.length && tokens[i].rubyGroupId === gid) {
        grp.push(tokens[i]);
        i++;
      }
      units.push(grp);
    } else {
      units.push([tk]);
      i++;
    }
  }

  for (const unit of units) {
    let unitW = 0;
    unit.forEach((tk, ui) => {
      const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
      ctx.font = `900 ${charPx}px ${fontFamily}`;
      unitW += ctx.measureText(tk.ch).width + (ui > 0 ? extraSpacing : 0);
    });
    const addSpacing = curLine.length > 0 ? extraSpacing : 0;
    if (curLine.length > 0 && curW + addSpacing + unitW > maxWidth) {
      lines.push(curLine);
      curLine = [...unit];
      curW = unitW;
    } else {
      curLine.push(...unit);
      curW += addSpacing + unitW;
    }
  }
  if (curLine.length > 0) lines.push(curLine);
  return lines.length > 0 ? lines : [tokens];
}


// ---------------------------------------------------------------------------
// v8.1.7: 計算テキストエフェクト（weightBoost / fillPattern / 二重縁取り /
// letterSpacing）。フォントを同梱せず、グリフのアルファマスクから符号付き
// 距離場（SDF）を作り、その閾値をずらして字を太らせる。プレビュー・書き出し・
// 並列ワーカーはすべて renderStyledTextToContext 経由なので、ここ1か所で
// 同じ絵になる。スプライトは文字・サイズ・色・効果パラメータでキャッシュし、
// 再生/書き出し中のフレーム毎コストは drawImage 1回に固定する。
// ---------------------------------------------------------------------------

export const TEXT_WEIGHT_BOOST_MAX = 100;
export const TEXT_STROKE_WIDTH_MAX = 48;
export const TEXT_OUTLINE2_WIDTH_MAX = 48;
export const TEXT_FILL_PATTERN_SCALE_DEFAULT = 8;
export const TEXT_FILL_PATTERN_SCALE_MIN = 3;
export const TEXT_FILL_PATTERN_SCALE_MAX = 40;
export const TEXT_LETTER_SPACING_MIN = -20;
export const TEXT_LETTER_SPACING_MAX = 60;
export const TEXT_OUTLINE2_COLOR_DEFAULT = '#ffffff';

const roundTextEffectNumber = (v) => Math.round(Number(v) * 10000) / 10000;

export function clampTextLetterSpacing(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return roundTextEffectNumber(
    Math.max(TEXT_LETTER_SPACING_MIN, Math.min(TEXT_LETTER_SPACING_MAX, n))
  );
}

function isTextEffectColor(value) {
  const raw = String(value || '');
  return /^#[0-9a-fA-F]{6}$/.test(raw) || /^rgba?\(\s*[0-9.,%\s]+\)$/.test(raw);
}

/**
 * v8.1.7 の計算エフェクト項目だけを正規化する。
 * - weightBoost 0 / fillPattern "none" / outline2Width 0 は項目ごと落とす
 *   （未使用プロジェクトの保存バイトを v8.1.6 と一致させるため）。
 * - letterSpacing / strokeWidth は v8.1.6 以前から存在する項目なので、
 *   既に項目がある場合は 0 でも残し（バイト互換）、範囲だけクランプする。
 *   項目が無ければ追加しない。null を渡すと項目を消す。
 * - fillPattern:"halftone" で fillPatternScale が無ければ既定 8 を補い、
 *   outline2Width>0 で outline2Color が無ければ既定 #ffffff を補う。
 * 関係する項目が1つも無ければ元のオブジェクトをそのまま返す。
 */
export function normalizeComputedTextStyle(textStyle, { hasEffectSet = false } = {}) {
  if (!textStyle || typeof textStyle !== 'object') return textStyle;
  const keys = [
    'effectSet',
    'weightBoost',
    'fillPattern',
    'fillPatternScale',
    'outline2Width',
    'outline2Color',
    'letterSpacing',
    'strokeWidth',
    ...(hasEffectSet ? ['shadowOffsetX', 'shadowOffsetY', 'shadowColor'] : []),
  ];
  if (!keys.some((k) => k in textStyle)) return textStyle;
  const next = { ...textStyle };

  // v8.1.7: effectSet はクリップ直下の属性で、textStyle には置かない。
  // 計算エフェクトのフラット項目も保存形の利用者向け項目ではないため落とす。
  // セットが付いている間は、字間・縁取り・ハードシャドウもセット側が正なので
  // textStyle 側の旧項目を落とす（描画時にセットから展開される）。
  delete next.effectSet;
  delete next.weightBoost;
  delete next.fillPattern;
  delete next.fillPatternScale;
  delete next.outline2Width;
  delete next.outline2Color;
  if (hasEffectSet) {
    delete next.letterSpacing;
    delete next.strokeWidth;
    delete next.shadowOffsetX;
    delete next.shadowOffsetY;
    delete next.shadowColor;
    return next;
  }

  // letterSpacing / strokeWidth は v8.1.6 以前から存在する項目なので、
  // 既に項目がある場合は 0 でも残し（バイト互換）、範囲だけクランプする。
  // 項目が無ければ追加しない。null を渡すと項目を消す。
  if ('letterSpacing' in next) {
    if (next.letterSpacing === null || next.letterSpacing === undefined) {
      delete next.letterSpacing;
    } else {
      next.letterSpacing = clampTextLetterSpacing(next.letterSpacing);
    }
  }
  if ('strokeWidth' in next) {
    if (next.strokeWidth === null || next.strokeWidth === undefined) {
      delete next.strokeWidth;
    } else {
      const sw = Number(next.strokeWidth);
      next.strokeWidth = Number.isFinite(sw)
        ? roundTextEffectNumber(Math.max(0, Math.min(TEXT_STROKE_WIDTH_MAX, sw)))
        : 0;
    }
  }
  return next;
}

export function resolveComputedTextEffects(textStyle) {
  const boostRaw = Number(textStyle?.weightBoost);
  const weightBoost = Number.isFinite(boostRaw)
    ? Math.max(0, Math.min(TEXT_WEIGHT_BOOST_MAX, boostRaw))
    : 0;
  const fillPattern = textStyle?.fillPattern === 'halftone' ? 'halftone' : 'none';
  const scaleRaw = Number(textStyle?.fillPatternScale);
  const fillPatternScale = Number.isFinite(scaleRaw) && scaleRaw > 0
    ? Math.max(TEXT_FILL_PATTERN_SCALE_MIN, Math.min(TEXT_FILL_PATTERN_SCALE_MAX, scaleRaw))
    : TEXT_FILL_PATTERN_SCALE_DEFAULT;
  const outline2Raw = Number(textStyle?.outline2Width);
  const outline2Width = Number.isFinite(outline2Raw)
    ? Math.max(0, Math.min(TEXT_OUTLINE2_WIDTH_MAX, outline2Raw))
    : 0;
  const outline2Color = isTextEffectColor(textStyle?.outline2Color)
    ? String(textStyle.outline2Color)
    : TEXT_OUTLINE2_COLOR_DEFAULT;
  return {
    weightBoost,
    fillPattern,
    fillPatternScale,
    outline2Width,
    outline2Color,
    letterSpacing: clampTextLetterSpacing(textStyle?.letterSpacing),
    // 太らせ半径は文字サイズ比例（weightBoost 100 で 0.08em、60 で 0.048em）。
    boostRadiusFor: (charPx) => (charPx * 0.08 * weightBoost) / 100,
    active: weightBoost > 0 || fillPattern === 'halftone' || outline2Width > 0,
  };
}


// ---------------------------------------------------------------------------
// v8.1.7: 名前付きエフェクトセットのテキスト展開。
// レジストリ・組み込み・正規化は effectSets.js が正。ここでは
// clip.effectSet を描画用 textStyle の内部フラット項目へ展開するだけ。
// ---------------------------------------------------------------------------

export {
  BUILTIN_EFFECT_SETS,
  EFFECT_TYPE_REGISTRY,
  EFFECT_TYPES,
  normalizeEffectList,
  normalizeEffectSets,
  listEffectSetNames,
  resolveEffectSet,
} from './effectSets.js?ver=8.4.2';

/**
 * clip.effectSet を描画用 textStyle へ展開する。
 * セット無しは元のオブジェクトそのまま（従来描画と同一）。
 * 未知の名前・適用不能だけのセットは素の文字へフォールバックする。
 */
export function applyEffectSetToTextStyle(textStyle, effectSetName, projectSets) {
  const name = normalizeEffectSetName(effectSetName);
  if (!name || !textStyle) return textStyle;
  const resolved = resolveEffectSet(name, projectSets, 'text');
  const base = { ...textStyle };
  for (const k of [
    'effectSet',
    'weightBoost', 'fillPattern', 'fillPatternScale',
    'outline2Width', 'outline2Color', 'letterSpacing', 'strokeWidth',
    'shadowOffsetX', 'shadowOffsetY', 'shadowColor',
  ]) {
    delete base[k];
  }
  if (!resolved.found) return base;
  return { ...base, ...resolved.flat };
}
export const applyTextEffectSet = applyEffectSetToTextStyle;

// 描画時のプロジェクト定義セット（モジュール状態）。
// プレビュー／書き出しの本経路は renderStageFrame の引数で明示的に渡し、
// サムネイル等の補助経路はこの状態にフォールバックする（beatMod と同じ作法）。
let renderEffectSets = {};
export function setRenderEffectSets(sets) {
  renderEffectSets = normalizeEffectSets(sets);
  return renderEffectSets;
}
export function getRenderEffectSets() {
  return renderEffectSets;
}
export const setRenderTextEffectSets = setRenderEffectSets;
export const getRenderTextEffectSets = getRenderEffectSets;

function createComputedTextCanvas(w, h) {
  const canvas =
    typeof document !== 'undefined' && document.createElement
      ? document.createElement('canvas')
      : new OffscreenCanvas(w, h);
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

const computedColorCache = new Map();
function parseComputedTextColor(value) {
  const raw = String(value || '').trim();
  if (computedColorCache.has(raw)) return computedColorCache.get(raw);
  let rgba = null;
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(raw);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      rgba = [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16)).concat(1);
    } else {
      rgba = [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      ];
    }
  } else {
    const fn = /^rgba?\(\s*([0-9.]+%?)\s*,\s*([0-9.]+%?)\s*,\s*([0-9.]+%?)\s*(?:,\s*([0-9.]+%?)\s*)?\)$/.exec(raw);
    if (fn) {
      const chan = (v) => (v.endsWith('%') ? (parseFloat(v) / 100) * 255 : parseFloat(v));
      const alphaRaw = fn[4] === undefined ? 1 : fn[4].endsWith('%') ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
      rgba = [chan(fn[1]), chan(fn[2]), chan(fn[3]), Math.max(0, Math.min(1, alphaRaw))];
    } else if (raw === 'transparent') {
      rgba = [0, 0, 0, 0];
    }
  }
  if (!rgba) {
    // 名前付き色などは 1px キャンバスに塗って読み戻す（キャッシュされる）。
    try {
      const c = createComputedTextCanvas(1, 1);
      const cctx = c.getContext('2d');
      cctx.fillStyle = raw || '#000000';
      cctx.fillRect(0, 0, 1, 1);
      const d = cctx.getImageData(0, 0, 1, 1).data;
      rgba = [d[0], d[1], d[2], d[3] / 255];
    } catch (_) {
      rgba = [0, 0, 0, 1];
    }
  }
  rgba = [
    Math.max(0, Math.min(255, rgba[0])),
    Math.max(0, Math.min(255, rgba[1])),
    Math.max(0, Math.min(255, rgba[2])),
    Math.max(0, Math.min(1, rgba[3])),
  ];
  if (computedColorCache.size > 128) computedColorCache.clear();
  computedColorCache.set(raw, rgba);
  return rgba;
}

// Felzenszwalb & Huttenlocher の分離型ユークリッド距離変換（1次元）。
function edt1d(f, d, n, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function squaredDistanceToSource(isSource, w, h) {
  const INF = 1e12;
  const tmp = new Float64Array(w * h);
  const out = new Float64Array(w * h);
  const maxN = Math.max(w, h);
  const f = new Float64Array(maxN);
  const d = new Float64Array(maxN);
  const v = new Int32Array(maxN);
  const z = new Float64Array(maxN + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = isSource[y * w + x] ? 0 : INF;
    edt1d(f, d, h, v, z);
    for (let y = 0; y < h; y++) tmp[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = tmp[y * w + x];
    edt1d(f, d, w, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = d[x];
  }
  return out;
}

/**
 * グリフのアルファから符号付き距離場を作る。内側が負、外側が正。
 * 閾値 r で切ると「r px 太らせたシルエット」になり、角は丸く膨らむ
 * （stroke のような角の尖りが出ない）。決定的で乱数は使わない。
 */
export function computeGlyphSignedDistance(alpha, w, h) {
  const inside = new Uint8Array(w * h);
  let insideCount = 0;
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] >= 96) {
      inside[i] = 1;
      insideCount++;
    }
  }
  const sdf = new Float32Array(w * h);
  if (insideCount === 0) {
    sdf.fill(1e6);
    return sdf;
  }
  if (insideCount === w * h) {
    sdf.fill(-1e6);
    return sdf;
  }
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) outside[i] = inside[i] ? 0 : 1;
  const distToInside = squaredDistanceToSource(inside, w, h);
  const distToOutside = squaredDistanceToSource(outside, w, h);
  for (let i = 0; i < w * h; i++) {
    sdf[i] = Math.sqrt(distToInside[i]) - Math.sqrt(distToOutside[i]);
  }
  return sdf;
}

const computedGlyphCache = new Map();
let computedGlyphCachePixels = 0;
const COMPUTED_GLYPH_CACHE_MAX_ENTRIES = 320;
const COMPUTED_GLYPH_CACHE_MAX_PIXELS = 18 * 1024 * 1024;

export function getComputedTextGlyphCacheStats() {
  return { entries: computedGlyphCache.size, pixels: computedGlyphCachePixels };
}

export function clearComputedTextGlyphCache() {
  computedGlyphCache.clear();
  computedGlyphCachePixels = 0;
}

function buildComputedGlyphSprite(params) {
  const {
    ch,
    charPx,
    fontFamily,
    mode,
    style,
    fillColor,
    outlineColor,
    effectiveStrokeW,
    fillOpacity,
    effects,
    silhouetteColor,
    silhouetteRadius,
  } = params;
  const boostRadius = effects.boostRadiusFor(charPx);
  const outlineExtent = effectiveStrokeW > 0 ? effectiveStrokeW / 2 : 0;
  const outerRadius =
    mode === 'silhouette'
      ? silhouetteRadius
      : boostRadius + outlineExtent + effects.outline2Width;
  const pad = Math.ceil(outerRadius + 3);

  // まず素のグリフを測ってマスク用キャンバスの大きさを決める。
  const measureCanvas = createComputedTextCanvas(1, 1);
  const measureCtx = measureCanvas.getContext('2d');
  measureCtx.font = `900 ${charPx}px ${fontFamily}`;
  const advance = Math.max(1, measureCtx.measureText(ch).width);

  const w = Math.max(2, Math.ceil(advance + pad * 2));
  const h = Math.max(2, Math.ceil(charPx * 1.6 + pad * 2));
  const centerX = pad + advance / 2;
  const centerY = h / 2;

  const maskCanvas = createComputedTextCanvas(w, h);
  const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
  maskCtx.font = `900 ${charPx}px ${fontFamily}`;
  maskCtx.textAlign = 'center';
  maskCtx.textBaseline = 'middle';
  maskCtx.fillStyle = '#ffffff';
  maskCtx.fillText(ch, centerX, centerY);
  const maskData = maskCtx.getImageData(0, 0, w, h).data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = maskData[i * 4 + 3];
  const sdf = computeGlyphSignedDistance(alpha, w, h);

  const outCanvas = createComputedTextCanvas(w, h);
  const outCtx = outCanvas.getContext('2d');
  const image = outCtx.createImageData(w, h);
  const px = image.data;

  const composite = (i, rgba, layerAlpha) => {
    const srcA = Math.max(0, Math.min(1, layerAlpha)) * rgba[3];
    if (srcA <= 0) return;
    const o = i * 4;
    const dstA = px[o + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;
    px[o] = (rgba[0] * srcA + px[o] * dstA * (1 - srcA)) / outA;
    px[o + 1] = (rgba[1] * srcA + px[o + 1] * dstA * (1 - srcA)) / outA;
    px[o + 2] = (rgba[2] * srcA + px[o + 2] * dstA * (1 - srcA)) / outA;
    px[o + 3] = outA * 255;
  };
  const dilatedAlpha = (dist, radius) =>
    Math.max(0, Math.min(1, radius - dist + 0.5));
  const bandAlpha = (dist, inner, outer) =>
    Math.max(0, Math.min(1, Math.min(dist - inner, outer - dist) + 0.5));

  if (mode === 'silhouette') {
    const rgba = parseComputedTextColor(silhouetteColor);
    for (let i = 0; i < w * h; i++) {
      composite(i, rgba, Math.max(alpha[i] / 255, dilatedAlpha(sdf[i], silhouetteRadius)));
    }
  } else {
    // 奥から: 二重縁取り → 縁取り → 塗り（ハーフトーンは塗りの中だけ）。
    // mode 'back' は縁取り層だけ、'front' は塗りだけ（行全体で縁取りを
    // 先に描き切る二層描画用。太い縁取りが隣の字の塗りを食わない）。
    if (mode !== 'front' && effects.outline2Width > 0) {
      const rgba = parseComputedTextColor(effects.outline2Color);
      if (style === 'hollow') {
        const inner = boostRadius + outlineExtent;
        const outer = inner + effects.outline2Width;
        for (let i = 0; i < w * h; i++) composite(i, rgba, bandAlpha(sdf[i], inner, outer));
      } else {
        const radius = boostRadius + outlineExtent + effects.outline2Width;
        for (let i = 0; i < w * h; i++) composite(i, rgba, dilatedAlpha(sdf[i], radius));
      }
    }
    if (mode !== 'front' && effectiveStrokeW > 0) {
      const rgba = parseComputedTextColor(outlineColor);
      if (style === 'hollow') {
        const inner = boostRadius - outlineExtent;
        const outer = boostRadius + outlineExtent;
        for (let i = 0; i < w * h; i++) composite(i, rgba, bandAlpha(sdf[i], inner, outer));
      } else {
        const radius = boostRadius + outlineExtent;
        for (let i = 0; i < w * h; i++) composite(i, rgba, dilatedAlpha(sdf[i], radius));
      }
    }
    if (mode !== 'back' && style !== 'hollow' && fillOpacity > 0.005) {
      const rgba = parseComputedTextColor(fillColor);
      const halftone = effects.fillPattern === 'halftone';
      const pitch = effects.fillPatternScale;
      const dotRadius = pitch * 0.34;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const fillA =
            Math.max(alpha[i] / 255, dilatedAlpha(sdf[i], boostRadius)) * fillOpacity;
          if (fillA <= 0) continue;
          let [r, g, b, a] = rgba;
          if (halftone) {
            // ドット格子はグリフ中心基準で決定的。塗りアルファの内側だけ暗くする。
            const gx = (((x - centerX) % pitch) + pitch) % pitch - pitch / 2;
            const gy = (((y - centerY) % pitch) + pitch) % pitch - pitch / 2;
            const dot = Math.max(
              0,
              Math.min(1, dotRadius - Math.sqrt(gx * gx + gy * gy) + 0.5)
            );
            const factor = 1 - 0.48 * dot;
            r *= factor;
            g *= factor;
            b *= factor;
          }
          composite(i, [r, g, b, a], fillA);
        }
      }
    }
  }

  outCtx.putImageData(image, 0, 0);
  return { canvas: outCanvas, width: w, height: h, centerX, centerY, pixels: w * h };
}

function getComputedGlyphSprite(params) {
  const key = JSON.stringify([
    params.ch,
    params.charPx,
    params.fontFamily,
    params.mode,
    params.style,
    params.fillColor,
    params.outlineColor,
    params.effectiveStrokeW,
    params.fillOpacity,
    params.effects.weightBoost,
    params.effects.fillPattern,
    params.effects.fillPatternScale,
    params.effects.outline2Width,
    params.effects.outline2Color,
    params.silhouetteColor || '',
    params.silhouetteRadius || 0,
  ]);
  const hit = computedGlyphCache.get(key);
  if (hit) {
    // LRU: 直近使用を末尾へ寄せる。
    computedGlyphCache.delete(key);
    computedGlyphCache.set(key, hit);
    return hit;
  }
  let sprite = null;
  try {
    sprite = buildComputedGlyphSprite(params);
  } catch (_) {
    return null;
  }
  computedGlyphCache.set(key, sprite);
  computedGlyphCachePixels += sprite.pixels;
  while (
    computedGlyphCache.size > COMPUTED_GLYPH_CACHE_MAX_ENTRIES ||
    computedGlyphCachePixels > COMPUTED_GLYPH_CACHE_MAX_PIXELS
  ) {
    const oldestKey = computedGlyphCache.keys().next().value;
    if (oldestKey === undefined || oldestKey === key) break;
    computedGlyphCachePixels -= computedGlyphCache.get(oldestKey).pixels;
    computedGlyphCache.delete(oldestKey);
  }
  return sprite;
}

function drawComputedGlyphSprite(ctx, sprite) {
  if (!sprite) return false;
  ctx.drawImage(
    sprite.canvas,
    -sprite.centerX,
    -sprite.centerY,
    sprite.width,
    sprite.height
  );
  return true;
}

export function measureStyledTextBounds(ctx, textStyle, options = null) {
  textStyle = applyEffectSetToTextStyle(textStyle, options?.effectSet, options?.effectSets ?? options?.effectSets ?? renderEffectSets);
  const {
    text = 'DROP!',
    font = 'sans',
    fontSize = 84,
    vertical = false,
    letterSpacing = 0,
    maxWidth = 0,
  } = textStyle || {};

  const rawLines = String(text || 'TEXT')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (rawLines.length === 0) rawLines.push('TEXT');

  const safeSize = Math.max(24, Math.min(220, Number(fontSize) || 84));
  const fontFamily = resolveFontFamily(font);
  const extraSpacing = clampTextLetterSpacing(letterSpacing);
  const effects = resolveComputedTextEffects(textStyle);
  const measureStrokeW = Math.max(0, Math.min(TEXT_STROKE_WIDTH_MAX, Number(textStyle?.strokeWidth ?? 0) || 0));
  const effectPadFor = (charPx) =>
    effects.active || measureStrokeW > 24
      ? effects.boostRadiusFor(charPx) + measureStrokeW / 2 + effects.outline2Width
      : 0;

  let parsedLines = rawLines.map((l) => parseRichTextLine(l));
  if (!vertical && maxWidth > 40) {
    parsedLines = parsedLines.flatMap((tokens) =>
      wrapTokensByMaxWidth(ctx, tokens, safeSize, fontFamily, extraSpacing, maxWidth)
    );
  }

  if (vertical) {
    const hasAnyRuby = parsedLines.some((tokens) => tokens.some((tk) => tk.ruby));
    const colGap = safeSize * (hasAnyRuby ? 1.52 : 1.32);
    const totalW = colGap * parsedLines.length;
    const colHeights = parsedLines.map((tokens) =>
      tokens.reduce((h, tk, i) => {
        const cpx = Math.max(12, Math.round(safeSize * tk.scaleMult));
        return h + cpx * 1.12 + (i > 0 ? extraSpacing : 0);
      }, 0)
    );
    const maxColsH = Math.max(...colHeights, safeSize);
    const vPad = effectPadFor(safeSize * 2.5);
    return { width: Math.max(60, totalW + safeSize * 0.4 + vPad * 2), height: Math.max(60, maxColsH + safeSize * 0.4 + vPad * 2) };
  }

  let maxW = 60;
  let totalH = 0;
  parsedLines.forEach((tokens) => {
    let maxPx = safeSize;
    let hasRuby = false;
    let lineW = 0;
    tokens.forEach((tk, idx) => {
      const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
      if (charPx > maxPx) maxPx = charPx;
      if (tk.ruby) hasRuby = true;
      ctx.font = `900 ${charPx}px ${fontFamily}`;
      lineW += ctx.measureText(tk.ch).width + (idx > 0 ? extraSpacing : 0);
    });
    if (lineW > maxW) maxW = lineW;
    totalH += maxPx * (hasRuby ? 1.62 : 1.26);
  });

  const hPad = effectPadFor(safeSize * 2.5);
  return { width: maxW + safeSize * 0.35 + hPad * 2, height: Math.max(safeSize * 1.3, totalH + safeSize * 0.25) + hPad * 2 };
}

function renderStyledTextSinglePass(ctx, width, height, textStyle, animState = null, { disableAutoFit = false, shadowPassColor = null } = {}) {
  const {
    text = 'DROP!',
    color = '#ffffff',
    accentColor = '#f43f5e',
    outlineColor = '#09090b',
    style = 'neon',
    font = 'sans',
    fontSize = 84,
    vertical = false,
    letterSpacing = 0,
    extrudeDepth = 10,
    fillOpacity = 1,
    strokeWidth = 0,
    maxWidth = 0,
  } = textStyle || {};

  const safeFillOpacity = style === 'hollow'
    ? 0
    : Math.max(0, Math.min(1, Number(fillOpacity ?? 1)));
  const customStrokeW = Math.max(0, Math.min(TEXT_STROKE_WIDTH_MAX, Number(strokeWidth ?? 0) || 0));
  const effects = resolveComputedTextEffects(textStyle);

  // v8.1.6: テキストのハードシャドウ（ぼかしなしのオフセット影）。
  // textStyle.shadowOffsetX / shadowOffsetY（-256〜256px、どちらかが非0）で
  // 有効になり、色は shadowColor（#rrggbb / rgba()、不正時は rgba(0,0,0,0.55)）。
  // 本体より先に、同じ組版を影色だけでずらして描く（再帰の影パス）。
  // 影パスではグリフは影色のベタ塗りのみ、バナー/バッジの箱は描かない。
  if (!shadowPassColor) {
    const shX = Math.max(-256, Math.min(256, Math.round(Number(textStyle?.shadowOffsetX ?? 0) || 0)));
    const shY = Math.max(-256, Math.min(256, Math.round(Number(textStyle?.shadowOffsetY ?? 0) || 0)));
    if (shX !== 0 || shY !== 0) {
      const shColRaw = String(textStyle?.shadowColor || '');
      const shCol =
        /^#[0-9a-fA-F]{6}$/.test(shColRaw) || /^rgba?\(\s*[0-9.,%\s]+\)$/.test(shColRaw)
          ? shColRaw
          : 'rgba(0,0,0,0.55)';
      ctx.save();
      ctx.translate(shX, shY);
      renderStyledTextSinglePass(ctx, width, height, textStyle, animState, { disableAutoFit, shadowPassColor: shCol });
      ctx.restore();
    }
  }

  const rawLines = String(text || 'TEXT')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (rawLines.length === 0) rawLines.push('TEXT');

  const safeSize = Math.max(24, Math.min(220, Number(fontSize) || 84));
  const safeDepth = Math.max(2, Math.min(28, Math.round(Number(extrudeDepth ?? 10) || 10)));
  const fontFamily = resolveFontFamily(font);
  ctx.font = `900 ${safeSize}px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const progress = animState?.progress ?? 1;
  const elapsed = animState?.elapsed ?? 0;
  const textAnim = animState?.textAnim || 'none';
  const animSpeed = Math.max(0.25, Number(animState?.animSpeed) || 1);

  const extraSpacing =
    textAnim === 'trackingIn'
      ? (1 - Math.min(1, progress * 2.2 * animSpeed)) * 42 + effects.letterSpacing
      : effects.letterSpacing;

  let parsedLines = rawLines.map((l) => parseRichTextLine(l));
  if (!vertical && Number(maxWidth) > 40) {
    // v7.0.33: 折り返し判定は収束後の字間（letterSpacing のみ）で行う。
    // trackingIn の過渡的な字間（開始時 +42 → 収束）で判定すると、開始
    // 直後だけ maxWidth を超えて一時的に2行化し、収束すると1行に戻る
    // 事故が起きていた。過渡的な広がりは後段の fitFactor（行幅に応じた
    // 自動縮小）が吸収する。measureStyledTextBounds の判定とも一致する。
    const wrapSpacing = effects.letterSpacing;
    parsedLines = parsedLines.flatMap((tokens) =>
      wrapTokensByMaxWidth(ctx, tokens, safeSize, fontFamily, wrapSpacing, Number(maxWidth))
    );
  }

  const allChars = parsedLines.reduce((sum, tokens) => sum + tokens.length, 0);
  const visibleCharLimit =
    textAnim === 'typewriter' || textAnim === 'popChars'
      ? Math.max(1, Math.ceil(Math.min(1, progress * 1.35 * animSpeed) * Math.max(1, allChars)))
      : allChars;

  const cx = width / 2;
  const cy = height / 2;

  // Japanese vertical typography glyph orientation & optical positioning
  const VERTICAL_ROTATE_CHARS = new Set([
    'ー', 'ｰ', '〜', '～', '…', '‥', '―', '–', '—', '-', '−', '=', '＝',
    '「', '」', '『', '』', '（', '）', '(', ')', '【', '】', '〈', '〉',
    '《', '》', '〔', '〕', '［', '］', '[', ']', '｛', '｝', '{', '}', '＜', '＞', '<', '>'
  ]);
  const VERTICAL_PUNCT_CHARS = new Set(['、', '。', '，', '．', ',', '.']);
  const VERTICAL_SMALL_KANA = new Set([
    'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'っ', 'ゃ', 'ゅ', 'ょ', 'ゎ', 'ゕ', 'ゖ',
    'ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ッ', 'ャ', 'ュ', 'ョ', 'ヮ', 'ヵ', 'ヶ'
  ]);

  const getVerticalGlyphAdjust = (ch, charPx) => {
    if (VERTICAL_ROTATE_CHARS.has(ch)) {
      return { rot: Math.PI / 2, dx: 0, dy: 0 };
    }
    if (VERTICAL_PUNCT_CHARS.has(ch)) {
      return { rot: 0, dx: charPx * 0.34, dy: -charPx * 0.34 };
    }
    if (VERTICAL_SMALL_KANA.has(ch)) {
      return { rot: 0, dx: charPx * 0.11, dy: -charPx * 0.08 };
    }
    return { rot: 0, dx: 0, dy: 0 };
  };

  const drawSingleGlyph = (ch, charPx, fillCol, isKaraokeLit, layer = 'all') => {
    ctx.font = `900 ${charPx}px ${fontFamily}`;

    // v8.1.7: 計算エフェクト有効時はキャッシュ済みグリフスプライトを描く。
    // 影パスも太らせ＋縁取り込みのシルエットから作るので、影と本体の
    // 輪郭が一致する。popChars / カラオケ / 縦書きもこの1点を通る。
    if (effects.active) {
      const outlineVisible = Boolean(outlineColor && outlineColor !== 'transparent');
      const effectiveStrokeW =
        style === 'hollow'
          ? customStrokeW > 0
            ? customStrokeW
            : Math.max(2.5, Math.round(charPx * 0.065))
          : style === 'flat'
          ? outlineVisible
            ? customStrokeW
            : 0
          : outlineVisible
          ? customStrokeW > 0
            ? customStrokeW
            : Math.max(
                style === 'extrude3d' ? 2 : 3,
                Math.round(charPx * (style === 'extrude3d' ? 0.065 : 0.13))
              )
          : 0;
      const spriteOutlineColor =
        style === 'hollow' && !outlineVisible ? fillCol : outlineColor;
      const baseParams = {
        ch,
        charPx,
        fontFamily,
        style,
        fillColor: fillCol,
        outlineColor: spriteOutlineColor,
        effectiveStrokeW,
        fillOpacity: safeFillOpacity,
        effects,
      };
      if (shadowPassColor) {
        const silhouetteRadius =
          effects.boostRadiusFor(charPx) +
          (effectiveStrokeW > 0 ? effectiveStrokeW / 2 : 0) +
          effects.outline2Width;
        const sprite = getComputedGlyphSprite({
          ...baseParams,
          mode: 'silhouette',
          silhouetteColor: shadowPassColor,
          silhouetteRadius,
        });
        if (drawComputedGlyphSprite(ctx, sprite)) return;
      } else if (style === 'extrude3d') {
        const depthPx = Math.max(2, Math.round(safeDepth * (charPx / safeSize)));
        const accentSprite = getComputedGlyphSprite({
          ...baseParams,
          mode: 'silhouette',
          silhouetteColor: accentColor,
          silhouetteRadius: effects.boostRadiusFor(charPx),
        });
        const mainSprite = getComputedGlyphSprite({
          ...baseParams,
          mode: layer === 'all' ? 'main' : layer,
        });
        if (accentSprite && mainSprite) {
          if (layer !== 'front') {
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = Math.max(4, Math.round(depthPx * 0.7));
            ctx.shadowOffsetX = Math.round(depthPx * 0.35);
            ctx.shadowOffsetY = Math.round(depthPx * 0.35);
            ctx.translate(depthPx, depthPx);
            drawComputedGlyphSprite(ctx, accentSprite);
            ctx.restore();
            for (let d = depthPx - 1; d >= 1; d--) {
              ctx.save();
              ctx.translate(d, d);
              drawComputedGlyphSprite(ctx, accentSprite);
              ctx.restore();
            }
          }
          drawComputedGlyphSprite(ctx, mainSprite);
          return;
        }
      } else {
        if (layer !== 'front' && style === 'neon') {
          ctx.shadowColor = isKaraokeLit ? accentColor : color;
          ctx.shadowBlur =
            textAnim === 'blink' ? 14 + Math.abs(Math.sin(elapsed * 10 * animSpeed)) * 28 : 26;
        } else if (layer !== 'front' && style === 'shadow') {
          ctx.shadowColor = 'rgba(0,0,0,0.9)';
          ctx.shadowBlur = 12;
          ctx.shadowOffsetX = 6;
          ctx.shadowOffsetY = 6;
        }
        const sprite = getComputedGlyphSprite({
          ...baseParams,
          mode: layer === 'all' ? 'main' : layer,
        });
        if (drawComputedGlyphSprite(ctx, sprite)) return;
      }
      // スプライト生成に失敗した環境では従来描画へフォールバックする。
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }

    // v8.1.6: 影パスではグリフのシルエットを影色でベタ塗りするだけ
    if (shadowPassColor) {
      ctx.fillStyle = shadowPassColor;
      ctx.fillText(ch, 0, 0);
      return;
    }

    if (style === 'hollow') {
      const lw = customStrokeW > 0 ? customStrokeW : Math.max(2.5, Math.round(charPx * 0.065));
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = outlineColor && outlineColor !== 'transparent' ? outlineColor : fillCol;
      ctx.strokeText(ch, 0, 0);
      return;
    }

    if (style === 'flat') {
      if (customStrokeW > 0 && outlineColor && outlineColor !== 'transparent') {
        ctx.lineWidth = customStrokeW;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = outlineColor;
        ctx.strokeText(ch, 0, 0);
      }
      if (safeFillOpacity > 0.005) {
        ctx.save();
        ctx.globalAlpha *= safeFillOpacity;
        ctx.fillStyle = fillCol;
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      }
      return;
    }

    if (style === 'extrude3d') {
      const depthPx = Math.max(2, Math.round(safeDepth * (charPx / safeSize)));
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = Math.max(4, Math.round(depthPx * 0.7));
      ctx.shadowOffsetX = Math.round(depthPx * 0.35);
      ctx.shadowOffsetY = Math.round(depthPx * 0.35);
      ctx.fillStyle = accentColor;
      ctx.fillText(ch, depthPx, depthPx);
      ctx.restore();

      ctx.fillStyle = accentColor;
      for (let d = depthPx - 1; d >= 1; d--) {
        ctx.fillText(ch, d, d);
      }
      if (outlineColor && outlineColor !== 'transparent') {
        ctx.lineWidth = customStrokeW > 0 ? customStrokeW : Math.max(2, Math.round(charPx * 0.065));
        ctx.lineJoin = 'round';
        ctx.strokeStyle = outlineColor;
        ctx.strokeText(ch, 0, 0);
      }
      if (safeFillOpacity > 0.005) {
        ctx.save();
        ctx.globalAlpha *= safeFillOpacity;
        ctx.fillStyle = fillCol;
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      }
      return;
    }

    if (style === 'neon') {
      ctx.shadowColor = isKaraokeLit ? accentColor : color;
      ctx.shadowBlur = textAnim === 'blink' ? 14 + Math.abs(Math.sin(elapsed * 10 * animSpeed)) * 28 : 26;
    } else if (style === 'shadow') {
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 6;
      ctx.shadowOffsetY = 6;
    }

    if (outlineColor && outlineColor !== 'transparent') {
      ctx.lineWidth = customStrokeW > 0 ? customStrokeW : Math.max(3, Math.round(charPx * 0.13));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = outlineColor;
      ctx.strokeText(ch, 0, 0);
    }
    if (safeFillOpacity > 0.005) {
      ctx.save();
      ctx.globalAlpha *= safeFillOpacity;
      ctx.fillStyle = fillCol;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
  };

  const computeCharAnim = (idx) => {
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let scaleMult = 1;
    let visible = idx < visibleCharLimit;

    if (textAnim === 'charScatter') {
      const snapPoint = Math.min(0.85, 0.42 / animSpeed);
      const t = Math.max(0, Math.min(1, progress / Math.max(0.05, snapPoint)));
      if (t < 1) {
        const settle = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
        const rAngle = (deterministicHash(idx, 11) * 320 - 160) * (Math.PI / 180);
        rot = rAngle * settle;
        dx = (deterministicHash(idx, 23) - 0.5) * 44 * settle;
        dy = (deterministicHash(idx, 37) - 0.5) * 44 * settle;
      }
    } else if (textAnim === 'charJitter') {
      const tick = Math.floor(elapsed * 12 * animSpeed);
      dx = (deterministicHash(idx + tick * 7, 5) - 0.5) * 8;
      dy = (deterministicHash(idx + tick * 11, 13) - 0.5) * 14;
      rot = ((deterministicHash(idx + tick * 13, 19) - 0.5) * 12) * (Math.PI / 180);
      scaleMult = 0.94 + deterministicHash(idx + tick * 17, 29) * 0.12;
    } else if (textAnim === 'charDelay') {
      const threshold = deterministicHash(idx, 41) * 0.65;
      visible = progress * animSpeed >= threshold;
    }

    return { dx, dy, rot, scaleMult, visible };
  };

  if (vertical) {
    const hasAnyRuby = parsedLines.some((tokens) => tokens.some((tk) => tk.ruby));
    const colGap = safeSize * (hasAnyRuby ? 1.52 : 1.32);
    const totalW = colGap * parsedLines.length;
    const colHeights = parsedLines.map((tokens) =>
      tokens.reduce((h, tk, i) => {
        const cpx = Math.max(12, Math.round(safeSize * tk.scaleMult));
        return h + cpx * 1.12 + (i > 0 ? extraSpacing : 0);
      }, 0)
    );
    const maxColsH = Math.max(...colHeights, safeSize);

    if ((style === 'banner' || style === 'badge') && !shadowPassColor) {
      const pad = 36;
      const boxW = Math.min(width - 40, totalW + pad * 2);
      const boxH = Math.min(height - 80, maxColsH + pad * 2);
      ctx.save();
      ctx.fillStyle = style === 'badge' ? accentColor : 'rgba(9, 9, 11, 0.84)';
      ctx.strokeStyle = style === 'badge' ? '#ffffff' : color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 22);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    let charCounter = 0;
    parsedLines.forEach((tokens, colIdx) => {
      const colX = cx + totalW / 2 - colGap * (colIdx + 0.5);
      const colH = colHeights[colIdx];
      let cursorY = cy - colH / 2;
      const groupYBounds = new Map();
      const placements = [];

      tokens.forEach((tk) => {
        const idx = charCounter++;
        const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
        const stepH = charPx * 1.12;
        const py0 = cursorY + stepH / 2;
        cursorY += stepH + extraSpacing;

        if (tk.rubyGroupId > 0) {
          const prev = groupYBounds.get(tk.rubyGroupId);
          if (!prev) {
            groupYBounds.set(tk.rubyGroupId, {
              ruby: tk.ruby,
              yStart: py0 - stepH / 2,
              yEnd: py0 + stepH / 2,
              charPx,
              colX,
              visible: false,
            });
          } else {
            prev.yEnd = py0 + stepH / 2;
            prev.charPx = Math.max(prev.charPx, charPx);
          }
        }

        const ca = computeCharAnim(idx);
        if (!ca.visible) return;
        if (tk.rubyGroupId > 0 && groupYBounds.has(tk.rubyGroupId)) {
          groupYBounds.get(tk.rubyGroupId).visible = true;
        }

        let px = colX + ca.dx;
        let py = py0 + ca.dy;
        let charScale = ca.scaleMult;

        if (textAnim === 'wave') {
          px += Math.sin(elapsed * 7 * animSpeed + idx * 0.65) * 14;
        } else if (textAnim === 'popChars') {
          const charAppearT = Math.max(0, Math.min(1, progress * 1.35 * animSpeed * Math.max(1, allChars) - idx));
          charScale *= charAppearT < 1 ? 0.3 + Math.sin(charAppearT * Math.PI * 0.75) * 0.9 : 1;
        }

        const isKaraokeLit = textAnim === 'karaoke' && idx / Math.max(1, allChars) <= progress * animSpeed;
        const fillCol = isKaraokeLit ? accentColor : color;

        const vAdj = getVerticalGlyphAdjust(tk.ch, charPx);
        placements.push({
          ch: tk.ch,
          charPx,
          fillCol,
          isKaraokeLit,
          x: px + vAdj.dx * charScale,
          y: py + vAdj.dy * charScale,
          rot: ca.rot + vAdj.rot,
          scale: charScale,
        });
      });

      // v8.1.7: 計算エフェクト時は列全体の縁取り層を先に描き切ってから
      // 塗り層を描く（太い縁取りが隣の字の塗りを食わない二層描画）。
      const vLayers = effects.active && !shadowPassColor ? ['back', 'front'] : ['all'];
      for (const layer of vLayers) {
        for (const pl of placements) {
          ctx.save();
          ctx.translate(pl.x, pl.y);
          if (Math.abs(pl.rot) > 0.001) ctx.rotate(pl.rot);
          ctx.scale(pl.scale, pl.scale);
          drawSingleGlyph(pl.ch, pl.charPx, pl.fillCol, pl.isKaraokeLit, layer);
          ctx.restore();
        }
      }

      groupYBounds.forEach((g) => {
        if (!g.visible || !g.ruby) return;
        const rubyChars = Array.from(g.ruby);
        const rubyPx = Math.max(11, Math.round(g.charPx * 0.35));
        const rx = g.colX + g.charPx * 0.68;
        const spanH = g.yEnd - g.yStart;
        const stepR = Math.min(rubyPx * 1.05, spanH / Math.max(1, rubyChars.length));
        const startRY = (g.yStart + g.yEnd) / 2 - (stepR * (rubyChars.length - 1)) / 2;
        ctx.save();
        ctx.font = `700 ${rubyPx}px ${fontFamily}`;
        ctx.fillStyle = shadowPassColor || (style === 'hollow' ? (outlineColor && outlineColor !== 'transparent' ? outlineColor : color) : color);
        rubyChars.forEach((rch, ri) => {
          ctx.fillText(rch, rx, startRY + ri * stepR);
        });
        ctx.restore();
      });
    });
    return;
  }

  const lineMetrics = parsedLines.map((tokens) => {
    let maxPx = safeSize;
    let hasRuby = false;
    const charInfos = tokens.map((tk) => {
      const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
      if (charPx > maxPx) maxPx = charPx;
      if (tk.ruby) hasRuby = true;
      ctx.font = `900 ${charPx}px ${fontFamily}`;
      const w = ctx.measureText(tk.ch).width;
      return {
        ch: tk.ch,
        charPx,
        w,
        ruby: tk.ruby,
        rubyGroupId: tk.rubyGroupId,
      };
    });
    const lineW =
      charInfos.reduce((a, b) => a + b.w, 0) + extraSpacing * Math.max(0, charInfos.length - 1);
    return { charInfos, lineW, lineH: maxPx * (hasRuby ? 1.62 : 1.26), hasRuby, maxPx };
  });

  const totalH = lineMetrics.reduce((s, m) => s + m.lineH, 0);
  const maxLineW = Math.max(...lineMetrics.map((m) => m.lineW), 120);

  if ((style === 'banner' || style === 'badge') && !shadowPassColor) {
    const effectPad =
      effects.active || customStrokeW > 24
        ? effects.boostRadiusFor(safeSize) + customStrokeW / 2 + effects.outline2Width
        : 0;
    const padX = 44 + effectPad;
    const padY = 26 + effectPad;
    const boxW = Math.min(width - 36, maxLineW + padX * 2);
    const boxH = Math.min(height - 80, totalH + padY * 2);
    ctx.save();
    ctx.fillStyle = style === 'badge' ? accentColor : 'rgba(9, 9, 11, 0.84)';
    ctx.strokeStyle = style === 'badge' ? '#ffffff' : color;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 20);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  let globalCharIdx = 0;
  let lineTopY = cy - totalH / 2;
  lineMetrics.forEach((lm) => {
    const baseY = lineTopY + lm.lineH / 2 + (lm.hasRuby ? lm.maxPx * 0.18 : 0);
    lineTopY += lm.lineH;

    const fitPad =
      effects.active || customStrokeW > 24
        ? (effects.boostRadiusFor(lm.maxPx) + customStrokeW / 2 + effects.outline2Width) * 2
        : 0;
    const fitFactor = disableAutoFit
      ? 1
      : lm.lineW + fitPad > width - 48
      ? (width - 48) / (lm.lineW + fitPad)
      : 1;
    let cursorX = cx - (lm.lineW * fitFactor) / 2;
    const groupXBounds = new Map();
    const placements = [];

    lm.charInfos.forEach((ci) => {
      const idx = globalCharIdx++;
      const cw = ci.w * fitFactor;
      const charCenterX = cursorX + cw / 2;
      const xStart = cursorX;
      const xEnd = cursorX + cw;
      cursorX += cw + extraSpacing * fitFactor;

      if (ci.rubyGroupId > 0) {
        const prev = groupXBounds.get(ci.rubyGroupId);
        if (!prev) {
          groupXBounds.set(ci.rubyGroupId, {
            ruby: ci.ruby,
            xStart,
            xEnd,
            charPx: ci.charPx * fitFactor,
            visible: false,
          });
        } else {
          prev.xEnd = xEnd;
          prev.charPx = Math.max(prev.charPx, ci.charPx * fitFactor);
        }
      }

      const ca = computeCharAnim(idx);
      if (!ca.visible) return;
      if (ci.rubyGroupId > 0 && groupXBounds.has(ci.rubyGroupId)) {
        groupXBounds.get(ci.rubyGroupId).visible = true;
      }

      let px = charCenterX + ca.dx * fitFactor;
      let py = baseY + (safeSize - ci.charPx) * 0.14 * fitFactor + ca.dy * fitFactor;
      let charScale = fitFactor * ca.scaleMult;

      if (textAnim === 'wave') {
        py += Math.sin(elapsed * 7 * animSpeed + idx * 0.65) * 16;
      } else if (textAnim === 'popChars') {
        const charAppearT = Math.max(0, Math.min(1, progress * 1.35 * animSpeed * Math.max(1, allChars) - idx));
        const popMult = charAppearT < 1 ? 0.3 + Math.sin(charAppearT * Math.PI * 0.75) * 0.9 : 1;
        charScale *= popMult;
      }

      const isKaraokeLit = textAnim === 'karaoke' && idx / Math.max(1, allChars) <= progress * animSpeed;
      const fillCol = isKaraokeLit ? accentColor : color;

      placements.push({
        ch: ci.ch,
        charPx: ci.charPx,
        fillCol,
        isKaraokeLit,
        x: px,
        y: py,
        rot: ca.rot,
        scale: charScale,
      });
    });

    // v8.1.7: 計算エフェクト時は行全体の縁取り層を先に描き切ってから
    // 塗り層を描く（太い縁取りが隣の字の塗りを食わない二層描画。
    // popChars の文字ごとの拡縮・カラオケの色分けもそのまま効く）。
    const layers = effects.active && !shadowPassColor ? ['back', 'front'] : ['all'];
    for (const layer of layers) {
      for (const pl of placements) {
        ctx.save();
        ctx.translate(pl.x, pl.y);
        if (Math.abs(pl.rot) > 0.001) ctx.rotate(pl.rot);
        ctx.scale(pl.scale, pl.scale);
        drawSingleGlyph(pl.ch, pl.charPx, pl.fillCol, pl.isKaraokeLit, layer);
        ctx.restore();
      }
    }

    groupXBounds.forEach((g) => {
      if (!g.visible || !g.ruby) return;
      const rubyPx = Math.max(11, Math.round(g.charPx * 0.35));
      const rx = (g.xStart + g.xEnd) / 2;
      const ry = baseY - g.charPx * 0.72;
      ctx.save();
      ctx.font = `700 ${rubyPx}px ${fontFamily}`;
      ctx.fillStyle = shadowPassColor || (style === 'hollow' ? (outlineColor && outlineColor !== 'transparent' ? outlineColor : color) : color);
      ctx.fillText(g.ruby, rx, ry);
      ctx.restore();
    });
  });
}

export function renderStyledTextToContext(ctx, width, height, textStyle, animState = null, options = null) {
  textStyle = applyEffectSetToTextStyle(textStyle, options?.effectSet, options?.effectSets ?? options?.effectSets ?? renderEffectSets);
  const repeatX = Math.max(1, Math.min(12, Math.round(Number(textStyle?.repeatX ?? 1) || 1)));
  const repeatY = Math.max(1, Math.min(12, Math.round(Number(textStyle?.repeatY ?? 1) || 1)));
  const marqueeSpeed = Math.max(-600, Math.min(600, Number(textStyle?.marqueeSpeed ?? 0) || 0));
  const marqueeAlt = Boolean(textStyle?.marqueeAlt);

  if (repeatX <= 1 && repeatY <= 1 && Math.abs(marqueeSpeed) < 0.5) {
    renderStyledTextSinglePass(ctx, width, height, textStyle, animState, { disableAutoFit: false });
    return;
  }

  // Measure natural un-squished text bounds at full fontSize so tiled/marquee text stays crisp and large!
  const bounds = measureStyledTextBounds(ctx, textStyle);
  const tileGapX = Math.max(0, Number(textStyle?.tileGapX ?? 24) || 0);
  const tileGapY = Math.max(0, Number(textStyle?.tileGapY ?? 12) || 0);
  const unitW = Math.max(64, Math.round(bounds.width + tileGapX));
  const unitH = Math.max(48, Math.round(bounds.height + tileGapY));

  const scratch = getTextTileScratch(unitW, unitH);
  const sCtx = scratch.getContext('2d');
  sCtx.clearRect(0, 0, unitW, unitH);
  renderStyledTextSinglePass(sCtx, unitW, unitH, textStyle, animState, { disableAutoFit: true });

  const elapsed = animState?.elapsed ?? 0;
  // Ensure enough columns/rows to cover even large zoom-out scales (up to ~1800px span)
  const minCols = Math.ceil(1800 / unitW) + 2;
  const cols = Math.max(repeatX + (Math.abs(marqueeSpeed) >= 0.5 ? 2 : 0), repeatX > 1 || Math.abs(marqueeSpeed) >= 0.5 ? minCols : 1);
  const rows = repeatY;
  const startY = (height - rows * unitH) / 2;

  ctx.save();
  for (let r = 0; r < rows; r++) {
    const dir = marqueeAlt && r % 2 === 1 ? -1 : 1;
    const rawShift = marqueeSpeed * dir * elapsed;
    const wrappedShift = unitW > 0 ? ((rawShift % unitW) + unitW) % unitW : 0;
    const totalSpanW = cols * unitW;
    const baseStartX = (width - totalSpanW) / 2 - unitW + wrappedShift;
    const dy = startY + r * unitH;
    for (let c = 0; c < cols + 2; c++) {
      const dx = baseStartX + c * unitW;
      ctx.drawImage(scratch, dx, dy, unitW, unitH);
    }
  }
  ctx.restore();
}

export function renderTextThumbnailCanvas(textStyle, options = null) {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 720, 960);
  renderStyledTextToContext(ctx, 720, 960, textStyle, null, options);
  return canvas;
}

// v8.1.12: 文字素材はカード画像のキャンバス（720×960、1件 約2.6MiB）を持たない。
// 文字クリップは textStyle から直接描くので再生・書き出しには要らず、歌詞42件の
// プロジェクトでは約110MiB を使っていた。絵そのものが要る所（保存する PNG・
// 静止画・スポイト・アセット管理の大きな表示）だけ、その場で描き起こす。
export const TEXT_CARD_WIDTH = 720;
export const TEXT_CARD_HEIGHT = 960;
export function isTextCardItem(item) {
  return Boolean(
    item?.isText && !item.isVideo && !item.isAudio && typeof item.textStyle?.text === 'string' && item.textStyle.text
  );
}

/** 文字カード1枚をその場で描き、fn へ渡し、終わったら画素メモリを返す。 */
export async function withTextCardCanvas(item, fn) {
  const canvas = renderTextThumbnailCanvas(item.textStyle);
  try {
    return await fn(canvas);
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

// 画面表示用。続けて同じカードを使う間だけ数枚を使い回す
const TEXT_CARD_CACHE_MAX = 6;
const textCardCache = new Map(); // textStyle -> canvas（古い順）
export function getDeckItemCanvas(item) {
  if (item?.canvas) return item.canvas;
  if (!isTextCardItem(item)) return null;
  let canvas = textCardCache.get(item.textStyle);
  if (canvas) textCardCache.delete(item.textStyle);
  else canvas = renderTextThumbnailCanvas(item.textStyle);
  textCardCache.set(item.textStyle, canvas);
  while (textCardCache.size > TEXT_CARD_CACHE_MAX) textCardCache.delete(textCardCache.keys().next().value);
  return canvas;
}
export function clearTextCardCache() {
  textCardCache.clear();
}

/** 読み込み・復元で文字素材を登録する（キャンバスは持たず、サムネイルだけ作る）。 */
export function createTextDeckItem({ id, name, textStyle }) {
  const canvas = renderTextThumbnailCanvas(textStyle);
  const thumbUrl = createLightweightThumbUrl(canvas, 180);
  canvas.width = 1;
  canvas.height = 1;
  return { id, name: name || id, isText: true, textStyle, canvas: null, thumbUrl };
}

export function createTextCardAsset(options = {}) {
  const textStyle = {
    text: options.text || 'DROP!',
    color: options.color || '#ffffff',
    accentColor: options.accentColor || '#f43f5e',
    outlineColor: options.outlineColor || '#09090b',
    style: options.style || 'neon',
    font: options.font || 'sans',
    fontSize: Math.max(24, Math.min(220, Number(options.fontSize) || 84)),
    extrudeDepth: Math.max(2, Math.min(28, Math.round(Number(options.extrudeDepth ?? 10) || 10))),
    fillOpacity: Math.max(0, Math.min(1, Number(options.fillOpacity ?? 1))),
    strokeWidth: Math.max(0, Math.min(TEXT_STROKE_WIDTH_MAX, Number(options.strokeWidth ?? 0) || 0)),
    vertical: Boolean(options.vertical),
    letterSpacing: clampTextLetterSpacing(options.letterSpacing),
    repeatX: Math.max(1, Math.min(12, Math.round(Number(options.repeatX ?? 1) || 1))),
    repeatY: Math.max(1, Math.min(12, Math.round(Number(options.repeatY ?? 1) || 1))),
    marqueeSpeed: Math.max(-600, Math.min(600, Number(options.marqueeSpeed ?? 0) || 0)),
    marqueeAlt: Boolean(options.marqueeAlt),
    // v8.1.6: ハードシャドウは使われている場合だけ項目を持つ
    // （既定のままなら textStyle の形を従来と変えない）
    // v8.1.7: effectSet はクリップ直下の属性。素材の textStyle には置かない。
    ...(Number(options.shadowOffsetX) || Number(options.shadowOffsetY)
      ? {
          shadowOffsetX: Math.max(-256, Math.min(256, Math.round(Number(options.shadowOffsetX) || 0))),
          shadowOffsetY: Math.max(-256, Math.min(256, Math.round(Number(options.shadowOffsetY) || 0))),
          shadowColor: options.shadowColor || 'rgba(0,0,0,0.55)',
        }
      : {}),
  };

  const normalizedTextStyle = normalizeComputedTextStyle(textStyle, {
    hasEffectSet: Boolean(normalizeEffectSetName(options.effectSet)),
  });
  const canvas = renderTextThumbnailCanvas(normalizedTextStyle, {
    effectSet: options.effectSet,
    effectSets: options.effectSets ?? options.effectSets,
  });
  const firstLine = stripRichTextMarkup(normalizedTextStyle.text).split(/\r?\n/)[0].trim() || 'TEXT';
  const cleanLabel = firstLine.slice(0, 12);

  const thumbUrl = createLightweightThumbUrl(canvas, 180);
  canvas.width = 1;
  canvas.height = 1;

  return {
    id: options.id || `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `T:${cleanLabel}`,
    isText: true,
    textStyle: normalizedTextStyle,
    canvas: null, // v8.1.12: 絵は要るときに getDeckItemCanvas / withTextCardCanvas で描く
    thumbUrl,
  };
}

export function createLightweightThumbUrl(srcCanvas, maxDim = 180) {
  if (!srcCanvas) return '';
  const sw = srcCanvas.width || 1;
  const sh = srcCanvas.height || 1;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const tw = Math.max(1, Math.round(sw * scale));
  const th = Math.max(1, Math.round(sh * scale));
  const tc = document.createElement('canvas');
  tc.width = tw;
  tc.height = th;
  const tCtx = tc.getContext('2d');
  tCtx.drawImage(srcCanvas, 0, 0, tw, th);
  const url = tc.toDataURL('image/png');
  tc.width = 1;
  tc.height = 1;
  return url;
}

export async function downsampleImageFile(file, maxDim = 1280) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  await registerCanvasSource(canvas, file, bitmap.width, bitmap.height); // v8.1.12（close() の後は寸法が 0 になる）
  bitmap.close();

  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name.replace(/\.[^.]+$/, ''),
    canvas,
    sourceBlob: file instanceof Blob ? file : null,
    thumbUrl: createLightweightThumbUrl(canvas, 180),
  };
}


export const MAX_SHORT_MEDIA_SEC = 3.0;
export const MAX_SHORT_VIDEO_SEC = 10.0;

// v7.0.11: every wait inside createVideoClipAsset is bounded. The
// loadeddata wait and the embedded-audio decode previously had no
// timeout: a video whose decoder neither loads nor errors held its
// extraction-queue slot forever, and two such assets wedged the
// whole queue (priority playback/export included). Local blobs load
// their metadata in well under these bounds; hitting one means the
// decoder is stalled, not slow.
export const VIDEO_LOAD_TIMEOUT_MS = 15000;
export const VIDEO_FRAME_IMAGE_TIMEOUT_MS = 500;
export const VIDEO_EMBEDDED_AUDIO_TIMEOUT_MS = 15000;

export function sliceAudioBuffer(audioBuffer, maxSec = MAX_SHORT_MEDIA_SEC) {
  if (!audioBuffer) return null;
  const sr = audioBuffer.sampleRate;
  const maxFrames = Math.min(audioBuffer.length, Math.max(1, Math.floor(maxSec * sr)));
  if (maxFrames >= audioBuffer.length) return audioBuffer;
  const chCount = audioBuffer.numberOfChannels;
  const ctx = new OfflineAudioContext(chCount, maxFrames, sr);
  const out = ctx.createBuffer(chCount, maxFrames, sr);
  for (let c = 0; c < chCount; c++) {
    out.copyToChannel(audioBuffer.getChannelData(c).subarray(0, maxFrames), c);
  }
  return out;
}

// v6.20.26: the card canvas is generated at 240x320 (half the former
// 480x640 in each dimension, a quarter of the pixels). The card is
// displayed in an aspect-[3/4] deck cell (~90x120px on phones), so
// 480x640 was pure waste: a decoded 480x640 bitmap costs ~1.17MiB
// per asset, and a 1098-asset deck of them (~1.26GiB if all decoded)
// is what killed phone tabs after opening large projects. At
// 240x320 the decoded cost is ~0.29MiB per asset. All drawing
// coordinates below are the former layout scaled by exactly 1/2.
export const AUDIO_CARD_WIDTH = 240;
export const AUDIO_CARD_HEIGHT = 320;

export function renderAudioCardCanvas(name, durationSec, peaks = []) {
  const canvas = document.createElement('canvas');
  canvas.width = AUDIO_CARD_WIDTH;
  canvas.height = AUDIO_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 240, 320);
  grad.addColorStop(0, '#064e3b');
  grad.addColorStop(1, '#09090b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 240, 320);

  // Waveform bars
  const bars = peaks.length > 0 ? peaks : Array.from({ length: 48 }, (_, i) => 0.25 + 0.5 * Math.abs(Math.sin(i * 0.45)));
  const barW = 200 / bars.length;
  ctx.fillStyle = '#34d399';
  bars.forEach((p, idx) => {
    const h = Math.max(5, Math.min(110, p * 110));
    ctx.fillRect(20 + idx * barW, 155 - h / 2, Math.max(1, barW - 1), h);
  });

  // Badge
  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.roundRect(70, 40, 100, 28, 8);
  ctx.fill();
  ctx.fillStyle = '#09090b';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`SE ${Number(durationSec || 0).toFixed(2)}s`, 120, 54);

  // Label
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText(String(name || 'SFX').slice(0, 14), 120, 252.5);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '600 10px monospace';
  ctx.fillText('SHORT AUDIO CLIP (<=3s)', 120, 277.5);

  return canvas;
}

export async function createAudioClipAsset(fileOrBlob, { id = null, name = null, maxSec = MAX_SHORT_MEDIA_SEC } = {}) {
  const arrayBuf = await fileOrBlob.arrayBuffer();
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  let decoded;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
  } finally {
    await audioCtx.close().catch(() => {});
  }
  const wasTrimmed = decoded.duration > maxSec + 0.02;
  const trimmedBuf = sliceAudioBuffer(decoded, maxSec);
  const dur = Math.min(maxSec, trimmedBuf.duration);
  const peaks = extractPeaks(trimmedBuf, 64);
  const baseName = name || (fileOrBlob.name ? fileOrBlob.name.replace(/\.[^.]+$/, '') : 'SE');
  const extMatch = String(fileOrBlob.name || '').match(/\.([a-zA-Z0-9]+)$/);
  const mediaExt = extMatch ? extMatch[1].toLowerCase() : 'wav';
  const mediaBlob = wasTrimmed ? audioBufferToWavBlob(trimmedBuf) : fileOrBlob;
  const finalExt = wasTrimmed ? 'wav' : mediaExt;
  const canvas = renderAudioCardCanvas(baseName, dur, peaks);

  const item = {
    id: id || `sfx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: baseName,
    mediaType: 'audio',
    isAudio: true,
    duration: Number(dur.toFixed(4)),
    wasTrimmed,
    audioBuffer: trimmedBuf,
    peaks,
    mediaBlob,
    mediaExt: finalExt,
    canvas,
    thumbUrl: canvas.toDataURL('image/png'),
  };
  registerDecodedSeBuffer(item);
  return item;
}

// ---------------------------------------------------------------------------
// Lazy SE audio decoding (v6.20.5)
//
// Deck audio assets restored from a project ZIP / asset pack / autosave are
// registered WITHOUT decoding (see createLazyAudioClipAsset). The compressed
// bytes stay on `mediaBlob`; the PCM buffer is produced on first use through
// ensureAudioBuffer(). Decoded buffers are bounded by an LRU registry so a
// project with thousands of SE assets cannot exhaust device memory: evicted
// assets simply decode again on next use (already-scheduled buffer sources
// hold their own reference, so eviction never cuts off playing sound).
// ---------------------------------------------------------------------------

export const MAX_DECODED_SE_BUFFERS = 120;
const decodedSeRegistry = new Map(); // asset object -> true (insertion order = LRU)
const pinnedSeAssetIds = new Set(); // asset ids protected from eviction (batch decode / export mix in progress)

export function pinSeAssets(assets) {
  for (const a of assets || []) if (a?.id) pinnedSeAssetIds.add(a.id);
}

export function unpinSeAssets(assets) {
  for (const a of assets || []) if (a?.id) pinnedSeAssetIds.delete(a.id);
}

export function registerDecodedSeBuffer(asset) {
  if (!asset || !asset.isAudio || !asset.audioBuffer) return;
  decodedSeRegistry.delete(asset);
  decodedSeRegistry.set(asset, true);
  enforceDecodedSeLimit();
}

export function touchDecodedSeBuffer(asset) {
  if (!asset || !decodedSeRegistry.has(asset)) return;
  decodedSeRegistry.delete(asset);
  decodedSeRegistry.set(asset, true);
}

export function enforceDecodedSeLimit(protectedIds = null) {
  while (decodedSeRegistry.size > MAX_DECODED_SE_BUFFERS) {
    let evicted = false;
    for (const asset of decodedSeRegistry.keys()) {
      if (asset.id && pinnedSeAssetIds.has(asset.id)) continue;
      if (protectedIds && asset.id && protectedIds.has(asset.id)) continue;
      decodedSeRegistry.delete(asset);
      asset.audioBuffer = null;
      asset._decodePromise = null;
      // Deferred assets can re-extract their bytes from the retained ZIP,
      // so the extracted Blob may be dropped too (trimmed assets keep
      // theirs: it no longer matches the ZIP entry bytes).
      if (asset.entryRef && !asset.wasTrimmed) {
        asset.mediaBlob = null;
        asset._extractPromise = null;
      }
      evicted = true;
      break;
    }
    if (!evicted) break;
  }
}

/**
 * Build a deck audio asset WITHOUT decoding it. Duration comes from the
 * archive metadata (project.json / pack manifest / autosave meta); the card
 * thumbnail is drawn with placeholder peaks and refreshed with real peaks
 * after the first decode. Playback/export consumers must call
 * ensureAudioBuffer().
 */
export function createLazyAudioClipAsset(blob, { id = null, name = null, duration = 0, mediaExt = null, loadError = false, entryRef = null } = {}) {
  const baseName = name || (blob?.name ? blob.name.replace(/\.[^.]+$/, '') : 'SE');
  const extMatch = String(blob?.name || '').match(/\.([a-zA-Z0-9]+)$/);
  const dur = Math.max(0, Math.min(MAX_SHORT_MEDIA_SEC, Number(duration) || 0));
  // v6.20.10: the card canvas is rendered only transiently to produce the
  // thumbnail and is NOT retained on the asset. A retained card canvas
  // costs its full backing store per asset (480x640 ≈ 1.2MB at the size
  // used back then; 240x320 ≈ 0.3MB since v6.20.26), and projects with ~1000 lazy
  // SE assets died during the import asset phase on phones (the stopping
  // point wandered run to run: 572/1098, then 365/1098). Consumers display
  // thumbUrl; the few paths that need a canvas regenerate it on demand
  // (ensureAudioBuffer refreshes thumbUrl after decode; the deck
  // duplicate action re-renders the card from name/duration/peaks).
  const cardCanvas = renderAudioCardCanvas(baseName, dur, []);
  return {
    id: id || `sfx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: baseName,
    mediaType: 'audio',
    isAudio: true,
    duration: Number(dur.toFixed(4)),
    wasTrimmed: false,
    audioBuffer: null,
    peaks: [],
    mediaBlob: blob || null,
    mediaExt: mediaExt || (extMatch ? extMatch[1].toLowerCase() : 'wav'),
    lazyAudio: true,
    // v6.20.7: deferred assets hold no bytes at all, only a reference into
    // the retained project ZIP (see zipEntries.js). ensureAudioBlob()
    // materializes mediaBlob from it on first use.
    ...(entryRef ? { entryRef } : {}),
    ...(loadError ? { loadError: true } : {}),
    canvas: null,
    thumbUrl: cardCanvas.toDataURL('image/png'),
  };
}

const AUDIO_MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  wave: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};

/**
 * Materialize the compressed bytes of a deck audio asset as a Blob.
 * Assets registered from a project ZIP may be deferred (v6.20.7): they
 * carry only an `entryRef` into the retained ZIP bytes, and the entry is
 * extracted (and CRC-verified) here on first use, then cached on
 * `mediaBlob`. Returns null when the asset has no bytes anywhere or the
 * extraction failed (the asset is then marked loadError and skipped).
 */
export async function ensureAudioBlob(asset) {
  if (!asset || !asset.isAudio) return null;
  if (asset.mediaBlob instanceof Blob) return asset.mediaBlob;
  if (asset.loadError || asset._extractError) return null;
  if (!asset.entryRef) return null;
  if (!asset._extractPromise) {
    asset._extractPromise = (async () => {
      try {
        const buf = await extractZipEntryBytes(asset.entryRef);
        const blob = new Blob([buf], {
          type: AUDIO_MIME_BY_EXT[asset.mediaExt] || 'application/octet-stream',
        });
        asset.mediaBlob = blob;
        return blob;
      } catch (err) {
        console.warn('[VERMILION] SE audio entry extraction failed:', asset.name || asset.id, err);
        asset._extractError = err;
        asset.loadError = true;
        asset._extractPromise = null;
        return null;
      }
    })();
  }
  return asset._extractPromise;
}

/**
 * Shared on-demand decoder for deck audio assets. Returns the (<=3s trimmed)
 * AudioBuffer, or null when the asset is not decodable (missing blob or a
 * corrupt file). Concurrent calls share one decode via a promise cached on
 * the asset; a failed decode is remembered so broken assets are skipped
 * quietly instead of aborting playback, export or project load.
 */
export async function ensureAudioBuffer(asset) {
  if (!asset || !asset.isAudio) return null;
  if (asset.audioBuffer) {
    touchDecodedSeBuffer(asset);
    return asset.audioBuffer;
  }
  if (asset.loadError || asset._decodeError) return null;
  if (!asset.mediaBlob && !asset.entryRef) return null;
  if (!asset._decodePromise) {
    asset._decodePromise = (async () => {
      try {
        // Deferred assets (v6.20.7) extract their ZIP entry on first use.
        const mediaBlob = asset.mediaBlob || (await ensureAudioBlob(asset));
        if (!mediaBlob) return null;
        const arrayBuf = await mediaBlob.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        let decoded;
        try {
          decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
        } finally {
          await audioCtx.close().catch(() => {});
        }
        const trimmedBuf = sliceAudioBuffer(decoded, MAX_SHORT_MEDIA_SEC);
        asset.audioBuffer = trimmedBuf;
        asset.duration = Number(trimmedBuf.duration.toFixed(4));
        asset.peaks = extractPeaks(trimmedBuf, 64);
        if (decoded.duration > MAX_SHORT_MEDIA_SEC + 0.02) {
          // Mirror createAudioClipAsset: trimmed assets round-trip as WAV.
          asset.wasTrimmed = true;
          asset.mediaBlob = audioBufferToWavBlob(trimmedBuf);
          asset.mediaExt = 'wav';
        }
        if (asset.canvas) {
          const card = renderAudioCardCanvas(asset.name, asset.duration, asset.peaks);
          // v6.20.26: draw scaled to the retained canvas so a size
          // difference (cards are now generated at 240x320) can never
          // leave the refreshed card cropped to a corner.
          asset.canvas.getContext('2d')?.drawImage(card, 0, 0, asset.canvas.width, asset.canvas.height);
          // v7.0.17: the card was redrawn in place on the same canvas
          // object; bump the content version so renderer.js's
          // step-down cache (v7.0.16) does not keep serving the
          // pre-decode card at small display sizes.
          asset.canvas.__vsContentVersion = (asset.canvas.__vsContentVersion || 0) + 1;
        } else if (asset.lazyAudio) {
          // v6.20.10: lazy assets retain no card canvas (see
          // createLazyAudioClipAsset); refresh the thumbnail from a
          // transient card so the deck shows the real peaks after decode.
          const card = renderAudioCardCanvas(asset.name, asset.duration, asset.peaks);
          asset.thumbUrl = card.toDataURL('image/png');
        }
        registerDecodedSeBuffer(asset);
        return trimmedBuf;
      } catch (err) {
        console.warn('[VERMILION] SE audio decode failed:', asset.name || asset.id, err);
        asset._decodeError = err;
        asset._decodePromise = null;
        return null;
      }
    })();
  }
  return asset._decodePromise;
}

// ---------------------------------------------------------------------------
// Lazy main-audio decoding (v6.20.6)
//
// The main track (BGM) used to be decoded during project import / autosave
// restore. A very long track (e.g. a 41-minute file) expands to ~870MB of
// PCM and kills phone tabs before the project even opens. When the archive
// carries a duration for the track, it is now registered WITHOUT decoding
// (createLazyMainAudioData): duration comes from the metadata, peaks are a
// flat placeholder, and the compressed Blob stays on `file`. The real decode
// happens on first demand through ensureMainAudioBuffer() (playback start,
// export mix, BGM previews in modals). Synchronous consumers (waveform,
// audio-reactive energy) tolerate the placeholder state: peaks are flat and
// redraw with real values once the decode lands.
// ---------------------------------------------------------------------------

/**
 * Build the main-audio state object WITHOUT decoding it. `duration` must be
 * the archive metadata duration (> 0); peaks are a flat placeholder array
 * sized like real peaks so waveform consumers render normally.
 */
export function createLazyMainAudioData({ file = null, name = null, duration = 0, previousNames = null } = {}) {
  const dur = Math.max(0, Number(duration) || 0);
  return {
    audioBuffer: null,
    peaks: Array.from({ length: peakSamplesForDuration(dur) }, () => 0.05),
    duration: dur,
    file,
    name: name || file?.name || 'audio.wav',
    lazyMainAudio: true,
    ...(Array.isArray(previousNames) && previousNames.length > 0
      ? { previousNames: previousNames.map(String).slice(-10) }
      : {}),
  };
}

// v8.1.0 (v8.0.2 と同じ堅牢化): メイン音源のデコード/ベイクの経過を
// セッション記録 (センチネル) へ出すための任意シンク。app.js がマウント時に
// センチネルへの行追加関数を差し、未設定なら何もしない (単体テスト等)。
let mainAudioEventSink = null;
export function setMainAudioEventSink(fn) {
  mainAudioEventSink = typeof fn === 'function' ? fn : null;
}
function emitMainAudioEvent(text) {
  if (!mainAudioEventSink) return;
  try {
    mainAudioEventSink(text);
  } catch (_) {}
}
// v8.1.3: MIDI ベイクのフェーズ行も同じシンクへ流す（センチネル＋デバッグログ）
setMidiBakeEventSink((text) => emitMainAudioEvent(text));

/**
 * Decode the main track on first demand. Mutates `audioData` in place
 * (audioBuffer / peaks / duration / lazyMainAudio) and returns the decoded
 * AudioBuffer, or null when there is nothing decodable or decoding failed.
 * Concurrent calls share one decode via a promise cached on the object; a
 * failed decode is remembered so broken tracks are skipped quietly.
 *
 * v8.1.0 (v8.0.2 と同じ堅牢化): 失敗ラッチ (_mainDecodeError) は恒久では
 * ない。opts.retry=true (再生ボタンや書き出し開始などの明示操作) で
 * ラッチを解除して再試行する。MIDI ベイクではラッチは失敗したベイク
 * キーに対してだけ効くため、パート設定の変更 (= 新キー) でも自動的に
 * 再試行される。
 */
export async function ensureMainAudioBuffer(audioData, opts = {}) {
  if (!audioData) return null;
  // v8.0.0: MIDI メインはデコードではなく PCM ベイクで全体バッファを作る。
  // ベイク済みバッファはベイクキー (MIDI バイト CRC + パート設定) と
  // セットで保持され、設定が変われば次回呼び出しで焼き直す。
  if (audioData.kind === 'midi') {
    const key = midiBakeKey(audioData.midiBytesCrc || 0, audioData.midiSettings);
    if (audioData.audioBuffer && audioData._midiBakeKey === key) return audioData.audioBuffer;
    if (opts?.retry) {
      audioData._mainDecodeError = null;
      audioData._mainDecodeErrorKey = null;
    }
    if (audioData._mainDecodeError && audioData._mainDecodeErrorKey === key) return null;
    if (!audioData._mainDecodePromise || audioData._midiBakePromiseKey !== key) {
      audioData._midiBakePromiseKey = key;
      audioData._mainDecodePromise = (async () => {
        emitMainAudioEvent(`[音源] MIDIベイク開始: ${audioData.name || 'MIDI'}`);
        try {
          if (!audioData.midiSong) throw new Error('MIDI の曲データがありません');
          const baked = await bakeMidiSong(audioData.midiSong, audioData.midiSettings);
          audioData.audioBuffer = baked;
          audioData.sourceAudioBuffer = baked;
          audioData._midiBakeKey = key;
          audioData._mainDecodeError = null;
          audioData._mainDecodeErrorKey = null;
          audioData.peaks = extractPeaks(baked, peakSamplesForDuration(audioData.duration || baked.duration));
          emitMainAudioEvent(
            `[音源] MIDIベイク完了: ${audioData.name || 'MIDI'} (${(baked.duration || 0).toFixed(1)}秒)`
          );
          return baked;
        } catch (err) {
          console.warn('[VERMILION] MIDI bake failed:', audioData.name || '', err);
          audioData._mainDecodeError = err;
          audioData._mainDecodeErrorKey = key;
          audioData._mainDecodePromise = null;
          emitMainAudioEvent(
            `[音源] MIDIベイク失敗: ${audioData.name || 'MIDI'}: ${err?.message || String(err)}`
          );
          return null;
        }
      })();
    }
    return audioData._mainDecodePromise;
  }
  if (audioData.audioBuffer) return audioData.audioBuffer;
  if (opts?.retry) audioData._mainDecodeError = null;
  if (audioData._mainDecodeError) return null;
  // v6.20.27: segmented tracks materialize the legacy single buffer by
  // decoding segment by segment and concatenating. This exists ONLY
  // for consumers that genuinely need one buffer; playback and range
  // export use the segment paths, and since v6.20.32 the modal BGM
  // previews use decodeMainSegmentWindow() instead — neither comes
  // through here for a segmented track.
  if (getMainSegments(audioData)) {
    if (!audioData._mainDecodePromise) {
      audioData._mainDecodePromise = (async () => {
        try {
          const full = await concatenateSegmentBuffers(audioData);
          if (!full) {
            audioData._mainDecodePromise = null;
            return null;
          }
          audioData.audioBuffer = full;
          audioData.peaks = extractPeaks(full, peakSamplesForDuration(full.duration));
          audioData.duration = full.duration;
          audioData.lazyMainAudio = false;
          return full;
        } catch (err) {
          console.warn('[VERMILION] Main audio segment materialization failed:', audioData.name || '', err);
          audioData._mainDecodeError = err;
          audioData._mainDecodePromise = null;
          return null;
        }
      })();
    }
    return audioData._mainDecodePromise;
  }
  const blob = audioData.file instanceof Blob ? audioData.file : null;
  if (!blob) return null;
  if (!audioData._mainDecodePromise) {
    audioData._mainDecodePromise = (async () => {
      try {
        const arrayBuf = await blob.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        let decoded;
        try {
          decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
        } finally {
          await audioCtx.close().catch(() => {});
        }
        audioData.audioBuffer = decoded;
        audioData.peaks = extractPeaks(decoded, peakSamplesForDuration(decoded.duration));
        audioData.duration = decoded.duration;
        audioData.lazyMainAudio = false;
        return decoded;
      } catch (err) {
        console.warn('[VERMILION] Main audio decode failed:', audioData.name || '', err);
        audioData._mainDecodeError = err;
        audioData._mainDecodePromise = null;
        return null;
      }
    })();
  }
  return audioData._mainDecodePromise;
}

// ---------------------------------------------------------------------------
// Segmented main audio (v6.20.27) — stateful half.
//
// A segmented track (audioData.mainSegments, built by the factories in
// mainSegments.js) is never decoded as a whole for playback or range
// export: only the segment under the playhead and the next one are
// decoded, and buffers of segments left behind are evicted. The pure
// logic (MP3 frame parsing / splitting, time mapping, peak slices)
// lives in mainSegments.js; this section owns the runtime state:
// per-segment byte resolution and decoding, the segmented audioData
// factory, peak composition refresh and buffer eviction.
// ---------------------------------------------------------------------------

/**
 * Build the main-audio state object for a segmented track. No segment
 * is decoded here; `peaks` start as the flat placeholder (same as the
 * lazy single-file registration) and fill in per segment as decodes
 * land. `file` mirrors the first segment's bytes for legacy consumers
 * that only look at the track's file identity.
 */
export function createSegmentedMainAudioData({ segments, name = null, previousNames = null, provenance = null } = {}) {
  const segs = (Array.isArray(segments) ? segments : []).filter(Boolean);
  const total = mainSegmentsTotalDuration(segs);
  // v7.0.39: single-file provenance record (see buildMainProvenanceRecord).
  // Attached ONLY when the caller sliced the segments from one file in
  // this session (or restored a record that was saved with the project);
  // concatenation / removal / range paths rebuild the audioData without
  // it, so the record dies naturally when the chain stops being the
  // recorded slice set.
  const prov = normalizeMainProvenance(provenance);
  return {
    audioBuffer: null,
    peaks: Array.from({ length: peakSamplesForDuration(total) }, () => 0.05),
    duration: total,
    file: segs[0]?.file || null,
    name: name || segs[0]?.name || 'audio.wav',
    lazyMainAudio: true,
    mainSegments: segs,
    ...(prov ? { mainProvenance: prov } : {}),
    ...(Array.isArray(previousNames) && previousNames.length > 0
      ? { previousNames: previousNames.map(String).slice(-10) }
      : {}),
  };
}

/**
 * v7.0.39: single-file provenance record for a segmented main track.
 *
 * planWholeFileDecode's main_data_begin rule (C6) is EVIDENCE of
 * single-file origin read off the bytes — and encoders that write
 * every frame self-contained (stock lamejs, the in-app converter) can
 * never produce it, so their structurally perfect single-file slices
 * were ineligible for whole-track decode on provenance grounds alone
 * (see eligibility-proof-dissection.md). The record replaces that one
 * piece of evidence with the generation path itself: it is written
 * ONLY at the moments the studio slices ONE file into segments
 * (buildAutoSegmentsFromFile — import / post-conversion re-split —
 * and the v7.0.4 degenerate repair), and it carries per-segment
 * size + CRC-32 so a later session can verify, against the ZIP
 * central directory's own CRCs (the determineByteIdentity yardstick),
 * that the bytes are still exactly the recorded slices.
 *
 * Shape (project.json `audio.provenance`, written only when set —
 * the mp3ConvertPromptSuppressed custom):
 *   { v: 1, kind: 'single-file', wholeSize, wholeCrc32: '<hex8>',
 *     segments: [{ size, crc32: '<hex8>', duration }, …] }
 * Losing the record (older version re-save, autosave round-trip
 * without the field, segment edits) only loses the eligibility
 * shortcut; the byte proof remains as the fallback.
 */
export function buildMainProvenanceRecord(wholeBytes, plans) {
  if (!(wholeBytes instanceof Uint8Array) || wholeBytes.length === 0) return null;
  if (!Array.isArray(plans) || plans.length < 2) return null;
  const segments = [];
  for (const plan of plans) {
    const slice = wholeBytes.subarray(plan.startByte, plan.endByte);
    if (slice.length === 0) return null;
    segments.push({
      size: slice.length,
      crc32: crc32(slice).toString(16).padStart(8, '0'),
      duration: Math.round((Number(plan.durationSec) || 0) * 10000) / 10000,
    });
  }
  const counter = createCrc32Counter();
  counter.update(wholeBytes);
  return {
    v: 1,
    kind: 'single-file',
    wholeSize: wholeBytes.length,
    wholeCrc32: counter.digest().toString(16).padStart(8, '0'),
    segments,
  };
}

function parseProvenanceCrc(value) {
  if (typeof value === 'string') {
    if (!/^[0-9a-fA-F]{1,8}$/.test(value)) return null;
    return parseInt(value, 16) >>> 0;
  }
  if (Number.isFinite(value)) return Number(value) >>> 0;
  return null;
}

/**
 * Canonicalize an untrusted provenance value (from project.json, an
 * autosave snapshot, or a slicing call site) into the record shape,
 * or null when it is not a well-formed v1 single-file record.
 */
export function normalizeMainProvenance(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.v !== 1 || raw.kind !== 'single-file') return null;
  const wholeSize = Number(raw.wholeSize) || 0;
  const wholeCrc = parseProvenanceCrc(raw.wholeCrc32);
  if (wholeSize <= 0 || wholeCrc === null) return null;
  if (!Array.isArray(raw.segments) || raw.segments.length < 2) return null;
  const segments = [];
  for (const s of raw.segments) {
    const size = Number(s?.size) || 0;
    const crc = parseProvenanceCrc(s?.crc32);
    const duration = Number(s?.duration) || 0;
    if (size <= 0 || crc === null || !(duration > 0)) return null;
    segments.push({ size, crc32: crc.toString(16).padStart(8, '0'), duration });
  }
  return {
    v: 1,
    kind: 'single-file',
    wholeSize,
    wholeCrc32: wholeCrc.toString(16).padStart(8, '0'),
    segments,
  };
}

/**
 * Verify a provenance record against the CURRENT segment chain and
 * its resolved bytes. Every segment must match the record in count,
 * order, size, CRC-32 and declared duration; when a segment carries a
 * ZIP entryRef, its central-directory CRC/size (read without touching
 * the bytes) must agree as well; and the concatenation must reproduce
 * the recorded whole size + CRC-32. `byteList` entries are the actual
 * segment bytes — for entryRef segments they were extracted with CRC
 * verification against the same central directory, so their CRC is
 * the catalogue CRC by construction. Any mismatch returns false: the
 * record path never bends toward eligibility.
 */
export function verifyMainProvenance(raw, segments, byteList) {
  const prov = normalizeMainProvenance(raw);
  if (!prov) return false;
  if (!Array.isArray(segments) || !Array.isArray(byteList)) return false;
  if (segments.length !== prov.segments.length || byteList.length !== prov.segments.length) return false;
  const counter = createCrc32Counter();
  let total = 0;
  for (let i = 0; i < byteList.length; i++) {
    const bytes = byteList[i];
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) return false;
    const rec = prov.segments[i];
    if (bytes.length !== rec.size) return false;
    if (crc32(bytes) !== parseProvenanceCrc(rec.crc32)) return false;
    const ref = segments[i]?.entryRef;
    if (ref && Number.isFinite(ref.crc32) && Number.isFinite(ref.rawSize)) {
      if ((ref.crc32 >>> 0) !== parseProvenanceCrc(rec.crc32) || ref.rawSize !== rec.size) return false;
    }
    const declared = Number(segments[i]?.duration) || 0;
    if (Math.abs(declared - rec.duration) > 0.03) return false;
    counter.update(bytes);
    total += bytes.length;
  }
  if (total !== prov.wholeSize) return false;
  return counter.digest() === parseProvenanceCrc(prov.wholeCrc32);
}

/**
 * Analyze a single audio file and, when it is a long MP3, split it
 * into frame-aligned segments WITHOUT decoding. Returns
 * { segments, totalDuration, provenance } with at least two segments,
 * or null when the file is not a parseable MP3 or is short enough to
 * keep the legacy single-buffer treatment. Segment bytes are Blob
 * slices of the source file (no copy); each segment keeps the source
 * name. `provenance` is the v7.0.39 single-file record of this exact
 * slicing (null if the byte pass failed); callers that build the
 * track's audioData from these segments pass it through so the
 * whole-track eligibility check can use the record path.
 */
export async function buildAutoSegmentsFromFile(file, targetSec = undefined) {
  if (!(file instanceof Blob)) return null;
  const analysis = await analyzeMp3Blob(file, targetSec ?? MAIN_SEGMENT_TARGET_SEC);
  if (!analysis || analysis.plans.length < 2) return null;
  const name = file.name || 'audio.mp3';
  const segments = analysis.plans.map((plan) => {
    const slice = file.slice(plan.startByte, plan.endByte);
    const segFile =
      typeof File !== 'undefined' && file instanceof File
        ? new File([slice], name, { type: file.type || 'audio/mpeg' })
        : slice;
    return createMainSegment({ name, file: segFile, duration: plan.durationSec });
  });
  let provenance = null;
  try {
    provenance = buildMainProvenanceRecord(new Uint8Array(await file.arrayBuffer()), analysis.plans);
  } catch (_) {
    provenance = null;
  }
  return { segments, totalDuration: analysis.totalDurationSec, provenance };
}

/**
 * v7.0.4: Detect — and, when possible, repair — a degenerate segmented
 * track in which EVERY segment is backed by the same bytes (the whole
 * song file). Such a track plays correctly only by accident up to the
 * first boundary: each later segment restarts the song from the top
 * while the playhead keeps advancing. The state arises when a
 * project's audio.files[] lists the same file for several segments
 * (segments described as time ranges of one file instead of separate
 * files): the import then gives every segment the whole file, and the
 * autosave save/restore round-trip preserves that faithfully.
 *
 * Degenerate means: at least two segments, and every segment's backing
 * identity is known and identical — the same entry name for
 * entryRef-backed segments, or the same size + CRC-32 for file-backed
 * segments. Anything unprovable (a segment with neither file nor
 * entryRef, mixed identities) is reported as NOT degenerate, so a
 * healthy track is never touched.
 *
 * Repair re-segments the shared whole file at MP3 frame boundaries
 * (the same machinery as the import-time auto-split). It runs only
 * when the shared bytes parse as MP3 and their total duration matches
 * the declared segment total (within 2 s / 2%), so an unrelated shared
 * blob is never silently reinterpreted. When repair is impossible the
 * segments are returned unchanged with `degenerate: true` and a
 * human-readable `reason`, for the caller to log.
 *
 * Returns { segments, repaired, degenerate, reason, provenance } —
 * `provenance` (v7.0.39) is the single-file record of the re-slicing
 * when a repair happened, else null.
 */
export async function repairDegenerateMainSegments(segments, { name = 'audio' } = {}) {
  const unchanged = (degenerate, reason) => ({ segments, repaired: false, degenerate, reason });
  if (!Array.isArray(segments) || segments.length < 2) return unchanged(false, null);
  const identities = [];
  for (const seg of segments) {
    if (seg?.entryRef?.name) {
      identities.push(`entry:${seg.entryRef.name}`);
    } else if (seg?.file instanceof Blob) {
      let crc;
      try {
        crc = crc32(new Uint8Array(await seg.file.arrayBuffer()));
      } catch (_) {
        return unchanged(false, null);
      }
      identities.push(`blob:${seg.file.size}:${crc.toString(16)}`);
    } else {
      return unchanged(false, null);
    }
  }
  if (!identities.every((id) => id === identities[0])) return unchanged(false, null);

  let whole = segments[0].file instanceof Blob ? segments[0].file : null;
  if (!whole) {
    try {
      whole = await ensureSegmentBytes(segments[0]);
    } catch (_) {
      whole = null;
    }
  }
  if (!whole || whole.size === 0) {
    return unchanged(true, '全体ファイルを取得できませんでした');
  }
  const analysis = await analyzeMp3Blob(whole);
  if (!analysis) {
    return unchanged(true, '全体ファイルをMP3として解析できませんでした');
  }
  const declaredTotal = segments.reduce((acc, s) => acc + (Number(s?.duration) || 0), 0);
  if (
    declaredTotal > 0 &&
    Math.abs(analysis.totalDurationSec - declaredTotal) > Math.max(2, declaredTotal * 0.02)
  ) {
    return unchanged(true, '全体ファイルの尺が区間の合計と一致しません');
  }
  const wholeFile =
    whole instanceof File
      ? whole
      : new File([whole], name, { type: whole.type || 'audio/mpeg' });
  const segName = wholeFile.name || name;
  const healed = analysis.plans.map((plan) => {
    const slice = wholeFile.slice(plan.startByte, plan.endByte);
    const segFile =
      typeof File !== 'undefined' && wholeFile instanceof File
        ? new File([slice], segName, { type: wholeFile.type || 'audio/mpeg' })
        : slice;
    return createMainSegment({ name: segName, file: segFile, duration: plan.durationSec });
  });
  // v7.0.39: the repair re-slices ONE file in this moment, so it is a
  // provenance recording point just like the import-time auto-split —
  // this is also what lets a lamejs-converted file that went
  // degenerate become whole-track eligible after its repair.
  let provenance = null;
  try {
    provenance = buildMainProvenanceRecord(new Uint8Array(await wholeFile.arrayBuffer()), analysis.plans);
  } catch (_) {
    provenance = null;
  }
  return { segments: healed, repaired: true, degenerate: true, reason: null, provenance };
}

/**
 * Resolve a segment's compressed bytes. Segments restored from a
 * project ZIP or an auto-save container carry only an entryRef; the
 * bytes are extracted (size + CRC verified) on first use and cached
 * as `segment.file`, exactly like deck assets. Returns the Blob or
 * null.
 */
export async function ensureSegmentBytes(segment) {
  if (!segment) return null;
  if (segment.file instanceof Blob) return segment.file;
  if (!segment.entryRef) return null;
  if (!segment._extractPromise) {
    segment._extractPromise = (async () => {
      try {
        const buf = await extractZipEntryBytes(segment.entryRef);
        const ext = String(segment.entryRef.name || segment.name || '').split('.').pop()?.toLowerCase() || '';
        const blob = new Blob([buf], { type: AUDIO_MIME_BY_EXT[ext] || 'application/octet-stream' });
        segment.file = blob;
        return blob;
      } catch (err) {
        console.warn('[VERMILION] Main segment entry extraction failed:', segment.name || '', err);
        segment._extractError = err;
        segment._extractPromise = null;
        return null;
      }
    })();
  }
  return segment._extractPromise;
}

/**
 * Decode ONE main-audio segment. Concurrent calls share one decode
 * via a promise cached on the segment; a failed decode is remembered
 * so a broken segment is skipped quietly. The decoded buffer is NOT
 * trimmed: its length can exceed the segment's frame-exact duration
 * by the MP3 encoder delay/padding (at most ~2 frames), and every
 * scheduler bounds playback with source.start(when, offset, duration)
 * against segment.duration, which stays the timeline truth.
 */
/**
 * v7.0.2: cheap content fingerprint of a decoded AudioBuffer, used
 * ONLY as playback-switch evidence in the session record. Two
 * segments that decoded the same bytes produce the same tag; a
 * segment whose slot somehow holds another segment's content shows
 * that segment's tag instead. Stride-samples channel 0 (and the
 * last channel when there are several) so the cost stays trivial
 * even for a 150 s segment. NOT a cryptographic hash — collisions
 * between genuinely different songs are possible in principle, but
 * identical tags for adjacent segments of one track are a strong
 * signal that the same content was decoded twice.
 */
export function bufferFingerprint(buffer) {
  if (!buffer || typeof buffer.getChannelData !== 'function') return 'none';
  try {
    const channels = Math.max(1, buffer.numberOfChannels || 1);
    const picks = channels === 1 ? [0] : [0, channels - 1];
    let h = 2166136261 >>> 0;
    const mix = (n) => {
      h ^= n & 0xffffffff;
      h = Math.imul(h, 16777619) >>> 0;
    };
    mix(Math.round((buffer.duration || 0) * 1000));
    mix(buffer.sampleRate || 0);
    for (const ch of picks) {
      const data = buffer.getChannelData(ch);
      const len = data.length;
      mix(len);
      const SAMPLES = 256;
      const stride = Math.max(1, Math.floor(len / SAMPLES));
      for (let i = 0; i < len; i += stride) {
        // Quantize to ~1/1024 steps so float noise cannot flip the tag.
        mix(Math.round(data[i] * 1024) + 2048);
      }
    }
    return `fp${h.toString(16).padStart(8, '0')}`;
  } catch (_) {
    return 'none';
  }
}

export async function ensureSegmentBuffer(segment) {
  if (!segment) return null;
  if (segment.audioBuffer) return segment.audioBuffer;
  if (segment._decodeError) return null;
  if (!segment._decodePromise) {
    segment._decodePromise = (async () => {
      try {
        const blob = segment.file instanceof Blob ? segment.file : await ensureSegmentBytes(segment);
        if (!blob) return null;
        const arrayBuf = await blob.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        let decoded;
        try {
          decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
        } finally {
          await audioCtx.close().catch(() => {});
        }
        segment.audioBuffer = decoded;
        // v7.0.2: remember WHICH content this decode produced, so
        // the segment-switch log lines can prove which buffer was
        // scheduled at a boundary (see bufferFingerprint).
        segment._bufferTag = bufferFingerprint(decoded);
        segment.peaks = extractPeaks(decoded, Math.max(64, Math.ceil(segment.duration * 4)));
        return decoded;
      } catch (err) {
        console.warn('[VERMILION] Main segment decode failed:', segment.name || '', err);
        segment._decodeError = err;
        segment._decodePromise = null;
        return null;
      }
    })();
  }
  return segment._decodePromise;
}

/**
 * v6.20.32: decode the global window [startSec, endSec) of a
 * segmented track and return it as scheduling windows
 * [{ index, segmentStart, from, to, buffer }] — per segment by
 * default (see the v7.0.6 note below for the whole-decode case).
 * Returns null when the track is not segmented (the caller then uses
 * the legacy single-buffer path), and an empty array when the window
 * overlaps nothing or every overlapping segment failed to decode.
 * The concatenated full buffer is never materialized here:
 * audioData.audioBuffer stays null. Modal previews that play a
 * bounded range of the main track (pro-MIX BGM audition, vocal-rec
 * BGM / range / MIX previews) go through this so a section preview
 * on a long segmented track decodes a section's worth of PCM instead
 * of the whole track — the same discipline as the asset manager's
 * usage preview (v6.20.29). Callers schedule each window with
 * source.start(when + (from - startSec), from - segmentStart,
 * to - from) against their own gain / effect chain.
 *
 * v7.0.6: a track whose segments provably came from ONE file is
 * decoded whole first (ensureWholeTrackBuffer under the PLAYBACK
 * budget — the same rule as main playback in v7.0.5) and returned
 * as a single window { segmentStart: 0, from, to, buffer }. Per-
 * segment decoding corrupts every boundary it touches (the ~51 ms
 * tail loss + cold start measured in v7.0.5), so a preview window
 * crossing a boundary clicked, and a window lying entirely past a
 * boundary played its content displaced by ~51 ms — vocal recording
 * auditioned against that displaced BGM. Joined tracks and over-
 * budget tracks (the 2468 s class) keep the per-segment windows
 * below, unchanged: the seam there stays a known limit, shared with
 * export's fallback.
 */
export async function decodeMainSegmentWindow(audioData, startSec, endSec) {
  const segments = getMainSegments(audioData);
  if (!segments) return null;
  const ranges = segmentRangesInWindow(segments, startSec, endSec);
  if (ranges.length === 0) return [];
  const whole = await ensureWholeTrackBuffer(audioData, {
    maxPcmBytes: WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES,
  });
  if (whole) {
    // One window spanning exactly the union of the per-segment
    // windows: segmentStart 0 makes the callers' scheduling math
    // (from - segmentStart) address the whole buffer directly.
    return [{
      index: -1,
      segmentStart: 0,
      from: ranges[0].from,
      to: ranges[ranges.length - 1].to,
      buffer: whole,
    }];
  }
  const out = [];
  for (const w of ranges) {
    const buffer = await ensureSegmentBuffer(segments[w.index]);
    if (buffer) out.push({ ...w, buffer });
  }
  return out;
}

/**
 * Rebuild audioData.peaks from the segments decoded so far (flat
 * placeholder elsewhere). Cheap: peaks arrays are a few thousand
 * numbers even for a 41-minute track.
 */
export function refreshMainAudioPeaks(audioData) {
  const segments = getMainSegments(audioData);
  if (!segments || !audioData) return;
  audioData.peaks = composeMainPeaks(peakSamplesForDuration(audioData.duration), segments);
}

/**
 * Drop decoded buffers of segments outside [keepIndex-1, keepIndex+1]
 * so a long playback session never accumulates the whole track in
 * PCM. Peaks are kept (tiny), so the waveform survives eviction;
 * an evicted segment simply decodes again if the user seeks back.
 */
export function evictMainSegmentBuffers(audioData, keepIndex) {
  const segments = getMainSegments(audioData);
  if (!segments) return;
  for (let i = 0; i < segments.length; i++) {
    if (Math.abs(i - keepIndex) <= 1) continue;
    const seg = segments[i];
    if (seg.audioBuffer) {
      seg.audioBuffer = null;
      seg._decodePromise = null;
      // v7.0.2: the fingerprint describes the evicted buffer; a
      // later re-decode recomputes it in ensureSegmentBuffer.
      seg._bufferTag = null;
    }
  }
}

/**
 * v7.0.6: drop EVERY decoded segment buffer of a segmented track
 * (the all-indices form of evictMainSegmentBuffers). Used when a
 * consumer that decoded segments for a one-shot job (the export
 * audio render) is done with them: the buffers are pure caches —
 * peaks stay, and any later consumer simply decodes again.
 * Already-scheduled buffer sources hold their own reference, so
 * releasing a cache entry never cuts off playing sound.
 */
export function releaseMainSegmentBuffers(audioData) {
  const segments = getMainSegments(audioData);
  if (!segments) return;
  for (const seg of segments) {
    if (seg.audioBuffer) {
      seg.audioBuffer = null;
      seg._decodePromise = null;
      seg._bufferTag = null;
    }
  }
}

/**
 * v7.0.6: drop the cached whole-track decode (v7.0.5) once a
 * one-shot consumer (the export audio render) is done with it. The
 * eligibility plan stays cached (it retains only the compressed
 * bytes), so a later playback/export re-decodes from the plan
 * without re-proving provenance. The decode promise must be
 * dropped together with the buffer: it resolves to the same
 * AudioBuffer, so keeping it would hand the released buffer
 * straight back to the next ensureWholeTrackBuffer() caller.
 */
export function releaseWholeTrackBuffer(audioData) {
  if (!audioData) return;
  audioData._wholeTrackBuffer = null;
  audioData._wholeTrackDecodePromise = null;
}

/**
 * Decode every segment (sequentially, so the transient peak is one
 * segment plus the growing output) and concatenate the PCM into a
 * single AudioBuffer. Backs the legacy full-buffer materialization in
 * ensureMainAudioBuffer(); playback and export never call this.
 */
export async function concatenateSegmentBuffers(audioData) {
  const segments = getMainSegments(audioData);
  if (!segments || segments.length === 0) return null;
  const decodedList = [];
  for (const seg of segments) {
    const buf = await ensureSegmentBuffer(seg);
    if (!buf) return null;
    decodedList.push(buf);
  }
  const sampleRate = decodedList[0].sampleRate;
  const channels = Math.max(...decodedList.map((b) => b.numberOfChannels));
  const totalLength = decodedList.reduce((acc, b) => acc + b.length, 0);
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const out = audioCtx.createBuffer(channels, Math.max(1, totalLength), sampleRate);
    let offset = 0;
    for (const buf of decodedList) {
      for (let ch = 0; ch < channels; ch++) {
        const src = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1));
        out.getChannelData(ch).set(src, offset);
      }
      offset += buf.length;
    }
    return out;
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

/**
 * v7.0.5: resolve (once, then cached on the audioData object) whether
 * a segmented track's segments provably came from ONE file, using
 * planWholeFileDecode() on the resolved segment bytes plus a check
 * that each segment's declared duration matches its frame-exact
 * length. Returns the plan, or null when the track is not segmented,
 * any segment's bytes are unavailable, or single-file provenance
 * cannot be proven (joined tracks land here and are never touched).
 * The verdict is cached as audioData._wholeTrackPlan (null = proven
 * ineligible), so repeat calls are free.
 *
 * v7.0.39: when the byte proof fails, a verified single-file
 * provenance record (audioData.mainProvenance) can substitute for the
 * one evidentiary rule (C6 main_data_begin) — see the record-path
 * branch below. The plain proof is always tried first, so tracks the
 * record cannot describe (segment removed, bytes replaced) keep
 * exactly the pre-.39 verdicts.
 */
export async function analyzeWholeTrackEligibility(audioData) {
  if (!audioData) return null;
  const segments = getMainSegments(audioData);
  if (!segments || segments.length < 2) return null;
  if (audioData._wholeTrackPlan !== undefined) return audioData._wholeTrackPlan;
  if (!audioData._wholeTrackPlanPromise) {
    audioData._wholeTrackPlanPromise = (async () => {
      try {
        const byteList = [];
        for (const seg of segments) {
          const blob = seg.file instanceof Blob ? seg.file : await ensureSegmentBytes(seg);
          if (!blob) return null;
          byteList.push(new Uint8Array(await blob.arrayBuffer()));
        }
        // Declared durations of an auto-split are frame-exact; a
        // mismatch beyond half a frame means the byte chain and
        // the timeline disagree, so the plan must not be trusted.
        const durationsAgree = (plan) => {
          for (let i = 0; i < segments.length; i++) {
            const frameSec = plan.segmentSamples[i] / plan.sampleRate;
            const declared = Number(segments[i].duration) || 0;
            if (Math.abs(frameSec - declared) > 1152 / plan.sampleRate / 2 + 0.002) return false;
          }
          return true;
        };
        const plan = planWholeFileDecode(byteList);
        if (plan.ok) return durationsAgree(plan) ? plan : null;
        // v7.0.39: record path. The byte proof failed — possibly only
        // on C6 (main_data_begin), the one rule that is provenance
        // EVIDENCE rather than a structural requirement. When the
        // track carries a single-file record AND every segment's
        // identity still matches it exactly (size + CRC-32, the
        // determineByteIdentity yardstick), origin is verified by
        // the generation path instead, and the proof is re-run with
        // ONLY C6 waived. All structural rules (Xing, tiling, joined
        // frame sequence) and the duration agreement still apply, so
        // a stale or forged record cannot bend toward eligibility:
        // worst case it certifies a chain that is structurally one
        // stream and decodes indistinguishably from one.
        if (verifyMainProvenance(audioData.mainProvenance, segments, byteList)) {
          const recorded = planWholeFileDecode(byteList, { waiveMainDataBegin: true });
          if (recorded.ok && durationsAgree(recorded)) {
            return { ...recorded, viaProvenance: true };
          }
        }
        return null;
      } catch (_) {
        return null;
      }
    })();
  }
  audioData._wholeTrackPlan = await audioData._wholeTrackPlanPromise;
  return audioData._wholeTrackPlan;
}

/**
 * v7.0.5: decode a single-file-provenance segmented track ONCE, from
 * the concatenated segment bytes (= the original file's frame
 * stream), instead of decoding segment by segment. Per-segment
 * decoding corrupts every boundary (the previous segment loses its
 * tail to the whole file's gapless trim applied at the wrong place,
 * the next segment starts cold — see planWholeFileDecode in
 * mainSegments.js for the measurements), while the whole decode is
 * bit-identical to decoding the original file.
 *
 * Returns the decoded AudioBuffer, cached as
 * audioData._wholeTrackBuffer (with its content fingerprint in
 * audioData._wholeTrackTag and peaks refreshed from it), or null
 * when the track is ineligible, the estimated PCM size exceeds
 * `maxPcmBytes`, or decoding failed — callers then use the segment
 * paths exactly as before. The budget is evaluated per call (the
 * plan stays cached), because export and playback pass different
 * budgets. NOTE: audioData.audioBuffer is deliberately NOT set:
 * legacy consumers keep their concatenation path, and the segmented
 * playback/export paths keep their identity.
 */
export async function ensureWholeTrackBuffer(audioData, { maxPcmBytes = Infinity } = {}) {
  if (!audioData) return null;
  const segments = getMainSegments(audioData);
  if (!segments || segments.length < 2) return null;
  if (audioData._wholeTrackBuffer) return audioData._wholeTrackBuffer;
  if (audioData._wholeTrackError) return null;
  const plan = await analyzeWholeTrackEligibility(audioData);
  if (!plan) return null;
  if (estimateWholeTrackPcmBytes(plan.totalDurationSec, plan.channels) > maxPcmBytes) return null;
  if (!audioData._wholeTrackDecodePromise) {
    audioData._wholeTrackDecodePromise = (async () => {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        let decoded;
        try {
          decoded = await audioCtx.decodeAudioData(plan.wholeBytes.slice().buffer);
        } finally {
          await audioCtx.close().catch(() => {});
        }
        audioData._wholeTrackBuffer = decoded;
        audioData._wholeTrackTag = bufferFingerprint(decoded);
        audioData.peaks = extractPeaks(decoded, peakSamplesForDuration(audioData.duration));
        return decoded;
      } catch (err) {
        console.warn('[VERMILION] Whole-track decode failed:', audioData.name || '', err);
        audioData._wholeTrackError = err;
        audioData._wholeTrackDecodePromise = null;
        return null;
      }
    })();
  }
  return audioData._wholeTrackDecodePromise;
}

/**
 * v6.20.28: single source of truth for "this deck audio asset still
 * needs its PCM buffer decoded". The compressed bytes may live on
 * `mediaBlob` (eager registration) or only behind an `entryRef`
 * (deferred registration from a project ZIP / auto-save container,
 * v6.20.7+). Every consumer that collects assets for predecoding must
 * use this predicate. The timeline's collector (collectSfxAssetsInWindow
 * in app.js) and the exporter's mix collector required `mediaBlob`
 * alone, so deferred assets were never decoded before playback and
 * the scheduler silently skipped every SE clip — the SE voices of
 * onechan-v2 were inaudible on device (v6.20.27) even though the same
 * assets played fine from the asset manager, which decodes through
 * ensureAudioBuffer() directly.
 */
export function isSeDecodeCandidate(asset) {
  return Boolean(asset && asset.isAudio && !asset.audioBuffer && (asset.mediaBlob || asset.entryRef));
}

/**
 * v6.20.28: tally a batch of decode candidates after a predecode pass,
 * for the sentinel playback log. Failures are bucketed by where the
 * on-demand pipeline stopped: entry extraction (`_extractError`),
 * decode (`_decodeError`), or anything else (import-time `loadError`
 * registrations and other unexpected states).
 */
export function summarizeSeDecodeResults(assets) {
  const list = Array.isArray(assets) ? assets : [];
  let ok = 0;
  let extractFailed = 0;
  let decodeFailed = 0;
  let otherFailed = 0;
  for (const a of list) {
    if (a?.audioBuffer) {
      ok++;
    } else if (a?._extractError) {
      extractFailed++;
    } else if (a?._decodeError) {
      decodeFailed++;
    } else {
      otherFailed++;
    }
  }
  return { total: list.length, ok, failed: list.length - ok, extractFailed, decodeFailed, otherFailed };
}

/** Decode a batch of deck audio assets in parallel; failures resolve to null. */
export async function predecodeAudioAssets(assets) {
  const list = (assets || []).filter(isSeDecodeCandidate);
  if (list.length === 0) return;
  // Pin the batch so LRU eviction cannot drop early entries while later
  // ones are still decoding (the caller is about to use all of them).
  pinSeAssets(list);
  try {
    await Promise.allSettled(list.map((a) => ensureAudioBuffer(a)));
    const keep = new Set(list.map((a) => a.id).filter(Boolean));
    enforceDecodedSeLimit(keep);
  } finally {
    unpinSeAssets(list);
  }
}

export async function createVideoClipAsset(
  fileOrBlob,
  {
    id = null,
    name = null,
    maxSec = MAX_SHORT_VIDEO_SEC,
    fps = 15,
    maxDim = 640,
    onProgress = null,
    loadTimeoutMs = VIDEO_LOAD_TIMEOUT_MS,
    frameImageTimeoutMs = VIDEO_FRAME_IMAGE_TIMEOUT_MS,
    embeddedAudioTimeoutMs = VIDEO_EMBEDDED_AUDIO_TIMEOUT_MS,
    onStage = undefined,
  } = {}
) {
  const scratch = document.createElement('canvas');

  try {
    let dur = 0.1;
    let wasTrimmed = false;
    let effFps = fps;
    let w = 16;
    let h = 16;
    let sCtx = null;
    let frames = [];
    let thumbCanvas = null;

    // 写す時刻・寸法の計画（v8.2.0 までと同じ式）。実際に読めた長さと寸法から決める
    const makePlan = (rawDuration, width, height) => {
      const rawDur = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 1.0;
      wasTrimmed = rawDur > maxSec + 0.05;
      dur = Math.max(0.1, Math.min(maxSec, rawDur));

      const vw = width || 720;
      const vh = height || 1280;
      const effMaxDim = dur > 5.0 ? Math.min(maxDim, 480) : maxDim;
      const scale = Math.min(1, effMaxDim / Math.max(vw, vh));
      w = Math.max(16, Math.round(vw * scale));
      h = Math.max(16, Math.round(vh * scale));

      // Use 12fps for >5s videos to keep memory & load time ultra-light on mobile Safari
      effFps = dur > 5.0 ? Math.min(fps, 12) : fps;
      const frameCount = Math.max(2, Math.min(120, Math.ceil(dur * effFps)));
      const times = [];
      for (let i = 0; i < frameCount; i++) times.push(Math.min(dur - 0.01, (i / frameCount) * dur));

      // Single reusable scratch canvas -> encode each frame into a lightweight JPEG HTMLImageElement
      // so iOS Safari's strict total-Canvas GPU memory limit (256~384MB) is NEVER exceeded!
      scratch.width = w;
      scratch.height = h;
      sCtx = scratch.getContext('2d', { alpha: false });
      frames = new Array(frameCount).fill(null);
      thumbCanvas = null;
      return { times };
    };

    const capture = async (i, draw, { reuse = false } = {}) => {
      if (reuse && frames[i - 1]) {
        frames[i] = frames[i - 1];
        onProgress?.((i + 1) / frames.length);
        return;
      }
      draw(sCtx, w, h);

      if (i === 0) {
        thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = w;
        thumbCanvas.height = h;
        thumbCanvas.getContext('2d').drawImage(scratch, 0, 0);
      }

      const dataUrl = scratch.toDataURL('image/jpeg', 0.80);
      const img = new Image();
      img.width = w;
      img.height = h;
      img.src = dataUrl;
      await new Promise((resolve) => {
        if (img.complete) return resolve();
        // v7.0.11: bounded wait; the frame is kept either way (the
        // image may still finish loading and draw later).
        const timer = setTimeout(resolve, frameImageTimeoutMs);
        img.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        img.onerror = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      frames[i] = img;
      onProgress?.((i + 1) / frames.length);
    };

    // v8.2.1: 読み取りは videoFrames.js（WebCodecs → 起こした <video> の順）。
    // v8.2.0 までは画面に置かない <video> の loadeddata を待つだけで、
    // iPhone ではそのまま時間切れになり、動画が透明になっていた。
    const read = await readVideoFrames(fileOrBlob, {
      makePlan,
      capture,
      reset: () => {
        frames = [];
        thumbCanvas = null;
      },
      onStage,
      loadTimeoutMs,
    });

    // 取れなかったコマは、直前（先頭なら直後）の絵で埋める
    for (let i = 1; i < frames.length; i++) if (!frames[i]) frames[i] = frames[i - 1];
    for (let i = frames.length - 2; i >= 0; i--) if (!frames[i]) frames[i] = frames[i + 1];
    if (!thumbCanvas) {
      thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = w;
      thumbCanvas.height = h;
      thumbCanvas.getContext('2d').drawImage(frames[0], 0, 0, w, h);
    }

    // Try extracting embedded audio track (optional; silent videos simply return null)
    // v7.0.11: the whole attempt is time-bounded. It is optional, so
    // a stalled decode gives up the audio (null) instead of holding
    // the extraction — and its queue slot — forever; the frames
    // already extracted are kept.
    let embeddedAudioBuffer = null;
    try {
      const attempt = (async () => {
        const ab = read.bytes || (await fileOrBlob.arrayBuffer());
        const actx = new (window.AudioContext || window.webkitAudioContext)();
        try {
          const decoded = await actx.decodeAudioData(ab.slice(0));
          if (decoded && decoded.duration > 0.05) {
            return sliceAudioBuffer(decoded, dur);
          }
          return null;
        } finally {
          await actx.close().catch(() => {});
        }
      })();
      // If the timeout wins, the attempt may still reject later;
      // keep that from surfacing as an unhandled rejection.
      attempt.catch(() => {});
      let audioTimer = null;
      try {
        embeddedAudioBuffer = await Promise.race([
          attempt,
          new Promise((resolve) => {
            audioTimer = setTimeout(() => resolve(null), embeddedAudioTimeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(audioTimer);
      }
    } catch (_) {
      embeddedAudioBuffer = null;
    }

    const baseName = name || (fileOrBlob.name ? fileOrBlob.name.replace(/\.[^.]+$/, '') : 'VIDEO');
    const extMatch = String(fileOrBlob.name || '').match(/\.([a-zA-Z0-9]+)$/);
    const mediaExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';

    return {
      id: id || `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: baseName,
      mediaType: 'video',
      isVideo: true,
      duration: Number(dur.toFixed(4)),
      wasTrimmed,
      fps: effFps,
      frames,
      audioBuffer: embeddedAudioBuffer,
      mediaBlob: fileOrBlob,
      mediaExt,
      canvas: thumbCanvas,
      thumbUrl: createLightweightThumbUrl(thumbCanvas, 180),
      _videoRead: { via: read.via, detail: read.detail },
    };
  } finally {
    // Release the scratch canvas GPU buffer immediately (the decoder /
    // <video> is released inside readVideoFrames)
    scratch.width = 1;
    scratch.height = 1;
  }
}

// ---------------------------------------------------------------------------
// Lazy video frame extraction (v7.0.9)
//
// Deck video assets restored from an auto-save snapshot are registered
// WITHOUT extracting their frame strip (createLazyVideoClipAsset). The
// extraction inside createVideoClipAsset (video load + up to 120 seeks
// + per-frame JPEG encodes + an embedded-audio decode attempt) was the
// dominant cost of the auto-save restore loop: a 170-asset snapshot
// took ~39 s on device, most of it re-extracting frame strips that the
// snapshot does not store. The original bytes stay on `mediaBlob`
// (both save paths read them directly, exactly like the blob form of
// a lazy audio asset); the frame strip, thumbnail canvas and embedded
// audio are produced on first use through ensureVideoFrames() and
// then kept on the asset for the rest of the session. Consumers that
// render synchronously (renderer.js) key off `frames`: null means
// "not extracted yet", and they draw nothing for the clip until the
// extraction lands (the app's triggers below deck cards / playback /
// export kick it off ahead of time).
// ---------------------------------------------------------------------------

/** True while a video asset still needs its frame strip extracted. */
export function isVideoFramesPending(asset) {
  return Boolean(asset && asset.isVideo && !Array.isArray(asset.frames));
}

function renderVideoPlaceholderCardCanvas(name, durationSec, { failed = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = AUDIO_CARD_WIDTH;
  canvas.height = AUDIO_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, AUDIO_CARD_WIDTH, AUDIO_CARD_HEIGHT);
  grad.addColorStop(0, '#701a45');
  grad.addColorStop(1, '#09090b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, AUDIO_CARD_WIDTH, AUDIO_CARD_HEIGHT);

  // Badge
  ctx.fillStyle = '#d946ef';
  ctx.beginPath();
  ctx.roundRect(70, 40, 100, 28, 8);
  ctx.fill();
  ctx.fillStyle = '#09090b';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`VIDEO ${Number(durationSec || 0).toFixed(2)}s`, 120, 54);

  if (failed) {
    // v8.2.1: 読めなかった動画は、未読込と見分けがつく札にする
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(120, 116);
    ctx.lineTo(160, 188);
    ctx.lineTo(80, 188);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(117, 138, 6, 26);
    ctx.fillRect(117, 170, 6, 6);
  } else {
    // Play triangle (the frames themselves arrive on first use)
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(104, 128);
    ctx.lineTo(104, 192);
    ctx.lineTo(152, 160);
    ctx.closePath();
    ctx.fill();
  }

  // Label
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText(String(name || 'VIDEO').slice(0, 14), 120, 252.5);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '600 10px monospace';
  ctx.fillText('SHORT VIDEO CLIP (<=10s)', 120, 277.5);

  return canvas;
}

/**
 * Build a deck video asset WITHOUT extracting its frames. Duration
 * comes from the archive metadata (autosave meta); dimensions and fps
 * are unknown until extraction, so consumers must tolerate
 * `canvas: null` / `frames: null` (renderer.js does). The card
 * thumbnail is a placeholder card, replaced with the real first-frame
 * thumbnail by ensureVideoFrames().
 */
export function createLazyVideoClipAsset(blob, { id = null, name = null, duration = 0, mediaExt = null, loadError = false } = {}) {
  const baseName = name || (blob?.name ? blob.name.replace(/\.[^.]+$/, '') : 'VIDEO');
  const extMatch = String(blob?.name || '').match(/\.([a-zA-Z0-9]+)$/);
  const dur = Math.max(0, Number(duration) || 0);
  const cardCanvas = renderVideoPlaceholderCardCanvas(baseName, dur);
  return {
    id: id || `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: baseName,
    mediaType: 'video',
    isVideo: true,
    duration: Number(dur.toFixed(4)),
    wasTrimmed: false,
    fps: 0,
    frames: null,
    audioBuffer: null,
    mediaBlob: blob || null,
    mediaExt: mediaExt || (extMatch ? extMatch[1].toLowerCase() : 'mp4'),
    lazyVideo: true,
    ...(loadError ? { loadError: true } : {}),
    canvas: null,
    thumbUrl: cardCanvas.toDataURL('image/png'),
  };
}

/**
 * v7.0.10: extraction concurrency queue.
 *
 * v7.0.9 let every trigger start its extraction immediately. That
 * stampeded on restore: a deck at or below the pad-grid progressive
 * threshold (240) mounts every card at once, so the card-mount
 * effect requested extraction for every restored video in the same
 * tick — on the user's 170-asset project, all of its videos at
 * once, each holding a <video> decoder, a scratch canvas, up to 120
 * JPEG frame encodes and an embedded-audio AudioContext decode.
 * That is the restore-loop cost v7.0.9 removed, replayed in the
 * background right after restore, with the same iOS memory-pressure
 * risk.
 *
 * All extractions now funnel through a module-level queue capped at
 * VIDEO_EXTRACT_MAX_CONCURRENT = 2. Two is enough to keep the deck
 * thumbnails visibly filling in (one extraction is mostly seek /
 * encode latency, not CPU saturation) while bounding the transient
 * decoder + canvas + PCM footprint to two assets' worth; a larger
 * cap re-opens the memory spike this queue exists to close, and 1
 * would halve thumbnail fill-in for no safety gain (a single
 * extraction's footprint is already the eager-import steady state).
 *
 * Two FIFO lanes: priority requests (playback predecode, export
 * pre-extraction — paths a user is actively waiting on) are served
 * before background requests (deck-card thumbnails, previews). A
 * priority call for an asset already queued in the background lane
 * promotes its entry; the aggregated promise on the asset is the
 * same object either way, so no caller can observe the move.
 *
 * v7.0.11: one priority extraction may also run BEYOND the cap
 * (overflow slot). Priority previously only overtook queued work
 * and still waited for the two running background extractions —
 * worst case ~42 s of seek waits (350 ms x 120 frames) plus encodes
 * and the embedded decode — so playback start could stall behind
 * thumbnail work. The overflow is a single slot: background stays
 * capped at 2, and further priority requests queue normally, so a
 * many-video export cannot stampede. Peak concurrency is therefore
 * 3, and only while a user is actively waiting on the third.
 */
export const VIDEO_EXTRACT_MAX_CONCURRENT = 2;
const videoExtractQueue = { priority: [], background: [] };
let videoExtractRunning = 0;
let videoExtractPriorityRunning = 0;

function pumpVideoExtractQueue() {
  for (;;) {
    let entry = null;
    if (videoExtractRunning < VIDEO_EXTRACT_MAX_CONCURRENT) {
      entry = videoExtractQueue.priority.shift() || videoExtractQueue.background.shift();
    } else if (videoExtractPriorityRunning < 1) {
      // Overflow slot: a single priority extraction runs beyond the
      // cap so playback/export never wait on background thumbnails.
      entry = videoExtractQueue.priority.shift() || null;
    }
    if (!entry) return;
    entry.queued = false;
    videoExtractRunning++;
    if (entry.priority) videoExtractPriorityRunning++;
    const settle = (result) => {
      videoExtractRunning--;
      if (entry.priority) videoExtractPriorityRunning--;
      entry.resolve(result);
      pumpVideoExtractQueue();
    };
    void runVideoExtraction(entry.asset, entry.extractOptions).then(settle, () => {
      // runVideoExtraction resolves null on failure and never
      // rejects; this arm only guarantees the slot is freed.
      settle(null);
    });
  }
}

// 抽出結果を素材へ書き込む。素材オブジェクトが途中で複製されていても、
// 共有の入れ物（_videoLoad.result）から受け取れる。
function adoptVideoFrames(asset) {
  const load = asset?._videoLoad;
  if (!load?.result || Array.isArray(asset.frames)) return asset;
  Object.assign(asset, load.result);
  delete asset.loadError;
  return asset;
}

async function runVideoExtraction(asset, extractOptions = undefined) {
  const load = videoLoadOf(asset);
  load.status = 'reading';
  load.progress = 0;
  load.attempts += 1;
  emitVideoLoad(asset);
  try {
    const blob = asset.mediaBlob;
    const file =
      blob instanceof File
        ? blob
        : new File([blob], `${asset.name || asset.id}.${asset.mediaExt || 'mp4'}`, {
            type: blob.type || 'video/mp4',
          });
    const extracted = await createVideoClipAsset(file, {
      id: asset.id,
      name: asset.name,
      ...(extractOptions || {}),
      onStage: (stage) => {
        load.stage = stage;
        emitVideoLoad(asset);
      },
      onProgress: (p) => {
        load.progress = p;
        emitVideoLoad(asset);
      },
    });
    load.result = {
      frames: extracted.frames,
      canvas: extracted.canvas,
      thumbUrl: extracted.thumbUrl,
      duration: extracted.duration,
      fps: extracted.fps,
      wasTrimmed: extracted.wasTrimmed,
      audioBuffer: extracted.audioBuffer,
      ...(extracted.mediaExt ? { mediaExt: extracted.mediaExt } : {}),
    };
    adoptVideoFrames(asset);
    Object.assign(load, {
      status: 'ready',
      progress: 1,
      stage: '',
      code: '',
      message: '',
      via: extracted._videoRead?.via || '',
      detail: extracted._videoRead?.detail || '',
    });
    return asset;
  } catch (err) {
    console.warn('[VERMILION] Video frame extraction failed:', asset.name || asset.id, err, err?.detail || '');
    // v8.2.1: 失敗は「今回は読めなかった」だけにとどめ、読み直せる形で残す。
    // loadError（ZIP から中身を取り出せなかった印）は付けない。
    Object.assign(load, {
      status: 'failed',
      code: err?.code || 'decode',
      message: err?.message || String(err),
      detail: err?.detail || `段階=${load.stage}`,
      failedAt: Date.now(),
    });
    try {
      asset.thumbUrl = renderVideoPlaceholderCardCanvas(asset.name, asset.duration, { failed: true }).toDataURL('image/png');
    } catch (_) {}
    if (load.code === 'gesture') waitForGesture(asset);
    return null;
  } finally {
    load.promise = null;
    load.entry = null;
    emitVideoLoad(asset);
  }
}

/**
 * v8.2.1: 失敗した動画を、いま読み直してよいか。
 *  'user' = 「もう一度読み込む」や単体再生など、その動画を名指しした操作 → いつでも可
 *  true   = タイムライン再生・書き出し・選択など、ついでの操作 → 端末が読めない形式と
 *           分かっているものは除き、失敗直後（5秒以内）の繰り返しも避ける
 */
function canRetryVideo(load, retry) {
  if (!retry) return false;
  if (retry === 'user') return true;
  return load.code !== 'codec' && Date.now() - load.failedAt > 5000;
}

/**
 * Extract a lazy video asset's frame strip on first use (the same
 * work createVideoClipAsset does eagerly at import). Concurrent calls
 * share one extraction via a promise cached on the asset's shared load
 * record; the result (frames / canvas / thumbUrl / duration / fps /
 * embedded audio) is written onto the asset object passed in, and onto
 * any spread copy of it the next time that copy is passed here. A
 * failed extraction resolves to null instead of throwing, mirroring
 * ensureAudioBuffer(). `mediaBlob` is deliberately left untouched — it
 * is the byte source the save paths persist, and the auto-save stale
 * guard tracks that exact Blob object.
 *
 * v8.2.1: a failure is no longer permanent. Callers that act on the
 * user's behalf pass { retry: true } or { retry: 'user' } (see
 * canRetryVideo); every other caller keeps getting null for a failed
 * asset, so re-render effects cannot loop on it.
 *
 * v7.0.10: the extraction itself runs through the concurrency queue
 * above (at most VIDEO_EXTRACT_MAX_CONCURRENT at a time). Pass
 * { priority: true } from paths the user is waiting on (playback
 * predecode, export) so the request overtakes queued background
 * (deck-card / preview) extractions; a priority call also promotes
 * an already-queued background entry for the same asset.
 */
export async function ensureVideoFrames(
  asset,
  { priority = false, retry = false, loadTimeoutMs, frameImageTimeoutMs, embeddedAudioTimeoutMs } = {}
) {
  if (!asset || !asset.isVideo) return null;
  if (Array.isArray(asset.frames)) return asset;
  if (!(asset.mediaBlob instanceof Blob)) return null;
  const load = videoLoadOf(asset);
  if (load.result) return adoptVideoFrames(asset);
  if (load.status === 'failed' && !load.promise && !canRetryVideo(load, retry)) return null;
  let pending = load.promise;
  if (!pending) {
    forgetGestureWait(asset);
    load.status = 'queued';
    load.progress = 0;
    const entry = {
      asset,
      priority: Boolean(priority),
      queued: true,
      resolve: null,
      // Timeout overrides (tests); undefined keeps the defaults in
      // createVideoClipAsset.
      extractOptions: { loadTimeoutMs, frameImageTimeoutMs, embeddedAudioTimeoutMs },
    };
    load.entry = entry;
    load.promise = new Promise((resolve) => {
      entry.resolve = resolve;
    });
    (entry.priority ? videoExtractQueue.priority : videoExtractQueue.background).push(entry);
    pending = load.promise;
    pumpVideoExtractQueue();
  } else if (priority) {
    // Promote a still-queued background entry; a running extraction
    // (or one already in the priority lane) needs nothing.
    const entry = load.entry;
    if (entry && entry.queued && !entry.priority) {
      const idx = videoExtractQueue.background.indexOf(entry);
      if (idx >= 0) {
        videoExtractQueue.background.splice(idx, 1);
        entry.priority = true;
        videoExtractQueue.priority.push(entry);
      }
    }
  }
  const done = await pending;
  return done ? adoptVideoFrames(asset) : null;
}

// タップ待ちになった動画は、次のタップで起こした <video> を使って読み直す
setGestureRetryHandler((asset) => {
  void ensureVideoFrames(asset, { priority: true, retry: 'user' });
});
