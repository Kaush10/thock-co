import { useRef } from 'react';
import { Link } from 'react-router-dom';
import type { Build } from '../data/builds';
import { useTilt } from '../hooks/useTilt';
import { photoProps } from '../lib/photo';

/** One board on the wall: its photo with a nameplate, leaning toward the pointer. */
function BuildTile({ build, large, layout, sizes }: {
  build: Build;
  large?: boolean;
  layout?: string;
  sizes: string;
}) {
  const compact = !!layout;
  const ref = useRef<HTMLAnchorElement>(null);
  useTilt(ref, 'subtle');
  return (
    <Link
      ref={ref}
      to={`/builds/${build.slug}`}
      className={`group relative block ${layout ?? ''}`}
    >
      <div className={compact ? 'absolute inset-0 overflow-hidden rounded-stage bg-surface' : 'relative aspect-[4/3] overflow-hidden rounded-stage bg-surface'}>
        <img
          {...photoProps(compact ? build.image : build.feature ?? build.image, sizes)}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
        {compact && <div aria-hidden className="absolute inset-x-0 bottom-0 h-[55%] min-h-28 bg-gradient-to-t from-black/95 via-black/50 to-transparent" />}
      </div>
      <div className={compact ? 'absolute inset-x-0 bottom-0 flex flex-wrap items-baseline justify-between gap-2 p-4' : 'mt-4 flex items-baseline justify-between gap-2'}>
        <h3 className={`${large ? 't-heading' : 't-subheading'} !text-white`}>{build.title}</h3>
        <span className="index shrink-0">{build.built}</span>
      </div>
      {!compact && <p className="t-small mt-1 text-ash">{build.sound.tone}</p>}
    </Link>
  );
}

export function BuildWall({ builds }: { builds: Build[] }) {
  if (!builds.length) return null;
  return (
    <div className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
      {builds.map((build) => (
        <BuildTile key={build.slug} build={build} sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" />
      ))}
    </div>
  );
}

/** Computes tile layout classes for BuildWallCompact without leaving blank columns on small lists. */
export function compactTileLayout(index: number, total: number): string {
  const base = 'aspect-[4/5] w-[72%] shrink-0 snap-start md:aspect-auto md:w-auto';
  if (index === 0) return `${base} md:col-span-2 md:row-span-2`;
  if (total >= 4 && index === total - 1) return `${base} md:col-start-5 md:row-span-2 md:row-start-1`;
  return base;
}

/**
 * The home page's wall, sized to fit on one screen. On desktop: five columns
 * by two short rows, the first board large and the last one tall. On phones:
 * a row you swipe through.
 */
export function BuildWallCompact({ builds }: { builds: Build[] }) {
  if (!builds.length) return null;
  return (
    <div className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 py-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-flow-dense md:grid-cols-5 md:grid-rows-[repeat(2,clamp(8.5rem,25vh,14rem))] md:gap-4 md:overflow-visible md:p-0">
      {builds.map((build, i) => (
        <BuildTile
          key={build.slug}
          build={build}
          large={i === 0}
          sizes={i === 0 ? '(min-width: 768px) 40vw, 75vw' : '(min-width: 768px) 20vw, 75vw'}
          layout={compactTileLayout(i, builds.length)}
        />
      ))}
    </div>
  );
}
