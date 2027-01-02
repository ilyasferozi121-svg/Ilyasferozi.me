// Universal avatar menu checks against real markup and controller modules.
// Install Playwright or set PLAYWRIGHT_MODULE and CHROMIUM_PATH. Optional
// SETTINGS_NAV_SCREENSHOT_DIR writes local fixture screenshots.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(moduleName.startsWith('/') ? pathToFileURL(moduleName).href : moduleName);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const preference = 'ilyas.account.menu.collapsed';
let server, browser, origin;
async function capture(page, name) {
  if (!process.env.SETTINGS_NAV_SCREENSHOT_DIR) return;
  await mkdir(process.env.SETTINGS_NAV_SCREENSHOT_DIR,{recursive:true});
  await page.evaluate(()=>Promise.allSettled(document.getAnimations()
    .filter(animation=>Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation=>animation.finished)));
  // Chromium's native tap highlight is not exposed through getAnimations().
  if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))await page.waitForTimeout(200);
  await page.screenshot({path:resolve(process.env.SETTINGS_NAV_SCREENSHOT_DIR,name),fullPage:false});
}
async function fixtureHtml() {
  const markup=(await readFile(resolve(root,'_includes/account-nav.html'),'utf8'))
    .replace(/\{\{\s*'([^']+)'\s*\|\s*relative_url\s*\}\}/g,'$1');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>:root{--pub-height:84px;--ink:#17332d;--teal:#155d55;--muted:#586d66;--line:#d9e5df;--sans:Arial,sans-serif;--serif:Georgia,serif;--white:#fff}
  *{box-sizing:border-box}body{margin:0;color:var(--ink);background:#f6faf7;font:16px Arial,sans-serif}
  .fixture-header{height:84px;position:sticky;top:0;background:white;border-bottom:1px solid #ddd;z-index:50;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px}
  main{max-width:1180px;margin:34px auto;padding:16px}button,input,textarea{font:inherit}button{min-height:36px;cursor:pointer}
  input{width:100%;padding:10px;border:1px solid #a8bdb2;border-radius:5px}.fixture-main section{min-height:1400px}[hidden]{display:none!important}
  </style><link rel="stylesheet" href="/assets/css/account.css">
  <body><header class="fixture-header"><strong>Perspectives</strong>${markup}</header>
  <main class="fixture-main"><button id="outside">Outside control</button><div id="pre-inert" inert>Already inert</div>
  <section id="section-basics"><h2 tabindex="-1">Profile basics</h2><label>Public name<input id="entered-name" value="Sara Khan"></label></section>
  <section id="section-background" hidden><h2 tabindex="-1">Background</h2></section>
  <section id="section-work" hidden><h2 tabindex="-1">Work</h2></section></main>
  <script type="module">
  import { createAccountNavigation } from '/assets/js/settings-navigation.js';
  import { accountFor } from '/assets/js/account-model.js';
  try{
    const role=new URLSearchParams(location.search).get('role')||'owner';
    const owner=role==='owner',admin=owner||role==='editor',author=role==='author'||role==='editor';
    const account=accountFor({user:{owner,admin,login:'Fixture account'},unified:!new URLSearchParams(location.search).has('setup'),
      approvedProfile:author?{handle:'sara',data:{name:'Sara Khan'}}:null},'https://ilyasferozi.me/');
    const toggle=document.querySelector('.account-toggle'),panel=document.querySelector('#account-panel');
    toggle.hidden=false;document.querySelector('.account-enter').hidden=true;
    const renderAvatar=(container,account)=>container.textContent=account.name.split(' ').filter(Boolean).map(word=>word[0]).slice(0,2).join('');
    renderAvatar(toggle.querySelector('.account-avatar'),account);
    toggle.setAttribute('aria-label','Account menu for '+account.name);
    window.accountNavigation=createAccountNavigation({toggle,panel,account,avatar:renderAvatar});
    window.setContext=()=>{
      const items=[['basics','Profile basics'],['background','Background'],['work','Work']].map(([id,label])=>({id,label,onSelect(){
        for(const section of document.querySelectorAll('.fixture-main section'))section.hidden=section.id!=='section-'+id;
        window.accountNavigation.setActive(id);document.querySelector('#section-'+id+' h2').focus();
      }}));
      window.accountNavigation.setItems(items,'basics');
    };
    if(new URLSearchParams(location.search).has('context'))window.setContext();
    window.signOutCount=0;
    document.addEventListener('click',event=>{if(event.target.closest('[data-sign-out]')){
      window.signOutCount++;window.accountNavigation.dispose();toggle.hidden=true;document.querySelector('.account-enter').hidden=false;
    }});
    window.fixtureReady=true;
  }catch(error){window.fixtureFailure=error.stack}
  </script></body></html>`;
}

before(async () => {
  server=createServer(async(request,response)=>{
    try{
      const url=new URL(request.url,'http://localhost');let body,type='text/html';
      if(url.pathname==='/__account-fixture__/')body=await fixtureHtml();
      else{
        const path=resolve(root,'.'+url.pathname);if(!path.startsWith(root+sep))throw new Error('Invalid fixture path');
        body=await readFile(path);type={'.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'}[extname(path)]||'text/plain';
      }
      response.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});response.end(body);
    }catch{response.writeHead(404);response.end('Fixture asset missing')}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve))});
async function fixture(width,query,callback,{height=900,reducedMotion='reduce'}={}){
  const context=await browser.newContext({viewport:{width,height},reducedMotion,hasTouch:width<1024,isMobile:width<1024});
  const errors=[];await context.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  const page=await context.newPage();page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.goto(origin+'/__account-fixture__/?'+query);
    try{await page.waitForFunction(()=>window.fixtureReady||window.fixtureFailure)}
    catch(error){throw new Error('Fixture initialization failed: '+(errors.join('; ')||error.message))}
    assert.equal(await page.evaluate(()=>window.fixtureFailure),undefined);
    await callback(page,context);assert.deepEqual(errors,[],'No browser exceptions');
  }finally{await context.close()}
}
const toggle=page=>page.locator('.account-toggle');
const panel=page=>page.locator('#account-panel');
const item=(page,id)=>page.locator('[data-settings-id='+JSON.stringify(id)+']');
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function closed(page){await page.waitForFunction(()=>!window.accountNavigation.isOpen)}
async function unlocked(page){
  assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).overflow),'hidden');
  assert.notEqual(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow),'hidden');
}
async function touchSwipe(page,selector,dx,dy,{startFraction=.5}={}){
  const box=await page.locator(selector).boundingBox();assert.ok(box,'Touch gesture target is visible');
  const x=box.x+box.width*startFraction,y=box.y+Math.min(box.height/2,35),session=await page.context().newCDPSession(page);
  const point=(x,y)=>({x,y,id:1,radiusX:2,radiusY:2,force:1});
  try{
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(x,y)]});
    for(let step=1;step<=8;step++)await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(x+dx*step/8,y+dy*step/8)]});
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }finally{await session.detach()}
}

for(const width of [320,390,768])test('avatar tap opens one accessible modal account menu at '+width+'px',async()=>{
  await fixture(width,'role=owner&context',async page=>{
    assert.equal(await panel(page).isVisible(),false);
    assert.equal(await page.locator('.settings-nav-trigger,.settings-nav-host').count(),0,'There is no second left-side menu');
    await page.locator('#entered-name').fill('Retained account draft');
    await page.evaluate(()=>{document.body.style.overflow='auto';scrollTo(0,50)});
    const scroll=await page.evaluate(()=>scrollY);
    await toggle(page).tap();
    assert.equal(await panel(page).evaluate(element=>element.tagName),'DIALOG');
    assert.equal(await panel(page).evaluate(element=>element.matches(':modal')),true);
    assert.equal(await toggle(page).getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#account-panel[open]').count(),1);
    if(width===390)await capture(page,'account-mobile-menu.png');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflow==='hidden'||getComputedStyle(document.documentElement).overflow==='hidden'),true);
    assert.equal(await panel(page).evaluate(element=>element.contains(document.activeElement)),true);
    await page.locator('#outside').evaluate(element=>element.focus());
    assert.notEqual(await page.evaluate(()=>document.activeElement.id),'outside');
    const controls=panel(page).locator('button:not([disabled]):visible,a[href]:visible,[tabindex="0"]:visible');
    await controls.last().focus();await page.keyboard.press('Tab');
    assert.equal(await panel(page).evaluate(element=>element.contains(document.activeElement)),true);
    await controls.first().focus();await page.keyboard.press('Shift+Tab');
    assert.equal(await panel(page).evaluate(element=>element.contains(document.activeElement)),true);
    await page.keyboard.press('Escape');await closed(page);await unlocked(page);
    assert.equal(await toggle(page).evaluate(element=>element===document.activeElement),true);
    assert.equal(await page.evaluate(()=>scrollY),scroll);
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'auto');
    assert.equal(await page.locator('#pre-inert').evaluate(element=>element.inert),true);
    await toggle(page).tap();await item(page,'background').tap();await closed(page);
    assert.equal(await page.locator('#section-background h2').evaluate(element=>element===document.activeElement),true);
    await frame(page);
    assert.equal(await page.locator('#section-background h2').evaluate(element=>element===document.activeElement),true,'Native close event preserves the selected heading focus');
    await toggle(page).tap();await item(page,'basics').tap();
    assert.equal(await page.locator('#entered-name').inputValue(),'Retained account draft');
    await toggle(page).tap();
    const box=await panel(page).boundingBox();
    if(box.x>2)await page.mouse.click(box.x/2,880);
    else await page.getByRole('button',{name:'Close account menu',exact:true}).tap();
    await closed(page);await unlocked(page);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  });
});

for(const width of [320,390])test('real touch swipes open from the avatar and close from the header at '+width+'px',async()=>{
  await fixture(width,'role=owner&context',async page=>{
    await touchSwipe(page,'.account-toggle',-140,4);
    await page.waitForFunction(()=>window.accountNavigation.isOpen);
    assert.equal(await panel(page).evaluate(element=>element.matches(':modal')),true);
    await touchSwipe(page,'.account-menu-scroll',4,-100,{startFraction:.5});
    assert.equal(await page.evaluate(()=>window.accountNavigation.isOpen),true,'A vertical menu scroll is not a dismiss gesture');
    await touchSwipe(page,'.account-menu-header',130,5,{startFraction:.2});
    await closed(page);await unlocked(page);
    assert.equal(await toggle(page).getAttribute('aria-expanded'),'false');
    assert.equal(await toggle(page).evaluate(element=>element===document.activeElement),true);
  });
});

for(const width of [1024,1440])test('desktop avatar opens a right overlay with persistent collapse at '+width+'px',async()=>{
  await fixture(width,'role=owner&context',async page=>{
    const background=await page.locator('.fixture-main').boundingBox();
    await toggle(page).click();
    assert.equal(await panel(page).evaluate(element=>element.matches(':modal')),false);
    await unlocked(page);
    const expanded=await panel(page).boundingBox();
    assert.ok(expanded.x>width/2&&expanded.x+expanded.width<=width,'Account menu opens against the right side');
    if(width===1440)await capture(page,'account-desktop-expanded.png');
    await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();await frame(page);
    assert.equal(await panel(page).evaluate(element=>element.classList.contains('is-settings-collapsed')),true);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),preference),'collapsed');
    const collapsed=await panel(page).boundingBox();assert.ok(collapsed.width<expanded.width);
    assert.deepEqual(await page.locator('.fixture-main').boundingBox(),background,'The overlay never moves the writing surface');
    assert.equal(await item(page,'background').getAttribute('aria-label'),'Background');
    await page.keyboard.press('Tab');await item(page,'background').focus();
    await item(page,'background').locator('.settings-nav-tooltip').waitFor({state:'visible'});
    const tip=await item(page,'background').locator('.settings-nav-tooltip').boundingBox();
    assert.ok(tip.x>=0&&tip.x+tip.width<=width,'Collapsed labels stay inside the viewport');
    if(width===1440)await capture(page,'account-desktop-collapsed.png');
    await page.keyboard.press('Escape');await closed(page);
    await page.reload();await page.waitForFunction(()=>window.fixtureReady);await toggle(page).click();
    assert.equal(await panel(page).evaluate(element=>element.classList.contains('is-settings-collapsed')),true);
    await page.getByRole('button',{name:'Expand sidebar',exact:true}).click();
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),preference),'expanded');
    await page.locator('#outside').click();await closed(page);
  });
});

for(const role of ['owner','editor','author','applicant'])test(role+' sees only account destinations permitted for the role',async()=>{
  await fixture(390,'role='+role,async page=>{
    await toggle(page).tap();
    const links=await panel(page).locator('a[href]').evaluateAll(elements=>elements.map(element=>element.getAttribute('href')));
    assert.ok(links.includes('/profile/'));
    assert.equal(await item(page,'preferences').getAttribute('href'),'/profile/#settings');
    assert.equal(await item(page,'preferences').getAttribute('aria-label'),'Account settings');
    assert.equal(await item(page,'preferences').isVisible(),true);
    assert.equal(await item(page,'preferences').evaluate(element=>element.closest('.account-menu-footer')!==null),true);
    const preferences=await item(page,'preferences').boundingBox();
    const signOut=await page.locator('[data-sign-out]').boundingBox();
    assert.ok(preferences.y>=0&&preferences.y+preferences.height<=900,'Account settings are visible without menu scrolling');
    assert.ok(signOut.y>=preferences.y+preferences.height&&signOut.y+signOut.height<=900,'Sign out remains visible in its own footer row');
    assert.equal(new Set(links).size,links.length,'A destination appears only once');
    if(role==='owner'){
      for(const href of ['/admin/#admins','/admin/#accounts','/admin/#settings','/write/#new','/admin/#articles'])assert.ok(links.includes(href),href);
      assert.ok(links.includes('https://ilyasferozi.me/'));
    }else{
      assert.ok(!links.includes('/admin/#admins'));
      assert.ok(!links.includes('/admin/#articles'));
      assert.ok(!links.includes('/write/#new'));
      if(role==='editor')assert.ok(links.includes('/admin/#settings'));
      else assert.ok(!links.some(href=>href.startsWith('/admin/')));
      if(role==='author'||role==='editor'){
        for(const href of ['/contribute/#new','/profile/#drafts','/profile/#submissions','/contribute/#profile','/authors/sara/'])assert.ok(links.includes(href),href);
      }else assert.ok(links.includes('/contribute/#profile'));
    }
    if(role==='owner'||role==='editor')assert.equal(await item(page,'settings').getAttribute('aria-label'),'Publication settings');
  });
});

test('account settings remain reachable during setup and contextual profile editing',async()=>{
  for(const role of ['applicant','owner'])await fixture(320,'role='+role+'&setup&context',async page=>{
    await toggle(page).tap();
    assert.equal(await item(page,'preferences').isVisible(),true);
    assert.equal(await item(page,'settings').count(),0,'Publication controls are not offered before setup');
    await page.evaluate(()=>window.accountNavigation.setItems([{id:'basics',label:'Profile basics'}],'basics',{omit:['preferences']}));
    assert.equal(await item(page,'preferences').isVisible(),true,'Personal settings are retained in every editing context');
    const box=await item(page,'preferences').boundingBox();
    const out=await page.locator('[data-sign-out]').boundingBox();
    assert.ok(box.y>=0&&box.y+box.height<=568);
    assert.ok(out.y+out.height<=568);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  },{height:568});
});

test('personal and publication settings have distinct active destinations and opening focus',async()=>{
  await fixture(1440,'role=owner',async page=>{
    for(const [path,id] of [['/profile/#settings','preferences'],['/admin/#settings','settings']]) {
      await page.evaluate(path=>history.replaceState(null,'',path),path);
      await toggle(page).click();
      assert.equal(await item(page,id).getAttribute('aria-current'),'page');
      assert.equal(await item(page,id).evaluate(element=>element===document.activeElement),true);
      const other=id==='preferences'?'settings':'preferences';
      assert.equal(await item(page,other).getAttribute('aria-current'),null);
      await page.keyboard.press('Escape');await closed(page);
      assert.equal(await toggle(page).evaluate(element=>element===document.activeElement),true);
    }
  });
});

test('account groups expand independently and contextual settings retain general destinations',async()=>{
  await fixture(390,'role=owner',async page=>{
    await toggle(page).tap();
    const groups=panel(page).locator('.account-group-toggle');
    const initial=await groups.evaluateAll(elements=>elements.map(element=>({label:element.textContent.trim(),expanded:element.getAttribute('aria-expanded')})));
    assert.ok(initial.some(group=>group.label.includes('Administration')));
    for(const group of initial)assert.equal(group.expanded,group.label.includes('Administration')?'false':'true');
    const administration=groups.filter({hasText:'Administration'});
    await administration.tap();assert.equal(await administration.getAttribute('aria-expanded'),'true');
    await item(page,'activity').waitFor({state:'visible'});
    const links=await panel(page).locator('a[href]').evaluateAll(elements=>elements.map(element=>element.getAttribute('href')));
    await page.evaluate(()=>window.setContext());
    assert.deepEqual(await panel(page).locator('a[href]').evaluateAll(elements=>elements.map(element=>element.getAttribute('href'))),links);
    assert.equal(await page.locator('#account-panel').count(),1);
    assert.equal(await panel(page).locator('.account-menu-scroll [data-settings-id]').first().getAttribute('data-settings-id'),'basics');
    assert.ok((await page.locator('.account-menu-header').textContent()).includes('Mohammad Ilyas'));
    await item(page,'work').tap();await closed(page);
    assert.equal(await page.locator('#section-work h2').evaluate(element=>element===document.activeElement),true);
    await toggle(page).tap();
    await page.evaluate(()=>window.accountNavigation.setItems([]));
    assert.equal(await item(page,'work').count(),0);
    assert.deepEqual(await panel(page).locator('a[href]').evaluateAll(elements=>elements.map(element=>element.getAttribute('href'))),links);
    assert.equal(await administration.getAttribute('aria-expanded'),'true');
  });
});

test('viewport changes close the modal and restore the desktop collapse preference',async()=>{
  await fixture(1440,'role=owner&context',async page=>{
    await toggle(page).click();await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
    await page.setViewportSize({width:390,height:900});await closed(page);await unlocked(page);
    await toggle(page).click();
    assert.equal(await panel(page).evaluate(element=>element.matches(':modal')),true);
    assert.equal(await panel(page).evaluate(element=>element.classList.contains('is-settings-collapsed')),false);
    await page.setViewportSize({width:1440,height:900});await closed(page);await unlocked(page);
    await toggle(page).click();
    assert.equal(await panel(page).evaluate(element=>element.classList.contains('is-settings-collapsed')),true);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),preference),'collapsed');
  });
});

for(const width of [390,1440])test('sign-out and disposal clean up the universal menu at '+width+'px',async()=>{
  await fixture(width,'role=owner&context',async page=>{
    await toggle(page).click();await page.locator('[data-sign-out]').click();
    assert.equal(await page.evaluate(()=>window.signOutCount),1);
    assert.equal(await panel(page).isVisible(),false);await unlocked(page);
    assert.equal(await page.locator('.account-enter').isVisible(),true);
    assert.equal(await page.locator('#pre-inert').evaluate(element=>element.inert),true);
    assert.equal(await page.locator('.fixture-main').evaluate(element=>element.inert),false);
    await page.evaluate(()=>{window.accountNavigation.dispose();window.accountNavigation.open()});
    assert.equal(await page.locator('#account-panel[open]').count(),0);
    await page.setViewportSize({width:width<1024?1440:390,height:900});await unlocked(page);
  });
});

test('right-side account content fits a short viewport and the current lower section is visible',async()=>{
  await fixture(1440,'role=owner&context',async page=>{
    await toggle(page).click();
    await panel(page).locator('.account-group-toggle').filter({hasText:'Administration'}).click();
    await page.evaluate(()=>window.accountNavigation.setActive('activity'));await frame(page);
    const box=await panel(page).boundingBox(),row=await item(page,'activity').boundingBox();
    assert.ok(box.x>=0&&box.y>=84&&box.x+box.width<=1440&&box.y+box.height<=480,'Desktop account menu fits below the publication header');
    assert.ok(row.y>=box.y&&row.y+row.height<=480,'The active last section is visible without scrolling the page');
    assert.equal(await item(page,'settings').isVisible(),true);
    const scroll=await page.evaluate(()=>scrollY);
    await page.setViewportSize({width:390,height:480});await closed(page);await toggle(page).click();await frame(page);
    const mobile=await panel(page).boundingBox(),active=await item(page,'activity').boundingBox();
    const header=await page.locator('.account-menu-header').boundingBox();
    assert.ok(mobile.x>=0&&mobile.y>=0&&mobile.x+mobile.width<=390&&mobile.y+mobile.height<=480);
    assert.ok(active.y>=header.y+header.height&&active.y+active.height<=480,'The lower selection is visible below the account identity header');
    assert.equal(await page.evaluate(()=>scrollY),scroll);
    await capture(page,'account-mobile-current-activity.png');
  },{height:480});
});

test('reduced motion, direct native close and rapid reopening keep menu state coherent',async()=>{
  await fixture(390,'role=owner&context',async page=>{
    await toggle(page).tap();
    assert.equal(await panel(page).evaluate(element=>getComputedStyle(element).animationName),'none');
    assert.equal(await panel(page).evaluate(element=>getComputedStyle(element).transitionDuration),'0s');
    assert.equal(await panel(page).evaluate(element=>getComputedStyle(element,'::backdrop').animationName),'none');
    await panel(page).evaluate(element=>element.close());await closed(page);await unlocked(page);
    await toggle(page).tap();
    await page.evaluate(()=>{window.accountNavigation.close({restoreFocus:false});window.accountNavigation.open()});
    await frame(page);
    assert.equal(await page.evaluate(()=>window.accountNavigation.isOpen),true);
    assert.equal(await panel(page).evaluate(element=>element.open),true);
    await page.getByRole('button',{name:'Close account menu',exact:true}).tap();await closed(page);await unlocked(page);
  });
});

test('short drags snap back and ordinary taps work immediately after a swipe', async () => {
  await fixture(390, 'role=owner', async page => {
    await touchSwipe(page, '.account-toggle', -28, 2);
    await closed(page);
    await panel(page).waitFor({state:'hidden'});
    await toggle(page).tap();
    await page.waitForFunction(() => document.querySelector('#account-panel').getBoundingClientRect().right <= innerWidth + 1);
    await touchSwipe(page, '.account-menu-header', 28, 0, {startFraction:.2});
    assert.equal(await page.evaluate(() => window.accountNavigation.isOpen), true);
    await page.getByRole('button', {name:'Close account menu',exact:true}).tap();
    await closed(page);
    await unlocked(page);
    await panel(page).waitFor({state:'hidden'});
    await touchSwipe(page, '.account-toggle', -155, 3);
    await page.waitForFunction(() => window.accountNavigation.isOpen);
    await page.getByRole('button', {name:'Close account menu',exact:true}).tap();
    await closed(page);
  }, {reducedMotion:'no-preference'});
});
