// Chromium regressions for scroll/reveal/rail and optional portrait effects.
// Install Playwright or set PLAYWRIGHT_MODULE; CHROMIUM_PATH is optional.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const moduleName=process.env.PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(moduleName.startsWith('/')?pathToFileURL(moduleName).href:moduleName);
const sections=Array.from({length:8},(_,index)=>{
  const id=index+2,category=['academic','professional','writing'][index%3];
  return `<section id="sec-${id}" class="page-card" data-rail-section data-category="${category}" tabindex="-1"><h2>Section ${id}</h2><p>${category}</p><a href="#sec-${id}">Read section ${id}</a></section>`;
}).join('');
const fixture=`<!doctype html><html class="page-home"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/assets/css/interactions.css"><link rel="stylesheet" href="/assets/css/dot-rail.css">
<style>:root{--teal:#17605b;--ink:#172b3a;--paper:#f8f6f1;--muted:#536363;--sans:Arial;--serif:Georgia}*{box-sizing:border-box}html{scroll-behavior:auto}body{margin:0;background:var(--paper);color:var(--ink)}.topbar{position:sticky;top:0;background:white;height:50px;z-index:3}main{max-width:900px;margin:auto;padding:20px}.page-card{min-height:460px;padding:30px;margin:25px 0;background:white}#sec-1{min-height:560px;padding:30px}.portrait-frame{width:220px;height:240px;background:#dcebe3;margin:20px}.portfolio-filters button{margin:4px}.interest-explorer{padding:24px}.explorer-tabs{display:flex}.explorer-panel{min-height:80px}.dot-rail-link{color:var(--teal)}</style>
<div class="reading-progress"><span></span></div><header class="topbar"><a class="brand" href="#sec-1">Portfolio</a></header>
<main><section id="sec-1" data-rail-section tabindex="-1"><h1>Portfolio</h1><figure class="portrait-frame">Portrait effect</figure></section>
<div class="portfolio-filters" hidden>${['all','academic','professional','writing'].map(id=>`<button data-filter="${id}" aria-pressed="${id==='all'}">${id}</button>`).join('')}</div><p id="filter-status" role="status"></p>${sections}
<section class="interest-explorer"><div role="tablist" class="explorer-tabs" hidden>${['research','climate','ocean'].map((id,i)=>`<button id="tab-${id}" role="tab" data-theme="${id}" aria-controls="panel-${id}" aria-selected="${i===0}">${id}</button>`).join('')}</div>${['research','climate','ocean'].map(id=>`<div id="panel-${id}" class="explorer-panel" role="tabpanel" tabindex="0">${id} panel</div>`).join('')}</section>
<span data-rail-end class="dot-rail-end"></span></main>
<nav class="dot-rail" data-dot-rail aria-label="Page sections">${Array.from({length:9},(_,i)=>`<a class="dot-rail-link" href="#sec-${i+1}" aria-label="Section ${i+1}"><span class="dot-rail-dot"></span><span class="dot-rail-label">Section ${i+1}</span></a>`).join('')}</nav>
<button data-back-to-top aria-label="Back to top" hidden>↑</button>
<script src="/assets/js/interactions.js" defer></script><script src="/assets/js/dot-rail.js" defer></script></html>`;
const server=createServer(async(request,response)=>{
  const pathname=new URL(request.url,'http://localhost').pathname;
  if(pathname==='/'){response.setHeader('content-type','text/html');response.end(fixture);return;}
  const path=resolve(root,'.'+pathname);
  if(!path.startsWith(root+sep)){response.writeHead(403).end();return;}
  try{response.setHeader('content-type',extname(path)==='.js'?'text/javascript':'text/css');response.end(await readFile(path));}
  catch{response.writeHead(404).end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const origin='http://127.0.0.1:'+server.address().port;
const settle=page=>page.evaluate(async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);});
async function instrumentation(page,{fallback=false}={}){
  await page.addInitScript(fallback=>{
    window.runtimeReads={height:0,sections:0,portrait:0};
    const descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollHeight');
    Object.defineProperty(Element.prototype,'scrollHeight',{configurable:true,get(){if(this===document.documentElement)runtimeReads.height++;return descriptor.get.call(this);}});
    const bounds=Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect=function(){if(this.matches('[data-rail-section]'))runtimeReads.sections++;if(this.matches('.portrait-frame'))runtimeReads.portrait++;return bounds.call(this);};
    window.runtimeObservers=[];
    if(fallback){delete window.IntersectionObserver;delete window.ResizeObserver;}
    else {
      const NativeObserver=window.IntersectionObserver;
      window.IntersectionObserver=class extends NativeObserver{
        constructor(callback,options={}){super(callback,options);this.testCallback=callback;this.testOptions=options;runtimeObservers.push(this);}
      };
    }
    window.railWrites=0;
    document.addEventListener('DOMContentLoaded',()=>{
      new MutationObserver(rows=>{railWrites+=rows.filter(row=>row.target.closest('[data-dot-rail]')).length;})
        .observe(document.querySelector('[data-dot-rail]'),{attributes:true,subtree:true});
    });
  },fallback);
}
async function progressMatches(page){
  await settle(page);
  const difference=await page.evaluate(()=>{
    const maximum=document.documentElement.scrollHeight-innerHeight;
    const expected=maximum>0?Math.min(1,scrollY/maximum):0;
    const actual=Number(document.querySelector('.reading-progress span').style.transform.match(/scaleX\(([^)]+)\)/)[1]);
    return Math.abs(expected-actual);
  });
  assert.ok(difference<.00001,'progress matches current document geometry');
}
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await instrumentation(page);await page.goto(origin);await settle(page);
  assert.equal(await page.locator('[data-dot-rail] [aria-current]').count(),1);

  // Repeated scroll events at fixed geometry should perform no height reads.
  await page.evaluate(async()=>{
    runtimeReads.height=0;
    for(let i=0;i<12;i++){dispatchEvent(new Event('scroll'));await new Promise(requestAnimationFrame);}
  });
  assert.equal(await page.evaluate(()=>runtimeReads.height),0);

  // Several observer callbacks in the same frame share one geometry batch and
  // do not rewrite a rail whose active section has not changed.
  await page.evaluate(async()=>{
    runtimeReads.sections=0;railWrites=0;
    for(let i=0;i<5;i++)for(const observer of runtimeObservers.filter(item=>item.testOptions.rootMargin?.startsWith('-')))
      observer.testCallback([],observer);
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
  });
  assert.ok(await page.evaluate(()=>runtimeReads.sections)<=9);
  assert.equal(await page.evaluate(()=>railWrites),0);

  await page.evaluate(()=>scrollTo({top:900,behavior:'instant'}));await settle(page);
  assert.equal(await page.locator('[data-back-to-top]').isVisible(),true);
  await progressMatches(page);
  await page.getByRole('button',{name:'academic',exact:true}).click();
  await progressMatches(page);
  assert.equal(await page.locator('.page-card:not([hidden])').count(),3);
  await page.evaluate(()=>{const extra=document.createElement('div');extra.style.height='1000px';document.querySelector('main').append(extra);});
  await progressMatches(page);

  // A native hash destination restores a section hidden by the current filter.
  await page.evaluate(()=>location.hash='#sec-3');await settle(page);
  assert.equal(await page.locator('#sec-3').evaluate(element=>element.hidden),false);
  assert.equal(await page.locator('.page-card:not([hidden])').count(),8);
  const first=page.locator('[data-dot-rail] a').first();await first.focus();await page.keyboard.press('End');
  assert.equal(await page.locator('[data-dot-rail] a').last().evaluate(element=>element===document.activeElement),true);

  const climate=page.getByRole('tab',{name:'climate',exact:true});await climate.click();
  assert.equal(await climate.getAttribute('aria-selected'),'true');
  await climate.press('ArrowRight');
  assert.equal(await page.getByRole('tab',{name:'ocean',exact:true}).getAttribute('aria-selected'),'true');

  await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await settle(page);
  const portrait=await page.locator('.portrait-frame').boundingBox();
  await page.mouse.move(portrait.x+30,portrait.y+30);await settle(page);
  await page.evaluate(()=>runtimeReads.portrait=0);
  for(let i=0;i<20;i++){await page.mouse.move(portrait.x+40+i*4,portrait.y+50+i*3);await page.waitForTimeout(18);}
  assert.ok(await page.evaluate(()=>runtimeReads.portrait)<=1,'portrait geometry cached during a hover');
  assert.notEqual(await page.locator('.portrait-frame').evaluate(element=>element.style.getPropertyValue('--portrait-rotate-x')),'');
  await page.emulateMedia({reducedMotion:'reduce'});await settle(page);
  assert.equal(await page.locator('.portrait-frame').evaluate(element=>element.style.getPropertyValue('--portrait-rotate-x')),'');
  assert.equal(await page.locator('html').evaluate(element=>element.classList.contains('motion-ready')),false);
  assert.deepEqual(errors,[]);

  const fallback=await browser.newPage({viewport:{width:390,height:844}});
  await instrumentation(fallback,{fallback:true});await fallback.goto(origin);await settle(fallback);
  assert.equal(await fallback.locator('html').evaluate(element=>element.classList.contains('motion-ready')),false);
  await fallback.evaluate(()=>scrollTo({top:800,behavior:'instant'}));await progressMatches(fallback);
  await fallback.evaluate(()=>{const extra=document.createElement('div');extra.style.height='900px';document.body.append(extra);extra.dispatchEvent(new Event('load'));});
  await progressMatches(fallback);
  assert.equal(await fallback.locator('.dot-rail').isVisible(),false);
  assert.ok(await fallback.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('Portfolio runtime checks passed: cached scroll/portrait metrics, batched rail observers, filters, layout invalidation, native hash recovery, keyboard navigation, research tabs, reduced motion, and observer fallbacks.');
}finally{await browser.close();await new Promise(done=>server.close(done));}
