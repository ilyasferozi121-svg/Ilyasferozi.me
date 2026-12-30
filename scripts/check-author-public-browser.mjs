// Build fixtures with scripts/perspectives/check-authors.py first, preserving
// them through AUTHOR_PROFILE_CHECK_DIR. Install Playwright or set PLAYWRIGHT_MODULE.
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createReadingStore,publicReadingPath,readingKey} from '../assets/perspectives/reading-store.js';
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
 const values=new Map();
 const memory={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};
 const store=createReadingStore({storage:memory,origin:'https://perspectives.ilyasferozi.me'});
 assert.equal(publicReadingPath('javascript:alert(1)','https://perspectives.ilyasferozi.me'),'');
 assert.equal(publicReadingPath('https://elsewhere.test/blogs/article/','https://perspectives.ilyasferozi.me'),'');
 assert.throws(()=>store.addArticle({url:'/admin/',title:'Private'}),/cannot be saved/);
 store.addArticle({url:'/blogs/one/',title:'First article'});store.addArticle({url:'/blogs/one/',title:'First article'});
 assert.equal(store.read().articles.length,1);
 assert.equal(store.removeArticle('/blogs/one/').result.title,'First article');
 const blocked=createReadingStore({storage:{getItem(){return null;},setItem(){throw new Error('full');}},origin:'https://perspectives.ilyasferozi.me'});
 assert.throws(()=>blocked.addArticle({url:'/blogs/one/',title:'First article'}),/Could not save/);
 const readerContext=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await readerContext.newPage();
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
 await page.getByRole('button',{name:'Follow Dr. Mira Rahman',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Unfollow Dr. Mira Rahman',exact:true}).getAttribute('aria-pressed'),'true');
 const second=await page.context().newPage();await second.goto(origin+'/authors/fixture-writer/');
 await second.getByRole('button',{name:'Unfollow Dr. Mira Rahman',exact:true}).waitFor();
 await page.getByRole('button',{name:'Unfollow Dr. Mira Rahman',exact:true}).click();
 await second.getByRole('button',{name:'Follow Dr. Mira Rahman',exact:true}).waitFor();
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 await second.getByRole('button',{name:'Unfollow Dr. Mira Rahman',exact:true}).waitFor();await second.close();
 await page.goto(origin+'/authors/fixture-writer/writing/');
 await page.locator('[data-author-filters]').waitFor({state:'visible'});
 await page.locator('input[name=query]').fill('coastal policy research');
 assert.equal(await page.locator('[data-author-article]:visible').count(),9,'writing search includes the public summary');
 assert.ok(new URL(page.url()).searchParams.get('q').includes('policy'));
 await page.reload();await page.locator('[data-author-filters]').waitFor({state:'visible'});
 assert.equal(await page.locator('input[name=query]').inputValue(),'coastal policy research','a filtered URL restores the search');
 await page.goto(origin+'/blogs/essay01/');
 const articleTools=page.locator('[data-reader-article]');await articleTools.waitFor({state:'visible'});
 await articleTools.getByRole('button',{name:'Save article: Coastal essay 01',exact:true}).click();
 assert.equal(await articleTools.getByRole('button',{name:'Remove saved article: Coastal essay 01',exact:true}).getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#reading-index').count(),0,'the full reading index is not loaded on article pages');
 await page.evaluate(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.readerCopied=text;}}});
  Object.defineProperty(navigator,'share',{configurable:true,value:undefined});
 });
 await articleTools.getByRole('button',{name:'Copy citation',exact:true}).click();
 const citation=await page.evaluate(()=>window.readerCopied);
 assert.ok(citation.includes('Dr. Mira Rahman')&&citation.includes('Coastal essay 01')&&citation.includes('2024')&&citation.includes('https://perspectives.ilyasferozi.me/blogs/essay01/'));
 await articleTools.getByRole('button',{name:'Share article',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.readerCopied),'https://perspectives.ilyasferozi.me/blogs/essay01/');
 assert.equal(await page.locator('.article-related .story').count(),3);
 assert.equal(await page.locator('.article-related a[href="/blogs/essay01/"]').count(),0);
 assert.ok(!(await page.locator('.article-related').textContent()).includes('SECRET ARTICLE'));
 await page.goto(origin+'/reading-list/');
 await page.getByRole('tab',{name:/Saved articles/}).waitFor();
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),1);
 const index=await page.locator('#reading-index').textContent();
 assert.ok(!index.includes('SECRET ARTICLE')&&!index.includes('private-contact@example.org'));
 await page.getByRole('tab',{name:/Following/}).click();
 assert.equal(await page.locator('.reading-authors li').count(),1);
 assert.equal(await page.locator('[data-reading-following] .reading-record').count(),12);
 await page.getByRole('button',{name:'Save article: Coastal essay 02',exact:true}).click();
 await page.getByRole('tab',{name:/Saved articles/}).click();
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),2);
 await page.getByLabel('Search saved articles',{exact:true}).fill('essay 01');
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),1);
 await page.getByLabel('Search saved articles',{exact:true}).fill('');
 await page.locator('[data-reading-saved] .reading-record').filter({has:page.getByRole('heading',{name:'Coastal essay 01',exact:true})}).getByRole('button',{name:'Remove saved article',exact:true}).click();
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),1);
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),2);
 page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear saved articles',exact:true}).click();
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),0);
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 assert.equal(await page.locator('[data-reading-saved] .reading-record').count(),2);
 await page.getByRole('tab',{name:/Following/}).click();
 await page.getByRole('button',{name:'Unfollow Dr. Mira Rahman',exact:true}).click();
 assert.equal(await page.locator('.reading-authors li').count(),0);
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 assert.equal(await page.locator('.reading-authors li').count(),1);
 await page.getByRole('tab',{name:/Saved articles/}).click();
 await page.evaluate(key=>{
  const state=JSON.parse(localStorage.getItem(key));state.articles.push({url:'/blogs/removed/',title:'Removed article',author:'Former author'});localStorage.setItem(key,JSON.stringify(state));
 },readingKey);
 await page.reload();await page.locator('.reader-unavailable').first().waitFor();
 assert.equal(await page.locator('[data-reading-saved] a[href="/blogs/removed/"]').count(),0,'unavailable saved references do not lead to dead links');
 const stored=await page.evaluate(key=>localStorage.getItem(key),readingKey);
 assert.ok(!stored.includes('private-contact')&&!stored.includes('firebase')&&!stored.includes('email'));
 for(const width of [1440,768,390,320]){
  await page.setViewportSize({width,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'reading list fits '+width);
 }
 for(const section of ['writing','work','connect']){
  const html=await readFile(resolve(root,'authors/new-writer',section,'index.html'),'utf8');
  assert.ok(html.includes('noindex,follow'),'empty author section is not indexable: '+section);
  assert.ok(!(await readFile(resolve(root,'sitemap.xml'),'utf8')).includes('/authors/new-writer/'+section+'/'));
 }
 const unavailable=await browser.newContext({viewport:{width:390,height:844}});
 await unavailable.addInitScript(()=>Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Storage unavailable','SecurityError');}}));
 const restricted=await unavailable.newPage();await restricted.goto(origin+'/blogs/essay01/');
 await restricted.locator('[data-reader-article]').waitFor({state:'visible'});
 assert.equal(await restricted.getByRole('button',{name:'Save article: Coastal essay 01',exact:true}).isDisabled(),true);
 assert.ok((await restricted.locator('[data-reader-article] .reader-message').textContent()).includes('storage is unavailable'));
 await restricted.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('denied');}}}));
 await restricted.getByRole('button',{name:'Copy citation',exact:true}).click();
 assert.ok((await restricted.getByLabel('Citation to copy',{exact:true}).inputValue()).includes('Coastal essay 01'),'citation has a manual fallback');
 await restricted.goto(origin+'/reading-list/');
 await restricted.getByRole('button',{name:'Try browser storage again',exact:true}).waitFor();
 await unavailable.close();
 const quota=await browser.newContext();
 await quota.addInitScript(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='perspectives.reading.v1')throw new DOMException('Full','QuotaExceededError');return original.call(this,key,value);};});
 const full=await quota.newPage();await full.goto(origin+'/blogs/essay01/');
 await full.locator('[data-reader-article]').waitFor({state:'visible'});
 await full.getByRole('button',{name:'Save article: Coastal essay 01',exact:true}).click();
 assert.equal(await full.getByRole('button',{name:'Save article: Coastal essay 01',exact:true}).getAttribute('aria-pressed'),'false','a failed write never claims the article was saved');
 assert.ok((await full.locator('[data-reader-article] .reader-message').textContent()).includes('Could not save'));
 await quota.close();
 if(process.env.AUTHOR_PROFILE_SCREENSHOT_DIR){
  const directory=resolve(process.env.AUTHOR_PROFILE_SCREENSHOT_DIR);await mkdir(directory,{recursive:true});
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/blogs/essay01/');await page.locator('[data-reader-article]').waitFor({state:'visible'});
  await page.screenshot({path:resolve(directory,'article-reader-mobile.png'),fullPage:true});
  await page.goto(origin+'/reading-list/');await page.getByRole('tab',{name:/Saved articles/}).waitFor();
  await page.screenshot({path:resolve(directory,'reading-list-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:resolve(directory,'reading-list-desktop.png'),fullPage:true});
  await page.evaluate(()=>{document.documentElement.dataset.appearance='dark';});
  await page.screenshot({path:resolve(directory,'reading-list-dark.png'),fullPage:true});
  await page.evaluate(()=>{document.documentElement.dataset.appearance='light';});
  await page.setViewportSize({width:390,height:844});
 }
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
 console.log('Author and reader browser checks passed: nine responsive widths, summary search and restored filters, safe local save/follow with cross-tab updates and undo, reading lists, canonical citation/share, related articles, storage/quota fallbacks, author metadata/indexability, no-JS reading and no page errors.');
 await nojs.close();
} finally {await browser.close();await new Promise(done=>server.close(done));}
