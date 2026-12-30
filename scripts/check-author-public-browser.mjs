// Build fixtures with scripts/perspectives/check-authors.py first, preserving
// them through AUTHOR_PROFILE_CHECK_DIR. Install Playwright or set PLAYWRIGHT_MODULE.
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const moduleName=process.env.PLAYWRIGHT_MODULE || 'playwright';
const {chromium}=await import(moduleName.startsWith('/') ? pathToFileURL(moduleName).href : moduleName);
if (!process.env.AUTHOR_PROFILE_CHECK_DIR) throw new Error('Set AUTHOR_PROFILE_CHECK_DIR to the exported fixture from scripts/perspectives/check-authors.py.');
const root=resolve(process.env.AUTHOR_PROFILE_CHECK_DIR);
const server=createServer(async(request,response)=>{
 const url=new URL(request.url,'http://localhost');
 let path=resolve(root,'.'+decodeURIComponent(url.pathname));
 if(path!==root && !path.startsWith(root+sep)){response.writeHead(403).end();return;}
 if(url.pathname.endsWith('/')) path=resolve(path,'index.html');
 try {
  const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'}[extname(path)] || 'application/octet-stream';
  response.setHeader('content-type',type);response.end(await readFile(path));
 }catch{response.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox']});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/www.gstatic.com/**',route=>route.abort());
 await page.route('https://example.com/**',route=>route.abort());
 const origin='http://127.0.0.1:'+server.address().port;
 for(const width of [1440,1280,1100,1024,900,801,768,390,320]) {
  await page.setViewportSize({width,height:900});
  for(const path of ['/authors/','/authors/fixture-writer/','/authors/fixture-writer/writing/','/authors/fixture-writer/background/','/authors/fixture-writer/work/','/authors/fixture-writer/connect/']) {
   await page.goto(origin+path);await page.waitForTimeout(100);
   assert.equal(await page.locator('h1').count(),1,'one h1 '+path);
   const sizes=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
   assert.ok(sizes.scroll<=sizes.width+1,`${path} ${width}px overflow ${JSON.stringify(sizes)}`);
   if(path.endsWith('/writing/')) {
    await page.locator('[data-author-filters]').waitFor({state:'visible'});
    const containment=await page.locator('[data-author-filters]').evaluate(form=>{
     const bounds=form.getBoundingClientRect();
     return [...form.querySelectorAll('input,select')].filter(field=>field.getClientRects().length).every(field=>{
      const box=field.getBoundingClientRect();return box.left>=bounds.left+7 && box.right<=bounds.right-7;
     });
    });
    assert.equal(containment,true,`filter controls stay inside their panel at ${width}px`);
   }
   if(width<=540 && (path.endsWith('/writing/') || path==='/authors/')) {
    for(const input of await page.locator('.author-filters input,.author-filters select').all())
     assert.ok(await input.evaluate(field=>parseFloat(getComputedStyle(field).fontSize))>=16,`mobile input text at ${width}px`);
    assert.ok((await page.getByRole('button',{name:'Clear filters'}).boundingBox()).height>=44,'comfortable clear-filter touch target');
   }
   if(path.endsWith('/connect/')) {
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);});
    const active=await page.locator('.author-tabs').evaluate(nav=>{
     const bounds=nav.getBoundingClientRect(),selected=nav.querySelector('[aria-current]').getBoundingClientRect();
     return {left:selected.left,right:selected.right,navLeft:bounds.left,navRight:bounds.right,y:scrollY};
    });
    assert.ok(active.left>=active.navLeft-1 && active.right<=active.navRight+1,`active Connect tab is visible at ${width}px`);
    assert.equal(active.y,0,'revealing the current tab does not move the page');
   }

  }
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(origin+'/authors/fixture-writer/writing/');
 await page.locator('[data-author-filters]').waitFor({state:'visible'});
 assert.equal(await page.locator('[data-author-article]:visible').count(),9);
 await page.locator('[data-author-next]').click();
 assert.equal(await page.locator('[data-author-article]:visible').count(),3);
 assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('[data-author-article]:not([hidden]) h3 a')),true,'paging moves focus to the new articles');
 await page.selectOption('select[name=domain]','Climate');
 assert.equal(await page.locator('[data-author-article]:visible').count(),6);
 await page.locator('input[name=query]').fill('essay 01');
 assert.equal(await page.locator('[data-author-article]:visible').count(),1);
 await page.locator('input[name=query]').fill('unmatched');
 assert.equal(await page.locator('[data-author-article]:visible').count(),0);
 assert.equal(await page.locator('[data-author-empty]').isVisible(),true);
 await page.getByRole('button',{name:'Clear filters'}).click();
 assert.equal(await page.locator('[data-author-article]:visible').count(),9);
 await page.selectOption('select[name=order]','oldest');
 assert.match(await page.locator('[data-author-article]:visible').first().textContent(),/Coastal essay 01/);
 await page.goto(origin+'/authors/');
 await page.locator('[data-directory-filters]').waitFor({state:'visible'});
 await page.locator('input[name=query]').fill('mira');
 assert.equal(await page.locator('[data-author-card]:visible').count(),1);
 await page.selectOption('select[name=subject]','Climate');
 assert.equal(await page.locator('[data-author-card]:visible').count(),1);
 await page.locator('input[name=query]').fill('not-a-person');
 assert.equal(await page.locator('[data-directory-empty]').isVisible(),true);
 await page.getByRole('button',{name:'Clear filters'}).click();
 assert.equal(await page.locator('[data-author-card]:visible').count(),3);
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+'/authors/fixture-writer/');
 const lines=await page.getByRole('heading',{name:'Selected highlights'}).evaluate(heading=>{
  const paragraph=heading.nextElementSibling;return paragraph.getBoundingClientRect().height/parseFloat(getComputedStyle(paragraph).lineHeight);
 });
 assert.ok(Math.abs(lines-2)<.1,'two authored lines produce two displayed lines');
 await page.goto(origin+'/authors/fixture-writer/writing/');
 await page.locator('[data-author-filters]').waitFor({state:'visible'});
 await page.locator('[data-author-next]').focus();await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('[data-author-article]:not([hidden]) h3 a')),true,'keyboard paging starts reading the new page');
 const clearOfHeader=await page.locator('[data-author-article]:visible').first().evaluate(article=>article.getBoundingClientRect().top>=document.querySelector('.pub-header').getBoundingClientRect().bottom);
 assert.equal(clearOfHeader,true,'new writing stays below the sticky masthead');
 await page.locator('.author-tabs a').first().focus();await page.keyboard.press('Tab');
 assert.ok(await page.locator('.author-tabs :focus').evaluate(link=>parseFloat(getComputedStyle(link).outlineOffset))<=0,'tab focus ring stays inside the scroll strip');
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(origin+'/authors/fixture-writer/');
 if(process.env.AUTHOR_PROFILE_SCREENSHOT_DIR){
  const directory=resolve(process.env.AUTHOR_PROFILE_SCREENSHOT_DIR);await mkdir(directory,{recursive:true});
  await page.screenshot({path:resolve(directory,'author-overview-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:resolve(directory,'author-overview-mobile.png'),fullPage:true});
 }
 assert.deepEqual(errors,[]);
 const nojs=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
 const plain=await nojs.newPage();await plain.goto(origin+'/authors/fixture-writer/writing/');
 assert.equal(await plain.locator('[data-author-article]:visible').count(),12);
 console.log('Author browser checks passed: all public routes at nine widths from 320–1440px, contained tablet filters, visible active tabs, mobile controls, multiline formatting, keyboard paging, search/sort, no-JS reading, and no page errors.');
 await nojs.close();
} finally {await browser.close();await new Promise(done=>server.close(done));}
