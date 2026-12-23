// Build photos are referenced as "<build-slug>/<name>" (e.g. "azoth/cover").
// scripts/photos.mjs generates each one at these widths.

const WIDTHS = [640, 1600, 2560] as const;
type Width = (typeof WIDTHS)[number];

export function normalizeBaseUrl(base: string | undefined): string {
  const trimmed = typeof base === 'string' ? base.trim() : '';
  if (!trimmed || trimmed === '/') return '/';
  return `${trimmed.replace(/\/+$/, '')}/`;
}

const getBaseUrl = () =>
  normalizeBaseUrl((import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL);

export const photoUrl = (ref: string | undefined, width: Width = 1600) => {
  const cleanRef = typeof ref === 'string' ? ref.trim().replace(/^\/+/, '') : '';
  if (!cleanRef) return '';
  return `${getBaseUrl()}builds/${cleanRef}-${width}.webp`;
};

/** src, srcSet and sizes for an <img>, so the browser picks the smallest copy that looks sharp. */
export const photoProps = (ref: string | undefined, sizes: string) => {
  const src = photoUrl(ref, 1600);
  if (!src) {
    return { src: '', srcSet: '', sizes };
  }
  return {
    src,
    srcSet: WIDTHS.map((w) => `${photoUrl(ref, w)} ${w}w`).join(', '),
    sizes,
  };
};

/** Where a build's sound test lives once it's been recorded (photos/<slug>/sound.mp3). */
export const soundUrl = (slug: string | undefined) => {
  const cleanSlug = typeof slug === 'string' ? slug.trim().replace(/^\/+|\/+$/g, '') : '';
  if (!cleanSlug) return '';
  return `${getBaseUrl()}builds/${cleanSlug}/sound.mp3`;
};
