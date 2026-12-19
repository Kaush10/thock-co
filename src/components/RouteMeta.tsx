import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { metaFor, SITE_URL } from '../routes';

export function canonicalUrlFor(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') return `${SITE_URL}/`;
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const clean = withLeading.replace(/\/+$/, '');
  return clean ? `${SITE_URL}${clean}/` : `${SITE_URL}/`;
}

export function syncRouteMeta(pathname: string, doc: Document = document) {
  const meta = metaFor(pathname);
  const url = canonicalUrlFor(pathname);
  doc.title = meta.title;
  doc.querySelector('meta[name="description"]')?.setAttribute('content', meta.description);
  doc.querySelector('link[rel="canonical"]')?.setAttribute('href', url);
  doc.querySelector('meta[property="og:title"]')?.setAttribute('content', meta.title);
  doc.querySelector('meta[property="og:description"]')?.setAttribute('content', meta.description);
  doc.querySelector('meta[property="og:url"]')?.setAttribute('content', url);
}

/** Keeps the tab title, description, canonical link, and Open Graph metadata in sync with the current page. */
export function RouteMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    syncRouteMeta(pathname);
  }, [pathname]);
  return null;
}
