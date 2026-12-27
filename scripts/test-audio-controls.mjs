import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

let moduleCounter = 0;

/**
 * Transpiles a project TS/TSX source file in memory and imports it as a fresh
 * ESM data module so module-top initialization can be tested under different globals.
 */
async function loadSourceModule(relPath, { stripImports = false, reactStub = '' } = {}) {
  const fullPath = resolve(ROOT, relPath);
  let source = readFileSync(fullPath, 'utf8');
  source = source.replaceAll('import.meta.env.BASE_URL', "'/'");
  if (stripImports) {
    source = source.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  } else {
    source = source.replace(
      /^\s*import\s+\{[^}]*\}\s+from\s+['"]react['"];?\s*$/gm,
      reactStub,
    );
  }

  const transpiled = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });

  const code = `${transpiled.outputText}\n// instance=${++moduleCounter}\n`;
  const url = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(url);
}

function createFakeRaf() {
  let nextId = 1;
  let now = 0;
  const callbacks = new Map();

  return {
    get activeCount() {
      return callbacks.size;
    },
    now: () => now,
    requestAnimationFrame(cb) {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      callbacks.delete(id);
    },
    advance(ms) {
      now += ms;
      const pending = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of pending) {
        cb(now);
      }
    },
  };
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

  return Promise.resolve()
    .then(fn)
    .finally(restore);
}

async function loadAmbientModule() {
  return loadSourceModule('src/lib/ambient.ts', {
    reactStub: 'const useSyncExternalStore = (_subscribe, getSnapshot) => getSnapshot();',
  });
}

describe('ambient.ts storage resilience', () => {
  it('falls back to DEFAULT_VOLUME (51) and on=false when localStorage throws at module load and write time', async () => {
    const raf = createFakeRaf();
    const throwingStorage = {
      getItem() {
        throw new Error('SecurityError: storage blocked');
      },
      setItem() {
        throw new Error('QuotaExceededError: storage blocked');
      },
    };

    class MockAudio {
      constructor(src) {
        this.src = src;
        this.loop = false;
        this.volume = 0;
        this.paused = true;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }

    await withGlobals(
      {
        localStorage: throwingStorage,
        Audio: MockAudio,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
        performance: { now: raf.now },
      },
      async () => {
        const ambient = await loadAmbientModule();
        assert.deepEqual(ambient.useAmbient(), { on: false, volume: 51 });

        assert.doesNotThrow(() => ambient.setAmbientVolume(72));
        assert.deepEqual(ambient.useAmbient(), { on: true, volume: 72 });
      },
    );
  });

  it('falls back to DEFAULT_VOLUME when localStorage is unavailable or holds invalid values', async () => {
    await withGlobals({ localStorage: undefined }, async () => {
      const ambient = await loadAmbientModule();
      assert.deepEqual(ambient.useAmbient(), { on: false, volume: 51 });
    });

    for (const badValue of ['NaN', 'Infinity', '0', '0.1', '-20', '150', 'not-a-number']) {
      await withGlobals(
        {
          localStorage: {
            getItem: () => badValue,
            setItem: () => {},
          },
        },
        async () => {
          const ambient = await loadAmbientModule();
          assert.deepEqual(ambient.useAmbient(), { on: false, volume: 51 });
        },
      );
    }
  });
});

describe('ambient.ts volume clamping and non-finite guards', () => {
  it('ignores NaN, Infinity, and -Infinity and clamps finite values into [0, 100]', async () => {
    const raf = createFakeRaf();
    const stored = new Map();
    const audioInstances = [];

    class MockAudio {
      constructor(src) {
        this.src = src;
        this.loop = false;
        this.volume = 0;
        this.paused = true;
        audioInstances.push(this);
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }

    await withGlobals(
      {
        localStorage: {
          getItem: (k) => (stored.has(k) ? stored.get(k) : null),
          setItem: (k, v) => stored.set(k, v),
        },
        Audio: MockAudio,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
        performance: { now: raf.now },
      },
      async () => {
        const ambient = await loadAmbientModule();
        assert.deepEqual(ambient.useAmbient(), { on: false, volume: 51 });

        ambient.setAmbientVolume(Number.NaN);
        ambient.setAmbientVolume(Number.POSITIVE_INFINITY);
        ambient.setAmbientVolume(Number.NEGATIVE_INFINITY);
        assert.deepEqual(ambient.useAmbient(), { on: false, volume: 51 });
        assert.equal(stored.has('thock-volume'), false);

        ambient.setAmbientVolume(150);
        assert.deepEqual(ambient.useAmbient(), { on: true, volume: 100 });
        assert.equal(stored.get('thock-volume'), '100');

        ambient.setAmbientVolume(33.6);
        assert.deepEqual(ambient.useAmbient(), { on: true, volume: 34 });
        assert.equal(stored.get('thock-volume'), '34');
        assert.ok(Math.abs(audioInstances[0].volume - 0.34 * 0.75) < 1e-9);

        // Non-finite input while active must not corrupt volume or Audio.volume
        ambient.setAmbientVolume(Number.NaN);
        assert.deepEqual(ambient.useAmbient(), { on: true, volume: 34 });
        assert.ok(Number.isFinite(audioInstances[0].volume));

        // 0 or negative turns ambient off while remembering last non-zero level
        ambient.setAmbientVolume(-10);
        assert.deepEqual(ambient.useAmbient(), { on: false, volume: 34 });
      },
    );
  });
});

describe('ambient.ts play-promise cancellation race', () => {
  it('prevents an older play() resolution from fading audio back up after setAmbientOn(false)', async () => {
    const raf = createFakeRaf();
    const deferredPlays = [];
    const audioInstances = [];

    class MockAudio {
      constructor(src) {
        this.src = src;
        this.loop = false;
        this.volume = 0;
        this.paused = true;
        this.pauseCalls = 0;
        audioInstances.push(this);
      }
      play() {
        this.paused = false;
        return new Promise((resolve, reject) => {
          deferredPlays.push({ resolve, reject });
        });
      }
      pause() {
        this.paused = true;
        this.pauseCalls += 1;
      }
    }

    await withGlobals(
      {
        localStorage: { getItem: () => null, setItem: () => {} },
        Audio: MockAudio,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
        performance: { now: raf.now },
      },
      async () => {
        const ambient = await loadAmbientModule();

        // Turn on, then immediately turn off before play() settles
        ambient.setAmbientOn(true);
        assert.equal(ambient.useAmbient().on, true);
        assert.equal(deferredPlays.length, 1);

        ambient.setAmbientOn(false);
        assert.equal(ambient.useAmbient().on, false);

        // Now resolve the stale first play() promise
        deferredPlays[0].resolve();
        await Promise.resolve();
        await Promise.resolve();

        // Advance RAF well past FADE_MS: audio must remain paused and silent
        raf.advance(500);
        raf.advance(2000);

        const el = audioInstances[0];
        assert.equal(ambient.useAmbient().on, false);
        assert.equal(el.volume, 0);
        assert.equal(el.paused, true);
        assert.equal(raf.activeCount, 0);
      },
    );
  });

  it('ignores a stale first play() rejection after a newer setAmbientOn(true) succeeds', async () => {
    const raf = createFakeRaf();
    const deferredPlays = [];
    const audioInstances = [];

    class MockAudio {
      constructor(src) {
        this.src = src;
        this.loop = false;
        this.volume = 0;
        this.paused = true;
        audioInstances.push(this);
      }
      play() {
        this.paused = false;
        return new Promise((resolve, reject) => {
          deferredPlays.push({ resolve, reject });
        });
      }
      pause() {
        this.paused = true;
      }
    }

    await withGlobals(
      {
        localStorage: { getItem: () => null, setItem: () => {} },
        Audio: MockAudio,
        requestAnimationFrame: raf.requestAnimationFrame,
        cancelAnimationFrame: raf.cancelAnimationFrame,
        performance: { now: raf.now },
      },
      async () => {
        const ambient = await loadAmbientModule();

        ambient.setAmbientOn(true);
        ambient.setAmbientOn(false);
        ambient.setAmbientOn(true);
        assert.equal(deferredPlays.length, 2);

        // Stale first play() rejects; newer play() resolves
        deferredPlays[0].reject(new Error('interrupted by pause'));
        deferredPlays[1].resolve();
        await Promise.resolve();
        await Promise.resolve();

        raf.advance(2000);
        assert.equal(ambient.useAmbient().on, true);
        assert.ok(audioInstances[0].volume > 0);
      },
    );
  });
});

describe('SoundTest clock() formatting', () => {
  it('handles NaN, Infinity, negative, zero, and normal durations without NaN:NaN', async () => {
    const { clock } = await loadSourceModule('src/system/SoundTest.tsx', { stripImports: true });

    assert.equal(clock(Number.NaN), '0:00');
    assert.equal(clock(Number.POSITIVE_INFINITY), '0:00');
    assert.equal(clock(Number.NEGATIVE_INFINITY), '0:00');
    assert.equal(clock(-1), '0:00');
    assert.equal(clock(-125.4), '0:00');
    assert.equal(clock(-0), '0:00');
    assert.equal(clock(0), '0:00');
    assert.equal(clock(5), '0:05');
    assert.equal(clock(59.9), '0:59');
    assert.equal(clock(60), '1:00');
    assert.equal(clock(125.7), '2:05');
  });
});

describe('useWaveform computeWaveformPeaks()', () => {
  it('produces valid normalized peaks when samples.length < columns', async () => {
    const { computeWaveformPeaks } = await loadSourceModule('src/system/useWaveform.ts', {
      stripImports: true,
    });

    const shortSamples = new Float32Array([0.2, -0.8, 0.4]);
    const peaks = computeWaveformPeaks(shortSamples, 60);
    assert.equal(peaks.length, 60);
    assert.ok(peaks.every((p) => Number.isFinite(p) && p >= 0 && p <= 1));
    // Loudest sample (-0.8) maps to 1.0, quieter samples remain > 0
    assert.ok(peaks.some((p) => p === 1));
    assert.ok(peaks.every((p) => p > 0));
    assert.ok(Math.abs(peaks[0] - Math.sqrt(0.2 / 0.8)) < 1e-6);
    assert.ok(Math.abs(peaks[30] - 1) < 1e-6);
    assert.ok(Math.abs(peaks[59] - Math.sqrt(0.4 / 0.8)) < 1e-6);

    // Single sample stretched across columns
    const single = computeWaveformPeaks(new Float32Array([0.5]), 8);
    assert.deepEqual(single, Array(8).fill(1));
  });

  it('handles empty samples, non-positive columns, silent audio, and normal downsampling', async () => {
    const { computeWaveformPeaks } = await loadSourceModule('src/system/useWaveform.ts', {
      stripImports: true,
    });

    assert.deepEqual(computeWaveformPeaks(new Float32Array([]), 4), [0, 0, 0, 0]);
    assert.deepEqual(computeWaveformPeaks(new Float32Array([0.5, 0.5]), 0), []);
    assert.deepEqual(computeWaveformPeaks(new Float32Array([0.5, 0.5]), -5), []);
    assert.deepEqual(computeWaveformPeaks(new Float32Array([0.5, 0.5]), Number.NaN), []);

    // All-zero silent buffer produces finite zeros
    assert.deepEqual(computeWaveformPeaks(new Float32Array([0, 0, 0, 0]), 2), [0, 0]);

    // Standard downsampling picks peak absolute value per bucket
    const samples = new Float32Array([0.1, -0.25, 0.0, 1.0, 0.0, 0.0, -0.5, 0.2]);
    const peaks = computeWaveformPeaks(samples, 4);
    assert.equal(peaks.length, 4);
    assert.ok(Math.abs(peaks[0] - Math.sqrt(0.25)) < 1e-6);
    assert.ok(Math.abs(peaks[1] - 1) < 1e-6);
    assert.equal(peaks[2], 0);
    assert.ok(Math.abs(peaks[3] - Math.sqrt(0.5)) < 1e-6);
  });
});

describe('synthesized keyboards', () => {
  it('auditions typing while leaving Space, controls and shortcuts to the browser', async () => {
    let keydown;
    const window = { innerHeight: 800, addEventListener: (_, handler) => { keydown = handler; } };
    class Element {
      constructor(tag) { this.tag = tag; }
      closest(selector) { return selector.split(', ').includes(this.tag) ? this : null; }
    }
    await withGlobals({ window, Element, createContext: () => ({}), builds: [], useEffect: run => run() }, async () => {
      const { useTestKeys } = await loadSourceModule('src/system/KeySampler.tsx', { stripImports: true });
      const hits = [];
      useTestKeys({ current: { getBoundingClientRect: () => ({ top: 200, bottom: 300 }) } }, id => hits.push(id));
      const press = (key, props) => keydown({ key, preventDefault: () => assert.fail('blocked ' + key), ...props });
      press(' ');
      press('A');
      press('Enter');
      for (const tag of ['input', 'textarea', 'select', 'button']) press('s', { target: new Element(tag) });
      press('Enter', { target: new Element('button') });
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) press('s', { [modifier]: true });
      assert.deepEqual(hits, ['a', 'enter']);
    });
  });

  it('keeps each board distinct, with a deeper spacebar and a brighter GMK impact', async () => {
    const { builds } = await loadSourceModule('src/data/builds.ts');
    const { synthesizeKey } = await loadSourceModule('src/lib/acoustics.ts');
    // First-difference energy relative to total energy highlights high frequencies.
    function brightness(samples) {
      let energy = 0;
      let difference = 0;
      for (let i = 1; i < samples.length; i++) {
        energy += samples[i] ** 2;
        difference += (samples[i] - samples[i - 1]) ** 2;
      }
      return difference / energy;
    }

    const tones = new Map();
    for (const { slug, sound } of builds) {
      const key = (id) => synthesizeKey(sound, id);
      tones.set(slug, brightness(key('a')));
      assert.ok(brightness(key(' ')) < brightness(key('a')), slug);
      assert.notDeepEqual(key('shift'), key('enter'));
      for (const id of ['a', ' ', 'shift', 'enter']) {
        assert.ok(key(id).every((sample) => Math.abs(sample) < 1), slug + ' clips on ' + id);
      }
    }
    assert.equal(new Set(tones.values()).size, builds.length);
    assert.ok(tones.get('azoth-gmk') > tones.get('bauer-lite'));
  });
});
