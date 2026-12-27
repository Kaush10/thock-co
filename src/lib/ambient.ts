import { useSyncExternalStore } from 'react';

// Shared volume. Off on every visit until the visitor turns it on; only the
// volume they chose is remembered. The track isn't downloaded until it first plays.

const SRC = `${import.meta.env.BASE_URL}audio/Spaces.mp3`;
const VOLUME_KEY = 'thock-volume';
const DEFAULT_VOLUME = 51;
const MAX_GAIN = 0.75; // full slider = 75% of the track's level
const FADE_MS = 1500;

export type AmbientState = {
  on: boolean;
  /** 0–100, as shown on the slider. Kept while off so it can be restored. */
  volume: number;
};

function readSavedVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    if (raw === null) return DEFAULT_VOLUME;
    const savedVolume = Number(raw);
    return Number.isInteger(savedVolume) && savedVolume > 0 && savedVolume <= 100
      ? savedVolume
      : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function writeSavedVolume(volume: number) {
  try {
    localStorage.setItem(VOLUME_KEY, String(volume));
  } catch {
    // Ignore blocked storage (e.g. Safari Private mode) and keep in-memory state.
  }
}

let state: AmbientState = {
  on: false,
  volume: readSavedVolume(),
};

const listeners = new Set<() => void>();
let audio: HTMLAudioElement | null = null;
let musicOn = false;
let ducked = false;
let keys: { context: AudioContext; output: GainNode } | undefined;
let preview: AudioBufferSourceNode | undefined;
let fadeFrame = 0;
let playRequestId = 0;

function emit(next: Partial<AmbientState>) {
  state = { ...state, ...next };
  if (!state.on) closeKeys();
  else if (keys) keys.output.gain.setTargetAtTime(state.volume / 100, keys.context.currentTime, 0.003);
  listeners.forEach((listener) => listener());
}

export function closeKeys() {
  if (!keys) return;
  keys.output.disconnect();
  void keys.context.close().catch(() => {});
  keys = undefined;
  preview = undefined;
}

function keysUnavailable() {
  if (musicOn) closeKeys();
  else emit({ on: false });
}

/**
 * One output for overlapping strikes. Never initialize audio on a muted visit.
 * A board preview cuts off the previous preview. Typed strikes can overlap.
 * Returns how long the browser takes to get it to the speakers, in ms.
 */
export function playKey(samples: Float32Array<ArrayBuffer>, sampleRate: number, isPreview = false) {
  if (!state.on) return;
  if (!keys) {
    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      const output = context.createGain();
      output.gain.value = state.volume / 100;
      output.connect(context.destination);
      keys = { context, output };
    } catch {
      void context?.close().catch(() => {});
      return keysUnavailable();
    }
  }
  const { context, output } = keys;
  if (context.state !== 'running') {
    void context.resume().catch(() => {
      if (keys?.context === context && context.state !== 'running') keysUnavailable();
    });
  }
  const source = context.createBufferSource();
  source.buffer = context.createBuffer(1, samples.length, sampleRate);
  source.buffer.copyToChannel(samples, 0);
  source.playbackRate.value = 0.99 + Math.random() * 0.02;
  source.connect(output);
  if (isPreview) {
    preview?.stop();
    preview = source;
    source.onended = () => { if (preview === source) preview = undefined; };
  }
  source.start();
  return (context.baseLatency + (context.outputLatency || 0)) * 1000;
}

function fadeTo(target: number, then?: () => void) {
  if (!audio) return;
  cancelAnimationFrame(fadeFrame);
  fadeFrame = 0;
  const el = audio;
  const from = el.volume;
  if (from === target) {
    then?.();
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / FADE_MS));
    el.volume = from + (target - from) * (1 - Math.pow(1 - t, 3));
    if (t < 1) {
      fadeFrame = requestAnimationFrame(step);
    } else {
      fadeFrame = 0;
      then?.();
    }
  };
  fadeFrame = requestAnimationFrame(step);
}

const gain = (volume: number) => (volume / 100) * MAX_GAIN * (ducked ? 0.15 : 1);

export function setAmbientOn(on: boolean, withMusic = true) {
  if (on === state.on) return;
  const requestId = ++playRequestId;
  musicOn = on && withMusic;
  emit({ on });
  if (musicOn) {
    cancelAnimationFrame(fadeFrame);
    fadeFrame = 0;
    audio ??= Object.assign(new Audio(SRC), { loop: true, volume: 0 });
    const el = audio;
    el.play().then(
      () => {
        if (requestId !== playRequestId) {
          if (!musicOn) el.pause();
          return;
        }
        fadeTo(gain(state.volume));
      },
      // Autoplay rules or a missing file: show it as off rather than lie.
      () => {
        if (requestId !== playRequestId) return;
        musicOn = false;
        if (!keys) emit({ on: false });
      },
    );
  } else {
    fadeTo(0, () => {
      if (!musicOn) audio?.pause();
    });
  }
}

export function toggleAmbient() {
  setAmbientOn(!state.on);
}

/** Sets the slider volume. Dragging to 0 turns the music off; above 0 turns it on. */
export function setAmbientVolume(volume: number) {
  if (!Number.isFinite(volume)) return;
  const clamped = Math.max(0, Math.min(100, Math.round(volume)));
  if (clamped === 0) {
    setAmbientOn(false);
    return;
  }
  emit({ volume: clamped });
  writeSavedVolume(clamped);
  if (!state.on) setAmbientOn(true);
  else if (musicOn && audio) {
    cancelAnimationFrame(fadeFrame);
    fadeFrame = 0;
    audio.volume = gain(clamped);
  }
}

/** Quiets the ambient music while something else is playing (e.g. a sound test), then restores it. */
export function duckAmbient(quiet: boolean) {
  ducked = quiet;
  if (musicOn) fadeTo(gain(state.volume));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAmbient() {
  return useSyncExternalStore(subscribe, () => state);
}
