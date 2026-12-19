import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, parse, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const IMAGE_EXT = /\.(jpe?g|png|webp|heic|avif|tiff?)$/i;
const GENERATED_WIDTHS = [640, 1600];

let moduleCounter = 0;

function toDataUrl(source, fileName) {
  const transpiled = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const code = `${transpiled.outputText}\n// instance=${++moduleCounter}\n`;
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

async function loadRoutesAndBuilds() {
  const buildsPath = resolve(ROOT, 'src/data/builds.ts');
  const buildsUrl = toDataUrl(readFileSync(buildsPath, 'utf8'), buildsPath);
  const buildsMod = await import(buildsUrl);
  const routesMod = await loadTsModule('src/routes.ts', { './data/builds': buildsUrl });
  return { builds: buildsMod.builds, routes: routesMod };
}

async function loadPageWipeContext() {
  const motionPath = resolve(ROOT, 'src/lib/motion.ts');
  const motionUrl = toDataUrl(readFileSync(motionPath, 'utf8'), motionPath);
  return loadTsModule('src/context/PageWipeContext.tsx', { '../lib/motion': motionUrl });
}

describe('routes and redirects integrity (src/routes.ts)', () => {
  it('ensures all routes have unique paths and non-empty titles and descriptions', async () => {
    const { routes } = await loadRoutesAndBuilds();
    const paths = routes.allPaths();

    assert.ok(paths.length > 0, 'allPaths() should return at least one route');
    assert.equal(new Set(paths).size, paths.length, 'allPaths() must not contain duplicate paths');

    for (const path of paths) {
      assert.ok(path.startsWith('/'), `route "${path}" must start with "/"`);
      const meta = routes.metaFor(path);
      assert.ok(meta.title.trim().length > 0, `route "${path}" must have a non-empty title`);
      assert.ok(meta.description.trim().length > 0, `route "${path}" must have a non-empty description`);
      assert.notDeepEqual(meta, routes.NOT_FOUND, `route "${path}" must not resolve to NOT_FOUND`);
    }

    assert.deepEqual(routes.metaFor('/builds/'), routes.metaFor('/builds'));
    assert.deepEqual(routes.metaFor('/builds?ref=home'), routes.metaFor('/builds'));
    assert.deepEqual(routes.metaFor('/builds/azoth#notes'), routes.metaFor('/builds/azoth'));
    assert.deepEqual(routes.metaFor('//builds//'), routes.metaFor('/builds'));
    assert.ok(routes.NOT_FOUND.title.trim().length > 0);
    assert.ok(routes.NOT_FOUND.description.trim().length > 0);
    assert.deepEqual(routes.metaFor('/definitely-not-a-route'), routes.NOT_FOUND);
  });

  it('ensures all redirects have unique paths, do not shadow live routes, and point to valid routes', async () => {
    const { routes } = await loadRoutesAndBuilds();
    const livePaths = new Set(routes.allPaths());
    const redirects = routes.redirects();
    const entries = Object.entries(redirects);

    assert.ok(entries.length > 0, 'redirects() should define at least one redirect');

    const seenSources = new Set();
    for (const [fromPath, toPath] of entries) {
      assert.ok(fromPath.startsWith('/'), `redirect source "${fromPath}" must start with "/"`);
      assert.ok(toPath.startsWith('/'), `redirect target "${toPath}" must start with "/"`);
      assert.equal(seenSources.has(fromPath), false, `duplicate redirect source "${fromPath}"`);
      seenSources.add(fromPath);
      assert.equal(livePaths.has(fromPath), false, `redirect "${fromPath}" must not collide with a live route`);
      assert.equal(livePaths.has(toPath), true, `redirect target "${toPath}" must exist in allPaths()`);

      const targetMeta = routes.metaFor(toPath);
      assert.ok(targetMeta.title.trim().length > 0, `redirect target "${toPath}" must have a non-empty title`);
      assert.ok(targetMeta.description.trim().length > 0, `redirect target "${toPath}" must have a non-empty description`);
    }
  });
});

describe('build photo asset integrity (src/data/builds.ts)', () => {
  it('verifies every referenced build photo resolves to an existing source asset in photos/', async () => {
    const { builds } = await loadRoutesAndBuilds();
    assert.ok(builds.length > 0, 'builds list must not be empty');

    const seenSlugs = new Set();
    const photosRoot = resolve(ROOT, 'photos');
    assert.ok(existsSync(photosRoot), 'photos/ directory must exist');

    for (const build of builds) {
      assert.ok(build.slug.trim().length > 0);
      assert.equal(seenSlugs.has(build.slug), false, `duplicate build slug "${build.slug}"`);
      seenSlugs.add(build.slug);

      const refs = new Set([build.image, ...build.images]);
      assert.ok(refs.size > 0, `build "${build.slug}" must reference at least one photo`);
      assert.equal(
        new Set(build.images).size,
        build.images.length,
        `build "${build.slug}" must not contain duplicate photo refs`,
      );

      for (const ref of refs) {
        const parts = ref.split('/');
        assert.equal(parts.length, 2, `photo ref "${ref}" must have "<slug>/<name>" format`);
        const [slugDir, baseName] = parts;
        const dirPath = resolve(photosRoot, slugDir);
        assert.ok(existsSync(dirPath) && statSync(dirPath).isDirectory(), `missing photo directory: photos/${slugDir}`);

        const matches = readdirSync(dirPath).filter((file) => IMAGE_EXT.test(file) && parse(file).name === baseName);
        assert.ok(matches.length > 0, `photo ref "${ref}" has no matching source image in photos/${slugDir}/`);
      }
    }
  });

  it('verifies every referenced photo has generated webp outputs in public/builds/ when present', async () => {
    const generatedRoot = resolve(ROOT, 'public/builds');
    if (!existsSync(generatedRoot)) {
      return;
    }

    const { builds } = await loadRoutesAndBuilds();
    for (const build of builds) {
      const refs = new Set([build.image, ...build.images]);
      for (const ref of refs) {
        for (const width of GENERATED_WIDTHS) {
          const outFile = resolve(generatedRoot, `${ref}-${width}.webp`);
          assert.ok(existsSync(outFile), `missing generated photo asset: public/builds/${ref}-${width}.webp`);
        }
      }
    }
  });
});

describe('PageWipe rapid-navigation timer cancellation', () => {
  it('cancels a superseded pending navigation when links are clicked rapidly', async () => {
    const timers = createFakeTimers();
    const dispatched = [];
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
        window: {
          matchMedia: () => ({ matches: false }),
          dispatchEvent: (event) => {
            dispatched.push(event);
            return true;
          },
        },
      },
      async () => {
        const { navigateWithWipe, PAGE_WIPE_COVER_MS } = await loadPageWipeContext();

        navigateWithWipe('/', '/builds', (path) => navigated.push(path));
        assert.equal(timers.activeCount, 1);
        assert.equal(dispatched.length, 1);
        assert.deepEqual(dispatched[0].detail, { direction: 'forward' });

        // Rapid second click before PAGE_WIPE_COVER_MS elapses
        navigateWithWipe('/', '/about', (path) => navigated.push(path));
        assert.equal(timers.cleared.length, 1, 'first pending navigation timer must be cleared');
        assert.equal(timers.activeCount, 1);
        assert.equal(dispatched.length, 2);
        assert.equal(PAGE_WIPE_COVER_MS, 550);

        // Only the latest target route should ever fire
        timers.flushAll();
        assert.deepEqual(navigated, ['/about']);

        // Backward wipe direction check
        navigateWithWipe('/commissions', '/', (path) => navigated.push(path));
        assert.deepEqual(dispatched[2].detail, { direction: 'backward' });
        timers.flushAll();
        assert.deepEqual(navigated, ['/about', '/']);
      },
    );
  });

  it('cancels pending navigation cleanly via cancelPendingWipeNavigation() and on reduced motion', async () => {
    const timers = createFakeTimers();
    const dispatched = [];
    const navigated = [];
    let reducedMotion = false;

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
        window: {
          matchMedia: () => ({ matches: reducedMotion }),
          dispatchEvent: (event) => {
            dispatched.push(event);
            return true;
          },
        },
      },
      async () => {
        const { navigateWithWipe, cancelPendingWipeNavigation } = await loadPageWipeContext();

        navigateWithWipe('/', '/builds', (path) => navigated.push(path));
        assert.equal(timers.activeCount, 1);
        cancelPendingWipeNavigation();
        assert.equal(timers.activeCount, 0);
        timers.flushAll();
        assert.deepEqual(navigated, []);

        // Pending timer is also cleared if a subsequent call runs under reduced motion
        navigateWithWipe('/', '/builds', (path) => navigated.push(path));
        assert.equal(timers.activeCount, 1);
        reducedMotion = true;
        navigateWithWipe('/', '/commissions', (path) => navigated.push(path));
        assert.equal(timers.activeCount, 0);
        assert.deepEqual(navigated, ['/commissions']);
        assert.equal(dispatched.length, 2, 'reduced-motion navigation must not dispatch page-wipe');
      },
    );
  });

  it('ensures PageWipe cleans up root page-wiping class on unmount', () => {
    const source = readFileSync(resolve(ROOT, 'src/components/PageWipe.tsx'), 'utf8');
    const cleanupMatch = source.match(/return\s*\(\)\s*=>\s*\{[\s\S]*?\};/);
    assert.ok(cleanupMatch, 'PageWipe useEffect must return a cleanup function');
    assert.match(cleanupMatch[0], /document\.documentElement\.classList\.remove\(['"]page-wiping['"]\)/);
    assert.match(cleanupMatch[0], /cancelPendingWipeNavigation\(\)/);
  });
});

describe('modified-click navigation guard', () => {
  it('allows Cmd/Ctrl/Shift/Alt/Middle/Right/prevented clicks natively while wiping plain left-clicks', async () => {
    const { isModifiedClick } = await loadPageWipeContext();

    const plainLeftClick = {
      defaultPrevented: false,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    };

    assert.equal(isModifiedClick(plainLeftClick), false, 'plain left-click should use wipe navigation');
    assert.equal(isModifiedClick({ ...plainLeftClick, metaKey: true }), true, 'Cmd-click must not be hijacked');
    assert.equal(isModifiedClick({ ...plainLeftClick, ctrlKey: true }), true, 'Ctrl-click must not be hijacked');
    assert.equal(isModifiedClick({ ...plainLeftClick, shiftKey: true }), true, 'Shift-click must not be hijacked');
    assert.equal(isModifiedClick({ ...plainLeftClick, altKey: true }), true, 'Alt-click must not be hijacked');
    assert.equal(isModifiedClick({ ...plainLeftClick, button: 1 }), true, 'Middle-click must not be hijacked');
    assert.equal(isModifiedClick({ ...plainLeftClick, button: 2 }), true, 'Right-click must not be hijacked');
    assert.equal(
      isModifiedClick({ ...plainLeftClick, defaultPrevented: true }),
      true,
      'already prevented click must not be hijacked',
    );
  });

  it('guards Navbar and Footer click handlers before preventDefault() and exposes aria-expanded on HamburgerToggle', () => {
    for (const relPath of ['src/components/Navbar.tsx', 'src/components/Footer.tsx']) {
      const source = readFileSync(resolve(ROOT, relPath), 'utf8');
      const guardIdx = source.indexOf('if (isModifiedClick(event)) return;');
      const preventIdx = source.indexOf('event.preventDefault()');
      assert.ok(guardIdx !== -1, `${relPath} must guard modified clicks with isModifiedClick(event)`);
      assert.ok(preventIdx !== -1 && guardIdx < preventIdx, `${relPath} must check isModifiedClick before preventDefault`);
    }

    const hamburgerSource = readFileSync(resolve(ROOT, 'src/components/HamburgerToggle.tsx'), 'utf8');
    assert.match(hamburgerSource, /aria-expanded=\{open\}/);
    assert.match(hamburgerSource, /type="button"/);
  });
});
