import React, { useRef, useEffect, useState, useCallback, useMemo } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete } from './deleteGuard.js?ver=8.4.2';
import { LANE_NAMES, LANE_COLORS, getClipZIndex } from './renderer.js?ver=8.4.2';
import { playheadBus } from './playheadBus.js?ver=8.4.2';

const html = htm.bind(React.createElement);

/**
 * v6.16.0: 非選択クリップのキーフレーム／差分切替マーカーを1枚のcanvasにまとめて描く。
 * 数千個のボタン要素を毎フレーム作り直していた負荷（DOM・再描画）を削減する。
 * 操作用のボタンは選択中クリップにだけ出す（クリックでクリップを選ぶと従来どおり編集できる）。
 */
const ClipMarkerStrip = React.memo(function ClipMarkerStrip({ keyframes, swaps, clipDur }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return undefined;
    let raf = 0;
    const draw = () => {
      raf = 0;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (w < 1 || h < 1) return;
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const W = Math.max(1, Math.min(8192, Math.round(w * dpr)));
      const H = Math.max(1, Math.round(h * dpr));
      if (cv.width !== W) cv.width = W;
      if (cv.height !== H) cv.height = H;
      const g = cv.getContext('2d');
      g.setTransform(W / w, 0, 0, H / h, 0, 0);
      g.clearRect(0, 0, w, h);
      const dur = Math.max(0.01, clipDur);
      // 差分切替（ピンクの丸）: クリップ下端から6px上
      if (Array.isArray(swaps) && swaps.length > 0) {
        g.fillStyle = '#e879f9';
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.lineWidth = 1;
        let lastX = -99;
        for (const sw of swaps) {
          const x = Math.max(0, Math.min(1, (Number(sw.time) || 0) / dur)) * w;
          if (x - lastX < 2) continue;
          lastX = x;
          g.beginPath();
          g.arc(x, 4, 3.5, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
      // キーフレーム（水色のひし形）: クリップ下端をまたぐ位置
      if (Array.isArray(keyframes) && keyframes.length > 0) {
        g.fillStyle = '#38bdf8';
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1;
        let lastX = -99;
        for (const kf of keyframes) {
          const x = Math.max(0, Math.min(1, (Number(kf.time) || 0) / dur)) * w;
          if (Math.abs(x - lastX) < 2) continue;
          lastX = x;
          g.beginPath();
          g.moveTo(x, 11 - 5.5);
          g.lineTo(x + 5.5, 11);
          g.lineTo(x, 11 + 5.5);
          g.lineTo(x - 5.5, 11);
          g.closePath();
          g.fill();
          g.stroke();
        }
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    schedule();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro) ro.observe(cv);
    return () => {
      if (ro) ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [keyframes, swaps, clipDur]);
  return html`<canvas ref=${ref} aria-hidden="true" className="absolute left-0 right-0 -bottom-1.5 h-4 w-full pointer-events-none z-20" />`;
});

function formatRulerTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

// Compute vertical sub-lanes for overlapping clips within the same track lane
function computeLaneSubRows(laneClips) {
  const sorted = [...laneClips].sort(
    (a, b) => a.startTime - b.startTime || (b.endTime - b.startTime) - (a.endTime - a.startTime)
  );
  const rowEndTimes = [];
  const assignments = new Map();

  for (const clip of sorted) {
    let placedRow = -1;
    for (let r = 0; r < rowEndTimes.length; r++) {
      if (rowEndTimes[r] <= clip.startTime + 0.005) {
        placedRow = r;
        rowEndTimes[r] = clip.endTime;
        break;
      }
    }
    if (placedRow === -1) {
      placedRow = rowEndTimes.length;
      rowEndTimes.push(clip.endTime);
    }
    assignments.set(clip.id, placedRow);
  }

  // For each clip, determine the max concurrent overlap count during its span so non-overlapping clips keep full height
  const layoutMap = new Map();
  for (const clip of sorted) {
    let maxRowInCluster = assignments.get(clip.id) || 0;
    for (const other of sorted) {
      if (other.startTime < clip.endTime - 0.005 && other.endTime > clip.startTime + 0.005) {
        const rOther = assignments.get(other.id) || 0;
        if (rOther > maxRowInCluster) maxRowInCluster = rOther;
      }
    }
    layoutMap.set(clip.id, {
      subIndex: assignments.get(clip.id) || 0,
      subTotal: Math.min(4, maxRowInCluster + 1),
    });
  }
  return layoutMap;
}

/**
 * v6.18.11: 小節・拍の縦線（最大1400本）と時間目盛りは、BPM・ズーム・曲の長さが変わったときだけ描き直す。
 */
const TimelineGridLines = React.memo(function TimelineGridLines({ gridLines }) {
  return html`${gridLines.map((gl, idx) => html`
                <div
                  key=${idx}
                  style=${{ left: `${gl.pct}%` }}
                  className=${`absolute top-9 bottom-0 w-px pointer-events-none ${
                    gl.level === 'bar'
                      ? 'bg-zinc-600/75'
                      : gl.level === 'beat'
                      ? 'bg-zinc-800/70'
                      : 'bg-zinc-900/80'
                  }`}
                />
              `)}`;
});

const TimelineRulerTicks = React.memo(function TimelineRulerTicks({ timeTicks }) {
  return html`${timeTicks.map((tk, i) => html`
                  <div
                    key=${i}
                    style=${{ left: `${tk.pct}%` }}
                    className="absolute top-0 bottom-0 border-l border-zinc-700/60 pl-1 pt-0.5 text-[9px] font-mono text-zinc-400 pointer-events-none"
                  >
                    ${tk.label}
                  </div>
                `)}`;
});

/**
 * v6.18.10: タイムラインのクリップ1個分。React.memo で「そのクリップ・選択状態・表示位置が変わったときだけ」描き直す。
 * 再生位置の変化や他のクリップの編集ではスキップされる。操作用の関数は actions（ref）経由で常に最新を呼ぶ。
 */
const TimelineClipItem = React.memo(function TimelineClipItem({
  clip,
  laneIdx,
  duration,
  isPrimarySel,
  isMultiSel,
  asset,
  subIndex,
  subTotal,
  locked,
  groupLabel,
  deckMapForSel,
  actions,
}) {
  const leftPct = (clip.startTime / duration) * 100;
  const widthPct = Math.max(0.25, ((clip.endTime - clip.startTime) / duration) * 100);
  const hasGroup = Boolean(clip.groupId);
  const rowHeightPct = 100 / subTotal;
  const rowTopPct = subIndex * rowHeightPct;
  return html`
                            <div
                              key=${clip.id}
                              onPointerDown=${(e) => {
                                if (actions.current.multiSelectMode || e.shiftKey || e.metaKey || e.ctrlKey) {
                                  e.stopPropagation();
                                  actions.current.onToggleSelectClip?.(clip.id);
                                  return;
                                }
                                actions.current.onToggleSelectClip?.(clip.id, { replace: true });
                                if (!locked) {
                                  actions.current.startTimelineDrag(e, {
                                    type: 'clip-move',
                                    clipId: clip.id,
                                    origStart: clip.startTime,
                                    origEnd: clip.endTime,
                                    origLane: clip.lane,
                                  });
                                }
                              }}
                              style=${{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                top: `calc(${rowTopPct}% + 2px)`,
                                height: `calc(${rowHeightPct}% - 4px)`,
                                borderColor: isPrimarySel
                                  ? '#38bdf8'
                                  : isMultiSel
                                  ? '#a855f7'
                                  : hasGroup
                                  ? '#c084fc'
                                  : LANE_COLORS[laneIdx],
                              }}
                              className=${`absolute rounded border bg-zinc-800/95 flex items-center overflow-visible cursor-grab active:cursor-grabbing ${
                                isPrimarySel
                                  ? 'border-2 ring-1 ring-sky-400 z-20'
                                  : isMultiSel
                                  ? 'border-2 ring-1 ring-purple-400 z-10'
                                  : 'border'
                              }`}
                            >
                              <div
                                onPointerDown=${(e) => {
                                  actions.current.setSelectedClipId(clip.id);
                                  if (!locked) {
                                    actions.current.startTimelineDrag(e, {
                                      type: 'clip-trim-left',
                                      clipId: clip.id,
                                      origStart: clip.startTime,
                                      origEnd: clip.endTime,
                                    });
                                  }
                                }}
                                className="w-3.5 h-full bg-amber-400/35 hover:bg-amber-400 active:bg-amber-300 cursor-ew-resize shrink-0 touch-none flex items-center justify-center"
                                title="左端を掴んで長さ調整"
                              >
                                <span className="w-0.5 h-3 bg-white/80 rounded-full pointer-events-none" />
                              </div>

                              <div className="px-1 text-[9px] font-semibold truncate flex-1 text-zinc-100 flex items-center gap-0.5 leading-none touch-none">
                                ${hasGroup && html`<span className="px-0.5 rounded bg-purple-500/40 text-purple-200 text-[8px] font-bold shrink-0 max-w-[44px] truncate" title=${`グループ: ${groupLabel || clip.groupId}`}>${groupLabel ? `G:${groupLabel.slice(0, 4)}` : 'G'}</span>`}
                                ${(clip.textStyle || asset?.isText) && html`<span className="px-0.5 rounded bg-sky-500/35 text-sky-200 text-[8px] font-bold shrink-0">T</span>`}
                                ${clip.shapeStyle && html`<span className="px-0.5 rounded bg-fuchsia-500/35 text-fuchsia-200 text-[8px] font-bold shrink-0">S</span>`}
                                ${asset?.isVideo && html`<span className="px-0.5 rounded bg-rose-500/40 text-rose-100 text-[8px] font-bold shrink-0" title="ショート動画クリップ">🎬</span>`}
                                ${asset?.isAudio && html`<span className="px-0.5 rounded bg-emerald-500/40 text-emerald-100 text-[8px] font-bold shrink-0" title="SE音声クリップ">♪</span>`}
                                <span className="px-0.5 rounded bg-zinc-950/70 text-amber-300/90 text-[7px] font-mono shrink-0" title="表示優先度 (Z-index)">Z${getClipZIndex(clip)}</span>
                                ${clip.isRig && html`<span className="px-0.5 rounded bg-cyan-500/40 text-cyan-100 text-[8px] font-bold shrink-0" title="親リグ (全体移動)">RIG</span>`}
                                ${clip.parentId && html`<span className="text-cyan-300 text-[9px] font-bold shrink-0" title="親リグに追従">↳</span>`}
                                ${clip.autoBlink?.enabled && html`<span className="text-[8px] shrink-0" title="自動瞬きON">👁</span>`}
                                ${clip.autoLipSync?.enabled && html`<span className="text-[8px] shrink-0" title="音圧口パクON">👄</span>`}
                                ${clip.springFollow?.enabled && html`<span className="text-[8px] shrink-0" title="揺れモノ物理追従ON">🎀</span>`}
                                ${clip.autoEyeSaccade?.enabled && html`<span className="text-[8px] shrink-0" title="瞳の自動視線ON">👀</span>`}
                                ${Array.isArray(clip.assetSwaps) && clip.assetSwaps.length > 0 && html`<span className="px-0.5 rounded bg-fuchsia-500/35 text-fuchsia-200 text-[7px] font-mono shrink-0" title="差分切替点数">⚡${clip.assetSwaps.length}</span>`}
                                ${clip.swapMorph?.enabled && html`<span className="text-[8px] shrink-0" title="切り替えを変形でつなぐON">🌀</span>`}
                                ${clip.flexBone && clip.flexBone.enabled !== false && html`<span className="text-[8px] shrink-0" title="しなるボーンON">🌿</span>`}
                                ${clip.dye?.enabled && html`<span className="text-[8px] shrink-0" title="色を染めるON">🎨</span>`}
                                <span className="truncate">${clip.isRig ? (clip.rigName || clip.id) : clip.textStyle?.text ? clip.textStyle.text.split(/\r?\n/)[0] : clip.shapeStyle ? `図形:${clip.shapeStyle.type}` : asset?.name || 'CLIP'}</span>
                              </div>

                              <div
                                onPointerDown=${(e) => {
                                  actions.current.setSelectedClipId(clip.id);
                                  if (!locked) {
                                    actions.current.startTimelineDrag(e, {
                                      type: 'clip-trim-right',
                                      clipId: clip.id,
                                      origStart: clip.startTime,
                                      origEnd: clip.endTime,
                                    });
                                  }
                                }}
                                className="w-3.5 h-full bg-amber-400/35 hover:bg-amber-400 active:bg-amber-300 cursor-ew-resize shrink-0 touch-none flex items-center justify-center"
                                title="右端を掴んで長さ調整"
                              >
                                <span className="w-0.5 h-3 bg-white/80 rounded-full pointer-events-none" />
                              </div>

                              ${isPrimarySel ? html`
                              ${(clip.assetSwaps || []).map((sw, swIdx) => {
                                const clipDur = Math.max(0.01, clip.endTime - clip.startTime);
                                const swPct = Math.max(0, Math.min(100, (sw.time / clipDur) * 100));
                                const swAssetName = (deckMapForSel || {})[sw.assetId]?.name || sw.assetId;
                                return html`
                                  <button
                                    key=${`sw-${swIdx}-${sw.time}`}
                                    type="button"
                                    title=${`差分切替 @ ${(clip.startTime + sw.time).toFixed(2)}s → ${swAssetName}`}
                                    onClick=${(e) => {
                                      e.stopPropagation();
                                      actions.current.setSelectedClipId(clip.id);
                                      actions.current.setCurrentTime(clip.startTime + sw.time);
                                    }}
                                    style=${{ left: `${swPct}%` }}
                                    className="absolute bottom-0.5 -translate-x-1/2 w-2 h-2 rounded-full bg-fuchsia-400 border border-white/90 shadow z-20 hover:scale-125 transition-transform"
                                  />
                                `;
                              })}

                              ${(clip.flexBone?.keys || []).map((fk) => {
                                const clipDur = Math.max(0.01, clip.endTime - clip.startTime);
                                if (fk.time < -0.0005 || fk.time > clipDur + 0.0005) return null;
                                return html`
                                  <button
                                    key=${`fb-${fk.time}`}
                                    type="button"
                                    title=${`しなりのキー @ ${(clip.startTime + fk.time).toFixed(2)}s`}
                                    onClick=${(e) => {
                                      e.stopPropagation();
                                      actions.current.setSelectedClipId(clip.id);
                                      actions.current.setCurrentTime(clip.startTime + fk.time);
                                    }}
                                    style=${{ left: `${(fk.time / clipDur) * 100}%` }}
                                    className="absolute top-0.5 -translate-x-1/2 w-2 h-2 rounded-full bg-lime-400 border border-black/70 shadow z-20"
                                  />
                                `;
                              })}

                              ${(clip.keyframes || []).map((kf) => {
                                const clipDur = Math.max(0.01, clip.endTime - clip.startTime);
                                const kfPct = Math.max(0, Math.min(100, (kf.time / clipDur) * 100));
                                return html`
                                  <button
                                    key=${kf.id}
                                    title=${`KF @ ${(clip.startTime + kf.time).toFixed(2)}s`}
                                    onPointerDown=${(e) => {
                                      actions.current.setSelectedClipId(clip.id);
                                      actions.current.setCurrentTime(clip.startTime + kf.time);
                                      actions.current.startTimelineDrag(e, {
                                        type: 'kf-move',
                                        clipId: clip.id,
                                        kfId: kf.id,
                                        origKfTime: kf.time,
                                      });
                                    }}
                                    style=${{ left: `${kfPct}%` }}
                                    className="absolute -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 rotate-45 bg-sky-400 border border-white z-30"
                                  />
                                `;
                              })}
                              ` : ((clip.keyframes?.length || 0) + (clip.assetSwaps?.length || 0) > 0) && html`
                                <${ClipMarkerStrip} keyframes=${clip.keyframes} swaps=${clip.assetSwaps} clipDur=${Math.max(0.01, clip.endTime - clip.startTime)} />
                              `}
                            </div>
  `;
});

export function TimelinePanel({
  audioData,
  clips,
  deckMap,
  currentTime,
  selectedClip,
  selectedClipId,
  setSelectedClipId,
  selectedClipIds,
  multiSelectMode,
  setMultiSelectMode,
  onToggleSelectClip,
  onSelectGroupOrSameTime,
  groupNames = {},
  onGroupSelected,
  onUngroupSelected,
  onSelectFromPlayheadOnward,
  onShiftActiveSet,
  setCurrentTime,
  activeLane,
  setActiveLane,
  mutedLanes,
  setMutedLanes,
  soloLanes,
  setSoloLanes,
  lockedLanes,
  setLockedLanes,
  timelineRef,
  timelineZoom,
  setTimelineZoom,
  bpm,
  beatOffset,
  loopRange,
  onSplitClip,
  onDuplicateClip,
  onSelectPrevClip,
  onSelectNextClip,
  onNudgePlayhead,
  keyframeTimes = [],
  onJumpKeyframe,
  onAddKeyframe,
  onRemoveKeyframe,
  onResetTrackStates,
  handleScrubTimeline,
  startTimelineDrag,
  handleTimelinePointerMove,
  handleTimelinePointerUp,
}) {
  const scrollContainerRef = useRef(null);
  const pinchStateRef = useRef(null);
  const pendingCenterZoomRef = useRef(false);
  const prevPlayheadRatioRef = useRef(0);
  // v6.16.0: 再生中は再生線をReactを通さず毎フレーム直接動かす
  const playheadLineRef = useRef(null);
  const durationRef = useRef(1);
  const [viewportWidth, setViewportWidth] = useState(300);
  // v6.18.40: 見えている範囲（横スクロール位置）。目盛り・波形は見えている付近だけ描く（長い動画で高倍率でも軽く・間引かない）
  const [scrollLeftPx, setScrollLeftPx] = useState(0);
  const scrollRafRef = useRef(0);

  const duration = Math.max(0.1, audioData?.duration || 1);
  durationRef.current = duration;
  // v6.18.10: クリップ項目から呼ぶ操作（常に最新の関数・状態を参照する）
  const clipActionsRef = useRef({});
  clipActionsRef.current = { multiSelectMode, onToggleSelectClip, startTimelineDrag, setSelectedClipId, setCurrentTime };
  const timelineZoomRef = useRef(1);
  timelineZoomRef.current = timelineZoom;
  useEffect(
    () =>
      playheadBus.subscribe((t, live) => {
        const el = playheadLineRef.current;
        if (el) el.style.left = `${(t / durationRef.current) * 100}%`;
        // v6.18.9: 再生中の自動スクロールもバスで行う（画面全体の更新は0.5秒ごとになったため）
        const sc = scrollContainerRef.current;
        const zoom = timelineZoomRef.current;
        if (!live || !sc || zoom <= 1.05) return;
        const totalW = sc.clientWidth * zoom;
        const px = (t / durationRef.current) * totalW;
        if (px < sc.scrollLeft + 24 || px > sc.scrollLeft + sc.clientWidth - 32) {
          sc.scrollLeft = Math.max(0, Math.min(totalW - sc.clientWidth, px - sc.clientWidth * 0.35));
        }
      }),
    []
  );
  const beatDur = 60 / Math.max(40, bpm || 128);
  const sixteenthDur = beatDur / 4;
  const offset = beatOffset || 0;

  // v6.18.40: 最大倍率は「1秒あたり160px（120BPMで1/16拍＝20px）」まで拡大できる値。
  // 短い曲は従来どおり最低64倍。30分でも1/16拍まで見える（旧: 最大128倍＝30分だと1秒18px）。
  // タイムライン全体の幅は200万pxまで（ブラウザの要素幅の上限より十分小さい）。
  const zoomForPxPerSec = useCallback(
    (pps) => Math.max(1, Math.ceil((duration * pps) / Math.max(120, viewportWidth))),
    [duration, viewportWidth]
  );
  const maxZoom = useMemo(() => {
    const vw = Math.max(120, viewportWidth);
    return Math.max(64, Math.min(zoomForPxPerSec(160), Math.floor(2_000_000 / vw)));
  }, [zoomForPxPerSec, viewportWidth]);

  // Measure visible timeline scroll viewport width
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Center playhead in scroll viewport after zoom change
  useEffect(() => {
    if (!pendingCenterZoomRef.current) return;
    pendingCenterZoomRef.current = false;
    const el = scrollContainerRef.current;
    if (!el || !audioData) return;
    const totalW = el.clientWidth * timelineZoom;
    const playheadX = (currentTime / duration) * totalW;
    const targetScroll = Math.max(0, Math.min(totalW - el.clientWidth, playheadX - el.clientWidth * 0.45));
    el.scrollLeft = targetScroll;
  }, [timelineZoom, audioData, currentTime, duration]);

  // Keep playhead in view when jumping/nudging or playing at high zoom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !audioData || timelineZoom <= 1.05) return;
    const ratio = currentTime / duration;
    if (Math.abs(ratio - prevPlayheadRatioRef.current) < 0.0001) return;
    prevPlayheadRatioRef.current = ratio;

    const totalW = el.clientWidth * timelineZoom;
    const px = ratio * totalW;
    const leftBound = el.scrollLeft;
    const rightBound = el.scrollLeft + el.clientWidth;

    if (px < leftBound + 24 || px > rightBound - 32) {
      el.scrollLeft = Math.max(0, Math.min(totalW - el.clientWidth, px - el.clientWidth * 0.35));
    }
  }, [currentTime, duration, timelineZoom, audioData]);

  const applyZoomAnchored = useCallback(
    (nextZoomRaw) => {
      const clamped = Math.max(1, Math.min(maxZoom, Number(nextZoomRaw.toFixed(1))));
      pendingCenterZoomRef.current = true;
      setTimelineZoom(clamped);
    },
    [maxZoom, setTimelineZoom]
  );

  // Adaptive step zoom-in / zoom-out
  const handleStepZoomIn = () => {
    // v6.18.40: 64倍を超えたら1.5倍ずつ（長い動画でも数回で最大まで届く）
    if (timelineZoom >= 64) {
      applyZoomAnchored(timelineZoom * 1.5);
      return;
    }
    let step = 0.5;
    if (timelineZoom >= 32) step = 16;
    else if (timelineZoom >= 16) step = 8;
    else if (timelineZoom >= 8) step = 4;
    else if (timelineZoom >= 4) step = 2;
    else if (timelineZoom >= 2) step = 1;
    applyZoomAnchored(timelineZoom + step);
  };

  const handleStepZoomOut = () => {
    if (timelineZoom > 64) {
      applyZoomAnchored(Math.max(64, timelineZoom / 1.5));
      return;
    }
    let step = 0.5;
    if (timelineZoom > 32) step = 16;
    else if (timelineZoom > 16) step = 8;
    else if (timelineZoom > 8) step = 4;
    else if (timelineZoom > 4) step = 2;
    else if (timelineZoom > 2) step = 1;
    applyZoomAnchored(timelineZoom - step);
  };

  const handleCycleZoomPreset = () => {
    // v6.18.40: 長い動画（最大が128倍を超える）は「全体 / 1秒20px / 1秒60px / 最大」を加える
    const base = maxZoom > 128 ? [1, 8, 48, zoomForPxPerSec(20), zoomForPxPerSec(60), maxZoom] : [1, 8, 24, 48, maxZoom];
    const presets = base
      .filter((v) => v >= 1 && v <= maxZoom)
      .sort((a, b) => a - b)
      .filter((v, i, arr) => i === 0 || v > arr[i - 1] * 1.2);
    const next = presets.find((p) => p > timelineZoom + 0.1) ?? presets[0];
    applyZoomAnchored(next);
  };

  // 2-Finger Pinch-to-Zoom on mobile touchscreens
  const handleTouchStart = (e) => {
    if (e.touches && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) {
        pinchStateRef.current = {
          startDist: dist,
          startZoom: timelineZoom,
        };
      }
    }
  };

  const handleTouchMove = (e) => {
    if (pinchStateRef.current && e.touches && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scaleRatio = dist / Math.max(10, pinchStateRef.current.startDist);
      const targetZoom = pinchStateRef.current.startZoom * scaleRatio;
      applyZoomAnchored(targetZoom);
    }
  };

  const handleTouchEnd = (e) => {
    if (!e.touches || e.touches.length < 2) {
      pinchStateRef.current = null;
    }
  };

  // Compute adaptive grid lines (Bars / Beats / 16th-note subdivisions) + time ruler labels
  const totalTimelinePx = Math.max(240, viewportWidth * timelineZoom);
  const pxPerBeat = (beatDur / duration) * totalTimelinePx;

  // v6.18.40: 描く範囲＝見えている範囲の前後1画面ぶん（秒）
  const visT0 = Math.max(0, ((scrollLeftPx - viewportWidth) / totalTimelinePx) * duration);
  const visT1 = Math.min(duration, ((scrollLeftPx + viewportWidth * 2) / totalTimelinePx) * duration);
  const visKey = `${Math.floor(visT0 * 4)}|${Math.ceil(visT1 * 4)}`;

  const { gridLines, timeTicks } = useMemo(() => {
    const gLines = [];
    const tTicks = [];
    if (!audioData || beatDur <= 0.05) return { gridLines: gLines, timeTicks: tTicks };
    const [k0, k1] = visKey.split('|').map(Number);
    const winT0 = Math.max(0, k0 / 4);
    const winT1 = Math.min(duration, k1 / 4);

    // Determine finest grid division based on current pixel density
    // subDiv = 1 (bar only, every 4 beats), 4 (every beat), 16 (every 1/4 beat)
    let subDiv = 1;
    if (pxPerBeat >= 26) subDiv = 16;
    else if (pxPerBeat >= 6) subDiv = 4;

    const stepDur = subDiv === 1 ? beatDur * 4 : subDiv === 4 ? beatDur : sixteenthDur;
    const startIdx = Math.floor((winT0 - offset) / stepDur);
    const endIdx = Math.ceil((winT1 - offset) / stepDur);

    // Hard safety cap so DOM stays ultra-fast even on 20-minute tracks（v6.18.40: 見えている付近だけなので通常は間引かれない）
    const totalSteps = endIdx - startIdx;
    const stride = totalSteps > 1400 ? Math.ceil(totalSteps / 1400) : 1;

    for (let idx = startIdx; idx <= endIdx; idx += stride) {
      const t = offset + idx * stepDur;
      if (t < 0 || t > duration) continue;
      const pct = (t / duration) * 100;

      let level = 'sub';
      if (subDiv === 1) {
        level = 'bar';
      } else if (subDiv === 4) {
        level = ((idx % 4) + 4) % 4 === 0 ? 'bar' : 'beat';
      } else {
        const mod16 = ((idx % 16) + 16) % 16;
        if (mod16 === 0) level = 'bar';
        else if (mod16 % 4 === 0) level = 'beat';
        else level = 'sub';
      }

      gLines.push({ t, pct, level });
    }

    // Time ruler ticks every ~85px
    const pxPerSec = totalTimelinePx / duration;
    const rawSecStep = 85 / Math.max(0.5, pxPerSec);
    const niceSteps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
    const secStep = niceSteps.find((s) => s >= rawSecStep) || 120;
    const ts0 = Math.max(secStep, Math.ceil(winT0 / secStep) * secStep);
    for (let ts = ts0; ts < duration && ts <= winT1; ts += secStep) {
      tTicks.push({
        t: ts,
        pct: (ts / duration) * 100,
        label: secStep < 1 ? `${ts.toFixed(1)}s` : formatRulerTime(ts),
      });
    }

    return { gridLines: gLines, timeTicks: tTicks };
  }, [audioData, beatDur, sixteenthDur, offset, duration, pxPerBeat, totalTimelinePx, visKey]);

  // v6.18.40: 波形は見えている付近だけ、1本2px以上になるようにまとめて描く（長い音源で数千本のdivを作らない）
  const waveBars = useMemo(() => {
    const peaks = audioData?.peaks || [];
    const n = peaks.length;
    if (!n) return [];
    const [k0, k1] = visKey.split('|').map(Number);
    const winT0 = Math.max(0, k0 / 4);
    const winT1 = Math.min(duration, k1 / 4);
    const i0 = Math.max(0, Math.floor((winT0 / duration) * n));
    const i1 = Math.min(n, Math.ceil((winT1 / duration) * n));
    const pxPerPeak = totalTimelinePx / n;
    const group = Math.max(1, Math.ceil(2 / Math.max(0.0001, pxPerPeak)));
    const bars = [];
    for (let i = i0 - (i0 % group); i < i1; i += group) {
      let m = 0;
      for (let j = i; j < Math.min(n, i + group); j++) if (peaks[j] > m) m = peaks[j];
      bars.push({ key: i, left: (i / n) * 100, width: (Math.min(group, n - i) / n) * 100, h: Math.max(10, m * 100) });
    }
    return bars;
  }, [audioData, duration, totalTimelinePx, visKey]);

  // Precompute sub-row layouts per lane so overlapping clips stack cleanly instead of hiding each other
  const laneLayouts = useMemo(() => {
    const layouts = {};
    for (let laneIdx = 0; laneIdx < 4; laneIdx++) {
      const laneClips = clips.filter((c) => c.lane === laneIdx);
      layouts[laneIdx] = computeLaneSubRows(laneClips);
    }
    return layouts;
  }, [clips]);

  const activeIdsSet = useMemo(() => {
    const s = new Set(selectedClipIds || []);
    if (selectedClipId) s.add(selectedClipId);
    return s;
  }, [selectedClipIds, selectedClipId]);

  const activeGroupCount = activeIdsSet.size;
  const selectedHasGroup = Boolean(selectedClip?.groupId);

  const canSplit =
    Boolean(selectedClip) &&
    currentTime > selectedClip.startTime + 0.05 &&
    currentTime < selectedClip.endTime - 0.05;

  // v6.18.39: 2段目（選択中クリップ）のキーフレーム表示
  const kfTotal = Array.isArray(keyframeTimes) ? keyframeTimes.length : 0;
  const onKfIdx = kfTotal > 0 ? keyframeTimes.findIndex((t) => Math.abs(t - currentTime) < 0.05) : -1;
  const hasPrevKf = kfTotal > 0 && keyframeTimes.some((t) => t < currentTime - 0.01);
  const hasNextKf = kfTotal > 0 && keyframeTimes.some((t) => t > currentTime + 0.01);
  const playheadInSelected = Boolean(selectedClip) && currentTime >= selectedClip.startTime - 0.001 && currentTime <= selectedClip.endTime + 0.001;

  const hasAnyMuteOrSoloOrLock =
    mutedLanes.some(Boolean) || soloLanes.some(Boolean) || lockedLanes.some(Boolean);

  return html`
    <div className="w-full max-w-3xl mx-auto px-2 pb-2">
      <div className="rounded-xl bg-zinc-900 border border-zinc-800 overflow-hidden">
        <!-- v6.18.39: 2段構成。1段目＝全体の操作と表示（クリップ選択・再生位置・複数選択・ズーム）、2段目＝選択中のクリップの操作 -->
        <div className="px-2 py-1 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick=${onSelectPrevClip}
              disabled=${clips.length === 0}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200"
              title="前のクリップを選択"
            >
              <${Icons.ChevronLeft} className="w-3.5 h-3.5" />
            </button>
            <button
              onClick=${onSelectNextClip}
              disabled=${clips.length === 0}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200"
              title="次のクリップを選択"
            >
              <${Icons.ChevronRight} className="w-3.5 h-3.5" />
            </button>

            <button
              onClick=${() => onNudgePlayhead(-1)}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-mono text-zinc-300"
              title="1/16拍戻る"
            >
              -1/16
            </button>
            <button
              onClick=${() => onNudgePlayhead(1)}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-mono text-zinc-300"
              title="1/16拍進む"
            >
              +1/16
            </button>

            <button
              onClick=${() => setMultiSelectMode?.((v) => !v)}
              className=${`px-1.5 py-0.5 rounded border text-[11px] font-semibold flex items-center gap-1 ${
                multiSelectMode
                  ? 'bg-violet-600 border-violet-400 text-white shadow'
                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-violet-200'
              }`}
              title="複数選択：タップで複数クリップを追加/解除選択"
            >
              <${Icons.CheckSquare} className="w-3 h-3" />
              <span className="hidden sm:inline">複数選択</span>
              ${activeGroupCount > 1 && html`<span className="font-mono">${activeGroupCount}</span>`}
            </button>

            <button
              onClick=${onSelectFromPlayheadOnward}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium text-emerald-300"
              title="現在の再生位置より後ろの全クリップを一括選択"
            >
              以降全選択
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            ${hasAnyMuteOrSoloOrLock && html`
              <button
                onClick=${onResetTrackStates}
                className="px-1.5 py-0.5 rounded bg-rose-950/70 border border-rose-700/50 text-[10px] text-rose-200"
                title="全レーンのミュート・ソロ・ロック解除"
              >
                全解除
              </button>
            `}

            <!-- 1-Tap Zoom Quick Presets -->
            <div className="hidden sm:flex items-center gap-0.5 mr-0.5">
              ${[1, 16, 32].map((pz) => html`
                <button
                  key=${pz}
                  onClick=${() => applyZoomAnchored(pz)}
                  className=${`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                    Math.abs(timelineZoom - pz) < 0.2
                      ? 'bg-sky-500/20 border-sky-500 text-sky-300 font-bold'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  ${pz}x
                </button>
              `)}
            </div>

            <button
              onClick=${handleStepZoomOut}
              disabled=${timelineZoom <= 1}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-300"
              title="タイムライン縮小"
            >
              <${Icons.ZoomOut} className="w-3.5 h-3.5" />
            </button>
            <button
              onClick=${handleCycleZoomPreset}
              className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 hover:border-sky-500 text-[10px] font-mono text-sky-300 min-w-[38px] text-center"
              title="タップでズーム倍率切替 (1x / 8x / 24x / 48x / 最大)"
            >
              ${timelineZoom >= 10 ? `${Math.round(timelineZoom)}x` : `${timelineZoom.toFixed(1)}x`}
            </button>
            <button
              onClick=${handleStepZoomIn}
              disabled=${timelineZoom >= maxZoom}
              className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-300"
              title=${`タイムライン拡大 (最大 ${maxZoom}x)`}
            >
              <${Icons.ZoomIn} className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="px-2 py-1 bg-zinc-950/60 border-b border-zinc-800">
          <div className="flex flex-wrap items-center gap-1">
            <div className="flex items-center rounded bg-zinc-800 border border-zinc-700">
              <button
                onClick=${() => onJumpKeyframe?.(-1)}
                disabled=${!selectedClip || !hasPrevKf}
                className="px-1 py-0.5 hover:bg-zinc-700 disabled:opacity-35 text-sky-300 flex items-center"
                title="前のキーフレームへ"
              >
                <${Icons.ChevronLeft} className="w-3.5 h-3.5" />
              </button>
              <span
                className=${`px-1 text-[10px] font-mono flex items-center gap-0.5 ${onKfIdx >= 0 ? 'text-sky-200' : 'text-zinc-400'}`}
                title="選択中クリップのキーフレーム（現在位置の番号 / 総数）"
              >
                <${Icons.Diamond} className=${`w-2.5 h-2.5 ${onKfIdx >= 0 ? 'text-sky-300' : ''}`} />
                ${selectedClip ? `${onKfIdx >= 0 ? onKfIdx + 1 : '-'}/${kfTotal}` : '-'}
              </span>
              <button
                onClick=${() => onJumpKeyframe?.(1)}
                disabled=${!selectedClip || !hasNextKf}
                className="px-1 py-0.5 hover:bg-zinc-700 disabled:opacity-35 text-sky-300 flex items-center"
                title="次のキーフレームへ"
              >
                <${Icons.ChevronRight} className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick=${onAddKeyframe}
              disabled=${!selectedClip || !playheadInSelected}
              className="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 disabled:opacity-35 text-[11px] font-semibold text-white flex items-center gap-1"
              title="現在位置にキーフレームを打つ（既にあれば今の値で更新）"
            >
              <${Icons.Diamond} className="w-3 h-3" />
              <span>KF打刻</span>
            </button>
            <button
              onClick=${guardDelete(onRemoveKeyframe)}
              data-del-guard="1"
              disabled=${!selectedClip || onKfIdx < 0}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[11px] text-zinc-300"
              title="現在位置のキーフレームを削除"
            >
              KF削除
            </button>

            <span className="w-px h-4 bg-zinc-800 mx-0.5" />

            <button
              onClick=${onSplitClip}
              disabled=${!canSplit}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[11px] font-medium flex items-center gap-1 text-amber-300"
              title="再生ヘッド位置で選択クリップを分割"
            >
              <${Icons.Scissors} className="w-3 h-3" />
              <span>分割</span>
            </button>

            <button
              onClick=${onDuplicateClip}
              disabled=${!selectedClip}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[11px] font-medium flex items-center gap-1 text-sky-300"
              title="選択クリップを複製"
            >
              <${Icons.Copy} className="w-3 h-3" />
              <span>複製</span>
            </button>

            <button
              onClick=${onSelectGroupOrSameTime}
              disabled=${!selectedClip}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[11px] font-medium flex items-center gap-1 text-amber-200"
              title="同刻一括：同じグループ、または同じ時間帯のルビ・歌詞・訳・背景をまとめて選択"
            >
              <${Icons.Layers} className="w-3 h-3" />
              <span className="hidden sm:inline">同刻一括</span>
            </button>

            ${activeGroupCount >= 2 && html`
              <button
                onClick=${onGroupSelected}
                className="px-1.5 py-0.5 rounded bg-violet-600 hover:bg-violet-500 text-[11px] font-bold flex items-center gap-1 text-white"
                title="グループ化：選択中の複数クリップをまとめる"
              >
                <${Icons.Link2} className="w-3 h-3" />
                <span className="hidden sm:inline">グループ化</span>
              </button>
            `}

            ${selectedHasGroup && html`
              <button
                onClick=${onUngroupSelected}
                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-rose-950 border border-violet-500/50 text-[11px] font-medium flex items-center gap-1 text-violet-300"
                title="グループ解除"
              >
                <${Icons.Unlink2} className="w-3 h-3" />
                <span className="hidden sm:inline">解除</span>
              </button>
            `}
          </div>
        </div>

        <!-- Main Track Area (Fixed left header + horizontally scrollable zoomed timeline) -->
        <div className="flex">
          <!-- Left Fixed Lane Controls -->
          <div className="w-28 shrink-0 bg-zinc-900 border-r border-zinc-800 divide-y divide-zinc-800 z-10">
            <div className="h-9 px-2 flex flex-col justify-center bg-zinc-950/80">
              <span className="text-[10px] font-mono text-zinc-400 leading-tight">WAVEFORM</span>
              <span className="text-[9px] font-mono text-zinc-500 leading-tight">
                {${pxPerBeat >= 26 ? '1/16拍目盛' : pxPerBeat >= 6 ? '1拍目盛' : '1小節目盛'}}
              </span>
            </div>
            ${[3, 2, 1, 0].map((laneIdx) => html`
              <div
                key=${laneIdx}
                onClick=${() => setActiveLane(laneIdx)}
                className=${`h-12 px-1.5 flex items-center justify-between cursor-pointer ${
                  activeLane === laneIdx ? 'bg-zinc-800/90' : ''
                }`}
              >
                <div className="flex items-center gap-1 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style=${{ backgroundColor: LANE_COLORS[laneIdx] }}
                  />
                  <span className="text-[10px] font-bold tracking-tight truncate">${LANE_NAMES[laneIdx]}</span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick=${(e) => {
                      e.stopPropagation();
                      setSoloLanes((s) => s.map((v, i) => (i === laneIdx ? !v : v)));
                    }}
                    className=${`w-4 h-4 rounded text-[9px] font-bold flex items-center justify-center ${
                      soloLanes[laneIdx]
                        ? 'bg-amber-500 text-black'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                    title="ソロ表示"
                  >
                    S
                  </button>
                  <button
                    onClick=${(e) => {
                      e.stopPropagation();
                      setMutedLanes((m) => m.map((v, i) => (i === laneIdx ? !v : v)));
                    }}
                    className="p-0.5 text-zinc-400 hover:text-white"
                    title="表示/非表示"
                  >
                    ${mutedLanes[laneIdx]
                      ? html`<${Icons.EyeOff} className="w-3 h-3 text-rose-400" />`
                      : html`<${Icons.Eye} className="w-3 h-3" />`}
                  </button>
                  <button
                    onClick=${(e) => {
                      e.stopPropagation();
                      setLockedLanes((l) => l.map((v, i) => (i === laneIdx ? !v : v)));
                    }}
                    className="p-0.5 text-zinc-400 hover:text-white"
                    title="編集ロック"
                  >
                    ${lockedLanes[laneIdx]
                      ? html`<${Icons.Lock} className="w-3 h-3 text-amber-400" />`
                      : html`<${Icons.Unlock} className="w-3 h-3" />`}
                  </button>
                </div>
              </div>
            `)}
          </div>

          <!-- Right Scrollable Timeline Canvas -->
          <div
            ref=${scrollContainerRef}
            onScroll=${(e) => {
              const el = e.currentTarget;
              if (scrollRafRef.current) return;
              scrollRafRef.current = requestAnimationFrame(() => {
                scrollRafRef.current = 0;
                // 半画面単位に丸めて、その境目をまたいだときだけ描き直す（再生中の自動スクロールで毎フレーム描き直さない）
                const half = Math.max(60, el.clientWidth / 2);
                setScrollLeftPx(Math.floor(el.scrollLeft / half) * half);
              });
            }}
            onTouchStart=${handleTouchStart}
            onTouchMove=${handleTouchMove}
            onTouchEnd=${handleTouchEnd}
            className="flex-1 overflow-x-auto relative bg-zinc-950/70"
            style=${{ scrollbarGutter: 'stable' }}
          >
            <div
              ref=${timelineRef}
              onPointerMove=${handleTimelinePointerMove}
              onPointerUp=${handleTimelinePointerUp}
              onPointerDown=${handleScrubTimeline}
              style=${{ width: `calc(${timelineZoom * 100}% - 1px)` }}
              className="relative touch-pan-x select-none"
            >
              <!-- Waveform & Time Ruler Header Strip -->
              <div className="h-9 bg-zinc-950 border-b border-zinc-800 relative cursor-pointer flex items-end">
                ${waveBars.map((b) => html`
                  <div
                    key=${b.key}
                    style=${{ left: `${b.left}%`, width: `calc(${b.width}% - 1px)`, height: `${b.h}%` }}
                    className="absolute bottom-0 bg-rose-500/45 rounded-t-[1px] pointer-events-none"
                  />
                `)}

                <!-- Time Ruler Ticks -->
                <${TimelineRulerTicks} timeTicks=${timeTicks} />

                <span className="sticky left-2 top-1 text-[10px] font-mono text-zinc-300 bg-zinc-950/75 px-1 rounded truncate max-w-[70%] pointer-events-none">
                  ${audioData?.name || 'LOADING...'}
                </span>

                ${loopRange && audioData && html`
                  <div
                    style=${{
                      left: `${(loopRange.start / duration) * 100}%`,
                      width: `${Math.max(0.2, ((loopRange.end - loopRange.start) / duration) * 100)}%`,
                    }}
                    className="absolute top-0 bottom-0 bg-emerald-500/20 border-x border-emerald-400 pointer-events-none"
                  />
                `}
              </div>

              <!-- Adaptive Bar / Beat / 16th-Note Vertical Grid Lines -->
              <${TimelineGridLines} gridLines=${gridLines} />

              <!-- 4 Track Lanes -->
              ${[3, 2, 1, 0].map((laneIdx) => {
                const subLayoutMap = laneLayouts[laneIdx] || new Map();
                return html`
                  <div key=${laneIdx} className="h-12 border-b border-zinc-800/70 relative">
                    ${audioData &&
                      clips
                        .filter((c) => c.lane === laneIdx)
                        .map((clip) => {
                          const subInfo = subLayoutMap.get(clip.id) || { subIndex: 0, subTotal: 1 };
                          const isPrimarySel = clip.id === selectedClipId;
                          return html`
                            <${TimelineClipItem}
                              key=${clip.id}
                              clip=${clip}
                              laneIdx=${laneIdx}
                              duration=${duration}
                              isPrimarySel=${isPrimarySel}
                              isMultiSel=${activeIdsSet.has(clip.id)}
                              asset=${deckMap[clip.assetId]}
                              subIndex=${subInfo.subIndex}
                              subTotal=${subInfo.subTotal}
                              locked=${Boolean(lockedLanes[laneIdx])}
                              groupLabel=${clip.groupId ? groupNames?.[clip.groupId] || '' : ''}
                              deckMapForSel=${isPrimarySel ? deckMap : null}
                              actions=${clipActionsRef}
                            />
                          `;
                        })}
                  </div>
                `;
              })}

              <!-- Playhead Line -->
              ${audioData && html`
                <div
                  ref=${playheadLineRef}
                  style=${{ left: `${((playheadBus.live ? playheadBus.t : currentTime) / duration) * 100}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-rose-500 pointer-events-none z-30"
                />
              `}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}
