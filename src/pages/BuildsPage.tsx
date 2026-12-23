import { ArrowDown } from 'lucide-react';
import { BuildWall } from '../components/BuildWall';
import { builds } from '../data/builds';
import { SoundMatrix } from '../system';

export const BuildsPage: React.FC = () => (
  <div className="frame pb-24 pt-8 md:pt-16">
    <header className="mb-6 md:mb-10">
      <div className="flex items-center gap-5">
        <h1 className="t-title">builds</h1>
        <p className="t-caption">{builds.length} boards</p>
      </div>
      <p className="t-lead mt-4 max-w-[38ch] !text-ash">
        every keyboard i've built. open one for its photos, parts and sound test.
      </p>
      <a href="#compare" className="t-small mt-2 inline-flex min-h-11 items-center gap-2 hover:text-signal">
        compare how they sound <ArrowDown size={16} />
      </a>
    </header>
    <BuildWall builds={builds} />
    <section id="compare" aria-labelledby="compare-title" className="mt-16 border-t border-line pt-12 md:mt-24 md:pt-16">
      <h2 id="compare-title" className="t-heading">how they compare</h2>
      <p className="t-body mb-6 mt-3 max-w-[62ch] text-ash md:mb-9">
        press a board to hear it, or type on it. a board with more on the left of the graph sounds deeper, and one with
        more on the right sounds clackier.
      </p>
      <SoundMatrix />
    </section>
  </div>
);
