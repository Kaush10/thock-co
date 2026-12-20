import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { builds } from '../data/builds';
import { photoProps, photoUrl, soundUrl } from '../lib/photo';
import { Kbd, Ledger, SoundTest } from '../system';
import { NotFoundPage } from './NotFoundPage';

export interface BuildKeyEventLike {
  defaultPrevented?: boolean;
  isComposing?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | { isContentEditable?: boolean; closest?: (selector: string) => unknown } | null;
}

/** Resolves a safe photo index for the current build, resetting immediately when switching slugs. */
export function resolveBuildPhotoIndex(
  photoCount: number,
  currentSlug: string | undefined,
  selectedSlug: string | undefined,
  selectedIndex: number,
): number {
  if (photoCount <= 0 || currentSlug !== selectedSlug) return 0;
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= photoCount) return 0;
  return selectedIndex;
}

/** Returns wrapping previous/next items for a valid index, or undefined when missing/empty. */
export function adjacentBuilds<T>(items: readonly T[], index: number): { previous: T | undefined; next: T | undefined } {
  if (items.length === 0 || index < 0 || index >= items.length) {
    return { previous: undefined, next: undefined };
  }
  return {
    previous: items[(index - 1 + items.length) % items.length],
    next: items[(index + 1) % items.length],
  };
}

/** True when a keyboard event should not trigger ←/→ build navigation. */
export function shouldIgnoreBuildKeyNavigation(event: BuildKeyEventLike): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey
  ) {
    return true;
  }
  const target = event.target;
  if (!target || typeof target !== 'object') return false;
  if ('isContentEditable' in target && Boolean(target.isContentEditable)) return true;
  if (
    'closest' in target &&
    typeof target.closest === 'function' &&
    Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]'))
  ) {
    return true;
  }
  return false;
}

/** One board: its photos, its sound test, what it's made of, and notes. */
export const BuildPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const index = builds.findIndex((b) => b.slug === slug);
  const build = index >= 0 ? builds[index] : undefined;
  const { previous, next } = adjacentBuilds(builds, index);
  const [photoState, setPhotoState] = useState<{ slug: string | undefined; index: number }>({
    slug,
    index: 0,
  });

  // ← and → move between boards, unless the visitor is typing or on a control.
  useEffect(() => {
    if (!build || !previous || !next) return;
    const onKey = (event: KeyboardEvent) => {
      if (shouldIgnoreBuildKeyNavigation(event)) return;
      if (event.key === 'ArrowLeft') navigate(`/builds/${previous.slug}`);
      if (event.key === 'ArrowRight') navigate(`/builds/${next.slug}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [build, previous, next, navigate]);

  if (!build || !previous || !next) return <NotFoundPage />;

  const photos = build.images.length ? build.images : build.image ? [build.image] : [];
  const photo = resolveBuildPhotoIndex(photos.length, slug, photoState.slug, photoState.index);
  const activePhoto = photos[photo];

  return (
    <div className="mx-auto w-full max-w-[75rem] px-5 pb-24 pt-8 text-bone md:px-8 md:pt-10">
      <nav aria-label="other builds" className="t-small mb-6 flex justify-between">
        <Link to={`/builds/${previous.slug}`} className="inline-flex items-center gap-2.5 text-ash hover:text-bone">
          <Kbd>←</Kbd> {previous.title}
        </Link>
        <Link to={`/builds/${next.slug}`} className="inline-flex items-center gap-2.5 text-ash hover:text-bone">
          {next.title} <Kbd>→</Kbd>
        </Link>
      </nav>

      <section className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-14">
        <div className="overflow-hidden rounded-stage bg-surface">
          {activePhoto && (
            <img
              key={activePhoto}
              {...photoProps(activePhoto, '(min-width: 1024px) 55vw, 100vw')}
              alt={`${build.title}, photo ${photo + 1} of ${photos.length}`}
              className="aspect-[4/3] w-full object-cover sm:aspect-[4/5] lg:max-h-[44rem]"
            />
          )}
        </div>

        <aside className="flex flex-col gap-8 lg:sticky lg:top-24">
          <div className="scrim">
            <h1 className="t-title">{build.title}</h1>
            <p className="t-lead mt-4 !text-ash">{build.summary}</p>
            <p className="t-caption mt-2">built {build.built}</p>
          </div>

          <SoundTest key={build.slug} src={import.meta.env?.RECORDED_BUILDS.includes(build.slug) ? soundUrl(build.slug) : undefined} />

          <Ledger rows={build.parts} className="scrim" />
        </aside>
      </section>

      {photos.length > 1 && (
        <ul className="mt-10 grid grid-cols-4 gap-3 lg:max-w-[calc(100%-29.5rem)]">
          {photos.map((ref, i) => (
            <li key={`${ref}-${i}`}>
              <button
                type="button"
                onClick={() => setPhotoState({ slug, index: i })}
                aria-label={`show photo ${i + 1} of ${photos.length}`}
                aria-pressed={i === photo}
                className={`block w-full overflow-hidden rounded-panel transition duration-200 ${
                  i === photo ? 'opacity-100 shadow-[0_0_0_2px_var(--signal)]' : 'opacity-50 hover:-translate-y-1 hover:opacity-100'
                }`}
              >
                <img src={photoUrl(ref, 640)} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <section className="scrim mt-14 lg:max-w-[calc(100%-29.5rem)]">
        <h2 className="t-heading">notes</h2>
        <div className="t-body mt-5 space-y-4 text-bone/80">
          {build.notes.map((paragraph, i) => (
            <p key={`${build.slug}-note-${i}`} className="max-w-[62ch]">
              {paragraph}
            </p>
          ))}
        </div>
      </section>
    </div>
  );
};
