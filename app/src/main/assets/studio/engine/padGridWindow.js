/**
 * padGridWindow.js — deck pad-grid scroll-driven mount window.
 *
 * v6.20.12: decks up to PAD_GRID_PROGRESSIVE_THRESHOLD render in one
 * pass exactly as before. Larger decks originally mounted in chunks
 * (one chunk per animation frame) until every item was mounted.
 *
 * v6.20.24 EXPERIMENT (one variable): mounting stopped at the first
 * chunk (120 items). On a real phone that build SURVIVED: the
 * onechan-v2 project (1098 assets / 4440 clips) loaded, the auto-save
 * completed, the +80s survival checkpoints passed, and the tab stayed
 * alive (v6.20.25, 2026-12-14 11:03). Every earlier session had died
 * 30-60s after opening. The only substantive difference was the grid
 * cap, so the root cause is pinned to "full grid mount + decoding
 * the 480x640 thumbnails for every item" (audit estimate ~1.17MiB
 * decoded per item, ~1.26GiB across 1098 items).
 *
 * v6.20.26: the experiment cap becomes the production design. The
 * grid renders a lightweight placeholder cell for every item (same
 * aspect-[3/4] box, so the grid geometry and the total scroll height
 * are exactly preserved), but only the items inside a sliding window
 * around the visible range are fully mounted (card + <img>). The
 * window is driven by IntersectionObserver in inspector.js:
 *
 *   - at most PAD_GRID_WINDOW_MAX (360) cards are mounted at once;
 *   - the window covers the visible range plus PAD_GRID_WINDOW_BUFFER
 *     (120) items of prefetch on each side, so scrolling in either
 *     direction reaches every item, including the tail;
 *   - the window only shifts once the visible range comes within one
 *     chunk (PAD_GRID_CHUNK) of an edge, so it moves in chunk-sized
 *     steps instead of thrashing on every scroll event;
 *   - deck / group-filter changes restart the window at the top.
 *
 * Why placeholders instead of spacer-based virtualization: the grid
 * is a CSS grid whose row height depends on the column width, so a
 * spacer's pixel height would need measuring and would drift with
 * layout changes. Keeping one cell box per item preserves the scroll
 * geometry exactly with zero measurement, and the placeholder cells
 * are ~2 DOM nodes each with no <img>, so nothing decodes for
 * unmounted items.
 *
 * This module is dependency-free so the window arithmetic can be
 * unit-tested outside the browser; inspector.js wires it to React
 * state and IntersectionObserver.
 */

export const PAD_GRID_PROGRESSIVE_THRESHOLD = 240;
export const PAD_GRID_CHUNK = 120;

// v6.20.26: hard cap on simultaneously mounted cards in a progressive
// deck, and the prefetch buffer (in items) kept mounted on each side
// of the visible range. The initial window mounts the first two
// chunks; IntersectionObserver-driven shifts can grow it up to the
// cap (visible range + both buffers).
export const PAD_GRID_WINDOW_MAX = 360;
export const PAD_GRID_WINDOW_BUFFER = PAD_GRID_CHUNK;
export const PAD_GRID_INITIAL_WINDOW = PAD_GRID_CHUNK * 2;

function normTotal(total) {
  return Math.max(0, Math.floor(Number(total) || 0));
}

function normIndex(value, fallback) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : fallback;
}

export function padGridIsProgressive(total) {
  return normTotal(total) > PAD_GRID_PROGRESSIVE_THRESHOLD;
}

// The window a (re)mount starts from: the full deck at or below the
// threshold, the first PAD_GRID_INITIAL_WINDOW items above it.
export function padGridInitialWindow(total) {
  const t = normTotal(total);
  if (!padGridIsProgressive(t)) return { start: 0, end: t };
  return { start: 0, end: Math.min(t, PAD_GRID_INITIAL_WINDOW) };
}

// Clamp a window into [0, total] and the PAD_GRID_WINDOW_MAX size cap.
export function padGridClampWindow(win, total) {
  const t = normTotal(total);
  if (t === 0) return { start: 0, end: 0 };
  if (!padGridIsProgressive(t)) return { start: 0, end: t };
  let start = Math.min(Math.max(0, normIndex(win?.start, 0)), t - 1);
  let end = Math.min(Math.max(start + 1, normIndex(win?.end, t)), t);
  if (end - start > PAD_GRID_WINDOW_MAX) end = start + PAD_GRID_WINDOW_MAX;
  if (end > t) {
    end = t;
    start = Math.max(0, end - PAD_GRID_WINDOW_MAX);
  }
  return { start, end };
}

// The window that should be mounted when items [firstVisible,
// lastVisible] (inclusive indices into the deck) are on screen: the
// visible range plus the prefetch buffer on both sides. If that
// exceeds the cap (only possible when more than the cap is on screen
// at once), the window is anchored at the buffered start of the
// visible range and extends forward to the cap.
export function padGridWindowForVisible({ total, firstVisible, lastVisible } = {}) {
  const t = normTotal(total);
  if (t === 0) return { start: 0, end: 0 };
  if (!padGridIsProgressive(t)) return { start: 0, end: t };
  let fv = normIndex(firstVisible, 0);
  let lv = normIndex(lastVisible, fv);
  fv = Math.min(Math.max(0, fv), t - 1);
  lv = Math.min(Math.max(fv, lv), t - 1);
  const start = Math.max(0, fv - PAD_GRID_WINDOW_BUFFER);
  let end = Math.min(t, lv + 1 + PAD_GRID_WINDOW_BUFFER);
  if (end - start > PAD_GRID_WINDOW_MAX) {
    end = Math.min(t, start + PAD_GRID_WINDOW_MAX);
  }
  return { start, end };
}

// Whether the window must shift for the given visible range: true
// when part of the visible range falls outside the window, or comes
// within one chunk of an edge that still has items beyond it. This
// hysteresis keeps the window still while the user scrolls inside
// the buffered area.
export function padGridWindowNeedsShift(win, firstVisible, lastVisible, total) {
  const t = normTotal(total);
  if (!padGridIsProgressive(t)) return false;
  if (!win) return true;
  let fv = normIndex(firstVisible, 0);
  let lv = normIndex(lastVisible, fv);
  fv = Math.min(Math.max(0, fv), t - 1);
  lv = Math.min(Math.max(fv, lv), t - 1);
  if (fv < win.start || lv > win.end - 1) return true;
  if (win.start > 0 && fv - win.start < PAD_GRID_CHUNK) return true;
  if (win.end < t && win.end - 1 - lv < PAD_GRID_CHUNK) return true;
  return false;
}

// True when index `idx` is inside the mounted window. Non-progressive
// decks mount everything.
export function padGridIndexMounted(win, idx, total) {
  const t = normTotal(total);
  if (!padGridIsProgressive(t)) return idx >= 0 && idx < t;
  if (!win) return false;
  return idx >= win.start && idx < win.end;
}
