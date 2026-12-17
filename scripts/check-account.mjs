import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountFor, articleGroups, quickLinks } from '../assets/js/account-model.js';
import { photo } from './photo-fixture.mjs';

const googlePhoto = 'https://lh3.googleusercontent.com/a/example';
const member = { login:'Sara', photo:googlePhoto, owner:false, admin:false };
const approvedProfile = { handle:'sara-khan', data:{ name:'Sara Khan', photo } };
const urls = account => quickLinks(account).map(([,url]) => url);

test('only approved contributors get author links and the published picture', () => {
  const applicant = accountFor({ user:member, unified:true });
  assert.equal(applicant.role, 'Applicant');
  assert.deepEqual(applicant.photos, [googlePhoto]);
  assert.deepEqual(urls(applicant), ['/profile/', '/contribute/#profile']);

  const author = accountFor({ user:member, unified:true, approvedProfile });
  assert.equal(author.name, 'Sara Khan');
  assert.equal(author.role, 'Contributing author');
  assert.deepEqual(author.photos, ['data:image/jpeg;base64,' + photo, googlePhoto]);
  assert.equal(author.publicUrl, '/authors/sara-khan/');
  assert.ok(urls(author).includes('/contribute/#new'));
  assert.ok(!urls(author).some(url => /^\/(write|admin)\//.test(url)));
});

test('invalid profile addresses and unrelated image hosts are ignored', () => {
  const user = { ...member, photo:'https://lh3.googleusercontent.com.example.com/image' };
  const account = accountFor({ user, unified:true, approvedProfile:{...approvedProfile,handle:'../admin'} });
  assert.equal(account.publicUrl, '');
  assert.equal(account.author, false);
  assert.deepEqual(account.photos, []);
  const old = accountFor({user:member, unified:true, approvedProfile:{handle:'sara',data:{photo:'broken'}}});
  assert.deepEqual(old.photos, [googlePhoto]);
});

test('an administrator keeps their byline and the owner keeps the site portrait', () => {
  const user = { ...member, admin:true };
  const admin = accountFor({ user, unified:true, approvedProfile });
  assert.equal(admin.role, 'Administrator');
  assert.ok(admin.author);
  assert.ok(urls(admin).includes('/admin/'));
  assert.ok(urls(admin).includes('/contribute/#review'));
  assert.ok(urls(admin).includes('/authors/sara-khan/'));

  const owner = { ...user, owner:true };
  const account = accountFor({ user:owner, unified:true, approvedProfile });
  assert.equal(account.role, 'Owner');
  const publication = accountFor({ user:owner, unified:true }, 'https://ilyasferozi.me/');
  assert.equal(publication.publicUrl, 'https://ilyasferozi.me/');
  assert.ok(urls(publication).includes('/admin/'));
  assert.equal(account.publicUrl, '/');
  assert.equal(account.author, false);
  assert.match(account.photos[0], /^\/source-assets\/portrait\//);
  assert.deepEqual(urls(accountFor({user:owner})), ['/profile/', '/admin/', '/']);
});

test('drafts, submissions and feedback reflect the review state', () => {
  const application = {kind:'profile', status:'changes', feedback:'Replace photo'};
  const [draft,edit,pending,approved] = ['draft','changes','pending','approved'].map(status => ({kind:'post',status}));
  edit.feedback = 'Add sources';
  const groups = articleGroups([application,draft,edit,pending,approved]);
  assert.deepEqual(groups.drafts, [draft,edit]);
  assert.deepEqual(groups.submissions, [edit,pending,approved]);
  assert.deepEqual(groups.feedback, [application,edit]);
});
