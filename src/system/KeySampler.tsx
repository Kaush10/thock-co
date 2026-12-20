import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Volume2, VolumeX } from 'lucide-react';
import { builds, type Build } from '../data/builds';
import { SAMPLE_RATE, synthesizeKey } from '../lib/acoustics';
import { playKey, setAmbientOn, useAmbient } from '../lib/ambient';
import { DotWave } from './DotMatrix';
import { Keycap } from './Keycap';
import { Panel } from './Panel';
import { computeWaveformPeaks } from './useWaveform';

// Keep the same sound when moving from a build to the home keyboard.
const Board = createContext<[Build, (build: Build) => void]>([builds[0], () => {}]);
export const useBoard = () => useContext(Board);

export function BoardProvider({ children }: { children: React.ReactNode }) {
  const selection = useState(builds[0]);
  return <Board.Provider value={selection}>{children}</Board.Provider>;
}

export function useKeySound(fixed?: Build) {
  const [selected, select] = useBoard();
  const build = fixed ?? selected;
  const { on } = useAmbient();
  const pointerPick = useRef(false);
  useEffect(() => { if (fixed) select(fixed); }, [fixed, select]);

  const strike = useCallback((id: string) => {
    if (on) playKey(synthesizeKey(build.sound, id), SAMPLE_RATE);
  }, [build, on]);

  const controls = (
    <div className="flex items-center justify-between gap-2">
      <div className="relative rounded focus-within:ring-2 focus-within:ring-signal">
        {fixed ? <h2 className="t-body">sound test</h2> : (
          <>
            <span className="t-body flex items-center gap-2" aria-hidden>
              {build.title} <ChevronDown size={15} />
            </span>
            <select
              className="absolute inset-0 min-h-11 w-full cursor-pointer opacity-0"
              aria-label="keyboard sound profile"
              value={build.slug}
              onPointerDown={() => { pointerPick.current = true; }}
              onKeyDown={() => { pointerPick.current = false; }}
              onChange={(event) => {
                const next = builds[event.target.selectedIndex];
                // A pointer pick should leave the next keystroke free to audition.
                // Keep focus for arrow-key users comparing several boards.
                if (pointerPick.current) event.currentTarget.blur();
                select(next);
                if (on) playKey(synthesizeKey(next.sound, 'a'), SAMPLE_RATE);
              }}
            >
              {builds.map((b) => <option key={b.slug} value={b.slug}>{b.title} · {b.sound.tone}</option>)}
            </select>
          </>
        )}
        <p className="t-caption" aria-live="polite">{build.sound.tone} · synthesized</p>
      </div>
      <button
        type="button"
        className="t-small flex min-h-11 items-center gap-2 text-ash hover:text-bone"
        onClick={(event) => {
          if (event.detail) event.currentTarget.blur();
          setAmbientOn(!on, false);
          if (!on) playKey(synthesizeKey(build.sound, 'a'), SAMPLE_RATE);
        }}
      >
        {on ? <Volume2 size={17} className="text-signal" /> : <VolumeX size={17} />}
        {on ? 'mute' : 'unmute'}
      </button>
    </div>
  );
  return { controls, strike };
}

export function useTestKeys(area: React.RefObject<HTMLElement>, hit: (id: string) => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('dialog, input, textarea, select, [contenteditable], [role="slider"]')) return;
      if ((event.key === ' ' || event.key === 'Enter') && target instanceof Element && target.closest('button, a')) return;
      if (event.key.length !== 1 && !['Shift', 'Enter', 'Backspace'].includes(event.key)) return;
      const rect = area.current!.getBoundingClientRect();
      if (rect.bottom < 100 || rect.top > window.innerHeight - 44) return;
      if (event.key === ' ') event.preventDefault();
      hit(event.key.toLowerCase());
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [area, hit, enabled]);
}

export function KeySampler({ build }: { build?: Build }) {
  const { controls, strike } = useKeySound(build);
  const [pressed, setPressed] = useState('');
  const row = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const hit = useCallback((id: string) => {
    clearTimeout(timer.current);
    setPressed(id);
    timer.current = setTimeout(() => setPressed(''), 170);
    strike(id);
  }, [strike]);

  useTestKeys(row, hit);
  useEffect(() => () => clearTimeout(timer.current), []);

  const peaks = useMemo(() => build && computeWaveformPeaks(synthesizeKey(build.sound, pressed || 'a'), 60), [build, pressed]);
  const alpha = pressed && ![' ', 'shift', 's', 'enter'].includes(pressed) ? pressed : 'a';
  return (
    <Panel as="section" className="!pt-4 max-sm:!px-3">
      {controls}
      {peaks && <DotWave peaks={peaks} rows={13} progress={pressed ? 1 : 0} className="mt-3" />}
      <div ref={row} className="mt-4 grid grid-cols-[1fr_1fr_1.35fr_2fr_1.5fr] gap-1">
        {[alpha, 's', 'shift', ' ', 'enter'].map((id, i) => (
          <Keycap
            key={i}
            variant={id === 'enter' ? 'signal' : id === 'shift' ? 'dark' : 'light'}
            align="label"
            legend={id === 'backspace' ? '⌫' : id === ' ' ? 'space' : id.length === 1 ? id.toUpperCase() : id}
            className="touch-manipulation !items-center !px-0"
            lit={pressed === id}
            down={pressed === id}
            onClick={(event) => {
              if (event.detail) event.currentTarget.blur();
              hit(id);
            }}
          />
        ))}
      </div>
    </Panel>
  );
}
