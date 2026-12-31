/**
 * v6.18.6: 書き出しの進捗表示（フレーム数・経過時間・残り時間の目安）
 * exportState: { active, progress, label, frames: { done, total }, elapsedSec, etaSec }
 */
import React, { useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';

const html = htm.bind(React.createElement);

export function formatClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** 進捗の1行テキスト（お知らせ欄・ボタン用） */
export function exportProgressSummary(st) {
  if (!st) return '';
  const parts = [`${Math.round((st.progress || 0) * 100)}%`];
  if (st.frames?.total) parts.push(`${st.frames.done}/${st.frames.total}フレーム`);
  if (typeof st.etaSec === 'number' && Number.isFinite(st.etaSec)) parts.push(`残り約${formatClock(st.etaSec)}`);
  return parts.join(' ・ ');
}

export function ExportProgressBox({ exportState: st, onCancel, accent = 'cyan' }) {
  if (!st?.active) return null;
  const pct = Math.max(0, Math.min(100, (st.progress || 0) * 100));
  const bar = accent === 'fuchsia' ? 'from-fuchsia-500 to-rose-400' : 'from-cyan-500 to-sky-400';
  const hasEta = typeof st.etaSec === 'number' && Number.isFinite(st.etaSec);
  return html`
    <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-700 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-bold text-zinc-100">
          ${st.frames?.total ? `フレーム ${st.frames.done} / ${st.frames.total}` : '準備・仕上げ中'}
        </span>
        <span className="text-[13px] font-mono font-bold text-zinc-100">${pct.toFixed(pct < 10 ? 1 : 0)}%</span>
      </div>
      <div className="w-full h-2 rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
        <div className=${`h-full bg-gradient-to-r ${bar} transition-all duration-150`} style=${{ width: `${Math.max(1.5, pct)}%` }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-300">
        <span>経過 ${formatClock(st.elapsedSec || 0)}</span>
        <span className=${hasEta ? 'text-emerald-300 font-bold' : 'text-zinc-500'}>
          ${hasEta ? `残り 約${formatClock(st.etaSec)}` : '残り時間を計算中…'}
        </span>
      </div>
      ${st.paused
        ? html`<div className="text-[10px] font-bold text-amber-300 leading-snug">⏸ 一時停止中：この画面に戻ると続きから再開します</div>`
        : st.resumedCount
          ? html`<div className="text-[9px] text-amber-300/80 leading-snug">${`中断から${st.resumedCount}回 再開しました（続きから書き出し中）`}</div>`
          : null}
      ${st.resumedFrom
        ? html`<div className="text-[9px] text-emerald-300/90 leading-snug">${`前回の途中保存（${st.resumedFrom}フレーム）の続きから書き出しています`}</div>`
        : null}
      ${st.label && html`<div className="text-[9px] text-zinc-500 break-all leading-snug">${st.label}</div>`}
      ${onCancel && html`
        <div className="flex justify-end">
          <button type="button" onClick=${onCancel} className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-rose-900/70 border border-zinc-700 text-[10px] font-semibold text-zinc-300">
            中止する
          </button>
        </div>
      `}
    </div>
  `;
}

/**
 * v6.18.41: 書き出し中の大きな進捗表示（画面全体）。
 * 以前は AIループ画面（シンプルモード）の中にだけあり、AIループを一度も開いていないと通常の書き出しでは出なかった。
 * app.js のルートに置き、動画・アニメ画像のどの書き出しでも出す。「小さく表示」でその回だけ隠せる（上部のお知らせ欄に進捗は残る）。
 */
export function ExportProgressOverlay({ exportState, onCancel }) {
  const [hiddenFor, setHiddenFor] = useState(null);
  if (!exportState?.active) return null;
  const runKey = exportState.startedAt || 'run';
  if (hiddenFor === runKey) return null;
  const pct = Math.max(0, Math.min(100, Math.round((exportState.progress || 0) * 100)));
  const isImage = ['gif', 'apng', 'webp'].includes(String(exportState.format || '').toLowerCase());
  return html`
    <div className="fixed inset-0 z-[100085] bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-900 border-2 border-cyan-500/80 rounded-2xl p-6 shadow-2xl space-y-5 text-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-full border-4 border-cyan-500/25 border-t-cyan-400 animate-spin" />
          <span className="inline-block px-3 py-1 rounded-full bg-cyan-600/25 border border-cyan-400/50 text-cyan-200 text-xs font-bold animate-pulse">
            ${isImage ? '🎞 アニメ画像を作成しています...' : '🎬 動画を作成しています...'}
          </span>
          <div className="text-4xl font-extrabold font-mono tracking-tight text-white">${`${pct}%`}</div>
        </div>

        <div className="w-full h-4 bg-zinc-950 border border-zinc-700 rounded-full overflow-hidden p-0.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-sky-400 to-emerald-400 transition-all duration-150"
            style=${{ width: `${Math.max(2, pct)}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
            <div className="text-[9px] text-zinc-500">フレーム</div>
            <div className="text-[12px] font-mono font-bold text-zinc-100">
              ${exportState.frames?.total ? `${exportState.frames.done}/${exportState.frames.total}` : '—'}
            </div>
          </div>
          <div className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
            <div className="text-[9px] text-zinc-500">経過</div>
            <div className="text-[12px] font-mono font-bold text-zinc-100">${formatClock(exportState.elapsedSec || 0)}</div>
          </div>
          <div className="p-1.5 rounded-lg bg-zinc-950 border border-emerald-800/60">
            <div className="text-[9px] text-zinc-500">残り（目安）</div>
            <div className="text-[12px] font-mono font-bold text-emerald-300">
              ${typeof exportState.etaSec === 'number' && Number.isFinite(exportState.etaSec) ? `約${formatClock(exportState.etaSec)}` : '計算中…'}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5 text-left">
          <div className="text-xs font-bold text-cyan-200 break-words">${exportState.label || '映像と音声を合成しています...'}</div>
          ${exportState.paused
            ? html`<p className="text-[11px] font-bold text-amber-300 leading-relaxed">⏸ 一時停止中：この画面に戻ると続きから再開します</p>`
            : null}
          ${exportState.resumedFrom
            ? html`<p className="text-[10px] text-emerald-300/90 leading-relaxed">${`前回の途中保存（${exportState.resumedFrom}フレーム）の続きから書き出しています`}</p>`
            : null}
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            このまま画面を閉じずにお待ちください。書き出しが終わると、自動で「シェア・保存」の画面に切り替わります！
          </p>
        </div>

        <div className="pt-1 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick=${() => setHiddenFor(runKey)}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition"
          >
            小さく表示
          </button>
          ${onCancel && html`
            <button
              type="button"
              onClick=${onCancel}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-rose-900/70 border border-zinc-700 hover:border-rose-500/60 text-zinc-300 hover:text-rose-100 text-xs font-semibold transition"
            >
              書き出しを中止する
            </button>
          `}
        </div>
      </div>
    </div>
  `;
}
