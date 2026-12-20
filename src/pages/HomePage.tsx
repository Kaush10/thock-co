import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BuildWallCompact } from '../components/BuildWall';
import { HomeHero } from '../components/HomeHero';
import { MessageComposer } from '../components/MessageComposer';
import { builds } from '../data/builds';

export const HomePage: React.FC = () => (
  <div className="overflow-x-clip">
    <HomeHero />
    <section id="boards" aria-labelledby="boards-title" className="frame py-14 md:py-24">
      <div className="mb-6 flex items-end justify-between gap-4 md:mb-9">
        <div>
          <h2 id="boards-title" className="t-heading">my boards</h2>
          <p className="t-body mt-3 text-ash">photos, parts and a sound test for each.</p>
        </div>
        <Link to="/builds" className="t-small inline-flex min-h-11 shrink-0 items-center gap-2 hover:text-signal">
          all {builds.length} builds <ArrowUpRight size={16} />
        </Link>
      </div>
      <BuildWallCompact builds={builds} />
    </section>
    <section id="sound-test" aria-label="sound test and say hi" className="instrument border-y border-line px-5 py-12 md:py-20">
      <MessageComposer />
    </section>
    <section className="frame grid items-start gap-6 py-16 md:grid-cols-2 md:gap-16 md:py-28">
      <h2 className="t-heading">to touch and to feel is deeply human. it's something i've always believed defines our connection to the world.</h2>
      <div>
        <p className="t-lead max-w-[43ch]">to me, a keyboard is the most personal interface we have with the digital world, and beyond that a sensory experience: a fusion of sound and feel.</p>
        <Link to="/about" className="t-small mt-4 inline-flex min-h-11 items-center gap-2 hover:text-signal">about <ArrowUpRight size={16} /></Link>
      </div>
    </section>
  </div>
);
