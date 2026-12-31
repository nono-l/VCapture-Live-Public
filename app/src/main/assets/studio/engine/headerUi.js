// headerUi.js — v6.20.33: hover header menu controller (pure timing).
//
// Until v6.20.32 the studio header stacked every button in the
// layout flow (three rows plus the debug bar), permanently eating
// the top of the phone screen. From v6.20.33 the header is a slim
// resident bar (logo + menu handle); the full button cluster lives
// in an overlay that hovers at the same position without pushing
// the layout down. This module is the open/close state machine
// behind that overlay:
//
// - open() / toggle() / flash() open the overlay and arm the
//   auto-close timer. flash() is what app events call (load
//   complete, restore banner shown, save error); it is the same
//   open, named for the call sites.
// - While open, noteActivity() (any pointer interaction inside the
//   overlay) re-arms the timer, so the menu only closes after
//   HEADER_MENU_AUTOCLOSE_MS of no interaction.
// - When the timer fires, isAutoCloseBlocked() is consulted: while
//   a dropdown or modal opened from the menu is up, the menu must
//   NOT close — the timer simply re-arms and checks again later.
// - close() is the outside-tap / Esc / explicit path.
//
// No DOM and no React here; timers are injectable for tests.

export const HEADER_MENU_AUTOCLOSE_MS = 6000;

export function createHeaderMenuController({
  onOpenChange = null,
  isAutoCloseBlocked = null,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  autoCloseMs = HEADER_MENU_AUTOCLOSE_MS,
} = {}) {
  let open = false;
  let timer = null;
  const emit = () => {
    if (onOpenChange) {
      try {
        onOpenChange(open);
      } catch (_) {
        /* display must never break the app */
      }
    }
  };
  const clearTimer = () => {
    if (timer !== null) {
      try {
        clearTimeoutFn(timer);
      } catch (_) {
        /* ignore */
      }
      timer = null;
    }
  };
  const blocked = () => {
    if (!isAutoCloseBlocked) return false;
    try {
      return Boolean(isAutoCloseBlocked());
    } catch (_) {
      return false;
    }
  };
  const arm = () => {
    clearTimer();
    if (!open) return;
    timer = setTimeoutFn(() => {
      timer = null;
      if (!open) return;
      if (blocked()) {
        // A dropdown / modal opened from the menu is still up:
        // stay open and check again after another quiet window.
        arm();
        return;
      }
      closeMenu();
    }, autoCloseMs);
  };
  const openMenu = () => {
    if (!open) {
      open = true;
      emit();
    }
    arm();
  };
  const closeMenu = () => {
    clearTimer();
    if (!open) return;
    open = false;
    emit();
  };
  return {
    get isOpen() {
      return open;
    },
    open: openMenu,
    /** Event-driven open (load complete / banner / save error). */
    flash: openMenu,
    close: closeMenu,
    toggle() {
      if (open) closeMenu();
      else openMenu();
    },
    /** Pointer interaction inside the overlay: stay open longer. */
    noteActivity() {
      if (open) arm();
    },
    /** Unmount: stop the clock. Open state is left as-is. */
    dispose() {
      clearTimer();
    },
  };
}

/**
 * v6.20.34: write the menu's open state straight to the DOM.
 *
 * In v6.20.33 the controller's onOpenChange fed React state, so
 * every open / close re-rendered the whole app and mounted /
 * unmounted the header cluster — including at the tap that starts
 * playback (an outside tap closes the flashed-open menu) — and a
 * full render of this app rebuilds the unvirtualized timeline
 * vdom. app.js now hands this function the overlay element, the
 * handle caret and the handle button, and toggling the menu never
 * touches React state. The elements are plain stubs in tests.
 * A missing element is skipped (the callback can fire before the
 * overlay has mounted, and after it has gone).
 */
export function applyHeaderMenuDom({ overlay = null, caret = null, handle = null } = {}, open) {
  if (overlay && overlay.style) overlay.style.display = open ? '' : 'none';
  if (caret) caret.textContent = open ? '▴' : '▾';
  if (handle && typeof handle.setAttribute === 'function') {
    handle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}
