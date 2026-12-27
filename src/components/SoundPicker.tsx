import { useEffect, useMemo, useState } from 'react';
import { SOUNDS as NAMED } from '../data/sounds';
import { RUN_MS, SAMPLE_RATE, synthesizeRun } from '../lib/acoustics';
import { closeKeys, playKey, setAmbientOn, useAmbient } from '../lib/ambient';
import { DotWave, Keycap } from '../system';
import { computeWaveformPeaks } from '../system/useWaveform';

const COLUMNS = 48;
const LED_STEP_MS = 70;

export { NAMED as SOUNDS };

type SynthesizedSound = (typeof NAMED)[number] & {
  samples: Float32Array<ArrayBuffer>;
  wave: number[];
};

let cachedSounds: SynthesizedSound[] | undefined;
function getSynthesizedSounds(): SynthesizedSound[] {
  return (cachedSounds ??= NAMED.map((sound) => {
    const samples = synthesizeRun(sound.board.sound);
    return { ...sound, samples, wave: computeWaveformPeaks(samples, COLUMNS) };
  }));
}

/** Pick a sound, and hear any of them typed on a real board first. */
export function SoundPicker({ value, onPick }: { value?: string; onPick: (name: string) => void }) {
  const sounds = useMemo(getSynthesizedSounds, []);
  const { on } = useAmbient();
  const [playing, setPlaying] = useState<{ sound: SynthesizedSound; at: number }>();

  useEffect(() => closeKeys, []);
  useEffect(() => { if (!on) setPlaying(undefined); }, [on]);

  // LEDs step along the wave while it plays, then go out.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const at = playing.at + LED_STEP_MS;
      setPlaying(at < RUN_MS ? { ...playing, at } : undefined);
    }, LED_STEP_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  const hear = (sound: SynthesizedSound) => {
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
      {sounds.map((sound) => {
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
