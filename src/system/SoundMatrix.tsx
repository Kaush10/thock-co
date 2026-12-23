import { useDeferredValue, useMemo, useState } from 'react';
import { builds } from '../data/builds';
import { readKey, synthesizeKey } from '../lib/acoustics';
import { useSampler } from './KeySampler';
import { Kbd } from './Keycap';
import { Panel } from './Panel';
import { hz, ms, SpectrumOverlay } from './SoundReading';

const FIGURES = [
  { id: 'pitchHz', name: 'pitch', show: hz },
  { id: 'decayMs', name: 'decay', show: ms },
  { id: 'peakMs', name: 'peak', show: ms },
] as const;

/** Every board side by side for the last key pressed, with two of them drawn over each other. */
export function SoundMatrix() {
  const { controls, keys, typed, hear, lanes } = useSampler({ paired: true });
  const [sort, setSort] = useState<{ by: (typeof FIGURES)[number]['id']; descending: boolean }>({ by: 'pitchHz', descending: false });
  // Measuring six boards takes a moment, so the key goes down first and the figures follow.
  const measuredKey = useDeferredValue(typed.key);
  const measured = useMemo(
    () => builds.map((build) => ({ build, reading: readKey(synthesizeKey(build.sound, measuredKey)) })),
    [measuredKey],
  );
  const rows = [...measured].sort((x, y) => (sort.descending ? -1 : 1) * (x.reading[sort.by] - y.reading[sort.by]));
  const [live, other] = [true, false].map((isLive) => measured[builds.indexOf(lanes.find((lane) => lane.live === isLive)!.build)]);

  return (
    <Panel className="!p-0 lg:grid lg:grid-cols-[minmax(0,29rem)_minmax(0,1fr)]">
      <div className="p-4 sm:p-6">
        {controls}
        <div className="mt-5"><SpectrumOverlay live={live} other={other} lit={typed.down} /></div>
        {keys}
      </div>
      <div className="border-t border-line p-4 sm:p-6 lg:border-l lg:border-t-0">
        <table className="t-small w-full text-right tabular-nums">
          <caption className="t-caption pb-3 text-left">measured on <Kbd>{measuredKey === ' ' ? 'space' : measuredKey}</Kbd></caption>
          <thead className="text-ash">
            <tr>
              <th scope="col" className="text-left font-normal">board</th>
              <th scope="col" className="hidden font-normal sm:table-cell">feel</th>
              {FIGURES.map(({ id, name }) => {
                const sorted = sort.by === id;
                return (
                  <th key={id} scope="col" className="font-normal" aria-sort={sorted ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                    <button
                      type="button"
                      aria-label={`sort by ${name}`}
                      className={`min-h-11 hover:text-bone ${sorted ? 'text-bone' : ''}`}
                      onClick={(event) => {
                        if (event.detail) event.currentTarget.blur();
                        setSort({ by: id, descending: sorted && !sort.descending });
                      }}
                    >
                      {sorted && <span aria-hidden>{sort.descending ? '↓' : '↑'} </span>}{name}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ build, reading }) => {
              const lane = lanes.findIndex((entry) => entry.build === build);
              const isLive = lanes[lane]?.live;
              return (
                <tr key={build.slug} className="border-t border-line">
                  <th scope="row" className="text-left font-normal">
                    <button
                      type="button"
                      aria-label={`hear ${build.title}`}
                      aria-pressed={Boolean(isLive)}
                      className="group flex min-h-16 w-full items-center gap-3 text-left"
                      onClick={(event) => {
                        if (event.detail) event.currentTarget.blur();
                        hear(build);
                      }}
                    >
                      <span aria-hidden className={`kbd w-6 shrink-0 uppercase group-hover:text-bone ${isLive ? '!border-signal !text-signal' : ''}`}>{lane < 0 ? '▶' : 'ab'[lane]}</span>
                      <span>
                        <span className="t-body block">{build.title}</span>
                        <span className="t-caption block">{build.sound.tone}</span>
                      </span>
                    </button>
                  </th>
                  <td className="hidden text-ash sm:table-cell">{build.sound.tactile ? 'tactile' : 'linear'}</td>
                  {FIGURES.map(({ id, show }) => <td key={id} className={sort.by === id ? 'text-bone' : 'text-ash'}>{show(reading[id])}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
