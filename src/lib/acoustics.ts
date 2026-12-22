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
