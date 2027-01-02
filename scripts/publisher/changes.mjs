import { createHash } from 'node:crypto';
import '../../assets/js/editor-content.js';
import '../../assets/js/editor-media.js';
import { digest, googlePublication, profileFile, submissionData, validHandle, validate, validateDomains } from '../../assets/js/contributor-data.js';
import { mediaPictures } from '../../assets/js/article-media.js';
import { publicProfileSections } from '../../assets/js/author-profile-data.js';
import { Conflict } from './storage.mjs';

const content = globalThis.IlyasEditorContent;
const media = globalThis.EditorMedia;
const domainFile = '_data/domains.json';
async function currentDomains(snapshot) {
  return validateDomains(JSON.parse(await snapshot.text(domainFile)));
}
const post = /^_posts\/(\d{4}-\d\d-\d\d)-([\p{L}\p{N}_-]+)\.(md|markdown|html)$/u;
const picture = /^source-assets\/blog\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-f0-9-]{36}(?:-\d{2,5}w)?\.(jpg|png|gif|webp)$/;
function check(ok, message = 'Invalid publication request.') {
  if (!ok) throw new Conflict(message);
}
function clean(value, regex) {
  check(typeof value === 'string' && regex.test(value));
  return value;
}
const uid = value => clean(value,/^[\w-]{1,128}$/);
export const blobSHA = text => createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex');
function expected(snapshot,path,sha) {
  check((sha === null || /^[0-9a-f]{40}$/.test(sha)) && (snapshot.files.get(path) || null) === sha,
    'The published file changed. Refresh and review the latest version.');
}
// Sibling routes are reserved generated stubs. A matching parent SHA alone
// cannot authorize overwriting an unrelated file at one of these paths.
async function profilePageChanges(snapshot, handle, pages) {
  const allowed = new Set(['layout','page_id','author_handle','author_profile_page','profile_section','title','permalink']);
  const changes = [];
  for (const section of publicProfileSections) {
    const path = 'author-pages/' + handle + '/' + section + '.html';
    const page = pages?.find(page => page.path === path);
    if (snapshot.files.has(path)) {
      const original = await snapshot.text(path);
      const header = /^---\r?\n([\s\S]*?)\r?\n---\s*$/.exec(original)?.[1];
      const fields = {};
      let managed = Boolean(header);
      for (const line of header?.split(/\r?\n/) || []) {
        const match = /^([a-z_]+): (.+)$/.exec(line);
        if (!match || !allowed.has(match[1]) || Object.hasOwn(fields,match[1])) { managed = false; break; }
        try { fields[match[1]] = JSON.parse(match[2]); }
        catch { managed = false; break; }
      }
      check(managed && fields.author_profile_page === true && fields.layout === 'author-section'
        && fields.author_handle === handle && fields.profile_section === section
        && fields.permalink === '/authors/' + handle + '/' + section + '/',
      'An author section page was customized. Ask the owner to review it before publishing.');
    } else if (!page) continue;
    changes.push(page || { path });
  }
  return changes;
}
export async function privileges(db, actor, ownerHash) {
  uid(actor);
  const owner = await digest('reviewer/'+actor) === ownerHash;
  const account = await db.read('deskAccounts/'+actor);
  const profile = await db.read('deskProfiles/'+actor);
  check(account && !account.data.blocked && !profile?.data.status && (owner || (account.data.role === 'admin' && validHandle(profile?.data.handle))),
    'Publishing access has changed. Ask the owner to review this action.');
  return { owner, profile:profile?.data };
}

// Classify the exact Git revision, never the form fields or the file extension.
// Only explicit guest bylines written by the publisher grant guest editing access.
function guestCredit(text) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
  const lines = header?.split(/\r?\n/).filter(line => /^author_(handle|credit):/.test(line));
  if (lines?.length !== 1) return null;
  const match = /^(author_handle|author_credit): (.+)$/u.exec(lines[0]);
  if (!match) return null;
  const [, field, raw] = match;
  try {
    const value = JSON.parse(raw);
    if (field === 'author_handle' && validHandle(value)) return {handle:value};
    if (field === 'author_credit' && typeof value === 'string' && value.trim()) return {credit:value};
  } catch { /* Unknown metadata is owner-only. */ }
  return null;
}

async function article(snapshot,p,original,created) {
  const [,date,slug,format] = clean(p.path,post).match(post);
  check(format !== 'html');
  const v = p.values;
  check(typeof v?.title === 'string' && v.title.length <= 180 && typeof v.body === 'string' && v.body.length <= 200000);
  check(Object.values(v).every(x=>['string','number','boolean'].includes(typeof x)));
  check(v.date === date && new Date(date+'T00:00:00Z').toISOString().startsWith(date)
    && date <= new Date(created.getTime()+18000000).toISOString().slice(0,10), 'Invalid publication date.');
  // Repository metadata is trusted only from the exact revision being edited.
  const parsed = original && content.parsePost(original);
  const lines = parsed?.frontmatterLines || [];
  // Older queued drafts omit domain. Preserve the published selection even
  // after retirement, and check new choices against the same Git snapshot.
  if (Object.hasOwn(v,'domain') && (!parsed || v.domain !== parsed.values.domain)) {
    check(typeof v.domain === 'string' && v.domain && (await currentDomains(snapshot)).includes(v.domain),
      'Choose a current domain. Refresh the article and try again.');
  }
  check(!content.checkContent(v).some(w=>w.severity === 'error'), 'Run article checks and fix the marked problems.');
  if (parsed) check(v.slug === (parsed.values.slug || slug), 'The article URL cannot be changed.');
  else {
    check(slug === v.slug && content.slugify(slug) === slug);
    check(![...snapshot.files.keys()].some(path => content.slugify(path.match(post)?.[2] || ' ') === slug && post.test(path)),
      'This URL is already in use. Choose another article address.');
  }
  // No executable Liquid, raw HTML or arbitrary kramdown attributes from the desk.
  const plain = v.body.replace(/\{:(?:\s+(?:width|height)="\d{1,5}"|\s+(?:sizes|srcset)="[a-zA-Z0-9 :/.%(),_-]+")+\s*\}/g,'');
  check(!/<[!/?a-z]|\{[%{:|]|(?:javascript|vbscript)\s*:|\(\s*data\s*:/i.test(plain),
    'Use Markdown without raw HTML, scripts, or template tags.');
  check(!v.cover_srcset || /^[\w :/.%(),-]+$/.test(v.cover_srcset));
  const text = content.serializePost({...v, last_modified_at:''}, {
    originalFrontmatter:lines, lastModifiedAt:parsed ? created.toISOString() : ''
  });
  return {path:p.path,text};
}

async function image(db,snapshot,id,p) {
  const path = clean(p.path,picture);
  expected(snapshot,path,null);
  check(Number.isInteger(p.count) && p.count >= 1 && p.count <= 11);
  const parts = [];
  for (let i=0; i<p.count; i++) {
    const part = await db.read('deskJobs/'+id+'/parts/'+i);
    check(part && typeof part.data.content === 'string' && part.data.content.length <= 400000);
    parts.push(part);
  }
  const b64 = parts.map(v=>v.data.content).join('');
  const bytes = Buffer.from(b64,'base64');
  const format = media.identify(bytes);
  check(bytes.length <= 3145728 && bytes.toString('base64') === b64 && format && path.endsWith('.'+format.extension));
  const size = media.headerDimensions(bytes,format);
  if (size) media.checkDimensions(size.width,size.height);
  return {target:'portfolio', changes:[{path,bytes}], finish:parts.map(part=>({path:part.path}))};
}

export async function planChanges(db,snapshot,job,ownerHash) {
  const {kind,payload:p,actor,created} = job.data;
  const id = job.path.split('/')[1];
  const editor = await privileges(db,actor,ownerHash);
  let changes = [], finish = [], targetSite = 'perspectives', notice;
  if (kind === 'picture') return image(db,snapshot,id,p);
  if (kind === 'domains') {
    const previous = await currentDomains(snapshot);
    check(JSON.stringify(p.previous) === JSON.stringify(previous),
      'The domain list changed. Refresh Settings and review the latest list.');
    const domains = validateDomains(p.domains);
    check(JSON.stringify(domains) !== JSON.stringify(previous), 'The domain list is unchanged.');
    changes.push({path:domainFile,text:JSON.stringify(domains,null,2)+'\n'});
  } else if (kind === 'article' || kind === 'delete') {
    const path = clean(p.path,post);
    expected(snapshot,path,p.sha);
    const original = p.sha ? await snapshot.text(path) : null;
    const byline = guestCredit(original);
    if (!byline) targetSite = 'portfolio';
    if (!editor.owner) {
      check(p.sha, 'Submit your own articles for independent review.');
      check(byline, 'Only the owner can change personal writing.');
      // An unlinked credit cannot establish independent authorship.
      check(byline.handle && byline.handle !== editor.profile.handle,
        'Another editor must change or remove this article.');
    }
    if (kind === 'delete') {
      check(p.sha && p.confirm === path.slice(7));
      changes.push({path});
    } else {
      changes.push(await article(snapshot,p,original,created));
      const assets = changes[0].text.match(/source-assets\/blog\/\d{4}\/\d\d\/[a-f0-9-]{36}(?:-\d+w)?\.(?:jpg|png|gif|webp)/g) || [];
      for (const asset of assets) check(snapshot.files.has(asset),'A picture is still pending. Retry after it is published.');
    }
  } else if (kind === 'review' || kind === 'guest') {
    const ref = 'deskSubmissions/'+clean(p.id,/^[\w-]{1,150}$/);
    const record = await db.read(ref);
    const row = record?.data;
    const edit = kind === 'guest';
    check(row && row.uid !== actor && row.version === p.version && (edit ? row.kind === 'post' && row.status === 'approved'
      : row.status === 'publishing' && row.event === id), 'This submission is no longer pending.');
    const target = uid(row.uid);
    const account = await db.read('deskAccounts/'+target);
    const profile = await db.read('deskProfiles/'+target);
    check(account && !account.data.blocked && !profile?.data.status, 'Author access has changed.');
    check(['profile','post'].includes(row.kind));
    // An approval may correct the two classification fields only. Never use
    // an editor-supplied title, body, byline or author ID in the review job.
    let source = edit ? p.data : row.data;
    // Old clients and in-flight reviews predate the optional profile catalog.
    // Retain the last approved details unless the reviewed snapshot supplies it.
    if (row.kind === 'profile' && source?.details === undefined && profile?.data.data?.details)
      source = { ...source, details: profile.data.data.details };
    const taxonomy = !edit && row.kind === 'post' && p.taxonomy;
    if (row.kind === 'post' && !taxonomy && !source?.domain) {
      throw new Conflict('Review this article again and choose a domain and tags before publishing.');
    }
    const data = submissionData(row.kind, taxonomy
      ? {...source, domain:taxonomy.domain, topics:taxonomy.topics} : source);
    if (row.kind === 'post') {
      check((await currentDomains(snapshot)).includes(data.domain),
        'Choose a current domain. Refresh the article and try again.');
    }
    const date = edit ? row.publicationDate || row.updated : row.updated;
    let photos;
    if (row.kind === 'post' && row.data.mediaVersion) {
      const stored = await db.read(ref + '/media/current');
      data.mediaVersion = row.data.mediaVersion;
      photos = mediaPictures(data,stored?.data);
    }
    const file = await googlePublication({ ...row,id:p.id,data,updated:{toDate:()=>date} },profile?.data,created,photos);
    if (row.kind === 'post' && !editor.owner)
      check(file.handle !== editor.profile.handle, 'Another editor must review your work.');
    if (edit) check(typeof p.sha === 'string');
    if (edit && !row.publicationDate) {
      const paths = [...snapshot.files.keys()].filter(path=>post.test(path) && path.endsWith('-essay-'+p.id+'.html'));
      check(paths.length === 1);
      file.path = paths[0];
    }
    expected(snapshot,file.path,edit ? p.sha : file.sha || null);
    if (edit) {
      check(guestCredit(await snapshot.text(file.path))?.handle === file.handle,
        'Guest article and author no longer match.');
    }
    // Only the approved renderer can emit an img tag. Give each JPEG a
    // stable URL in this article, including older inline-image submissions.
    if (row.kind === 'post') {
      const assets = new Map();
      file.text = file.text.replace(/<img src="data:image\/jpeg;base64,([A-Za-z0-9+/=]+)"/g, (_,encoded) => {
        const bytes = Buffer.from(encoded,'base64');
        const hash = createHash('sha256').update(bytes).digest('hex');
        const path = 'source-assets/blog/guest/' + p.id + '-' + hash + '.jpg';
        if (!snapshot.files.has(path)) assets.set(path,{path,bytes});
        return '<img loading="lazy" decoding="async" src="/' + path + '"';
      });
      changes.push(...assets.values());
    }
    changes.push(file);
    if (row.kind === 'profile') changes.push(...await profilePageChanges(snapshot,file.handle,file.pages));
    if (!edit) notice = {uid:target,kind:row.kind,submission:p.id,version:row.version+1};
    if (row.kind === 'profile') finish.push({
      path:'deskProfiles/'+target, time:profile?.time || null,
      data:{handle:file.handle,sha:blobSHA(file.text),data}
    });
    finish.push({path:ref,time:record.time,mask:true,data:{
      status:'approved',version:row.version+1,updated:new Date(),publicationDate:date,publicationPath:file.path,
      ...(row.kind === 'post' && {data})
    }});
  } else if (kind === 'profile' || kind === 'remove') {
    const target = uid(p.uid);
    const account = await db.read('deskAccounts/'+target);
    const record = await db.read('deskProfiles/'+target);
    check(account && record?.data.handle && target !== actor && await digest('reviewer/'+target) !== ownerHash);
    check(account.data.role === 'member', 'Demote this administrator before changing their public profile.');
    const {handle,sha} = record.data;
    check(validHandle(handle) && p.sha === sha);
    const path = '_authors/'+handle+'.html';
    expected(snapshot,path,sha);
    if (kind === 'profile') {
      const source = p.data?.details === undefined && record.data.data?.details
        ? { ...p.data, details: record.data.data.details } : p.data;
      const data = validate('profile',source,true);
      const file = profileFile({handle,sha,updated:created},data);
      changes.push(file, ...await profilePageChanges(snapshot,handle,file.pages));
      finish.push({...record,data:{...record.data,sha:blobSHA(file.text),data}});
    } else {
      check(p.confirm === handle && typeof p.removePosts === 'boolean');
      changes.push({path});
      changes.push(...await profilePageChanges(snapshot,handle));
      for (const path of snapshot.files.keys()) {
        if (!post.test(path)) continue;
        const text = await snapshot.text(path);
        if (guestCredit(text)?.handle !== handle) continue;
        const credit = 'author_credit: '+JSON.stringify(record.data.data.name);
        changes.push(p.removePosts ? {path} : {path,text:text.replace(/^author_handle: .*$/m,()=>credit)});
      }
      finish.push({...record,data:{status:'removed'}});
    }
  } else throw new Conflict('Unknown job type.');
  return {changes,finish,target:targetSite,notice};
}
