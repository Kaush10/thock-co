import type { SoundProfile } from '../data/builds';

export const SAMPLE_RATE = 24000;

/** Mono impulse for both the live waveform and Web Audio. Times are in ms. */
export function synthesizeKey(profile: SoundProfile, key: string) {
  const { bodyHz, plateHz, decayMs, brightness, tactile } = profile;
  const space = key === ' ';
  const stabilized = space || key === 'enter' || key === 'backspace' || key === 'shift';
  const pitch = space ? 0.72 : key === 'enter' ? 0.84 : key.length > 1 ? 0.92 : 0.97 + (key.charCodeAt(0) % 9) * 0.008;
  const impact = tactile ? 9 : 3;
  const samples = new Float32Array(SAMPLE_RATE * 0.12);

  // A short burst excites the case, plate and cap at inharmonic frequencies.
  // Seed the contact noise per key so the display matches the sound.
  let seed = key.charCodeAt(0);
  function strike(start: number, level: number, tuning: number, decay: number) {
    const offset = start * SAMPLE_RATE / 1000;
    for (let i = offset; i < samples.length; i++) {
      const t = (i - offset) / SAMPLE_RATE;
      seed = (seed * 16807) % 2147483647;
      const noise = seed / 1073741824 - 1;
      const envelope = Math.exp(-1000 * t / decay);
      // The cap briefly flexes at contact before settling into the case resonance.
      const phase = 2 * Math.PI * tuning * pitch * (t + 0.00055 * (1 - Math.exp(-t * 320)));
      const body = Math.sin(bodyHz * phase) + 0.46 * Math.sin(bodyHz * 1.63 * phase);
      const plate = Math.sin(plateHz * phase) + 0.5 * Math.sin(plateHz * 1.41 * phase);
      const contact = noise * Math.exp(-t * 420);
      samples[i] += level * (body * envelope + brightness * (plate * envelope * envelope + contact));
    }
  }

  // Stem travel (a separate bump on tactiles), bottom-out, stabilizer and return.
  strike(0, tactile ? 0.12 : 0.045, 1.48, 2.4);
  strike(impact, space ? 0.25 : 0.2, 1, space ? decayMs * 1.28 : decayMs);
  if (stabilized) strike(impact + 2, space ? 0.105 : 0.06, 1.86, 4);
  strike(impact + 56, 0.065, 1.34, decayMs * 0.48);
  return samples;
}

export interface KeyReading {
  /** From the start of the press to its loudest moment. */
  peakMs: number;
  /** From the loudest moment until the strike has dropped 20 dB. */
  decayMs: number;
  /** The strongest tone. */
  pitchHz: number;
  /** Strength of each tone from LOW_HZ to HIGH_HZ, evenly spaced by ear. */
  spectrum: number[];
}

export const LOW_HZ = 100;
export const HIGH_HZ = 8000;
const TONES = 480;
// Longer than half a cycle of the deepest spacebar, so a zero crossing isn't taken for silence.
const QUIET = SAMPLE_RATE * 0.003;

/** Measures a key from the samples that get played, not from the profile behind them. */
export function readKey(samples: Float32Array): KeyReading {
  let peak = 0;
  samples.forEach((sample, i) => { if (Math.abs(sample) > Math.abs(samples[peak])) peak = i; });
  const floor = Math.abs(samples[peak]) / 10;
  let end = peak;
  for (let i = peak; i < samples.length && i - end < QUIET; i++) {
    if (Math.abs(samples[i]) > floor) end = i;
  }

  const toneAt = (i: number) => LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / (TONES - 1));
  // Goertzel: how much of one tone is in the signal, without a full transform.
  const spectrum = Array.from({ length: TONES }, (_, i) => {
    const turn = 2 * Math.cos(2 * Math.PI * toneAt(i) / SAMPLE_RATE);
    let last = 0;
    let before = 0;
    for (let n = 0; n < samples.length; n++) {
      const next = samples[n] + turn * last - before;
      before = last;
      last = next;
    }
    return Math.sqrt(Math.max(0, last * last + before * before - turn * last * before));
  });

  return {
    peakMs: peak * 1000 / SAMPLE_RATE,
    decayMs: (end - peak) * 1000 / SAMPLE_RATE,
    pitchHz: toneAt(spectrum.indexOf(Math.max(...spectrum))),
    spectrum,
  };
}
