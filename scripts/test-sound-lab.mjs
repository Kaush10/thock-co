import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';
import { wav } from './wav.mjs';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');

// Just enough of React to run the real components: hooks, context and refs.
let slots;
let cursor;
let dirty = false;
let effects = [];
const slot = (initial) => (slots[cursor++] ??= initial());
const changed = (a, b) => !a || !b || a.some((dep, i) => dep !== b[i]);
function memoize(make, deps) {
  const s = slot(() => ({}));
  if (changed(s.deps, deps)) Object.assign(s, { deps, value: make() });
  return s.value;
}
const react = {
  createContext(value) {
    const context = { value };
    context.Provider = Object.assign(() => {}, { context });
    return context;
  },
  useContext: (context) => context.value,
  useState(initial) {
    const s = slot(() => ({ value: initial }));
    return [s.value, (next) => {
      const value = typeof next === 'function' ? next(s.value) : next;
      dirty ||= value !== s.value;
      s.value = value;
    }];
  },
  useRef: (current) => slot(() => ({ current })),
  useId: () => slot(() => ({ id: `id${Math.random()}` })).id,
  useMemo: memoize,
  useCallback: (fn, deps) => memoize(() => fn, deps),
  useEffect(effect, deps) {
    const s = slot(() => ({}));
    if (!changed(s.deps, deps)) return;
    s.deps = deps;
    effects.push(() => {
      s.cleanup?.();
      s.cleanup = effect();
    });
  },
  useSyncExternalStore: (subscribe, read) => read(),
  useDeferredValue: (value) => value,
  memo: (component) => component,
  forwardRef: (render) => (props) => render(props, null),
  lazy: () => () => null,
  Suspense: 'div',
};
let search = '';
const router = { Link: 'a', useLocation: () => ({ search }) };

let sound;
const played = [];
const ambient = {
  useAmbient: () => sound,
  setAmbientOn: (on) => { sound = { on }; dirty = true; },
  playKey: (samples) => { played.push(samples); return 10; },
  duckAmbient() {},
};

const modules = new Map();
function load(file) {
  if (file === join(SRC, 'lib/ambient')) return ambient;
  const path = ['.ts', '.tsx', '/index.ts'].map((ext) => file + ext).find(existsSync);
  if (!modules.has(path)) {
    const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    const exports = {};
    modules.set(path, exports);
    const packages = { react, 'react-router-dom': router, 'react/jsx-runtime': jsx, 'lucide-react': new Proxy({}, { get: () => 'svg' }) };
    new Function('require', 'exports', outputText)((name) => packages[name] ?? load(resolve(dirname(path), name)), exports);
  }
  return modules.get(path);
}

const { builds } = load(join(SRC, 'data/builds'));
const { readKey, SAMPLE_RATE, synthesizeKey, synthesizeRun } = load(join(SRC, 'lib/acoustics'));
const { addToRun, BoardProvider, KeySampler, typingSpeed } = load(join(SRC, 'system/KeySampler'));
const { SoundTest } = load(join(SRC, 'system/SoundTest'));
const { SpecSheet } = load(join(SRC, 'system/SpecSheet'));
const { SoundMatrix } = load(join(SRC, 'system/SoundMatrix'));
const { RequestBuilder } = load(join(SRC, 'components/RequestBuilder'));
const { importRecording, nearest } = load(join(SRC, 'lib/recording'));
const { CommissionsPage } = load(join(SRC, 'pages/CommissionsPage'));
const [bauer, azoth, dev] = builds;

let keydown;
beforeEach(() => {
  sound = { on: true };
  played.length = 0;
  keydown = new Set();
  globalThis.window = {
    innerHeight: 800,
    matchMedia: () => ({ matches: true }),
    addEventListener: (_, listener, options) => {
      keydown = new Set(options?.capture ? [listener, ...keydown] : [...keydown, listener]);
      options?.signal.addEventListener('abort', () => keydown.delete(listener));
    },
    removeEventListener: (_, listener) => keydown.delete(listener),
  };
  globalThis.Element = globalThis.HTMLElement = class {
    constructor(tag) { this.tag = tag; }
    closest(selector) { return selector.split(', ').includes(this.tag) ? this : null; }
  };
});

function mount(root) {
  const hooks = new Map();
  let nodes;
  function visit(element, path) {
    if (Array.isArray(element)) return element.forEach((child, i) => visit(child, `${path}/${child?.key ?? i}`));
    if (!React.isValidElement(element)) return;
    const { type, props, ref } = element;
    if (typeof type !== 'function') {
      nodes.push(element);
      if (ref) ref.current = { getBoundingClientRect: () => ({ top: 200, bottom: 300 }) };
      return visit(props.children, path);
    }
    if (type.context) {
      type.context.value = props.value;
      return visit(props.children, path);
    }
    const id = `${path}:${type.name}`;
    if (!hooks.has(id)) hooks.set(id, []);
    slots = hooks.get(id);
    cursor = 0;
    visit(type(props), id);
  }
  function render() {
    do {
      dirty = false;
      nodes = [];
      visit(root, '');
      effects.splice(0).forEach((run) => run());
    } while (dirty);
  }
  const text = (node) => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node) ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  render();
  const view = {
    find: (label) => nodes.find((node) => (node.props['aria-label'] ?? (node.type === 'button' && text(node))) === label),
    all: (type) => nodes.filter((node) => node.type === type).map(text),
    nodes: (type) => nodes.filter((node) => node.type === type),
    act(label, event, details = {}) {
      const node = view.find(label);
      assert.ok(node, `no control called "${label}"`);
      node.props[event]({ detail: 1, timeStamp: performance.now(), currentTarget: { blur() {}, matches: () => false }, ...details });
      render();
    },
    key(key, details = {}) {
      const event = { key, code: key === ' ' ? 'Space' : key, timeStamp: performance.now(), defaultPrevented: false, preventDefault: () => { event.defaultPrevented = true; }, ...details };
      for (const listener of [...keydown]) listener(event);
      render();
      return event.defaultPrevented;
    },
    /** Renders state that changed after an await. */
    refresh: render,
    unmount() { for (const list of hooks.values()) for (const hook of list) hook.cleanup?.(); },
    /** Shows another page without losing the chosen boards. */
    show(next) { root = next; render(); },
  };
  return view;
}

const sampler = (build) => jsx.jsx(BoardProvider, { children: jsx.jsx(KeySampler, { build }) });
const heard = () => played.splice(0).map((samples) => {
  for (const { title, sound: voice } of builds) {
    for (const key of ['a', 'k', ' ', 'enter']) {
      if (synthesizeKey(voice, key).every((sample, i) => sample === samples[i])) return `${title}: ${key}`;
    }
  }
  return 'unknown';
});

test('compare plays the same key on each board as you switch between them', () => {
  const view = mount(sampler());
  view.key('k');
  view.act('compare', 'onClick');
  view.act('a, Bauer Lite', 'onChange');
  view.key('Enter');
  view.act('b, Azoth', 'onChange');
  view.key('k');
  assert.deepEqual(heard(), ['Bauer Lite: k', 'Azoth: k', 'Bauer Lite: k', 'Bauer Lite: enter', 'Azoth: enter', 'Azoth: k']);
});

test('picking a board for one side plays it and leaves the other side alone', () => {
  const view = mount(sampler());
  view.act('compare', 'onClick');
  view.act('board b', 'onChange', { target: { value: 'azoth-gmk' } });
  view.act('board a', 'onChange', { target: { value: 'neo-ergo' } });
  assert.deepEqual(heard(), ['Azoth: a', 'Azoth GMK: a', 'Neo Ergo: a']);
  assert.ok(view.find('a, Neo Ergo').props.checked);
  assert.equal(view.find('b, Azoth GMK').props.checked, false);
});

test('reset goes back to the first board', () => {
  const view = mount(sampler());
  view.act('compare', 'onClick');
  view.act('reset', 'onClick');
  heard();
  view.key('k');
  assert.deepEqual(heard(), ['Bauer Lite: k']);
  assert.equal(view.find('b, Azoth'), undefined);
});

test('the compared board stays when you open other builds, and is never the build itself', () => {
  const view = mount(sampler(bauer));
  view.act('compare', 'onClick');
  assert.ok(view.find('b, Azoth'));
  view.show(sampler(dev));
  assert.ok(view.find('a, Azoth Dev') && view.find('b, Azoth'));
  view.show(sampler(azoth));
  assert.ok(view.find('a, Azoth') && view.find('b, Azoth Dev'));
});

test('muted, every control still works and nothing plays', () => {
  sound = { on: false };
  const view = mount(sampler());
  view.act('compare', 'onClick');
  view.act('a, Bauer Lite', 'onChange');
  view.act('board b', 'onChange', { target: { value: 'nuphy65' } });
  view.key('k');
  assert.deepEqual(played, []);
  assert.ok(view.find('b, NuPhy 65').props.checked);
  assert.equal(view.all('dd').at(-1), '–');
});

test('the readings follow the key and the board', () => {
  const view = mount(sampler(bauer));
  const readings = () => view.all('dd').slice(0, -2).join();
  const letter = readings();
  view.act('compare', 'onClick');
  assert.ok(readings().startsWith(letter));
  view.act('space', 'onClick');
  assert.ok(!readings().startsWith(letter));
});

test('muted, Space scrolls the page; in a control, keys belong to the control', () => {
  sound = { on: false };
  assert.equal(mount(sampler()).key(' '), false);
  for (const on of [true, false]) {
    sound = { on };
    keydown.clear();
    const view = mount(sampler());
    for (const tag of ['input', 'textarea', 'select', 'button', 'a']) {
      assert.equal(view.key(' ', { target: new Element(tag) }), false);
      assert.equal(view.key('k', { target: new Element(tag) }), false);
    }
    assert.deepEqual(played, []);
  }
});

test('with sound on, Space plays the spacebar once per press, and Shift+Space still scrolls', () => {
  const view = mount(sampler());
  assert.equal(view.key(' ', { shiftKey: true }), false);
  assert.deepEqual(heard(), []);
  assert.equal(view.key(' '), true);
  assert.equal(view.key(' ', { repeat: true }), true);
  assert.deepEqual(heard(), ['Bauer Lite:  ']);
});

test('a key sounds as the mouse presses it, on a tap, or from the keyboard, and only once', () => {
  const view = mount(sampler());
  view.act('space', 'onPointerDown', { pointerType: 'mouse', button: 0 });
  assert.deepEqual(heard(), ['Bauer Lite:  ']);
  view.act('space', 'onClick');
  assert.deepEqual(heard(), []);
  view.act('enter', 'onPointerDown', { pointerType: 'touch', button: 0 });
  assert.deepEqual(heard(), []);
  view.act('enter', 'onClick');
  assert.deepEqual(heard(), ['Bauer Lite: enter']);
  view.act('enter', 'onPointerDown', { pointerType: 'mouse', button: 2 });
  assert.deepEqual(heard(), []);
  // Pressed with the mouse and dragged off, then pressed from the keyboard.
  view.act('space', 'onPointerDown', { pointerType: 'mouse', button: 0 });
  view.act('space', 'onClick', { detail: 0 });
  assert.deepEqual(heard(), ['Bauer Lite:  ', 'Bauer Lite:  ']);
});

test('a recording takes Space only while sound is on and nobody is typing', () => {
  globalThis.Audio = class {
    addEventListener() {}
    removeEventListener() {}
    pause() { this.paused = true; played.push('pause'); }
    paused = true;
    play() { this.paused = false; played.push('recording'); return new Promise(() => {}); }
  };
  globalThis.fetch = () => new Promise(() => {});
  const recording = jsx.jsx(SoundTest, { src: '/sound.mp3' });

  sound = { on: false };
  assert.equal(mount(recording).key(' '), false);
  assert.deepEqual(played, []);

  keydown.clear();
  sound = { on: true };
  const view = mount(recording);
  assert.equal(view.key(' ', { target: new Element('textarea') }), false);
  assert.deepEqual(played, []);
  assert.equal(view.key(' '), true);
  assert.deepEqual(played, ['recording']);
  // A second Space can stop a request before playback has started.
  view.key(' ');
  assert.deepEqual(played, ['recording', 'pause']);
  view.unmount();
});

test('readKey finds the pitch, peak and decay of a strike, without the key coming back up', () => {
  const fade = 0.008;
  const strike = (t, level) => (t < 0 ? 0 : level * Math.exp(-t / fade) * Math.cos(2 * Math.PI * 1000 * t));
  const samples = Float32Array.from({ length: SAMPLE_RATE * 0.12 }, (_, i) => {
    const t = i / SAMPLE_RATE;
    return strike(t - 0.01, 0.5) + strike(t - 0.07, 0.15);
  });
  const { peakMs, decayMs, pitchHz } = readKey(samples);
  assert.equal(Math.round(peakMs), 10);
  assert.ok(Math.abs(decayMs - fade * Math.log(10) * 1000) < 1, `decay ${decayMs}`);
  assert.ok(Math.abs(pitchHz - 1000) < 6, `pitch ${pitchHz}`);
});

test('the readings tell the six boards apart', () => {
  const read = (build, key = 'a') => readKey(synthesizeKey(build.sound, key));
  for (const build of builds) {
    assert.ok(read(build, ' ').pitchHz < read(build).pitchHz, `${build.title} has a deeper spacebar`);
    assert.equal(read(build).peakMs > 6, build.sound.tactile, `${build.title} peaks after its bump`);
  }
  assert.equal(new Set(builds.map((build) => read(build).pitchHz)).size, builds.length);
});

test('wpm counts five keys a word and starts again after a pause', () => {
  const type = (count, gap, run = [], from = 0) => {
    for (let i = 0; i < count; i++) run = addToRun(run, from + i * gap);
    return run;
  };
  assert.equal(typingSpeed([]), undefined);
  assert.equal(typingSpeed(type(4, 200)), undefined);
  assert.equal(typingSpeed(type(11, 200)), 60);
  assert.equal(typingSpeed(type(100, 100)), 120);
  assert.deepEqual(type(1, 0, type(11, 200), 9000), [9000]);
});

test('the spec sheet lists the parts it is given and invents none', () => {
  const rows = (build) => {
    const view = mount(jsx.jsx(SpecSheet, { build }));
    return view.all('dt').map((label, i) => [label, view.all('dd')[i]]);
  };
  const voice = [['tone', 'deep thock'], ['feel', 'linear'], ['source', 'synthesized']];
  assert.deepEqual(rows({ ...bauer, parts: [] }), voice);
  const parts = [['mount', 'gasket'], ['plate', 'polycarbonate']];
  assert.deepEqual(rows({ ...bauer, parts }), [...parts, ...voice]);
});

test('every kind of key has its own pitch on every board, and the spacebar is the deepest', () => {
  const kinds = ['a', 'backspace', 'tab', 'shift', 'enter', ' '];
  for (const { title, sound: voice } of builds) {
    const pitches = kinds.map((key) => readKey(synthesizeKey(voice, key)).pitchHz);
    for (let i = 1; i < kinds.length; i++) {
      assert.ok(pitches[i] < pitches[i - 1] * 0.97, `${title}: ${kinds[i]} ${pitches[i]} under ${kinds[i - 1]} ${pitches[i - 1]}`);
    }
  }
});

test('the taller caps toward the back ring lower than the home row', () => {
  const pitch = (keys) => [...keys].reduce((sum, key) => sum + readKey(synthesizeKey(bauer.sound, key)).pitchHz, 0) / keys.length;
  const [numbers, top, home] = [pitch('1234567890'), pitch('qwertyuiop'), pitch('asdfghjkl')];
  assert.ok(numbers < top && top < home, [numbers, top, home].join());
});

const matrix = () => jsx.jsx(BoardProvider, { children: jsx.jsx(SoundMatrix, {}) });
const boards = (view) => view.all('tr').slice(1).map((row) => builds.find((build) => row.includes(build.title + build.sound.tone)).title);

test('the matrix lists every board from deepest to highest and sorts by any figure', () => {
  const view = mount(matrix());
  const read = (build) => readKey(synthesizeKey(build.sound, 'a'));
  const by = (figure) => [...builds].sort((a, b) => read(a)[figure] - read(b)[figure]).map((build) => build.title);
  const sorted = () => view.nodes('th').filter((node) => node.props['aria-sort']).map((node) => node.props['aria-sort']);
  assert.deepEqual(boards(view), by('pitchHz'));
  assert.deepEqual(sorted(), ['ascending']);
  view.act('sort by pitch', 'onClick');
  assert.deepEqual(boards(view), by('pitchHz').reverse());
  assert.deepEqual(sorted(), ['descending']);
  view.act('sort by decay', 'onClick');
  assert.deepEqual(boards(view), by('decayMs'));
  view.act('sort by peak', 'onClick');
  assert.deepEqual(boards(view), by('peakMs'));
});

test('one press on a board turns the sound on, plays it, and draws it against board a', () => {
  sound = { on: false };
  const view = mount(matrix());
  view.act('hear Azoth GMK', 'onClick');
  assert.equal(sound.on, true);
  assert.deepEqual(heard(), ['Azoth GMK: a']);
  assert.ok(view.find('b, Azoth GMK').props.checked);
  assert.ok(view.find('Azoth GMK over Bauer Lite, from 100 Hz to 8 kHz'));
  assert.deepEqual(view.all('figcaption'), ['Azoth GMK is 330\u00a0Hz higher and fades 13\u00a0ms sooner than Bauer Lite.']);
  view.act('hear Bauer Lite', 'onClick');
  assert.deepEqual(heard(), ['Bauer Lite: a']);
  assert.ok(view.find('Bauer Lite over Azoth GMK, from 100 Hz to 8 kHz'));
  assert.deepEqual(view.all('figcaption'), ['Bauer Lite is 330\u00a0Hz deeper and fades 13\u00a0ms later than Azoth GMK.']);
  assert.ok(view.find('b, Azoth GMK'));
});

test('the matrix measures the last key pressed', () => {
  const view = mount(matrix());
  const letter = view.all('td').join();
  assert.equal(view.key(' '), true);
  assert.notEqual(view.all('td').join(), letter);
  assert.equal(view.all('caption').join(), 'measured on space');
  view.act('hear Neo Ergo', 'onClick');
  assert.deepEqual(heard(), ['Bauer Lite:  ', 'Neo Ergo:  ']);
});

const REFERENCES = [['thocky', 'bauer-lite'], ['marbly', 'neo-ergo'], ['clacky', 'azoth-gmk'], ['quiet', 'azoth-dev']]
  .map(([name, slug]) => [name, builds.find((build) => build.slug === slug)]);
const useClipboard = (writeText) => Object.defineProperty(globalThis, 'navigator', { value: { clipboard: writeText && { writeText } }, configurable: true });

test('a request can play each sound on the board it is named after, without choosing it', () => {
  sound = { on: false };
  const view = mount(jsx.jsx(RequestBuilder, {}));
  for (const [name, build] of REFERENCES) {
    view.act(`hear ${name} on the ${build.title}`, 'onClick');
    assert.equal(sound.on, true);
    assert.deepEqual(played.splice(0), [synthesizeRun(build.sound)]);
    assert.equal(view.find(name).props['aria-pressed'], false);
  }
});

test('the boards behind the three characters run from deep to crisp, and the quiet one is the quietest', () => {
  const [deep, balanced, crisp, quiet] = REFERENCES.map(([, build]) => build);
  const pitch = (build) => readKey(synthesizeKey(build.sound, 'a')).pitchHz;
  const energy = (build) => synthesizeRun(build.sound).reduce((sum, sample) => sum + sample ** 2, 0);
  assert.ok(pitch(deep) < pitch(balanced) && pitch(balanced) < pitch(crisp));
  for (const build of builds) {
    assert.ok(build === quiet || energy(quiet) < energy(build), build.title);
    assert.ok(synthesizeRun(build.sound).every((sample) => Math.abs(sample) < 1), `${build.title} clips`);
  }
});

test('the spec card fills in as you choose, and copying gives the same brief', async () => {
  const copied = [];
  useClipboard(async (text) => { copied.push(text); });
  const view = mount(jsx.jsx(RequestBuilder, {}));
  const card = () => view.all('dt').map((label, i) => `${label}: ${view.all('dd')[i]}`);
  assert.deepEqual(card(), ['need: –', 'size: –', 'sound: –', 'parts: –']);
  view.act('a full build', 'onClick');
  view.act('65%', 'onClick');
  view.act('marbly', 'onClick');
  view.nodes('textarea')[0].props.onChange({ target: { value: ' a gift for my sister ' } });
  view.refresh();
  assert.deepEqual(card(), ['need: a full build', 'size: 65%', 'sound: marbly, like your Neo Ergo', 'parts: –']);
  view.act('copy brief', 'onClick');
  await new Promise(setImmediate);
  view.refresh();
  assert.deepEqual(copied, [`hi kaush,

here's what i'm after:

need: a full build
size: 65%
sound: marbly, like your Neo Ergo

a gift for my sister`]);
  assert.ok(view.all('p').some((line) => line.startsWith('brief copied')));
  view.act('marbly', 'onClick');
  assert.ok(!view.all('p').some((line) => line.startsWith('brief copied')));
});

test('a blocked copy says so', async () => {
  for (const write of [undefined, () => Promise.reject(new Error('NotAllowedError'))]) {
    useClipboard(write);
    const view = mount(jsx.jsx(RequestBuilder, {}));
    view.act('copy brief', 'onClick');
    await new Promise(setImmediate);
    view.refresh();
    assert.ok(view.all('p').some((line) => line.startsWith("couldn't copy")));
  }
});

// The browser's decoder, for WAV only: it rejects anything else, and resamples to the rate it is asked for.
globalThis.OfflineAudioContext = class {
  constructor(channels, length, rate) { this.rate = rate; }
  async decodeAudioData(bytes) {
    const view = new DataView(bytes);
    if (bytes.byteLength < 44 || view.getUint32(0) !== 0x52494646) throw new Error('EncodingError');
    const [count, rate] = [view.getUint16(22, true), view.getUint32(24, true)];
    const frames = (bytes.byteLength - 44) / 2 / count;
    const channels = Array.from({ length: count }, (_, c) => (
      resample(Float32Array.from({ length: frames }, (_, i) => view.getInt16(44 + 2 * (i * count + c), true) / 32768), rate, this.rate)
    ));
    return { numberOfChannels: count, length: channels[0].length, getChannelData: (c) => channels[c] };
  }
};
function resample(samples, from, to) {
  if (from === to) return samples;
  const cutoff = Math.min(1, to / from);
  return Float32Array.from({ length: Math.floor(samples.length * to / from) }, (_, i) => {
    const at = i * from / to;
    let sum = 0;
    for (let n = Math.max(0, Math.ceil(at - 32)); n < Math.min(samples.length, at + 32); n++) {
      const x = (n - at) * cutoff;
      sum += samples[n] * cutoff * (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * Math.cos(Math.PI * (n - at) / 64) ** 2;
    }
    return sum;
  });
}
/** Silence with samples laid in at the given times, in ms. */
function clip(length, ...parts) {
  const samples = new Float32Array(length * SAMPLE_RATE / 1000);
  for (const [at, part, level = 1] of parts) part.forEach((sample, i) => { samples[at * SAMPLE_RATE / 1000 + i] += level * sample; });
  return samples;
}
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not within ${within} of ${b}`);

test('the FFT agrees with direct tone measurements for close competing peaks', () => {
  const samples = synthesizeKey(dev.sound, 'y');
  // Trailing silence changes no tone strengths and selects the direct analyzer.
  const direct = readKey(clip(400, [0, samples]));
  const measured = readKey(samples);
  assert.equal(measured.pitchHz, direct.pitchHz);
  const peak = Math.max(...direct.spectrum);
  measured.spectrum.forEach((value, i) => near(value, direct.spectrum[i], peak * 0.001, `tone ${i}`));
});

test('a recorded key measures the same as the key itself, on every board', async () => {
  for (const build of builds) {
    for (const key of ['a', 'k', 'enter', ' ']) {
      const samples = synthesizeKey(build.sound, key);
      const { strikes, chosen } = await importRecording(wav([clip(800, [310, samples, 0.5])]));
      assert.equal(strikes.length, 1);
      assert.equal(strikes[chosen].length, samples.length);
      const [recorded, played] = [readKey(strikes[chosen]), readKey(samples)];
      near(recorded.pitchHz, played.pitchHz, played.pitchHz * 0.01, `${build.title} ${key} pitch`);
      near(recorded.decayMs, played.decayMs, 0.5, `${build.title} ${key} decay`);
      near(recorded.peakMs, played.peakMs, 1.1, `${build.title} ${key} peak`);
    }
  }
});

test('a recording keeps its pitch from any sample rate, in mono or stereo', async () => {
  const strike = (rate, hz) => Float32Array.from({ length: rate * 0.6 }, (_, i) => {
    const t = i / rate - 0.2;
    return t < 0 ? 0 : 0.5 * Math.exp(-t / 0.01) * Math.sin(2 * Math.PI * hz * t);
  });
  for (const hz of [180, 440, 2600]) {
    const expected = readKey(strike(SAMPLE_RATE, hz).slice(SAMPLE_RATE * 0.2, SAMPLE_RATE * 0.32));
    for (const rate of [16000, 44100, 48000, 96000]) {
      const left = strike(rate, hz);
      for (const channels of [[left], [left, left.map((sample) => sample / 2)]]) {
        const { strikes } = await importRecording(wav(channels, rate));
        const reading = readKey(strikes[0]);
        near(reading.pitchHz, expected.pitchHz, hz * 0.01, `${hz} Hz at ${rate}`);
        near(reading.decayMs, expected.decayMs, 1, `${hz} Hz decay at ${rate}`);
      }
    }
  }
});

test('a clip of several keys is cut into each one, starting from the strongest', async () => {
  const keys = [['a', 0.4], [' ', 0.9], ['enter', 0.6], ['k', 0.35]];
  const typed = clip(2200, ...keys.map(([key, level], i) => [150 + i * 450, synthesizeKey(bauer.sound, key), level]));
  const { strikes, chosen } = await importRecording(wav([typed]));
  assert.equal(strikes.length, 4);
  assert.equal(chosen, 1);
  strikes.forEach((strike, i) => near(readKey(strike).pitchHz, readKey(synthesizeKey(bauer.sound, keys[i][0])).pitchHz, 4, keys[i][0]));
});

test('a clean key is picked over a louder one with another key on top of it', async () => {
  const key = synthesizeKey(azoth.sound, 'a');
  const { strikes, chosen } = await importRecording(wav([clip(1500, [200, key, 1], [270, key, 0.9], [900, key, 0.8])]));
  assert.equal(chosen, strikes.length - 1);
});

test('a louder second impact inside one cut stays at the same playback level', async () => {
  const key = synthesizeKey(bauer.sound, 'a');
  const { strikes } = await importRecording(wav([clip(500, [100, key, 0.2], [170, key])]));
  near(Math.max(...strikes[0].map(Math.abs)), 0.4, 0.001, 'playback peak');
});

test('a tap trimmed right to its edges still counts', async () => {
  const { strikes } = await importRecording(wav([synthesizeKey(dev.sound, 'a').slice(0, SAMPLE_RATE * 0.05)]));
  assert.equal(strikes.length, 1);
  near(readKey(strikes[0]).pitchHz, readKey(synthesizeKey(dev.sound, 'a')).pitchHz, 12, 'pitch');
});

test('a file with no key in it is turned away with the reason', async () => {
  let seed = 7;
  const hiss = Float32Array.from({ length: SAMPLE_RATE }, () => { seed = (seed * 16807) % 2147483647; return 0.2 * (seed / 1073741824 - 1); });
  const hum = Float32Array.from({ length: SAMPLE_RATE }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 120 * i / SAMPLE_RATE));
  assert.equal(await importRecording(new File([], 'empty.wav')), 'not audio');
  assert.equal(await importRecording(new File(['not a sound'], 'notes.mp3')), 'not audio');
  assert.equal(await importRecording(wav([new Float32Array(SAMPLE_RATE)])), 'no keys');
  assert.equal(await importRecording(wav([hiss])), 'no keys');
  assert.equal(await importRecording(wav([hum])), 'no keys');
});

test('a huge file is turned away unread, and only the start of a long one is used', async () => {
  const huge = { size: 50_000_000, name: 'album.wav', arrayBuffer: () => assert.fail('read a file that is too big') };
  assert.equal(await importRecording(huge), 'too big');
  const key = synthesizeKey(bauer.sound, 'a');
  const long = await importRecording(wav([clip(30_000, [500, key], [25_000, key])]));
  assert.equal(long.strikes.length, 1);
  assert.equal(long.trimmed, true);
  assert.equal((await importRecording(wav([clip(3000, [500, key])]))).trimmed, false);
});

test('a shared pitch leaves decay and spectrum to decide the closest board', () => {
  const reading = readKey(synthesizeKey(bauer.sound, 'a'));
  const longer = { reading: { ...reading, decayMs: reading.decayMs + 10 } };
  const exact = { reading };
  assert.equal(nearest(reading, [longer, exact])[0], exact);
});

test('the closest board to a recording of a board is that board', async () => {
  const boards = builds.map((build) => ({ build, reading: readKey(synthesizeKey(build.sound, 'a')) }));
  for (const build of builds) {
    const { strikes } = await importRecording(wav([clip(500, [100, synthesizeKey(build.sound, 'h'), 0.3])]));
    const order = nearest(readKey(strikes[0]), boards);
    assert.equal(order[0].build, build);
    assert.equal(new Set(order).size, builds.length);
  }
});

const add = async (view, file) => {
  view.nodes('input').find((node) => node.props.type === 'file').props.onChange({ target: { files: [file], value: file.name } });
  view.refresh();
  await settle(view);
};
const settle = async (view) => { await new Promise((done) => setTimeout(done, 20)); view.refresh(); };
const twoKeys = () => wav([clip(1200, [100, synthesizeKey(azoth.sound, 'a'), 0.5], [700, synthesizeKey(dev.sound, 'a'), 0.9])]);

test('a file finishing after another keypress opens beside the current closest board', async () => {
  const view = mount(matrix());
  const adding = add(view, twoKeys());
  view.key('Enter');
  await adding;
  const closest = view.all('h3').find((line) => line.includes('closest to my ')).split('closest to my ')[1];
  assert.equal(view.find('board b').props.value, builds.find((build) => build.title === closest).slug);
});

const rowNames = (view) => view.all('tr').slice(1).map((row) => ['your board', ...builds.map((build) => build.title)].findLast((title) => row.includes(title)));

test('a recording joins the table, plays, and is drawn over its closest board', async () => {
  const view = mount(matrix());
  const before = rowNames(view);
  assert.ok(!before.includes('your board'));
  await add(view, twoKeys());
  assert.equal(heard().length, 1);
  const pitches = () => view.all('tr').slice(1).map((row) => Number(row.match(/(\d+) Hz/)[1]));
  assert.equal(rowNames(view).length, 7);
  assert.deepEqual(pitches(), pitches().toSorted((a, b) => a - b));
  view.act('sort by pitch', 'onClick');
  assert.deepEqual(pitches(), pitches().toSorted((a, b) => b - a));
  assert.ok(view.find('your board over Azoth Dev, from 100 Hz to 8 kHz'));
  assert.deepEqual(view.all('figcaption'), ['your board measures the same as Azoth Dev.']);

  view.act('hear your board', 'onClick');
  const [strike] = played.splice(0);
  near(readKey(strike).pitchHz, readKey(synthesizeKey(dev.sound, 'a')).pitchHz, 5, 'the strike played');
  view.act('hear Azoth GMK', 'onClick');
  assert.deepEqual(heard(), ['Azoth GMK: a']);
  assert.ok(view.find('Azoth GMK over your board, from 100 Hz to 8 kHz'));
  assert.match(view.all('figcaption')[0], /^Azoth GMK is \d+\u00a0Hz higher and fades \d+\u00a0ms later than your board\.$/);
  view.act('a, your board', 'onChange');
  assert.ok(view.find('your board over Azoth GMK, from 100 Hz to 8 kHz'));

  view.act('remove', 'onClick');
  view.act('sort by pitch', 'onClick');
  assert.deepEqual(rowNames(view), before);
  assert.equal(view.find('hear your board'), undefined);
});

test('stepping through a recording measures and plays each key, and goes round', async () => {
  const view = mount(matrix());
  await add(view, twoKeys());
  heard();
  const pitch = () => view.all('tr').find((row) => row.includes('your board')).match(/(\d+) Hz/)[1];
  const second = pitch();
  assert.ok(view.all('span').includes('key 2 of 2'));
  view.act('previous key', 'onClick');
  assert.ok(view.all('span').includes('key 1 of 2'));
  assert.notEqual(pitch(), second);
  assert.equal(played.length, 1);
  near(readKey(played[0]).pitchHz, readKey(synthesizeKey(azoth.sound, 'a')).pitchHz, 5, 'the key played');
  view.act('previous key', 'onClick');
  assert.equal(pitch(), second);
});

test('typing plays the recorded key while your board is the live one', async () => {
  const view = mount(matrix());
  await add(view, twoKeys());
  const [strike] = played.splice(0);
  view.key('k');
  assert.deepEqual(played.splice(0), [strike]);
  view.act('b, Azoth Dev', 'onChange');
  view.key('k');
  assert.deepEqual(heard(), ['Azoth Dev: k', 'Azoth Dev: k']);
});

test('muted, adding and stepping through a recording plays nothing', async () => {
  sound = { on: false };
  const view = mount(matrix());
  await add(view, twoKeys());
  view.act('previous key', 'onClick');
  assert.deepEqual(played, []);
  assert.equal(sound.on, false);
});

test('a recording can be dropped on the panel, and a bad one says why without losing the last', async () => {
  const view = mount(matrix());
  const panel = view.nodes('div').find((node) => node.props.onDrop);
  let prevented = 0;
  const drop = async (file) => {
    panel.props.onDrop({ preventDefault: () => { prevented++; }, dataTransfer: { files: [file] } });
    view.refresh();
    await settle(view);
  };
  const status = () => view.nodes('div').find((node) => node.props.role === 'status').props.children;
  await drop(new File(['nope'], 'nope.mp3'));
  assert.equal(prevented, 1);
  assert.match(JSON.stringify(status()), /didn't open as audio/);
  assert.equal(rowNames(view).length, 6);
  await drop(twoKeys());
  assert.equal(rowNames(view).length, 7);
  assert.doesNotMatch(JSON.stringify(status()), /didn't open as audio/);
  await drop(wav([new Float32Array(SAMPLE_RATE)]));
  assert.match(JSON.stringify(status()), /couldn't find a key press/);
  assert.equal(rowNames(view).length, 7);
});

/** A microphone that hears `file`. Returns what the page asked it for, and whether it's still on. */
function microphone(file) {
  const mic = { on: false };
  const track = Object.assign(new EventTarget(), {
    stop() {
      if (!mic.on) return;
      mic.on = false;
      mic.recorder?.ondataavailable?.({ data: file });
      mic.recorder?.onstop?.();
    },
  });
  globalThis.MediaRecorder = class { constructor() { mic.recorder = this; } start() {} };
  const getUserMedia = async (asked) => { Object.assign(mic, { on: true, asked }); return { getTracks: () => [track] }; };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: file && { getUserMedia } }, configurable: true });
  return mic;
}

test('removing a recording also drops a file that is still opening', async () => {
  const view = mount(matrix());
  await add(view, twoKeys());
  view.nodes('div').find((node) => node.props.onDrop).props.onDrop({ preventDefault() {}, dataTransfer: { files: [twoKeys()] } });
  view.refresh();
  view.act('remove', 'onClick');
  await settle(view);
  assert.equal(rowNames(view).length, 6);
});

test('recording listens for five seconds, keeps typing off the page, and turns the microphone off', async (t) => {
  const mic = microphone(twoKeys());
  const view = mount(matrix());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const wait = async () => { await new Promise(setImmediate); view.refresh(); };
  view.act('record', 'onClick');
  await wait();
  assert.equal(mic.on, true);
  // The cleanup meant for calls would remove the sound of the keys.
  assert.deepEqual(mic.asked, { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  assert.equal(view.key('k'), true);
  assert.equal(view.key(' '), true);
  assert.equal(view.key('r', { ctrlKey: true }), false);
  assert.deepEqual(played, []);
  for (let second = 0; second < 5; second++) {
    assert.equal(mic.on, true);
    t.mock.timers.tick(1000);
    await wait();
  }
  assert.equal(mic.on, false);
  t.mock.timers.reset();
  await settle(view);
  assert.equal(rowNames(view).length, 7);
  played.length = 0;
  view.key('k');
  assert.equal(played.length, 1);
});

test('cancelling a recording, or leaving the page, turns the microphone off and keeps nothing', async () => {
  const mic = microphone(twoKeys());
  const view = mount(matrix());
  view.act('record', 'onClick');
  await settle(view);
  view.act('cancel', 'onClick');
  await settle(view);
  assert.equal(mic.on, false);
  assert.equal(rowNames(view).length, 6);

  view.act('record', 'onClick');
  await settle(view);
  assert.equal(mic.on, true);
  view.unmount();
  assert.equal(mic.on, false);

  // Allowed only after the visitor had already left.
  const late = mount(matrix());
  late.act('record', 'onClick');
  late.unmount();
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(mic.on, false);
});

test('a microphone that is missing or refused says so', async () => {
  microphone();
  const view = mount(matrix());
  view.act('record', 'onClick');
  await settle(view);
  assert.ok(view.all('p').some((line) => line.startsWith("couldn't use a microphone")));
  assert.ok(view.find('record'));
});

test('a recording links to a request for the nearest sound there is to ask for', async () => {
  const link = (view) => view.nodes('a').map((node) => node.props.to).filter(Boolean);
  const view = mount(matrix());
  assert.deepEqual(link(view), []);
  for (const [name, build] of REFERENCES) {
    await add(view, wav([clip(500, [100, synthesizeKey(build.sound, 'a')])]));
    assert.ok(view.find(`your board over ${build.title}, from 100 Hz to 8 kHz`));
    assert.deepEqual(link(view), [`/commissions?sound=${name}`]);
  }
});

test('the commissions page starts with the sound in its address, and ignores any other', () => {
  const picked = (query) => {
    search = query;
    const view = mount(jsx.jsx(CommissionsPage, {}));
    return view.all('dd').find((value) => value.includes('like your')) ?? view.nodes('button').filter((node) => node.props['aria-pressed']).length;
  };
  for (const [name, build] of REFERENCES) assert.equal(picked(`?sound=${name}`), `${name}, like your ${build.title}`);
  for (const query of ['', '?sound=', '?sound=creamy', '?sound=Thocky', '?sound=not%20sure', '?sound=constructor', '?size=65%25']) assert.equal(picked(query), 0, query);
});
