import React, { useRef, useEffect, useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { STAGE_WIDTH, STAGE_HEIGHT, renderStageFrame } from './renderer.js?ver=8.4.2';
import { getAudioEnergyAtTime } from './audio.js?ver=8.4.2';
import { playheadBus } from './playheadBus.js?ver=8.4.2';
import { usePreviewSettings, useCanvasRenderSize, resolvePreviewShadow, reportPreviewFrameMs } from './appSettings.js?ver=8.4.2';

const html = htm.bind(React.createElement);

export function FloatingPreviewWindow({
  audioData,
  clips,
  deckMap,
  mutedLanes,
  soloLanes,
  soloGroupIds = null,
  selectedClipId,
  bgConfig,
  currentTime,
  isPlaying,
  onTogglePlay,
  initialPos = null,
}) {
  const canvasRef = useRef(null);
  // v6.17.2: 小窓も表示サイズに合わせた解像度で描く
  const previewPrefs = usePreviewSettings();
  const floatSize = useCanvasRenderSize(canvasRef, previewPrefs.resolution);
  const dragRef = useRef(null);

  // Window geometry: width (height follows 9:16 aspect ratio) & top-left position
  const [winWidth, setWinWidth] = useState(118);
  const [pos, setPos] = useState(() => {
    if (initialPos) return initialPos;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    return { x: Math.max(12, vw - 134), y: 124 };
  });
  const [dockedSide, setDockedSide] = useState(null); // null | 'left' | 'right'
  const [isHidden, setIsHidden] = useState(false);

  // v8.1.0: 小窓の縦横比は現在のステージに追従する。
  const winHeight = Math.round((winWidth * STAGE_HEIGHT) / STAGE_WIDTH);

  // Keep inside viewport on window resize
  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setPos((p) => ({
        x: Math.max(8, Math.min(vw - winWidth - 8, p.x)),
        y: Math.max(48, Math.min(vh - winHeight - 60, p.y)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [winWidth, winHeight]);

  // Render live 9:16 stage frame into floating canvas
  // v6.16.0: 描画を関数化し、再生中は再生位置バスから毎フレーム直接描く
  const renderFloatingAt = (currentTime) => {
    if (dockedSide || isHidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const audioLevel = isPlaying
      ? getAudioEnergyAtTime(audioData, currentTime)
      : getAudioEnergyAtTime(audioData, currentTime) * 0.65;

    const drawT0 = performance.now();
    renderStageFrame({
      ctx,
      width: canvas.width || STAGE_WIDTH,
      height: canvas.height || STAGE_HEIGHT,
      shadowQuality: resolvePreviewShadow(isPlaying), // v6.18.12: 再生中に重いときは自動で「軽量」
      currentTime,
      clips,
      deckMap,
      mutedLanes,
      soloLanes,
      soloGroupIds,
      selectedClipId,
      snapGuides: null,
      showSafeZone: false,
      bgConfig,
      audioLevel,
      isExport: false,
    });
    reportPreviewFrameMs(currentTime, performance.now() - drawT0, isPlaying);
  };
  const renderFloatingAtRef = useRef(null);
  renderFloatingAtRef.current = renderFloatingAt;
  useEffect(
    () =>
      playheadBus.subscribe((t, live) => {
        if (live && renderFloatingAtRef.current) renderFloatingAtRef.current(t);
      }),
    []
  );
  const floatDepsRef = useRef(null);
  useEffect(() => {
    const deps = [dockedSide, isHidden, audioData, clips, deckMap, mutedLanes, soloLanes, soloGroupIds, selectedClipId, bgConfig, isPlaying, floatSize.w, floatSize.h, previewPrefs.shadow];
    const prev = floatDepsRef.current;
    floatDepsRef.current = deps;
    if (isPlaying && playheadBus.live && prev && prev.every((v, i) => v === deps[i])) return;
    renderFloatingAt(isPlaying && playheadBus.live ? playheadBus.t : currentTime);
  }, [
    dockedSide,
    isHidden,
    audioData,
    clips,
    deckMap,
    mutedLanes,
    soloLanes,
    soloGroupIds,
    selectedClipId,
    bgConfig,
    currentTime,
    isPlaying,
    floatSize.w,
    floatSize.h,
    previewPrefs.shadow,
  ]);

  const handleMoveDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
  };

  const handleResizeDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      origW: winWidth,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handlePointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;

    if (d.mode === 'move') {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
      const nextX = d.origX + dx;
      const nextY = Math.max(40, Math.min(vh - winHeight - 40, d.origY + dy));
      setPos({ x: nextX, y: nextY });
    } else if (d.mode === 'resize') {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      const delta = Math.max(dx, dy * 0.5625);
      const nextW = Math.max(84, Math.min(Math.min(260, vw - 24), Math.round(d.origW + delta)));
      const nextH = Math.round((nextW * 16) / 9);
      setWinWidth(nextW);
      setPos((p) => ({
        x: Math.max(6, Math.min(vw - nextW - 6, p.x)),
        y: Math.max(40, Math.min(vh - nextH - 40, p.y)),
      }));
    }
  };

  const handlePointerUp = (e) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;

    if (d.mode === 'move') {
      // If pushed past the left or right edge of screen -> dock/minimize to edge tab!
      if (pos.x < -winWidth * 0.28) {
        setDockedSide('left');
        setPos((p) => ({ x: 8, y: Math.max(64, Math.min(vh - 110, p.y)) }));
      } else if (pos.x + winWidth > vw + winWidth * 0.28) {
        setDockedSide('right');
        setPos((p) => ({ x: vw - winWidth - 8, y: Math.max(64, Math.min(vh - 110, p.y)) }));
      } else {
        setPos((p) => ({
          x: Math.max(6, Math.min(vw - winWidth - 6, p.x)),
          y: Math.max(44, Math.min(vh - winHeight - 44, p.y)),
        }));
      }
    }
  };

  const stepSize = (deltaW) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    setWinWidth((w) => {
      const nextW = Math.max(84, Math.min(Math.min(260, vw - 24), w + deltaW));
      const nextH = Math.round((nextW * 16) / 9);
      setPos((p) => ({
        x: Math.max(6, Math.min(vw - nextW - 6, p.x)),
        y: Math.max(44, Math.min(vh - nextH - 44, p.y)),
      }));
      return nextW;
    });
  };

  if (isHidden) {
    return html`
      <button
        onClick=${() => {
          setIsHidden(false);
          setDockedSide(null);
        }}
        style=${{ top: `${Math.max(64, pos.y)}px` }}
        className="fixed right-0 z-[70] px-2 py-2 rounded-l-xl bg-rose-600/95 hover:bg-rose-500 text-white shadow-xl border border-r-0 border-rose-400/60 flex items-center gap-1 text-[10px] font-bold"
        title="プレビュー小窓を再表示"
      >
        <${Icons.Eye} className="w-3.5 h-3.5" />
        <span>PV</span>
      </button>
    `;
  }

  // Minimized Edge-Docked Pill (when pushed into left or right screen edge)
  if (dockedSide) {
    return html`
      <div
        style=${{
          top: `${pos.y}px`,
          ...(dockedSide === 'left' ? { left: 0 } : { right: 0 }),
        }}
        className=${`fixed z-[70] bg-zinc-900/95 border border-rose-500/70 shadow-2xl backdrop-blur-md flex flex-col items-center gap-1.5 py-2 px-1.5 ${
          dockedSide === 'left' ? 'rounded-r-2xl border-l-0' : 'rounded-l-2xl border-r-0'
        }`}
      >
        <button
          onClick=${() => setDockedSide(null)}
          className="px-1.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold flex flex-col items-center gap-0.5 shadow"
          title="プレビュー小窓を展開"
        >
          ${dockedSide === 'left'
            ? html`<${Icons.ChevronRight} className="w-3.5 h-3.5" />`
            : html`<${Icons.ChevronLeft} className="w-3.5 h-3.5" />`}
          <span>PV</span>
        </button>
        <button
          onClick=${onTogglePlay}
          className="w-7 h-7 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 flex items-center justify-center border border-zinc-700"
          title="再生 / 一時停止"
        >
          ${isPlaying
            ? html`<${Icons.Pause} className="w-3.5 h-3.5 text-rose-400" />`
            : html`<${Icons.Play} className="w-3.5 h-3.5 ml-0.5 text-rose-400" />`}
        </button>
      </div>
    `;
  }

  return html`
    <div
      style=${{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${winWidth}px`,
      }}
      className="fixed z-[70] rounded-xl overflow-hidden bg-black/95 border-2 border-zinc-700/90 shadow-[0_10px_32px_rgba(0,0,0,0.85)] select-none touch-none"
    >
      <!-- Top Drag Handle & Quick Size / Dock Controls -->
      <div
        onPointerDown=${handleMoveDown}
        onPointerMove=${handlePointerMove}
        onPointerUp=${handlePointerUp}
        className="h-6 px-1.5 bg-zinc-900/95 border-b border-zinc-800 flex items-center justify-between cursor-move"
        title="ドラッグで移動（画面端へ押し込むと最小化）"
      >
        <span className="text-[9px] font-mono font-bold text-rose-400 tracking-tighter">PREVIEW</span>
        <div className="flex items-center gap-0.5" onPointerDown=${(e) => e.stopPropagation()}>
          <button
            onClick=${() => stepSize(-24)}
            className="w-4 h-4 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-zinc-300 flex items-center justify-center"
            title="小窓を縮小"
          >
            -
          </button>
          <button
            onClick=${() => stepSize(24)}
            className="w-4 h-4 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-zinc-300 flex items-center justify-center"
            title="小窓を拡大"
          >
            +
          </button>
          <button
            onClick=${() => {
              const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
              setDockedSide(pos.x + winWidth / 2 < vw / 2 ? 'left' : 'right');
            }}
            className="w-4 h-4 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] font-bold text-amber-300 flex items-center justify-center"
            title="画面端に最小化"
          >
            _
          </button>
        </div>
      </div>

      <!-- 9:16 Live Canvas Area (also draggable for effortless one-thumb moving) -->
      <div
        onPointerDown=${handleMoveDown}
        onPointerMove=${handlePointerMove}
        onPointerUp=${handlePointerUp}
        style=${{ height: `${winHeight}px` }}
        className="relative w-full bg-black cursor-move"
      >
        <canvas
          ref=${canvasRef}
          width=${floatSize.w}
          height=${floatSize.h}
          className="w-full h-full block pointer-events-none"
        />

        <!-- Bottom-Left Play/Pause Overlay Button -->
        <button
          onPointerDown=${(e) => e.stopPropagation()}
          onClick=${onTogglePlay}
          className="absolute bottom-1.5 left-1.5 w-6 h-6 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white flex items-center justify-center shadow"
          title="再生 / 一時停止"
        >
          ${isPlaying
            ? html`<${Icons.Pause} className="w-3 h-3" />`
            : html`<${Icons.Play} className="w-3 h-3 ml-0.5" />`}
        </button>

        <!-- Bottom-Right Drag Resize Grip -->
        <div
          onPointerDown=${handleResizeDown}
          onPointerMove=${handlePointerMove}
          onPointerUp=${handlePointerUp}
          className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize flex items-end justify-end p-0.5 bg-gradient-to-tl from-zinc-800/90 via-transparent to-transparent"
          title="ドラッグで自由拡大・縮小"
        >
          <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-sky-400 rounded-br-[2px]" />
        </div>
      </div>
    </div>
  `;
}
