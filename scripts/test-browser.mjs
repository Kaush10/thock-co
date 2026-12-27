import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { after, before, mock, test } from 'node:test';
import { createServer, preview } from 'vite';
import { wav } from './wav.mjs';

let browser, server;
before(async () => {
  // Playwright doesn't expose Node's windowsHide launch option.
  const { spawn } = childProcess;
  const hidden = mock.method(childProcess, 'spawn', (cmd, args, options) => spawn(cmd, args, { ...options, windowsHide: true }));
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({
      headless: true,
      args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'],
    });
  } finally {
    hidden.mock.restore();
  }
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function visit(t, path, options = {}) {
  const page = await browser.newPage({
    baseURL: server.resolvedUrls.local[0],
    reducedMotion: 'reduce',
    hasTouch: true,
    ...options,
  });
  // Keep external texture fetches deterministic and offline-safe.
  await page.route('https://ksenia-k.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
  );
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  await page.goto(path);
  return page;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const navigate = (page, path) => page.evaluate((url) => {
  history.pushState(null, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
}, path);

const trackDraws = (page) => page.evaluate(() => {
  const gl = WebGL2RenderingContext.prototype;
  const draw = gl.drawArrays;
  gl.drawArrays = function (...args) {
    this.canvas.dataset.drawn = 'true';
    draw.apply(this, args);
  };
});

test('local WAV comparison, failed replacements and the sound link keep the same board', async (t) => {
  const page = await visit(t, '/builds');
  const input = page.locator('input[type=file]');
  const upload = async (file) => input.setInputFiles({ name: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
  const clip = new Float32Array(24000);
  for (let i = 0; i < 2880; i++) {
    clip[2400 + i] = Math.cos(2 * Math.PI * 310 * i / 24000) * Math.exp(-i / 336);
    clip[14400 + i] = Math.cos(2 * Math.PI * 800 * i / 24000) * Math.exp(-i / 180) / 2;
  }
  await upload(wav([clip]));
  const row = page.getByRole('row').filter({ hasText: 'your board' });
  await row.getByText(/310\s*Hz/).waitFor();
  await button(page, 'next key').press('Enter');
  await row.getByText(/800\s*Hz/).waitFor();
  await button(page, 'previous key').click();
  for (const [file, reason] of [
    [wav([new Float32Array(24000)]), "couldn't find a key"],
    [new File(['broken'], 'bad.mp3', { type: 'audio/mpeg' }), "didn't open as audio"],
    [new File([new Uint8Array(10000001)], 'big.wav'), 'over 10 MB'],
  ]) {
    await upload(file);
    await page.getByText(reason).waitFor();
    assert.equal(await row.count(), 1);
  }
  await button(page, 'hear your board').tap();
  await page.getByRole('link', { name: /ask for a thocky build/ }).click();
  await page.getByText('thocky, like your Bauer Lite').waitFor();
  await page.locator('textarea').fill('keep my notes');
  await navigate(page, '/commissions?sound=marbly');
  await page.getByText('marbly, like your Neo Ergo').waitFor();
  await navigate(page, '/commissions?sound=constructor');
  await page.getByText('marbly, like your Neo Ergo').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('textarea').inputValue(), 'keep my notes');
  await navigate(page, '/builds/missing');
  await page.getByRole('heading', { name: 'page not found' }).waitFor();
  assert.match(await page.title(), /page not found/);
});

test('a new sound cuts off the last run and mute closes the output', async (t) => {
  const page = await visit(t, '/commissions');
  await page.evaluate(() => {
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function () {
      window.stopped = this;
      stop.call(this);
    };
  });
  await page.getByRole('button', { name: /hear thocky/ }).click();
  await page.getByRole('button', { name: /hear marbly/ }).click();
  assert.equal(await page.evaluate(() => window.stopped.context.state), 'running');
  await button(page, 'Mute').click();
  assert.equal(await page.evaluate(() => window.stopped.context.state), 'closed');
});

test('switching board previews stops the prior sound without cutting off typed keys', async (t) => {
  const page = await visit(t, '/builds');
  await page.evaluate(() => {
    window.stops = 0;
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function () {
      window.stops++;
      stop.call(this);
    };
  });
  const first = button(page, 'hear Bauer Lite');
  await first.scrollIntoViewIfNeeded();
  await first.evaluate((el) => {
    el.click();
    document.querySelector('[aria-label="hear Azoth"]').click();
  });
  assert.equal(await page.evaluate(() => window.stops), 1);
  await page.keyboard.type('as');
  assert.equal(await page.evaluate(() => window.stops), 1);
});

test('a denied audio resume releases the preview and resets its playback state', async (t) => {
  const page = await visit(t, '/commissions');
  await page.evaluate(() => {
    window.AudioContext = class extends AudioContext {
      constructor() { super(); window.output = this; }
      get state() { return super.state === 'closed' ? 'closed' : 'suspended'; }
      resume() { return Promise.reject(new DOMException('blocked', 'NotAllowedError')); }
    };
  });
  await page.getByRole('button', { name: /hear thocky/ }).click();
  await page.waitForFunction(() => window.output.state === 'closed');
  assert.equal(await button(page, 'Unmute').count(), 1);
});

test('a late music failure leaves a newer key preview running', async (t) => {
  const page = await visit(t, '/commissions');
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = () => new Promise((_, reject) => { window.denyMusic = reject; });
    window.AudioContext = class extends AudioContext {
      constructor() { super(); window.output = this; }
    };
  });
  await button(page, 'Unmute').click();
  await page.getByRole('button', { name: /hear thocky/ }).click();
  await page.waitForFunction(() => window.output.state === 'running');
  await page.evaluate(() => window.denyMusic(new DOMException('blocked', 'NotAllowedError')));
  assert.equal(await page.evaluate(() => window.output.state), 'running');
});

test('the development route has the production fallback and title', async (t) => {
  const page = await visit(t, '/system');
  await page.getByRole('heading', { name: 'page not found' }).waitFor();
  assert.match(await page.title(), /page not found/);
  await page.getByRole('link', { name: 'back to the homepage' }).click();
  await button(page, 'say hi').waitFor();
});

test('denied, failed, interrupted and cancelled microphone takes release the device', async (t) => {
  const page = await visit(t, '/builds');
  const record = button(page, 'record');
  const cancel = button(page, 'cancel');
  const failed = page.getByText("couldn't use a microphone");
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const get = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (options) => {
      if (!window.allowed) throw new DOMException('denied', 'NotAllowedError');
      const stream = await get(options);
      window.track = stream.getAudioTracks()[0];
      return stream;
    };
  });
  await record.click();
  await failed.waitFor();
  await page.evaluate(() => {
    window.allowed = true;
    window.start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = () => { throw new DOMException('busy', 'NotReadableError'); };
  });
  await record.click();
  await page.waitForFunction(() => window.track?.readyState === 'ended');
  await failed.waitFor();
  await page.evaluate(() => {
    MediaRecorder.prototype.start = function () {
      window.recorder = this;
      window.start.call(this);
    };
  });
  await record.click();
  await page.getByText('type a few keys').waitFor();
  await page.evaluate(() => window.recorder.dispatchEvent(new Event('error')));
  await failed.waitFor();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  await record.click();
  await page.getByText('type a few keys').waitFor();
  await page.evaluate(() => window.track.dispatchEvent(new Event('ended')));
  await failed.waitFor();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  await record.click();
  await page.getByText('type a few keys').waitFor();
  await cancel.press('Enter');
  await record.waitFor();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  await record.click();
  await page.getByText('type a few keys').waitFor();
  await navigate(page, '/about');
  await page.waitForFunction(() => window.track.readyState === 'ended');
});

test('the recording deadline closes the microphone and hands the clip to the decoder', async (t) => {
  const page = await visit(t, '/builds');
  await page.evaluate(() => {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function () {
      window.track = this.stream.getAudioTracks()[0];
      start.call(this);
    };
  });
  await button(page, 'record').click();
  await page.getByText('type a few keys').waitFor();
  await page.getByText(/couldn't find a key press|your board sounds closest/).waitFor();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
});

test('leaving the home keyboard releases WebGL and key audio', async (t) => {
  const page = await visit(t, '/');
  await page.evaluate(() => {
    window.AudioContext = class extends AudioContext {
      constructor(...args) { super(...args); window.keys = this; }
    };
  });
  await button(page, 'say hi').scrollIntoViewIfNeeded();
  const canvas = page.locator('main canvas');
  await canvas.waitFor();
  await canvas.evaluate((el) => { window.gl = el.getContext('webgl2'); });
  await page.locator('main').getByRole('button', { name: 'unmute', exact: true }).click();
  await page.waitForFunction(() => window.keys?.state === 'running');
  await navigate(page, '/builds');
  await button(page, 'record').waitFor();
  assert.deepEqual(await page.evaluate(() => [window.gl.isContextLost(), window.keys.state]), [true, 'closed']);
});

test('context loss keeps the composer usable with touch and keyboard', async (t) => {
  const page = await visit(t, '/');
  await page.evaluate(() => {
    // Queue loss immediately ahead of the keyboard's first frame. Both callbacks
    // run in the same frame, before the browser delivers webglcontextlost.
    window.IntersectionObserver = class extends IntersectionObserver {
      constructor(callback, options) {
        super((entries, observer) => {
          const entry = entries.at(-1);
          const canvas = entry.target.querySelector(':scope > canvas');
          if (entry.isIntersecting && canvas) {
            requestAnimationFrame(() => {
              const gl = canvas.getContext('webgl2');
              gl.getExtension('WEBGL_lose_context').loseContext();
              window.lostBeforeDraw = gl.isContextLost();
            });
          }
          callback(entries, observer);
        }, options);
      }
    };
  });
  await button(page, 'say hi').click();
  await page.waitForFunction(() => window.lostBeforeDraw);
  const board = page.locator('main .board');
  await button(board, 'A').tap();
  await button(board, 'S').press('Enter');
  assert.equal(await page.getByRole('textbox', { name: 'a message to kaush' }).inputValue(), 'as');
});

for (const [path, selector] of [['/', 'main canvas'], ['/commissions', 'aside canvas']]) {
  test(`the canvas on ${path} follows density changes at a fixed CSS size`, async (t) => {
    const viewport = { width: 1280, height: 900 };
    const page = await visit(t, path, { viewport });
    if (path === '/') await button(page, 'say hi').scrollIntoViewIfNeeded();
    const canvas = page.locator(selector);
    await canvas.scrollIntoViewIfNeeded();
    const cdp = await page.context().newCDPSession(page);
    const size = await canvas.evaluate((el) => [el.clientWidth, el.clientHeight]);
    // A viewport change makes Chromium deliver emulated resolution media events.
    for (const [deviceScaleFactor, height] of [[2, 901], [1.5, 900]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, height, deviceScaleFactor, mobile: false });
      const expected = size.map((length) => Math.floor(length * deviceScaleFactor));
      await page.waitForFunction(([selector, w, h]) => {
        const el = document.querySelector(selector);
        return el.width === w && el.height === h;
      }, [selector, ...expected]);
    }
  });
}

test('the development StrictMode remount leaves the globe context usable', async (t) => {
  // preview() sets the process to production, which disables effect replay.
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  t.after(() => { process.env.NODE_ENV = previous; });
  const dev = await createServer({ server: { host: '127.0.0.1', port: 0, open: false } });
  await dev.listen();
  const page = await visit(t, '/about', { baseURL: dev.resolvedUrls.local[0], viewport: { width: 1280, height: 1000 } })
    .finally(() => t.after(() => dev.close()));
  await trackDraws(page);
  await navigate(page, '/commissions');
  await page.locator('aside canvas').scrollIntoViewIfNeeded();
  await page.locator('aside canvas[data-drawn]').waitFor();
});

test('visibility changes cannot restart the globe until the context is restored', async (t) => {
  const page = await visit(t, '/commissions', { reducedMotion: 'no-preference', viewport: { width: 1280, height: 1000 } });
  await trackDraws(page);
  const canvas = page.locator('aside canvas');
  await canvas.scrollIntoViewIfNeeded();
  await page.locator('aside canvas[data-drawn]').waitFor();
  const scheduled = await canvas.evaluate(async (el) => {
    window.loss = el.getContext('webgl2').getExtension('WEBGL_lose_context');
    const lost = new Promise((resolve) => el.addEventListener('webglcontextlost', resolve, { once: true }));
    window.loss.loseContext();
    await lost;
    const raf = window.requestAnimationFrame;
    let requests = 0;
    window.requestAnimationFrame = (callback) => { requests++; return raf(callback); };
    document.dispatchEvent(new Event('visibilitychange'));
    window.requestAnimationFrame = raf;
    delete el.dataset.drawn;
    return requests;
  });
  assert.equal(scheduled, 0);
  await page.evaluate(() => window.loss.restoreContext());
  await page.locator('aside canvas[data-drawn]').waitFor();
});

test('batched intersections use the most recent visibility of each canvas', async (t) => {
  const page = await visit(t, '/about', { viewport: { width: 1280, height: 1000 } });
  await trackDraws(page);
  await page.evaluate(() => {
    window.IntersectionObserver = class extends IntersectionObserver {
      constructor(callback, options) {
        super((entries, observer) => {
          // Both threshold crossings were queued before delivery.
          callback([{ isIntersecting: false, intersectionRatio: 0 }, ...entries], observer);
        }, options);
      }
    };
  });
  await navigate(page, '/commissions');
  await page.locator('aside canvas').scrollIntoViewIfNeeded();
  await page.locator('aside canvas[data-drawn]').waitFor();
  await navigate(page, '/');
  await button(page, 'say hi').scrollIntoViewIfNeeded();
  await page.locator('main canvas[data-drawn]').waitFor();
});

test('all routes render cleanly without overflow across desktop and mobile viewports', async (t) => {
  const routes = [
    ['/', /thock&co\./],
    ['/builds', /builds \| thock&co\./],
    ['/builds/bauer-lite', /Bauer Lite \| thock&co\./],
    ['/builds/azoth', /Azoth \| thock&co\./],
    ['/builds/azoth-dev', /Azoth Dev \| thock&co\./],
    ['/builds/azoth-gmk', /Azoth GMK \| thock&co\./],
    ['/builds/neo-ergo', /Neo Ergo \| thock&co\./],
    ['/builds/nuphy65', /NuPhy 65 \| thock&co\./],
    ['/commissions', /commissions \| thock&co\./],
    ['/about', /about \| thock&co\./],
    ['/not-a-real-page', /page not found \| thock&co\./],
  ];

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const page = await visit(t, '/', { viewport, hasTouch: viewport.width < 500 });
    for (const [path, titlePattern] of routes) {
      await page.goto(path, { waitUntil: 'networkidle' });
      assert.match(await page.title(), titlePattern, `${path} at ${viewport.width}px`);
      await page.locator('main h1').first().waitFor();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 0, `horizontal overflow (${overflow}px) on ${path} at ${viewport.width}px`);
    }
  }
});

test('build detail gallery, lazy lightbox, sampler compare, and arrow navigation work cleanly', async (t) => {
  const page = await visit(t, '/builds/bauer-lite', { viewport: { width: 1280, height: 800 }, hasTouch: false });
  // Full-size lightbox image is not mounted until opened.
  assert.equal(await page.locator('dialog img').count(), 0);
  await page.getByRole('button', { name: 'show photo 2 of 4' }).click();
  assert.equal(await page.getByRole('button', { name: 'show photo 2 of 4' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'expand photo' }).click();
  await page.locator('dialog[open] img').waitFor();
  await page.getByRole('button', { name: 'close photo' }).click();
  await page.locator('dialog img').waitFor({ state: 'detached' });

  await button(page, 'compare').click();
  await page.getByRole('group', { name: 'board to play' }).waitFor();
  await page.keyboard.press('k');
  await button(page, 'reset').click();

  await page.keyboard.press('ArrowRight');
  await page.waitForURL('**/builds/azoth');
  assert.match(await page.title(), /Azoth \| thock&co\./);
});

test('home defers 3D WebGL off-screen and pauses RAF when scrolled away or hidden', async (t) => {
  const page = await visit(t, '/', { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference', hasTouch: false });
  await page.waitForLoadState('networkidle');
  // Initial load above the fold must not mount WebGL or download Three.js eagerly.
  assert.equal(await page.locator('main canvas').count(), 0);

  await page.evaluate(() => {
    window.__rafTicks = 0;
    const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => orig((ts) => {
      window.__rafTicks++;
      return cb(ts);
    });
  });

  await page.locator('#sound-test').scrollIntoViewIfNeeded();
  const canvas = page.locator('#sound-test canvas');
  await canvas.waitFor();
  await page.waitForFunction(() => window.__rafTicks > 0);

  // Clicking on the 3D keyboard canvas activates a key and updates the LED display.
  const box = await canvas.boundingBox();
  assert.ok(box && box.width > 100 && box.height > 50);
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.5);

  // Scrolling back to top pauses the RAF loop.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.evaluate(() => { window.__rafTicks = 0; });
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => window.__rafTicks), 0);

  // Hidden tab also pauses the RAF loop while scrolled in view.
  await page.locator('#sound-test').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.__rafTicks > 0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => { window.__rafTicks = 0; });
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => window.__rafTicks), 0);
});

test('commissions form updates brief and releases the globe WebGL context on navigation', async (t) => {
  const page = await visit(t, '/commissions?sound=thocky', { viewport: { width: 1280, height: 800 }, hasTouch: false });
  const canvas = page.locator('aside canvas');
  await canvas.waitFor();
  await canvas.evaluate((el) => { window.__globeGl = el.getContext('webgl2') ?? el.getContext('webgl'); });
  assert.ok(await page.evaluate(() => Boolean(window.__globeGl && !window.__globeGl.isContextLost())));

  await button(page, 'a full build').click();
  await button(page, '65%').click();
  await button(page, 'i have them').click();
  await page.locator('textarea').fill('gasket mount');
  await page.getByText('thocky, like your Bauer Lite').waitFor();
  await page.getByText('a full build', { exact: true }).nth(1).waitFor();

  await navigate(page, '/about');
  await page.getByRole('heading', { name: "hey there, i'm kaush." }).waitFor();
  assert.equal(await page.evaluate(() => window.__globeGl.isContextLost()), true);
});
