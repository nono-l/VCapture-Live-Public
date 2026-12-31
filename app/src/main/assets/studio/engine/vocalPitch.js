/**
 * v6.18.45: 歌みたMIXの音階分析（ピッチ補正をAIに任せるための数値を作る）
 *
 * - yinTrack(): テイク音声の一部から基本周波数（f0）を YIN 法で推定（12kHzに間引いて計算・20msごと）
 * - estimateKey(): 伴奏のクロマ（12音の強さ）＋歌の音の分布から曲のキーを推定（Krumhansl のキープロファイル）
 * - analyzeVocalSections(): プロMIXの区間ごとに「主な音」「音程のズレ（セント）」「キー外の音の割合」と補正の提案を出す
 * - buildPitchAiPrompt(): 結果をAIチャットに渡す文章（修正パッチの書式つき）にする
 *
 * 補正値（pitchSemitones / pitchCents）は「現在値からの差」ではなく区間に設定する絶対値。
 * 分析は補正前の原音（テイクそのもの）で行う。
 *
 * v6.18.45:
 * - 正解メロディ（原曲ボーカルだけの音源 / メロディのMIDI）を読み込める。無いときはキーの音階で一番近い音を正解にする
 * - 「歌った音 − 正解の音」のズレが変わる所で区切り（音の変わり目・外れた所）、区間の中の細かい補正 pitchEdits を提案
 * - 曲全体の平均から大きく外れた所は「確認してほしい場面」（候補値つき）にして、確認画面で耳で選べる
 * - 時刻はすべてテイクの時刻（区間の startTime / endTime と同じ）。正解メロディ・伴奏の時刻 = テイクの時刻 + 遅延補正(latencyMs)
 */
import React, { useState, useMemo, useEffect, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { extractAndPitchShiftSegment, buildSectionCentsCurve } from './vocalMix.js?ver=8.4.2';

const html = htm.bind(React.createElement);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_NAMES_JA = ['ド', 'ド#', 'レ', 'レ#', 'ミ', 'ファ', 'ファ#', 'ソ', 'ソ#', 'ラ', 'ラ#', 'シ'];
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

const TARGET_SR = 12000;

export function midiToName(midi) {
  const m = Math.round(midi);
  const pc = ((m % 12) + 12) % 12;
  return `${NOTE_NAMES[pc]}${Math.floor(m / 12) - 1}`;
}

/** 区間の音声を 12kHz・モノラルに間引く（区間端は少し余白を取る） */
function getMonoDecimated(buffer, startSec, endSec) {
  const sr = buffer.sampleRate || 48000;
  const factor = Math.max(1, Math.round(sr / TARGET_SR));
  const outSr = sr / factor;
  const s = Math.max(0, Math.floor(startSec * sr));
  const e = Math.min(buffer.length, Math.ceil(endSec * sr));
  const n = Math.max(0, Math.floor((e - s) / factor));
  const out = new Float32Array(n);
  const chs = Math.min(2, buffer.numberOfChannels || 1);
  const data = [];
  for (let c = 0; c < chs; c++) data.push(buffer.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let acc = 0;
    const base = s + i * factor;
    for (let k = 0; k < factor; k++) {
      for (let c = 0; c < chs; c++) acc += data[c][base + k] || 0;
    }
    out[i] = acc / (factor * chs);
  }
  return { data: out, sr: outSr };
}

/**
 * YIN で f0 を推定。返り値: [{ t, f0, conf, rms }]（f0=0 は無声）
 */
export function yinTrack(buffer, startSec, endSec, { hopSec = 0.02, winSec = 0.032, fmin = 70, fmax = 1000, threshold = 0.15 } = {}) {
  if (!buffer) return [];
  const { data, sr } = getMonoDecimated(buffer, startSec, endSec);
  const W = Math.max(64, Math.round(winSec * sr));
  const hop = Math.max(1, Math.round(hopSec * sr));
  const maxLag = Math.min(W - 1, Math.floor(sr / fmin));
  const minLag = Math.max(2, Math.floor(sr / fmax));
  const d = new Float32Array(maxLag + 1);
  const frames = [];
  for (let pos = 0; pos + W + maxLag < data.length; pos += hop) {
    let energy = 0;
    for (let i = 0; i < W; i++) energy += data[pos + i] * data[pos + i];
    const rms = Math.sqrt(energy / W);
    d[0] = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const diff = data[pos + i] - data[pos + i + tau];
        sum += diff * diff;
      }
      d[tau] = sum;
    }
    // 累積平均で正規化
    let running = 0;
    let best = -1;
    let bestVal = 1;
    for (let tau = 1; tau <= maxLag; tau++) {
      running += d[tau];
      const v = running > 0 ? (d[tau] * tau) / running : 1;
      d[tau] = v;
    }
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (d[tau] < threshold) {
        while (tau + 1 <= maxLag && d[tau + 1] < d[tau]) tau++;
        best = tau;
        bestVal = d[tau];
        break;
      }
    }
    if (best < 0) {
      // しきい値未満が無ければ最小値（信頼度は低い）
      for (let tau = minLag; tau <= maxLag; tau++) {
        if (d[tau] < bestVal) {
          bestVal = d[tau];
          best = tau;
        }
      }
    }
    let f0 = 0;
    if (best > 0 && best < maxLag) {
      const a = d[best - 1];
      const b = d[best];
      const c = d[best + 1];
      const den = a - 2 * b + c;
      const shift = Math.abs(den) > 1e-12 ? (0.5 * (a - c)) / den : 0;
      f0 = sr / (best + Math.max(-1, Math.min(1, shift)));
    }
    frames.push({ t: startSec + (pos + W / 2) / sr, f0, conf: 1 - bestVal, rms });
  }
  return frames;
}

function median(arr) {
  if (!arr.length) return 0;
  const a = arr.slice().sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** 実数FFT（長さは2のべき）。返り値は振幅スペクトル（0..N/2） */
function magnitudeSpectrum(frame) {
  const n = frame.length;
  const re = Float32Array.from(frame);
  const im = new Float32Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  const mag = new Float32Array(n / 2 + 1);
  for (let i = 0; i <= n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

/** 伴奏のクロマ（12音の強さ）。最大90フレームを曲全体から均等に取る */
export function backingChroma(buffer) {
  const chroma = new Float64Array(12);
  if (!buffer) return chroma;
  const { data, sr } = getMonoDecimated(buffer, 0, buffer.duration);
  const N = 4096;
  if (data.length < N) return chroma;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const count = Math.min(90, Math.floor(data.length / N));
  const step = Math.floor((data.length - N) / Math.max(1, count - 1));
  const frame = new Float32Array(N);
  for (let f = 0; f < count; f++) {
    const pos = f * step;
    for (let i = 0; i < N; i++) frame[i] = data[pos + i] * win[i];
    const mag = magnitudeSpectrum(frame);
    for (let k = 1; k < mag.length; k++) {
      const hz = (k * sr) / N;
      if (hz < 80 || hz > 2000) continue;
      const midi = 69 + 12 * Math.log2(hz / 440);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      chroma[pc] += mag[k];
    }
  }
  return chroma;
}

function correlate(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / 12;
  const mb = b.reduce((s, v) => s + v, 0) / 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** キー推定。chroma は12要素（伴奏と歌を合算してよい）。返り値: { tonic, mode, name, nameJa, scale:[pc...], score, runnerUp } */
export function estimateKey(chroma) {
  const sum = chroma.reduce((s, v) => s + v, 0);
  if (!(sum > 0)) return null;
  const norm = Array.from(chroma, (v) => v / sum);
  const results = [];
  for (let t = 0; t < 12; t++) {
    const rot = (p) => Array.from({ length: 12 }, (_, i) => p[(i - t + 12) % 12]);
    results.push({ tonic: t, mode: 'major', score: correlate(norm, rot(MAJOR_PROFILE)) });
    results.push({ tonic: t, mode: 'minor', score: correlate(norm, rot(MINOR_PROFILE)) });
  }
  results.sort((a, b) => b.score - a.score);
  const best = results[0];
  const steps = best.mode === 'major' ? MAJOR_STEPS : MINOR_STEPS;
  const label = (r) =>
    `${NOTE_NAMES[r.tonic]} ${r.mode === 'major' ? 'major' : 'minor'}`;
  const labelJa = (r) => `${NOTE_NAMES_JA[r.tonic]}${r.mode === 'major' ? 'メジャー' : 'マイナー'}`;
  return {
    tonic: best.tonic,
    mode: best.mode,
    name: label(best),
    nameJa: labelJa(best),
    scale: steps.map((s) => (s + best.tonic) % 12),
    score: Number(best.score.toFixed(3)),
    runnerUp: results[1] ? `${label(results[1])} (${results[1].score.toFixed(2)})` : '',
  };
}

// ---------------------------------------------------------------------------
// v6.18.45: 正解メロディ（原曲ボーカルだけの音源 / メロディのMIDI）
// ---------------------------------------------------------------------------

let REFERENCE_CACHE = null; // { kind: 'audio'|'midi', name, notes:[{t0,t1,midi}], offsetMs }

export function getPitchReference() {
  return REFERENCE_CACHE;
}
export function setPitchReference(ref) {
  REFERENCE_CACHE = ref || null;
}

/** f0 の列から音符の列を作る（同じ音が続く所をまとめる） */
export function notesFromFrames(frames, { minDur = 0.08 } = {}) {
  if (!frames || frames.length === 0) return [];
  const hop = frames.length > 1 ? frames[1].t - frames[0].t : 0.02;
  const maxRms = frames.reduce((m, f) => Math.max(m, f.rms), 0);
  const raw = frames.map((f) =>
    f.f0 > 0 && f.conf >= 0.75 && f.rms >= maxRms * 0.08 ? Math.round(69 + 12 * Math.log2(f.f0 / 440)) : null
  );
  // 5点の中央値で1フレームだけの飛びを消す
  const sm = raw.map((v, i) => {
    if (v === null) return null;
    const w = [];
    for (let k = i - 2; k <= i + 2; k++) if (raw[k] !== null && raw[k] !== undefined) w.push(raw[k]);
    return Math.round(median(w));
  });
  const notes = [];
  let cur = null;
  sm.forEach((m, i) => {
    const t = frames[i].t;
    if (m !== null && cur && cur.midi === m && t - cur.last <= hop * 3.1) {
      cur.last = t;
      return;
    }
    if (cur) notes.push(cur);
    cur = m === null ? null : { midi: m, first: t, last: t };
  });
  if (cur) notes.push(cur);
  return notes
    .map((n) => ({ t0: Number((n.first - hop / 2).toFixed(3)), t1: Number((n.last + hop / 2).toFixed(3)), midi: n.midi }))
    .filter((n) => n.t1 - n.t0 >= minDur);
}

/** 原曲ボーカルだけの音源から正解メロディを作る */
export function referenceFromAudioBuffer(buffer, name = '') {
  const frames = yinTrack(buffer, 0, buffer.duration, { hopSec: 0.02 });
  return { kind: 'audio', name, notes: notesFromFrames(frames), offsetMs: 0 };
}

/** 標準MIDIファイルを読み、メロディ（一番音の多いトラックの、いちばん高い音の流れ）を取り出す */
export function parseMidiMelody(arrayBuffer) {
  const v = new DataView(arrayBuffer);
  let p = 0;
  const str = (n) => {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(p + i));
    p += n;
    return s;
  };
  const u32 = () => {
    const x = v.getUint32(p);
    p += 4;
    return x;
  };
  const u16 = () => {
    const x = v.getUint16(p);
    p += 2;
    return x;
  };
  if (str(4) !== 'MThd') throw new Error('MIDIファイルではありません');
  const hlen = u32();
  u16(); // format
  const ntrk = u16();
  const div = u16();
  p = 8 + hlen;
  if (div & 0x8000) throw new Error('SMPTE形式のMIDIには対応していません');
  const tempos = [{ tick: 0, uspq: 500000 }];
  const tracks = [];
  for (let tr = 0; tr < ntrk && p + 8 <= v.byteLength; tr++) {
    const id = str(4);
    const len = u32();
    const end = p + len;
    if (id !== 'MTrk') {
      p = end;
      continue;
    }
    let tick = 0;
    let status = 0;
    const on = new Map();
    const notes = [];
    const vlq = () => {
      let x = 0;
      for (let k = 0; k < 4; k++) {
        const b = v.getUint8(p++);
        x = (x << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      return x;
    };
    while (p < end) {
      tick += vlq();
      let b = v.getUint8(p);
      if (b & 0x80) {
        status = b;
        p++;
      } else b = status;
      const type = status & 0xf0;
      const ch = status & 0x0f;
      if (status === 0xff) {
        const mt = v.getUint8(p++);
        const ml = vlq();
        if (mt === 0x51 && ml === 3) {
          tempos.push({ tick, uspq: (v.getUint8(p) << 16) | (v.getUint8(p + 1) << 8) | v.getUint8(p + 2) });
        }
        p += ml;
      } else if (status === 0xf0 || status === 0xf7) {
        p += vlq();
      } else if (type === 0x90 || type === 0x80) {
        const note = v.getUint8(p++);
        const vel = v.getUint8(p++);
        const k = `${ch}:${note}`;
        if (type === 0x90 && vel > 0) {
          on.set(k, tick);
        } else if (on.has(k)) {
          if (ch !== 9) notes.push({ s: on.get(k), e: tick, midi: note });
          on.delete(k);
        }
      } else if (type === 0xc0 || type === 0xd0) {
        p += 1;
      } else {
        p += 2;
      }
    }
    p = end;
    tracks.push(notes);
  }
  tempos.sort((a, b) => a.tick - b.tick);
  const tickToSec = (tick) => {
    let sec = 0;
    for (let i = 0; i < tempos.length; i++) {
      const t0 = tempos[i].tick;
      const t1 = i + 1 < tempos.length ? tempos[i + 1].tick : Infinity;
      if (tick <= t0) break;
      sec += ((Math.min(tick, t1) - t0) * tempos[i].uspq) / 1e6 / div;
    }
    return sec;
  };
  const best = tracks.slice().sort((a, b) => b.length - a.length)[0] || [];
  if (best.length === 0) throw new Error('MIDIに音符が見つかりません');
  // いちばん高い音の流れ（和音は上の音だけ・重なりは次の音の頭で切る）
  const sorted = best.slice().sort((a, b) => a.s - b.s || b.midi - a.midi);
  const mono = [];
  sorted.forEach((n) => {
    const last = mono[mono.length - 1];
    if (last && last.s === n.s) return;
    if (last && last.e > n.s) last.e = n.s;
    mono.push({ ...n });
  });
  const notes = mono
    .map((n) => ({ t0: Number(tickToSec(n.s).toFixed(3)), t1: Number(tickToSec(n.e).toFixed(3)), midi: n.midi }))
    .filter((n) => n.t1 - n.t0 >= 0.03);
  return { kind: 'midi', notes, offsetMs: 0 };
}

function refNoteAt(ref, songT) {
  if (!ref?.notes?.length) return null;
  const t = songT - (Number(ref.offsetMs) || 0) / 1000;
  const ns = ref.notes;
  let lo = 0;
  let hi = ns.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ns[mid].t0 <= t + 0.03) lo = mid;
    else hi = mid - 1;
  }
  const n = ns[lo];
  return n && n.t0 <= t + 0.03 && n.t1 >= t - 0.03 ? n : null;
}

function nearestInKey(m, key) {
  const r = Math.round(m);
  if (!key) return r;
  const set = new Set(key.scale);
  let best = r;
  let bestD = Infinity;
  for (const c of [r, r - 1, r + 1, r - 2, r + 2]) {
    if (!set.has(((c % 12) + 12) % 12)) continue;
    const d = Math.abs(m - c);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// 区間ごとの分析
// ---------------------------------------------------------------------------

/**
 * @returns {{ key, sections, reviews, songMedianCents, reference, generatedAt }}
 */
export function analyzeVocalSections({ sections = [], takes = [], backingBuffer = null, latencyMs = 0, reference = null }) {
  const takeById = new Map(takes.map((t) => [t.id, t]));
  const latSec = (Number(latencyMs) || 0) / 1000;
  const perSection = [];
  const vocalChroma = new Float64Array(12);

  sections.forEach((sec) => {
    const take = takeById.get(sec.selectedTakeId);
    const buf = take?.rawAudioBuffer || take?.audioBuffer;
    if (!buf) {
      perSection.push({ id: sec.id, label: sec.label, error: 'テイクが見つかりません' });
      return;
    }
    const s = Math.max(0, Number(sec.startTime) || 0);
    const e = Math.min(buf.duration, Number(sec.endTime) || 0);
    const frames = e - s > 0.1 ? yinTrack(buf, s, e) : [];
    const maxRms = frames.reduce((m, f) => Math.max(m, f.rms), 0);
    const voiced = frames
      .filter((f) => f.f0 > 0 && f.conf >= 0.8 && f.rms >= maxRms * 0.12)
      .map((f) => ({ t: f.t, m: 69 + 12 * Math.log2(f.f0 / 440) }));
    voiced.forEach((f) => {
      vocalChroma[((Math.round(f.m) % 12) + 12) % 12] += 1;
    });
    perSection.push({
      sec,
      id: sec.id,
      label: sec.label,
      startTime: sec.startTime,
      endTime: sec.endTime,
      takeName: take?.name || '',
      frames: frames.length,
      voicedRatio: frames.length ? voiced.length / frames.length : 0,
      voiced,
      midis: voiced.map((f) => f.m),
      current: { pitchSemitones: Number(sec.pitchSemitones) || 0, pitchCents: Number(sec.pitchCents) || 0 },
    });
  });

  const bChroma = backingChroma(backingBuffer);
  const bSum = bChroma.reduce((a, b) => a + b, 0) || 1;
  const vSum = vocalChroma.reduce((a, b) => a + b, 0) || 1;
  const combined = Array.from({ length: 12 }, (_, i) => bChroma[i] / bSum + 0.6 * (vocalChroma[i] / vSum));
  const key = estimateKey(combined);
  const scaleSet = new Set(key?.scale || []);
  const hasRef = Boolean(reference?.notes?.length);

  // 各フレームの「正解の音」とズレ（セント）
  perSection.forEach((p) => {
    if (!p.voiced) return;
    p.voiced.forEach((f) => {
      const rn = hasRef ? refNoteAt(reference, f.t + latSec) : null;
      if (rn) {
        f.tgt = rn.midi + 12 * Math.round((f.m - rn.midi) / 12);
        f.src = 'ref';
      } else {
        f.tgt = nearestInKey(f.m, key);
        f.src = 'key';
      }
      f.dev = (f.m - f.tgt) * 100;
    });
  });
  const songMedianCents = median(perSection.flatMap((p) => (p.voiced || []).map((f) => f.dev)));

  const allReviews = [];
  const sectionsOut = perSection.map((p, secIdx) => {
    if (p.error || !p.midis || p.midis.length < 8) {
      return {
        id: p.id,
        label: p.label,
        startTime: p.startTime,
        endTime: p.endTime,
        note: p.error || '声がほとんど検出できません（無音・息・ノイズ）',
        suggestion: null,
        events: [],
        edits: [],
        reviews: [],
      };
    }
    const refFrames = p.voiced.filter((f) => f.src === 'ref');
    const refCoverage = p.voiced.length ? refFrames.length / p.voiced.length : 0;
    const pcs = p.midis.map((m) => ((Math.round(m) % 12) + 12) % 12);
    const outOfKey = key ? pcs.filter((pc) => !scaleSet.has(pc)).length / pcs.length : 0;

    // 区間全体の補正（suggestion）
    let sugSemi = 0;
    let sugCents = 0;
    let tuningCents;
    if (refCoverage >= 0.5) {
      // 正解メロディがある：正解との差の中央値をそのまま打ち消す（半音単位のずれも含む）
      tuningCents = median(refFrames.map((f) => f.dev));
      sugSemi = Math.abs(tuningCents) >= 70 ? -Math.round(tuningCents / 100) : 0;
      const rest = tuningCents + sugSemi * 100;
      sugCents = Math.abs(rest) >= 8 ? Math.max(-50, Math.min(50, -Math.round(rest))) : 0;
    } else {
      // 正解が無い：平均律からのズレ＋キー外が多い時の半音候補（v6.18.44 と同じ）
      const devs = p.midis.map((m) => (m - Math.round(m)) * 100);
      tuningCents = median(devs);
      let bestShift = 0;
      if (key) {
        const inKeyFor = (sft) => pcs.filter((pc) => scaleSet.has((pc + sft + 12) % 12)).length / pcs.length;
        const base0 = inKeyFor(0);
        let bestIn = base0;
        for (const sft of [-1, 1, -2, 2]) {
          const vv = inKeyFor(sft);
          if (vv >= base0 + 0.25 && vv > bestIn) {
            bestIn = vv;
            bestShift = sft;
          }
        }
      }
      sugCents = Math.abs(tuningCents) >= 8 ? Math.max(-50, Math.min(50, -Math.round(tuningCents))) : 0;
      sugSemi = outOfKey >= 0.45 && bestShift !== 0 ? bestShift : 0;
    }
    const secShift = sugSemi * 100 + sugCents;

    // 音のまとまり（イベント）に分ける：時間が空いた・正解の音が変わった・ズレ方が急に変わった所で区切る
    const events = [];
    let cur = null;
    const closeEv = () => {
      if (!cur) return;
      const dev = median(cur.devs);
      const t0 = cur.t0 - 0.01;
      const t1 = cur.t1 + 0.01;
      if (t1 - t0 >= 0.08) {
        events.push({
          t0: Number(t0.toFixed(3)),
          t1: Number(t1.toFixed(3)),
          tgt: cur.tgt,
          src: cur.src,
          sung: median(cur.ms),
          dev: Math.round(dev),
        });
      }
      cur = null;
    };
    p.voiced.forEach((f) => {
      const jump = cur && cur.devs.length >= 3 && Math.abs(f.dev - median(cur.devs)) > 40;
      if (!cur || f.t - cur.t1 > 0.07 || f.tgt !== cur.tgt || jump) {
        closeEv();
        cur = { t0: f.t, t1: f.t, tgt: f.tgt, src: f.src, devs: [], ms: [] };
      }
      cur.t1 = f.t;
      cur.devs.push(f.dev);
      cur.ms.push(f.m);
    });
    closeEv();

    // 区間の中の細かい補正（区間全体の補正をかけた後に残るズレを打ち消す）
    const reviews = [];
    const rawEdits = [];
    events.forEach((ev, k) => {
      const residual = ev.dev + secShift; // 区間補正後に残るズレ
      const dur = ev.t1 - ev.t0;
      const fromSong = ev.dev - songMedianCents;
      if (Math.abs(fromSong) >= 45 && dur >= 0.15) {
        const full = -Math.round(residual);
        const half = Math.round(full / 2);
        const cands = Array.from(new Set([0, half, full]));
        const rv = {
          id: `rv-${secIdx + 1}-${k + 1}`,
          sectionId: p.id,
          startTime: ev.t0,
          endTime: ev.t1,
          reason: `曲全体の平均より${fromSong > 0 ? '+' : ''}${Math.round(fromSong)}c ${fromSong > 0 ? '高い' : '低い'}（歌 ${midiToName(ev.sung)} / 正解 ${midiToName(ev.tgt)}${ev.src === 'ref' ? '' : '・キーから推定'}）`,
          candidates: cands,
          source: 'app',
          score: Math.abs(fromSong) * dur,
        };
        reviews.push(rv);
        return;
      }
      if (Math.abs(residual) >= 25 && dur >= 0.12) {
        rawEdits.push({ t0: ev.t0, t1: ev.t1, cents: -Math.round(residual) });
      }
    });
    // 近くて補正量が似ているものはまとめる
    const edits = [];
    rawEdits.forEach((e) => {
      const last = edits[edits.length - 1];
      if (last && e.t0 - last.endTime < 0.1 && Math.abs(e.cents - last.cents) <= 15) {
        last.endTime = e.t1;
        last.cents = Math.round((last.cents + e.cents) / 2);
      } else {
        edits.push({ id: `pe-${secIdx + 1}-${edits.length + 1}`, startTime: e.t0, endTime: e.t1, cents: e.cents, rampMs: 40 });
      }
    });
    allReviews.push(...reviews);

    const hist = new Map();
    p.midis.forEach((m) => {
      const r = Math.round(m);
      hist.set(r, (hist.get(r) || 0) + 1);
    });
    const topNotes = Array.from(hist.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([m, c]) => `${midiToName(m)}(${Math.round((c / p.midis.length) * 100)}%)`);
    const spread = median(p.voiced.map((f) => Math.abs(f.dev - median(p.voiced.map((g) => g.dev)))));
    return {
      id: p.id,
      label: p.label,
      startTime: p.startTime,
      endTime: p.endTime,
      takeName: p.takeName,
      voicedRatio: Number(p.voicedRatio.toFixed(2)),
      refCoverage: Number(refCoverage.toFixed(2)),
      medianNote: midiToName(median(p.midis)),
      topNotes,
      tuningCents: Math.round(tuningCents),
      spreadCents: Math.round(spread),
      outOfKeyRatio: Number(outOfKey.toFixed(2)),
      current: p.current,
      currentEdits: Array.isArray(p.sec?.pitchEdits) ? p.sec.pitchEdits : [],
      suggestion: { pitchSemitones: sugSemi, pitchCents: sugCents },
      events: events.map((ev) => ({ ...ev, residual: Math.round(ev.dev + secShift) })),
      edits: edits.slice(0, 60),
      reviews,
    };
  });

  allReviews.sort((a, b) => b.score - a.score);
  return {
    key,
    sections: sectionsOut,
    reviews: allReviews.slice(0, 30).sort((a, b) => a.startTime - b.startTime),
    songMedianCents: Math.round(songMedianCents),
    reference: hasRef ? { kind: reference.kind, name: reference.name || '', offsetMs: reference.offsetMs || 0 } : null,
    generatedAt: new Date().toISOString(),
  };
}

const fmtC = (c) => `${c > 0 ? '+' : ''}${Math.round(c)}c`;

export function buildPitchAiPrompt(result, { audioName = '', audioDuration = 0, decisions = [], sections = null } = {}) {
  if (!result) return '';
  const k = result.key;
  // 分析した後に変えた補正（確認画面・AIの返事・スライダー）を反映した「いまの値」で書く
  if (Array.isArray(sections)) {
    const live = new Map(sections.map((s) => [s.id, s]));
    result = {
      ...result,
      sections: result.sections.map((s) => {
        const l = live.get(s.id);
        if (!l) return s;
        return {
          ...s,
          current: { pitchSemitones: Number(l.pitchSemitones) || 0, pitchCents: Number(l.pitchCents) || 0 },
          currentEdits: Array.isArray(l.pitchEdits) ? l.pitchEdits : [],
        };
      }),
    };
  }
  const rows = result.sections
    .map((s) => {
      if (!s.suggestion) return `| ${s.id} | ${s.label} | — | — | — | — | — | — | ${s.note || ''} |`;
      return `| ${s.id} | ${s.label} ${Number(s.startTime).toFixed(2)}〜${Number(s.endTime).toFixed(2)}s | ${Math.round(s.voicedRatio * 100)}% | ${Math.round((s.refCoverage || 0) * 100)}% | ${s.topNotes.join(' ')} | ${fmtC(s.tuningCents)}（ばらつき${s.spreadCents}c） | ${Math.round(s.outOfKeyRatio * 100)}% | ${s.current.pitchSemitones}半音 ${s.current.pitchCents}c | ${s.suggestion.pitchSemitones}半音 ${s.suggestion.pitchCents}c |`;
    })
    .join('\n');
  const evLines = [];
  result.sections.forEach((s) => {
    (s.events || []).forEach((ev) => {
      if (Math.abs(ev.residual) < 25) return;
      evLines.push(
        `- ${s.id} ${ev.t0.toFixed(2)}〜${ev.t1.toFixed(2)}s：歌 ${midiToName(ev.sung)} ${fmtC(ev.dev)}（正解 ${midiToName(ev.tgt)}${ev.src === 'ref' ? '' : '・キーから推定'}）→ 区間補正の後に残るズレ ${fmtC(ev.residual)}`
      );
    });
  });
  const curEditLines = [];
  result.sections.forEach((s) => {
    (s.currentEdits || []).forEach((e) => {
      curEditLines.push(`- ${s.id} ${e.id}：${Number(e.startTime).toFixed(2)}〜${Number(e.endTime).toFixed(2)}s ${fmtC(e.cents)}${e.note ? `（${e.note}）` : ''}`);
    });
  });
  const decLines = (decisions || []).map(
    (d) => `- ${d.id}（${Number(d.startTime).toFixed(2)}〜${Number(d.endTime).toFixed(2)}s）：ユーザーが ${fmtC(d.cents)} を選んだ${d.reason ? `／${d.reason}` : ''}`
  );
  const refLine = result.reference
    ? `正解メロディ：${result.reference.kind === 'midi' ? 'メロディのMIDI' : '原曲ボーカルだけの音源'}「${result.reference.name}」（ずれ補正 ${result.reference.offsetMs}ms）`
    : '正解メロディ：なし（キーの音階で一番近い音を正解として計算。半音外れた所は正解を取り違えている可能性があります）';
  return `# 歌みたMIX：ボーカルのピッチ補正をお願いします（VERMILION STUDIO プロMIX）

曲「${audioName}」（${Number(audioDuration).toFixed(3)}秒）の録音ボーカルを、アプリが音程分析しました。
補正値を決めて、下の書式の修正JSONだけを返してください。

## 推定キー・正解メロディ
- キー：${k ? `${k.nameJa}（${k.name}）／確からしさ ${k.score}／次点 ${k.runnerUp}` : '推定できませんでした'}
- ${refLine}
- 曲全体の平均ズレ（正解との差の中央値）：${fmtC(result.songMedianCents || 0)}

## 区間ごとの分析（補正前の原音で測定）
- 有声率：声として音程が取れた割合／正解率：そのうち正解メロディと照合できた割合
- 平均ズレ：正解の音（正解メロディが無い区間は平均律）から何セント高い(+)／低い(−)か
- 提案：区間全体にかける補正のアプリ案

| 区間ID | 区間 | 有声率 | 正解率 | 主な音 | 平均ズレ | キー外 | 現在の補正 | アプリの提案 |
|---|---|---|---|---|---|---|---|---|
${rows}

## 区間の中でズレ方が変わる所（音の変わり目・外れた所。アプリの提案どおり区間補正した後に残るズレ）
${evLines.slice(0, 80).join('\n') || '- なし'}
${evLines.length > 80 ? `- ほか ${evLines.length - 80}か所（ズレの小さいもの）` : ''}

## いま入っている細かい補正（pitchEdits）
${curEditLines.join('\n') || '- なし'}

## ユーザーが確認画面で選んだ値
${decLines.join('\n') || '- なし'}

## 決めるときの目安
- 区間全体の補正（pitchSemitones / pitchCents）で区間の平均を合わせ、残るズレを pitchEdits（区間の中の一部だけにかける補正）で直します。
- pitchEdits の cents は区間全体の補正に「足される」値です。補正は rampMs かけてなだらかに切り替わります（既定40ms。プチッと音がしたら長くする）。
- ±25セント未満の小さなズレは直さなくて構いません。ビブラート・しゃくり・フォールなど歌い方の揺れも直さないでください。
- 判断に迷う所（わざと外した節回しかもしれない・正解の取り違えかもしれない）は直さずに vocalReview に入れてください。ユーザーが候補を聞き比べて選びます。
- ユーザーが確認画面で選んだ値（note が「確認画面で選択」の pitchEdits）は、pitchEdits に書かなくても自動で残ります。変えたいときだけ同じ id で書いてください。

## 返してほしい修正JSON（この形だけ）
時刻はすべて秒。区間の pitchEdits は配列ごと置き換わります（残したいものも書く・[] で全部消す）。変更しない区間は書かなくて構いません。
\`\`\`json
{
  "format": "vermilion-studio-patch",
  "audio": { "name": ${JSON.stringify(audioName)}, "duration": ${Number(Number(audioDuration).toFixed(3))} },
  "aiComment": "ピッチ補正の方針を一言で",
  "vocalSections": [
    { "id": "区間ID", "pitchSemitones": 0, "pitchCents": -12,
      "pitchEdits": [ { "id": "pe-1", "start": 12.30, "end": 12.85, "cents": -35, "rampMs": 40, "note": "サビ頭が高い" } ] }
  ],
  "vocalReview": [
    { "id": "rv-1", "sectionId": "区間ID", "start": 42.30, "end": 44.10, "reason": "わざとかもしれないので聞いて決めてほしい", "candidates": [0, -30, -60] }
  ]
}
\`\`\`
使えるキー（vocalSections）：id（必須）, pitchSemitones（-12〜12の整数）, pitchCents（-100〜100）, gainDb（-12〜12）, offsetMs（-150〜150）, muted, pitchEdits（cents -1200〜1200, rampMs 5〜300）
vocalReview：確認してほしい場面と、聞き比べる候補（区間全体の補正に足すセント）。不要なら省略。
`;
}

// ---------------------------------------------------------------------------
// v6.18.45: 確認画面（ピアノロール＋候補の聞き比べ）
// ---------------------------------------------------------------------------

function findSectionFor(item, sections) {
  if (!item) return null;
  const mid = (item.startTime + item.endTime) / 2;
  return (
    sections.find((s) => s.id === item.sectionId) ||
    sections.find((s) => mid >= s.startTime && mid < s.endTime) ||
    null
  );
}

/** ピアノロールを canvas に描く（確認画面・確認用動画で共通に使う） */
export function drawPitchRoll(ctx, w, h, { ws, we, frames = [], curve = null, baseCents = 0, key = null, reference = null, latencySec = 0, range = null, playhead = null, title = '' }) {
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);
  const ms = frames.filter((f) => f.m !== null).map((f) => f.m);
  const refNotes = (reference?.notes || []).filter((n) => {
    const off = (Number(reference.offsetMs) || 0) / 1000 + latencySec;
    return n.t1 - off > ws && n.t0 - off < we;
  });
  const all = ms.concat(refNotes.map((n) => n.midi));
  let lo = all.length ? Math.floor(Math.min(...all)) - 2 : 55;
  let hi = all.length ? Math.ceil(Math.max(...all)) + 2 : 72;
  if (hi - lo < 12) {
    const c = (hi + lo) / 2;
    lo = Math.floor(c - 6);
    hi = Math.ceil(c + 6);
  }
  const padL = 34;
  const padT = title ? 18 : 4;
  const plotW = w - padL - 4;
  const plotH = h - padT - 14;
  const x = (t) => padL + ((t - ws) / Math.max(0.01, we - ws)) * plotW;
  const y = (m) => padT + (1 - (m - lo + 0.5) / (hi - lo + 1)) * plotH;
  const rowH = plotH / (hi - lo + 1);
  const scale = new Set(key?.scale || []);
  for (let m = lo; m <= hi; m++) {
    const pc = ((m % 12) + 12) % 12;
    ctx.fillStyle = scale.has(pc) ? (key && pc === key.tonic ? '#3b2a4a' : '#1f1f27') : '#111114';
    ctx.fillRect(padL, y(m) - rowH / 2, plotW, rowH - 0.5);
    if (pc === 0 || (key && pc === key.tonic) || rowH >= 11) {
      ctx.fillStyle = key && pc === key.tonic ? '#e9d5ff' : '#71717a';
      ctx.font = `${Math.max(8, Math.min(11, rowH * 0.8))}px monospace`;
      ctx.textBaseline = 'middle';
      ctx.fillText(midiToName(m), 2, y(m));
    }
  }
  if (range) {
    ctx.fillStyle = 'rgba(217,70,239,0.14)';
    ctx.fillRect(x(range[0]), padT, x(range[1]) - x(range[0]), plotH);
    ctx.strokeStyle = 'rgba(217,70,239,0.7)';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x(range[0]), padT, x(range[1]) - x(range[0]), plotH);
    ctx.setLineDash([]);
  }
  // 正解メロディ
  const off = (Number(reference?.offsetMs) || 0) / 1000 + latencySec;
  ctx.fillStyle = 'rgba(251,191,36,0.55)';
  refNotes.forEach((n) => {
    const x0 = Math.max(padL, x(n.t0 - off));
    const x1 = Math.min(padL + plotW, x(n.t1 - off));
    ctx.fillRect(x0, y(n.midi) - rowH * 0.32, Math.max(1, x1 - x0), rowH * 0.64);
  });
  const line = (getM, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    let pen = false;
    let lastT = -1;
    frames.forEach((f) => {
      if (f.m === null || f.t < ws || f.t > we) {
        pen = false;
        return;
      }
      const px = x(f.t);
      const py = y(getM(f));
      if (!pen || f.t - lastT > 0.07) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      pen = true;
      lastT = f.t;
    });
    ctx.stroke();
  };
  line((f) => f.m, '#71717a', 1.5);
  line((f) => f.m + (curve ? curve(f.t) : baseCents) / 100, '#e879f9', 2.2);
  if (playhead !== null && playhead >= ws && playhead <= we) {
    ctx.strokeStyle = '#f4f4f5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(playhead), padT);
    ctx.lineTo(x(playhead), padT + plotH);
    ctx.stroke();
  }
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '9px monospace';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`${ws.toFixed(2)}s`, padL, h - 3);
  const endLabel = `${we.toFixed(2)}s`;
  ctx.fillText(endLabel, padL + plotW - ctx.measureText(endLabel).width, h - 3);
  if (title) {
    ctx.fillStyle = '#e4e4e7';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(title, padL, 13);
  }
}

function ReviewPlayer({ item, section, take, keyInfo, latencyMs, onAudition, onStopAudition, playingTag, onDecide }) {
  const existing = (section?.pitchEdits || []).find((e) => e.id === item.id);
  const [val, setVal] = useState(existing ? existing.cents : item.candidates[item.candidates.length - 1] ?? 0);
  const [withBgm, setWithBgm] = useState(true);
  const canvasRef = useRef(null);
  const playStartRef = useRef(0);
  const ws = Math.max(section.startTime, item.startTime - 0.8);
  const we = Math.min(section.endTime, item.endTime + 0.8);
  const buf = take?.audioBuffer || take?.rawAudioBuffer;
  const frames = useMemo(() => {
    if (!buf || we - ws < 0.1) return [];
    const fr = yinTrack(buf, ws, we);
    const maxRms = fr.reduce((m, f) => Math.max(m, f.rms), 0);
    return fr.map((f) => ({
      t: f.t,
      m: f.f0 > 0 && f.conf >= 0.75 && f.rms >= maxRms * 0.1 ? 69 + 12 * Math.log2(f.f0 / 440) : null,
    }));
  }, [buf, ws, we]);
  const override = { id: item.id, startTime: item.startTime, endTime: item.endTime, cents: val, rampMs: existing?.rampMs || 40 };
  const curve = buildSectionCentsCurve(section, override);
  const baseCents = (Number(section.pitchSemitones) || 0) * 100 + (Number(section.pitchCents) || 0);
  const tag = `REVIEW:${item.id}`;
  const playing = playingTag === tag;

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const cv = canvasRef.current;
      if (!cv) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = cv.clientWidth || 320;
      const ch = cv.clientHeight || 170;
      if (cv.width !== Math.round(cw * dpr)) cv.width = Math.round(cw * dpr);
      if (cv.height !== Math.round(ch * dpr)) cv.height = Math.round(ch * dpr);
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const span = we - ws;
      const ph = playing ? ws + (((performance.now() - playStartRef.current) / 1000) % span) : null;
      drawPitchRoll(ctx, cw, ch, {
        ws,
        we,
        frames,
        curve,
        baseCents,
        key: keyInfo,
        reference: getPitchReference(),
        latencySec: (Number(latencyMs) || 0) / 1000,
        range: [item.startTime, item.endTime],
        playhead: ph,
      });
      if (playing) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  });

  const play = () => {
    if (playing) {
      onStopAudition?.();
      return;
    }
    if (!buf) return;
    const vb = extractAndPitchShiftSegment(take.audioBuffer || buf, ws, we, {
      semitones: section.pitchSemitones || 0,
      cents: section.pitchCents || 0,
      gainDb: section.gainDb || 0,
      centsAt: curve,
    });
    playStartRef.current = performance.now() + 30 + Math.max(0, Number(latencyMs) || 0);
    onAudition?.({ vocalBuffer: vb, startSec: ws, endSec: we, offsetMs: section.offsetMs || 0, withBgm, tag });
  };
  const choose = (c) => {
    setVal(c);
    if (playing) onStopAudition?.();
  };
  const lim = Math.max(200, ...item.candidates.map((c) => Math.abs(c) + 50));

  return html`
    <div className="space-y-1.5">
      <canvas ref=${canvasRef} className="w-full h-[170px] rounded-lg border border-zinc-800 bg-zinc-950"></canvas>
      <div className="text-[10px] text-zinc-400 flex flex-wrap gap-x-3">
        <span><span className="inline-block w-3 h-0.5 bg-zinc-500 align-middle"></span> 歌った音程（補正前）</span>
        <span><span className="inline-block w-3 h-0.5 bg-fuchsia-400 align-middle"></span> 補正後</span>
        <span><span className="inline-block w-3 h-1.5 bg-amber-400/60 align-middle"></span> 正解メロディ</span>
        <span>明るい行＝キーの音</span>
      </div>
      <div className="flex flex-wrap gap-1">
        ${item.candidates.map(
          (c) => html`
            <button
              key=${`c${c}`}
              type="button"
              onClick=${() => choose(c)}
              className=${`px-2 py-1 rounded-lg text-[11px] font-mono font-bold border ${val === c ? 'bg-fuchsia-600 border-fuchsia-400 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-200'}`}
            >
              ${c === 0 ? '補正なし' : fmtC(c)}
            </button>
          `
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min=${-lim}
          max=${lim}
          step="1"
          value=${val}
          onInput=${(e) => choose(Number(e.target.value))}
          className="flex-1 accent-fuchsia-500"
        />
        <span className="w-12 text-right text-[11px] font-mono text-fuchsia-200">${fmtC(val)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick=${play}
          className=${`px-3 py-1.5 rounded-lg text-[11px] font-bold ${playing ? 'bg-rose-600 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-white'}`}
        >
          ${playing ? '■ 止める' : '▶ くり返し再生'}
        </button>
        <label className="flex items-center gap-1 text-[10px] text-zinc-300">
          <input type="checkbox" checked=${withBgm} onChange=${(e) => setWithBgm(e.target.checked)} />
          伴奏も鳴らす
        </label>
        <button
          type="button"
          onClick=${() => onDecide?.(val)}
          className="ml-auto px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-black"
        >
          この値に決める
        </button>
      </div>
      ${existing && html`<div className="text-[10px] text-amber-200">${`決定済み: ${fmtC(existing.cents)}`}</div>`}
    </div>
  `;
}

/** プロMIX「聞き比べ・採用」タブの上に出す分析パネル */
export function VocalPitchPanel({
  audioData,
  vocalTakes = [],
  vocalSections = [],
  setVocalSections,
  vocalMixConfig,
  onApplyJsonText,
  onNotice,
  vocalReview = null,
  setVocalReview,
  onAudition,
  onStopAudition,
  playingTag = '',
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [open, setOpen] = useState(false);
  const [reply, setReply] = useState('');
  const [ref, setRef] = useState(getPitchReference());
  const [refBusy, setRefBusy] = useState(false);
  const [reviewIdx, setReviewIdx] = useState(0);
  const canRun = vocalTakes.length > 0 && vocalSections.length > 0;
  const reviewItems = vocalReview?.items || [];

  useEffect(() => {
    if (vocalReview?.nonce && reviewItems.length) {
      setReviewIdx(0);
      setOpen(true);
    }
  }, [vocalReview?.nonce]);

  // ユーザーが確認画面で決めた値（pitchEdits の note に「確認画面で選択」が付いたもの）
  const decisions = useMemo(
    () =>
      vocalSections.flatMap((s) =>
        (s.pitchEdits || [])
          .filter((e) => String(e.note || '').startsWith('確認画面で選択'))
          .map((e) => ({ id: e.id, startTime: e.startTime, endTime: e.endTime, cents: e.cents, reason: e.note.replace(/^確認画面で選択（?/, '').replace(/）$/, '') }))
      ),
    [vocalSections]
  );
  const prompt = useMemo(
    () =>
      buildPitchAiPrompt(result, { audioName: audioData?.name || '', audioDuration: audioData?.duration || 0, decisions, sections: vocalSections }),
    [result, audioData?.name, audioData?.duration, decisions, vocalSections]
  );

  const run = () => {
    if (!canRun || busy) return;
    setBusy(true);
    setOpen(true);
    setTimeout(() => {
      try {
        const r = analyzeVocalSections({
          sections: vocalSections,
          takes: vocalTakes,
          backingBuffer: audioData?.audioBuffer || null,
          latencyMs: vocalMixConfig?.latencyMs || 0,
          reference: getPitchReference(),
        });
        setResult(r);
        onNotice?.({ type: 'success', text: `音階分析が完了しました（推定キー: ${r.key ? r.key.nameJa : '不明'} / ${r.sections.length}区間）` });
      } catch (e) {
        onNotice?.({ type: 'error', text: `音階分析に失敗しました: ${e?.message || e}` });
      } finally {
        setBusy(false);
      }
    }, 30);
  };

  const loadReference = async (file, kind) => {
    if (!file) return;
    setRefBusy(true);
    try {
      const ab = await file.arrayBuffer();
      let r;
      if (kind === 'midi') {
        r = { ...parseMidiMelody(ab), name: file.name };
      } else {
        const AC = window.AudioContext || window.webkitAudioContext;
        const actx = new AC();
        const decoded = await actx.decodeAudioData(ab.slice(0));
        actx.close?.();
        r = referenceFromAudioBuffer(decoded, file.name);
      }
      if (!r.notes.length) throw new Error('メロディが見つかりません');
      setPitchReference(r);
      setRef(r);
      onNotice?.({ type: 'success', text: `正解メロディを読み込みました（${r.notes.length}音）。もう一度「分析する」を押してください` });
    } catch (e) {
      onNotice?.({ type: 'error', text: `正解メロディを読み込めませんでした: ${e?.message || e}` });
    } finally {
      setRefBusy(false);
    }
  };
  const setRefOffset = (ms) => {
    if (!ref) return;
    const r = { ...ref, offsetMs: ms };
    setPitchReference(r);
    setRef(r);
  };

  const applySuggestions = () => {
    if (!result) return;
    const sug = new Map(result.sections.filter((s) => s.suggestion).map((s) => [s.id, s]));
    setVocalSections?.((prev) =>
      prev.map((s) => {
        const r = sug.get(s.id);
        if (!r) return s;
        // 確認画面で決めた値は残し、アプリの細かい補正を入れ直す
        const kept = (s.pitchEdits || []).filter((e) => String(e.note || '').startsWith('確認画面で選択'));
        const keptIds = new Set(kept.map((e) => e.id));
        return {
          ...s,
          pitchSemitones: r.suggestion.pitchSemitones,
          pitchCents: r.suggestion.pitchCents,
          pitchEdits: kept.concat(r.edits.filter((e) => !keptIds.has(e.id))).sort((a, b) => a.startTime - b.startTime),
        };
      })
    );
    const nEdits = result.sections.reduce((a, s) => a + (s.edits?.length || 0), 0);
    onNotice?.({ type: 'success', text: `アプリの提案値を${sug.size}区間に反映しました（細かい補正 ${nEdits}か所）。聞き比べて確認してください` });
  };

  const showAppReviews = () => {
    if (!result?.reviews?.length) return;
    setVocalReview?.((prev) => ({ items: result.reviews, nonce: (prev?.nonce || 0) + 1 }));
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      onNotice?.({ type: 'success', text: 'AIに渡す文章をコピーしました。AIチャットに貼って送ってください' });
    } catch (_) {
      onNotice?.({ type: 'error', text: 'コピーできませんでした。下の欄から手動でコピーしてください' });
    }
  };

  const curItem = reviewItems[Math.min(reviewIdx, reviewItems.length - 1)] || null;
  const curSection = findSectionFor(curItem, vocalSections);
  const curTake = curSection ? vocalTakes.find((t) => t.id === curSection.selectedTakeId) || vocalTakes[0] : null;
  const decide = (cents) => {
    if (!curItem || !curSection) return;
    const st = Math.max(curSection.startTime, curItem.startTime);
    const en = Math.min(curSection.endTime, curItem.endTime);
    setVocalSections?.((prev) =>
      prev.map((s) => {
        if (s.id !== curSection.id) return s;
        const old = (s.pitchEdits || []).find((e) => e.id === curItem.id);
        const others = (s.pitchEdits || []).filter((e) => e.id !== curItem.id);
        const item = {
          id: curItem.id,
          startTime: Number(st.toFixed(3)),
          endTime: Number(en.toFixed(3)),
          cents: Math.round(cents),
          rampMs: old?.rampMs || 40,
          note: `確認画面で選択（${curItem.reason || ''}）`,
        };
        return { ...s, pitchEdits: others.concat(item).sort((a, b) => a.startTime - b.startTime) };
      })
    );
    onNotice?.({ type: 'success', text: `${curItem.id} を ${fmtC(cents)} に決めました` });
    if (reviewIdx < reviewItems.length - 1) setReviewIdx(reviewIdx + 1);
  };

  const totalEdits = vocalSections.reduce((a, s) => a + (s.pitchEdits?.length || 0), 0);

  return html`
    <div className="p-2.5 rounded-xl bg-zinc-950 border border-fuchsia-700/50 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] font-bold text-fuchsia-200">🎼 音階分析（ピッチ補正をAIに任せる）</div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick=${run}
            disabled=${!canRun || busy}
            className="px-2.5 py-1 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 text-white text-[11px] font-bold"
          >
            ${busy ? '分析中…' : result ? '再分析' : '分析する'}
          </button>
          ${(result || reviewItems.length > 0) && html`
            <button
              type="button"
              onClick=${() => setOpen((v) => !v)}
              className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px]"
            >
              ${open ? '閉じる' : '結果を見る'}
            </button>
          `}
        </div>
      </div>
      ${!canRun && html`<p className="text-[10px] text-zinc-500">テイクを取り込み、区間を作ると分析できます。</p>`}

      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className="text-zinc-400">正解メロディ：</span>
        <span className=${ref ? 'text-amber-200 font-semibold' : 'text-zinc-500'}>
          ${ref ? `${ref.kind === 'midi' ? 'MIDI' : '音源'}「${ref.name}」${ref.notes.length}音` : 'なし（キーの音に寄せる）'}
        </span>
        <label className=${`px-2 py-0.5 rounded-md bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer ${refBusy ? 'opacity-50' : ''}`}>
          原曲ボーカルの音源
          <input type="file" accept="audio/*,video/*" className="hidden" onChange=${(e) => { loadReference(e.target.files?.[0], 'audio'); e.target.value = ''; }} />
        </label>
        <label className=${`px-2 py-0.5 rounded-md bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer ${refBusy ? 'opacity-50' : ''}`}>
          メロディのMIDI
          <input type="file" accept=".mid,.midi,audio/midi,audio/x-midi" className="hidden" onChange=${(e) => { loadReference(e.target.files?.[0], 'midi'); e.target.value = ''; }} />
        </label>
        ${ref && html`
          <button type="button" onClick=${() => { setPitchReference(null); setRef(null); }} className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-400">外す</button>
          <span className="flex items-center gap-1 text-zinc-400">
            ずれ補正
            <input
              type="number"
              step="10"
              value=${ref.offsetMs || 0}
              onChange=${(e) => setRefOffset(Math.max(-5000, Math.min(5000, Number(e.target.value) || 0)))}
              className="w-16 px-1 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono"
            />
            ms
          </span>
        `}
        ${refBusy && html`<span className="text-zinc-400">読み込み中…</span>`}
      </div>

      ${open && result && html`
        <div className="space-y-2">
          <div className="text-[11px] text-zinc-200">
            推定キー：<span className="font-bold text-amber-200">${result.key ? `${result.key.nameJa}（${result.key.name}）` : '不明'}</span>
            ${result.key && html`<span className="text-zinc-500">${` 確からしさ ${result.key.score}`}</span>`}
            <span className="text-zinc-500">${` ／ 曲全体の平均ズレ ${fmtC(result.songMedianCents || 0)}`}</span>
          </div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800">
            <table className="w-full text-[10px] text-zinc-300">
              <thead className="bg-zinc-900 text-zinc-500 sticky top-0">
                <tr>
                  <th className="px-1.5 py-1 text-left">区間</th>
                  <th className="px-1 py-1">主な音</th>
                  <th className="px-1 py-1">平均ズレ</th>
                  <th className="px-1 py-1">キー外</th>
                  <th className="px-1 py-1">提案</th>
                  <th className="px-1 py-1">細かい補正</th>
                </tr>
              </thead>
              <tbody>
                ${result.sections.map(
                  (s) => html`
                    <tr key=${s.id} className="border-t border-zinc-800">
                      <td className="px-1.5 py-1">${s.label}</td>
                      ${s.suggestion
                        ? html`
                            <td className="px-1 py-1 font-mono">${s.topNotes.slice(0, 2).join(' ')}</td>
                            <td className=${`px-1 py-1 font-mono ${Math.abs(s.tuningCents) >= 15 ? 'text-amber-300' : ''}`}>
                              ${fmtC(s.tuningCents)}
                            </td>
                            <td className=${`px-1 py-1 font-mono ${s.outOfKeyRatio >= 0.3 ? 'text-rose-300' : ''}`}>${`${Math.round(s.outOfKeyRatio * 100)}%`}</td>
                            <td className="px-1 py-1 font-mono text-fuchsia-200">
                              ${`${s.suggestion.pitchSemitones ? `${s.suggestion.pitchSemitones}半音 ` : ''}${s.suggestion.pitchCents}c`}
                            </td>
                            <td className="px-1 py-1 font-mono">${`${s.edits.length}${s.reviews.length ? ` / 確認${s.reviews.length}` : ''}`}</td>
                          `
                        : html`<td colSpan="5" className="px-1 py-1 text-zinc-500">${s.note}</td>`}
                    </tr>
                  `
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick=${applySuggestions}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-fuchsia-600/50 text-fuchsia-200 text-[11px] font-semibold"
            >
              アプリの提案をそのまま反映
            </button>
            ${result.reviews?.length > 0 && html`
              <button
                type="button"
                onClick=${showAppReviews}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-amber-500/50 text-amber-200 text-[11px] font-semibold"
              >
                ${`気になる所を耳で確認（${result.reviews.length}）`}
              </button>
            `}
            <button
              type="button"
              onClick=${copyPrompt}
              className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-bold"
            >
              AIに渡す文章をコピー
            </button>
          </div>
        </div>
      `}

      ${open && curItem && curSection && html`
        <div className="p-2 rounded-lg bg-zinc-900 border border-amber-500/40 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-amber-200">
              ${`🎧 確認（${Math.min(reviewIdx, reviewItems.length - 1) + 1}/${reviewItems.length}）${curItem.source === 'ai' ? ' AIから' : ''}`}
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">${`${curSection.label} ${curItem.startTime.toFixed(2)}〜${curItem.endTime.toFixed(2)}s`}</span>
            <div className="ml-auto flex gap-1">
              <button type="button" disabled=${reviewIdx <= 0} onClick=${() => setReviewIdx(reviewIdx - 1)} className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[11px] disabled:opacity-30">◀</button>
              <button type="button" disabled=${reviewIdx >= reviewItems.length - 1} onClick=${() => setReviewIdx(reviewIdx + 1)} className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[11px] disabled:opacity-30">▶</button>
              <button type="button" onClick=${() => setVocalReview?.((p) => ({ items: [], nonce: p?.nonce || 0 }))} className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[11px]">閉じる</button>
            </div>
          </div>
          ${curItem.reason && html`<div className="text-[10px] text-zinc-300">${curItem.reason}</div>`}
          <${ReviewPlayer}
            key=${curItem.id}
            item=${curItem}
            section=${curSection}
            take=${curTake}
            keyInfo=${result?.key || null}
            latencyMs=${vocalMixConfig?.latencyMs || 0}
            onAudition=${onAudition}
            onStopAudition=${onStopAudition}
            playingTag=${playingTag}
            onDecide=${decide}
          />
        </div>
      `}
      ${open && curItem && !curSection && html`<div className="text-[10px] text-rose-300">${`確認の場面 ${curItem.id} に合う区間が見つかりません`}</div>`}

      ${open && (result || reviewItems.length > 0) && html`
        <div className="space-y-1.5">
          <textarea
            value=${reply}
            onInput=${(e) => setReply(e.target.value)}
            placeholder="AIの返事（修正JSON）をここに貼る"
            className="w-full h-20 p-2 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-200"
          ></textarea>
          <button
            type="button"
            disabled=${!reply.trim()}
            onClick=${() => {
              onApplyJsonText?.(reply, { sourceLabel: 'プロMIX音階分析' });
              setReply('');
            }}
            className="w-full px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-bold"
          >
            AIの返事を反映する
          </button>
          <p className="text-[10px] text-zinc-500 leading-relaxed">
            ${`区間全体の補正に加えて、音の変わり目や外れた所だけにかける細かい補正（いま ${totalEdits}か所）が入ります。補正はなだらかに切り替わります。AIが「聞いて決めてほしい」場面を返したときは、上の確認画面で候補を聞き比べて決めてください。AIループの貼り付け欄に貼っても反映できます。`}
          </p>
        </div>
      `}
    </div>
  `;
}
