import { Link } from 'react-router-dom';
import { AnimatedHole } from '../components/AnimatedHole';
import { BuildWallCompact } from '../components/BuildWall';
import { HomeHero } from '../components/HomeHero';
import { MessageComposer } from '../components/MessageComposer';
import { builds } from '../data/builds';

export const HomePage: React.FC = () => (
  <div className="overflow-x-clip">
    <HomeHero />

    <section id="boards" aria-labelledby="boards-title" className="mx-auto max-w-[75rem] px-5 py-12 md:px-8 md:py-10">
      <div className="scrim mb-6 md:mb-8">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h2 id="boards-title" className="t-heading">my boards</h2>
          <Link to="/builds" className="t-small py-3 text-bone underline decoration-white/40 underline-offset-4 hover:decoration-white">
            all {builds.length} builds
          </Link>
        </div>
        <p className="t-body mt-1 text-ash">photos, parts and a sound test for each.</p>
      </div>
      <BuildWallCompact builds={builds} />
    </section>

    <section aria-labelledby="say-hi-title" className="relative px-5 pt-16 md:px-8 md:pt-24">
      <h2 id="say-hi-title" className="sr-only">
        say hi
      </h2>
      <div className="relative z-10 mx-auto max-w-[75rem]">
        <MessageComposer />
      </div>
      {/* The board floats over the hole; the hole tucks up under it. */}
      <div className="relative z-0 -mx-5 -mt-[16vw] md:-mx-8">
        <AnimatedHole />
      </div>
    </section>
  </div>
);
