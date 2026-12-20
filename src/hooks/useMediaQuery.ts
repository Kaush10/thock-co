import { useSyncExternalStore } from 'react';

// Keep subscriptions stable across renders, including while typing.
export function mediaQuery(query: string) {
  const match = () => typeof window === 'undefined' ? undefined : window.matchMedia?.(query);
  return {
    subscribe(onChange: () => void) {
      const list = match();
      if (!list) return () => {};
      if (list.addEventListener) {
        list.addEventListener('change', onChange);
        return () => list.removeEventListener('change', onChange);
      }
      list.addListener(onChange);
      return () => list.removeListener(onChange);
    },
    getSnapshot: () => match()?.matches ?? false,
  };
}

export const narrowScreen = mediaQuery('(max-width: 639px)');

export function useMediaQuery(store: ReturnType<typeof mediaQuery>) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => false);
}
