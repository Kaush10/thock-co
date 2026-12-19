import { useEffect, type RefObject } from 'react';
import VanillaTilt, { type HTMLVanillaTiltElement, type TiltOptions } from 'vanilla-tilt';

/** How far a card leans toward the pointer. */
export type TiltStrength = 'faint' | 'subtle' | 'soft' | 'normal' | 'strong';

const BASE: TiltOptions = {
  speed: 500,
  perspective: 1800,
  glare: true,
  'max-glare': 0.1,
  reset: true,
  reverse: true,
};

const PRESETS: Record<TiltStrength, TiltOptions> = {
  faint: { max: 1.75, scale: 1.0075 },
  subtle: { max: 3.25, scale: 1.00125, 'max-glare': 0.05 },
  soft: { max: 3.5, scale: 1.015 },
  normal: { max: 7, scale: 1.03 },
  strong: { max: 14, speed: 350, perspective: 1200, scale: 1.06 },
};

const FINE_HOVER_QUERY = '(hover: hover) and (pointer: fine)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeMediaQuery(mql: MediaQueryList, onChange: () => void): () => void {
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
    return () => {
      mql.removeEventListener('change', onChange);
    };
  }
  if (typeof mql.addListener === 'function') {
    mql.addListener(onChange);
    return () => {
      mql.removeListener(onChange);
    };
  }
  return () => {};
}

function destroyTargets(targets: HTMLElement[]) {
  for (const target of targets) {
    try {
      (target as HTMLVanillaTiltElement).vanillaTilt?.destroy();
    } catch {
      // Ignore teardown errors so remaining targets still clean up.
    }
  }
}

export function attachTilt(
  root: HTMLElement,
  strength: TiltStrength,
  selector?: string,
  matchMediaFn: ((query: string) => MediaQueryList) | undefined =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : undefined,
  initTilt: (target: HTMLElement, options: TiltOptions) => void = (target, options) => {
    VanillaTilt.init(target, options);
  },
): () => void {
  if (!matchMediaFn) return () => {};

  const hoverQuery = matchMediaFn(FINE_HOVER_QUERY);
  const reducedMotionQuery = matchMediaFn(REDUCED_MOTION_QUERY);
  const isAllowed = () => hoverQuery.matches && !reducedMotionQuery.matches;

  let activeTargets: HTMLElement[] = [];

  const teardown = () => {
    if (activeTargets.length === 0) return;
    const toDestroy = activeTargets;
    activeTargets = [];
    destroyTargets(toDestroy);
  };

  const setup = () => {
    if (activeTargets.length > 0) return;
    const targets = selector
      ? Array.from(root.querySelectorAll<HTMLElement>(selector))
      : [root];
    const options: TiltOptions = { ...BASE, ...PRESETS[strength] };
    const attempted: HTMLElement[] = [];
    try {
      for (const target of targets) {
        if ((target as HTMLVanillaTiltElement).vanillaTilt) continue;
        attempted.push(target);
        initTilt(target, options);
      }
      activeTargets = attempted;
    } catch {
      destroyTargets(attempted);
      activeTargets = [];
    }
  };

  const sync = () => {
    if (isAllowed()) {
      setup();
    } else {
      teardown();
    }
  };

  sync();

  const unsubHover = subscribeMediaQuery(hoverQuery, sync);
  const unsubMotion = subscribeMediaQuery(reducedMotionQuery, sync);

  return () => {
    unsubHover();
    unsubMotion();
    teardown();
  };
}

/**
 * Tilts the element in `ref` toward the pointer, or every element matching
 * `selector` inside it. Does nothing on touch screens or with reduced motion.
 */
export function useTilt(
  ref: RefObject<HTMLElement | null>,
  strength: TiltStrength | null = 'normal',
  selector?: string,
) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !strength) return;
    return attachTilt(root, strength, selector);
  }, [ref, strength, selector]);
}
