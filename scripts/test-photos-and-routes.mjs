import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import ts from 'typescript';
import { buildPhotos, WIDTHS } from './photos.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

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

function makeStubUrl(code) {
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

async function loadRoutesModule() {
  const buildsPath = resolve(ROOT, 'src/data/builds.ts');
  const buildsUrl = toDataUrl(readFileSync(buildsPath, 'utf8'), buildsPath);
  const routesPath = resolve(ROOT, 'src/routes.ts');
  const routesSource = readFileSync(routesPath, 'utf8')
    .replaceAll(`'./data/builds'`, `'${buildsUrl}'`)
    .replaceAll(`"./data/builds"`, `"${buildsUrl}"`);
  const routesUrl = toDataUrl(routesSource, routesPath);
  const routesMod = await import(routesUrl);
  return { routesMod, routesUrl };
}

async function loadViteHelpers() {
  const { routesUrl } = await loadRoutesModule();
  const reactStub = makeStubUrl('export default function react() { return { name: "react-stub" }; }');
  const tailwindStub = makeStubUrl('export default function tailwind() { return {}; }');
  const viteStub = makeStubUrl('export function defineConfig(config) { return config; }');
  return loadTsModule('vite.config.ts', {
    '@vitejs/plugin-react': reactStub,
    tailwindcss: tailwindStub,
    vite: viteStub,
    './src/routes': routesUrl,
  });
}

async function loadRouteMetaModule() {
  const { routesUrl } = await loadRoutesModule();
  const reactStub = makeStubUrl('export function useEffect() {}');
  const routerStub = makeStubUrl('export function useLocation() { return { pathname: "/" }; }');
  return loadTsModule('src/components/RouteMeta.tsx', {
    react: reactStub,
    'react-router-dom': routerStub,
    '../routes': routesUrl,
  });
}

async function loadUseTiltModule() {
  const reactStub = makeStubUrl('export function useEffect() {}');
  const vanillaTiltStub = makeStubUrl('export default { init() {} };');
  return loadTsModule('src/hooks/useTilt.ts', {
    react: reactStub,
    'vanilla-tilt': vanillaTiltStub,
  });
}

async function createSamplePng(filePath, color = { r: 24, g: 120, b: 200 }) {
  await sharp({
    create: {
      width: 32,
      height: 24,
      channels: 3,
      background: color,
    },
  })
    .png()
    .toFile(filePath);
}

const solidImage = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: { r: 24, g: 120, b: 200 } } });

async function imageSize(filePath) {
  const { width, height } = await sharp(await readFile(filePath)).metadata();
  return { width, height };
}

async function withTempDirs(fn) {
  const base = await mkdtemp(join(tmpdir(), 'thock-photos-test-'));
  const sourceDir = join(base, 'photos');
  const outputDir = join(base, 'public-builds');
  await mkdir(sourceDir, { recursive: true });
  try {
    await fn({ base, sourceDir, outputDir });
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
}

describe('buildPhotos atomic pipeline (scripts/photos.mjs)', () => {
  it('creates outputDir even when sourceDir has no build subdirectories', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const result = await buildPhotos({ sourceDir, outputDir, widths: [16] });
      assert.deepEqual(result, { written: 0, skipped: 0 });
      const outStat = await stat(outputDir);
      assert.equal(outStat.isDirectory(), true);
    });
  });

  it('writes images and sound atomically, skips up-to-date assets, and leaves no temp files', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'demo-board');
      await mkdir(buildDir, { recursive: true });
      await createSamplePng(join(buildDir, 'cover.png'));
      await writeFile(join(buildDir, 'sound.mp3'), Buffer.from('ID3-mock-audio-data'));

      const first = await buildPhotos({ sourceDir, outputDir, widths: [16, 32] });
      assert.deepEqual(first, { written: 3, skipped: 0 });

      const buildOutDir = join(outputDir, 'demo-board');
      const entries = (await readdir(buildOutDir)).sort();
      assert.deepEqual(entries, ['cover-16.webp', 'cover-32.webp', 'sound.mp3']);
      assert.equal(
        entries.some((name) => name.includes('.tmp-')),
        false,
        'must not leave temporary staging files behind',
      );

      for (const width of [16, 32]) {
        const bytes = await readFile(join(buildOutDir, `cover-${width}.webp`));
        const meta = await sharp(bytes).metadata();
        assert.equal(meta.format, 'webp');
        assert.equal(meta.width, width);
      }
      assert.equal(await readFile(join(buildOutDir, 'sound.mp3'), 'utf8'), 'ID3-mock-audio-data');

      const second = await buildPhotos({ sourceDir, outputDir, widths: [16, 32] });
      assert.deepEqual(second, { written: 0, skipped: 3 });
    });
  });

  it('recovers 0-byte corrupt targets even when their mtime is newer than source', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'zero-byte-board');
      const buildOutDir = join(outputDir, 'zero-byte-board');
      await mkdir(buildDir, { recursive: true });
      await mkdir(buildOutDir, { recursive: true });

      const srcImg = join(buildDir, 'cover.png');
      const srcMp3 = join(buildDir, 'sound.mp3');
      await createSamplePng(srcImg);
      await writeFile(srcMp3, Buffer.from('sound-bytes'));

      const dstImg = join(buildOutDir, 'cover-16.webp');
      const dstMp3 = join(buildOutDir, 'sound.mp3');
      await writeFile(dstImg, Buffer.alloc(0));
      await writeFile(dstMp3, Buffer.alloc(0));

      // Push corrupt 0-byte targets 60 seconds into the future so mtime alone would skip them.
      const future = new Date(Date.now() + 60_000);
      await utimes(dstImg, future, future);
      await utimes(dstMp3, future, future);

      const result = await buildPhotos({ sourceDir, outputDir, widths: [16] });
      assert.deepEqual(result, { written: 2, skipped: 0 });
      assert.ok((await stat(dstImg)).size > 0, '0-byte webp target must be regenerated');
      assert.equal(await readFile(dstMp3, 'utf8'), 'sound-bytes');
    });
  });

  it('cleans up temp files and preserves previous valid output when sharp fails', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'bad-image-board');
      const buildOutDir = join(outputDir, 'bad-image-board');
      await mkdir(buildDir, { recursive: true });
      await mkdir(buildOutDir, { recursive: true });

      const existingTarget = join(buildOutDir, 'broken-16.webp');
      await writeFile(existingTarget, Buffer.from('previous-valid-bytes'));
      const past = new Date(Date.now() - 60_000);
      await utimes(existingTarget, past, past);

      await writeFile(join(buildDir, 'broken.png'), Buffer.from('not-a-real-png'));

      await assert.rejects(() => buildPhotos({ sourceDir, outputDir, widths: [16] }));

      const entries = await readdir(buildOutDir);
      assert.deepEqual(entries, ['broken-16.webp']);
      assert.equal(await readFile(existingTarget, 'utf8'), 'previous-valid-bytes');
    });
  });

  it('rejects duplicate image stems in the same build directory', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'dup-board');
      await mkdir(buildDir, { recursive: true });
      await createSamplePng(join(buildDir, 'cover.png'));
      await sharp({
        create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 10, b: 10 } },
      })
        .webp()
        .toFile(join(buildDir, 'cover.webp'));

      await assert.rejects(
        () => buildPhotos({ sourceDir, outputDir, widths: [16] }),
        /Duplicate image stem "cover"/,
      );
    });
  });

  it('resizes portrait originals to the full target width instead of fitting them in a square', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'portrait-board');
      const buildOutDir = join(outputDir, 'portrait-board');
      await mkdir(buildDir, { recursive: true });
      await solidImage(1800, 2400).png().toFile(join(buildDir, 'cover.png'));

      await buildPhotos({ sourceDir, outputDir });

      assert.deepEqual(await imageSize(join(buildOutDir, 'cover-640.webp')), { width: 640, height: 853 });
      assert.deepEqual(await imageSize(join(buildOutDir, 'cover-1600.webp')), { width: 1600, height: 2133 });
    });
  });

  it('writes a 2560 px wide tier for large originals', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'wide-board');
      await mkdir(buildDir, { recursive: true });
      await solidImage(4032, 3024).jpeg().toFile(join(buildDir, 'cover.jpg'));

      await buildPhotos({ sourceDir, outputDir });

      assert.deepEqual(await imageSize(join(outputDir, 'wide-board', 'cover-2560.webp')), { width: 2560, height: 1920 });
    });
  });

  it('caps every tier at the width of a smaller original and skips it on the next run', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'small-board');
      await mkdir(buildDir, { recursive: true });
      await solidImage(1200, 900).jpeg().toFile(join(buildDir, 'cover.jpg'));

      const first = await buildPhotos({ sourceDir, outputDir });
      assert.deepEqual(first, { written: 3, skipped: 0 });
      const sizes = await Promise.all(
        [640, 1600, 2560].map((width) => imageSize(join(outputDir, 'small-board', `cover-${width}.webp`))),
      );
      assert.deepEqual(sizes, [
        { width: 640, height: 480 },
        { width: 1200, height: 900 },
        { width: 1200, height: 900 },
      ]);

      const second = await buildPhotos({ sourceDir, outputDir });
      assert.deepEqual(second, { written: 0, skipped: 3 });
    });
  });

  it('writes exactly the widths that photoProps offers the browser', async () => {
    const { photoProps } = await loadTsModule('src/lib/photo.ts');
    const offered = photoProps('azoth/cover', '100vw').srcSet.split(', ');
    assert.deepEqual(offered, WIDTHS.map((width) => `/builds/azoth/cover-${width}.webp ${width}w`));
  });

  it('regenerates short portrait targets from the old square fit even when their mtime is newer than source', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'portrait-board');
      const buildOutDir = join(outputDir, 'portrait-board');
      await mkdir(buildDir, { recursive: true });
      await mkdir(buildOutDir, { recursive: true });
      await solidImage(1800, 2400).png().toFile(join(buildDir, 'cover.png'));

      const future = new Date(Date.now() + 60_000);
      const shortTargets = [
        ['cover-640.webp', 480, 640],
        ['cover-1600.webp', 1200, 1600],
      ];
      for (const [file, width, height] of shortTargets) {
        const target = join(buildOutDir, file);
        await solidImage(width, height).webp().toFile(target);
        await utimes(target, future, future);
      }

      const first = await buildPhotos({ sourceDir, outputDir });
      assert.deepEqual(first, { written: 3, skipped: 0 });
      assert.deepEqual(await imageSize(join(buildOutDir, 'cover-640.webp')), { width: 640, height: 853 });
      assert.deepEqual(await imageSize(join(buildOutDir, 'cover-1600.webp')), { width: 1600, height: 2133 });

      const second = await buildPhotos({ sourceDir, outputDir });
      assert.deepEqual(second, { written: 0, skipped: 3 });
    });
  });

  it('measures a camera-rotated original by its displayed width and never upscales it', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'rotated-board');
      const buildOutDir = join(outputDir, 'rotated-board');
      await mkdir(buildDir, { recursive: true });
      // EXIF orientation 6 stores 32x24 pixels and displays them rotated, as a 24x32 portrait.
      await solidImage(32, 24)
        .withMetadata({ orientation: 6 })
        .jpeg()
        .toFile(join(buildDir, 'cover.jpg'));

      const first = await buildPhotos({ sourceDir, outputDir, widths: [16, 32] });
      assert.deepEqual(first, { written: 2, skipped: 0 });
      assert.deepEqual(await imageSize(join(buildOutDir, 'cover-16.webp')), { width: 16, height: 21 });
      assert.deepEqual(await imageSize(join(buildOutDir, 'cover-32.webp')), { width: 24, height: 32 });

      const second = await buildPhotos({ sourceDir, outputDir, widths: [16, 32] });
      assert.deepEqual(second, { written: 0, skipped: 2 });
    });
  });

  it('regenerates unreadable image targets even when their mtime is newer than source', async () => {
    await withTempDirs(async ({ sourceDir, outputDir }) => {
      const buildDir = join(sourceDir, 'garbled-board');
      const buildOutDir = join(outputDir, 'garbled-board');
      await mkdir(buildDir, { recursive: true });
      await mkdir(buildOutDir, { recursive: true });
      await createSamplePng(join(buildDir, 'cover.png'));

      const target = join(buildOutDir, 'cover-16.webp');
      await writeFile(target, Buffer.from('not-a-real-webp'));
      const future = new Date(Date.now() + 60_000);
      await utimes(target, future, future);

      const result = await buildPhotos({ sourceDir, outputDir, widths: [16] });
      assert.deepEqual(result, { written: 1, skipped: 0 });
      assert.deepEqual(await imageSize(target), { width: 16, height: 12 });
    });
  });

  it('keeps camera metadata out of the committed originals', async () => {
    const photos = resolve(ROOT, 'photos');
    const images = (await readdir(photos, { recursive: true })).filter((file) => !/\.mp3$/.test(file) && parse(file).ext);
    const tagged = await Promise.all(images.map(async (file) => {
      const { exif, xmp } = await sharp(join(photos, file)).metadata();
      return exif || xmp ? [file] : [];
    }));
    assert.deepEqual(tagged.flat(), [], 'originals are public: remove EXIF and XMP before committing them');
  });
});

describe('vite.config.ts HTML meta injection and redirects', () => {
  const BASE_INDEX_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>thock&amp;co. | kaush's keyboard builds</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content="Base description" />
  </head>
  <body class="dark">
    <div id="app"></div>
  </body>
</html>`;

  const BASE_WITH_PREEXISTING_OG = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>thock&amp;co. | kaush's keyboard builds</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta content="Base description" name="description" />
    <link rel="canonical" href="https://thockco.com/" />
    <meta property="og:title" content="Old OG Title" />
    <meta property="og:description" content="Old OG Desc" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://thockco.com/" />
    <meta name="twitter:card" content="summary_large_image" />
  </head>
  <body class="dark">
    <div id="app"></div>
  </body>
</html>`;

  it('is $-replacement safe for special replacement sequences in title and description', async () => {
    const { withMeta } = await loadViteHelpers();
    const meta = {
      title: 'Boards $300 $& $$ $\' $` <custom>',
      description: 'Costs $$250, keeps $& and $\' and $` intact "quoted"',
    };

    const out = withMeta(BASE_INDEX_HTML, meta, '/commissions');
    assert.match(out, /<title>Boards \$300 \$&amp; \$\$ \$' \$` &lt;custom&gt;<\/title>/);
    assert.match(
      out,
      /<meta name="description" content="Costs \$\$250, keeps \$&amp; and \$' and \$` intact &quot;quoted&quot;" \/>/,
    );
    assert.match(
      out,
      /<meta property="og:title" content="Boards \$300 \$&amp; \$\$ \$' \$` &lt;custom&gt;" \/>/,
    );
    assert.match(
      out,
      /<meta property="og:description" content="Costs \$\$250, keeps \$&amp; and \$' and \$` intact &quot;quoted&quot;" \/>/,
    );
    assert.equal(out.includes('</head></head>'), false);
  });

  it('deduplicates pre-existing canonical/OG/twitter tags and is strictly idempotent', async () => {
    const { withMeta } = await loadViteHelpers();
    const meta = {
      title: 'about | thock&co.',
      description: 'About Kaush and his keyboard builds.',
    };

    const fromClean = withMeta(BASE_INDEX_HTML, meta, '/about');
    const fromPreexisting = withMeta(BASE_WITH_PREEXISTING_OG, meta, '/about');
    const appliedTwice = withMeta(fromPreexisting, meta, '/about');

    assert.equal(fromPreexisting, fromClean);
    assert.equal(appliedTwice, fromPreexisting);

    const count = (html, regex) => (html.match(regex) ?? []).length;
    assert.equal(count(fromPreexisting, /<title>/g), 1);
    assert.equal(count(fromPreexisting, /name="description"/g), 1);
    assert.equal(count(fromPreexisting, /rel="canonical"/g), 1);
    assert.equal(count(fromPreexisting, /property="og:title"/g), 1);
    assert.equal(count(fromPreexisting, /property="og:description"/g), 1);
    assert.equal(count(fromPreexisting, /property="og:type"/g), 1);
    assert.equal(count(fromPreexisting, /property="og:url"/g), 1);
    assert.equal(count(fromPreexisting, /name="twitter:card"/g), 1);
    assert.match(fromPreexisting, /<link rel="canonical" href="https:\/\/thockco\.com\/about\/" \/>/);
    assert.match(fromPreexisting, /<meta property="og:url" content="https:\/\/thockco\.com\/about\/" \/>/);
  });

  it('removes base canonical and og:url when generating 404 HTML (path === null)', async () => {
    const { withMeta } = await loadViteHelpers();
    const notFound = { title: 'page not found | thock&co.', description: 'Not found.' };

    const out = withMeta(BASE_WITH_PREEXISTING_OG, notFound, null);
    assert.equal((out.match(/rel="canonical"/g) ?? []).length, 0);
    assert.equal((out.match(/property="og:url"/g) ?? []).length, 0);
    assert.equal((out.match(/property="og:title"/g) ?? []).length, 1);
    assert.match(out, /<meta property="og:title" content="page not found \| thock&amp;co\." \/>/);
  });

  it('normalizes root "/" and nested redirect targets and HTML-escapes values', async () => {
    const { redirectHtml } = await loadViteHelpers();

    const rootRedirect = redirectHtml('/');
    assert.match(rootRedirect, /<link rel="canonical" href="https:\/\/thockco\.com\/">/);
    assert.match(rootRedirect, /<meta http-equiv="refresh" content="0; url=\/">/);
    assert.match(rootRedirect, /<a href="\/">this page moved<\/a>/);
    assert.equal(rootRedirect.includes('url=//'), false, 'root redirect must not emit protocol-relative url=//');
    assert.equal(rootRedirect.includes('href="//"'), false, 'root redirect must not emit href="//"');

    const nestedRedirect = redirectHtml('/builds');
    assert.equal(nestedRedirect, redirectHtml('/builds/'));
    assert.match(nestedRedirect, /<link rel="canonical" href="https:\/\/thockco\.com\/builds\/">/);
    assert.match(nestedRedirect, /<meta http-equiv="refresh" content="0; url=\/builds\/">/);

    const escapedRedirect = redirectHtml('/builds/a&b"c');
    assert.match(escapedRedirect, /url=\/builds\/a&amp;b&quot;c\//);
    assert.match(escapedRedirect, /href="\/builds\/a&amp;b&quot;c\/"/);
  });
});

describe('RouteMeta SPA metadata synchronization (src/components/RouteMeta.tsx)', () => {
  function createMockDocument(selectors) {
    const elements = new Map();
    for (const selector of selectors) {
      const attrs = new Map();
      elements.set(selector, {
        attrs,
        setAttribute(name, value) {
          attrs.set(name, value);
        },
        getAttribute(name) {
          return attrs.get(name);
        },
      });
    }
    return {
      title: '',
      querySelector(selector) {
        return elements.get(selector) ?? null;
      },
      elements,
    };
  }

  it('updates title, description, canonical, and OG tags across SPA route changes', async () => {
    const { syncRouteMeta, canonicalUrlFor } = await loadRouteMetaModule();
    const doc = createMockDocument([
      'meta[name="description"]',
      'link[rel="canonical"]',
      'meta[property="og:title"]',
      'meta[property="og:description"]',
      'meta[property="og:url"]',
    ]);

    syncRouteMeta('/', doc);
    assert.equal(doc.title, "thock&co. | kaush's keyboard builds");
    assert.equal(doc.elements.get('link[rel="canonical"]').getAttribute('href'), 'https://thockco.com/');
    assert.equal(doc.elements.get('meta[property="og:url"]').getAttribute('content'), 'https://thockco.com/');
    assert.equal(doc.elements.get('meta[property="og:title"]').getAttribute('content'), doc.title);

    syncRouteMeta('/builds/azoth/', doc);
    assert.match(doc.title, /thock&co\./);
    assert.notEqual(doc.title, "thock&co. | kaush's keyboard builds");
    assert.equal(doc.elements.get('link[rel="canonical"]').getAttribute('href'), 'https://thockco.com/builds/azoth/');
    assert.equal(
      doc.elements.get('meta[property="og:url"]').getAttribute('content'),
      'https://thockco.com/builds/azoth/',
    );
    assert.equal(doc.elements.get('meta[property="og:title"]').getAttribute('content'), doc.title);
    assert.equal(
      doc.elements.get('meta[property="og:description"]').getAttribute('content'),
      doc.elements.get('meta[name="description"]').getAttribute('content'),
    );

    assert.equal(canonicalUrlFor('/about'), 'https://thockco.com/about/');
    assert.equal(canonicalUrlFor('/about///'), 'https://thockco.com/about/');
    assert.equal(canonicalUrlFor('/'), 'https://thockco.com/');
  });

  it('does not throw when canonical or OG elements are absent from the document', async () => {
    const { syncRouteMeta } = await loadRouteMetaModule();
    const doc = createMockDocument(['meta[name="description"]']);

    syncRouteMeta('/commissions', doc);
    assert.equal(doc.title, 'commissions | thock&co.');
    assert.match(doc.elements.get('meta[name="description"]').getAttribute('content'), /quote/i);
  });
});

describe('useTilt media query reactivity and safe teardown (src/hooks/useTilt.ts)', () => {
  function createMockMediaQueryList(initialMatches, { legacy = false } = {}) {
    let matches = initialMatches;
    const listeners = new Set();
    const mql = {
      get matches() {
        return matches;
      },
      setMatches(next) {
        matches = next;
        for (const listener of Array.from(listeners)) {
          listener({ matches: next });
        }
      },
      listenerCount() {
        return listeners.size;
      },
    };
    if (legacy) {
      mql.addListener = (fn) => listeners.add(fn);
      mql.removeListener = (fn) => listeners.delete(fn);
    } else {
      mql.addEventListener = (type, fn) => {
        if (type === 'change') listeners.add(fn);
      };
      mql.removeEventListener = (type, fn) => {
        if (type === 'change') listeners.delete(fn);
      };
    }
    return mql;
  }

  it('safely no-ops when matchMedia is unavailable', async () => {
    const { attachTilt } = await loadUseTiltModule();
    const target = {};
    let initCalls = 0;

    const cleanup = attachTilt(target, 'normal', undefined, undefined, () => {
      initCalls++;
    });
    assert.equal(initCalls, 0);
    assert.doesNotThrow(() => cleanup());
  });

  it('reacts to reduced-motion and hover media query changes and unsubscribes on cleanup', async () => {
    const { attachTilt } = await loadUseTiltModule();
    const hoverQuery = createMockMediaQueryList(true);
    const motionQuery = createMockMediaQueryList(false);
    const matchMediaFn = (q) => (q.includes('prefers-reduced-motion') ? motionQuery : hoverQuery);

    let initCalls = 0;
    let destroyCalls = 0;
    const target = {};
    const initTilt = (el) => {
      initCalls++;
      el.vanillaTilt = {
        destroy() {
          destroyCalls++;
          delete el.vanillaTilt;
        },
      };
    };

    const cleanup = attachTilt(target, 'subtle', undefined, matchMediaFn, initTilt);
    assert.equal(initCalls, 1);
    assert.equal(destroyCalls, 0);
    assert.equal(hoverQuery.listenerCount(), 1);
    assert.equal(motionQuery.listenerCount(), 1);

    // Enable reduced motion -> tilt must tear down immediately.
    motionQuery.setMatches(true);
    assert.equal(destroyCalls, 1);
    assert.equal(target.vanillaTilt, undefined);

    // Disable reduced motion -> tilt re-initializes.
    motionQuery.setMatches(false);
    assert.equal(initCalls, 2);
    assert.ok(target.vanillaTilt);

    // Lose fine hover -> tears down again.
    hoverQuery.setMatches(false);
    assert.equal(destroyCalls, 2);

    // Restore fine hover -> re-initializes.
    hoverQuery.setMatches(true);
    assert.equal(initCalls, 3);

    // Unmount cleanup -> removes listeners and destroys active instance.
    cleanup();
    assert.equal(destroyCalls, 3);
    assert.equal(hoverQuery.listenerCount(), 0);
    assert.equal(motionQuery.listenerCount(), 0);
  });

  it('supports legacy addListener/removeListener MediaQueryList API', async () => {
    const { attachTilt } = await loadUseTiltModule();
    const hoverQuery = createMockMediaQueryList(true, { legacy: true });
    const motionQuery = createMockMediaQueryList(false, { legacy: true });
    const matchMediaFn = (q) => (q.includes('prefers-reduced-motion') ? motionQuery : hoverQuery);

    const target = {};
    let destroyCalls = 0;
    const cleanup = attachTilt(target, 'soft', undefined, matchMediaFn, (el) => {
      el.vanillaTilt = {
        destroy() {
          destroyCalls++;
          delete el.vanillaTilt;
        },
      };
    });

    assert.equal(hoverQuery.listenerCount(), 1);
    assert.equal(motionQuery.listenerCount(), 1);
    motionQuery.setMatches(true);
    assert.equal(destroyCalls, 1);

    cleanup();
    assert.equal(hoverQuery.listenerCount(), 0);
    assert.equal(motionQuery.listenerCount(), 0);
  });

  it('rolls back previously initialized targets if VanillaTilt.init throws partway through', async () => {
    const { attachTilt } = await loadUseTiltModule();
    const hoverQuery = createMockMediaQueryList(true);
    const motionQuery = createMockMediaQueryList(false);
    const matchMediaFn = (q) => (q.includes('prefers-reduced-motion') ? motionQuery : hoverQuery);

    const card1 = { id: 'card1' };
    const card2 = { id: 'card2' };
    const card3 = { id: 'card3' };
    const root = {
      querySelectorAll() {
        return [card1, card2, card3];
      },
    };

    const destroyed = [];
    const initTilt = (el) => {
      if (el.id === 'card2') {
        throw new Error('simulated init failure');
      }
      el.vanillaTilt = {
        destroy() {
          destroyed.push(el.id);
          delete el.vanillaTilt;
        },
      };
    };

    const cleanup = attachTilt(root, 'normal', '.card', matchMediaFn, initTilt);
    assert.deepEqual(destroyed, ['card1'], 'already-initialized targets must be rolled back on partial failure');
    assert.equal(card1.vanillaTilt, undefined);
    assert.equal(card2.vanillaTilt, undefined);
    assert.equal(card3.vanillaTilt, undefined);

    cleanup();
    assert.equal(hoverQuery.listenerCount(), 0);
    assert.equal(motionQuery.listenerCount(), 0);
  });
});
