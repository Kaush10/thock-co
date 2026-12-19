import { prefersReducedMotion } from '../lib/motion';

// Ordered left→right: navigating to a higher index = forward (right→left sweep)
const PAGE_ORDER = ['/', '/builds', '/about', '/commissions'];

/** Normalizes paths (stripping query/hash/trailing slashes and mapping /builds/* to /builds) for wipe ordering. */
export function normalizeWipePath(path: string): string {
  const trimmed = typeof path === 'string' ? path.trim() : '';
  if (!trimmed) return '/';
  const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0];
  if (!withoutQueryOrHash) return '/';
  const collapsed = withoutQueryOrHash.replace(/\/{2,}/g, '/');
  const withLeading = collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
  const clean = withLeading.length > 1 ? withLeading.replace(/\/+$/, '') : withLeading;
  if (!clean) return '/';
  if (clean === '/builds' || clean.startsWith('/builds/')) return '/builds';
  return clean;
}

export function wipeDirection(fromPath: string, toPath: string): 'forward' | 'backward' {
  const from = PAGE_ORDER.indexOf(normalizeWipePath(fromPath));
  const to = PAGE_ORDER.indexOf(normalizeWipePath(toPath));
  return to >= from ? 'forward' : 'backward';
}

export function dispatchPageWipe(fromPath: string, toPath: string) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') {
    return;
  }
  const direction = wipeDirection(fromPath, toPath);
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
let popstateCleanup: (() => void) | null = null;

/** Cancels any pending post-wipe navigation so a superseded route never flashes in. */
export function cancelPendingWipeNavigation() {
  if (pendingNavigationTimer !== null) {
    clearTimeout(pendingNavigationTimer);
    pendingNavigationTimer = null;
  }
  if (popstateCleanup !== null) {
    const cleanup = popstateCleanup;
    popstateCleanup = null;
    cleanup();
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
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onPopState = () => cancelPendingWipeNavigation();
    window.addEventListener('popstate', onPopState, { once: true });
    popstateCleanup = () => {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('popstate', onPopState);
      }
    };
  }
  pendingNavigationTimer = setTimeout(() => {
    pendingNavigationTimer = null;
    if (popstateCleanup !== null) {
      const cleanup = popstateCleanup;
      popstateCleanup = null;
      cleanup();
    }
    navigate(toPath);
  }, PAGE_WIPE_COVER_MS);
}
