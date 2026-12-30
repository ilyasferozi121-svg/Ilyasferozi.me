// After a Jekyll build: node scripts/build-cv.mjs <built-site> [output.pdf]
// Set PLAYWRIGHT_MODULE and CHROMIUM_PATH when using an existing browser install.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repository = fileURLToPath(new URL('..', import.meta.url));
export async function serveBuiltSite(directory) {
  const root = resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      let file = resolve(root, '.' + pathname);
      if (file !== root && !file.startsWith(root + sep)) { response.writeHead(403).end(); return; }
      if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
      const types = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml',
        '.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.pdf':'application/pdf'};
      response.setHeader('content-type', types[extname(file)] || 'application/octet-stream');
      response.end(await readFile(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return {origin:'http://127.0.0.1:' + server.address().port,
    close:() => new Promise(done => server.close(done))};
}

export async function browserModule() {
  const name = process.env.PLAYWRIGHT_MODULE || 'playwright';
  return import(name.startsWith('/') ? pathToFileURL(name).href : name);
}

async function buildCv() {
  const site = resolve(process.argv[2] || '_site');
  const output = resolve(process.argv[3] || resolve(repository, 'assets/mohammad-ilyas-cv.pdf'));
  await stat(resolve(site, 'cv/index.html'));
  const server = await serveBuiltSite(site);
  const {chromium} = await browserModule();
  let browser;
  try {
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || undefined});
    const page = await browser.newPage({colorScheme:'light'});
    await page.route('**/*', route => new URL(route.request().url()).origin === server.origin ? route.continue() : route.abort());
    await page.goto(server.origin + '/cv/');
    await page.emulateMedia({media:'print'});
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('.cv-section').count(), 6);
    assert.equal(await page.locator('.cv-header h1').textContent(), 'Mohammad Ilyas');
    const pdf = await page.pdf({printBackground:true, preferCSSPageSize:true, tagged:true, outline:true});
    assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
    await mkdir(dirname(output), {recursive:true});
    await writeFile(output, pdf);
    console.log('CV PDF generated from /cv/: ' + output);
  } finally {
    await browser?.close();
    await server.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildCv();
}
