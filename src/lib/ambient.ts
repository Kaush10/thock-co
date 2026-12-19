import { useSyncExternalStore } from 'react';

// Ambient music. Off on every visit until the visitor turns it on; only the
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
  if (typeof localStorage === 'undefined') return DEFAULT_VOLUME;
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    if (raw === null) return DEFAULT_VOLUME;
    const savedVolume = Number(raw);
    return Number.isFinite(savedVolume) && savedVolume > 0 && savedVolume <= 100
      ? savedVolume
      : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function writeSavedVolume(volume: number) {
  if (typeof localStorage === 'undefined') return;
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
let fadeFrame = 0;
let playRequestId = 0;

function emit(next: Partial<AmbientState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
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

const gain = (volume: number) => (volume / 100) * MAX_GAIN;

export function setAmbientOn(on: boolean) {
  if (on === state.on) return;
  const requestId = ++playRequestId;
  emit({ on });
  if (on) {
    cancelAnimationFrame(fadeFrame);
    fadeFrame = 0;
    audio ??= Object.assign(new Audio(SRC), { loop: true, volume: 0 });
    const el = audio;
    el.play().then(
      () => {
        if (requestId !== playRequestId || !state.on) {
          if (!state.on) el.pause();
          return;
        }
        fadeTo(gain(state.volume));
      },
      // Autoplay rules or a missing file: show it as off rather than lie.
      () => {
        if (requestId !== playRequestId) return;
        emit({ on: false });
      },
    );
  } else {
    fadeTo(0, () => {
      if (!state.on) audio?.pause();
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
  else if (audio) {
    cancelAnimationFrame(fadeFrame);
    fadeFrame = 0;
    audio.volume = gain(clamped);
  }
}

/** Quiets the ambient music while something else is playing (e.g. a sound test), then restores it. */
export function duckAmbient(ducked: boolean) {
  if (!state.on || !audio) return;
  fadeTo(ducked ? gain(state.volume) * 0.15 : gain(state.volume));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAmbient() {
  return useSyncExternalStore(subscribe, () => state);
}
