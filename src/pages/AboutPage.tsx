import { Instagram, Linkedin, Youtube } from 'lucide-react';
import { instagramUrl, siteConfig } from '../config/siteConfig';
import { builds } from '../data/builds';
import { photoProps } from '../lib/photo';
import { Ledger } from '../system';

const LINKS = [
  { label: 'instagram', href: instagramUrl, icon: Instagram },
  { label: 'youtube', href: 'https://youtube.com/@kaushme', icon: Youtube },
  { label: 'linkedin', href: 'https://linkedin.com/in/kaushrajesh', icon: Linkedin },
];

export const AboutPage: React.FC = () => (
  <div className="frame grid gap-12 pb-24 pt-12 md:pt-16 lg:grid-cols-[1.2fr_1fr] lg:gap-20">
    <div className="self-start">
      <p className="eyebrow">about</p>
      <h1 className="t-title mt-6">hey there, i'm kaush.</h1>
      <div className="t-lead mt-7 max-w-[36rem] space-y-5">
        <p>
          i started building custom mechanical keyboards when i was 17. at the time, the difference in
          sound and feel from a prebuilt was mind-blowing, and i was completely captivated by the
          tinkering. i've since fallen for the sensory side of every switch, from the deep thock of a
          heavy linear to the crisp bump of a tactile. to me, a keyboard isn't just a tool; it's a
          personal extension of your craft.
        </p>
        <p>
          thock&co. is where that lives. every board here is one i built for myself: a new combination
          of parts, and a new puzzle in how to make it sound a certain way, whether that's foam, tape,
          or carefully tuned stabilizers. once in a while, i build one for someone else too.
        </p>
      </div>
    </div>

    <aside className="lg:pt-3">
      <img {...photoProps('neo-ergo/1', '(min-width: 1024px) 40vw, 100vw')} alt="Neo Ergo custom mechanical keyboard parts" className="mb-7 aspect-[4/3] w-full rounded-stage object-cover" />
      <Ledger
        rows={[
          ['started', 'at 17'],
          ['boards built', String(builds.length)],
          ['based in', 'champaign, il'],
          ['bench', siteConfig.bench === 'open' ? 'open' : 'full'],
        ]}
      />
      <ul className="mt-6 flex flex-wrap gap-6 border-t border-line pt-4">
        {LINKS.map(({ label, href, icon: Icon }) => (
          <li key={label}>
            <a href={href} target="_blank" rel="noopener noreferrer" className="t-small inline-flex min-h-11 items-center hover:text-signal">
              <span className="inline-flex items-center gap-2">
                <Icon size={15} aria-hidden /> {label}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </aside>
  </div>
);
