// VERMILION STUDIO — 「切り替えを変形でつなぐ」の設定欄（v8.1.13）
// インスペクタ「位置・KF」の差分画像切替の下に出す。計算は assetMorph.js、描画は renderer.js。
import React from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { normalizeAssetSwaps } from './renderer.js?ver=8.4.2';
import { clipUsesSwapMorph, normalizeSwapMorph, SWAP_MORPH_DEFAULT_SEC } from './assetMorph.js?ver=8.4.2';

const html = htm.bind(React.createElement);

/** この時刻に効いている切替の番号（無ければ -1） */
export function activeSwapIndex(clip, currentTime) {
  const rel = currentTime - (clip?.startTime || 0);
  let idx = -1;
  (clip?.assetSwaps || []).forEach((s, i) => {
    if (s.time <= rel + 0.02) idx = i;
  });
  return idx;
}

function morphingAncestor(clip, clips) {
  const seen = new Set([clip.id]);
  let id = clip.parentId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const p = clips.find((c) => c.id === id);
    if (!p) return null;
    if (clipUsesSwapMorph(p)) return p;
    id = p.parentId;
  }
  return null;
}

function countFollowers(clip, clips) {
  const ids = new Set([clip.id]);
  let n = 0;
  for (let pass = 0; pass < 8; pass++) {
    let grew = false;
    for (const c of clips) {
      if (!c.parentId || ids.has(c.id) || !ids.has(c.parentId)) continue;
      ids.add(c.id);
      grew = true;
      if (Array.isArray(c.assetSwaps) && c.assetSwaps.length > 0 && c.swapMorph?.follow !== false) n++;
    }
    if (!grew) break;
  }
  return n;
}

const chip = (on) =>
  `flex-1 py-1 px-1 rounded border text-[10px] font-bold ${
    on ? 'bg-violet-700 border-violet-400 text-white' : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:bg-zinc-800'
  }`;

export function SwapMorphPanel({ clip, clips = [], deckMap = {}, currentTime = 0, updateClip }) {
  const swaps = Array.isArray(clip.assetSwaps) ? clip.assetSwaps : [];
  if (swaps.length === 0) return null;
  const cfg = normalizeSwapMorph(clip.swapMorph) || { enabled: false, duration: SWAP_MORPH_DEFAULT_SEC, easing: 'smooth' };
  const setCfg = (patch) => updateClip({ swapMorph: normalizeSwapMorph({ ...cfg, ...patch }) });
  const parent = morphingAncestor(clip, clips);
  const followers = cfg.enabled ? countFollowers(clip, clips) : 0;
  const idx = activeSwapIndex(clip, currentTime);
  const sw = idx >= 0 ? swaps[idx] : null;
  const setSwap = (patch) => {
    const next = swaps.map((s, i) => {
      if (i !== idx) return s;
      const out = { ...s, ...patch };
      Object.keys(patch).forEach((k) => patch[k] === undefined && delete out[k]);
      return out;
    });
    updateClip({ assetSwaps: normalizeAssetSwaps(next) });
  };
  const mode = !sw ? '' : sw.morph === undefined ? 'default' : sw.morph > 0 ? 'own' : 'cut';
  const stop = Math.round((sw?.morphTo ?? 1) * 100);

  return html`
    <div className="p-2 rounded bg-zinc-900/80 border border-violet-800/60 space-y-1.5" data-swap-morph-panel="1">
      ${parent && html`
        <label className="flex items-center justify-between gap-2 text-[10px] font-bold text-violet-200 cursor-pointer">
          <span>親の絵の変形に合わせて動かす</span>
          <input
            type="checkbox"
            checked=${cfg.follow !== false}
            onChange=${(e) => setCfg({ follow: e.target.checked ? undefined : false })}
            className="accent-violet-400"
          />
        </label>
      `}
      <label className="flex items-center justify-between gap-2 text-[10px] font-bold text-violet-200 cursor-pointer">
        <span>🌀 切り替えを変形でつなぐ</span>
        <input
          type="checkbox"
          checked=${cfg.enabled}
          onChange=${(e) => setCfg({ enabled: e.target.checked })}
          className="accent-violet-400"
        />
      </label>
      ${!cfg.enabled && !parent && html`
        <div className="text-[9px] text-zinc-500 leading-snug">顔の向きは、目や口ではなく頭のパーツでONにします。目や口は自動で一緒に動きます</div>
      `}
      ${cfg.enabled && html`
        <div className="flex items-center gap-2 text-[10px]">
          <span className="text-zinc-400 shrink-0 w-16">つなぐ時間</span>
          <input
            type="range"
            min=${0.05}
            max=${1.5}
            step=${0.01}
            value=${Math.min(1.5, cfg.duration)}
            onChange=${(e) => setCfg({ duration: Number(e.target.value) })}
            className="flex-1 min-w-0 accent-violet-400"
          />
          <span className="font-mono text-violet-300 w-12 text-right">${`${cfg.duration.toFixed(2)}s`}</span>
        </div>
        <div className="flex items-center gap-1 text-[10px]">
          <span className="text-zinc-400 shrink-0 w-16">動き方</span>
          <button type="button" onClick=${() => setCfg({ easing: 'smooth' })} className=${chip(cfg.easing !== 'linear')}>なめらか</button>
          <button type="button" onClick=${() => setCfg({ easing: 'linear' })} className=${chip(cfg.easing === 'linear')}>一定の速さ</button>
        </div>
        ${followers > 0 && html`<div className="text-[9px] text-violet-300/80 leading-snug">${`子パーツ ${followers} 個も一緒に動きます`}</div>`}
      `}
      ${(cfg.enabled || clipUsesSwapMorph(clip)) && sw && html`
        <div className="pt-1.5 border-t border-zinc-800 space-y-1.5">
          <div className="text-[10px] text-zinc-300 truncate">${`いまの切替: +${sw.time.toFixed(2)}s ${deckMap?.[sw.assetId]?.name || sw.assetId}`}</div>
          <div className="flex items-center gap-1">
            <button type="button" onClick=${() => setSwap({ morph: undefined })} className=${chip(mode === 'default')}>上の設定どおり</button>
            <button type="button" onClick=${() => setSwap({ morph: 0 })} className=${chip(mode === 'cut')}>カット</button>
            <button type="button" onClick=${() => setSwap({ morph: cfg.duration })} className=${chip(mode === 'own')}>別の長さ</button>
          </div>
          ${mode === 'own' && html`
            <div className="flex items-center gap-2 text-[10px]">
              <span className="text-zinc-400 shrink-0 w-16">長さ</span>
              <input
                type="range"
                min=${0.05}
                max=${1.5}
                step=${0.01}
                value=${Math.min(1.5, sw.morph)}
                onChange=${(e) => setSwap({ morph: Number(e.target.value) })}
                className="flex-1 min-w-0 accent-violet-400"
              />
              <span className="font-mono text-violet-300 w-12 text-right">${`${Number(sw.morph).toFixed(2)}s`}</span>
            </div>
          `}
          <div className="flex items-center gap-2 text-[10px]">
            <span className="text-zinc-400 shrink-0 w-16">止める位置</span>
            <input
              type="range"
              min=${5}
              max=${100}
              step=${5}
              value=${stop}
              onChange=${(e) => setSwap({ morphTo: Number(e.target.value) >= 100 ? undefined : Number(e.target.value) / 100 })}
              className="flex-1 min-w-0 accent-violet-400"
            />
            <span className="font-mono text-violet-300 w-12 text-right">${`${stop}%`}</span>
          </div>
          <div className="text-[9px] text-zinc-500 leading-snug">100%で次の絵そのもの。下げると、前の絵との間の角度で止まります</div>
        </div>
      `}
    </div>
  `;
}
