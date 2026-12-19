import { prefersReducedMotion } from '../lib/motion';

// Ordered left→right: navigating to a higher index = forward (right→left sweep)
const PAGE_ORDER = ['/', '/builds', '/about', '/commissions'];

export function dispatchPageWipe(fromPath: string, toPath: string) {
  const from = PAGE_ORDER.indexOf(fromPath);
  const to = PAGE_ORDER.indexOf(toPath);
  const direction: 'forward' | 'backward' = to >= from ? 'forward' : 'backward';
  window.dispatchEvent(new CustomEvent('page-wipe', { detail: { direction } }));
}

// Time until all panels are fully covering — callers delay navigate() by this
// Last panel (stagger i=2): 40% × 900ms + 2 × 90ms = 360 + 180 = 540ms, +10ms buffer
export const PAGE_WIPE_COVER_MS = 550;

export interface NavigationClickEvent {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** True when a link click is modified or non-primary and should keep native browser behavior. */
export function isModifiedClick(event: NavigationClickEvent): boolean {
  return (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

let pendingNavigationTimer: ReturnType<typeof setTimeout> | null = null;

/** Cancels any pending post-wipe navigation so a superseded route never flashes in. */
export function cancelPendingWipeNavigation() {
  if (pendingNavigationTimer !== null) {
    clearTimeout(pendingNavigationTimer);
    pendingNavigationTimer = null;
  }
}

/** Plays the wipe, then navigates once it covers the page. Navigates straight away for reduced motion. */
export function navigateWithWipe(fromPath: string, toPath: string, navigate: (path: string) => void) {
  cancelPendingWipeNavigation();
  if (prefersReducedMotion()) {
    navigate(toPath);
    return;
  }
  dispatchPageWipe(fromPath, toPath);
  pendingNavigationTimer = setTimeout(() => {
    pendingNavigationTimer = null;
    navigate(toPath);
  }, PAGE_WIPE_COVER_MS);
}
