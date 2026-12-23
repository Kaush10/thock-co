import { useDeferredValue, useMemo, useState } from 'react';
import { builds } from '../data/builds';
import { readKey, synthesizeKey } from '../lib/acoustics';
import { nearest, type Recording } from '../lib/recording';
import { useBoards, useSampler } from './KeySampler';
import { Kbd } from './Keycap';
import { Panel } from './Panel';
import { hz, ms, SpectrumOverlay, type MeasuredBuild } from './SoundReading';
import { useYourBoard } from './YourBoard';

const FIGURES = [
  { id: 'pitchHz', name: 'pitch', show: hz },
  { id: 'decayMs', name: 'decay', show: ms },
  { id: 'peakMs', name: 'peak', show: ms },
] as const;

/** The visitor's board as the chosen key of their recording, with its figures. */
function measure({ strikes, chosen }: Recording) {
  const samples = strikes[chosen];
  return { build: { title: 'your board', sound: { tone: 'recorded', samples } }, reading: readKey(samples) };
}

/** Every board side by side for the last key pressed, with two of them drawn over each other. */
export function SoundMatrix() {
  const { recording, setRecording, setRival } = useBoards();
  const yours = useMemo(() => recording && measure(recording), [recording]);
  const { controls, keys, typed, hear, listen, lanes } = useSampler({ paired: true, yours: yours?.build });
  const [sort, setSort] = useState<{ by: (typeof FIGURES)[number]['id']; descending: boolean }>({ by: 'pitchHz', descending: false });
  // Measuring six boards takes a moment, so the key goes down first and the figures follow.
  const measuredKey = useDeferredValue(typed.key);
  const measured = useMemo(
    () => builds.map((build) => ({ build, reading: readKey(synthesizeKey(build.sound, measuredKey)) })),
    [measuredKey],
  );
  const order = yours ? nearest(yours.reading, measured).map(({ build }) => build) : [];
  const { drop, strip } = useYourBoard({
    recording,
    order,
    onChange(next) {
      setRecording(next);
      if (!next) return;
      const { build, reading } = measure(next);
      // A new recording opens beside its closest board. Stepping through one keeps the board you chose.
      if (next.strikes !== recording?.strikes) setRival(nearest(reading, measured)[0].build);
      listen('a', build);
    },
  });
  const all: MeasuredBuild[] = yours ? [...measured, yours] : measured;
  const rows = [...all].sort((x, y) => (sort.descending ? -1 : 1) * (x.reading[sort.by] - y.reading[sort.by]));
  const [live, other] = [true, false].map((isLive) => all.find(({ build }) => build === lanes.find((lane) => lane.live === isLive)!.build)!);

  return (
    <Panel {...drop} className="!p-0 lg:grid lg:grid-cols-[minmax(0,29rem)_minmax(0,1fr)]">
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
                  <th key={id} scope="col" className="pl-3 font-normal" aria-sort={sorted ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                    <button
                      type="button"
                      aria-label={`sort by ${name}`}
                      className={`min-h-11 whitespace-nowrap hover:text-bone ${sorted ? 'text-bone' : ''}`}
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
                <tr key={build.title} className="border-t border-line">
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
                        <span className="t-caption block">{build.sound.tone}{build === order[0] && ' · closest to yours'}</span>
                      </span>
                    </button>
                  </th>
                  <td className="hidden text-ash sm:table-cell">{'tactile' in build.sound ? (build.sound.tactile ? 'tactile' : 'linear') : '–'}</td>
                  {FIGURES.map(({ id, show }) => <td key={id} className={`whitespace-nowrap pl-3 ${sort.by === id ? 'text-bone' : 'text-ash'}`}>{show(reading[id])}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {strip}
    </Panel>
  );
}
