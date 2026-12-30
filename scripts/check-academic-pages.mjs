// Verify a Jekyll build without contacting external services.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { serveBuiltSite, browserModule } from './build-cv.mjs';

const site = resolve(process.argv[2] || '_site');
const server = await serveBuiltSite(site);
const {chromium} = await browserModule();
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || undefined});
const errors = [];
const screenshots = process.env.ACADEMIC_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, {recursive:true});
try {
  const page = await browser.newPage({reducedMotion:'reduce', colorScheme:'light'});
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === server.origin ? route.continue() : route.abort());
  for (const width of [320,768,1280]) {
    await page.setViewportSize({width,height:900});
    for (const path of ['/cv/','/training/','/skills/','/education/','/experience/','/about/']) {
      const response = await page.goto(server.origin + path);
      assert.equal(response.status(), 200, path);
      assert.equal(await page.locator('h1').count(), 1, path);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, path + ' overflows at ' + width);
      if (screenshots && ['/cv/','/training/'].includes(path))
        await page.screenshot({path:resolve(screenshots,path.slice(1,-1)+'-'+width+'.png'),fullPage:true});
    }
  }
  await page.goto(server.origin + '/training/');
  const groups = page.locator('details.learning-method-group');
  assert.equal(await groups.count(),4);
  assert.equal(await groups.locator('a').count(),19);
  assert.equal(await groups.locator('a:visible').count(),0);
  const summary = groups.first().locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.equal(await groups.first().evaluate(element => element.open),true);
  assert.equal(await groups.first().locator('a:visible').count(),4);
  assert.ok(await summary.evaluate(element => element.getBoundingClientRect().height >= 44));
  await page.keyboard.press('Space');
  assert.equal(await groups.first().evaluate(element => element.open),false);
  const paths = await groups.locator('a').evaluateAll(elements => elements.map(element => new URL(element.href).pathname));
  assert.equal(new Set(paths).size,19);
  for (const path of paths) {
    const response = await page.request.get(server.origin + path);
    assert.equal(response.status(),200,path);
    assert.equal((await response.body()).subarray(0,5).toString(),'%PDF-',path);
  }
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.learning-certificates-print a:visible').count(),19);
  assert.equal(await page.locator('.learning-method-grid').isVisible(),false);
  if (screenshots) await page.pdf({path:resolve(screenshots,'training-print.pdf'),printBackground:true,preferCSSPageSize:true,tagged:true});
  await page.emulateMedia({media:'screen'});
  assert.equal(await page.locator('.learning-certificates-print').isVisible(),false);
  assert.equal(await groups.first().evaluate(element => element.open),false);
  await page.goto(server.origin + '/cv/');
  const download = page.getByRole('link',{name:'Download CV',exact:false});
  assert.equal(await download.getAttribute('download'),'');
  const pdf = await page.request.get(new URL(await download.getAttribute('href'),server.origin).href);
  assert.equal(pdf.status(),200);
  assert.equal((await pdf.body()).subarray(0,5).toString(),'%PDF-');
  // All in-page cross-links refer to real sections, including named work roles.
  for (const [path,id] of [['/experience/','skillroid'],['/experience/','teaching'],['/experience/','records'],['/training/','teacher-training'],['/training/','session-certificates']]) {
    await page.goto(server.origin + path + '#' + id);
    assert.equal(await page.locator('[id="'+id+'"]').count(),1);
  }
  assert.deepEqual(errors,[]);
  console.log('Academic pages passed: mobile/desktop layout, keyboard disclosures, 19 certificate PDFs, expanded print record, CV download and evidence links.');
} finally {
  await browser.close();
  await server.close();
}
