import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

let moduleCounter = 0;

function toDataUrl(source, fileName, importMap = {}) {
  const transpiled = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  let output = transpiled.outputText;
  for (const [specifier, replacementUrl] of Object.entries(importMap)) {
    output = output.replaceAll(`'${specifier}'`, `'${replacementUrl}'`);
    output = output.replaceAll(`"${specifier}"`, `"${replacementUrl}"`);
  }
  const code = `${output}\n// instance=${++moduleCounter}\n`;
  return `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
}

function makeStubUrl(code) {
  return `data:text/javascript;base64,${Buffer.from(`${code}\n// stub=${++moduleCounter}\n`, 'utf8').toString('base64')}`;
}

async function loadTsModule(relPath, importMap = {}) {
  const fullPath = resolve(ROOT, relPath);
  const source = readFileSync(fullPath, 'utf8');
  return import(toDataUrl(source, fullPath, importMap));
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

function createFakeTimers() {
  let nextId = 1;
  const timers = new Map();
  const cleared = [];

  return {
    get activeCount() {
      return timers.size;
    },
    cleared,
    setTimeout(fn, delay) {
      const id = nextId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      cleared.push(id);
      timers.delete(id);
    },
    flushAll() {
      const pending = Array.from(timers.entries());
      timers.clear();
      for (const [, { fn }] of pending) {
        fn();
      }
    },
  };
}

function createMockWindow({ reducedMotion = false } = {}) {
  const dispatched = [];
  const listeners = new Map();

  return {
    dispatched,
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
    trigger(type, event = {}) {
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of Array.from(set)) {
        if (entry.once) set.delete(entry);
        entry.fn(event);
      }
    },
    window: {
      matchMedia: () => ({ matches: reducedMotion }),
      dispatchEvent(event) {
        dispatched.push(event);
        return true;
      },
      addEventListener(type, fn, options) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        const once = typeof options === 'object' && options !== null ? Boolean(options.once) : false;
        listeners.get(type).add({ fn, once });
      },
      removeEventListener(type, fn) {
        const set = listeners.get(type);
        if (!set) return;
        for (const entry of Array.from(set)) {
          if (entry.fn === fn) set.delete(entry);
        }
      },
    },
  };
}

function createJsxRuntimeStub() {
  const jsx = (type, props, key) => ({ type, props, key });
  return makeStubUrl(`
    export const jsx = (type, props, key) => ({ type, props, key });
    export const jsxs = jsx;
    export const Fragment = Symbol.for('react.fragment');
  `);
}

function findElements(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props && 'children' in node.props) {
    findElements(node.props.children, predicate, out);
  }
  return out;
}

describe('motion preference SSR/WebView guard (src/lib/motion.ts)', () => {
  it('returns false safely when window or matchMedia is unavailable and reflects matchMedia when present', async () => {
    const { prefersReducedMotion } = await loadTsModule('src/lib/motion.ts');

    await withGlobals({ window: undefined }, () => {
      assert.equal(prefersReducedMotion(), false);
    });

    await withGlobals({ window: {} }, () => {
      assert.equal(prefersReducedMotion(), false);
    });

    await withGlobals({ window: { matchMedia: () => undefined } }, () => {
      assert.equal(prefersReducedMotion(), false);
    });

    await withGlobals({ window: { matchMedia: () => ({ matches: false }) } }, () => {
      assert.equal(prefersReducedMotion(), false);
    });

    await withGlobals({ window: { matchMedia: () => ({ matches: true }) } }, () => {
      assert.equal(prefersReducedMotion(), true);
    });
  });
});

describe('photo and sound URL normalization (src/lib/photo.ts)', () => {
  it('normalizes BASE_URL safely in non-Vite runtimes and guards empty/undefined refs', async () => {
    const { normalizeBaseUrl, photoUrl, photoProps, soundUrl } = await loadTsModule('src/lib/photo.ts');

    assert.equal(normalizeBaseUrl(undefined), '/');
    assert.equal(normalizeBaseUrl(''), '/');
    assert.equal(normalizeBaseUrl('   '), '/');
    assert.equal(normalizeBaseUrl('/'), '/');
    assert.equal(normalizeBaseUrl('///'), '/');
    assert.equal(normalizeBaseUrl('/thock'), '/thock/');
    assert.equal(normalizeBaseUrl('/thock///'), '/thock/');
    assert.equal(normalizeBaseUrl('./'), './');

    // In Node without Vite, import.meta.env is undefined — must default to "/" rather than "undefinedbuilds/..."
    assert.equal(photoUrl('azoth/cover'), '/builds/azoth/cover-1600.webp');
    assert.equal(photoUrl('/azoth/cover', 640), '/builds/azoth/cover-640.webp');
    assert.deepEqual(photoProps('azoth/cover', '100vw'), {
      src: '/builds/azoth/cover-1600.webp',
      srcSet: '/builds/azoth/cover-640.webp 640w, /builds/azoth/cover-1600.webp 1600w, /builds/azoth/cover-2560.webp 2560w',
      sizes: '100vw',
    });
    assert.equal(soundUrl('azoth'), '/builds/azoth/sound.mp3');
    assert.equal(soundUrl('/azoth/'), '/builds/azoth/sound.mp3');

    // Guard empty/undefined refs and slugs so broken "/builds/undefined-1600.webp" URLs are never emitted
    assert.equal(photoUrl(undefined), '');
    assert.equal(photoUrl('   '), '');
    assert.deepEqual(photoProps(undefined, '50vw'), { src: '', srcSet: '', sizes: '50vw' });
    assert.deepEqual(photoProps('', '50vw'), { src: '', srcSet: '', sizes: '50vw' });
    assert.equal(soundUrl(undefined), '');
    assert.equal(soundUrl('   '), '');
  });
});

describe('route normalization and metadata lookup (src/routes.ts)', () => {
  it('strips query/hash, collapses slashes, handles malformed percent-encoding, and resolves metadata accurately', async () => {
    const buildsPath = resolve(ROOT, 'src/data/builds.ts');
    const buildsUrl = toDataUrl(readFileSync(buildsPath, 'utf8'), buildsPath);
    const { normalizeRoutePath, metaFor, NOT_FOUND } = await loadTsModule('src/routes.ts', {
      './data/builds': buildsUrl,
    });

    assert.equal(normalizeRoutePath(''), '/');
    assert.equal(normalizeRoutePath('   '), '/');
    assert.equal(normalizeRoutePath('?ref=home'), '/');
    assert.equal(normalizeRoutePath('#top'), '/');
    assert.equal(normalizeRoutePath('///'), '/');
    assert.equal(normalizeRoutePath('/builds?ref=home'), '/builds');
    assert.equal(normalizeRoutePath('/builds/?ref=home#grid'), '/builds');
    assert.equal(normalizeRoutePath('//builds//azoth//'), '/builds/azoth');
    assert.equal(normalizeRoutePath('/builds/azoth#notes'), '/builds/azoth');
    assert.equal(normalizeRoutePath('builds/azoth'), '/builds/azoth');
    assert.equal(normalizeRoutePath('/builds/%61zoth'), '/builds/azoth');
    assert.equal(normalizeRoutePath('/builds/%ZZ'), '/builds/%ZZ');

    assert.deepEqual(metaFor('/builds?ref=home'), metaFor('/builds'));
    assert.deepEqual(metaFor('/builds/azoth#notes'), metaFor('/builds/azoth'));
    assert.deepEqual(metaFor('//builds//bauer-lite/?photo=2#notes'), metaFor('/builds/bauer-lite'));
    assert.deepEqual(metaFor('/?utm=1#hero'), metaFor('/'));
    assert.deepEqual(metaFor('/builds/%ZZ'), NOT_FOUND);
    assert.deepEqual(metaFor('/unknown?foo=bar'), NOT_FOUND);
  });
});

describe('PageWipeContext nested-route direction, popstate cancellation, and SSR guards', () => {
  async function loadPageWipeContext() {
    const motionPath = resolve(ROOT, 'src/lib/motion.ts');
    const motionUrl = toDataUrl(readFileSync(motionPath, 'utf8'), motionPath);
    return loadTsModule('src/context/PageWipeContext.tsx', { '../lib/motion': motionUrl });
  }

  it('computes wipe direction accurately for nested build routes, trailing slashes, and query/hash URLs', async () => {
    const { normalizeWipePath, wipeDirection } = await loadPageWipeContext();

    assert.equal(normalizeWipePath('/builds/bauer-lite'), '/builds');
    assert.equal(normalizeWipePath('/builds/bauer-lite/?photo=3#notes'), '/builds');
    assert.equal(normalizeWipePath('//about//?from=home'), '/about');
    assert.equal(normalizeWipePath(''), '/');

    assert.equal(wipeDirection('/builds/bauer-lite', '/'), 'backward');
    assert.equal(wipeDirection('/builds/bauer-lite', '/about'), 'forward');
    assert.equal(wipeDirection('/about/?x=1', '/builds/azoth#notes'), 'backward');
    assert.equal(wipeDirection('/commissions/', '/builds/'), 'backward');
    assert.equal(wipeDirection('/', '/builds/azoth'), 'forward');
  });

  it('cancels pending wipe navigation on browser popstate and cleans up listeners', async () => {
    const timers = createFakeTimers();
    const mock = createMockWindow();
    const navigated = [];

    class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }

    await withGlobals(
      {
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
        CustomEvent: MockCustomEvent,
        window: mock.window,
      },
      async () => {
        const { navigateWithWipe, cancelPendingWipeNavigation } = await loadPageWipeContext();

        // 1. Browser Back/Forward (popstate) during the cover delay must cancel pending navigation.
        navigateWithWipe('/builds/bauer-lite', '/about', (path) => navigated.push(path));
        assert.equal(timers.activeCount, 1);
        assert.equal(mock.listenerCount('popstate'), 1);
        assert.deepEqual(mock.dispatched[0].detail, { direction: 'forward' });

        mock.trigger('popstate');
        assert.equal(timers.activeCount, 0, 'popstate must cancel pending wipe timer');
        assert.equal(mock.listenerCount('popstate'), 0, 'popstate listener must be removed');
        timers.flushAll();
        assert.deepEqual(navigated, [], 'pending wipe navigation must not hijack browser back/forward');

        // 2. Normal completion cleans up the popstate listener without leaking.
        navigateWithWipe('/builds/bauer-lite', '/', (path) => navigated.push(path));
        assert.equal(mock.listenerCount('popstate'), 1);
        assert.deepEqual(mock.dispatched[1].detail, { direction: 'backward' });
        timers.flushAll();
        assert.deepEqual(navigated, ['/']);
        assert.equal(mock.listenerCount('popstate'), 0, 'popstate listener must be cleaned up when timer fires');

        // 3. Rapid double-click replaces both timer and popstate listener cleanly.
        navigateWithWipe('/', '/builds', (path) => navigated.push(path));
        navigateWithWipe('/', '/commissions', (path) => navigated.push(path));
        assert.equal(timers.activeCount, 1);
        assert.equal(mock.listenerCount('popstate'), 1);
        cancelPendingWipeNavigation();
        assert.equal(timers.activeCount, 0);
        assert.equal(mock.listenerCount('popstate'), 0);
      },
    );
  });

  it('does not throw in SSR/Node environments when window is undefined', async () => {
    const timers = createFakeTimers();
    const navigated = [];

    await withGlobals(
      {
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
        window: undefined,
      },
      async () => {
        const { dispatchPageWipe, navigateWithWipe, cancelPendingWipeNavigation } = await loadPageWipeContext();
        assert.doesNotThrow(() => dispatchPageWipe('/builds/azoth', '/'));
        assert.doesNotThrow(() => navigateWithWipe('/builds/azoth', '/', (p) => navigated.push(p)));
        timers.flushAll();
        assert.deepEqual(navigated, ['/']);
        assert.doesNotThrow(() => cancelPendingWipeNavigation());
      },
    );
  });
});

describe('BuildPage stale photo index, bounds, keyboard guards, and note keys (src/pages/BuildPage.tsx)', () => {
  async function loadBuildPage({ currentSlug, initialPhotoState }) {
    const jsxRuntimeUrl = createJsxRuntimeStub();
    const buildsPath = resolve(ROOT, 'src/data/builds.ts');
    const buildsUrl = toDataUrl(readFileSync(buildsPath, 'utf8'), buildsPath);
    // Real boards have no published notes yet. Exercise duplicate paragraphs in this fixture.
    const { builds } = await import(buildsUrl);
    builds.find(b => b.slug === 'azoth-gmk').notes = ['same note', 'same note'];
    const photoPath = resolve(ROOT, 'src/lib/photo.ts');
    const photoUrlMod = toDataUrl(readFileSync(photoPath, 'utf8'), photoPath);

    const reactStub = makeStubUrl(`
      export function useEffect() {}
      export function useRef() {}
      export function useState(init) {
        const val = ${initialPhotoState ? JSON.stringify(initialPhotoState) : 'typeof init === "function" ? init() : init'};
        return [val, () => {}];
      }
    `);
    const routerStub = makeStubUrl(`
      export const Link = ({ children, ...props }) => ({ type: 'a', props: { ...props, children } });
      export function useNavigate() { return () => {}; }
      export function useParams() { return { slug: ${JSON.stringify(currentSlug)} }; }
    `);
    const systemStub = makeStubUrl(`
      export const Kbd = () => null;
      export const SpecSheet = () => null;
      export const KeySampler = () => null;
      export const SoundTest = () => null;
    `);
    const notFoundStub = makeStubUrl(`export const NotFoundPage = () => ({ type: 'not-found', props: {} });`);

    return loadTsModule('src/pages/BuildPage.tsx', {
      'react/jsx-runtime': jsxRuntimeUrl,
      react: reactStub,
      'react-router-dom': routerStub,
      '../data/builds': buildsUrl,
      '../lib/photo': photoUrlMod,
      '../system': systemStub,
      './NotFoundPage': notFoundStub,
    });
  }

  it('never renders an out-of-range or undefined photo when switching from a multi-photo build to a single-photo build', async () => {
    // Simulate React rendering the new slug "azoth-gmk" (1 photo) while state still holds photo index 3 from "bauer-lite".
    const { BuildPage, resolveBuildPhotoIndex } = await loadBuildPage({
      currentSlug: 'azoth-gmk',
      initialPhotoState: { slug: 'bauer-lite', index: 3 },
    });

    assert.equal(resolveBuildPhotoIndex(1, 'azoth-gmk', 'bauer-lite', 3), 0);
    assert.equal(resolveBuildPhotoIndex(3, 'neo-ergo', 'bauer-lite', 2), 0);
    assert.equal(resolveBuildPhotoIndex(4, 'bauer-lite', 'bauer-lite', 3), 3);
    assert.equal(resolveBuildPhotoIndex(4, 'bauer-lite', 'bauer-lite', 99), 0);
    assert.equal(resolveBuildPhotoIndex(4, 'bauer-lite', 'bauer-lite', -1), 0);
    assert.equal(resolveBuildPhotoIndex(0, 'bauer-lite', 'bauer-lite', 0), 0);

    const tree = BuildPage({});
    const imgs = findElements(tree, (node) => node.type === 'img');
    assert.equal(imgs.length, 1);
    assert.equal(imgs[0].props.src, '/builds/azoth-gmk/cover-1600.webp');
    assert.equal(imgs[0].props.src.includes('undefined'), false);
    assert.equal(imgs[0].props.alt, 'Azoth GMK, photo 1 of 1');

    // Verify note paragraphs use stable composite keys rather than raw paragraph text.
    const noteParagraphs = findElements(tree, (node) => node.type === 'p' && node.props?.className === 'max-w-[62ch]');
    assert.ok(noteParagraphs.length >= 2);
    assert.equal(noteParagraphs[0].key, 'azoth-gmk-note-0');
    assert.equal(noteParagraphs[1].key, 'azoth-gmk-note-1');
  });

  it('guards adjacentBuilds for missing slugs and empty lists and ignores prevented/composing/shift/editable key events', async () => {
    const { BuildPage, adjacentBuilds, shouldIgnoreBuildKeyNavigation } = await loadBuildPage({
      currentSlug: 'does-not-exist',
      initialPhotoState: { slug: 'does-not-exist', index: 0 },
    });

    // Missing build renders NotFoundPage cleanly without indexing builds[-1]
    const tree = BuildPage({});
    assert.equal(tree.type.name, 'NotFoundPage');

    assert.deepEqual(adjacentBuilds([], 0), { previous: undefined, next: undefined });
    assert.deepEqual(adjacentBuilds(['a', 'b'], -1), { previous: undefined, next: undefined });
    assert.deepEqual(adjacentBuilds(['a', 'b', 'c'], 0), { previous: 'c', next: 'b' });
    assert.deepEqual(adjacentBuilds(['a', 'b', 'c'], 2), { previous: 'b', next: 'a' });

    assert.equal(shouldIgnoreBuildKeyNavigation({}), false);
    assert.equal(shouldIgnoreBuildKeyNavigation({ defaultPrevented: true }), true);
    assert.equal(shouldIgnoreBuildKeyNavigation({ isComposing: true }), true);
    assert.equal(shouldIgnoreBuildKeyNavigation({ shiftKey: true }), true);
    assert.equal(shouldIgnoreBuildKeyNavigation({ altKey: true }), true);
    assert.equal(shouldIgnoreBuildKeyNavigation({ ctrlKey: true }), true);
    assert.equal(shouldIgnoreBuildKeyNavigation({ metaKey: true }), true);
    assert.equal(shouldIgnoreBuildKeyNavigation({ target: { isContentEditable: true } }), true);
    assert.equal(
      shouldIgnoreBuildKeyNavigation({ target: { isContentEditable: false, closest: () => ({ tagName: 'INPUT' }) } }),
      true,
    );
    assert.equal(
      shouldIgnoreBuildKeyNavigation({ target: { isContentEditable: false, closest: () => null } }),
      false,
    );
  });
});

describe('BuildWall and BuildWallCompact layout guards (src/components/BuildWall.tsx)', () => {
  async function loadBuildWall() {
    const jsxRuntimeUrl = createJsxRuntimeStub();
    const reactStub = makeStubUrl(`export function useRef(v) { return { current: v }; }`);
    const routerStub = makeStubUrl(`export const Link = ({ children, ...props }) => ({ type: 'a', props: { ...props, children } });`);
    const tiltStub = makeStubUrl(`export function useTilt() {}`);
    const photoPath = resolve(ROOT, 'src/lib/photo.ts');
    const photoUrlMod = toDataUrl(readFileSync(photoPath, 'utf8'), photoPath);

    return loadTsModule('src/components/BuildWall.tsx', {
      'react/jsx-runtime': jsxRuntimeUrl,
      react: reactStub,
      'react-router-dom': routerStub,
      '../hooks/useTilt': tiltStub,
      '../lib/photo': photoUrlMod,
    });
  }

  it('returns null for empty build lists and avoids blank columns in BuildWallCompact for 1-3 builds', async () => {
    const { BuildWall, BuildWallCompact, compactTileLayout } = await loadBuildWall();

    assert.equal(BuildWall({ builds: [] }), null);
    assert.equal(BuildWallCompact({ builds: [] }), null);

    // 1 build: hero tile only, no col-start-5
    assert.match(compactTileLayout(0, 1), /md:col-span-2 md:row-span-2/);
    assert.equal(compactTileLayout(0, 1).includes('md:col-start-5'), false);

    // 2 and 3 builds: must not push last tile to col-start-5 leaving columns 3-4 blank
    assert.equal(compactTileLayout(1, 2).includes('md:col-start-5'), false);
    assert.equal(compactTileLayout(2, 3).includes('md:col-start-5'), false);

    // 4+ builds: preserves right-edge tall feature tile in col-start-5
    assert.match(compactTileLayout(3, 4), /md:col-start-5 md:row-span-2 md:row-start-1/);
    assert.match(compactTileLayout(5, 6), /md:col-start-5 md:row-span-2 md:row-start-1/);
    assert.equal(compactTileLayout(2, 6).includes('md:col-start-5'), false);
  });
});

describe('AboutPage, SystemPage, index.tsx, and Ledger reliability guards', () => {
  it('ensures AboutPage external target=_blank links include rel="noopener noreferrer"', () => {
    const source = readFileSync(resolve(ROOT, 'src/pages/AboutPage.tsx'), 'utf8');
    const blankLinks = source.match(/<a\b[^>]*target="_blank"[^>]*>/g) ?? [];
    assert.ok(blankLinks.length > 0, 'expected at least one target="_blank" link in AboutPage.tsx');
    for (const tag of blankLinks) {
      assert.match(tag, /rel="noopener noreferrer"/, `expected rel="noopener noreferrer" on: ${tag}`);
    }
  });

  it('guards URL.createObjectURL availability in SystemPage.tsx and checks cancelled before setUrl', async () => {
    const jsxRuntimeUrl = createJsxRuntimeStub();
    const reactStub = makeStubUrl(`
      export function useEffect() {}
      export function useState(v) { return [v, () => {}]; }
    `);
    const systemStub = makeStubUrl(`
      export const DotRule = () => null;
      export const Kbd = () => null;
      export const Keyboard = () => null;
      export const Keycap = () => null;
      export const Lamp = () => null;
      export const LedText = () => null;
      export const Ledger = () => null;
      export const Panel = () => null;
      export const SoundTest = () => null;
    `);
    const { createSynthTypingObjectUrl } = await loadTsModule('src/pages/SystemPage.tsx', {
      'react/jsx-runtime': jsxRuntimeUrl,
      react: reactStub,
      '../system': systemStub,
    });

    await withGlobals({ URL: undefined }, () => {
      assert.equal(createSynthTypingObjectUrl(), undefined);
    });
    assert.equal(createSynthTypingObjectUrl({}), undefined);

    let capturedBlob = null;
    const url = createSynthTypingObjectUrl({
      createObjectURL(blob) {
        capturedBlob = blob;
        return 'blob:mock-synth-wav';
      },
    });
    assert.equal(url, 'blob:mock-synth-wav');
    assert.ok(capturedBlob instanceof Blob);
    assert.equal(capturedBlob.type, 'audio/wav');
    assert.ok(capturedBlob.size > 44);

    const source = readFileSync(resolve(ROOT, 'src/pages/SystemPage.tsx'), 'utf8');
    assert.match(source, /let cancelled = false/);
    assert.match(source, /if \(cancelled\)/);
  });

  it('throws a clear diagnostic error in src/index.tsx when #app mount node is missing', async () => {
    const jsxRuntimeUrl = createJsxRuntimeStub();
    const reactStub = makeStubUrl(`export const StrictMode = Symbol('StrictMode');`);
    const domStub = makeStubUrl(`export function createRoot() { throw new Error('createRoot should not be called'); }`);
    const appStub = makeStubUrl(`export default function App() { return null; }`);

    await withGlobals({ document: { getElementById: () => null } }, async () => {
      await assert.rejects(
        () =>
          loadTsModule('src/index.tsx', {
            'react/jsx-runtime': jsxRuntimeUrl,
            react: reactStub,
            'react-dom/client': domStub,
            './App': appStub,
          }),
        /Root mount element "#app" not found/,
      );
    });
  });

  it('uses composite index keys in Ledger so duplicate labels never collide', async () => {
    const jsxRuntimeUrl = createJsxRuntimeStub();
    const { Ledger } = await loadTsModule('src/system/Ledger.tsx', {
      'react/jsx-runtime': jsxRuntimeUrl,
    });

    const tree = Ledger({
      rows: [
        ['mods', 'pe foam'],
        ['mods', 'tape mod'],
        ['plate', 'polycarbonate'],
      ],
    });
    const rows = tree.props.children;
    const keys = rows.map((row) => row.key);
    assert.deepEqual(keys, ['mods-0', 'mods-1', 'plate-2']);
    assert.equal(new Set(keys).size, keys.length);
  });
});
