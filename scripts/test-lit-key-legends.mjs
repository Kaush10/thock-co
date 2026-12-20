import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/styles/system.css', import.meta.url), 'utf8');
const rules = new Map(
  Array.from(css.matchAll(/^(\.keycap[^\s{]*)\s*\{([^}]*)\}/gm), ([, selector, body]) => [selector, body]),
);

function ink(selector) {
  return rules.get(selector)?.match(/--ink:\s*(#[\da-f]+)\s*;/i)?.[1];
}

function luminance(hex) {
  assert.match(hex, /^#([\da-f]{3}|[\da-f]{6})$/i);
  const rgb = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1);
  const [r, g, b] = rgb.match(/../g).map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('lit dark legends have at least 4.5:1 contrast at every glow stop', () => {
  const dark = ".keycap[data-variant='dark']";
  const legend = ink(`${dark}[data-lit='true']`) ?? ink(dark);
  const stops = rules.get(".keycap[data-lit='true']::before").match(/#[\da-f]+/gi);
  assert.equal(stops.length, 3);
  const foreground = luminance(legend);
  for (const stop of stops) {
    const background = luminance(stop);
    const ratio = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    assert.ok(ratio >= 4.5, `${legend} on ${stop} has only ${ratio.toFixed(2)}:1 contrast`);
  }
});

test('unlit dark, light and signal legends keep their ink', () => {
  assert.equal(ink(".keycap[data-variant='dark']"), '#ececec');
  assert.equal(ink('.keycap'), '#141414');
  assert.equal(ink(".keycap[data-variant='signal']"), '#2b0019');
  assert.equal(ink(".keycap[data-lit='true']"), undefined);
});
