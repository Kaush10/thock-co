import { useMemo } from 'react';
import type { SoundProfile } from '../data/builds';
import { HIGH_HZ, LOW_HZ, readKey, synthesizeKey } from '../lib/acoustics';
import { DotGrid, DotWave } from './DotMatrix';
import { computeWaveformPeaks } from './useWaveform';

const BAND_ROWS = 6;

export const ms = (value: number) => `${Math.round(value)} ms`;
export const hz = (value: number) => `${Math.round(value / 10) * 10} Hz`;

/** What one key sounds like on a board: its waveform, its tones from low to high, and the figures. */
export function SoundReading({ sound, keyId, lit, columns, inputId }: {
  sound: SoundProfile;
  keyId: string;
  lit: boolean;
  columns: number;
  /** The control that plays this board, so its picture can be clicked too. */
  inputId?: string;
}) {
  const { wave, bands, reading } = useMemo(() => {
    const samples = synthesizeKey(sound, keyId);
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
