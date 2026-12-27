import { useEffect, useRef, useState } from 'react';
import { duckAmbient, useAmbient } from '../lib/ambient';
import { DotWave } from './DotMatrix';
import { Keycap, Kbd } from './Keycap';
import { Panel } from './Panel';
import { useWaveform } from './useWaveform';

const COLUMNS = 60;
const LED_STEP_MS = 70;

export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

// A flat, quiet line for boards that haven't been recorded yet.
const SILENCE = Array.from({ length: COLUMNS }, (_, i) => (i % 9 === 0 ? 0.18 : 0.08));

const INTERACTIVE_SELECTOR =
  'input, textarea, select, button, a, summary, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="slider"]';

/**
 * A board's typing test: the recording drawn as an LED meter that lights up as
 * it plays. With sound on, Space plays and pauses it anywhere on the page.
 */
export function SoundTest({ src, note, title = 'sound test' }: { src?: string; note?: string; title?: string }) {
  const peaks = useWaveform(src, COLUMNS);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  // Boards point at their conventional sound file; it may not exist yet.
  const [missing, setMissing] = useState(false);

  const recorded = Boolean(src) && !missing;
  const { on } = useAmbient();
  // While muted, Space keeps scrolling the page. It can always stop a recording that's playing.
  const spaceToggles = recorded && (on || playing);

  useEffect(() => {
    setPlaying(false);
    setProgress(0);
    setDuration(0);
    setMissing(false);
    if (!src) return;

    const audio = new Audio(src);
    audio.preload = 'metadata';
    audioRef.current = audio;
    const onMeta = () => {
      setDuration(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0);
    };
    const onError = () => {
      setMissing(true);
      setPlaying(false);
    };
    const onPause = () => {
      if (audio.paused) setPlaying(false);
    };
    const onEnd = () => {
      setPlaying(false);
      setProgress(1);
    };
    audio.addEventListener('error', onError);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnd);
    return () => {
      audio.removeEventListener('error', onError);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnd);
      audio.pause();
      audioRef.current = null;
    };
  }, [src]);

  // LEDs step rather than glide: sample the playhead on a fixed beat.
  useEffect(() => {
    if (!playing) return;
    duckAmbient(true);
    const id = setInterval(() => {
      const audio = audioRef.current;
      if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
        setProgress(Math.min(1, Math.max(0, audio.currentTime / audio.duration)));
      }
    }, LED_STEP_MS);
    return () => {
      clearInterval(id);
      duckAmbient(false);
    };
  }, [playing]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio || !recorded) return;
    // play() clears paused immediately, even while the audio is still loading.
    if (!audio.paused) {
      audio.pause();
      setPlaying(false);
      return;
    }
    if (audio.ended || progress >= 1) audio.currentTime = 0;
    setPlaying(true);
    void audio.play().catch(() => {
      if (audioRef.current === audio && audio.paused) setPlaying(false);
    });
  };

  // Unless the visitor is typing or on another control.
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    if (!spaceToggles) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.code !== 'Space' || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (target instanceof Element && target.closest(INTERACTIVE_SELECTOR)) return;
      event.preventDefault();
      toggleRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [spaceToggles]);
  // Touch screens have no space bar to point at.
  const finePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
  return (
    <Panel as="section" className="shadow-[0_0_0_1px_var(--line),0_30px_80px_rgba(255,0,170,0.07)]">
      <div className="flex items-baseline justify-between">
        <h2 className="t-small text-bone">{title}</h2>
        {recorded && (
          <span className="t-caption tabular-nums">
            <span className={playing ? 'text-signal' : ''}>{clock(progress * duration)}</span> / {clock(duration)}
          </span>
        )}
      </div>
      <DotWave
        peaks={recorded && peaks ? peaks : SILENCE}
        progress={recorded ? progress : 0}
        rows={15}
        label={recorded ? `${title} waveform` : undefined}
        className="my-4"
      />
      <div className="flex items-center gap-5">
        <Keycap
          variant={recorded ? 'signal' : 'dark'}
          align="label"
          down={playing}
          onClick={toggle}
          disabled={!recorded}
          aria-label={playing ? 'pause the sound test' : 'play the sound test'}
          legend={`${playing ? '❚❚' : '▶'}  ${finePointer && spaceToggles ? 'space' : playing ? 'pause' : 'play'}`}
          className="min-w-32"
        />
        <p className="t-caption">
          {recorded ? (note ?? (spaceToggles && <>press <Kbd>space</Kbd> to play or pause.</>)) : 'no recording yet.'}
        </p>
      </div>
    </Panel>
  );
}
