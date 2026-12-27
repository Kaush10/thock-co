import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { narrowScreen, useMediaQuery } from '../hooks/useMediaQuery';
import { emailDraftUrl, instagramUrl, siteConfig } from '../config/siteConfig';
import { Kbd, Keyboard, Keycap, LAYOUT_65, LedText, useKeySound, useTestKeys } from '../system';

// three.js only loads once the section is close to the screen.
const Keyboard3D = lazy(() => import('../system/Keyboard3D'));

const MAX = 280;

export function normalizeComposerText(value: string, maxLength = MAX): string {
  return value.replace(/\r?\n|\r/g, ' ').slice(0, maxLength);
}

export function shouldCaptureComposerKey(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'defaultPrevented' | 'isComposing'>,
  visible: boolean,
  activeElement: Element | null,
  body: Element | null,
  documentElement: Element | null,
): boolean {
  if (!visible || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  if (activeElement && activeElement !== body && activeElement !== documentElement) {
    return false;
  }
  return event.key.length === 1 && event.key !== ' ';
}

class Keyboard3DErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

// Which keycap a physical key belongs to, from KeyboardEvent.code (layout-independent).
const CODE_TO_KEY: Record<string, string> = {
  Space: ' ', Enter: 'enter', Backspace: 'backspace', Tab: 'tab', Escape: 'escape', CapsLock: 'capslock',
  ShiftLeft: 'shift', ShiftRight: 'shift', ControlLeft: 'control', ControlRight: 'control',
  AltLeft: 'alt', AltRight: 'alt', MetaLeft: 'meta', MetaRight: 'meta',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', ArrowUp: 'arrowup', ArrowDown: 'arrowdown', ArrowLeft: 'arrowleft',
  ArrowRight: 'arrowright', Delete: 'delete', PageUp: 'pageup', PageDown: 'pagedown', End: 'end',
};
function keyIdFor(event: KeyboardEvent | React.KeyboardEvent) {
  const { code } = event;
  if (code.startsWith('Key')) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit')) return code.slice(5);
  return CODE_TO_KEY[code];
}

// Phone keyboards don't report key codes, so typed characters are matched to caps too.
const SHIFTED = new Map(LAYOUT_65.flat().flatMap((key) => (key.shift ? [[key.shift, key.id] as const] : [])));
function keyIdForChar(char: string) {
  return SHIFTED.get(char) ?? char.toLowerCase();
}

/**
 * "Say hi": an LED display over a keyboard. Whatever the visitor types, on
 * their own keyboard or the one on screen, shows on the display and the keys
 * light up. Enter opens it as an email.
 */
export function MessageComposer() {
  const { controls, strike, on } = useKeySound();
  const [mode, setMode] = useState('sound test');
  const testing = mode === 'sound test';
  const physicalKey = useRef(false);
  const narrow = useMediaQuery(narrowScreen);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [sent, setSent] = useState(false);
  const [lit, setLit] = useState<Set<string>>(() => new Set());
  const [near, setNear] = useState(false);
  const [webgl, setWebgl] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const unlightTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const handleUnavailable = useCallback(() => setWebgl(false), []);

  const clearTimers = useCallback(() => {
    unlightTimers.current.forEach(clearTimeout);
    unlightTimers.current.clear();
  }, []);

  // Keys light briefly and go out on their own. Waiting for keyup leaves keys
  // stuck lit when the browser never sees it (e.g. after cmd-tab).
  const flash = useCallback((id: string | undefined) => {
    if (!id) return;
    strike(id);
    setLit((current) => new Set(current).add(id));
    clearTimeout(unlightTimers.current.get(id));
    unlightTimers.current.set(
      id,
      setTimeout(() => {
        unlightTimers.current.delete(id);
        setLit((current) => {
          if (!current.has(id)) return current;
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }, 170),
    );
  }, [strike]);

  useEffect(() => {
    const clear = () => {
      clearTimers();
      setLit((current) => (current.size === 0 ? current : new Set()));
    };
    window.addEventListener('blur', clear);
    return () => window.removeEventListener('blur', clear);
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), 2600);
    return () => clearTimeout(timer);
  }, [sent]);

  const send = () => {
    setSent(true);
    window.location.href = emailDraftUrl('hi from thockco.com', text.trim());
  };

  useTestKeys(sectionRef, flash, testing, on);

  // Start typing anywhere while this section is on screen and the text goes here.
  // Also start loading the 3D board a screen ahead.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    let visible = typeof IntersectionObserver === 'undefined';
    let observer: IntersectionObserver | null = null;
    let preload: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        visible = entries[entries.length - 1].intersectionRatio >= 0.4;
      }, { threshold: 0.4 });
      observer.observe(section);
      preload = new IntersectionObserver((entries) => {
        if (entries[entries.length - 1].isIntersecting) {
          setNear(true);
          preload?.disconnect();
        }
      }, { rootMargin: '250px 0px' });
      preload.observe(section);
    } else {
      setNear(true);
    }
    const onKey = (event: KeyboardEvent) => {
      if (testing || !shouldCaptureComposerKey(event, visible, document.activeElement, document.body, document.documentElement)) {
        return;
      }
      event.preventDefault();
      setText((current) => (current + event.key).slice(0, MAX));
      flash(keyIdFor(event));
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      observer?.disconnect();
      preload?.disconnect();
      window.removeEventListener('keydown', onKey);
    };
  }, [flash, testing]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const id = keyIdFor(event);
    physicalKey.current = !!id;
    if (!event.repeat && !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) flash(id);
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  const onChange = (value: string) => {
    const next = normalizeComposerText(value);
    if (!physicalKey.current) {
      if (next.length > text.length) flash(keyIdForChar(next[next.length - 1]));
      else if (next.length < text.length) flash('backspace');
    }
    physicalKey.current = false;
    setText(next);
  };

  // On-screen keys type too.
  const onScreenKey = (id: string) => {
    flash(id);
    if (testing) return;
    if (id === 'enter') return send();
    if (id === 'backspace') setText((current) => current.slice(0, -1));
    else if (id.length === 1) setText((current) => (current + id).slice(0, MAX));
    if (!narrow && window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus({ preventScroll: true });
  };

  const typing = testing ? lit.size > 0 : focused || text.length > 0;
  const last = Array.from(lit).pop();
  const prompt = narrow ? 'tap here' : 'type to say hi';
  const display = sent ? 'opening mail' : typing ? text : prompt;

  return (
    <div ref={sectionRef} className="flex w-full flex-col items-center">
      <div className="w-full max-w-[52rem]">
        <div className="mx-auto mb-6 flex w-fit rounded-full bg-white/5 p-1 ring-1 ring-line">
          {['sound test', 'say hi'].map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={mode === label}
              className="t-small min-h-11 rounded-full px-6 text-ash transition-colors aria-pressed:bg-bone aria-pressed:text-void"
              onClick={(event) => {
                setMode(label);
                if (event.detail) event.currentTarget.blur();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mb-4">{controls}</div>
        {testing ? (
          <div className="led-screen" data-live={typing || undefined}>
            <LedText text={last === ' ' ? 'space' : last ?? (narrow ? 'tap a key' : 'press a key')} cols={narrow ? 60 : 96} tone={typing ? 'lit' : 'idle'} />
          </div>
        ) : (
          <>
            <label className="led-screen block cursor-text" data-live={typing || undefined}>
              <LedText text={display} cols={narrow ? 48 : 96} cursor={focused && !sent} tone={typing || sent ? 'lit' : 'idle'} />
              <textarea
                ref={inputRef}
                value={text}
                maxLength={MAX}
                rows={1}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={onKeyDown}
                onKeyUp={() => { physicalKey.current = false; }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                aria-label="a message to kaush"
                aria-describedby="say-hi-hint"
                className="absolute inset-0 h-full w-full resize-none rounded-panel bg-transparent text-transparent caret-transparent"
                spellCheck={false}
                autoComplete="off"
              />
            </label>

            <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
              <p id="say-hi-hint" className="t-small flex w-full justify-between gap-3 text-ash sm:w-auto">
                <span><Kbd>enter</Kbd> sends it.</span>
                <span className="tabular-nums">{text.length} / {MAX}</span>
              </p>
              <div className="flex w-full flex-wrap justify-center gap-3 sm:w-auto max-sm:[&>button]:grow max-sm:[&>button]:items-center">
                <Keycap
                  align="label"
                  variant="dark"
                  legend={`dm @${siteConfig.contact.instagram}`}
                  onClick={() => window.open(instagramUrl, '_blank', 'noopener,noreferrer')}
                />
                <Keycap variant="signal" align="label" legend="send as email" onClick={send} />
              </div>
            </div>
          </>
        )}
      </div>

      <div className="relative z-10 -mx-5 mt-2 aspect-[2.1/1] w-[calc(100%+2.5rem)] max-w-[54rem] sm:mx-0 sm:aspect-[2.55/1] sm:w-full">
        {webgl ? (
          near && (
            <Keyboard3DErrorBoundary onError={handleUnavailable}>
              <Suspense fallback={null}>
                <Keyboard3D lit={lit} live={typing} onKey={onScreenKey} onUnavailable={handleUnavailable} className="absolute inset-0" />
              </Suspense>
            </Keyboard3DErrorBoundary>
          )
        ) : (
          <Keyboard angled finish="graphite" unit="clamp(1.1rem, 3.2vw, 2.75rem)" lit={lit} live={typing} onKey={onScreenKey} className="mt-10 flex justify-center" />
        )}
      </div>
    </div>
  );
}
