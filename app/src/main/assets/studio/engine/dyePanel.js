// VERMILION STUDIO — 「この色に染める」の設定欄（v8.2.0）
// インスペクタ「繋ぎ・色調」の画像クリップに出す。計算と保持は partDye.js、描画は renderer.js。
import React, { useEffect, useMemo, useRef, useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete } from './deleteGuard.js?ver=8.4.2';
import { resolveClipAssetId } from './renderer.js?ver=8.4.2';
import {
  DYE_DEFAULT_RANGE,
  DYE_DEFAULT_STRENGTH,
  DYE_KEEP,
  DYE_MAX_COLORS,
  detectDyeColors,
  dyeSignature,
  normalizeDye,
  paintDyed,
  pickDyeColor,
  rgbToOklab,
} from './partDye.js?ver=8.4.2';

const html = htm.bind(React.createElement);

const PRESETS = ['#c8324a', '#f2a7bd', '#e8834a', '#f2c14e', '#2f8a62', '#7cc4d8', '#3a63b4', '#26305c', '#7a4f9c', '#7a4f3a', '#f7f4ee', '#9a9aa2', '#1c1c22'];
const VIEW_W = 150;
const VIEW_H = 150;

const labOf = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return rgbToOklab((n >> 16) & 255, (n >> 8) & 255, n & 255);
};
const isSame = (a, b) => {
  const p = labOf(a);
  const q = labOf(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.035;
};
// 肌らしい色。最初の候補にはしない（袖と腕が1枚の絵で、腕の方が広いことが多い）
const looksLikeSkin = (hex) => {
  const [L, a, b] = labOf(hex);
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  const c = Math.hypot(a, b);
  return L > 0.68 && c > 0.018 && c < 0.12 && hue > 25 && hue < 80;
};
/** ONにしたとき最初に対象にする色 */
export function firstDyeSource(palette) {
  return (palette.find((p) => p.share >= 0.12 && !looksLikeSkin(p.color)) || palette[0])?.color || '#808080';
}

let copied = null; // 「設定をコピー」した内容（この画面を閉じるまで）

export function DyePanel({ clip, asset, deckMap = {}, currentTime = 0, updateClip, selectedCount = 1, onSpread }) {
  const dye = normalizeDye(clip.dye);
  const on = Boolean(dye?.enabled);
  const colors = dye?.colors || [];
  const [activeRaw, setActive] = useState(0);
  const [repick, setRepick] = useState(false);
  const [, setCopyTick] = useState(0);
  const active = Math.min(activeRaw, Math.max(0, colors.length - 1));
  const viewRef = useRef(null);
  const resultRef = useRef(null);

  // いま表示されている絵（差分画像切替を含む）を見本にする
  const shown = deckMap[resolveClipAssetId(clip, currentTime, 0)] || asset;
  const canvas = shown?.canvas || asset?.canvas || null;
  const version = canvas?.__vsContentVersion || 0;
  const palette = useMemo(() => (on && canvas ? detectDyeColors(canvas) : []), [on, canvas, version]);

  const fit = canvas ? Math.min(VIEW_W / canvas.width, VIEW_H / canvas.height, 2) : 1;
  const vw = canvas ? Math.max(1, Math.round(canvas.width * fit)) : 1;
  const vh = canvas ? Math.max(1, Math.round(canvas.height * fit)) : 1;
  useEffect(() => {
    const v = viewRef.current;
    if (!v || !canvas || !on) return;
    v.width = vw * 2;
    v.height = vh * 2;
    const c = v.getContext('2d');
    c.fillStyle = '#d4d4d8';
    c.fillRect(0, 0, v.width, v.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(canvas, 0, 0, v.width, v.height);
  }, [canvas, version, on, vw, vh]);
  // 染めた見本。設定画面が長く、ステージが見えない位置でも結果が分かるように小さく描く
  const sig = on ? dyeSignature(dye) : '';
  useEffect(() => {
    const v = resultRef.current;
    if (!v || !canvas || !on) return;
    const small = document.createElement('canvas');
    small.width = vw * 2;
    small.height = vh * 2;
    const s = small.getContext('2d');
    s.imageSmoothingQuality = 'high';
    s.drawImage(canvas, 0, 0, small.width, small.height);
    let shownResult = small;
    if (sig) {
      shownResult = document.createElement('canvas');
      paintDyed(small, dye, shownResult);
    }
    v.width = vw * 2;
    v.height = vh * 2;
    const c = v.getContext('2d');
    c.fillStyle = '#d4d4d8';
    c.fillRect(0, 0, v.width, v.height);
    c.drawImage(shownResult, 0, 0);
  }, [canvas, version, on, vw, vh, sig]);

  const save = (next, saveUndo = false) => updateClip({ dye: normalizeDye(next) || undefined }, { saveUndo });
  const setColor = (i, patch, saveUndo = false) =>
    save({ enabled: true, colors: colors.map((c, k) => (k === i ? { ...c, ...patch } : c)) }, saveUndo);

  const toggle = (checked) => {
    if (!checked) return save({ enabled: false, colors }, true);
    if (colors.length > 0) return save({ enabled: true, colors }, true);
    setActive(0);
    const from = firstDyeSource(canvas ? detectDyeColors(canvas) : []);
    const [L, a, b] = labOf(from);
    const reddish = Math.hypot(a, b) > 0.06 && a > 0.05 && L < 0.75;
    return save({ enabled: true, colors: [{ from, to: reddish ? '#3a63b4' : '#c8324a' }] }, true);
  };
  const chooseSource = (hex) => {
    if (!hex) return;
    if (repick && colors[active]) {
      setRepick(false);
      setColor(active, { from: hex }, true);
      return;
    }
    const at = colors.findIndex((c) => isSame(c.from, hex));
    if (at >= 0) {
      setActive(at);
      return;
    }
    if (colors.length >= DYE_MAX_COLORS) return;
    const to = colors[active]?.to || '#c8324a';
    setActive(colors.length);
    save({ enabled: true, colors: [...colors, { from: hex, to }] }, true);
  };
  const onTapView = (e) => {
    if (!canvas) return;
    const r = e.currentTarget.getBoundingClientRect();
    chooseSource(pickDyeColor(canvas, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  };
  const remove = (i) => {
    setActive(0);
    save({ enabled: true, colors: colors.filter((_, k) => k !== i) }, true);
  };

  const cur = colors[active];
  const small = 'px-2 py-1 rounded border text-[10px] font-semibold';
  const plain = `${small} bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800`;

  return html`
    <div className="bg-zinc-950 p-2 rounded-lg border border-pink-700/50 space-y-2" data-dye-panel="1">
      <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-pink-300 cursor-pointer">
        <span>🎨 この色に染める</span>
        <input type="checkbox" checked=${on} onChange=${(e) => toggle(e.target.checked)} className="accent-pink-500 w-4 h-4" />
      </label>
      ${!on && html`<div className="text-[10px] text-zinc-500 leading-snug">陰影と線を残したまま、このパーツの色を変えます。白や黒も染められます</div>`}
      ${on && html`
        <div className="space-y-1">
          ${colors.map((c, i) => html`
            <div
              key=${i}
              onClick=${() => setActive(i)}
              className=${`flex items-center gap-1.5 p-1 rounded border cursor-pointer ${i === active ? 'bg-pink-950/40 border-pink-500' : 'bg-zinc-900/80 border-zinc-800'}`}
              data-dye-row=${i}
            >
              <span className="w-7 h-7 rounded border border-zinc-600 shrink-0" style=${{ background: c.from }} title="元の色"></span>
              <span className="text-zinc-400 text-xs shrink-0">→</span>
              ${c.to === DYE_KEEP
                ? html`<span className="text-[10px] text-zinc-300 flex-1">そのまま残す</span>`
                : html`
                    <input
                      type="color"
                      value=${c.to}
                      onChange=${(e) => setColor(i, { to: e.target.value })}
                      className="w-10 h-7 rounded bg-zinc-950 border border-zinc-600 cursor-pointer shrink-0"
                      title="染める色"
                    />
                    <span className="text-[10px] font-mono text-zinc-300 uppercase flex-1">${c.to}</span>
                  `}
              <button
                type="button"
                onClick=${(e) => {
                  e.stopPropagation();
                  setActive(i);
                  setColor(i, { to: c.to === DYE_KEEP ? '#c8324a' : DYE_KEEP }, true);
                }}
                className=${c.to === DYE_KEEP ? `${small} bg-pink-700 border-pink-400 text-white` : plain}
                title="この色は染めずに残す"
              >残す</button>
              <button
                type="button"
                onClick=${guardDelete((e) => {
                  e?.stopPropagation?.();
                  remove(i);
                })}
                data-del-guard="1"
                className="p-1.5 rounded bg-zinc-800 hover:bg-rose-950 text-rose-400"
                title="この色を外す"
              ><${Icons.X} className="w-3 h-3" /></button>
            </div>
          `)}
        </div>

        ${cur && cur.to !== DYE_KEEP && html`
          <div className="flex flex-wrap gap-1.5" data-dye-presets="1">
            ${PRESETS.map((p) => html`
              <button
                key=${p}
                type="button"
                onClick=${() => setColor(active, { to: p }, true)}
                className=${`w-7 h-7 rounded-full border-2 ${cur.to === p ? 'border-white' : 'border-zinc-700'}`}
                style=${{ background: p }}
                title=${p}
              ></button>
            `)}
          </div>
        `}

        ${cur && html`
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[10px]">
              <span className="text-zinc-400 shrink-0 w-20">似た色の範囲</span>
              <input
                type="range"
                min=${5}
                max=${100}
                step=${1}
                value=${cur.range ?? DYE_DEFAULT_RANGE}
                onChange=${(e) => setColor(active, { range: Number(e.target.value) })}
                className="flex-1 min-w-0 accent-pink-500"
              />
              <span className="font-mono text-pink-300 w-12 text-right">${(cur.range ?? DYE_DEFAULT_RANGE) >= 100 && cur.to !== DYE_KEEP ? '全体' : `${cur.range ?? DYE_DEFAULT_RANGE}%`}</span>
            </div>
            ${cur.to !== DYE_KEEP && html`
              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-zinc-400 shrink-0 w-20">染める強さ</span>
                <input
                  type="range"
                  min=${0}
                  max=${100}
                  step=${1}
                  value=${cur.strength ?? DYE_DEFAULT_STRENGTH}
                  onChange=${(e) => setColor(active, { strength: Number(e.target.value) })}
                  className="flex-1 min-w-0 accent-pink-500"
                />
                <span className="font-mono text-pink-300 w-12 text-right">${`${cur.strength ?? DYE_DEFAULT_STRENGTH}%`}</span>
              </div>
            `}
          </div>
        `}

        <div className="pt-1.5 border-t border-zinc-800 space-y-1.5">
          <div className="text-[10px] text-zinc-400 leading-snug">
            ${repick
              ? '選び直す元の色をタップしてください'
              : colors.length >= DYE_MAX_COLORS
              ? '色は6つまでです'
              : '別の色も変えるには、下の色か左の絵の中をタップします'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" data-dye-palette="1">
            ${palette.map((p) => html`
              <button
                key=${p.color}
                type="button"
                onClick=${() => chooseSource(p.color)}
                className=${`w-7 h-7 rounded border-2 ${colors.some((c) => isSame(c.from, p.color)) ? 'border-pink-400' : 'border-zinc-600'}`}
                style=${{ background: p.color }}
                title="元の色"
              ></button>
            `)}
            <button type="button" onClick=${() => setRepick(!repick)} className=${repick ? `${small} bg-pink-700 border-pink-400 text-white` : plain}>元の色を選び直す</button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <canvas
              ref=${viewRef}
              onClick=${onTapView}
              className="rounded border border-pink-700 cursor-crosshair block"
              style=${{ width: `${vw}px`, height: `${vh}px` }}
              title="元の色"
              data-dye-view="1"
            ></canvas>
            <span className="text-zinc-400 text-xs">→</span>
            <canvas
              ref=${resultRef}
              className="rounded border border-zinc-700 block"
              style=${{ width: `${vw}px`, height: `${vh}px` }}
              title="染める色"
              data-dye-result="1"
            ></canvas>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick=${() => {
                copied = normalizeDye(dye);
                setCopyTick((n) => n + 1);
              }}
              className=${plain}
            >染め設定をコピー</button>
            ${selectedCount > 1 && onSpread && cur && cur.to !== DYE_KEEP && html`
              <button
                type="button"
                onClick=${() => onSpread({ enabled: true, colors: [cur] })}
                className=${`${small} bg-pink-700 border-pink-400 text-white`}
                title="選択中・同じグループの画像パーツのうち、いま選んでいる行と似た色を含むものを同じ色に染めます"
              >似た色のパーツも一緒に染める</button>
            `}
          </div>
        </div>
      `}
      ${copied && html`
        <button
          type="button"
          onClick=${() => {
            setActive(0);
            save({ ...copied, enabled: true }, true);
          }}
          className=${plain}
        >コピーした染め設定を貼り付け</button>
      `}
    </div>
  `;
}
