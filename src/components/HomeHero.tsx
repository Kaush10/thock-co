import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, AudioLines } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { builds, type Build } from '../data/builds';
import { photoProps } from '../lib/photo';
import { useBoard } from '../system/KeySampler';

export function HomeHero() {
  const [build, select] = useBoard();
  const index = builds.indexOf(build);
  const at = (step: number) => builds[(index + builds.length + step) % builds.length];

  // Stacked photos all count as on screen, so loading="lazy" would fetch every one.
  // Render a photo only once it's wanted, and keep the last one up until the next can be drawn.
  const [wanted, setWanted] = useState([build]);
  const [shown, setShown] = useState(build);
  const photo = useRef<HTMLImageElement>(null);
  const preload = (b: Build) => setWanted((list) => (list.includes(b) ? list : [...list, b]));

  useEffect(() => {
    let current = true;
    const show = () => { if (current) setShown(build); };
    preload(build);
    photo.current!.decode().then(show, show);
    return () => { current = false; };
  }, [build]);

  const warm = (b: Build) => ({ onPointerEnter: () => preload(b), onFocus: () => preload(b) });
  const move = (step: 1 | -1) => ({
    ...warm(at(step)),
    onClick: () => {
      select(at(step));
      preload(at(step * 2));
    },
  });

  return (
    <section className="hero">
      <Link to={`/builds/${build.slug}`} aria-label={`see ${build.title}`} className="hero-photo">
        {builds.filter((b) => b === build || wanted.includes(b)).map((b) => (
          <img key={b.slug} {...photoProps(b.feature ?? b.image, '(min-width: 768px) max(64vw, min(125vh, 74rem)), 100vw')}
            ref={b === build ? photo : undefined}
            alt="" className={b === shown ? 'opacity-100' : 'opacity-0'} />
        ))}
      </Link>
      <div className="hero-inner frame">
        <div className="hero-intro">
          <p className="eyebrow">keyboards built by kaush.</p>
          <h1 className="t-display">thock&amp;co<span className="text-signal">.</span></h1>
          <p className="t-lead max-w-[39ch]">
            thock&amp;co. is where i keep the boards i've built: what went into each one, and what it sounds like.
          </p>
          <div className="mt-6 flex items-center gap-6 md:mt-9 md:gap-8">
            <a href="#boards" className="action">see the boards <ArrowDown size={17} /></a>
            <a href="#sound-test" className="inline-flex min-h-11 items-center gap-2 text-sm hover:text-signal">
              <AudioLines size={19} /> sound test
            </a>
          </div>
        </div>
        <div className="flex items-center justify-between pb-7 md:pb-12">
          <Link to={`/builds/${build.slug}`} className="inline-flex min-h-11 items-center gap-2 hover:text-signal" aria-live="polite">
            <span className="index mr-2 md:mr-5">{String(index + 1).padStart(2, '0')} / {String(builds.length).padStart(2, '0')}</span>
            {build.title} <ArrowUpRight size={16} />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="mr-6 hidden gap-1 sm:flex">
              {builds.map((b) => (
                <button type="button" key={b.slug} onClick={() => select(b)} {...warm(b)} aria-label={`show ${b.title}`}
                  aria-pressed={b === build} className="group grid h-11 w-11 items-center">
                  <span className="h-0.5 bg-white/30 transition-colors group-hover:bg-white group-aria-pressed:bg-signal" />
                </button>
              ))}
            </div>
            <button type="button" className="round" aria-label="previous build" {...move(-1)}><ArrowLeft size={19} /></button>
            <button type="button" className="round" aria-label="next build" {...move(1)}><ArrowRight size={19} /></button>
          </div>
        </div>
      </div>
    </section>
  );
}
