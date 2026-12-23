import { useEffect, useState } from 'react';
import { builds } from '../data/builds';
import { RUN_MS, SAMPLE_RATE, synthesizeRun } from '../lib/acoustics';
import { playKey, setAmbientOn, useAmbient } from '../lib/ambient';
import { DotWave, Keycap } from '../system';
import { computeWaveformPeaks } from '../system/useWaveform';

const COLUMNS = 48;
const LED_STEP_MS = 70;

/** The sounds a request can ask for, each with the board of mine that has it. */
export const SOUNDS = [
  { name: 'thocky', character: 'deep', slug: 'bauer-lite' },
  { name: 'marbly', character: 'balanced', slug: 'neo-ergo' },
  { name: 'clacky', character: 'crisp', slug: 'azoth-gmk' },
  { name: 'quiet', character: 'muted', slug: 'azoth-dev' },
].map(({ slug, ...sound }) => {
  const board = builds.find((build) => build.slug === slug)!;
  const samples = synthesizeRun(board.sound);
  return { ...sound, board, samples, wave: computeWaveformPeaks(samples, COLUMNS) };
});

type Sound = (typeof SOUNDS)[number];

/** Pick a sound, and hear any of them typed on a real board first. */
export function SoundPicker({ value, onPick }: { value?: string; onPick: (name: string) => void }) {
  const { on } = useAmbient();
  const [playing, setPlaying] = useState<{ sound: Sound; at: number }>();

  // LEDs step along the wave while it plays, then go out.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const at = playing.at + LED_STEP_MS;
      setPlaying(at < RUN_MS ? { ...playing, at } : undefined);
    }, LED_STEP_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  const hear = (sound: Sound) => {
    setAmbientOn(true, false);
    playKey(sound.samples, SAMPLE_RATE, true);
    setPlaying({ sound, at: LED_STEP_MS });
  };
  const choice = (name: string) => (
    <Keycap
      className="w-full items-center"
      aria-pressed={value === name}
      align="label"
      variant={value === name ? 'signal' : 'dark'}
      down={value === name}
      legend={name}
      onClick={() => onPick(name)}
    />
  );

  return (
    <div role="group" aria-label="sound" className="grid gap-3">
      {SOUNDS.map((sound) => {
        const live = on && playing?.sound === sound;
        return (
          <div key={sound.name} className="grid grid-cols-[5.25rem_minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:gap-4">
            {choice(sound.name)}
            <div>
              <DotWave peaks={sound.wave} rows={5} progress={live ? playing.at / RUN_MS : 0} />
              <p className="t-caption mt-1">{sound.character}, like my {sound.board.title}</p>
            </div>
            <Keycap className="items-center" align="label" legend="▶" down={live} aria-label={`hear ${sound.name} on the ${sound.board.title}`} onClick={() => hear(sound)} />
          </div>
        );
      })}
      <div className="w-[5.25rem] sm:w-[6.5rem]">{choice('not sure')}</div>
    </div>
  );
}
