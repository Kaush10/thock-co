import { useMemo } from 'react';
import type { Build } from '../data/builds';
import { HIGH_HZ, keySamples, LOW_HZ, readKey, type KeyReading, type KeySound, type RecordedKey } from '../lib/acoustics';
import { DotGrid, DotWave } from './DotMatrix';
import { computeWaveformPeaks } from './useWaveform';

const BAND_ROWS = 6;
const OVERLAY_COLS = 60;
const OVERLAY_ROWS = 20;

const toTen = (value: number) => Math.round(value / 10) * 10;
export const ms = (value: number) => `${Math.round(value)} ms`;
export const hz = (value: number) => `${toTen(value)} Hz`;

/** What one key sounds like on a board: its waveform, its tones from low to high, and the figures. */
export function SoundReading({ sound, keyId, lit, columns, inputId }: {
  sound: KeySound;
  keyId: string;
  lit: boolean;
  columns: number;
  /** The control that plays this board, so its picture can be clicked too. */
  inputId?: string;
}) {
  const { wave, bands, reading } = useMemo(() => {
    const samples = keySamples(sound, keyId);
    const reading = readKey(samples);
    return { wave: computeWaveformPeaks(samples, columns), bands: computeWaveformPeaks(reading.spectrum, columns), reading };
  }, [sound, keyId, columns]);

  return (
    <div>
      <label htmlFor={inputId} className={inputId && 'block cursor-pointer'}>
        <DotWave peaks={wave} rows={13} progress={lit ? 1 : 0} />
        <DotGrid
          cols={columns}
          rows={BAND_ROWS}
          className="mt-3"
          state={(col, row) => (BAND_ROWS - row > Math.round(bands[col] * BAND_ROWS) ? 'off' : lit ? 'lit' : 'idle')}
        />
      </label>
      <p className="t-caption mt-1 flex justify-between" aria-hidden><span>{LOW_HZ} Hz</span><span>{HIGH_HZ / 1000} kHz</span></p>
      <dl className={`t-small mt-3 flex justify-between tabular-nums ${inputId ? 'flex-col gap-1' : ''}`}>
        {[['peak', ms(reading.peakMs)], ['decay', ms(reading.decayMs)], ['pitch', hz(reading.pitchHz)]].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="text-ash">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** One of the builds, or the visitor's own board. */
export type Playable = Build | { title: string; sound: RecordedKey };

export interface MeasuredBuild {
  build: Playable;
  reading: KeyReading;
}

/** Compares the rounded figures on screen, so the sentence always agrees with the table. */
function difference(live: MeasuredBuild, other: MeasuredBuild) {
  const pitch = toTen(live.reading.pitchHz) - toTen(other.reading.pitchHz);
  const decay = Math.round(live.reading.decayMs) - Math.round(other.reading.decayMs);
  const parts = [
    pitch && `is ${Math.abs(pitch)}\u00a0Hz ${pitch > 0 ? 'higher' : 'deeper'}`,
    decay && `fades ${Math.abs(decay)}\u00a0ms ${decay > 0 ? 'later' : 'sooner'}`,
  ].filter(Boolean);
  return `${live.build.title} ${parts.length ? `${parts.join(' and ')} than` : 'measures the same as'} ${other.build.title}.`;
}

const TICKS = [[LOW_HZ, '100 Hz'], [300, '300'], [1000, '1 kHz'], [3000, '3 kHz'], [HIGH_HZ, '8 kHz']] as const;

/** Two boards' tones on one grid, each scaled to its own loudest: the live board's as a line over the other's. */
export function SpectrumOverlay({ live, other, lit }: { live: MeasuredBuild; other: MeasuredBuild; lit: boolean }) {
  const [line, fill] = useMemo(
    () => [live, other].map(({ reading }) => computeWaveformPeaks(reading.spectrum, OVERLAY_COLS).map((peak) => Math.round(peak * OVERLAY_ROWS))),
    [live, other],
  );
  return (
    <figure>
      <DotGrid
        cols={OVERLAY_COLS}
        rows={OVERLAY_ROWS}
        label={`${live.build.title} over ${other.build.title}, from 100 Hz to 8 kHz`}
        state={(col, row) => {
          const level = OVERLAY_ROWS - row;
          const top = line[col];
          // Reach down to the lower neighbour, so steep slopes stay joined up.
          const foot = lit ? 0 : Math.min(top, Math.min(line[col - 1] ?? top, line[col + 1] ?? top) + 1);
          if (level <= top && level >= foot) return 'lit';
          return level <= fill[col] ? 'idle' : 'off';
        }}
      />
      <div className="t-caption relative mt-1.5 h-5" aria-hidden>
        {TICKS.map(([tone, label], i) => (
          <span
            key={label}
            className={`absolute whitespace-nowrap ${i === 0 ? '' : i === TICKS.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: `${100 * Math.log(tone / LOW_HZ) / Math.log(HIGH_HZ / LOW_HZ)}%` }}
          >
            {label}
          </span>
        ))}
      </div>
      <figcaption className="t-body mt-3 text-pretty" aria-live="polite">{difference(live, other)}</figcaption>
    </figure>
  );
}
