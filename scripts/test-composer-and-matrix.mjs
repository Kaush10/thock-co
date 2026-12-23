import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React, {
  Component,
  Fragment,
  Suspense,
  forwardRef,
  lazy,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import * as JsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const REACT_BRIDGE_KEY = '__THOCK_TEST_REACT_BRIDGE__';
globalThis[REACT_BRIDGE_KEY] = {
  default: React,
  Component,
  Fragment,
  Suspense,
  forwardRef,
  lazy,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  jsx: JsxRuntime.jsx,
  jsxs: JsxRuntime.jsxs,
};

const REACT_STUB_URL = `data:text/javascript;base64,${Buffer.from(
  `const R = globalThis.${REACT_BRIDGE_KEY};
export default R.default;
export const { Component, Fragment, Suspense, forwardRef, lazy, memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } = R;`,
  'utf8',
).toString('base64')}`;

const JSX_RUNTIME_STUB_URL = `data:text/javascript;base64,${Buffer.from(
  `const R = globalThis.${REACT_BRIDGE_KEY};
export const { Fragment, jsx, jsxs } = R;`,
  'utf8',
).toString('base64')}`;

let moduleCounter = 0;

function toDataUrl(source, fileName) {
  const transpiled = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const rewritten = transpiled.outputText
    .replaceAll(`'react/jsx-runtime'`, `'${JSX_RUNTIME_STUB_URL}'`)
    .replaceAll(`"react/jsx-runtime"`, `"${JSX_RUNTIME_STUB_URL}"`)
    .replaceAll(`'react'`, `'${REACT_STUB_URL}'`)
    .replaceAll(`"react"`, `"${REACT_STUB_URL}"`);
  const code = `${rewritten}\n// instance=${++moduleCounter}\n`;
  return `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
}

async function loadTsModule(relPath, importMap = {}) {
  const fullPath = resolve(ROOT, relPath);
  let source = readFileSync(fullPath, 'utf8');
  for (const [specifier, replacementUrl] of Object.entries(importMap)) {
    source = source.replaceAll(`'${specifier}'`, `'${replacementUrl}'`);
    source = source.replaceAll(`"${specifier}"`, `"${replacementUrl}"`);
  }
  return import(toDataUrl(source, fullPath));
}

function withGlobals(overrides, fn) {
  const previous = new Map();
  for (const [key, value] of Object.entries(overrides)) {
    const hadOwn = Object.prototype.hasOwnProperty.call(globalThis, key);
    previous.set(key, { hadOwn, descriptor: Object.getOwnPropertyDescriptor(globalThis, key) });
    if (value === undefined) {
      delete globalThis[key];
    } else {
      Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
      });
    }
  }

  const restore = () => {
    for (const [key, { hadOwn, descriptor }] of previous.entries()) {
      if (hadOwn && descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  };

  return Promise.resolve().then(fn).finally(restore);
}

async function loadGlyphs() {
  return loadTsModule('src/system/glyphs.ts');
}

async function loadDotMatrix() {
  const glyphsPath = resolve(ROOT, 'src/system/glyphs.ts');
  const glyphsUrl = toDataUrl(readFileSync(glyphsPath, 'utf8'), glyphsPath);
  return loadTsModule('src/system/DotMatrix.tsx', { './glyphs': glyphsUrl });
}

async function loadKeyboard() {
  const keycapPath = resolve(ROOT, 'src/system/Keycap.tsx');
  const keycapUrl = toDataUrl(readFileSync(keycapPath, 'utf8'), keycapPath);
  return loadTsModule('src/system/Keyboard.tsx', { './Keycap': keycapUrl });
}

const configPath = resolve(ROOT, 'src/config/siteConfig.ts');
const configUrl = toDataUrl(readFileSync(configPath, 'utf8'), configPath);
const mediaPath = resolve(ROOT, 'src/hooks/useMediaQuery.ts');
const mediaUrl = toDataUrl(readFileSync(mediaPath, 'utf8'), mediaPath);

async function loadMessageComposer() {
  const keyboardMod = await loadKeyboard();
  const systemStub = toDataUrl(
    `export const Kbd = () => null;
     export const Keyboard = () => null;
     export const useKeySound = () => ({});
     export const useTestKeys = () => {};
     export const Keycap = () => null;
     export const LedText = () => null;
     export const LAYOUT_65 = ${JSON.stringify(keyboardMod.LAYOUT_65)};`,
    'system.stub.ts',
  );
  const keyboard3dStub = toDataUrl(`export default function Keyboard3D() { return null; }`, 'keyboard3d.stub.ts');
  return loadTsModule('src/components/MessageComposer.tsx', {
    '../hooks/useMediaQuery': mediaUrl,
    '../config/siteConfig': configUrl,
    '../system': systemStub,
    '../system/Keyboard3D': keyboard3dStub,
  });
}

async function loadRequestBuilder() {
  const systemStub = toDataUrl(
    `export const Keycap = () => null;
     export const LedText = () => null;
     export const Ledger = () => null;`,
    'system.stub.ts',
  );
  const soundPickerStub = toDataUrl(`export const SOUNDS = []; export const SoundPicker = () => null;`, 'soundPicker.stub.ts');
  return loadTsModule('src/components/RequestBuilder.tsx', {
    './SoundPicker': soundPickerStub,
    '../hooks/useMediaQuery': mediaUrl,
    '../config/siteConfig': configUrl,
    '../system': systemStub,
  });
}

async function loadScrollToTop() {
  const routerStub = toDataUrl(
    `export const useLocation = () => ({ pathname: '/', hash: '' });`,
    'router.stub.ts',
  );
  return loadTsModule('src/components/ScrollToTop.tsx', {
    'react-router-dom': routerStub,
  });
}

describe('glyphs.ts coverage for LAYOUT_65 and textToColumns()', () => {
  it('defines distinct 5x7 glyphs for every printable key and shifted legend in LAYOUT_65', async () => {
    const [{ GLYPH_COLS, GLYPH_ROWS, hasGlyph, textToColumns }, { LAYOUT_65 }] = await Promise.all([
      loadGlyphs(),
      loadKeyboard(),
    ]);

    assert.equal(GLYPH_COLS, 5);
    assert.equal(GLYPH_ROWS, 7);

    const questionCols = textToColumns('?');
    const printableChars = new Set();

    for (const row of LAYOUT_65) {
      for (const key of row) {
        if (key.id.length === 1) printableChars.add(key.id);
        if (key.legend.length === 1 && !/^[↑↓←→]$/.test(key.legend)) printableChars.add(key.legend);
        if (key.shift && key.shift.length === 1) printableChars.add(key.shift);
      }
    }

    for (const required of ['[', ']', '\\', '{', '}', '|', '$', '^']) {
      assert.ok(printableChars.has(required), `LAYOUT_65 should include "${required}"`);
    }

    for (const ch of printableChars) {
      assert.equal(hasGlyph(ch), true, `missing glyph for LAYOUT_65 character "${ch}"`);
      const cols = textToColumns(ch);
      assert.equal(cols.length, GLYPH_COLS + 1, `glyph "${ch}" must produce 6 columns (5 + 1 spacer)`);
      for (const col of cols) {
        assert.equal(col.length, GLYPH_ROWS, `glyph "${ch}" column must have ${GLYPH_ROWS} rows`);
      }
      assert.deepEqual(cols[GLYPH_COLS], Array(GLYPH_ROWS).fill(false), `glyph "${ch}" must end with a blank column`);
      if (ch !== '?') {
        assert.notDeepEqual(cols, questionCols, `glyph "${ch}" must not fall back to "?"`);
      }
      if (ch !== ' ') {
        const litCount = cols.flat().filter(Boolean).length;
        assert.ok(litCount > 0, `printable glyph "${ch}" must light at least one LED dot`);
      }
    }

    // Uppercase maps identically to lowercase, and unknown chars fall back to '?'
    assert.deepEqual(textToColumns('Thock&Co.'), textToColumns('thock&co.'));
    assert.deepEqual(textToColumns('★'), questionCols);
    assert.deepEqual(textToColumns('\r'), questionCols);
    assert.equal(hasGlyph('constructor'), false);
    assert.equal(hasGlyph('toString'), false);
  });
});

describe('DotMatrix.tsx grouping, memoization, and DotWave edge guards', () => {
  it('clamps finite/non-finite progress and peaks and rejects empty or non-positive DotWave dimensions', async () => {
    const { clampUnit, computeDotWaveState, DotGrid, DotWave, LedText, DotRule } = await loadDotMatrix();

    assert.equal(clampUnit(Number.NaN), 0);
    assert.equal(clampUnit(Number.POSITIVE_INFINITY), 0);
    assert.equal(clampUnit(Number.NEGATIVE_INFINITY), 0);
    assert.equal(clampUnit(-0.4), 0);
    assert.equal(clampUnit(0), 0);
    assert.equal(clampUnit(0.42), 0.42);
    assert.equal(clampUnit(1), 1);
    assert.equal(clampUnit(2.5), 1);

    assert.equal(computeDotWaveState([], 13, 0.5), null);
    assert.equal(computeDotWaveState([0.5], 0, 0.5), null);
    assert.equal(computeDotWaveState([0.5], -4, 0.5), null);
    assert.equal(computeDotWaveState([0.5], Number.NaN, 0.5), null);

    const sanitized = computeDotWaveState([Number.NaN, -1, 0.5, 2.5, Number.POSITIVE_INFINITY], 13, Number.NaN);
    assert.deepEqual(sanitized, {
      cols: 5,
      rows: 13,
      mid: 6,
      playedCols: 0,
      reaches: [0, 0, 3, 6, 0],
    });

    const overplayed = computeDotWaveState([0.5, 1], 13, 1.8);
    assert.equal(overplayed.playedCols, 2);

    // Empty DotWave and zero-sized DotGrid return null instead of invalid viewBox="0 0 0 ..."
    assert.equal(renderToStaticMarkup(React.createElement(DotWave, { peaks: [], progress: Number.NaN })), '');
    assert.equal(renderToStaticMarkup(React.createElement(DotGrid, { cols: 0, rows: 9, state: () => 'off' })), '');
    assert.equal(renderToStaticMarkup(React.createElement(DotGrid, { cols: 10, rows: 0, state: () => 'off' })), '');

    // LedText, DotWave, and DotRule are memoized
    const MEMO_TYPE = Symbol.for('react.memo');
    assert.equal(LedText.$$typeof, MEMO_TYPE);
    assert.equal(DotWave.$$typeof, MEMO_TYPE);
    assert.equal(DotRule.$$typeof, MEMO_TYPE);
  });

  it('groups lit dots under a single glow <g> without per-circle filter styles and preserves pitch/radius', async () => {
    const { DotGrid, DotWave } = await loadDotMatrix();

    const html = renderToStaticMarkup(
      React.createElement(DotGrid, {
        cols: 3,
        rows: 2,
        label: 'test grid',
        state: (col, row) => {
          if (col === 0) return 'lit';
          if (col === 1 && row === 0) return 'idle';
          return 'off';
        },
      }),
    );

    assert.match(html, /viewBox="0 0 24 16"/);
    assert.match(html, /role="img"/);
    assert.match(html, /aria-label="test grid"/);
    assert.match(html, /r="2\.5"/);
    assert.match(html, /cx="4"/);
    assert.match(html, /cx="12"/);
    assert.match(html, /cx="20"/);

    // Exactly one glow filter style, placed on the lit <g>, never on individual <circle> elements
    const filterMatches = html.match(/--dot-glow/g) ?? [];
    assert.equal(filterMatches.length, 1);
    assert.match(html, /<g fill="var\(--signal\)" style="filter:var\(--dot-glow\)">/);
    assert.doesNotMatch(html, /<circle[^>]*style=/);

    // DotWave with bad values still renders valid non-NaN SVG
    const waveHtml = renderToStaticMarkup(
      React.createElement(DotWave, {
        peaks: [Number.NaN, 0.5, 1.5],
        rows: 5,
        progress: Number.POSITIVE_INFINITY,
      }),
    );
    assert.match(waveHtml, /viewBox="0 0 24 40"/);
    assert.doesNotMatch(waveHtml, /NaN/);
  });
});

describe('Keyboard.tsx decorative ARIA & interactivity', () => {
  it('hides decorative boards from AT and pointer interaction while keeping interactive boards accessible', async () => {
    const { Keyboard, LAYOUT_65 } = await loadKeyboard();
    const totalKeys = LAYOUT_65.flat().length;

    const decorativeFlat = renderToStaticMarkup(React.createElement(Keyboard, { unit: '2.9rem' }));
    assert.match(decorativeFlat, /^<div class="board "[^>]*aria-hidden="true"/);
    assert.match(decorativeFlat, /pointer-events:none/);
    assert.equal((decorativeFlat.match(/<button\b/g) ?? []).length, totalKeys);
    assert.equal((decorativeFlat.match(/\bdisabled=""/g) ?? []).length, totalKeys);
    assert.equal((decorativeFlat.match(/\btabindex="-1"/g) ?? []).length, totalKeys);

    const decorativeAngled = renderToStaticMarkup(React.createElement(Keyboard, { angled: true, finish: 'graphite' }));
    assert.match(decorativeAngled, /^<div class="board-stage "[^>]*aria-hidden="true"/);
    assert.match(decorativeAngled, /pointer-events:none/);

    const interactiveHtml = renderToStaticMarkup(
      React.createElement(Keyboard, { onKey: () => {}, unit: '2.5rem', lit: new Set(['a']) }),
    );
    assert.doesNotMatch(interactiveHtml, /aria-hidden="true"/);
    assert.doesNotMatch(interactiveHtml, /pointer-events:none/);
    assert.doesNotMatch(interactiveHtml, /\bdisabled=/);
    assert.equal((interactiveHtml.match(/\btabindex="0"/g) ?? []).length, totalKeys);
    assert.match(interactiveHtml, /aria-label="space"/);
  });

  it('presses a lit key down as well as lighting it', async () => {
    const { Keyboard } = await loadKeyboard();
    const html = renderToStaticMarkup(React.createElement(Keyboard, { lit: new Set([' ']) }));
    assert.equal((html.match(/data-lit="true"/g) ?? []).length, 1);
    assert.match(html, /data-down="true" data-lit="true"/);
  });
});

describe('MessageComposer.tsx input, narrow store, ErrorBoundary, and cleanup hardening', () => {
  it('normalizes CRLF/CR/LF and caps length in normalizeComposerText()', async () => {
    const { normalizeComposerText } = await loadMessageComposer();

    assert.equal(normalizeComposerText('hello\r\nworld\rfoo\nbar'), 'hello world foo bar');
    assert.equal(normalizeComposerText('a\r\n\r\nb'), 'a  b');
    assert.equal(normalizeComposerText('x'.repeat(300)).length, 280);
  });

  it('captures typing on body or documentElement and blocks composing/prevented/modified/focused-control events', async () => {
    const { shouldCaptureComposerKey } = await loadMessageComposer();
    const body = { tagName: 'BODY' };
    const docEl = { tagName: 'HTML' };
    const input = { tagName: 'INPUT' };

    const baseEvent = {
      key: 'a',
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      defaultPrevented: false,
      isComposing: false,
    };

    assert.equal(shouldCaptureComposerKey(baseEvent, true, null, body, docEl), true);
    assert.equal(shouldCaptureComposerKey(baseEvent, true, body, body, docEl), true);
    assert.equal(shouldCaptureComposerKey(baseEvent, true, docEl, body, docEl), true);
    assert.equal(shouldCaptureComposerKey(baseEvent, true, input, body, docEl), false);
    assert.equal(shouldCaptureComposerKey(baseEvent, false, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, defaultPrevented: true }, true, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, isComposing: true }, true, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, metaKey: true }, true, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, ctrlKey: true }, true, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, altKey: true }, true, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, key: ' ' }, true, body, body, docEl), false);
    assert.equal(shouldCaptureComposerKey({ ...baseEvent, key: 'Enter' }, true, body, body, docEl), false);
  });

  it('handles narrow matchMedia subscription safely with or without window and enforces hoisted store + ErrorBoundary + observer/timer cleanup', async () => {
    const { narrowScreen } = await import(mediaUrl);

    await withGlobals({ window: undefined }, () => {
      assert.equal(narrowScreen.getSnapshot(), false);
      const unsub = narrowScreen.subscribe(() => {});
      assert.doesNotThrow(() => unsub());
    });

    const listeners = new Set();
    let matches = true;
    const mockMql = {
      get matches() {
        return matches;
      },
      addEventListener(type, fn) {
        if (type === 'change') listeners.add(fn);
      },
      removeEventListener(type, fn) {
        if (type === 'change') listeners.delete(fn);
      },
    };

    await withGlobals({ window: { matchMedia: () => mockMql } }, () => {
      assert.equal(narrowScreen.getSnapshot(), true);
      const handler = () => {};
      const unsub = narrowScreen.subscribe(handler);
      assert.equal(listeners.size, 1);
      matches = false;
      assert.equal(narrowScreen.getSnapshot(), false);
      unsub();
      assert.equal(listeners.size, 0);
    });

    const source = readFileSync(resolve(ROOT, 'src/components/MessageComposer.tsx'), 'utf8');
    assert.match(source, /useMediaQuery\(narrowScreen\)/);
    assert.match(source, /class Keyboard3DErrorBoundary extends Component/);
    assert.match(source, /<Keyboard3DErrorBoundary onError=\{handleUnavailable\}>/);
    assert.match(source, /preload\?\.disconnect\(\)/);
    assert.match(source, /const clear = \(\) => \{\s*clearTimers\(\);/);
  });
});

describe('RequestBuilder.tsx synchronous DM popup, copied reset, narrow store, and toggle ARIA', () => {
  it('opens Instagram synchronously before awaiting clipboard and handles clipboard failures cleanly', async () => {
    const { openDmWithClipboard } = await loadRequestBuilder();

    const order = [];
    let resolveCopy;
    const copyPromise = new Promise((resolve) => {
      resolveCopy = resolve;
    });

    const resultPromise = openDmWithClipboard(
      'hi kaush',
      'https://instagram.com/thock.co',
      (url, target, features) => {
        order.push(['open', url, target, features]);
      },
      (text) => {
        order.push(['clipboard:start', text]);
        return copyPromise.then(() => {
          order.push(['clipboard:resolved']);
        });
      },
    );

    // window.open MUST have already been called synchronously before copyPromise settles!
    assert.deepEqual(order, [
      ['clipboard:start', 'hi kaush'],
      ['open', 'https://instagram.com/thock.co', '_blank', 'noopener,noreferrer'],
    ]);

    resolveCopy();
    assert.equal(await resultPromise, true);
    assert.equal(order.length, 3);

    // Rejected clipboard still opened the window synchronously and resolves to false
    let openedOnReject = false;
    const rejected = await openDmWithClipboard(
      'hi kaush',
      'https://instagram.com/thock.co',
      () => {
        openedOnReject = true;
      },
      () => Promise.reject(new Error('NotAllowedError')),
    );
    assert.equal(openedOnReject, true);
    assert.equal(rejected, false);

    // Missing or synchronously throwing clipboard still opens the window and resolves to false
    let openedOnMissing = false;
    assert.equal(
      await openDmWithClipboard('hi', 'https://instagram.com/thock.co', () => {
        openedOnMissing = true;
      }),
      false,
    );
    assert.equal(openedOnMissing, true);
  });

  it('resets copied when message changes, hoists matchMedia store, and uses role="group" + aria-pressed', () => {
    const source = readFileSync(resolve(ROOT, 'src/components/RequestBuilder.tsx'), 'utf8');
    assert.match(source, /useMediaQuery\(narrowScreen\)/);
    assert.match(source, /useEffect\(\(\) => \{\s*setCopied\(false\);\s*\}, \[message\]\)/);
    assert.match(source, /role="group"/);
    assert.match(source, /aria-pressed=\{on\}/);
    assert.doesNotMatch(source, /role="radiogroup"/);
    assert.doesNotMatch(source, /role="radio"/);
    assert.doesNotMatch(source, /aria-checked=/);
  });
});

describe('ScrollToTop.tsx WebKit safety and hash-anchor preservation', () => {
  it('scrolls to matching hash targets and falls back to window.scrollTo(0, 0) without behavior:"instant"', async () => {
    const { scrollForLocation } = await loadScrollToTop();

    const calls = [];
    const mockDoc = {
      getElementById(id) {
        if (id === 'boards' || id === 'my section') {
          return {
            scrollIntoView() {
              calls.push(['scrollIntoView', id]);
            },
          };
        }
        return null;
      },
    };
    const mockWin = {
      scrollTo(...args) {
        calls.push(['scrollTo', ...args]);
      },
    };

    assert.equal(scrollForLocation('#boards', mockDoc, mockWin), true);
    assert.equal(scrollForLocation('#my%20section', mockDoc, mockWin), true);
    assert.equal(scrollForLocation('#missing', mockDoc, mockWin), false);
    assert.equal(scrollForLocation('', mockDoc, mockWin), false);
    assert.equal(scrollForLocation('#', mockDoc, mockWin), false);
    assert.equal(scrollForLocation('#%E0%A4%A', mockDoc, mockWin), false);

    assert.deepEqual(calls, [
      ['scrollIntoView', 'boards'],
      ['scrollIntoView', 'my section'],
      ['scrollTo', 0, 0],
      ['scrollTo', 0, 0],
      ['scrollTo', 0, 0],
      ['scrollTo', 0, 0],
    ]);

    const source = readFileSync(resolve(ROOT, 'src/components/ScrollToTop.tsx'), 'utf8');
    assert.doesNotMatch(source, /behavior:\s*['"]instant['"]/);
    assert.match(source, /const \{ pathname, hash \} = useLocation\(\);/);
    assert.match(source, /\[pathname, hash\]/);
  });
});
