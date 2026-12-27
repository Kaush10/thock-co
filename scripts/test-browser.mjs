import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { after, before, mock, test } from 'node:test';
import { preview } from 'vite';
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

async function visit(t, path) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0], reducedMotion: 'reduce', hasTouch: true });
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
  await button(page, 'say hi').click();
  const canvas = page.locator('main canvas');
  await canvas.evaluate((el) => el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  const board = page.locator('main .board');
  await button(board, 'A').tap();
  await button(board, 'S').press('Enter');
  assert.equal(await page.getByRole('textbox', { name: 'a message to kaush' }).inputValue(), 'as');
});
