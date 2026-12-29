// Real source modules with local authentication fixtures; no external requests.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(moduleName.startsWith('/') ? pathToFileURL(moduleName).href : moduleName);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const icon = 'M3 3h18v18H3zM7 8h10M7 12h10';
const ownerHash = createHash('sha256').update('reviewer/fixture-owner').digest('hex');
let server, browser, origin;
async function capture(page, name) {
  if (!process.env.SETTINGS_NAV_SCREENSHOT_DIR) return;
  await mkdir(process.env.SETTINGS_NAV_SCREENSHOT_DIR,{recursive:true});
  await page.evaluate(()=>Promise.allSettled(document.getAnimations()
    .filter(animation=>Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation=>animation.finished)));
  await page.screenshot({path:resolve(process.env.SETTINGS_NAV_SCREENSHOT_DIR,name),fullPage:false});
}
const styles = `<style>
  :root{--ink:#17332d;--teal:#155d55;--muted:#586d66;--line:#d9e5df;--sans:Arial,sans-serif;--serif:Georgia,serif}
  *{box-sizing:border-box}body{margin:0;color:var(--ink);background:#f6faf7;font:16px Arial,sans-serif}
  main{max-width:1250px;margin:20px auto;padding:16px}button,input,textarea,select{font:inherit}
  button,a,input,textarea,select{min-height:36px}.btn{padding:9px 12px;border:1px solid #b9cac2;border-radius:6px;background:white}
  input,textarea{width:100%;padding:9px;border:1px solid #a8bdb2;border-radius:5px}label{display:block}
  input[type=checkbox]{width:auto;min-height:0}p{line-height:1.5}h1,h2,h3{overflow-wrap:anywhere}
  [hidden]{display:none!important}#outside{margin:12px}
  #simple-main{min-width:0}#simple-main section{min-height:800px}
</style>
<link rel="stylesheet" href="/assets/css/administration.css">
<link rel="stylesheet" href="/assets/css/author-profile-editor.css">
<link rel="stylesheet" href="/assets/css/settings-navigation.css">`;
const envelope = body => '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + styles + '<body>' + body + '</body></html>';
const simpleFixture = envelope(`
  <button id="outside">Outside control</button><div id="pre-inert" inert>Already inert</div>
  <main id="simple-shell"><aside id="nav-host"></aside><div id="simple-main">
  <section id="section-basics"><h2 tabindex="-1">Profile basics</h2><label>Saved name<input id="entered-name" value="Original name"></label></section>
  <section id="section-background" hidden><h2 tabindex="-1">Background</h2></section>
  <section id="section-work" hidden><h2 tabindex="-1">Work</h2></section>
  </div></main><script type="module">
  import { createSettingsNavigation } from '/assets/js/settings-navigation.js';
  if(new URLSearchParams(location.search).has('publication-header')){
    const header=document.createElement('header');header.id='fixture-publication-header';header.textContent='Publication navigation';
    Object.assign(header.style,{position:'sticky',top:'0',height:'84px',zIndex:'50',background:'#fff',borderBottom:'1px solid #ddd',padding:'24px'});
    document.body.prepend(header);document.documentElement.style.setProperty('--pub-height','84px');
    document.querySelector('#outside').hidden=true;document.querySelector('#pre-inert').hidden=true;
    document.querySelector('#simple-shell').style.marginTop='34px';
  }
  const entries=[['basics','Profile basics'],['background','Background'],['work','Work']].map(([id,label])=>({id,label,icon:${JSON.stringify(icon)},group:'Your profile'}));
  window.settingsNav=createSettingsNavigation({host:document.querySelector('#nav-host'),shell:document.querySelector('#simple-shell'),
    title:'Fixture settings',storageKey:'fixture-settings-navigation',items:entries,activeId:'basics',onSelect(id){
      for(const section of document.querySelectorAll('#simple-main section'))section.hidden=section.id!=='section-'+id;
      window.settingsNav.setActive(id);document.querySelector('#section-'+id+' h2').focus();
    }});window.fixtureReady=true;
  </script>`);
const profileFixture = envelope(`<button id="outside">Outside control</button><main class="desk" id="profile-host"></main>
  <script type="module">import { createAuthorProfileEditor } from '/assets/js/author-profile-editor.js';
  window.profileEditor=createAuthorProfileEditor({data:{name:'Sara Khan',headline:'Writer',bio:'Notes from the coast'},autosave:false,requirePhoto:false,photoEditable:false});
  document.querySelector('#profile-host').append(window.profileEditor.form);window.fixtureReady=true;</script>`);
const sessionFixture = `export function mountAccount(hooks){
  const owner=new URLSearchParams(location.search).get('role')!=='editor';
  const desk={user:{id:owner?'fixture-owner':'fixture-editor',owner,admin:true},unified:true,
    config:{reviewerHash:${JSON.stringify(ownerHash)},projectId:'fixture'},publisherStatus:{ready:true},
    store:{where(){},orderBy(){},limit(){}},async items(){return []},async supports(){return true}};
  window.fixtureHooks=hooks;window.fixtureDesk=desk;
  window.fixtureSignOut=async()=>{if(await hooks.beforeSignOut?.()!==false){hooks.clear();return true}return false};
  Promise.resolve().then(()=>hooks.ready(desk,{admin:true,owner})).then(()=>window.fixtureReady=true).catch(error=>{window.fixtureFailure=error.stack});
}`;
const accessFixture = `
  export async function read(desk,collection,id){if(id==='publisher')return {ready:true};if(id==='settings')return {applications:true,articles:true};return null}
  export async function rows(desk,collection){
    if(collection==='deskAccounts')return [{id:'fixture-writer',name:'Sara Khan',email:'sara@example.org',role:'member',blocked:false}];
    if(collection==='deskProfiles')return [{id:'fixture-writer',handle:'sara',sha:'a'.repeat(40),data:{name:'Sara Khan',headline:'Writer',bio:'Field notes'}}];return [];
  }
  export async function enqueue(){window.fixtureQueued=true}export async function saveSettings(){}
  export async function changeAccess(){}export async function register(){}export async function publisherReady(){}
  export function configFromPage(){return {}}
  export async function decide(){}export function queueMail(){}export async function withMail(desk,callback){return callback(false)}
`;

before(async () => {
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      let body, type = 'text/html';
      if (url.pathname === '/__settings-fixture__/') body = simpleFixture;
      else if (url.pathname === '/__profile-fixture__/') body = profileFixture;
      else if (url.pathname === '/__admin-fixture__/') {
        const source = await readFile(resolve(root, 'admin.html'), 'utf8');
        body = envelope(source.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\{%[\s\S]*?%\}/g, '').replace(/\{\{[\s\S]*?\}\}/g, '') +
          '<script id="article-taxonomy" type="application/json">{"domains":["Research"]}</script><script type="module" src="/assets/js/administration.js"></script>');
      } else if (url.pathname === '/assets/js/account-session.js') { body = sessionFixture; type = 'text/javascript'; }
      else if (url.pathname === '/assets/js/desk-access.js') { body = accessFixture; type = 'text/javascript'; }
      else {
        const path = resolve(root, '.' + url.pathname);
        if (!path.startsWith(root + sep)) throw new Error('Invalid fixture path');
        body = await readFile(path);
        type = { '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml' }[extname(path)] || 'text/plain';
      }
      response.writeHead(200, { 'Content-Type':type, 'Cache-Control':'no-store' }); response.end(body);
    } catch { response.writeHead(404); response.end('Fixture asset missing'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined, headless:true, args:['--no-sandbox','--disable-dev-shm-usage'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });

async function fixture(width, path, callback, height=900) {
  const context = await browser.newContext({ viewport:{width,height}, reducedMotion:'reduce' });
  const errors = [];
  await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  const page = await context.newPage(); page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(origin + path);
    try { await page.waitForFunction(() => window.fixtureReady || window.fixtureFailure); }
    catch (error) { throw new Error('Fixture initialization failed: ' + (errors.join('; ') || error.message)); }
    assert.equal(await page.evaluate(() => window.fixtureFailure),undefined);
    await callback(page, context);
    assert.deepEqual(errors,[], 'No browser exceptions');
  } finally { await context.close(); }
}
const drawer = page => page.locator('.settings-drawer');
const mobileToggle = page => page.locator('.settings-mobile-toggle');
const desktopToggle = page => page.locator('.settings-desktop-toggle');
const item = (page, id) => page.locator('[data-settings-id=' + JSON.stringify(id) + ']');
async function waitClosed(page) { await page.waitForFunction(() => !document.querySelector('.settings-drawer')?.open); }
async function assertUnlocked(page) {
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).overflow),'hidden');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).overflow),'hidden');
}

for (const width of [320,390,768]) test('mobile settings drawer at ' + width + 'px traps focus, closes safely and preserves entries', async () => {
  await fixture(width,'/__settings-fixture__/',async page => {
    await page.locator('#entered-name').fill('Still here after switching');
    await page.evaluate(() => document.body.style.overflow='auto');
    await page.evaluate(() => scrollTo(0,50));
    const initialScroll = await page.evaluate(() => scrollY);
    await mobileToggle(page).click();
    assert.equal(await drawer(page).evaluate(element => element.open),true);
    assert.equal(await drawer(page).evaluate(element => getComputedStyle(element).animationName),'none','Reduced motion disables drawer animation');
    assert.equal(await drawer(page).evaluate(element => getComputedStyle(element,'::backdrop').animationName),'none','Reduced motion disables backdrop animation');
    assert.equal(await mobileToggle(page).getAttribute('aria-expanded'),'true');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflow==='hidden' || getComputedStyle(document.documentElement).overflow==='hidden'),true);
    assert.equal(await page.evaluate(() => document.querySelector('.settings-drawer').contains(document.activeElement)),true);
    await page.locator('#outside').evaluate(element => element.focus());
    assert.notEqual(await page.evaluate(() => document.activeElement.id),'outside');
    const focusables = drawer(page).locator('button:not([disabled]),a[href],input:not([disabled]),[tabindex="0"]');
    await focusables.last().focus(); await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.querySelector('.settings-drawer').contains(document.activeElement)),true);
    await focusables.first().focus(); await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.querySelector('.settings-drawer').contains(document.activeElement)),true);
    await page.keyboard.press('Escape'); await waitClosed(page);
    assert.equal(await mobileToggle(page).evaluate(element => element===document.activeElement),true);
    await assertUnlocked(page);
    assert.equal(await page.locator('#pre-inert').getAttribute('inert'),'');
    assert.equal(await page.evaluate(() => document.body.style.overflow),'auto');
    assert.equal(await page.evaluate(() => scrollY),initialScroll,'Closing restores the original scroll position');
    await mobileToggle(page).click();
    await page.mouse.click(width-3,880); await waitClosed(page);
    assert.equal(await mobileToggle(page).evaluate(element => element===document.activeElement),true);
    await mobileToggle(page).click(); await item(page,'background').click(); await waitClosed(page);
    assert.equal(await page.locator('#section-background h2').evaluate(element => element===document.activeElement),true);
    await assertUnlocked(page);
    await mobileToggle(page).click(); await item(page,'basics').click();
    assert.equal(await page.locator('#entered-name').inputValue(),'Still here after switching');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth),true);
  });
});

for (const width of [1024,1440]) test('desktop settings rail at ' + width + 'px collapses, labels controls and persists preference', async () => {
  await fixture(width,'/__settings-fixture__/',async page => {
    assert.equal(await desktopToggle(page).isVisible(),true);
    assert.equal(await mobileToggle(page).isVisible(),false);
    const expanded = (await page.locator('#nav-host').boundingBox()).width;
    await desktopToggle(page).click();
    await page.waitForFunction(() => document.querySelector('#simple-shell').classList.contains('is-settings-collapsed'));
    const collapsed = (await page.locator('#nav-host').boundingBox()).width;
    assert.ok(collapsed < expanded, 'Collapsing returns horizontal space');
    assert.equal(await desktopToggle(page).getAttribute('aria-expanded'),'false');
    assert.equal(await page.evaluate(() => localStorage.getItem('fixture-settings-navigation')),'collapsed');
    assert.equal(await item(page,'background').getAttribute('aria-label'),'Background');
    assert.equal(await item(page,'background').getAttribute('title'),'Background');
    await page.keyboard.press('Tab'); await item(page,'background').focus();
    assert.equal(await item(page,'background').locator('.settings-nav-tooltip').isVisible(),true);
    await page.reload(); await page.waitForFunction(() => window.fixtureReady);
    assert.equal(await desktopToggle(page).getAttribute('aria-expanded'),'false');
    await desktopToggle(page).click();
    assert.equal(await page.evaluate(() => localStorage.getItem('fixture-settings-navigation')),'expanded');
  });
});

test('viewport changes and disposal close the drawer, restore inert state and retain desktop preference', async () => {
  await fixture(1440,'/__settings-fixture__/',async page => {
    await desktopToggle(page).click();
    await page.setViewportSize({width:390,height:900}); await mobileToggle(page).waitFor({state:'visible'});
    await mobileToggle(page).click();
    await page.setViewportSize({width:1440,height:900}); await waitClosed(page); await assertUnlocked(page);
    assert.equal(await desktopToggle(page).getAttribute('aria-expanded'),'false');
    await page.setViewportSize({width:390,height:900}); await mobileToggle(page).waitFor({state:'visible'});
    await mobileToggle(page).click();
    await drawer(page).evaluate(element => element.close());
    await page.waitForFunction(() => !window.settingsNav.isOpen);
    await assertUnlocked(page);
    await mobileToggle(page).click();
    await page.evaluate(() => window.settingsNav.dispose());
    assert.equal(await drawer(page).count(),0); await assertUnlocked(page);
    assert.equal(await page.locator('#outside').evaluate(element => element.inert),false);
    assert.equal(await page.locator('#pre-inert').evaluate(element => element.inert),true);
    await page.setViewportSize({width:1440,height:900});
    assert.equal(await page.evaluate(() => localStorage.getItem('fixture-settings-navigation')),'collapsed');
  });
});

for (const width of [320,390,768,1024,1440]) test('real profile section navigation at ' + width + 'px preserves the same form and focuses its heading', async () => {
  await fixture(width,'/__profile-fixture__/',async page => {
    await page.locator('input[name=name]').fill('A retained author name');
    await page.locator('input[name=name]').evaluate(element => element.dataset.retained='yes');
    if(width<1024) await mobileToggle(page).click();
    await page.getByRole('button',{name:'Background',exact:true}).click();
    if(width<1024) await waitClosed(page);
    assert.equal(await page.locator('#author-profile-background h3').evaluate(element => element===document.activeElement),true);
    if(width<1024) await mobileToggle(page).click();
    await page.getByRole('button',{name:'The basics',exact:true}).click();
    assert.equal(await page.locator('input[name=name]').inputValue(),'A retained author name');
    assert.equal(await page.locator('input[name=name]').getAttribute('data-retained'),'yes');
    assert.equal(await drawer(page).count(),1);
    await page.evaluate(() => window.profileEditor.dispose());
    assert.equal(await drawer(page).count(),0); await assertUnlocked(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth),true);
  });
});

for(const width of [320,1440]) test('profile Next after a long section at '+width+'px brings the next heading into view',async()=>{
  await fixture(width,'/__profile-fixture__/',async page=>{
    if(width<1024)await mobileToggle(page).click();
    await page.getByRole('button',{name:'About you',exact:true}).click();
    await page.locator('#author-profile-about details').first().evaluate(element=>element.open=true);
    await page.locator('textarea[name="identity.writingApproach"]').fill('Retain the long section draft');
    await page.locator('.author-profile-footer').getByRole('button',{name:'Next',exact:true}).click();
    const heading=page.locator('#author-profile-background h3');
    assert.equal(await heading.evaluate(element=>element===document.activeElement),true);
    const bounds=await heading.boundingBox();
    assert.ok(bounds.y>=0&&bounds.y+bounds.height<=900,'The new section heading is on screen');
    if(width<1024)await mobileToggle(page).click();
    await page.getByRole('button',{name:'About you',exact:true}).click();
    assert.equal(await page.locator('textarea[name="identity.writingApproach"]').inputValue(),'Retain the long section draft');
  });
});

for (const role of ['owner','editor']) test('actual ' + role + ' dashboard embeds profile sections in one shared drawer and cleans up on sign-out', async () => {
  await fixture(390,'/__admin-fixture__/?role='+role+'#authors',async page => {
    await page.getByRole('button',{name:'Edit',exact:true}).waitFor();
    assert.equal(await drawer(page).count(),1);
    await mobileToggle(page).click();
    if(role==='owner') await capture(page,'mobile-drawer.png');
    const labels = await drawer(page).locator('.settings-nav-item').allTextContents();
    assert.equal(labels.some(label=>label.includes('Administrators')),role==='owner');
    assert.equal(labels.some(label=>label.includes('Preview portfolio')),role==='owner');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Edit',exact:true}).click();
    await page.locator('.author-profile-editor').waitFor();
    assert.equal(await drawer(page).count(),1,'Embedded editor reuses the dashboard controller');
    assert.equal(await mobileToggle(page).count(),1,'No second nested mobile trigger');
    await page.locator('input[name=name]').fill('Retained admin edit');
    await mobileToggle(page).click();
    await page.getByRole('button',{name:'Background',exact:true}).click();
    await waitClosed(page);
    assert.equal(await page.locator('#author-profile-background h3').evaluate(element=>element===document.activeElement),true);
    await mobileToggle(page).click(); await page.getByRole('button',{name:'The basics',exact:true}).click();
    assert.equal(await page.locator('input[name=name]').inputValue(),'Retained admin edit');
    page.once('dialog',dialog=>dialog.dismiss());
    await mobileToggle(page).click(); await page.getByRole('button',{name:'Back to Authors',exact:true}).click();
    assert.equal(await page.locator('input[name=name]').inputValue(),'Retained admin edit','Cancelled return preserves dirty fields');
    page.once('dialog',dialog=>dialog.accept());
    await mobileToggle(page).click(); await page.getByRole('button',{name:'Back to Authors',exact:true}).click();
    await page.getByRole('button',{name:'Edit',exact:true}).waitFor();
    assert.equal(await drawer(page).count(),1);
    await mobileToggle(page).click();
    const restoredLabels = await drawer(page).locator('.settings-nav-item').allTextContents();
    assert.equal(restoredLabels.some(label=>label.includes('Administrators')),role==='owner');
    assert.equal(restoredLabels.some(label=>label.includes('Preview portfolio')),role==='owner');
    assert.equal(restoredLabels.some(label=>label.includes('The basics')),false);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Edit',exact:true}).click();
    await page.locator('input[name=name]').fill('Confirm sign-out with dirty edit');
    page.once('dialog',dialog=>dialog.accept());
    await mobileToggle(page).click();
    assert.equal(await page.evaluate(()=>window.fixtureSignOut()),true);
    assert.equal(await drawer(page).count(),0); await assertUnlocked(page);
    assert.equal(await page.locator('#dashboard').isVisible(),false);
  });
});

test('the final owner section stays reachable in a short desktop sidebar and collapsed tooltips escape its scroller', async () => {
  await fixture(1440,'/__admin-fixture__/?role=owner#authors',async page => {
    await page.getByRole('button',{name:'Edit',exact:true}).waitFor();
    await capture(page,'desktop-expanded.png');
    await desktopToggle(page).click();
    await capture(page,'desktop-collapsed.png');
    await page.setViewportSize({width:1440,height:480});
    await page.keyboard.press('Tab');
    const last = page.locator('.settings-nav-item').last();
    await last.focus();
    await last.scrollIntoViewIfNeeded();
    assert.equal(await last.getAttribute('aria-label'),'Settings');
    const bounds = await last.boundingBox();
    assert.ok(bounds.y>=0 && bounds.y+bounds.height<=480,'The final section can scroll fully into view');
    const host = await page.locator('.settings-nav-host').boundingBox();
    assert.ok(await page.locator('.settings-nav-host').evaluate(element=>element.scrollTop)>0,'Desktop navigation scrolls independently');
    const tooltip = last.locator('.settings-nav-tooltip');
    await tooltip.waitFor({state:'visible'});
    const tip = await tooltip.boundingBox();
    assert.ok(tip.x>=host.x+host.width,'Collapsed labels escape the scroll clipping region');
    assert.ok(tip.x>=0 && tip.y>=0 && tip.x+tip.width<=1440 && tip.y+tip.height<=480,'Tooltip remains inside the viewport');
    await last.click();
    await page.waitForFunction(()=>document.querySelector('#heading').textContent==='Settings');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  });
});

test('a queued native close event cannot close a newly reopened mobile drawer', async () => {
  await fixture(390,'/__settings-fixture__/',async page => {
    await mobileToggle(page).click();
    await page.evaluate(()=>{window.settingsNav.close({restoreFocus:false});window.settingsNav.open();});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>window.settingsNav.isOpen),true);
    assert.equal(await drawer(page).evaluate(element=>element.open),true);
    assert.equal(await mobileToggle(page).getAttribute('aria-expanded'),'true');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflow),'hidden');
    await page.keyboard.press('Escape'); await waitClosed(page); await assertUnlocked(page);
  });
});

test('long menus reveal the active item inside each scroller without changing the page position',async()=>{
  await fixture(1440,'/__settings-fixture__/',async page=>{
    await page.setViewportSize({width:1440,height:480});
    const scrollBefore=await page.evaluate(()=>{
      document.querySelector('#simple-main section').style.minHeight='1800px';
      scrollTo(0,300);
      window.settingsNav.setItems(Array.from({length:25},(_,index)=>({id:'row-'+index,label:'Section '+index})), 'row-24');
      return scrollY;
    });
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>scrollY),scrollBefore,'Revealing the selected sidebar item does not scroll the document');
    let bounds=await item(page,'row-24').boundingBox();
    assert.ok(bounds.y>=0&&bounds.y+bounds.height<=480,'The current desktop item is visible after replacing the menu');
    await page.setViewportSize({width:390,height:480});
    await mobileToggle(page).click();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const header=await page.locator('.settings-drawer-header').boundingBox();
    bounds=await item(page,'row-24').boundingBox();
    assert.ok(bounds.y>=header.y+header.height&&bounds.y+bounds.height<=480,'The current mobile item is visible below the sticky drawer header');
    await page.keyboard.press('Escape'); await waitClosed(page); await assertUnlocked(page);
  });
});

test('sidebar height accounts for publication header and initial shell offset before and after page scrolling',async()=>{
  await fixture(1440,'/__settings-fixture__/?publication-header',async page=>{
    await page.evaluate(()=>{
      document.querySelector('#simple-main section').style.minHeight='2000px';
      window.settingsNav.setItems(Array.from({length:25},(_,index)=>({id:'row-'+index,label:'Section '+index})), 'row-24');
    });
    async function assertFits(expectedScroll){
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const header=await page.locator('#fixture-publication-header').boundingBox();
      const host=await page.locator('.settings-nav-host').boundingBox();
      const active=await item(page,'row-24').boundingBox();
      assert.ok(host.y>=header.y+header.height+19,'The sidebar stays below the sticky publication header');
      assert.ok(host.y+host.height<=710,'The sidebar fits within the viewport at its actual top offset');
      assert.ok(active.y>=host.y&&active.y+active.height<=710,'The last active item is visible at the initial shell offset');
      assert.equal(await page.evaluate(()=>scrollY),expectedScroll,'Fitting the sidebar does not move the page');
    }
    await assertFits(0);
    await page.evaluate(()=>scrollTo(0,400));
    await assertFits(400);
  },710);
});
