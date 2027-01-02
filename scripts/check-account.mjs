import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deskPath, afterSignIn } from '../assets/js/desk-routes.js';
import { mayEditArticle, accountFor, articleGroups, accountDestinations } from '../assets/js/account-model.js';
import { photo } from './photo-fixture.mjs';
import { validJpeg, jpegPrefix, pictureLimit } from '../assets/js/account-data.js?v=auth-1';
import { validJpeg as articleJpeg, jpegPrefix as articlePrefix, pictureLimit as articleLimit } from '../assets/js/writing/markdown.js';
import { GoogleDesk } from '../assets/js/contributor-firebase.js';

const googlePhoto = 'https://lh3.googleusercontent.com/a/example';
const member = { login:'Sara', photo:googlePhoto, owner:false, admin:false };
const approvedProfile = { handle:'sara-khan', data:{ name:'Sara Khan', photo } };
const urls = account => accountDestinations(account).map(item => item.href);

test('lightweight portrait validation stays consistent with the bundled article validator', () => {
  assert.equal(jpegPrefix,articlePrefix);
  assert.equal(pictureLimit,articleLimit);
  for (const value of [photo, photo.slice(0,-4), photo.repeat(20), '<svg/>', 'abc', null, 'https://example.org/image.jpg']) {
    for (const limit of [20000,pictureLimit]) for (const squareOnly of [true,false])
      assert.equal(validJpeg(value,limit,squareOnly),articleJpeg(value,limit,squareOnly));
  }
});

test('a database-load failure does not finish sign-in while the Google popup is pending', async () => {
  let finishPopup;
  const failure = new Error('Database module unavailable');
  const desk = new GoogleDesk({
    signIn:() => new Promise(resolve => {finishPopup = resolve;}),
    async loadStore() {throw failure;}
  },{});
  let settled = false;
  const attempt = desk.signIn().catch(error => {settled = true; assert.equal(error,failure);});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled,false);
  finishPopup({uid:'writer'});
  await attempt;
  assert.equal(settled,true);
});

test('only approved contributors get author links and the published picture', () => {
  const applicant = accountFor({ user:member, unified:true });
  assert.equal(applicant.role, 'Applicant');
  assert.deepEqual(applicant.photos, [googlePhoto]);
  assert.deepEqual(urls(applicant), ['/profile/', '/profile/#settings', '/contribute/#profile']);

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
  assert.ok(urls(admin).includes('/contribute/#new'));
  assert.ok(urls(admin).includes('/profile/#drafts'));
  assert.deepEqual(urls(admin).filter(url => url.startsWith('/write/')), ['/write/#drafts']);
  assert.ok(urls(admin).includes('/contribute/#review'));
  assert.ok(urls(admin).includes('/authors/sara-khan/'));

  const owner = { ...user, owner:true };
  const account = accountFor({ user:owner, unified:true, approvedProfile });
  assert.equal(account.role, 'Owner');
  assert.ok(urls(account).includes('/write/#new'));
  assert.ok(!urls(account).includes('/contribute/#new'));
  const publication = accountFor({ user:owner, unified:true }, 'https://ilyasferozi.me/');
  assert.equal(publication.publicUrl, 'https://ilyasferozi.me/');
  assert.ok(urls(publication).includes('/admin/'));
  assert.equal(account.publicUrl, '/');
  assert.equal(account.author, false);
  assert.match(account.photos[0], /^\/source-assets\/portrait\//);
  assert.deepEqual(urls(accountFor({user:owner})), ['/profile/', '/profile/#settings', '/admin/', '/']);
});

test('every account gets personal settings while publication settings stay with ready administrators', () => {
  for (const ready of [false, true]) {
    for (const [admin, owner, author] of [[false,false,false], [false,false,true], [true,false,false], [true,false,true], [true,true,false]]) {
      const items = accountDestinations({ready,admin,owner,author});
      assert.deepEqual(items.find(item => item.id === 'preferences'), {
        group:'Account', id:'preferences', label:'Account settings', href:'/profile/#settings', heading:undefined
      });
      assert.equal(items.filter(item => item.id === 'preferences').length,1);
      const publication = items.find(item => item.id === 'settings');
      assert.equal(Boolean(publication),ready && admin);
      if (publication) {
        assert.equal(publication.href,'/admin/#settings');
        assert.equal(publication.label,'Publication settings');
        assert.equal(publication.heading,'Publication settings');
      }
    }
  }
  const application = accountDestinations({ready:true,admin:false,owner:false,author:false})
    .find(item => item.id === 'application');
  assert.equal(application.group,'Getting started');
  assert.equal(application.label,'Author application');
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

test('only safe destinations for the signed-in role are restored', () => {
  const editor = {ready:true, admin:true, author:true};
  const owner = {...editor, owner:true, author:false};
  for (const value of ['//example.org','https://example.org','/admin/../write/','/not-a-tool/','/profile/'])
    assert.equal(afterSignIn(value, owner), '');
  assert.equal(deskPath('/admin/?security&token=private#settings'),'/admin/?security#settings');
  assert.equal(deskPath('/write/?article=//example.org#unknown'),'/write/');
  assert.equal(deskPath('/contribute/?token=private#profile/background'),'/contribute/#profile/background');
  assert.equal(afterSignIn('/contribute/#profile/work', {ready:true,author:true}),'/contribute/#profile/work');
  assert.equal(afterSignIn('/contribute/#desk', editor),'/contribute/#desk');
  assert.equal(deskPath('/contribute/#profile/unknown'),'/contribute/');
  assert.equal(deskPath('/contribute/#profile/../../admin'),'/contribute/');
  assert.equal(afterSignIn('/write/#new', owner),'/write/#new');
  assert.equal(afterSignIn('/write/#new', editor),'/contribute/#new');
  assert.equal(afterSignIn('/admin/#admins', editor),'/admin/');
  assert.equal(afterSignIn('/contribute/#new',{ready:true}),'/contribute/#profile');
  assert.equal(afterSignIn('/admin/',{ready:true,author:true}),'');
});

test('independent editors can manage only other identified authors', () => {
  const editor = {user:{admin:true,id:'editor'},approvedProfile};
  assert.equal(mayEditArticle(editor, 'sara-khan'),false);
  assert.equal(mayEditArticle(editor, 'peer', 'editor'),false);
  assert.equal(mayEditArticle(editor, ''),false);
  assert.equal(mayEditArticle(editor, 'peer'),true);
  assert.equal(mayEditArticle({user:{owner:true}}, ''),true);
});
