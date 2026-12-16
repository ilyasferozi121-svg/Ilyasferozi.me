import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { matchesRules, checkRules } from './check-rules.mjs';
import { rulesForOwner } from '../../assets/js/contributor-firebase.js';
import { digest } from '../../assets/js/contributor-data.js';

test('Compare active rules and owner without accepting a second file or unrelated access',async()=>{
  const template = await readFile(new URL('../../assets/desk.rules',import.meta.url),'utf8');
  const hash = await digest('reviewer/testOwner');
  const content = rulesForOwner(template,'testOwner');
  assert.ok(matchesRules([{content:content.replaceAll('\n','\r\n')}],template,hash));
  assert.ok(!matchesRules([{content}],template,await digest('reviewer/anotherOwner')));
  assert.ok(!matchesRules([{content:content.replace('if owner()', 'if true')}],template,hash));
  assert.ok(!matchesRules([{content},{content}],template,hash));
  assert.ok(!matchesRules([{content:template}],template,hash));
});
test('Rules release check is read-only and preserves credential and response privacy',async()=>{
  await assert.rejects(checkRules('example',async (url, options)=>{
    assert.equal(url,'https://firebaserules.googleapis.com/v1/projects/my-website-86ff5/releases/cloud.firestore');
    assert.equal(options.redirect,'error');
    assert.equal(options.method,undefined);
    return new Response('private details',{status:403});
  }),{message:'Firebase Rules API returned HTTP 403.'});
  await assert.rejects(checkRules('example',async()=>Response.json({rulesetName:'projects/unexpected/rulesets/123'})),
    /Unexpected ruleset reference/);
});
