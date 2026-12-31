import React, { useRef, useEffect, useState, useMemo, useCallback } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { LANE_NAMES, LANE_COLORS } from './renderer.js?ver=8.4.2';

const html = htm.bind(React.createElement);

function formatClock(sec) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatOffsetLabel(delta) {
  if (Math.abs(delta) < 0.005) return '0秒前に調整';
  const sign = delta < 0 ? '前に調整' : '後ろに調整';
  return `${Math.abs(delta).toFixed(2)}秒${sign}`;
}

export function TimingSyncModal({
  isOpen,
  onClose,
  audioData,
  clips,
  deckMap,
  groupNames = {},
  sceneGroups = [],
  lockedLanes,
  setLockedLanes,
  selectedClipId,
  setSelectedClipId,
  selectedClipIds,
  setSelectedClipIds,
  currentTime,
  setCurrentTime,
  isPlaying,
  playbackRate,
  setPlaybackRate,
  onPlayFromTime,
  onTogglePlay,
  onCommitClips,
  onSaveProjectZip,
}) {
  const stripRef = useRef(null);
  const dragRef = useRef(null);
  const baselineStartsRef = useRef(new Map());
  const [rippleFollowing, setRippleFollowing] = useState(false);
  const [rippleOnlySameLane, setRippleOnlySameLane] = useState(false);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(76);
  const [lastActionNote, setLastActionNote] = useState('');

  // v4.12.2 Target Filter: 'all' | 'clipGroup' | 'sceneGroup'
  const [filterMode, setFilterMode] = useState('all');
  const [selectedClipGroupId, setSelectedClipGroupId] = useState('');
  const [selectedSceneGroupId, setSelectedSceneGroupId] = useState('');

  const duration = Math.max(0.1, audioData?.duration || 1);

  // Build available Clip Groups from current clips
  const availableClipGroups = useMemo(() => {
    const map = new Map();
    (clips || []).forEach((c) => {
      if (!c.groupId) return;
      if (!map.has(c.groupId)) {
        map.set(c.groupId, {
          id: c.groupId,
          name: groupNames?.[c.groupId] || c.groupId,
          count: 0,
          minStart: c.startTime,
          maxEnd: c.endTime,
        });
      }
      const g = map.get(c.groupId);
      g.count += 1;
      if (c.startTime < g.minStart) g.minStart = c.startTime;
      if (c.endTime > g.maxEnd) g.maxEnd = c.endTime;
    });
    return Array.from(map.values()).sort((a, b) => a.minStart - b.minStart);
  }, [clips, groupNames]);

  // Build available Scene Groups with clip counts & time spans
  const availableSceneGroups = useMemo(() => {
    const grpMap = new Map(availableClipGroups.map((g) => [g.id, g]));
    return (sceneGroups || []).map((sg) => {
      const validIds = (sg.groupIds || []).filter((id) => grpMap.has(id));
      const matched = validIds.map((id) => grpMap.get(id));
      const count = matched.reduce((sum, g) => sum + g.count, 0);
      const minStart = matched.length > 0 ? Math.min(...matched.map((g) => g.minStart)) : 0;
      const maxEnd = matched.length > 0 ? Math.max(...matched.map((g) => g.maxEnd)) : 0;
      return {
        id: sg.id,
        name: sg.name || sg.id,
        groupIds: validIds,
        groupCount: validIds.length,
        count,
        minStart,
        maxEnd,
      };
    });
  }, [sceneGroups, availableClipGroups]);

  // Active group ID filter Set (null when filterMode === 'all')
  const activeFilterGroupSet = useMemo(() => {
    if (filterMode === 'clipGroup' && selectedClipGroupId) {
      return new Set([selectedClipGroupId]);
    }
    if (filterMode === 'sceneGroup' && selectedSceneGroupId) {
      const sg = availableSceneGroups.find((s) => s.id === selectedSceneGroupId);
      return sg ? new Set(sg.groupIds) : new Set();
    }
    return null;
  }, [filterMode, selectedClipGroupId, selectedSceneGroupId, availableSceneGroups]);

  const matchesFilter = useCallback(
    (clip) => {
      if (!clip || lockedLanes[clip.lane]) return false;
      if (activeFilterGroupSet) {
        return Boolean(clip.groupId && activeFilterGroupSet.has(clip.groupId));
      }
      return true;
    },
    [lockedLanes, activeFilterGroupSet]
  );

  // Filtered unlocked clips, sorted chronologically
  const unlockedClips = useMemo(() => {
    return (clips || [])
      .filter(matchesFilter)
      .sort((a, b) => a.startTime - b.startTime || a.lane - b.lane);
  }, [clips, matchesFilter]);

  // Capture baseline startTimes when modal opens so user can see "X秒前に調整" per clip
  useEffect(() => {
    if (isOpen) {
      const map = new Map();
      clips.forEach((c) => map.set(c.id, c.startTime));
      baselineStartsRef.current = map;
      setLastActionNote('');
    }
  }, [isOpen]);

  // Keep selected clip/scene group IDs valid if lists change
  useEffect(() => {
    if (filterMode === 'clipGroup' && selectedClipGroupId && !availableClipGroups.some((g) => g.id === selectedClipGroupId)) {
      setSelectedClipGroupId(availableClipGroups[0]?.id || '');
    }
    if (filterMode === 'sceneGroup' && selectedSceneGroupId && !availableSceneGroups.some((s) => s.id === selectedSceneGroupId)) {
      setSelectedSceneGroupId(availableSceneGroups[0]?.id || '');
    }
  }, [filterMode, selectedClipGroupId, selectedSceneGroupId, availableClipGroups, availableSceneGroups]);

  // Ensure a clip within the current filter is selected when opening or changing filter
  useEffect(() => {
    if (!isOpen) return;
    if (!selectedClipId || !unlockedClips.some((c) => c.id === selectedClipId)) {
      const near =
        unlockedClips.find((c) => currentTime >= c.startTime && currentTime <= c.endTime) ||
        unlockedClips.find((c) => c.startTime >= currentTime) ||
        unlockedClips[0];
      if (near) {
        setSelectedClipId(near.id);
        setSelectedClipIds([near.id]);
      }
    }
  }, [isOpen, unlockedClips, selectedClipId, currentTime, setSelectedClipId, setSelectedClipIds]);

  const activeClip = useMemo(() => {
    return unlockedClips.find((c) => c.id === selectedClipId) || unlockedClips[0] || null;
  }, [unlockedClips, selectedClipId]);

  const activeLabel = useMemo(() => {
    if (!activeClip) return '対象クリップなし';
    const asset = deckMap?.[activeClip.assetId];
    return activeClip.textStyle?.text
      ? activeClip.textStyle.text.replace(/\r?\n/g, ' ')
      : asset?.name || activeClip.id;
  }, [activeClip, deckMap]);

  // Jump playhead & select first clip when user switches Clip Group or Scene Group filter
  const jumpToFilteredGroupStart = useCallback(
    (groupIdSet) => {
      if (!groupIdSet || groupIdSet.size === 0) return;
      const matched = (clips || [])
        .filter((c) => !lockedLanes[c.lane] && c.groupId && groupIdSet.has(c.groupId))
        .sort((a, b) => a.startTime - b.startTime || a.lane - b.lane);
      if (matched.length > 0) {
        setSelectedClipId(matched[0].id);
        setSelectedClipIds([matched[0].id]);
        setCurrentTime?.(matched[0].startTime);
      }
    },
    [clips, lockedLanes, setSelectedClipId, setSelectedClipIds, setCurrentTime]
  );

  // Determine which clips move together when adjusting `targetClip` (respecting active filter!)
  const resolveMoveTargets = useCallback(
    (targetClip, allClips) => {
      if (!targetClip) return [];
      const ids = new Set([targetClip.id]);

      if (targetClip.groupId) {
        allClips.forEach((c) => {
          if (matchesFilter(c) && c.groupId === targetClip.groupId) ids.add(c.id);
        });
      }
      if (Array.isArray(selectedClipIds) && selectedClipIds.includes(targetClip.id)) {
        selectedClipIds.forEach((id) => {
          const found = allClips.find((c) => c.id === id);
          if (found && matchesFilter(found)) ids.add(id);
        });
      }

      // Same-timestamp stacked subtitles (within current filter)
      allClips.forEach((c) => {
        if (matchesFilter(c) && Math.abs(c.startTime - targetClip.startTime) < 0.02) {
          ids.add(c.id);
        }
      });

      if (rippleFollowing) {
        allClips.forEach((c) => {
          if (!matchesFilter(c)) return;
          if (rippleOnlySameLane && c.lane !== targetClip.lane) return;
          if (c.startTime >= targetClip.startTime - 0.01) {
            ids.add(c.id);
          }
        });
      }

      return Array.from(ids);
    },
    [matchesFilter, selectedClipIds, rippleFollowing, rippleOnlySameLane]
  );

  // Resolve same-timestamp stacked clips for synchronized left/right trimming (within current filter)
  const resolveTrimTargets = useCallback(
    (targetClip, allClips) => {
      if (!targetClip) return [];
      const ids = new Set([targetClip.id]);
      if (targetClip.groupId) {
        allClips.forEach((c) => {
          if (matchesFilter(c) && c.groupId === targetClip.groupId) ids.add(c.id);
        });
      }
      allClips.forEach((c) => {
        if (
          matchesFilter(c) &&
          Math.abs(c.startTime - targetClip.startTime) < 0.02 &&
          Math.abs(c.endTime - targetClip.endTime) < 0.02
        ) {
          ids.add(c.id);
        }
      });
      return Array.from(ids);
    },
    [matchesFilter]
  );

  // Core shift function + INSTANT playback from the newly moved clip's head!
  const shiftAndAudition = useCallback(
    (targetClip, rawDeltaSec, { autoPlay = true } = {}) => {
      if (!targetClip || !audioData) return;
      const moveIds = resolveMoveTargets(targetClip, clips);
      const moveSet = new Set(moveIds);
      const targets = clips.filter((c) => moveSet.has(c.id));
      if (targets.length === 0) return;

      const minStart = Math.min(...targets.map((c) => c.startTime));
      const maxEnd = Math.max(...targets.map((c) => c.endTime));
      const clampedDelta = Math.max(-minStart, Math.min(duration - maxEnd, rawDeltaSec));

      const nextHeadTime = Math.max(0, Math.min(duration - 0.05, targetClip.startTime + clampedDelta));

      if (Math.abs(clampedDelta) >= 0.0005) {
        onCommitClips((prev) =>
          prev.map((c) => {
            if (!moveSet.has(c.id)) return c;
            return {
              ...c,
              startTime: Number((c.startTime + clampedDelta).toFixed(4)),
              endTime: Number((c.endTime + clampedDelta).toFixed(4)),
            };
          })
        );
        const signStr = clampedDelta > 0 ? `+${clampedDelta.toFixed(2)}s` : `${clampedDelta.toFixed(2)}s`;
        setLastActionNote(`${targets.length}個を ${signStr} 移動 → ${nextHeadTime.toFixed(2)}s から再生`);
      }

      if (autoPlay) {
        onPlayFromTime?.(nextHeadTime);
      }
    },
    [audioData, clips, duration, resolveMoveTargets, onCommitClips, onPlayFromTime]
  );

  // Auto-scroll strip so playhead stays centered smoothly when not dragging
  useEffect(() => {
    if (!isOpen) return;
    const el = stripRef.current;
    if (!el) return;
    const targetX = currentTime * zoomPxPerSec;
    const desiredScroll = Math.max(0, targetX - el.clientWidth * 0.45);
    if (!dragRef.current) {
      el.scrollLeft = desiredScroll;
    }
  }, [isOpen, currentTime, zoomPxPerSec]);

  if (!isOpen) return null;

  const totalWidthPx = Math.max(320, duration * zoomPxPerSec);
  const baselineStart = activeClip ? baselineStartsRef.current.get(activeClip.id) ?? activeClip.startTime : 0;
  const activeDeltaFromBaseline = activeClip ? activeClip.startTime - baselineStart : 0;
  const activeDur = activeClip ? Math.max(0.05, activeClip.endTime - activeClip.startTime) : 0;

  const tickStep = zoomPxPerSec >= 110 ? 1 : zoomPxPerSec >= 55 ? 5 : 10;
  const ticks = [];
  for (let t = 0; t <= duration; t += tickStep) {
    ticks.push(t);
  }

  // Dedicated Handle Pointer Down: mode = 'move' | 'trim-left' | 'trim-right'
  const handleGripPointerDown = (e, clip, mode) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedClipId(clip.id);
    setSelectedClipIds([clip.id]);

    const targetIds = mode === 'move' ? resolveMoveTargets(clip, clips) : resolveTrimTargets(clip, clips);
    const origMap = new Map();
    clips.forEach((c) => {
      if (targetIds.includes(c.id)) {
        origMap.set(c.id, { startTime: c.startTime, endTime: c.endTime });
      }
    });

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      clipId: clip.id,
      startClientX: e.clientX,
      origClipStart: clip.startTime,
      origClipEnd: clip.endTime,
      origMap,
      moved: false,
      lastDelta: 0,
    };
  };

  const handleGripPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const dx = e.clientX - d.startClientX;
    if (Math.abs(dx) > 2) d.moved = true;
    const rawDelta = dx / zoomPxPerSec;

    if (d.mode === 'move') {
      let minStart = Infinity;
      let maxEnd = -Infinity;
      d.origMap.forEach((v) => {
        if (v.startTime < minStart) minStart = v.startTime;
        if (v.endTime > maxEnd) maxEnd = v.endTime;
      });
      const clampedDelta = Math.max(-minStart, Math.min(duration - maxEnd, rawDelta));
      d.lastDelta = clampedDelta;

      onCommitClips(
        (prev) =>
          prev.map((c) => {
            const orig = d.origMap.get(c.id);
            if (!orig) return c;
            return {
              ...c,
              startTime: Number((orig.startTime + clampedDelta).toFixed(4)),
              endTime: Number((orig.endTime + clampedDelta).toFixed(4)),
            };
          }),
        { skipUndo: true }
      );
    } else if (d.mode === 'trim-left') {
      let minStart = Infinity;
      let maxAllowedDelta = Infinity;
      d.origMap.forEach((v) => {
        if (v.startTime < minStart) minStart = v.startTime;
        const maxD = v.endTime - v.startTime - 0.1;
        if (maxD < maxAllowedDelta) maxAllowedDelta = maxD;
      });
      const clampedDelta = Math.max(-minStart, Math.min(maxAllowedDelta, rawDelta));
      d.lastDelta = clampedDelta;

      onCommitClips(
        (prev) =>
          prev.map((c) => {
            const orig = d.origMap.get(c.id);
            if (!orig) return c;
            return {
              ...c,
              startTime: Number((orig.startTime + clampedDelta).toFixed(4)),
            };
          }),
        { skipUndo: true }
      );
    } else if (d.mode === 'trim-right') {
      let minAllowedDelta = -Infinity;
      let maxEnd = -Infinity;
      d.origMap.forEach((v) => {
        const minD = -(v.endTime - v.startTime - 0.1);
        if (minD > minAllowedDelta) minAllowedDelta = minD;
        if (v.endTime > maxEnd) maxEnd = v.endTime;
      });
      const clampedDelta = Math.max(minAllowedDelta, Math.min(duration - maxEnd, rawDelta));
      d.lastDelta = clampedDelta;

      onCommitClips(
        (prev) =>
          prev.map((c) => {
            const orig = d.origMap.get(c.id);
            if (!orig) return c;
            return {
              ...c,
              endTime: Number((orig.endTime + clampedDelta).toFixed(4)),
            };
          }),
        { skipUndo: true }
      );
    }
  };

  const handleGripPointerUp = (e) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    dragRef.current = null;

    if (d.mode === 'move') {
      const finalStart = Math.max(0, Math.min(duration - 0.05, d.origClipStart + d.lastDelta));
      if (d.moved && Math.abs(d.lastDelta) >= 0.005) {
        setLastActionNote(`${d.origMap.size}個を ${d.lastDelta > 0 ? '+' : ''}${d.lastDelta.toFixed(2)}s 移動 → 頭から再生`);
      }
      onPlayFromTime?.(finalStart);
    } else if (d.mode === 'trim-left') {
      const finalStart = Math.max(0, Math.min(d.origClipEnd - 0.1, d.origClipStart + d.lastDelta));
      if (d.moved && Math.abs(d.lastDelta) >= 0.005) {
        setLastActionNote(`開始位置を ${finalStart.toFixed(2)}s に伸縮 → 頭から再生`);
      }
      onPlayFromTime?.(finalStart);
    } else if (d.mode === 'trim-right') {
      const finalEnd = Math.max(d.origClipStart + 0.1, Math.min(duration, d.origClipEnd + d.lastDelta));
      const previewStart = Math.max(d.origClipStart, finalEnd - 1.5);
      if (d.moved && Math.abs(d.lastDelta) >= 0.005) {
        setLastActionNote(`終了位置を ${finalEnd.toFixed(2)}s に伸縮 → 末尾付近を再生`);
      }
      onPlayFromTime?.(previewStart);
    }
  };

  const handleStripTap = (e) => {
    const el = stripRef.current;
    if (!el || dragRef.current) return;
    const rect = el.getBoundingClientRect();
    const clickX = e.clientX - rect.left + el.scrollLeft;
    const tappedSec = Math.max(0, Math.min(duration - 0.05, clickX / zoomPxPerSec));
    onPlayFromTime?.(tappedSec);
  };

  const filterBadgeLabel =
    filterMode === 'clipGroup'
      ? `クリップG絞込 (${unlockedClips.length}件)`
      : filterMode === 'sceneGroup'
      ? `シーンG絞込 (${unlockedClips.length}件)`
      : `ロック解除のみ (${unlockedClips.length}件)`;

  return html`
    <div className="fixed inset-0 z-[100050] bg-zinc-950 text-zinc-100 flex flex-col justify-between p-2.5 sm:p-3 pt-[max(0.65rem,env(safe-area-inset-top))] pb-[max(0.65rem,env(safe-area-inset-bottom))] select-none overflow-y-auto">
      <!-- Top Header -->
      <div className="max-w-2xl w-full mx-auto space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <h2 className="text-sm sm:text-base font-bold tracking-wide text-white whitespace-nowrap">タイミング調整</h2>
            <span
              className=${`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap truncate ${
                filterMode === 'clipGroup'
                  ? 'bg-violet-950/80 border-violet-500/60 text-violet-200'
                  : filterMode === 'sceneGroup'
                  ? 'bg-fuchsia-950/80 border-fuchsia-500/60 text-fuchsia-200'
                  : 'bg-zinc-900 border-zinc-800 text-amber-300'
              }`}
            >
              ${filterBadgeLabel}
            </span>
          </div>
          <button
            onClick=${onClose}
            className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 whitespace-nowrap shrink-0"
          >
            閉じる
          </button>
        </div>

        <!-- Edit Target Filters: Lane Lock + Clip Group / Scene Group Filter -->
        <div className="bg-zinc-900/80 p-2 rounded-xl border border-zinc-800 space-y-1.5">
          <!-- Row 1: Lane Filter -->
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-zinc-400 mr-0.5 whitespace-nowrap">レーン:</span>
            ${[0, 1, 2, 3].map((laneIdx) => {
              const isLocked = Boolean(lockedLanes[laneIdx]);
              return html`
                <button
                  key=${laneIdx}
                  onClick=${() =>
                    setLockedLanes((prev) => prev.map((v, i) => (i === laneIdx ? !v : v)))
                  }
                  className=${`px-2 py-0.5 rounded-lg text-[10px] font-bold flex items-center gap-1 border transition-colors whitespace-nowrap ${
                    !isLocked
                      ? 'bg-zinc-800 border-zinc-600 text-white'
                      : 'bg-zinc-950 border-zinc-800/70 text-zinc-500'
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style=${{ backgroundColor: !isLocked ? LANE_COLORS[laneIdx] : '#52525b' }}
                  />
                  <span>${LANE_NAMES[laneIdx]}</span>
                  <span className="text-[9px]">${isLocked ? '🔒' : '対象'}</span>
                </button>
              `;
            })}
          </div>

          <!-- Row 2: Clip Group / Scene Group Filter (NEW v4.12.2) -->
          <div className="pt-1.5 border-t border-zinc-800/80 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-zinc-400 mr-0.5 whitespace-nowrap">絞込:</span>
              <button
                type="button"
                onClick=${() => setFilterMode('all')}
                className=${`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${
                  filterMode === 'all'
                    ? 'bg-amber-500 border-amber-400 text-zinc-950'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                すべて
              </button>
              <button
                type="button"
                disabled=${availableClipGroups.length === 0}
                onClick=${() => {
                  setFilterMode('clipGroup');
                  const nextId =
                    selectedClipGroupId && availableClipGroups.some((g) => g.id === selectedClipGroupId)
                      ? selectedClipGroupId
                      : availableClipGroups[0]?.id || '';
                  setSelectedClipGroupId(nextId);
                  if (nextId) jumpToFilteredGroupStart(new Set([nextId]));
                }}
                className=${`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap disabled:opacity-35 ${
                  filterMode === 'clipGroup'
                    ? 'bg-violet-600 border-violet-400 text-white shadow'
                    : 'bg-zinc-950 border-zinc-800 text-violet-200 hover:bg-zinc-800'
                }`}
              >
                クリップグループ (${availableClipGroups.length})
              </button>
              <button
                type="button"
                disabled=${availableSceneGroups.length === 0}
                onClick=${() => {
                  setFilterMode('sceneGroup');
                  const nextId =
                    selectedSceneGroupId && availableSceneGroups.some((s) => s.id === selectedSceneGroupId)
                      ? selectedSceneGroupId
                      : availableSceneGroups[0]?.id || '';
                  setSelectedSceneGroupId(nextId);
                  const sg = availableSceneGroups.find((s) => s.id === nextId);
                  if (sg && sg.groupIds.length > 0) jumpToFilteredGroupStart(new Set(sg.groupIds));
                }}
                className=${`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap disabled:opacity-35 ${
                  filterMode === 'sceneGroup'
                    ? 'bg-fuchsia-600 border-fuchsia-400 text-white shadow'
                    : 'bg-zinc-950 border-zinc-800 text-fuchsia-200 hover:bg-zinc-800'
                }`}
              >
                シーングループ (${availableSceneGroups.length})
              </button>
            </div>

            ${filterMode === 'clipGroup' && availableClipGroups.length > 0 && html`
              <div className="flex items-center gap-1.5">
                <select
                  value=${selectedClipGroupId}
                  onChange=${(e) => {
                    const nextId = e.target.value;
                    setSelectedClipGroupId(nextId);
                    if (nextId) jumpToFilteredGroupStart(new Set([nextId]));
                  }}
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-zinc-950 border border-violet-500/70 text-[11px] font-bold text-violet-100"
                >
                  ${availableClipGroups.map((g) => html`
                    <option key=${g.id} value=${g.id}>
                      ${g.name} (${g.count}件 / ${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s)
                    </option>
                  `)}
                </select>
                <button
                  type="button"
                  onClick=${() => selectedClipGroupId && jumpToFilteredGroupStart(new Set([selectedClipGroupId]))}
                  className="px-2 py-1 rounded-lg bg-violet-900/80 hover:bg-violet-800 border border-violet-500/60 text-[10px] font-bold text-violet-100 whitespace-nowrap shrink-0"
                  title="このグループの先頭へ移動"
                >
                  頭出し
                </button>
              </div>
            `}

            ${filterMode === 'sceneGroup' && availableSceneGroups.length > 0 && html`
              <div className="flex items-center gap-1.5">
                <select
                  value=${selectedSceneGroupId}
                  onChange=${(e) => {
                    const nextId = e.target.value;
                    setSelectedSceneGroupId(nextId);
                    const sg = availableSceneGroups.find((s) => s.id === nextId);
                    if (sg && sg.groupIds.length > 0) jumpToFilteredGroupStart(new Set(sg.groupIds));
                  }}
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-zinc-950 border border-fuchsia-500/70 text-[11px] font-bold text-fuchsia-100"
                >
                  ${availableSceneGroups.map((sg) => html`
                    <option key=${sg.id} value=${sg.id}>
                      ${sg.name} (${sg.groupCount}G・${sg.count}件 / ${sg.minStart.toFixed(1)}s〜${sg.maxEnd.toFixed(1)}s)
                    </option>
                  `)}
                </select>
                <button
                  type="button"
                  onClick=${() => {
                    const sg = availableSceneGroups.find((s) => s.id === selectedSceneGroupId);
                    if (sg && sg.groupIds.length > 0) jumpToFilteredGroupStart(new Set(sg.groupIds));
                  }}
                  className="px-2 py-1 rounded-lg bg-fuchsia-900/80 hover:bg-fuchsia-800 border border-fuchsia-500/60 text-[10px] font-bold text-fuchsia-100 whitespace-nowrap shrink-0"
                  title="このシーンの先頭へ移動"
                >
                  頭出し
                </button>
              </div>
            `}
          </div>
        </div>

        <!-- Active Clip Title & Offset Status -->
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-2.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-base sm:text-lg font-bold text-white truncate">
                ${activeLabel}
              </div>
              <div className="text-xs text-amber-300/90 font-mono mt-0.5">
                ${activeClip
                  ? `${LANE_NAMES[activeClip.lane]} / 開始 ${activeClip.startTime.toFixed(2)}s〜${activeClip.endTime.toFixed(2)}s (長さ ${activeDur.toFixed(2)}s / ${formatOffsetLabel(activeDeltaFromBaseline)})`
                  : '条件に一致するクリップがありません（上のレーン・グループ絞込を確認してください）'}
              </div>
            </div>
            ${lastActionNote && html`
              <span className="px-2 py-1 rounded bg-emerald-950/90 border border-emerald-700/60 text-[10px] text-emerald-200 shrink-0">
                ${lastActionNote}
              </span>
            `}
          </div>

          <!-- Play / Pause + Playback Speed Row -->
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/80">
            <div className="flex items-center gap-2">
              <button
                onClick=${onTogglePlay}
                className="w-9 h-9 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center text-white shadow"
                title="再生 / 一時停止"
              >
                ${isPlaying
                  ? html`<${Icons.Pause} className="w-4 h-4" />`
                  : html`<${Icons.Play} className="w-4 h-4 ml-0.5" />`}
              </button>
              <span className="font-mono text-sm font-bold text-zinc-200">
                ${formatClock(currentTime)}
                <span className="text-[11px] text-zinc-500 ml-1">(${currentTime.toFixed(2)}s)</span>
              </span>
            </div>

            <div className="flex items-center gap-1">
              ${[
                { label: '10%', rate: 0.1 },
                { label: '25%', rate: 0.25 },
                { label: '50%', rate: 0.5 },
                { label: '80%', rate: 0.8 },
                { label: '等速', rate: 1.0 },
              ].map((sp) => {
                const active = Math.abs(playbackRate - sp.rate) < 0.02;
                return html`
                  <button
                    key=${sp.label}
                    onClick=${() => setPlaybackRate(sp.rate)}
                    className=${`px-2 py-1 rounded-lg text-xs font-semibold border ${
                      active
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    ${sp.label}
                  </button>
                `;
              })}
            </div>
          </div>

          <!-- Precision Nudge Buttons (-0.1s / -0.01s / +0.01s / +0.1s) -> Instant Auto-Play from Head -->
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-zinc-800/80">
            <div className="grid grid-cols-4 gap-1.5 flex-1">
              ${[
                { label: '-0.1', delta: -0.1 },
                { label: '-0.01', delta: -0.01 },
                { label: '+0.01', delta: 0.01 },
                { label: '+0.1', delta: 0.1 },
              ].map((btn) => html`
                <button
                  key=${btn.label}
                  disabled=${!activeClip}
                  onClick=${() => shiftAndAudition(activeClip, btn.delta, { autoPlay: true })}
                  className="py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 border border-zinc-700 font-mono text-sm font-bold text-zinc-100"
                >
                  ${btn.label}
                </button>
              `)}
            </div>

            <button
              disabled=${!activeClip}
              onClick=${() => {
                if (!activeClip) return;
                setLockedLanes((prev) => prev.map((v, i) => (i === activeClip.lane ? true : v)));
              }}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 flex items-center gap-1 shrink-0"
              title="このレーンをロックして調整対象から外す"
            >
              <${Icons.Lock} className="w-3.5 h-3.5 text-amber-400" />
              <span>ロック</span>
            </button>
          </div>

          <!-- Action Links: 引く(-0.5s) / 寄る(+0.5s) / 今へ(Snap to Playhead) / 以降連動トグル / 保存 -->
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/80 text-xs">
            <div className="flex items-center gap-3">
              <button
                disabled=${!activeClip}
                onClick=${() => shiftAndAudition(activeClip, -0.5, { autoPlay: true })}
                className="py-1 text-zinc-300 hover:text-white disabled:opacity-40 font-semibold"
              >
                ◀ 引く(-0.5s)
              </button>
              <button
                disabled=${!activeClip}
                onClick=${() => shiftAndAudition(activeClip, 0.5, { autoPlay: true })}
                className="py-1 text-zinc-300 hover:text-white disabled:opacity-40 font-semibold"
              >
                寄る(+0.5s) ▶
              </button>
              <button
                disabled=${!activeClip}
                onClick=${() => {
                  if (!activeClip) return;
                  shiftAndAudition(activeClip, currentTime - activeClip.startTime, { autoPlay: true });
                }}
                className="px-2 py-1 rounded bg-emerald-600/25 border border-emerald-500/60 text-emerald-200 font-bold"
              >
                今へ
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick=${() => setRippleFollowing((v) => !v)}
                className=${`px-2 py-1 rounded border text-[11px] font-semibold ${
                  rippleFollowing
                    ? 'bg-violet-600 border-violet-400 text-white'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
                title="ONにすると動かしたクリップより後ろの対象クリップも一緒にスライドします"
              >
                ${rippleFollowing ? '以降も連動 ON' : 'この行だけ'}
              </button>

              <button
                onClick=${onSaveProjectZip}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-emerald-300 font-semibold"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Center Large Card Timeline Strip with Dedicated Touch-Safe Move & Trim Handles -->
      <div className="max-w-2xl w-full mx-auto my-1.5 flex-1 flex flex-col justify-center min-h-[230px]">
        <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-1 px-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
              <span className="px-1 rounded bg-sky-500/25 border border-sky-400/50">移動</span> 全体スライド
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
              <span className="px-1 rounded bg-amber-500/25 border border-amber-400/50">◀ ▶</span> 左右伸び縮み
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick=${() => setZoomPxPerSec((z) => Math.max(30, z - 20))}
              className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300"
            >
              -
            </button>
            <span className="font-mono text-[10px] text-zinc-400">${Math.round(zoomPxPerSec)}px/s</span>
            <button
              onClick=${() => setZoomPxPerSec((z) => Math.min(220, z + 20))}
              className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300"
            >
              +
            </button>
          </div>
        </div>

        <div
          ref=${stripRef}
          onPointerDown=${handleStripTap}
          className="relative w-full h-56 sm:h-60 rounded-2xl bg-zinc-900/90 border border-zinc-800 overflow-x-auto overflow-y-hidden shadow-inner touch-pan-x"
        >
          <div style=${{ width: `${totalWidthPx}px`, height: '100%' }} className="relative">
            <!-- Ruler Ticks -->
            ${ticks.map((t) => html`
              <div
                key=${t}
                style=${{ left: `${t * zoomPxPerSec}px` }}
                className="absolute top-0 bottom-0 border-l border-zinc-800/80 pl-1.5 pt-1 text-[10px] font-mono text-zinc-500 pointer-events-none"
              >
                ${formatClock(t)}
              </div>
            `)}

            <!-- Filtered Clip Cards with Dedicated Move Grip & Left/Right Stretch Handles -->
            ${unlockedClips.map((clip, idx) => {
              const leftPx = clip.startTime * zoomPxPerSec;
              const widthPx = Math.max(128, (clip.endTime - clip.startTime) * zoomPxPerSec - 4);
              const isSelected = activeClip?.id === clip.id;
              const asset = deckMap?.[clip.assetId];
              const titleText = clip.textStyle?.text
                ? clip.textStyle.text.replace(/\r?\n/g, ' ')
                : asset?.name || `CLIP ${idx + 1}`;
              const baseSt = baselineStartsRef.current.get(clip.id) ?? clip.startTime;
              const diff = clip.startTime - baseSt;
              const dur = Math.max(0.05, clip.endTime - clip.startTime);
              const grpName = clip.groupId ? groupNames?.[clip.groupId] || clip.groupId : '';

              return html`
                <div
                  key=${clip.id}
                  onClick=${(e) => {
                    e.stopPropagation();
                    setSelectedClipId(clip.id);
                    setSelectedClipIds([clip.id]);
                  }}
                  style=${{
                    left: `${leftPx}px`,
                    width: `${widthPx}px`,
                    borderColor: isSelected ? '#f43f5e' : LANE_COLORS[clip.lane],
                  }}
                  className=${`absolute top-7 bottom-3 rounded-xl border-2 flex flex-col justify-between overflow-hidden transition-colors ${
                    isSelected
                      ? 'bg-zinc-800/95 ring-2 ring-rose-500/40 z-20 shadow-lg'
                      : 'bg-zinc-950/95 hover:bg-zinc-900 z-10'
                  }`}
                >
                  <!-- TOP DEDICATED MOVE GRIP BAR (touch-none: grabbing here NEVER triggers screen scroll) -->
                  <div
                    onPointerDown=${(e) => handleGripPointerDown(e, clip, 'move')}
                    onPointerMove=${handleGripPointerMove}
                    onPointerUp=${handleGripPointerUp}
                    className="h-9 px-2 bg-sky-500/20 hover:bg-sky-500/30 active:bg-sky-500/45 border-b border-sky-400/40 flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing touch-none shrink-0"
                    title="ここを掴んで左右ドラッグで全体を前後に移動"
                  >
                    <div className="flex items-center gap-1 min-w-0 pointer-events-none">
                      <span
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold text-black shrink-0"
                        style=${{ backgroundColor: LANE_COLORS[clip.lane] }}
                      >
                        ${LANE_NAMES[clip.lane]}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/30 text-sky-200 text-[10px] font-bold tracking-wider whitespace-nowrap shrink-0">
                        ✥ 移動グリップ
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-sky-200 pointer-events-none shrink-0">
                      ${clip.startTime.toFixed(2)}s
                    </span>
                  </div>

                  <!-- MIDDLE SCROLLABLE AREA -->
                  <div className="flex-1 px-2.5 py-1.5 flex flex-col justify-center min-h-0">
                    ${grpName && html`
                      <div className="text-[9px] text-violet-300 font-semibold truncate mb-0.5">
                        G: ${grpName}
                      </div>
                    `}
                    <div className="text-sm font-bold text-white line-clamp-2 leading-snug">
                      ${titleText}
                    </div>
                    <div className="text-[10px] font-mono text-amber-300/90 mt-0.5 truncate">
                      長さ ${dur.toFixed(2)}s ・ ${formatOffsetLabel(diff)}
                    </div>
                  </div>

                  <!-- BOTTOM DEDICATED LEFT / RIGHT STRETCH HANDLES (touch-none) -->
                  <div className="h-9 grid grid-cols-2 border-t border-amber-400/35 bg-zinc-950/90 shrink-0">
                    <div
                      onPointerDown=${(e) => handleGripPointerDown(e, clip, 'trim-left')}
                      onPointerMove=${handleGripPointerMove}
                      onPointerUp=${handleGripPointerUp}
                      className="flex items-center justify-center gap-1 border-r border-zinc-800 bg-amber-500/15 hover:bg-amber-500/30 active:bg-amber-500/45 text-amber-200 text-[10px] font-bold cursor-ew-resize touch-none"
                      title="左端（開始位置）を掴んで伸縮"
                    >
                      <span>◀ 左伸縮</span>
                    </div>
                    <div
                      onPointerDown=${(e) => handleGripPointerDown(e, clip, 'trim-right')}
                      onPointerMove=${handleGripPointerMove}
                      onPointerUp=${handleGripPointerUp}
                      className="flex items-center justify-center gap-1 bg-amber-500/15 hover:bg-amber-500/30 active:bg-amber-500/45 text-amber-200 text-[10px] font-bold cursor-ew-resize touch-none"
                      title="右端（終了位置）を掴んで伸縮"
                    >
                      <span>右伸縮 ▶</span>
                    </div>
                  </div>
                </div>
              `;
            })}

            <!-- Center/Current Playhead Line -->
            <div
              style=${{ left: `${currentTime * zoomPxPerSec}px` }}
              className="absolute top-0 bottom-0 w-0.5 bg-rose-500 pointer-events-none z-30 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
            >
              <div className="w-2.5 h-2.5 rounded-full bg-rose-500 -translate-x-1 -translate-y-0.5" />
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom Helper Footer -->
      <div className="max-w-2xl w-full mx-auto text-center text-[11px] text-zinc-400">
        上部の「✥ 移動グリップ」で移動、下部の「◀ 左伸縮 / 右伸縮 ▶」で長さ変更（離すと即再生）。文字部分をなぞると画面スクロールできます。
      </div>
    </div>
  `;
}
