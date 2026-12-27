import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import ts from 'typescript';

const source = readFileSync(new URL('../src/system/Keyboard3D.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  fileName: 'Keyboard3D.tsx',
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
});

// Run the component's effect and cleanup with a fake canvas and a fixed raycast result.
async function mount(id, platform = 'Win32') {
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    getContext: () => ({ isContextLost: () => false, getExtension: () => null }),
    setAttribute() {},
    remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  const host = { appendChild() {} };
  const keys = id ? [{ id, mesh: {} }] : [];
  const typed = [];
  let picks = 0;
  let unmount;
  class Observer {
    observe() {}
    disconnect() {}
  }
  const modules = {
    '../lib/pixelRatio': { watchPixelRatio: () => () => {} },
    react: {
      useRef: (value) => ({ current: value === null ? host : value }),
      useEffect: (effect) => { unmount = effect(); },
    },
    'react/jsx-runtime': { jsx() {} },
    three: {
      ...THREE,
      WebGLRenderer: class {
        shadowMap = {};
        setPixelRatio() {}
        dispose() {}
      },
      Raycaster: class {
        setFromCamera() {}
        intersectObjects(meshes) {
          picks++;
          return meshes.map((object) => ({ object }));
        }
      },
    },
  };
  const exports = {};
  runInNewContext(`${outputText}\nbuildScene = stubScene;`, {
    exports,
    require: (name) => modules[name],
    stubScene: () => ({ keys }),
    navigator: { platform },
    AbortController,
    document: Object.assign(new EventTarget(), { createElement: () => canvas, hidden: true, fonts: { load() {} } }),
    window: Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() }),
    ResizeObserver: Observer,
    IntersectionObserver: Observer,
    performance,
    cancelAnimationFrame() {},
  });
  exports.default({ lit: new Set(), live: false, onKey: (key) => typed.push(key) });
  await setImmediate(); // Let the effect finish awaiting font loads.

  function press({ handled, type = 'pointerdown', ...overrides } = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerType: 'mouse', button: 0, isPrimary: true, clientX: 50, clientY: 50,
      ...overrides,
    });
    if (handled) event.preventDefault();
    let prevented = 0;
    event.preventDefault = () => {
      prevented++;
      Event.prototype.preventDefault.call(event);
    };
    canvas.dispatchEvent(event);
    return { typed, picks, prevented };
  }
  return { press, unmount };
}

const ignored = { typed: [], picks: 0, prevented: 0 };

for (const [pointerType, id] of [['mouse', 'enter'], ['pen', 'a']]) {
  test(`primary ${pointerType} hit types ${id} once and prevents default`, async (t) => {
    const { press, unmount } = await mount(id);
    t.after(unmount);
    assert.deepEqual(press({ pointerType }), { typed: [id], picks: 1, prevented: 1 });
  });
}

test('touch types once on release and scrolling cancels a press', async (t) => {
  const { press, unmount } = await mount('backspace');
  t.after(unmount);
  const touch = { pointerType: 'touch', pointerId: 1 };
  assert.deepEqual(press(touch), { typed: [], picks: 1, prevented: 1 });
  press({ ...touch, type: 'pointercancel' });
  assert.deepEqual(press({ ...touch, type: 'pointerup' }).typed, []);
  press(touch);
  assert.deepEqual(press({ ...touch, type: 'pointerup', clientX: 85 }).typed, []);
  press(touch);
  assert.deepEqual(press({ ...touch, type: 'pointerup', clientX: 52 }).typed, ['backspace']);
});

test('letting go of a mouse press does not type the key again', async (t) => {
  const { press, unmount } = await mount('a');
  t.after(unmount);
  press({ pointerId: 1 });
  assert.deepEqual(press({ pointerId: 1, type: 'pointerup' }).typed, ['a']);
});

test('a primary miss leaves the event alone', async (t) => {
  const { press, unmount } = await mount(null);
  t.after(unmount);
  assert.deepEqual(press(), { ...ignored, picks: 1 });
});

for (const id of ['enter', 'backspace']) {
  test(`ignored presses on ${id} never pick, type or prevent default`, async (t) => {
    const { press, unmount } = await mount(id, 'MacIntel');
    t.after(unmount);
    for (const input of [
      { button: 2 }, { button: 1 }, { button: 3 }, { button: 4 },
      { pointerType: 'pen', button: 2 },
      { pointerType: 'touch', isPrimary: false },
      { isPrimary: false }, { handled: true }, { ctrlKey: true },
    ]) {
      assert.deepEqual(press(input), ignored, JSON.stringify(input));
    }
  });
}

test('Ctrl-click outside macOS still types', async (t) => {
  const { press, unmount } = await mount('a');
  t.after(unmount);
  assert.deepEqual(press({ ctrlKey: true }), { typed: ['a'], picks: 1, prevented: 1 });
});

test('unmount removes the pointerdown listener', async () => {
  const { press, unmount } = await mount('enter');
  assert.deepEqual(press(), { typed: ['enter'], picks: 1, prevented: 1 });
  unmount();
  assert.deepEqual(press(), { typed: ['enter'], picks: 1, prevented: 0 });
});
