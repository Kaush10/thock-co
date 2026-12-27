import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { builds } from '../data/builds';
import { photoProps, photoUrl, soundUrl } from '../lib/photo';
import { Kbd, KeySampler, SoundTest, SpecSheet } from '../system';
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
    Boolean(target.closest('dialog, input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]'))
  ) {
    return true;
  }
  return false;
}

function FullPhoto({ src, title }: { src: string; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="expand photo"
        className="absolute inset-0 cursor-zoom-in focus-visible:-outline-offset-4"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <span className="round absolute bottom-4 right-4" aria-hidden>⤢</span>
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        className="m-auto bg-transparent backdrop:bg-black/95"
        onClick={() => dialog.current?.close()}
        onClose={() => setOpen(false)}
      >
        {open && <img alt={title} src={src} className="max-h-[90svh] cursor-zoom-out object-contain" />}
        <button type="button" className="round fixed right-5 top-5 text-xl" aria-label="close photo">×</button>
      </dialog>
    </>
  );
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
      if (event.repeat || shouldIgnoreBuildKeyNavigation(event)) return;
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
    <div className="frame pb-24 pt-3 text-bone md:pt-6">
      <nav aria-label="other builds" className="t-small mb-3 flex min-h-11 justify-between md:mb-4">
        <Link to={`/builds/${previous.slug}`} className="inline-flex items-center gap-2.5 text-ash hover:text-bone">
          <Kbd>←</Kbd> {previous.title}
        </Link>
        <Link to="/builds" aria-label="all builds" className="t-caption flex min-w-11 items-center justify-center gap-2 tabular-nums hover:text-bone">
          <span className="hidden sm:inline">all builds</span> {index + 1} / {builds.length}
        </Link>
        <Link to={`/builds/${next.slug}`} className="inline-flex items-center gap-2.5 text-ash hover:text-bone">
          {next.title} <Kbd>→</Kbd>
        </Link>
      </nav>

      <section className="grid items-center gap-7 md:grid-cols-[minmax(0,1fr)_minmax(20rem,37%)] lg:gap-16">
        <div>
          <div className="relative overflow-hidden rounded-stage bg-surface">
            {activePhoto && (
              <img
                {...photoProps(activePhoto, '(min-width: 1352px) 780px, (min-width: 1024px) 58vw, (min-width: 768px) 75vw, 100vw')}
                alt={`${build.title}, photo ${photo + 1} of ${photos.length}`}
                className="aspect-[4/3] w-full object-cover md:aspect-square lg:aspect-[6/5]"
              />
            )}
            <FullPhoto key={slug} src={photoUrl(activePhoto)} title={build.title} />
          </div>
          {photos.length > 1 && (
            <ul className="mt-3 flex gap-3">
              {photos.map((ref, i) => (
                <li key={`${ref}-${i}`}>
                  <button
                    type="button"
                    onClick={() => setPhotoState({ slug, index: i })}
                    aria-label={`show photo ${i + 1} of ${photos.length}`}
                    aria-pressed={i === photo}
                    className={`block w-[60px] overflow-hidden rounded-lg transition duration-200 sm:w-20 ${
                      i === photo ? 'opacity-100 shadow-[0_0_0_2px_var(--signal)]' : 'opacity-50 hover:-translate-y-1 hover:opacity-100'
                    }`}
                  >
                    <img src={photoUrl(ref, 640)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside className="flex flex-col gap-6 lg:gap-10">
          <div>
            <p className="eyebrow mb-3">built {build.built}</p>
            <h1 className="t-title md:!text-[clamp(2.7rem,4.4vw,4.3rem)]" aria-live="polite">{build.title}</h1>
            {build.summary && <p className="t-lead mt-4">{build.summary}</p>}
          </div>

          {import.meta.env?.RECORDED_BUILDS.includes(build.slug)
            ? <SoundTest key={build.slug} src={soundUrl(build.slug)} />
            : <KeySampler key={build.slug} build={build} />}
        </aside>
      </section>

      <div className="mt-10 md:mt-16"><SpecSheet build={build} /></div>

      {build.notes.length > 0 && (
        <section className="mt-14 lg:max-w-[calc(100%-29.5rem)]">
          <h2 className="t-heading">notes</h2>
          <div className="t-body mt-5 space-y-4 text-bone/80">
            {build.notes.map((paragraph, i) => (
              <p key={`${build.slug}-note-${i}`} className="max-w-[62ch]">
                {paragraph}
              </p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
