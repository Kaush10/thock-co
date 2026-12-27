import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SOUNDS } from '../data/sounds';
import { duckAmbient } from '../lib/ambient';
import { closeMicrophone, importRecording, LISTEN_S, openMicrophone, type Problem, type Recording } from '../lib/recording';
import { Keycap } from './Keycap';
import type { Playable } from './SoundReading';

const RECORD_S = 5;

const NOTES: Record<Problem | 'no microphone' | 'asking' | 'reading', string> = {
  asking: 'waiting for your microphone…',
  reading: 'finding the key presses…',
  'too big': 'that file is over 10 MB. trim it to a few seconds of typing.',
  'not audio': "that didn't open as audio. try a wav, mp3 or m4a.",
  'no keys': "couldn't find a key press in that. record closer to the board, with nothing else playing.",
  'no microphone': "couldn't use a microphone. allow it for this page, or add a file instead.",
};

/**
 * Takes a recording of the visitor's own board, and says which build it's closest to.
 * `drop` goes on whatever a file can be dropped on.
 */
export function useYourBoard({ recording, order, onChange }: {
  recording: Recording | null;
  /** The builds from most to least like the recording. */
  order: Playable[];
  onChange: (recording: Recording | null) => void;
}) {
  const [note, setNote] = useState<keyof typeof NOTES>();
  const [left, setLeft] = useState(0);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef<AbortController>();
  const onDecoded = useRef(onChange);
  onDecoded.current = onChange;
  useEffect(() => () => latest.current?.abort(), []);

  const cancel = () => {
    latest.current?.abort();
    setLeft(0);
    setNote(undefined);
  };

  const begin = (message: 'reading' | 'asking') => {
    cancel();
    latest.current = new AbortController();
    setNote(message);
    return latest.current.signal;
  };

  const open = async (file?: Blob) => {
    if (!file) return;
    const signal = begin('reading');
    const result = await importRecording(file);
    if (signal.aborted) return;
    setNote(typeof result === 'string' ? result : undefined);
    if (typeof result !== 'string') onDecoded.current(result);
  };

  const record = async () => {
    const signal = begin('asking');
    const fail = () => {
      if (signal.aborted) return;
      cancel();
      setNote('no microphone');
    };

    const stream = await openMicrophone().catch(() => null);
    if (!stream) return fail();
    if (signal.aborted) return closeMicrophone(stream);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
      recorder.start();
    } catch {
      closeMicrophone(stream);
      return fail();
    }
    setNote(undefined);
    setLeft(RECORD_S);
    duckAmbient(true);

    // Leave controls (especially cancel) usable from the keyboard.
    const hush = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('button, a, input, textarea, select, [contenteditable]')) return;
      const typing = event.key.length === 1 || ['Enter', 'Backspace', 'Shift'].includes(event.key);
      if (typing && !event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
    };
    window.addEventListener('keydown', hush, { capture: true, signal });
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    recorder.onerror = fail;
    for (const track of stream.getTracks()) track.addEventListener('ended', fail, { signal });
    let complete = false;
    recorder.onstop = () => {
      if (signal.aborted) return;
      const file = new Blob(chunks);
      if (!complete || !file.size) return fail();
      void open(file);
    };
    // Stop at the deadline even if rendering the countdown falls behind.
    const deadline = setTimeout(() => {
      complete = true;
      closeMicrophone(stream);
    }, RECORD_S * 1000);
    signal.addEventListener('abort', () => {
      clearTimeout(deadline);
      if (!complete) closeMicrophone(stream);
      duckAmbient(false);
    });
  };

  useEffect(() => {
    if (left <= 1) return;
    const second = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(second);
  }, [left]);

  const step = (event: MouseEvent<HTMLButtonElement>, by: number) => {
    if (event.detail) event.currentTarget.blur();
    setNote(undefined);
    const { strikes, chosen } = recording!;
    onChange({ ...recording!, chosen: (chosen + by + strikes.length) % strikes.length });
  };

  const remove = () => {
    cancel();
    onChange(null);
  };

  const drop = {
    onDragOver(event: DragEvent) {
      event.preventDefault();
      setOver(true);
    },
    onDragLeave(event: DragEvent) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
    },
    onDrop(event: DragEvent) {
      event.preventDefault();
      setOver(false);
      void open(event.dataTransfer.files[0]);
    },
  };

  const heading = over ? 'drop it anywhere on this panel'
    : left ? 'type a few keys'
    : recording ? `your board sounds closest to my ${order[0].title}`
    : 'compare your own board';
  const detail = left ? `your microphone is on. it turns off by itself after ${RECORD_S} seconds.`
    : note ? NOTES[note]
    : recording ? `going by pitch, decay and spectrum, counted equally. yours is a recording and mine are synthesized, so it's a rough match.${recording.trimmed ? ` i used the first ${LISTEN_S} seconds.` : ''}`
    : 'record a few seconds of typing, or drop in a file. your browser reads it right here, and it never leaves this page.';
  // Only some of the builds have a sound you can ask for by name.
  const ask = recording && order.flatMap((build) => SOUNDS.filter((sound) => sound.board === build))[0];

  const strip = (
    <div className={`flex flex-wrap items-center justify-between gap-x-10 gap-y-4 border-t p-4 sm:p-6 lg:col-span-2 ${over ? 'border-signal' : 'border-line'}`}>
      <div className="max-w-[62ch]">
        <div role="status">
          <h3 className="t-body">{heading}</h3>
          <p className={`t-caption mt-1 text-pretty ${note ? '!text-bone' : ''}`}>{detail}</p>
        </div>
        {ask && (
          <Link to={`/commissions?sound=${ask.name}`} className="t-small mt-1 inline-flex min-h-11 items-center gap-2 hover:text-signal">
            ask for a {ask.name} build, like my {ask.board.title} <ArrowRight size={16} />
          </Link>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
        onChange={(event) => {
          void open(event.target.files?.[0]);
          // So the same file can be picked again.
          event.target.value = '';
        }}
      />
      <div className="flex items-center gap-3">
        {left ? (
          <>
            <span className="t-small whitespace-nowrap tabular-nums text-signal" aria-hidden>{left} s left</span>
            <button type="button" className="t-small min-h-11 px-2 text-ash hover:text-bone" onClick={cancel}>cancel</button>
          </>
        ) : recording ? (
          <>
            {recording.strikes.length > 1 && (
              <div role="group" aria-label="key in your recording" className="flex items-center gap-3">
                <Keycap variant="dark" align="label" className="items-center" legend="‹" aria-label="previous key" onClick={(event) => step(event, -1)} />
                <span className="t-small whitespace-nowrap tabular-nums">key {recording.chosen + 1} of {recording.strikes.length}</span>
                <Keycap variant="dark" align="label" className="items-center" legend="›" aria-label="next key" onClick={(event) => step(event, 1)} />
              </div>
            )}
            <button type="button" className="t-small min-h-11 px-2 text-ash hover:text-bone" onClick={remove}>remove</button>
          </>
        ) : (
          <>
            <Keycap variant="dark" align="label" legend={note === 'asking' ? 'cancel' : 'record'} onClick={note === 'asking' ? cancel : record} />
            <Keycap variant="dark" align="label" legend="add a file" onClick={() => input.current!.click()} />
          </>
        )}
      </div>
    </div>
  );
  return { drop, strip };
}
