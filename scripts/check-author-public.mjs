import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {scalarGroups, collectionSpecs} from '../assets/js/author-profile-data.js';
import {matchingRecords, orderedRecords, recordsPage} from '../assets/perspectives/authors.js';

test('public profile field labels match the complete validated author catalog', async () => {
  const catalog = JSON.parse(await readFile(new URL('../_data/author_profile.json',import.meta.url),'utf8'));
  assert.deepEqual(catalog,{groups:scalarGroups,collections:collectionSpecs});
});

test('author writing filters intersect search, subject and tag without mutating articles', () => {
  const records = [
    {search:'Coastal Cities',domain:'Climate',tags:['Policy'],date:'2025-01-01'},
    {search:'Coastal Communities',domain:'Society',tags:['Research'],date:'2025-02-01'},
    {search:'Trade Policy',domain:'Economy',tags:['Policy'],date:'2024-01-01'}
  ];
  assert.deepEqual(matchingRecords(records,{query:'COASTAL',domain:'Climate',tag:'Policy'}),[records[0]]);
  assert.deepEqual(matchingRecords(records,{query:'coastal cities'}),[records[0]]);
  assert.deepEqual(matchingRecords(records,{domain:'Climate',tag:'Research'}),[]);
  assert.deepEqual(orderedRecords(records),[records[1],records[0],records[2]]);
  assert.deepEqual(orderedRecords(records,'oldest'),[records[2],records[0],records[1]]);
  assert.equal(records[0].search,'Coastal Cities');
});

test('writing pagination handles empty, final and out-of-range pages', () => {
  assert.deepEqual(recordsPage([]),{items:[],page:1,count:1});
  const records=Array.from({length:20},(_,i)=>i);
  assert.deepEqual(recordsPage(records,3),{items:[18,19],page:3,count:3});
  assert.deepEqual(recordsPage(records,99),{items:[18,19],page:3,count:3});
  assert.equal(recordsPage(records,-3).page,1);
});
