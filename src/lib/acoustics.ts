import type { SoundProfile } from '../data/builds';

export const SAMPLE_RATE = 24000;

/** How one kind of key sounds beside a letter on the same board. */
interface Voice {
  /** A wider cap over more of the case rings lower. */
  pitch: number;
  level: number;
  /** How long it rings. */
  ring: number;
  /** A long key's stabilizer, tapping its housing just after the key lands. A longer wire taps lower. */
  wire?: { level: number; pitch: number };
}

// Pitches sit 7% apart. Closer than that, the sound of the key coming back up can hide the gap.
const LETTER: Voice = { pitch: 1, level: 0.2, ring: 1 };
const MODIFIER: Voice = { pitch: 0.89, level: 0.2, ring: 0.94 };
const LONG_KEYS: Record<string, Voice> = {
  backspace: { pitch: 0.955, level: 0.2, ring: 0.88, wire: { level: 0.07, pitch: 2.1 } },
  shift: { pitch: 0.83, level: 0.2, ring: 1.05, wire: { level: 0.06, pitch: 1.86 } },
  enter: { pitch: 0.77, level: 0.21, ring: 1.12, wire: { level: 0.07, pitch: 1.7 } },
  ' ': { pitch: 0.71, level: 0.25, ring: 1.28, wire: { level: 0.105, pitch: 1.5 } },
};

// Sculpted caps are taller away from the home row, and a taller cap rings lower.
const ROWS: [keys: string, pitch: number][] = [
  ['1!2@3#4$5%6^7&8*9(0)-_=+', 0.94],
  ['qwertyuiop[{]}\\|', 0.97],
  ['zxcvbnm,<.>/?', 0.985],
];

function pitchOf(key: string, voice: Voice) {
  if (voice !== LETTER) return voice.pitch;
  const row = ROWS.find(([keys]) => keys.includes(key))?.[1] ?? 1;
  return row * (0.97 + (key.charCodeAt(0) % 9) * 0.008);
}

/** Mono impulse for both the live waveform and Web Audio. Times are in ms. */
export function synthesizeKey(profile: SoundProfile, key: string) {
  const { bodyHz, plateHz, decayMs, brightness, tactile } = profile;
  const voice = LONG_KEYS[key] ?? (key.length > 1 ? MODIFIER : LETTER);
  const pitch = pitchOf(key, voice);
  const impact = tactile ? 9 : 3;
  const samples = new Float32Array(SAMPLE_RATE * 0.12);
  const invRate = 1 / SAMPLE_RATE;
  const flexStep = Math.exp(-320 * invRate);
  const contactStep = Math.exp(-420 * invRate);
  const bodyHarm = bodyHz * 1.63;
  const plateHarm = plateHz * 1.41;

  // A short burst excites the case, plate and cap at inharmonic frequencies.
  // Seed the contact noise per key so the display matches the sound.
  let seed = key.charCodeAt(0);
  function strike(start: number, level: number, tuning: number, decay: number) {
    const offset = start * SAMPLE_RATE / 1000;
    const phaseScale = 2 * Math.PI * tuning * pitch;
    const envStep = Math.exp(-1000 * invRate / decay);
    let env = 1;
    let flex = 1;
    let contactDecay = 1;
    for (let i = offset; i < samples.length; i++) {
      const t = (i - offset) * invRate;
      seed = (seed * 16807) % 2147483647;
      const noise = seed / 1073741824 - 1;
      // The cap briefly flexes at contact before settling into the case resonance.
      const phase = phaseScale * (t + 0.00055 * (1 - flex));
      const body = Math.sin(bodyHz * phase) + 0.46 * Math.sin(bodyHarm * phase);
      const plate = Math.sin(plateHz * phase) + 0.5 * Math.sin(plateHarm * phase);
      const contact = noise * contactDecay;
      samples[i] += level * (body * env + brightness * (plate * env * env + contact));
      env *= envStep;
      flex *= flexStep;
      contactDecay *= contactStep;
    }
  }

  // Stem travel (a separate bump on tactiles), bottom-out, stabilizer and return.
  strike(0, tactile ? 0.12 : 0.045, 1.48, 2.4);
  strike(impact, voice.level, 1, decayMs * voice.ring);
  if (voice.wire) strike(impact + 2, voice.wire.level, voice.wire.pitch, 4);
  strike(impact + 56, 0.065, 1.34, decayMs * 0.48);
  return samples;
}

// "Thock", a space, a slip and Enter: every kind of key, at an uneven typing pace.
const RUN: [key: string, at: number][] = [
  ['shift', 0], ['t', 80], ['h', 200], ['o', 310], ['c', 440], ['k', 545], [' ', 700], ['backspace', 880], ['enter', 1060],
];
export const RUN_MS = 1180;

/** A short run of typing, for hearing a board rather than a single key. */
export function synthesizeRun(profile: SoundProfile) {
  const samples = new Float32Array(SAMPLE_RATE * RUN_MS / 1000);
  for (const [key, at] of RUN) {
    const offset = at * SAMPLE_RATE / 1000;
    const keyBuf = synthesizeKey(profile, key);
    for (let i = 0; i < keyBuf.length; i++) samples[offset + i] += keyBuf[i];
  }
  return samples;
}

/** One key from a recording, which plays whichever key is pressed. */
export interface RecordedKey {
  tone: string;
  samples: Float32Array<ArrayBuffer>;
}
export type KeySound = SoundProfile | RecordedKey;

export const keySamples = (sound: KeySound, key: string) => ('samples' in sound ? sound.samples : synthesizeKey(sound, key));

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

// Zero-padded 8192-point radix-2 FFT tables and log-spaced frequency bins,
// computed once so measuring a key does zero scratch allocations.
const FFT_N = 8192;
const TONE_HZ = new Float64Array(TONES);
// Interpolate the complex spectrum around each requested tone. Linear interpolation
// can attenuate a peak between bins enough to change which tone wins.
const TAPS = 12;
const FIRST_BIN = new Uint32Array(TONES);
const WEIGHTS = new Float64Array(TONES * TAPS);
const TONE_TURN = new Float64Array(TONES);
for (let i = 0; i < TONES; i++) {
  const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / (TONES - 1));
  TONE_HZ[i] = hz;
  const bin = hz * FFT_N / SAMPLE_RATE;
  FIRST_BIN[i] = Math.floor(bin) - TAPS / 2 + 1;
  const x = bin - FIRST_BIN[i];
  for (let j = 0; j < TAPS; j++) {
    let weight = 1;
    for (let k = 0; k < TAPS; k++) if (k !== j) weight *= (x - k) / (j - k);
    WEIGHTS[i * TAPS + j] = weight;
  }
  TONE_TURN[i] = 2 * Math.cos((2 * Math.PI * hz) / SAMPLE_RATE);
}

const BIT_REV = new Uint32Array(FFT_N);
for (let i = 0, j = 0; i < FFT_N; i++) {
  BIT_REV[i] = j;
  let bit = FFT_N >> 1;
  while (j & bit) {
    j ^= bit;
    bit >>= 1;
  }
  j |= bit;
}

const COS_TABLE = new Float64Array(FFT_N >> 1);
const SIN_TABLE = new Float64Array(FFT_N >> 1);
for (let i = 0; i < (FFT_N >> 1); i++) {
  const angle = (-2 * Math.PI * i) / FFT_N;
  COS_TABLE[i] = Math.cos(angle);
  SIN_TABLE[i] = Math.sin(angle);
}

const fftRe = new Float64Array(FFT_N);
const fftIm = new Float64Array(FFT_N);

function spectrumViaFft(samples: Float32Array): { spectrum: number[]; maxIdx: number } {
  fftRe.fill(0);
  fftIm.fill(0);
  // Center the strike around time zero to limit phase change between bins.
  const offset = FFT_N - Math.floor(samples.length / 2);
  for (let i = 0; i < samples.length; i++) fftRe[BIT_REV[(offset + i) % FFT_N]] = samples[i];

  for (let size = 2; size <= FFT_N; size <<= 1) {
    const half = size >> 1;
    const step = FFT_N / size;
    for (let i = 0; i < FFT_N; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const wr = COS_TABLE[k];
        const wi = SIN_TABLE[k];
        const i1 = i + j;
        const i2 = i1 + half;
        const tr = wr * fftRe[i2] - wi * fftIm[i2];
        const ti = wr * fftIm[i2] + wi * fftRe[i2];
        fftRe[i2] = fftRe[i1] - tr;
        fftIm[i2] = fftIm[i1] - ti;
        fftRe[i1] += tr;
        fftIm[i1] += ti;
      }
    }
  }

  const spectrum = new Array<number>(TONES);
  let maxVal = -1;
  let maxIdx = 0;
  for (let i = 0; i < TONES; i++) {
    let r = 0;
    let m = 0;
    for (let j = 0; j < TAPS; j++) {
      const weight = WEIGHTS[i * TAPS + j];
      const bin = FIRST_BIN[i] + j;
      r += weight * fftRe[bin];
      m += weight * fftIm[bin];
    }
    const mag = Math.hypot(r, m);
    spectrum[i] = mag;
    if (mag > maxVal) {
      maxVal = mag;
      maxIdx = i;
    }
  }
  return { spectrum, maxIdx };
}

function spectrumViaGoertzel(samples: Float32Array): { spectrum: number[]; maxIdx: number } {
  const spectrum = new Array<number>(TONES);
  let maxVal = -1;
  let maxIdx = 0;
  for (let i = 0; i < TONES; i++) {
    const turn = TONE_TURN[i];
    let last = 0;
    let before = 0;
    for (let n = 0; n < samples.length; n++) {
      const next = samples[n] + turn * last - before;
      before = last;
      last = next;
    }
    const mag = Math.sqrt(Math.max(0, last * last + before * before - turn * last * before));
    spectrum[i] = mag;
    if (mag > maxVal) {
      maxVal = mag;
      maxIdx = i;
    }
  }
  return { spectrum, maxIdx };
}

/** Measures a key from the samples that get played, not from the profile behind them. */
export function readKey(samples: Float32Array): KeyReading {
  let peak = 0;
  let peakAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peakAbs) {
      peakAbs = abs;
      peak = i;
    }
  }
  const floor = peakAbs / 10;
  let end = peak;
  for (let i = peak; i < samples.length && i - end < QUIET; i++) {
    if (Math.abs(samples[i]) > floor) end = i;
  }

  const { spectrum, maxIdx } = samples.length <= FFT_N / 2 ? spectrumViaFft(samples) : spectrumViaGoertzel(samples);

  return {
    peakMs: peak * 1000 / SAMPLE_RATE,
    decayMs: (end - peak) * 1000 / SAMPLE_RATE,
    pitchHz: TONE_HZ[maxIdx],
    spectrum,
  };
}
