// Browser behavior checks without authentication or external services.
// Install Playwright or set PLAYWRIGHT_MODULE to its module entry path.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { photo } from './photo-fixture.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(moduleName.startsWith('/') ? pathToFileURL(moduleName).href : moduleName);
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname === '/') {
    response.setHeader('content-type','text/html');
    response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/css/contributors.css"><link rel="stylesheet" href="/assets/css/author-profile-editor.css"><link rel="stylesheet" href="/assets/css/account.css"><style>*{box-sizing:border-box}:root{--teal:#145452;--ink:#203333;--muted:#586968;--line:#d6e1da;--sans:Arial,sans-serif;--serif:Georgia,serif;--white:#fff}body{margin:0;padding:20px}main{max-width:1020px;margin:auto}header.test-account-header{position:sticky;top:0;z-index:30;display:flex;justify-content:flex-end;background:white;padding-bottom:12px}button{cursor:pointer}.btn{display:inline-block;padding:10px;border:1px solid #a9bfb6;border-radius:5px;background:white;color:#145452}.btn:disabled{opacity:.5}</style></head><body><header class="test-account-header"><div class="account-nav"><button type="button" class="account-toggle" aria-label="Account menu" aria-controls="account-panel" aria-expanded="false"><span class="account-avatar">SK</span></button><dialog id="account-panel" aria-label="Account"></dialog></div></header><main class="desk"><div id="mount"></div></main></body></html>');
    return;
  }
  const path = resolve(root, '.' + pathname);
  if (!path.startsWith(root + sep)) { response.writeHead(403).end(); return; }
  try {
    response.setHeader('content-type', ({'.js':'text/javascript','.css':'text/css'})[extname(path)] || 'text/plain');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0,'127.0.0.1',done));
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || undefined, args:['--no-sandbox']});
const errors = [];
const page = await browser.newPage({viewport:{width:1280,height:900}});
async function selectProfileSection(id) {
  const panel = page.locator('#account-panel');
  if (!await panel.evaluate(element => element.open)) {
    await panel.waitFor({state:'hidden'});
    await page.locator('.account-toggle').click();
  }
  const item = panel.locator('[data-settings-id="' + id + '"]');
  const groups = item.locator('xpath=ancestor::div[preceding-sibling::*[1][contains(@class, "account-group-toggle")]]');
  for (const group of await groups.all()) {
    const toggle = group.locator('xpath=preceding-sibling::*[1]');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  }
  await item.click();
  await panel.waitFor({state:'hidden'});
  assert.equal(await panel.isVisible(),false);
}
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.evaluate(async photo => {
    window.editorModule = await import('/assets/js/author-profile-editor.js');
    const {createAccountNavigation} = await import('/assets/js/settings-navigation.js?v=guided-1');
    window.navigation = createAccountNavigation({toggle:document.querySelector('.account-toggle'),panel:document.getElementById('account-panel'),
      account:{name:'Sara Khan',role:'Contributing author',photos:[],author:true,admin:false,owner:false,ready:true,profile:{handle:'sara'},publicUrl:'/authors/sara/'}});
    window.base = {photo,name:'Sara Khan',headline:'Policy researcher',bio:'Research and writing.',education:'Legacy education summary',
      details:{schemaVersion:2,contact:{professionalEmail:'private@example.org'},projects:[{title:'First project',description:'Project one'}]}};
    window.mount = (options={}) => {
      window.editor?.dispose();
      window.saved = [];
      window.dirty = false;
      window.mode = 'success';
      window.editor = window.editorModule.createAuthorProfileEditor({data:window.base,navigation:window.navigation,
        publishedArticles:[{url:'/blogs/coast/',title:'A changing coast'}],
        onDirty(value){window.dirty=value;},
        async onSave(data,submit){
          if (window.mode === 'conflict') throw Object.assign(new Error('Newer version'),{status:409});
          if (['deferred','deferred-error'].includes(window.mode)) {
            await new Promise(resolve=>{window.resolveSave=resolve;});
            if (window.mode === 'deferred-error') throw new Error('Connection interrupted');
          }
          window.saved.push({data,submit});
        }, ...options});
      document.getElementById('mount').replaceChildren(window.editor.form);
      const submit = document.createElement('button');submit.type='button';submit.className='btn';submit.textContent='Submit for review';
      submit.addEventListener('click',() => window.editor.save(true));
      window.editor.setSubmitControl(submit);
    };
    window.mount();
  },photo);
  assert.equal(await page.locator('.account-toggle').count(),1);
  assert.equal(await page.locator('dialog#account-panel').count(),1);
  assert.equal(await page.locator('.settings-nav-trigger, .settings-nav-dialog, .author-profile-editor-nav').count(),0);

  // A short visible path covers all required details without walking through
  // the optional sections. Contextual sections remain in the account menu.
  assert.equal(await page.locator('.author-profile-step[aria-current=step]').textContent(),'1Basics');
  assert.match(await page.locator('.author-profile-essentials').textContent(),/essential details are ready/);
  assert.equal(await page.getByRole('button',{name:'Submit for review',exact:true}).isVisible(),false);
  await page.getByRole('button',{name:'Continue to About you',exact:true}).click();
  assert.equal(await page.locator('#author-profile-about').isVisible(),true);
  assert.equal(await page.getByLabel('City or region',{exact:true}).isVisible(),false,'optional fields stay out of the required path');
  await page.getByRole('button',{name:'Review profile',exact:true}).click();
  assert.equal(await page.locator('#author-profile-review').isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Submit for review',exact:true}).isVisible(),true);
  assert.equal(await page.locator('.author-profile-required-review li.is-complete').count(),4);
  await selectProfileSection('basics');

  // Drafts retain legacy data and do not require the publication confirmation.
  await page.getByLabel('Public name *', {exact:true}).fill('Sara <script>alert(1)</script>');
  await page.waitForFunction(() => window.saved.length === 1);
  assert.equal(await page.evaluate(() => saved[0].data.education),'Legacy education summary');
  assert.equal(await page.evaluate(() => saved[0].data.details.contact.professionalEmail),'private@example.org');
  assert.equal(await page.evaluate(() => dirty),false);
  await page.getByRole('button',{name:'Preview public profile',exact:true}).click();
  assert.ok((await page.locator('#author-live-preview').textContent()).includes('<script>'));
  assert.equal(await page.locator('#author-live-preview script').count(),0);
  assert.ok(!(await page.locator('#author-live-preview').textContent()).includes('private@example.org'));

  // Showing structured education must never republish a hidden older summary.
  await selectProfileSection('background');
  await page.getByLabel('Show on public profile: legacy.education',{exact:true}).uncheck();
  const education = page.locator('.author-profile-collection').filter({has:page.getByRole('heading',{name:'Education',exact:true})});
  await education.getByRole('button',{name:'Add education',exact:true}).click();
  await education.getByLabel('Degree or qualification',{exact:true}).fill('Structured public degree');
  await education.getByLabel('Show this section on my public profile: education',{exact:true}).uncheck();
  await education.getByLabel('Show this section on my public profile: education',{exact:true}).check();
  assert.ok(!(await page.locator('#author-live-preview').textContent()).includes('Legacy education summary'));
  assert.ok((await page.locator('#author-live-preview').textContent()).includes('Structured public degree'));

  // Multiple records can be edited, reordered and individually hidden.
  await selectProfileSection('work');
  await page.getByRole('button',{name:'Add projects',exact:true}).click();
  const projects = page.locator('.author-profile-collection').filter({has:page.getByRole('heading',{name:'Projects',exact:true})});
  await projects.locator('.author-profile-entry').last().getByLabel('Project',{exact:true}).fill('Second project');
  await projects.locator('.author-profile-entry').last().getByRole('button',{name:'Move up',exact:true}).click();
  assert.equal(await page.evaluate(() => editor.collect(false).details.projects[0].title),'Second project');
  await projects.locator('.author-profile-entry').first().getByLabel('Show this entry on my public profile',{exact:true}).uncheck();
  assert.ok(!(await page.locator('#author-live-preview').textContent()).includes('Second project'));
  assert.ok((await page.locator('#author-live-preview').textContent()).includes('First project'));

  // Featured writing uses titles and selected articles, not manually typed paths.
  const featured = page.locator('.author-profile-optional-group').filter({has:page.getByText('Featured articles · choose up to three',{exact:true})});
  await featured.locator('summary').click();
  await featured.getByLabel('Featured article 1',{exact:true}).selectOption('/blogs/coast/');
  assert.deepEqual(await page.evaluate(() => editor.collect(false).details.featuredArticles),['/blogs/coast/']);
  assert.equal(await page.evaluate(() => {try{editor.collect(true);return '';}catch(error){return error.message;}}),'Confirm the public information before submitting.');
  await page.getByLabel('I confirm these details are accurate', {exact:false}).check();
  assert.equal(await page.evaluate(() => !!editor.collect(true).name),true);

  // Changing a field clears the previous publication confirmation.
  await selectProfileSection('basics');
  await page.getByLabel('Professional headline *',{exact:true}).fill('Researcher and author');
  assert.equal(await page.evaluate(() => document.getElementById('author-profile-confirm').checked),false);

  // An in-flight save must not claim that newer edits are already saved.
  await page.evaluate(() => {window.mode='deferred';window.editor.save(false);});
  await page.waitForFunction(() => !!window.resolveSave);
  await page.getByLabel('Professional headline *',{exact:true}).fill('Newer unsaved headline');
  await page.evaluate(() => {window.mode='success';window.resolveSave();window.resolveSave=null;});
  assert.equal(await page.evaluate(() => dirty),true);
  await page.waitForFunction(() => window.saved.at(-1)?.data.headline === 'Newer unsaved headline');
  assert.equal(await page.evaluate(() => dirty),false);

  // The normal 1.4s debounce must not save the same revision a second time
  // after the in-flight write has already scheduled its shorter follow-up.
  const afterFollowUp = await page.evaluate(() => saved.length);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => saved.length), afterFollowUp);

  // Submitting freezes the exact reviewed snapshot; failures restore editing.
  await selectProfileSection('review');
  await page.getByLabel('I confirm these details are accurate',{exact:false}).check();
  await page.evaluate(() => {window.mode='deferred';window.submissionPromise=window.editor.save(true);});
  await page.waitForFunction(() => !!window.resolveSave);
  assert.equal(await page.evaluate(() => editor.form.inert),true);
  await page.evaluate(() => {window.mode='success';window.resolveSave();window.resolveSave=null;});
  assert.equal(await page.evaluate(() => window.submissionPromise),true);
  assert.equal(await page.evaluate(() => editor.form.inert),false);
  await page.evaluate(() => {window.mode='deferred-error';window.submissionPromise=window.editor.save(true);});
  await page.waitForFunction(() => !!window.resolveSave);
  assert.equal(await page.evaluate(() => editor.form.inert),true);
  await page.evaluate(() => {window.resolveSave();window.resolveSave=null;});
  assert.equal(await page.evaluate(() => window.submissionPromise),false);
  assert.equal(await page.evaluate(() => editor.form.inert),false);
  await selectProfileSection('basics');

  // A conflict stops automatic writes, preserves values and offers recovery.
  await page.evaluate(() => {window.mode='conflict';});
  await page.getByLabel('Professional headline *',{exact:true}).fill('Keep this unsaved value');
  await page.evaluate(() => editor.save(false));
  assert.equal(await page.getByRole('button',{name:'Download unsaved profile',exact:true}).isVisible(),true);
  assert.equal(await page.getByLabel('Professional headline *',{exact:true}).inputValue(),'Keep this unsaved value');
  const savedCount = await page.evaluate(() => saved.length);
  await page.getByLabel('Professional headline *',{exact:true}).fill('Still here');
  await page.waitForTimeout(1600);
  assert.equal(await page.evaluate(() => saved.length),savedCount);

  // An admin can review complete legacy details without a mandatory new photo.
  await page.evaluate(() => {window.mount({data:{name:'Legacy author',headline:'Writer',bio:'Biography'},autosave:false,requirePhoto:false,photoEditable:false,onSave:undefined});});
  await selectProfileSection('review');
  await page.getByLabel('I confirm these details are accurate',{exact:false}).check();
  assert.equal(await page.evaluate(() => editor.collect(true).name),'Legacy author');

  // Mobile navigation and long-form sections fit without horizontal overflow.
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(() => window.mount({autosave:false}));
  await selectProfileSection('about');
  const optional = page.locator('.author-profile-optional-group').filter({has:page.getByText('Your introduction · 0 added',{exact:true})});
  assert.equal(await optional.getAttribute('open'),null);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.PROFILE_SCREENSHOT) await page.screenshot({path:process.env.PROFILE_SCREENSHOT,fullPage:true});

  // A deep scroll in one section must not hide the next section's heading.
  await optional.locator('summary').click();
  await page.evaluate(() => {
    document.documentElement.style.scrollPaddingTop = '96px';
    window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
  });
  assert.ok(await page.evaluate(() => window.scrollY > 400));
  await selectProfileSection('recognition');
  const headingPosition = await page.locator('#author-profile-recognition > h3').evaluate(heading => {
    const rect = heading.getBoundingClientRect();
    return {top:rect.top,bottom:rect.bottom,focused:document.activeElement === heading,viewport:window.innerHeight};
  });
  assert.equal(headingPosition.focused,true);
  assert.ok(headingPosition.top >= 96 && headingPosition.bottom <= headingPosition.viewport,
    'selected heading is visible below the sticky publication header');
  assert.equal(await page.evaluate(() => editor.collect(false).name),'Sara Khan');

  // New applicants get actionable required-field guidance; a failed optional
  // field never silently saves or sends them to another section while typing.
  await page.evaluate(() => window.mount({data:{},autosave:false}));
  assert.match(await page.locator('.author-profile-essentials').textContent(),/0 of 4/);
  await page.locator('.author-profile-step').last().click();
  assert.equal(await page.locator('.author-profile-required-review li:not(.is-complete)').count(),4);
  await page.getByRole('button',{name:'Submit for review',exact:true}).click();
  assert.equal(await page.getByLabel('Public name *',{exact:true}).getAttribute('aria-invalid'),'true');
  assert.equal(await page.getByLabel('Public name *',{exact:true}).evaluate(input=>input===document.activeElement),true);
  await page.getByLabel('Public name *',{exact:true}).fill('New applicant');
  assert.equal(await page.getByLabel('Public name *',{exact:true}).getAttribute('aria-invalid'),null);
  assert.match(await page.locator('.author-profile-essentials').textContent(),/1 of 4/);
  await page.evaluate(() => window.mount({autosave:false}));
  await selectProfileSection('connect');
  const contact = page.locator('.author-profile-optional-group').filter({has:page.getByText('Professional contact · 1 added',{exact:true})});
  await contact.locator('summary').click();
  await page.getByLabel('Public professional email',{exact:true}).fill('invalid-email');
  assert.equal(await page.evaluate(() => editor.save(false)),false);
  assert.equal(await page.locator('#author-profile-connect').isVisible(),true);
  assert.equal(await page.evaluate(() => saved.length),0);
  await page.getByRole('button',{name:'Check this field',exact:true}).click();
  assert.equal(await page.getByLabel('Public professional email',{exact:true}).evaluate(input=>input===document.activeElement),true);
  await page.getByLabel('Public professional email',{exact:true}).fill('writer@example.org');
  assert.equal(await page.evaluate(() => editor.save(false)),true);
  for (const width of [320,390,768,1280]) {
    await page.setViewportSize({width,height:844});
    await selectProfileSection('basics');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),'guided profile fits '+width);
  }
  assert.deepEqual(errors,[]);
  console.log('Profile editor browser checks passed: guided required path, review-only submission, actionable validation, autosave, legacy data, privacy, safe preview, repeaters, featured writing, confirmation, conflicts and responsive layout.');
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
