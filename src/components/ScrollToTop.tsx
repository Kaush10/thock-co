import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export function scrollForLocation(
  hash: string,
  doc: Pick<Document, 'getElementById'> | undefined = typeof document !== 'undefined' ? document : undefined,
  win: Pick<Window, 'scrollTo'> | undefined = typeof window !== 'undefined' ? window : undefined,
): boolean {
  if (hash && hash.length > 1 && doc) {
    const rawId = hash.slice(1);
    let id = rawId;
    try {
      id = decodeURIComponent(rawId);
    } catch {
      id = rawId;
    }
    const target = doc.getElementById(id);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView();
      return true;
    }
  }
  win?.scrollTo(0, 0);
  return false;
}

export default function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    scrollForLocation(hash);
  }, [pathname, hash]);

  return null;
}
