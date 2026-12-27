import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Volume2, VolumeX } from 'lucide-react';
import { builds, type Build } from '../data/builds';
import { keySamples, SAMPLE_RATE } from '../lib/acoustics';
import { closeKeys, playKey, setAmbientOn, useAmbient } from '../lib/ambient';
import type { Recording } from '../lib/recording';
import { Keycap } from './Keycap';
import { Panel } from './Panel';
import { SoundReading, type Playable } from './SoundReading';

// Keep the same boards when moving between a build and the home keyboard.
const Board = createContext<{
  board: Build;
  select: (build: Build) => void;
  /** The board it's being compared with, if any. */
  rival: Build | null;
  setRival: (build: Build | null) => void;
  /** The visitor's own board, until they remove it or reload. */
  recording: Recording | null;
  setRecording: (recording: Recording | null) => void;
}>({ board: builds[0], select: () => {}, rival: null, setRival: () => {}, recording: null, setRecording: () => {} });

export function useBoard() {
  const { board, select } = useContext(Board);
  return [board, select] as const;
}

export const useBoards = () => useContext(Board);

export function BoardProvider({ children }: { children: React.ReactNode }) {
  const [board, select] = useState(builds[0]);
  const [rival, setRival] = useState<Build | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  return <Board.Provider value={{ board, select, rival, setRival, recording, setRecording }}>{children}</Board.Provider>;
}

/** A board is never compared with itself: opening the rival's own page moves on to the next board. */
export function rivalFor(board: Build, rival: Build | null) {
  return rival === board ? builds[(builds.indexOf(board) + 1) % builds.length] : rival;
}

function BoardPick({ label, board, except, onPick, children }: {
  label: string;
  board: Build;
  except: Playable | null;
  onPick: (build: Build) => void;
  children: React.ReactNode;
}) {
  const pointerPick = useRef(false);
  return (
    <div className="relative min-w-0 rounded focus-within:ring-2 focus-within:ring-signal">
      <span className="t-body flex items-center gap-2" aria-hidden>
        {board.title} <ChevronDown size={15} />
      </span>
      <select
        className="absolute inset-0 min-h-11 w-full cursor-pointer opacity-0"
        aria-label={label}
        value={board.slug}
        onPointerDown={() => { pointerPick.current = true; }}
        onKeyDown={() => { pointerPick.current = false; }}
        onChange={(event) => {
          const next = builds.find((b) => b.slug === event.target.value)!;
          // A pointer pick should leave the next keystroke free to audition.
          // Keep focus for arrow-key users comparing several boards.
          if (pointerPick.current) event.currentTarget.blur();
          onPick(next);
        }}
      >
        {builds.filter((b) => b !== except).map((b) => <option key={b.slug} value={b.slug}>{b.title} · {b.sound.tone}</option>)}
      </select>
      {children}
    </div>
  );
}

/** `fixed` keeps board a on one build. `paired` always compares two. `yours` puts the visitor's board in place of a. */
export function useKeySound({ fixed, paired, yours }: { fixed?: Build; paired?: boolean; yours?: Playable | null } = {}) {
  const { board: selected, select, rival, setRival } = useContext(Board);
  const build = fixed ?? selected;
  const a: Playable = yours ?? build;
  const b = yours ? rival ?? build : rivalFor(build, rival ?? (paired ? build : null));
  const [side, setSide] = useState<'a' | 'b'>('a');
  const { on } = useAmbient();
  const id = useId();
  const lastKey = useRef('a');
  useEffect(() => closeKeys, []);
  useEffect(() => { if (fixed) select(fixed); }, [fixed, select]);

  const play = (board: Playable) => {
    if (on) playKey(keySamples(board.sound, lastKey.current), SAMPLE_RATE, true);
  };
  // Switching repeats the last key, so the board is the only thing that changes.
  const listen = (to: 'a' | 'b', board: Playable) => {
    setSide(to);
    play(board);
  };
  /** Plays a board from anywhere. Asking to hear one turns the sound on. */
  const hear = (board: Playable) => {
    setAmbientOn(true, false);
    if ('slug' in board && board !== a) setRival(board);
    setSide(board === a ? 'a' : 'b');
    playKey(keySamples(board.sound, lastKey.current), SAMPLE_RATE, true);
  };

  const live = side === 'b' && b ? b : a;
  /** Plays a key and returns the ms from the press to the speakers, or undefined while muted. */
  const strike = useCallback((key: string, at = performance.now()) => {
    lastKey.current = key;
    if (!on) return undefined;
    const output = playKey(keySamples(live.sound, key), SAMPLE_RATE);
    return output === undefined ? undefined : performance.now() - at + output;
  }, [live, on]);

  const tone = (board: Playable, note = '') => <p className="t-caption" aria-live="polite">{board.sound.tone}{note}</p>;
  const lanes = [
    fixed || yours ? { side: 'a' as const, build: a, pick: null } : { side: 'a' as const, build, except: b, pick: select },
    ...(b ? [{ side: 'b' as const, build: b, except: a, pick: setRival }] : []),
  ];

  const controls = (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3">
      {fixed || b ? (
        <div>
          {fixed && <h2 className="t-body">sound test</h2>}
          {b ? <p className="t-caption">{yours ? 'mine are synthesized' : 'synthesized'}</p> : tone(a, ' · synthesized')}
        </div>
      ) : (
        <BoardPick label="keyboard sound profile" board={build} except={null} onPick={(next) => { select(next); play(next); }}>
          {tone(a, ' · synthesized')}
        </BoardPick>
      )}
      <div className="flex gap-4">
        {!paired && (
          <button
            type="button"
            className="t-small min-h-11 text-ash hover:text-bone"
            onClick={(event) => {
              if (event.detail) event.currentTarget.blur();
              if (b) {
                setRival(null);
                setSide('a');
              } else {
                const next = rivalFor(build, build)!;
                setRival(next);
                listen('b', next);
              }
            }}
          >
            {b ? 'reset' : 'compare'}
          </button>
        )}
        <button
          type="button"
          className="t-small flex min-h-11 items-center gap-2 text-ash hover:text-bone"
          onClick={(event) => {
            if (event.detail) event.currentTarget.blur();
            setAmbientOn(!on, false);
            if (!on) playKey(keySamples(live.sound, 'a'), SAMPLE_RATE, true);
          }}
        >
          {on ? <Volume2 size={17} className="text-signal" /> : <VolumeX size={17} />}
          {on ? 'mute' : 'unmute'}
        </button>
      </div>
      {b && (
        <div role="group" aria-label="board to play" className="grid w-full grid-cols-2 gap-x-4">
          {lanes.map((lane) => (
            <div key={lane.side} className="flex items-start gap-2">
              <label className="-m-2.5 cursor-pointer p-2.5">
                <input
                  type="radio"
                  className="peer sr-only"
                  id={`${id}-${lane.side}`}
                  name={id}
                  aria-label={`${lane.side}, ${lane.build.title}`}
                  checked={lane.build === live}
                  onChange={() => listen(lane.side, lane.build)}
                  // After a click the next keystroke auditions; arrow-key users keep focus.
                  onClick={(event) => { if (!event.currentTarget.matches(':focus-visible')) event.currentTarget.blur(); }}
                />
                <span className="kbd uppercase peer-checked:!border-signal peer-checked:!text-signal peer-focus-visible:ring-2 peer-focus-visible:ring-signal">{lane.side}</span>
              </label>
              {lane.pick ? (
                <BoardPick
                  label={`board ${lane.side}`}
                  board={lane.build}
                  except={lane.except}
                  onPick={(next) => { lane.pick(next); listen(lane.side, next); }}
                >
                  {tone(lane.build)}
                </BoardPick>
              ) : <div className="min-w-0"><p className="t-body">{lane.build.title}</p>{tone(lane.build)}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
  return { controls, strike, hear, listen, on, lanes: lanes.map((lane) => ({ build: lane.build, live: lane.build === live, inputId: `${id}-${lane.side}` })) };
}

/** Plays what's typed while `area` is on screen. Space scrolls the page unless `takeSpace` is set. */
export function useTestKeys(area: React.RefObject<HTMLElement>, hit: (id: string, at: number) => void, enabled = true, takeSpace = false) {
  useEffect(() => {
    if (!enabled) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === ' ' && (!takeSpace || event.shiftKey)) return;
      if (event.key.length !== 1 && !['Shift', 'Enter', 'Backspace'].includes(event.key)) return;
      const target = event.target;
      if (target instanceof Element && target.closest('dialog, input, textarea, select, button, a, [contenteditable], [role="slider"]')) return;
      const rect = area.current!.getBoundingClientRect();
      if (rect.bottom < 100 || rect.top > window.innerHeight - 44) return;
      if (event.key === ' ') event.preventDefault();
      if (!event.repeat) hit(event.key.toLowerCase(), event.timeStamp);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [area, hit, enabled, takeSpace]);
}

const RUN_GAP_MS = 2000;

/** Adds a key press to the current run of typing, or starts a new one after a pause. */
export function addToRun(run: readonly number[], at: number) {
  return run.length > 0 && at - run[run.length - 1] < RUN_GAP_MS ? [...run.slice(-39), at] : [at];
}

/** Words per minute at five keys a word, once there are enough presses to tell. */
export function typingSpeed(run: readonly number[]) {
  const span = run[run.length - 1] - run[0];
  return run.length > 4 && span > 0 ? Math.round((run.length - 1) / 5 / (span / 60_000)) : undefined;
}

interface Typed {
  key: string;
  down: boolean;
  run: number[];
  latency?: number;
}

const KEY_NAMES: Record<string, string> = { ' ': 'space', backspace: '⌫' };

/** A sound test you type on: its boards, the last key pressed, and a row with one of each kind of key. */
export function useSampler(options?: Parameters<typeof useKeySound>[0]) {
  const { strike, hear, listen, on, ...boards } = useKeySound(options);
  const [typed, setTyped] = useState<Typed>({ key: 'a', down: false, run: [] });
  const row = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const flash = useCallback((next = (current: Typed) => current) => {
    clearTimeout(timer.current);
    setTyped((current) => ({ ...next(current), down: true }));
    timer.current = setTimeout(() => setTyped((current) => ({ ...current, down: false })), 170);
  }, []);
  const hit = useCallback((key: string, at: number) => {
    const latency = strike(key, at);
    flash(({ run, down }) => ({ key, down, latency, run: key === 'shift' ? run : addToRun(run, at) }));
  }, [flash, strike]);

  useTestKeys(row, hit, true, on);
  useEffect(() => () => clearTimeout(timer.current), []);

  const pressed = typed.down ? typed.key : '';
  const letter = pressed.length === 1 && pressed !== ' ' ? pressed : 'a';
  const wpm = typingSpeed(typed.run);
  const keys = (
    <>
      <div ref={row} className="mt-4 grid grid-cols-[1fr_1.15fr_1.35fr_2fr_1.5fr] gap-1">
        {[letter, 'backspace', 'shift', ' ', 'enter'].map((id, i) => (
          <Keycap
            key={i}
            variant={id === 'enter' ? 'signal' : id === 'shift' || id === 'backspace' ? 'dark' : 'light'}
            align="label"
            legend={KEY_NAMES[id] ?? (id.length === 1 ? id.toUpperCase() : id)}
            aria-label={id === 'backspace' ? id : undefined}
            className="touch-manipulation !items-center !px-0"
            lit={pressed === id}
            down={pressed === id}
            onPress={(at) => hit(id, at)}
          />
        ))}
      </div>
      <dl className="t-caption mt-3 flex justify-between tabular-nums">
        <div className="flex gap-2"><dt>wpm</dt><dd className="text-bone">{wpm ?? '–'}</dd></div>
        <div className="flex gap-2"><dt>latency</dt><dd className="text-bone">{typed.latency === undefined ? '–' : `${Math.round(typed.latency)} ms`}</dd></div>
      </dl>
    </>
  );
  return {
    ...boards,
    keys,
    typed,
    hear: (board: Playable) => { hear(board); flash(); },
    listen: (...to: Parameters<typeof listen>) => { listen(...to); flash(); },
  };
}

export function KeySampler({ build }: { build?: Build }) {
  const { controls, keys, typed, lanes } = useSampler({ fixed: build });
  const comparing = lanes.length > 1;
  return (
    <Panel as="section" className="!pt-4 max-sm:!px-3">
      {controls}
      {(build || comparing) && (
        <div className={`mt-3 grid gap-x-4 ${comparing ? 'grid-cols-2' : ''}`}>
          {lanes.map((lane) => (
            <SoundReading
              key={lane.inputId}
              sound={lane.build.sound}
              keyId={typed.key}
              lit={lane.live && typed.down}
              columns={comparing ? 30 : 60}
              inputId={comparing ? lane.inputId : undefined}
            />
          ))}
        </div>
      )}
      {keys}
    </Panel>
  );
}
