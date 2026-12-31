// Automatic Vocal MIX & Karaoke Vocal-Cancel Web Audio Graph builders
// Works identically in real-time AudioContext preview AND OfflineAudioContext MP4 export.

export const VOCAL_MIX_PRESETS = [
  {
    id: 'karaoke',
    label: 'カラオケ定番 (おすすめ)',
    desc: '低音ノイズ除去＋声量均一化＋抜け感UP＋心地よいエコー',
    hpfFreq: 85,
    compThreshold: -18,
    compRatio: 4,
    presenceGain: 3.5,
    presenceFreq: 3400,
    warmthGain: 1.5,
    reverbMix: 0.26,
    reverbSec: 1.9,
    reverbDecay: 2.6,
  },
  {
    id: 'studio',
    label: 'くっきりスタジオ',
    desc: '芯のあるクリアな声に自動調整＋控えめルームリバーブ',
    hpfFreq: 100,
    compThreshold: -22,
    compRatio: 5,
    presenceGain: 4.5,
    presenceFreq: 4500,
    warmthGain: 0.8,
    reverbMix: 0.14,
    reverbSec: 1.1,
    reverbDecay: 3.2,
  },
  {
    id: 'live',
    label: 'ライブ会場風',
    desc: '広めのホールリバーブと温かみのある迫力サウンド',
    hpfFreq: 80,
    compThreshold: -16,
    compRatio: 3.5,
    presenceGain: 2.5,
    presenceFreq: 3000,
    warmthGain: 2.2,
    reverbMix: 0.42,
    reverbSec: 2.6,
    reverbDecay: 2.0,
  },
  {
    id: 'natural',
    label: 'ナチュラル (補正なし)',
    desc: 'マイク録音そのままの音質（音量とタイミングだけ調整）',
    hpfFreq: 55,
    compThreshold: -6,
    compRatio: 1.2,
    presenceGain: 0,
    presenceFreq: 3500,
    warmthGain: 0,
    reverbMix: 0,
    reverbSec: 1.0,
    reverbDecay: 3.0,
  },
];

export const DEFAULT_VOCAL_MIX_CONFIG = {
  preset: 'karaoke',
  vocalVolume: 1.15,
  bgmVolume: 0.82,
  reverbAmount: 0.26,
  latencyMs: 0, // -300..+300 ms manual sync offset for phone mic / Bluetooth latency
  bgmVocalCancel: true,
};

export function getVocalMixPreset(presetId) {
  return VOCAL_MIX_PRESETS.find((p) => p.id === presetId) || VOCAL_MIX_PRESETS[0];
}

/**
 * Generates a natural stereo stereo-spread algorithmic reverb impulse response buffer.
 */
export function createReverbImpulse(actx, seconds = 1.9, decay = 2.6) {
  const sr = actx.sampleRate || 48000;
  const len = Math.max(1024, Math.floor(sr * Math.max(0.2, seconds)));
  const buf = actx.createBuffer(2, len, sr);
  // Deterministic PRNG so offline export & live preview sound identical
  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, decay);
      // Gentle damping on reverb tail for warm vocal sheen
      const white = rand();
      lp = lp * 0.42 + white * 0.58;
      data[i] = lp * env;
    }
  }
  return buf;
}

/**
 * Builds an automatic vocal processing chain (HPF -> EQ Warmth -> EQ Presence -> Compressor -> Dry/Reverb -> Output Gain).
 * Returns { input, output, updateLive(nextCfg) }.
 */
export function buildVocalEffectChain(actx, rawCfg = {}) {
  const cfg = { ...DEFAULT_VOCAL_MIX_CONFIG, ...rawCfg };
  const preset = getVocalMixPreset(cfg.preset);

  const input = actx.createGain();

  // 1. High-pass filter (removes breath pops & low rumble)
  const hpf = actx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = preset.hpfFreq;
  hpf.Q.value = 0.7;

  // 2. Warmth low-mid shelf/peak
  const warmth = actx.createBiquadFilter();
  warmth.type = 'peaking';
  warmth.frequency.value = 230;
  warmth.Q.value = 1.0;
  warmth.gain.value = preset.warmthGain;

  // 3. Vocal clarity / presence boost
  const presence = actx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = preset.presenceFreq;
  presence.Q.value = 1.1;
  presence.gain.value = preset.presenceGain;

  // 4. Dynamics Compressor (evens out loud & quiet singing automatically)
  const comp = actx.createDynamicsCompressor();
  comp.threshold.value = preset.compThreshold;
  comp.knee.value = 14;
  comp.ratio.value = preset.compRatio;
  comp.attack.value = 0.006;
  comp.release.value = 0.14;

  // 5. Dry + Reverb parallel mix
  const dryGain = actx.createGain();
  const wetGain = actx.createGain();
  const revAmt = Math.max(0, Math.min(1, Number(cfg.reverbAmount ?? preset.reverbMix)));
  dryGain.gain.value = 1;
  wetGain.gain.value = revAmt * 0.85;

  const convolver = actx.createConvolver();
  convolver.buffer = createReverbImpulse(actx, preset.reverbSec, preset.reverbDecay);

  // 6. Output master gain + soft limiter
  const outGain = actx.createGain();
  outGain.gain.value = Math.max(0, Math.min(2.5, Number(cfg.vocalVolume ?? 1.15)));

  input.connect(hpf);
  hpf.connect(warmth);
  warmth.connect(presence);
  presence.connect(comp);

  comp.connect(dryGain);
  dryGain.connect(outGain);

  comp.connect(convolver);
  convolver.connect(wetGain);
  wetGain.connect(outGain);

  return {
    input,
    output: outGain,
    updateLive(nextCfg) {
      const now = actx.currentTime;
      const p = getVocalMixPreset(nextCfg.preset);
      hpf.frequency.setTargetAtTime(p.hpfFreq, now, 0.03);
      warmth.gain.setTargetAtTime(p.warmthGain, now, 0.03);
      presence.frequency.setTargetAtTime(p.presenceFreq, now, 0.03);
      presence.gain.setTargetAtTime(p.presenceGain, now, 0.03);
      comp.threshold.setTargetAtTime(p.compThreshold, now, 0.03);
      comp.ratio.setTargetAtTime(p.compRatio, now, 0.03);
      const r = Math.max(0, Math.min(1, Number(nextCfg.reverbAmount ?? p.reverbMix)));
      wetGain.gain.setTargetAtTime(r * 0.85, now, 0.03);
      outGain.gain.setTargetAtTime(Math.max(0, Math.min(2.5, Number(nextCfg.vocalVolume ?? 1.15))), now, 0.03);
    },
  };
}

/**
 * Builds a Bass-Retained Stereo Vocal-Cancel (OOPS + <175Hz Bass Retain) or Mono EQ fallback chain.
 * Used by OfflineAudioContext exporter when exporting with BGM Vocal Cancel ON.
 */
export function buildBgmVocalCancelChain(actx, isStereo = true) {
  const input = actx.createGain();
  const output = actx.createGain();

  if (isStereo) {
    const splitter = actx.createChannelSplitter(2);
    const gainL = actx.createGain();
    gainL.gain.value = 0.9;
    const gainR = actx.createGain();
    gainR.gain.value = -0.9;
    const sideSum = actx.createGain();
    const sideHp = actx.createBiquadFilter();
    sideHp.type = 'highpass';
    sideHp.frequency.value = 165;
    sideHp.Q.value = 0.7;

    const bassLp = actx.createBiquadFilter();
    bassLp.type = 'lowpass';
    bassLp.frequency.value = 175;
    bassLp.Q.value = 0.7;
    const bassGain = actx.createGain();
    bassGain.gain.value = 0.9;

    input.connect(splitter);
    splitter.connect(gainL, 0);
    splitter.connect(gainR, 1);
    gainL.connect(sideSum);
    gainR.connect(sideSum);
    sideSum.connect(sideHp);
    sideHp.connect(output);

    input.connect(bassLp);
    bassLp.connect(bassGain);
    bassGain.connect(output);
  } else {
    const eq1 = actx.createBiquadFilter();
    eq1.type = 'peaking';
    eq1.frequency.value = 1150;
    eq1.Q.value = 0.65;
    eq1.gain.value = -18;
    const eq2 = actx.createBiquadFilter();
    eq2.type = 'peaking';
    eq2.frequency.value = 2800;
    eq2.Q.value = 1.0;
    eq2.gain.value = -10;
    input.connect(eq1);
    eq1.connect(eq2);
    eq2.connect(output);
  }

  return { input, output };
}


// ============================================================================
// v4.9.0 PRO MIX STUDIO DSP ENGINE
// - Vocal Cleaning (DC Removal, Low-Cut HPF, Noise Gate, De-esser, Peak Normalize)
// - Time-Preserving Pitch Shifter (Hann-windowed Dual-Grain Overlap-Add)
// - Auto-Silence Phrase Boundary Detector
// - Multi-Take Section Comping Master Renderer (with 25ms crossfades)
// ============================================================================

export const DEFAULT_CLEAN_CONFIG = {
  lowCutHz: 95,          // 0 (off) or 60..180 Hz
  gateThresholdDb: -42,  // -60 (off) .. -20 dB
  deEsserAmount: 0.35,   // 0..1
  normalize: true,       // normalize peak to -1.5 dB
};

/**
 * Cleans a recorded vocal AudioBuffer (returns a new cleaned AudioBuffer).
 * Original rawAudioBuffer is never mutated so users can re-clean or revert anytime.
 */
export function cleanVocalAudioBuffer(srcBuffer, rawCfg = {}) {
  if (!srcBuffer) return null;
  const cfg = { ...DEFAULT_CLEAN_CONFIG, ...rawCfg };
  const sr = srcBuffer.sampleRate || 48000;
  const numCh = Math.max(1, srcBuffer.numberOfChannels || 1);
  const len = srcBuffer.length;

  const outBuf = new AudioBuffer({ numberOfChannels: numCh, length: len, sampleRate: sr });

  // 1. Pre-compute 1-pole HPF coefficient for low-cut
  const lowCutHz = Math.max(0, Math.min(240, Number(cfg.lowCutHz) || 0));
  const rc = lowCutHz > 10 ? 1 / (2 * Math.PI * lowCutHz) : 0;
  const dt = 1 / sr;
  const hpfAlpha = rc > 0 ? rc / (rc + dt) : 0;

  // 2. Noise gate parameters (envelope follower)
  const gateDb = Number(cfg.gateThresholdDb ?? -60);
  const gateEnabled = gateDb > -59.5;
  const gateThreshLin = Math.pow(10, gateDb / 20);
  const gateFloor = 0.03; // -30dB attenuation instead of harsh digital zero
  const attackCoef = Math.exp(-1 / Math.max(1, sr * 0.005));  // 5ms attack
  const releaseCoef = Math.exp(-1 / Math.max(1, sr * 0.065)); // 65ms release

  // 3. De-esser parameters (high-frequency energy detector > ~5.5kHz)
  const deEss = Math.max(0, Math.min(1, Number(cfg.deEsserAmount) || 0));
  const deEssRc = 1 / (2 * Math.PI * 5200);
  const deEssAlpha = deEssRc / (deEssRc + dt);

  let globalPeak = 0;
  const chOutArrays = [];

  for (let ch = 0; ch < numCh; ch++) {
    const inp = srcBuffer.getChannelData(ch);
    const out = outBuf.getChannelData(ch);
    chOutArrays.push(out);

    // Step A: DC offset removal
    let sum = 0;
    for (let i = 0; i < len; i++) sum += inp[i];
    const dc = len > 0 ? sum / len : 0;

    // Step B: Low-cut HPF + De-esser + Noise Gate
    let prevIn = 0;
    let prevHpf = 0;
    let prevDeIn = 0;
    let prevDeHp = 0;
    let env = 0;
    let gateGain = 1;
    let deEnv = 0;

    for (let i = 0; i < len; i++) {
      let x = inp[i] - dc;

      // Low-cut HPF (removes breath pops & AC rumble)
      if (hpfAlpha > 0) {
        const y = hpfAlpha * (prevHpf + x - prevIn);
        prevIn = x;
        prevHpf = y;
        x = y;
      }

      // Simple broadband de-esser (attenuates harsh sibilance bursts)
      if (deEss > 0.02) {
        const hf = deEssAlpha * (prevDeHp + x - prevDeIn);
        prevDeIn = x;
        prevDeHp = hf;
        const absHf = Math.abs(hf);
        deEnv = absHf > deEnv ? deEnv * 0.92 + absHf * 0.08 : deEnv * 0.992 + absHf * 0.008;
        if (deEnv > 0.045) {
          const excess = Math.min(1, (deEnv - 0.045) * 14);
          x = x - hf * (excess * deEss * 0.65);
        }
      }

      // Smooth Noise Gate
      if (gateEnabled) {
        const absX = Math.abs(x);
        if (absX > env) {
          env = attackCoef * env + (1 - attackCoef) * absX;
        } else {
          env = releaseCoef * env + (1 - releaseCoef) * absX;
        }
        const targetG = env >= gateThreshLin ? 1.0 : env >= gateThreshLin * 0.45 ? gateFloor + ((env - gateThreshLin * 0.45) / Math.max(1e-6, gateThreshLin * 0.55)) * (1 - gateFloor) : gateFloor;
        gateGain = gateGain * 0.99 + targetG * 0.01;
        x *= gateGain;
      }

      out[i] = x;
      const a = Math.abs(x);
      if (a > globalPeak) globalPeak = a;
    }
  }

  // Step C: Gentle Peak Normalize to -1.5 dB (~0.84)
  if (cfg.normalize && globalPeak > 0.002) {
    const targetPeak = 0.84;
    const normGain = Math.min(8.0, targetPeak / globalPeak);
    for (let ch = 0; ch < numCh; ch++) {
      const out = chOutArrays[ch];
      for (let i = 0; i < len; i++) {
        out[i] = Math.max(-0.98, Math.min(0.98, out[i] * normGain));
      }
    }
  }

  return outBuf;
}

/**
 * Extracts a slice [startSec..endSec] from an AudioBuffer and applies time-preserving pitch shift
 * (semitones + cents) using Hann-windowed Overlap-Add granular resampling so tempo & sync stay 100% locked.
 */
/**
 * v6.18.45: 区間の中の細かい補正（pitchEdits）を含めた「時刻→補正セント」の関数を作る。
 * - 区間全体の補正（pitchSemitones*100 + pitchCents）に、各 pitchEdit の cents を足す
 * - pitchEdit は rampMs かけてなだらかに入り・抜ける（つなぎ目でプチッとしないよう、音声は切らずに補正量だけ変える）
 * - 時刻はテイクの時刻（区間の startTime / endTime と同じ）
 * - override: { id, startTime, endTime, cents, rampMs } を渡すと、同じ id の edit を置き換えて試聴できる
 * 細かい補正が無いときは null を返す（区間全体の一定補正だけで足りる）
 */
export function buildSectionCentsCurve(sec, override = null) {
  if (!sec) return null;
  const base = (Number(sec.pitchSemitones) || 0) * 100 + (Number(sec.pitchCents) || 0);
  let edits = Array.isArray(sec.pitchEdits) ? sec.pitchEdits.slice() : [];
  if (override) {
    edits = edits.filter((e) => e.id !== override.id);
    edits.push(override);
  }
  edits = edits
    .map((e) => {
      const st = Number(e.startTime);
      const en = Number(e.endTime);
      const c = Number(e.cents) || 0;
      if (!(en > st) || Math.abs(c) < 0.5) return null;
      const ramp = Math.max(0.002, Math.min((en - st) / 2, (Number(e.rampMs) || 40) / 1000));
      return { st, en, c, ramp };
    })
    .filter(Boolean);
  if (edits.length === 0) return null;
  return (t) => {
    let v = base;
    for (const e of edits) {
      if (t <= e.st || t >= e.en) continue;
      const w = Math.min(1, (t - e.st) / e.ramp, (e.en - t) / e.ramp);
      v += e.c * w;
    }
    return v;
  };
}

export function extractAndPitchShiftSegment(
  srcBuffer,
  startSec,
  endSec,
  { semitones = 0, cents = 0, gainDb = 0, centsAt = null } = {}
) {
  if (!srcBuffer) return null;
  const sr = srcBuffer.sampleRate || 48000;
  const numCh = Math.max(1, srcBuffer.numberOfChannels || 1);
  const sIdx = Math.max(0, Math.min(srcBuffer.length - 1, Math.floor((Number(startSec) || 0) * sr)));
  const eIdx = Math.max(sIdx + 64, Math.min(srcBuffer.length, Math.ceil((Number(endSec) || srcBuffer.duration) * sr)));
  const segLen = Math.max(64, eIdx - sIdx);

  const totalCents = (Number(semitones) || 0) * 100 + (Number(cents) || 0);
  const pitchRatio = Math.pow(2, totalCents / 1200);
  const linGain = Math.pow(10, Math.max(-24, Math.min(18, Number(gainDb) || 0)) / 20);

  const outBuf = new AudioBuffer({ numberOfChannels: numCh, length: segLen, sampleRate: sr });

  // Fast path: no pitch shift needed
  if (!centsAt && Math.abs(totalCents) < 0.5) {
    for (let ch = 0; ch < numCh; ch++) {
      const src = srcBuffer.getChannelData(ch);
      const dst = outBuf.getChannelData(ch);
      for (let i = 0; i < segLen; i++) {
        dst[i] = Math.max(-0.99, Math.min(0.99, src[sIdx + i] * linGain));
      }
    }
    return outBuf;
  }

  // v6.18.45: WSOLA 方式（波形の位置を合わせて重ねる）のピッチシフト。長さは変えない。
  // 以前の方式は粒を元の位置から読むだけだったため、重ね合わせで音程の変化が打ち消され、
  // 数十セント程度の補正がほとんど効いていなかった（半音以上でも不正確）。
  // 1) 粒ごとに比率 r で読み出す（粒の中の音程が r 倍になる）
  // 2) 粒の読み出し開始位置を「元の時刻」付近 ±D の中から、前の粒の続きと波形が一番そろう所に選ぶ
  //    → 粒どうしの位相がそろい、音程が正しく変わり、時刻もずれない
  const grainSize = Math.max(512, Math.round(sr * 0.04));
  const hop = grainSize >> 1;
  const win = new Float32Array(grainSize);
  for (let i = 0; i < grainSize; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / grainSize);
  const D = Math.round(sr * 0.0075); // 探す幅 ±7.5ms（70Hz の声の半周期程度）
  const srcs = [];
  for (let ch = 0; ch < numCh; ch++) srcs.push(srcBuffer.getChannelData(ch));
  const srcLen = srcBuffer.length;
  const mono = numCh > 1 ? new Float32Array(srcLen) : srcs[0];
  if (numCh > 1) {
    for (let i = 0; i < srcLen; i++) {
      let a = 0;
      for (let ch = 0; ch < numCh; ch++) a += srcs[ch][i];
      mono[i] = a / numCh;
    }
  }
  // 位置合わせの粗い探索用に 1/4 に間引いた波形
  const DEC = 4;
  const decLen = Math.floor(srcLen / DEC);
  const dmono = new Float32Array(decLen);
  for (let i = 0; i < decLen; i++) {
    const b = i * DEC;
    dmono[i] = (mono[b] + mono[b + 1] + mono[b + 2] + mono[b + 3]) * 0.25;
  }
  const at = (arr, pos) => {
    const r0 = Math.floor(pos);
    if (r0 < 0 || r0 + 1 >= srcLen) return r0 >= 0 && r0 < srcLen ? arr[r0] : 0;
    const fr = pos - r0;
    return arr[r0] * (1 - fr) + arr[r0 + 1] * fr;
  };
  const norm = new Float32Array(segLen);
  const accs = [];
  for (let ch = 0; ch < numCh; ch++) accs.push(new Float32Array(segLen));
  const STEP = 4;
  const nCorr = Math.floor(hop / STEP);
  const cont = new Float32Array(nCorr);
  let prevS = null;
  let prevR = pitchRatio;
  for (let outPos = 0; outPos < segLen; outPos += hop) {
    const r = centsAt ? Math.pow(2, (Number(centsAt((sIdx + outPos + grainSize / 2) / sr)) || 0) / 1200) : pitchRatio;
    const ideal = sIdx + outPos;
    let s = ideal;
    if (prevS !== null) {
      const c = prevS + hop * prevR; // 前の粒をそのまま続けた場合の読み出し位置
      let cEnergy = 0;
      for (let k = 0; k < nCorr; k++) {
        cont[k] = at(mono, c + k * STEP * prevR);
        cEnergy += cont[k] * cont[k];
      }
      if (cEnergy > 1e-7) {
        let best = ideal;
        let bestScore = -Infinity;
        // 粗い探索（間引いた波形・前の粒の続きと比べる）
        const nDec = Math.floor(nCorr / 3);
        for (let cd = Math.floor((ideal - D) / DEC); cd <= Math.ceil((ideal + D) / DEC); cd++) {
          let xy = 0;
          let yy = 0;
          for (let k = 0; k < nDec; k++) {
            const v = dmono[Math.round(cd + (k * 3 * STEP * r) / DEC)] || 0;
            xy += cont[k * 3] * v;
            yy += v * v;
          }
          const score = yy > 1e-9 ? xy / Math.sqrt(yy) : -Infinity;
          if (score > bestScore) {
            bestScore = score;
            best = cd * DEC;
          }
        }
        // 細かい探索（元の波形で ±DEC）
        const coarse = best;
        bestScore = -Infinity;
        for (let cand = coarse - DEC; cand <= coarse + DEC; cand++) {
          let xy = 0;
          let yy = 0;
          for (let k = 0; k < nCorr; k++) {
            const v = mono[Math.round(cand + k * STEP * r)] || 0;
            xy += cont[k] * v;
            yy += v * v;
          }
          const score = yy > 1e-9 ? xy / Math.sqrt(yy) : -Infinity;
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        s = best;
      }
    }
    for (let j = 0; j < grainSize; j++) {
      const outIdx = outPos + j;
      if (outIdx >= segLen) break;
      const w = win[j];
      const rp = s + j * r;
      for (let ch = 0; ch < numCh; ch++) accs[ch][outIdx] += at(srcs[ch], rp) * w;
      norm[outIdx] += w;
    }
    prevS = s;
    prevR = r;
  }
  for (let ch = 0; ch < numCh; ch++) {
    const dst = outBuf.getChannelData(ch);
    const acc = accs[ch];
    for (let i = 0; i < segLen; i++) {
      const n = norm[i] > 1e-3 ? norm[i] : 1;
      dst[i] = Math.max(-0.99, Math.min(0.99, (acc[i] / n) * linGain));
    }
  }

  return outBuf;
}

/**
 * Automatically detects phrase boundaries (quiet pauses) in a vocal take AudioBuffer
 * and returns sorted cut timestamps in seconds (e.g. [0, 12.4, 24.8, ..., duration]).
 */
export function detectPhraseCutPoints(audioBuffer, { maxSections = 12, minSectionSec = 3.0 } = {}) {
  if (!audioBuffer) return [0, 10];
  const dur = Math.max(0.5, audioBuffer.duration);
  const sr = audioBuffer.sampleRate || 48000;
  const ch0 = audioBuffer.getChannelData(0);

  // Compute RMS every 50ms
  const stepSamples = Math.max(1, Math.floor(sr * 0.05));
  const numFrames = Math.floor(ch0.length / stepSamples);
  const rms = new Float32Array(numFrames);
  let maxRms = 0;
  for (let f = 0; f < numFrames; f++) {
    let sumSq = 0;
    const base = f * stepSamples;
    for (let i = 0; i < stepSamples; i++) {
      const v = ch0[base + i];
      sumSq += v * v;
    }
    const r = Math.sqrt(sumSq / stepSamples);
    rms[f] = r;
    if (r > maxRms) maxRms = r;
  }

  if (maxRms < 0.002) {
    // Silent track -> fall back to 4 even sections
    const pts = [0];
    for (let i = 1; i < 4; i++) pts.push(Number(((dur * i) / 4).toFixed(2)));
    pts.push(Number(dur.toFixed(2)));
    return pts;
  }

  const quietThresh = maxRms * 0.14;
  const quietRuns = [];
  let runStart = -1;
  for (let f = 0; f < numFrames; f++) {
    if (rms[f] < quietThresh) {
      if (runStart < 0) runStart = f;
    } else {
      if (runStart >= 0) {
        const runLen = f - runStart;
        if (runLen >= 6) { // >= 300ms pause
          const midSec = ((runStart + f) * 0.5) * 0.05;
          quietRuns.push({ midSec, score: runLen });
        }
        runStart = -1;
      }
    }
  }

  // Pick strongest non-overlapping pauses spaced at least minSectionSec apart
  quietRuns.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const cand of quietRuns) {
    if (cand.midSec < minSectionSec || cand.midSec > dur - minSectionSec) continue;
    if (chosen.every((t) => Math.abs(t - cand.midSec) >= minSectionSec)) {
      chosen.push(Number(cand.midSec.toFixed(2)));
      if (chosen.length >= maxSections - 1) break;
    }
  }
  chosen.sort((a, b) => a - b);
  return [0, ...chosen, Number(dur.toFixed(2))];
}

/**
 * Renders the final comped master vocal AudioBuffer from all sections,
 * applying each section's chosen take, pitch shift, gainDb, offsetMs, and smooth 25ms crossfades.
 */
export function renderCompMasterVocalBuffer({
  takes = [],
  sections = [],
  totalDuration = 10,
  sampleRate = 48000,
}) {
  const takeMap = new Map();
  let refSr = sampleRate;
  let refCh = 1;
  takes.forEach((tk) => {
    if (tk?.audioBuffer) {
      takeMap.set(tk.id, tk);
      refSr = tk.audioBuffer.sampleRate || refSr;
      refCh = Math.max(refCh, Math.min(2, tk.audioBuffer.numberOfChannels || 1));
    }
  });

  const dur = Math.max(0.5, Number(totalDuration) || 10);
  const totalSamples = Math.max(1, Math.ceil(dur * refSr));
  const master = new AudioBuffer({ numberOfChannels: refCh, length: totalSamples, sampleRate: refSr });
  const fadeSamples = Math.max(64, Math.floor(refSr * 0.025)); // 25ms crossfade

  for (const sec of sections || []) {
    if (!sec || sec.muted) continue;
    const tk = takeMap.get(sec.selectedTakeId) || takes[0];
    if (!tk?.audioBuffer) continue;

    const segBuf = extractAndPitchShiftSegment(tk.audioBuffer, sec.startTime, sec.endTime, {
      semitones: sec.pitchSemitones || 0,
      cents: sec.pitchCents || 0,
      gainDb: sec.gainDb || 0,
      centsAt: buildSectionCentsCurve(sec),
    });
    if (!segBuf) continue;

    const offsetSamples = Math.round(((Number(sec.offsetMs) || 0) / 1000) * refSr);
    const destStart = Math.round((Number(sec.startTime) || 0) * refSr) + offsetSamples;
    const segLen = segBuf.length;
    const effFade = Math.min(fadeSamples, Math.floor(segLen / 4));

    for (let ch = 0; ch < refCh; ch++) {
      const srcCh = Math.min(ch, segBuf.numberOfChannels - 1);
      const src = segBuf.getChannelData(srcCh);
      const dst = master.getChannelData(ch);

      for (let i = 0; i < segLen; i++) {
        const dIdx = destStart + i;
        if (dIdx < 0 || dIdx >= totalSamples) continue;
        let w = 1;
        if (i < effFade) w = i / Math.max(1, effFade);
        else if (i >= segLen - effFade) w = (segLen - 1 - i) / Math.max(1, effFade);
        dst[dIdx] = Math.max(-0.99, Math.min(0.99, dst[dIdx] + src[i] * w));
      }
    }
  }

  return master;
}


/**
 * Aligns a section/punch-in vocal recording onto the full song timeline [0..fullDuration].
 * - If baseVocalBuffer is provided, copies it first and smoothly crossfades (25ms) the new
 *   recording over [punchStartSec..punchEndSec] (seamless punch-in overwrite).
 * - If baseVocalBuffer is null, leaves outside [punchStartSec..punchEndSec] silent and fades
 *   in/out cleanly so it can be added as a timeline-aligned Take in Pro MIX Studio.
 */
export function buildAlignedSectionVocalBuffer({
  recordedBuffer,
  fullDuration,
  recordStartSec = 0,
  punchStartSec = 0,
  punchEndSec = 10,
  baseVocalBuffer = null,
}) {
  if (!recordedBuffer) return null;
  const sr = recordedBuffer.sampleRate || 48000;
  const dur = Math.max(0.5, Number(fullDuration) || Number(punchEndSec) || recordedBuffer.duration);
  const totalSamples = Math.max(1, Math.ceil(dur * sr));
  const numCh = Math.min(
    2,
    Math.max(1, recordedBuffer.numberOfChannels || 1, baseVocalBuffer?.numberOfChannels || 1)
  );

  const outBuf = new AudioBuffer({ numberOfChannels: numCh, length: totalSamples, sampleRate: sr });

  // 1. Copy existing base vocal if punch-in mode is enabled
  if (baseVocalBuffer) {
    const baseSr = baseVocalBuffer.sampleRate || sr;
    const ratio = baseSr / sr;
    const baseLen = baseVocalBuffer.length;
    for (let ch = 0; ch < numCh; ch++) {
      const srcCh = Math.min(ch, baseVocalBuffer.numberOfChannels - 1);
      const src = baseVocalBuffer.getChannelData(srcCh);
      const dst = outBuf.getChannelData(ch);
      if (Math.abs(ratio - 1) < 0.0001) {
        const copyN = Math.min(totalSamples, baseLen);
        for (let i = 0; i < copyN; i++) dst[i] = src[i];
      } else {
        for (let i = 0; i < totalSamples; i++) {
          const idx = Math.floor(i * ratio);
          if (idx >= baseLen) break;
          dst[i] = src[idx];
        }
      }
    }
  }

  // 2. Splice & 25ms crossfade the newly recorded segment at [punchStartSec..punchEndSec]
  const pStart = Math.max(0, Math.min(dur - 0.05, Number(punchStartSec) || 0));
  const pEnd = Math.max(pStart + 0.05, Math.min(dur, Number(punchEndSec) || dur));
  const recStart = Math.max(0, Number(recordStartSec) || 0);

  const srcOffsetSec = Math.max(0, pStart - recStart);
  const srcStartIdx = Math.floor(srcOffsetSec * sr);
  const dstStartIdx = Math.max(0, Math.floor(pStart * sr));
  const dstEndIdx = Math.min(totalSamples, Math.ceil(pEnd * sr));
  const availLen = Math.max(0, recordedBuffer.length - srcStartIdx);
  const copyLen = Math.max(0, Math.min(dstEndIdx - dstStartIdx, availLen));

  if (copyLen > 0) {
    const fadeLen = Math.min(Math.floor(sr * 0.025), Math.floor(copyLen / 4));
    for (let ch = 0; ch < numCh; ch++) {
      const srcCh = Math.min(ch, recordedBuffer.numberOfChannels - 1);
      const src = recordedBuffer.getChannelData(srcCh);
      const dst = outBuf.getChannelData(ch);

      for (let i = 0; i < copyLen; i++) {
        let w = 1;
        if (fadeLen > 0) {
          if (i < fadeLen) w = i / fadeLen;
          else if (i >= copyLen - fadeLen) w = (copyLen - 1 - i) / fadeLen;
        }
        const dIdx = dstStartIdx + i;
        dst[dIdx] = Math.max(-0.99, Math.min(0.99, dst[dIdx] * (1 - w) + src[srcStartIdx + i] * w));
      }
    }
  }

  return outBuf;
}
