import { useMemo } from 'react';
import type { Build } from '../data/builds';
import { readKey, synthesizeKey } from '../lib/acoustics';
import { DotWave } from './DotMatrix';
import { Kbd } from './Keycap';
import { Ledger } from './Ledger';
import { Panel } from './Panel';
import { hz, ms } from './SoundReading';
import { computeWaveformPeaks } from './useWaveform';

// A letter, then the long stabilized keys from shortest to longest.
const KEYS = [['a', 'a'], ['backspace', 'backspace'], ['shift', 'shift'], ['enter', 'enter'], [' ', 'space']];

/** A board's parts and how each kind of key sounds on it, measured from the synthesized sound. */
export function SpecSheet({ build }: { build: Build }) {
  const { sound, parts } = build;
  const keys = useMemo(() => KEYS.map(([id, name]) => {
    const samples = synthesizeKey(sound, id);
    return { name, wave: computeWaveformPeaks(samples, 40), ...readKey(samples) };
  }), [sound]);

  return (
    <Panel as="section" className="!p-0 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex flex-col justify-between gap-6 p-5 md:p-8">
        <h2 className="t-heading">spec sheet</h2>
        <Ledger rows={[...parts, ['tone', sound.tone], ['feel', sound.tactile ? 'tactile' : 'linear'], ['source', 'synthesized']]} />
      </div>
      <div className="border-t border-line p-5 md:p-8 lg:border-l lg:border-t-0">
        <table className="t-small w-full text-right tabular-nums">
          <thead className="text-ash">
            <tr>
              <th scope="col" className="pb-3 text-left font-normal">key</th>
              <td className="hidden sm:table-cell" />
              {['peak', 'decay', 'pitch'].map((name) => <th key={name} scope="col" className="pb-3 font-normal">{name}</th>)}
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key.name} className="border-t border-line">
                <th scope="row" className="py-3 text-left font-normal"><Kbd>{key.name}</Kbd></th>
                <td className="hidden w-[45%] px-6 sm:table-cell"><DotWave peaks={key.wave} rows={5} /></td>
                <td>{ms(key.peakMs)}</td>
                <td>{ms(key.decayMs)}</td>
                <td>{hz(key.pitchHz)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
