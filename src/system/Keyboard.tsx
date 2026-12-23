import { Keycap, type KeycapVariant } from './Keycap';

// A 65% layout. Each key: [legend, units?, shift?, options?]. `id` is what a
// physical key reports (KeyboardEvent.key, lowercased) so keys can light up as
// the visitor types.

type KeySpec = {
  legend: string;
  id: string;
  units?: number;
  shift?: string;
  variant?: KeycapVariant;
  align?: 'corner' | 'center';
};

const k = (legend: string, id = legend.toLowerCase(), extra: Partial<KeySpec> = {}): KeySpec => ({ legend, id, ...extra });
// Modifiers and navigation keys are dark, like a two-tone keycap set.
const mod = (legend: string, id: string, extra: Partial<KeySpec> = {}): KeySpec => k(legend, id, { variant: 'dark', ...extra });
const pair = (shift: string, legend: string): KeySpec => ({ legend, shift, id: legend });

export const LAYOUT_65: KeySpec[][] = [
  [mod('Esc', 'escape', { variant: 'signal' }), pair('!', '1'), pair('@', '2'), pair('#', '3'), pair('$', '4'), pair('%', '5'), pair('^', '6'), pair('&', '7'), pair('*', '8'), pair('(', '9'), pair(')', '0'), pair('_', '-'), pair('+', '='), mod('Backspace', 'backspace', { units: 2 }), mod('Del', 'delete')],
  [mod('Tab', 'tab', { units: 1.5 }), ...'QWERTYUIOP'.split('').map((c) => k(c)), pair('{', '['), pair('}', ']'), { ...pair('|', '\\'), units: 1.5 }, mod('PgUp', 'pageup')],
  [mod('Caps Lock', 'capslock', { units: 1.75 }), ...'ASDFGHJKL'.split('').map((c) => k(c)), pair(':', ';'), pair('"', "'"), k('Enter', 'enter', { units: 2.25, variant: 'signal' }), mod('PgDn', 'pagedown')],
  [mod('Shift', 'shift', { units: 2.25 }), ...'ZXCVBNM'.split('').map((c) => k(c)), pair('<', ','), pair('>', '.'), pair('?', '/'), mod('Shift', 'shift', { units: 1.75 }), mod('↑', 'arrowup', { align: 'center' }), mod('End', 'end')],
  [mod('Control', 'control', { units: 1.25 }), mod('Alt', 'alt', { units: 1.25 }), mod('Cmd', 'meta', { units: 1.25 }), k('', ' ', { units: 6.25, align: 'center' }), mod('Alt', 'alt'), mod('Fn', 'fn', { align: 'center' }), mod('Ctrl', 'control'), mod('←', 'arrowleft', { align: 'center' }), mod('↓', 'arrowdown', { align: 'center' }), mod('→', 'arrowright', { align: 'center' })],
];

const EMPTY_LIT = new Set<string>();

/**
 * A keyboard in a silver case with pink underglow. `lit` keys go down and
 * glow; `live` turns the underglow up (e.g. while someone is typing).
 */
export function Keyboard({
  lit = EMPTY_LIT,
  live = false,
  onKey,
  unit,
  angled = false,
  finish = 'silver',
  className = '',
}: {
  lit?: Set<string>;
  live?: boolean;
  /** Called with a key's id as it's pressed or tapped. */
  onKey?: (id: string) => void;
  /** One key unit, e.g. "3.25rem". */
  unit?: string;
  /** Tip the board back in perspective and let it float, for showpiece moments. */
  angled?: boolean;
  finish?: 'silver' | 'graphite';
  className?: string;
}) {
  const interactive = Boolean(onKey);
  const unitStyle = unit ? ({ '--u': unit } as React.CSSProperties) : undefined;
  const decorativeStyle: React.CSSProperties | undefined = !interactive
    ? { ...unitStyle, pointerEvents: 'none' }
    : unitStyle;
  const board = (
    <div
      className={`board ${angled ? '' : className}`}
      data-live={live || undefined}
      data-angled={angled || undefined}
      data-finish={finish === 'silver' ? undefined : finish}
      aria-hidden={!angled && !interactive ? true : undefined}
      style={angled ? unitStyle : decorativeStyle}
    >
      <div className="board-plate">
        {LAYOUT_65.map((row, r) => (
          <div key={r} className="board-row">
            {row.map((key, i) => (
              <Keycap
                key={`${r}-${i}`}
                legend={key.legend}
                shift={key.shift}
                units={key.units}
                variant={key.variant}
                align={key.align}
                lit={lit.has(key.id)}
                down={lit.has(key.id)}
                disabled={!interactive}
                tabIndex={interactive ? 0 : -1}
                aria-label={interactive ? (key.id === ' ' ? 'space' : key.shift ? `${key.legend} ${key.shift}` : key.legend) : undefined}
                onPress={onKey && (() => onKey(key.id))}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
  return angled ? (
    <div className={`board-stage ${className}`} aria-hidden={!interactive || undefined} style={decorativeStyle}>
      {board}
    </div>
  ) : (
    board
  );
}
