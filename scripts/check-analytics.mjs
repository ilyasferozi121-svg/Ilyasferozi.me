// Vendor requests are intercepted; no analytics event or recording is sent.
// Install Playwright or set PLAYWRIGHT_MODULE and CHROMIUM_PATH.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(moduleName.startsWith('/') ? pathToFileURL(moduleName).href : moduleName);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const template = await readFile(resolve(root, '_layouts/default.html'), 'utf8');
const publicBlocks = [...template.matchAll(/\{% unless page\.editor %\}([\s\S]*?)\{% endunless %\}/g)].map(match => match[1]);
const bootstrap = publicBlocks.find(block => block.includes('window.dataLayer'));
assert.ok(bootstrap, 'Early tracking queues remain inside the public-page guard');
const inline = [...bootstrap.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => '<script>' + match[1] + '</script>').join('');
const loader = publicBlocks.find(block => block.includes('/assets/js/analytics.js'))?.match(/<script\b[^>]*analytics\.js[^>]*><\/script>/)?.[0]
  .replace(/src="[^"]*"/, 'src="/assets/js/analytics.js"');
assert.ok(loader, 'The tracking loader remains inside the public-page guard');
const measurement = loader.match(/data-measurement-id="([^"]+)"/)[1];
const clarityProject = loader.match(/data-clarity-project="([^"]+)"/)[1];
let server, browser, origin;

before(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/assets/js/analytics.js') {
      response.writeHead(200, { 'Content-Type':'text/javascript' });
      return response.end(await readFile(resolve(root, 'assets/js/analytics.js')));
    }
    const editor = url.searchParams.has('editor');
    response.writeHead(200, { 'Content-Type':'text/html' });
    response.end('<!doctype html><html><head><meta charset="utf-8">' + (editor ? '' : inline) + '</head><body><h1>Visible page</h1>' +
      (url.searchParams.has('hanging-image') ? '<img src="/never-image" alt="Test loading image">' : '') +
      '<script>requestAnimationFrame(()=>window.firstFrameAt=performance.now());' +
      'window.gtag?.("event","before-library",{example:"preserved"});window.clarity?.("set","example","before-library");</script>' +
      (editor ? '' : loader) + '</body></html>');
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined, headless:true, args:['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(done => server?.close(done)); });

async function fixture(options, callback) {
  const context = await browser.newContext();
  const calls = [], held = [], errors = [];
  await context.addInitScript(options => {
    window.dataLayer = [['previous','kept']];
    window.testIdle = [];
    window.requestIdleCallback = options.noIdle ? undefined : callback => {
      const entry = { callback, id:crypto.randomUUID() };
      window.testIdle.push(entry); return entry.id;
    };
    window.cancelIdleCallback = id => { window.testIdle = window.testIdle.filter(entry => entry.id !== id); };
    window.runIdle = () => {
      const entry = window.testIdle.shift();
      if (!entry) throw new Error('No idle task is waiting');
      entry.callback({ didTimeout:false, timeRemaining:() => 50 });
    };
    if (options.noFrames) window.requestAnimationFrame = () => 0;
    if (options.privateSession) sessionStorage.setItem('ilyas.account.active', '1');
    if (options.deniedStorage) Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage denied'); } });
  }, options);
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (url === origin + '/never-image') { held.push(route); return; }
    const google = url.startsWith('https://www.googletagmanager.com/gtag/js?');
    const clarity = url.startsWith('https://www.clarity.ms/tag/');
    if (google || clarity) {
      calls.push({ provider:google ? 'google' : 'clarity', url });
      if (google && options.hungGoogle) { held.push(route); return; }
      if (google && options.blockedGoogle) return route.abort();
      const queue = google ? 'window.dataLayer' : '(window.clarity.q||[])';
      return route.fulfill({ contentType:'text/javascript', body:'window.testProviders??=[];window.testProviders.push({provider:' + JSON.stringify(google ? 'google' : 'clarity') +
        ',at:performance.now(),queue:' + queue + '.map(entry=>Array.from(entry))});' });
    }
    if (url.startsWith(origin)) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  try {
    const query = options.editor ? '?editor' : options.hangingImage ? '?hanging-image' : '';
    await page.goto(origin + '/' + query, { waitUntil:'domcontentloaded' });
    await callback(page, calls);
    assert.deepEqual(errors, [], 'No tracking startup exceptions');
  } finally {
    for (const route of held) await route.abort().catch(() => {});
    await context.close();
  }
}
async function runIdle(page) {
  await page.waitForFunction(() => window.testIdle.length > 0);
  await page.evaluate(() => window.runIdle());
}
async function googleLoaded(page) { await page.waitForFunction(() => window.testProviders?.some(entry => entry.provider === 'google'), null, { polling:25 }); }
async function clarityLoaded(page) { await page.waitForFunction(() => window.testProviders?.some(entry => entry.provider === 'clarity'), null, { polling:25 }); }

test('early queues survive; low-priority vendors yield to rendering and start in separate tasks', async () => {
  await fixture({}, async (page, calls) => {
    assert.deepEqual(calls, []);
    assert.equal(await page.evaluate(() => dataLayer[0][0]), 'previous');
    assert.equal(await page.evaluate(() => dataLayer.filter(entry => entry[0] === 'config').length), 1);
    assert.equal(await page.evaluate(() => clarity.q[0][0]), 'set');
    await runIdle(page); await googleLoaded(page);
    assert.deepEqual(calls.map(call => call.provider), ['google']);
    assert.equal(new URL(calls[0].url).searchParams.get('id'), measurement);
    const received = await page.evaluate(() => testProviders[0]);
    assert.equal(received.queue.filter(entry => entry[0] === 'config').length, 1);
    assert.equal(received.queue.find(entry => entry[0] === 'config')[1], measurement);
    assert.ok(received.queue.some(entry => entry[0] === 'event' && entry[1] === 'before-library'));
    assert.ok(received.at >= await page.evaluate(() => firstFrameAt));
    await clarityLoaded(page);
    assert.equal(calls[1].url, 'https://www.clarity.ms/tag/' + clarityProject);
    assert.deepEqual(await page.locator('script[data-analytics-provider]').evaluateAll(scripts => scripts.map(script => script.fetchPriority)), ['low','low']);
    assert.ok((await page.evaluate(() => testProviders[1].queue)).some(entry => entry[0] === 'set'));
    await page.evaluate(async () => {
      const original = document.querySelector('script[src="/assets/js/analytics.js"]');
      const clone = document.createElement('script');
      for (const attribute of original.attributes) clone.setAttribute(attribute.name, attribute.value);
      await new Promise(resolve => { clone.onload = resolve; document.head.append(clone); });
    });
    assert.equal(calls.length, 2, 'A repeated loader does not duplicate vendor initialization');
  });
});

for (const options of [{ privateSession:true }, { deniedStorage:true }]) test('Clarity stays disabled for ' + (options.privateSession ? 'signed-in sessions' : 'unavailable storage'), async () => {
  await fixture(options, async (page, calls) => {
    assert.equal(await page.evaluate(() => typeof window.clarity), 'undefined');
    await runIdle(page); await googleLoaded(page);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.deepEqual(calls.map(call => call.provider), ['google']);
  });
});

test('a session restored during startup prevents a queued Clarity request', async () => {
  await fixture({}, async (page, calls) => {
    await runIdle(page); await googleLoaded(page);
    await page.evaluate(() => localStorage.setItem('ilyas.account.active', '1'));
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.deepEqual(calls.map(call => call.provider), ['google']);
  });
});

test('tracking is absent on editor pages and remains guarded in the real layout', async () => {
  const editorTemplate = template.replace(/\{% unless page\.editor %\}[\s\S]*?\{% endunless %\}/g, '');
  assert.doesNotMatch(editorTemplate, /analytics\.js|window\.dataLayer|gtag\(|window, "clarity"/);
  await fixture({ editor:true }, async (page, calls) => {
    assert.equal(await page.locator('script[data-measurement-id]').count(), 0);
    assert.equal(await page.evaluate(() => typeof window.gtag), 'undefined');
    assert.equal(await page.evaluate(() => typeof window.clarity), 'undefined');
    assert.deepEqual(calls, []);
  });
});

test('finite fallback works when frames or idle callbacks pause, without waiting for an image', async () => {
  await fixture({ noFrames:true, hangingImage:true }, async (page, calls) => {
    await googleLoaded(page); await clarityLoaded(page);
    assert.equal(await page.evaluate(() => document.readyState), 'interactive');
    assert.deepEqual(calls.map(call => call.provider), ['google','clarity']);
  });
});

test('legacy browsers without an idle API still initialize both queues', async () => {
  await fixture({ noIdle:true }, async (page, calls) => {
    await googleLoaded(page); await clarityLoaded(page);
    assert.deepEqual(calls.map(call => call.provider), ['google','clarity']);
  });
});

for (const options of [{ blockedGoogle:true }, { hungGoogle:true }]) test('Clarity starts even if Google ' + (options.blockedGoogle ? 'fails' : 'never finishes'), async () => {
  await fixture(options, async (page, calls) => {
    await runIdle(page); await clarityLoaded(page);
    assert.deepEqual(calls.map(call => call.provider), ['google','clarity']);
  });
});

test('fast navigation flushes pending requests once and keeps back/forward restore duplicate-free', async () => {
  await fixture({}, async (page, calls) => {
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted:true })));
    await googleLoaded(page); await clarityLoaded(page);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted:true })));
    assert.deepEqual(calls.map(call => call.provider), ['google','clarity']);
  });
});
