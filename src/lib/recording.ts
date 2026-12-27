import { SAMPLE_RATE, type KeyReading } from './acoustics';

/** A visitor's clip, cut into the key presses in it. It only ever exists in memory. */
export interface Recording {
  /** Each press from its first contact, as long as a synthesized key. Never empty. */
  strikes: Float32Array<ArrayBuffer>[];
  /** The press being compared. Starts at the strongest clean one. */
  chosen: number;
  /** The clip ran past LISTEN_S, so the rest was left out. */
  trimmed: boolean;
}

export type Problem = 'too big' | 'not audio' | 'no keys';

const MAX_BYTES = 10_000_000;
export const LISTEN_S = 20;

const MS = SAMPLE_RATE / 1000;
const STRIKE_MS = 120;
/** Quieter than this is dither, not a key. */
const FAINT = 0.002;
/** As loud as the synthesized boards, for a fair listen. */
const PEAK = 0.4;

const loudest = (samples: Float32Array) => samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);

/** Finds each key press in a clip, however loud or noisy the recording is. */
function cut(clip: Float32Array) {
  const level = Array.from({ length: Math.ceil(clip.length / MS) }, (_, ms) => loudest(clip.subarray(ms * MS, (ms + 1) * MS)));
  const top = (from: number, to: number) => Math.max(0, ...level.slice(Math.max(0, from), to));
  // The quietest fifth of a clip is the room it was recorded in. A key stands well clear of that.
  const room = [...level].sort((a, b) => a - b)[Math.floor(level.length / 5)];
  const gate = Math.max(0.15 * top(0, level.length), 5 * room, FAINT);

  const strikes: Float32Array<ArrayBuffer>[] = [];
  let chosen = 0;
  let clearest = -Infinity;
  let end = 0;
  for (let ms = 0; ms < level.length; ms++) {
    // Loud already means it's still ringing from the last one.
    if (level[ms] < gate || level[ms - 1] >= gate) continue;
    const peak = top(ms, ms + 20);
    // Back up to the first contact: a quiet click or bump can come just before the key lands.
    const quiet = Math.max(0.05 * peak, 2 * room);
    let start = ms;
    for (let back = ms - 1; back >= Math.max(end, ms - 20) && start - back <= 8; back--) if (level[back] > quiet) start = back;
    end = start + STRIKE_MS;

    const strike = new Float32Array(STRIKE_MS * MS);
    strike.set(clip.subarray(start * MS, end * MS));
    // Fade the last 5 ms, so the cut doesn't click.
    const gain = PEAK / top(start, end);
    strikes.push(strike.map((sample, i) => sample * gain * Math.min(1, (strike.length - i) / (5 * MS))));

    const landed = level.indexOf(peak, ms);
    const clear = peak - Math.max(top(start - 30, start), top(landed + 40, end));
    if (clear > clearest) [clearest, chosen] = [clear, strikes.length - 1];
    ms = end - 1;
  }
  return { strikes, chosen };
}

/** Opens a visitor's audio file in the browser. Nothing is uploaded or kept. */
export async function importRecording(file: Blob): Promise<Recording | Problem> {
  if (file.size > MAX_BYTES) return 'too big';
  let audio: AudioBuffer;
  try {
    // Decodes at the rate every other key is measured at, without opening the speakers.
    audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    return 'not audio';
  }
  const clip = new Float32Array(Math.min(audio.length, LISTEN_S * SAMPLE_RATE));
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const samples = audio.getChannelData(channel);
    for (let i = 0; i < clip.length; i++) clip[i] += samples[i] / audio.numberOfChannels;
  }
  const { strikes, chosen } = cut(clip);
  return strikes.length ? { strikes, chosen, trimmed: audio.length > clip.length } : 'no keys';
}

/** Opens the microphone as it is. The cleanup browsers do for calls would remove the sound of the keys. */
export async function openMicrophone() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
}

export const closeMicrophone = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());

/** How far apart two keys are in pitch, in decay, and in the shape of their spectrums. */
const GAPS: ((a: KeyReading, b: KeyReading) => number)[] = [
  (a, b) => Math.abs(Math.log2(a.pitchHz / b.pitchHz)),
  (a, b) => Math.abs(a.decayMs - b.decayMs),
  (a, b) => {
    const [topA, topB] = [Math.max(...a.spectrum), Math.max(...b.spectrum)];
    return a.spectrum.reduce((sum, tone, i) => sum + Math.abs(tone / topA - b.spectrum[i] / topB), 0);
  },
];

/** Boards from most to least like a reading. The three gaps count equally, each as a share of its widest. */
export function nearest<T extends { reading: KeyReading }>(yours: KeyReading, boards: T[]) {
  const far = boards.map(() => 0);
  for (const gap of GAPS) {
    const gaps = boards.map((board) => gap(yours, board.reading));
    const widest = Math.max(...gaps);
    if (widest > 0) gaps.forEach((value, i) => { far[i] += value / widest; });
  }
  return boards.map((board, i) => ({ board, far: far[i] })).sort((a, b) => a.far - b.far).map(({ board }) => board);
}
