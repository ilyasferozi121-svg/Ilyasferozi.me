import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMail } from './mail-templates.mjs';

const site = 'https://perspectives.ilyasferozi.me';
const article = site + '/blogs/essay-509c21ed-3f61-402d-9e15-81a9df76b3be/';

test('Every email includes its intended destination in both formats and excludes private metadata', () => {
  function check(options, path) {
    const mail = renderMail({...options, name:'Private writer', title:'Unpublished title', feedback:'Editor note'});
    assert.ok(mail.subject.includes('Perspectives'));
    assert.doesNotMatch(mail.subject, /[\r\n]/);
    assert.ok(mail.text.includes('\n' + site + path + '\n'));
    assert.deepEqual([...mail.html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]), [site + path]);
    assert.doesNotMatch(JSON.stringify(mail), /Private writer|Unpublished title|<img|<script/);
    assert.equal(mail.text.includes('Editor note'), ['changes','declined'].includes(options.type));
  }
  check({type:'welcome'}, '/publish/');
  for (const kind of ['profile','post']) {
    const desk = kind === 'post' ? '/profile/#submissions' : '/contribute/#profile';
    for (const type of ['submitted','changes','declined']) check({type,kind}, desk);
    check({type:'review',kind}, '/contribute/#review');
    check({type:'approved',kind}, kind === 'profile' ? '/contribute/#new' : desk);
  }
  check({type:'published',kind:'post',url:article}, article.slice(site.length));
});

test('Approval and live publication have distinct messages and links', () => {
  const approved = renderMail({type:'approved',kind:'post',url:article});
  const published = renderMail({type:'published',kind:'post',url:article});
  assert.match(approved.text,/when it goes live/);
  assert.ok(!approved.html.includes(article));
  assert.match(published.subject,/is live/);
  assert.throws(()=>renderMail({type:'published',kind:'profile',url:article}));
  for (const url of [undefined, 'https://example.org/', site + '.example.org/blogs/test/',
    site + '/blogs/../', site + '/blogs/%2f/', article + '?redirect=elsewhere',
    article + '" onclick="', article + '\n', article.replace('https:', 'http:')]) {
    assert.throws(()=>renderMail({type:'published',kind:'post',url}), /publication link/);
  }
  assert.throws(()=>renderMail({type:'unknown',kind:'profile'}));
  assert.throws(()=>renderMail({type:'submitted',kind:'unknown'}));
});

test('Decision emails keep multiline feedback in the body and escape editor markup', () => {
  for (const type of ['changes','declined']) {
    const feedback = 'Please check "A&B"\r\n<a href="unsafe">source</a>';
    const mail = renderMail({type,kind:'post',feedback});
    assert.doesNotMatch(mail.subject, /Please check/);
    assert.ok(mail.text.includes(feedback.replace('\r\n','\n')));
    assert.ok(mail.html.includes('&quot;A&amp;B&quot;<br>&lt;a href=&quot;unsafe&quot;&gt;source&lt;/a&gt;'));
    assert.doesNotMatch(mail.html, /<a href="unsafe"/);
    for (const invalid of [null, '  ', 'a'.repeat(801)]) {
      assert.throws(()=>renderMail({type,kind:'post',feedback:invalid}), /feedback/);
    }
  }
});
