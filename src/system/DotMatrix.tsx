import { memo, type ReactElement } from 'react';
import { GLYPH_ROWS, textToColumns } from './glyphs';

// Every lit element on the site is drawn on the same grid: 8px between dot
// centres, 2.5px radius. These components only decide which dots are on.

const PITCH = 8;
const RADIUS = 2.5;

type DotState = 'off' | 'idle' | 'lit';

const FILL: Record<DotState, string> = {
  off: 'var(--dot-off)',
  idle: 'var(--dot-idle)',
  lit: 'var(--signal)',
};

const SVG_STYLE = { display: 'block', width: '100%', height: 'auto' } as const;
const LIT_GROUP_STYLE = { filter: 'var(--dot-glow)' } as const;
const ALL_OFF = (): DotState => 'off';

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function computeDotWaveState(
  peaks: readonly number[],
  rows: number,
  progress: number,
): { cols: number; rows: number; mid: number; playedCols: number; reaches: number[] } | null {
  const safeRows = Number.isFinite(rows) ? Math.floor(rows) : 0;
  if (peaks.length === 0 || safeRows <= 0) return null;
  const mid = (safeRows - 1) / 2;
  const safeProgress = clampUnit(progress);
  const playedCols = Math.floor(safeProgress * peaks.length);
  const reaches = peaks.map((peak) => Math.round(clampUnit(peak) * mid));
  return { cols: peaks.length, rows: safeRows, mid, playedCols, reaches };
}

/** A grid of dots. `state(col, row)` decides each one. Scales to its container's width. */
export function DotGrid({
  cols,
  rows,
  state,
  label,
  className,
}: {
  cols: number;
  rows: number;
  state: (col: number, row: number) => DotState;
  label?: string;
  className?: string;
}) {
  const safeCols = Number.isFinite(cols) ? Math.max(0, Math.floor(cols)) : 0;
  const safeRows = Number.isFinite(rows) ? Math.max(0, Math.floor(rows)) : 0;
  if (safeCols === 0 || safeRows === 0) return null;

  const offDots: ReactElement[] = [];
  const idleDots: ReactElement[] = [];
  const litDots: ReactElement[] = [];

  for (let col = 0; col < safeCols; col++) {
    const cx = col * PITCH + PITCH / 2;
    for (let row = 0; row < safeRows; row++) {
      const s = state(col, row);
      const circle = <circle key={`${col}-${row}`} cx={cx} cy={row * PITCH + PITCH / 2} r={RADIUS} />;
      if (s === 'lit') litDots.push(circle);
      else if (s === 'idle') idleDots.push(circle);
      else offDots.push(circle);
    }
  }

  return (
    <svg
      viewBox={`0 0 ${safeCols * PITCH} ${safeRows * PITCH}`}
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={SVG_STYLE}
    >
      {offDots.length > 0 && <g fill={FILL.off}>{offDots}</g>}
      {idleDots.length > 0 && <g fill={FILL.idle}>{idleDots}</g>}
      {litDots.length > 0 && (
        <g fill={FILL.lit} style={LIT_GROUP_STYLE}>
          {litDots}
        </g>
      )}
    </svg>
  );
}

/**
 * Text on an LED display. When the text is longer than the display it shows
 * the end, the way a sign scrolls as you type into it.
 */
export const LedText = memo(function LedText({
  text,
  cols,
  cursor = false,
  tone = 'lit',
  className,
}: {
  text: string;
  /** Display width in dots. Each character takes 6. */
  cols: number;
  /** Show an underscore cursor after the text. */
  cursor?: boolean;
  /** `lit` (pink) for live text; `idle` (grey) for prompts and placeholders. */
  tone?: 'lit' | 'idle';
  className?: string;
}) {
  const columns = textToColumns(cursor ? `${text}_` : text);
  const offset = Math.max(0, columns.length - cols);
  // One empty row above and below the 7-row glyphs, like a real panel.
  return (
    <DotGrid
      cols={cols}
      rows={GLYPH_ROWS + 2}
      label={text}
      className={className}
      state={(col, row) => (row > 0 && row <= GLYPH_ROWS && columns[col + offset]?.[row - 1] ? tone : 'off')}
    />
  );
});

/**
 * An audio waveform as an LED meter: each column is one slice of the clip,
 * mirrored around the centre. Columns already played light up.
 */
export const DotWave = memo(function DotWave({
  peaks,
  rows = 13,
  progress = 0,
  label,
  className,
}: {
  /** One value per column, 0–1. */
  peaks: number[];
  rows?: number;
  /** 0–1, how much has played. */
  progress?: number;
  label?: string;
  className?: string;
}) {
  const layout = computeDotWaveState(peaks, rows, progress);
  if (!layout) return null;
  const { cols, rows: safeRows, mid, playedCols, reaches } = layout;
  return (
    <DotGrid
      cols={cols}
      rows={safeRows}
      label={label}
      className={className}
      state={(col, row) => {
        if (Math.abs(row - mid) > reaches[col]) return 'off';
        return col < playedCols ? 'lit' : 'idle';
      }}
    />
  );
});

/** A row of dots used as a divider. */
export const DotRule = memo(function DotRule({ cols = 120, className }: { cols?: number; className?: string }) {
  return <DotGrid cols={cols} rows={1} state={ALL_OFF} className={className} />;
});
