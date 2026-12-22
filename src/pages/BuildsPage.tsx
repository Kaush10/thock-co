import { BuildWall } from '../components/BuildWall';
import { builds } from '../data/builds';
import { KeySampler } from '../system';

export const BuildsPage: React.FC = () => (
  <div className="frame pb-24 pt-8 md:pt-16">
    <header className="mb-6 grid items-center gap-6 md:mb-10 md:grid-cols-[1fr_minmax(21rem,26rem)]">
      <div>
        <div className="flex items-center gap-5">
          <h1 className="t-title">builds</h1>
          <p className="t-caption">{builds.length} boards</p>
        </div>
        <p className="t-lead mt-4 max-w-[38ch] !text-ash">
          every keyboard i've built. open one for its photos, parts and sound test.
        </p>
      </div>
      <KeySampler />
    </header>
    <BuildWall builds={builds} />
  </div>
);
