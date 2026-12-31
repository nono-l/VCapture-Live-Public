// ---------------------------------------------------------------------------
// 動画素材の読み込み状態の表示（v8.2.1〜）
//
// 読めていない動画は、描画では何も描かれない（書き出しに文字を混ぜないため）。
// その代わり、編集画面の側で「読み込み中」「読めなかった理由」「もう一度読み込む」
// を必ず出す。状態の中身は videoFrames.js の _videoLoad が単一ソース。
// ---------------------------------------------------------------------------
import React, { useEffect, useReducer, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { subscribeVideoLoad } from './videoFrames.js?ver=8.4.2';
import { playheadBus } from './playheadBus.js?ver=8.4.2';

const html = htm.bind(React.createElement);
const UI_INTERVAL_MS = 250;

/** 読み込み状態が変わったら再描画する（更新は約0.25秒ごとにまとめる）。 */
export function useVideoLoadTick() {
  const [tick, bump] = useReducer((n) => n + 1, 0);
  const timerRef = useRef(null);
  useEffect(() => {
    const off = subscribeVideoLoad(() => {
      if (timerRef.current) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        bump();
      }, UI_INTERVAL_MS);
    });
    return () => {
      off();
      clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, []);
  return tick;
}

export const isVideoMissing = (asset) => Boolean(asset?.isVideo && !Array.isArray(asset.frames));

/** カードなどの小さな表示用。 */
export function videoLoadShortLabel(asset) {
  if (!isVideoMissing(asset)) return '';
  const load = asset._videoLoad;
  if (load?.status === 'failed') return load.code === 'gesture' ? 'タップ待ち' : '読めません';
  if (!asset.mediaBlob) return asset.loadError ? '読めません' : '読込待ち';
  if (load?.status === 'reading') return `読込中 ${Math.round((load.progress || 0) * 100)}%`;
  return '読込待ち';
}

function videoLoadMessage(asset) {
  const load = asset?._videoLoad;
  if (load?.status === 'failed') return load.message;
  if (!asset?.mediaBlob && asset?.loadError) return 'ZIP から動画の中身を取り出せませんでした';
  if (load?.status === 'reading') return `動画を読み込み中 ${Math.round((load.progress || 0) * 100)}%`;
  return '動画の読み込みを待っています';
}

/** アセット管理の単体プレビューに重ねる表示。 */
export function VideoLoadPanel({ asset, onRetry }) {
  useVideoLoadTick();
  if (!isVideoMissing(asset)) return null;
  const load = asset._videoLoad;
  const failed = load?.status === 'failed' || (!asset.mediaBlob && asset.loadError);
  return html`
    <div className="w-full min-h-[120px] p-3 pt-8 flex flex-col items-center justify-center gap-2 text-center" data-video-load=${load?.status || 'idle'}>
      <div className=${`text-[11px] font-bold leading-snug ${failed ? 'text-amber-300' : 'text-fuchsia-200'}`}>${videoLoadMessage(asset)}</div>
      ${!failed && html`
        <div className="w-full max-w-[160px] h-1.5 rounded-full bg-zinc-800 overflow-hidden">
          <div className="h-full bg-fuchsia-500" style=${{ width: `${Math.max(4, Math.round((load?.progress || 0) * 100))}%` }} />
        </div>
      `}
      ${failed && asset.mediaBlob && html`
        <button
          type="button"
          onClick=${() => onRetry?.(asset)}
          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-bold"
        >
          もう一度読み込む
        </button>
      `}
      ${failed && load?.detail && html`
        <div data-no-i18n className="text-[8px] font-mono text-zinc-500 break-all leading-tight">${load.detail}</div>
      `}
    </div>
  `;
}

/** 編集画面のプレビューに重ねる帯。再生位置で映るはずの動画が読めていないときだけ出る。 */
export function VideoLoadBanner({ clips, deckMap, mutedLanes, soloLanes, currentTime, onRetry }) {
  useVideoLoadTick();
  const [, bump] = useReducer((n) => n + 1, 0);
  const keyRef = useRef('');
  const collectRef = useRef(null);
  collectRef.current = () => {
    const t = playheadBus.live ? playheadBus.t : currentTime;
    const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
    const found = new Map();
    for (const clip of clips || []) {
      if (!clip || clip.startTime > t || clip.endTime <= t) continue;
      if (hasSolo ? !soloLanes[clip.lane] : mutedLanes?.[clip.lane]) continue;
      const asset = deckMap?.[clip.assetId];
      if (isVideoMissing(asset)) found.set(asset.id, asset);
    }
    return [...found.values()];
  };
  useEffect(() => {
    let last = 0;
    return playheadBus.subscribe(() => {
      const now = performance.now();
      if (now - last < UI_INTERVAL_MS) return;
      last = now;
      const key = collectRef.current().map((a) => a.id).join('|');
      if (key === keyRef.current) return;
      keyRef.current = key;
      bump();
    });
  }, []);

  const missing = collectRef.current();
  keyRef.current = missing.map((a) => a.id).join('|');
  if (missing.length === 0) return null;
  const failed = missing.filter((a) => a._videoLoad?.status === 'failed' || a.loadError);
  const first = failed[0] || missing[0];
  const more = (failed.length || missing.length) - 1;
  return html`
    <div className=${`absolute left-2 right-2 bottom-12 z-10 px-2 py-1 rounded-lg border text-[9px] flex flex-wrap items-center justify-between gap-1 ${
      failed.length > 0 ? 'bg-amber-950/95 border-amber-400/80 text-amber-100' : 'bg-fuchsia-950/90 border-fuchsia-500/70 text-fuchsia-100'
    }`}>
      <span className="min-w-0 w-full sm:w-auto sm:flex-1 leading-snug">
        <span className="block font-bold truncate">${`🎬 ${first.name}${more > 0 ? ` +${more}` : ''}`}</span>
        <span className="block line-clamp-2">${videoLoadMessage(first)}</span>
      </span>
      ${failed.some((a) => a.mediaBlob) && html`
        <button
          type="button"
          onPointerDown=${(e) => e.stopPropagation()}
          onClick=${() => failed.forEach((a) => onRetry?.(a, { priority: true, retry: 'user' }))}
          className="px-2 py-0.5 rounded bg-amber-500 text-zinc-950 text-[10px] font-bold shrink-0"
        >
          もう一度読み込む
        </button>
      `}
    </div>
  `;
}
