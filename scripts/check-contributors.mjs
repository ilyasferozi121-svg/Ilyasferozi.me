import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photo } from './photo-fixture.mjs';
import { googlePublication, parseTags, submissionData, validate, validateDomains, validPhoto, profileFile } from '../assets/js/contributor-data.js';
import { GoogleDesk } from '../assets/js/contributor-firebase.js';

const profile = { photo, name:'Sara Khan', headline:'Policy researcher', bio:'Ocean governance', website:'https://example.com/' };
const uid = 'private-firebase-uid';

test('Google author profiles publish only approved fields and keep a stable identity', async () => {
  const data = { ...profile, email:'private@example.org', github_id:22, role:'admin' };
  const item = { kind:'profile', uid, data };
  const result = await googlePublication(item);
  assert.match(result.handle,/^sara-khan-[a-f0-9]{12}$/);
  assert.doesNotMatch(result.text, /private-firebase-uid|private@example|github_id|role:/);
  const renamed = await googlePublication({ ...item, data:{ ...profile, name:'Sara' } }, result);
  assert.equal(renamed.path,result.path);
  assert.match(renamed.text,/title: "Sara"/);
});

test('published articles require a profile and use the approved byline', async () => {
  const item = { kind:'post', uid, id:crypto.randomUUID(), updated:{ toDate:()=>new Date('2026-01-02') },
    data:{ title:'A changing coast', summary:'Research notes', body:'Field notes', domain:'Environment & Climate', topics:'Water Security, Pakistan', author_handle:'other' } };
  await assert.rejects(googlePublication(item),/approved profile/);
  await assert.rejects(googlePublication(item,{handle:'../test'}),/approved profile/);
  const result = await googlePublication(item,{handle:'sara'});
  assert.match(result.text,/author_handle: "sara"/);
  assert.match(result.text,/^domain: "Environment & Climate"$/m);
  assert.match(result.text,/^tags: \["Water Security","Pakistan"\]$/m);
  assert.doesNotMatch(result.text,/other|private-firebase-uid/);
});

test('drafts may be incomplete, submissions need one domain and 1–5 distinct tags', () => {
  const legacy = {title:'Climate',summary:'Summary',body:'Text',topics:'Water   Security, PAKISTAN, pakistan, '};
  const draft = validate('post', legacy, false);
  assert.equal(draft.topics, 'Water Security,PAKISTAN');
  assert.equal(draft.domain, undefined);
  assert.throws(() => submissionData('post',draft), /domain/);
  const post = {...draft, domain:'Environment & Climate'};
  assert.deepEqual(submissionData('post',post),post);
  assert.deepEqual(parseTags('C#, C++, اسلام آباد, café,Cafe\u0301'), ['C#','C++','اسلام آباد','café']);
  for (const topics of [', ,','1,2,3,4,5,6','<tag>','...','X'.repeat(151)]) {
    assert.throws(() => submissionData('post',{...post,topics}), /tag|topics/);
  }
  assert.equal(submissionData('post',{...post,topics:'1,2,3,4,5,5'}).topics,'1,2,3,4,5');
  assert.throws(() => submissionData('post',{...post,domain:['Environment']}), /domain/);
  assert.deepEqual(validateDomains([' World  Affairs ', 'جنوبی ایشیا']), ['World Affairs','جنوبی ایشیا']);
  for (const list of [[],['Art','ART'],['<script>'],['*'],['X'.repeat(61)],['{{x}}']]) {
    assert.throws(() => validateDomains(list), /domain/);
  }
});

test('review requires the Firebase queue even during owner setup', async () => {
  const desk = new GoogleDesk({},{});
  desk.user = {admin:true,owner:true,id:'owner'};
  assert.equal(desk.publisher,undefined);
  assert.equal(desk.publishingDesk,undefined);
  assert.equal(desk.canPublish,false);
  await assert.rejects(desk.review({id:'profile-1'},'approved',''),/editor/);
});

test('pictures are required on submission, bounded, and safe for older profiles', () => {
  const { photo: oldPicture, ...legacy } = profile;
  assert.doesNotMatch(profileFile({handle:'sara'},legacy).text, /^photo:/m);
  assert.throws(() => submissionData('profile',legacy),/profile picture/);
  assert.equal(validPhoto(photo),true);
  for (const invalid of ['<svg/>','https://example.com/a.jpg', photo.repeat(20), 'abc',photo.slice(0,-4),null]) {
    assert.throws(() => validate('profile',{...legacy,photo:invalid},true),/Invalid profile picture/);
  }
  assert.ok(profileFile({handle:'sara'},profile).text.includes('photo: "' + oldPicture + '"'));
});
