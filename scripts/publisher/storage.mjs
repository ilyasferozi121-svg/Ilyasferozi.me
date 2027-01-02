// The runner receives short-lived tokens from GitHub Actions. Never log responses or request bodies.
export class Conflict extends Error {}
// Only fixed operation names and HTTP status codes may appear in Actions annotations.
export class PublisherError extends Error {}
export class RemoteError extends PublisherError {
  constructor(service, status) { super(service + ' returned HTTP ' + status); this.status = status; }
}
async function api(service, operation, token, url, method, body, optional) {
  const response = await fetch(url, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      ...(service === 'GitHub' && { Accept:'application/vnd.github+json', 'X-GitHub-Api-Version':'2022-11-28' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (optional && response.status === 404) return null;
  if (!response.ok) throw new RemoteError(service + ' ' + operation, response.status);
  return response.json();
}
const fromFields = fields => Object.fromEntries(Object.entries(fields || {}).map(([key, value]) => [key, decode(value)]));
function decode(v) {
  if (v.mapValue) return fromFields(v.mapValue.fields);
  if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('nullValue' in v) return null;
  return v.stringValue ?? v.booleanValue ?? v.doubleValue;
}
const fields = object => Object.fromEntries(Object.entries(object).map(([k,v]) => [k,encode(v)]));
function encode(v) {
  if (v === null) return { nullValue:null };
  if (v instanceof Date) return { timestampValue:v.toISOString() };
  if (Array.isArray(v)) return { arrayValue:{ values:v.map(encode) } };
  if (typeof v === 'object') return { mapValue:{ fields:fields(v) } };
  if (typeof v === 'boolean') return { booleanValue:v };
  if (Number.isSafeInteger(v)) return { integerValue:String(v) };
  if (typeof v === 'string') return { stringValue:v };
  throw new Error('Unsupported Firestore value');
}

export function firestore(project, token, host='https://firestore.googleapis.com') {
  const root = 'projects/' + project + '/databases/(default)/documents';
  const url = host + '/v1/' + root;
  const doc = d => d && ({ path:d.name.slice(root.length+1), time:d.updateTime, data:fromFields(d.fields) });
  function name(path) {
    if (!/^desk[A-Za-z]+\/[\w-]+(?:\/parts\/\d+|\/media\/current)?$/.test(path)) throw new Conflict('Invalid document path');
    return root + '/' + path;
  }
  return {
    async read(path) { return doc(await api('Firestore','read',token,host+'/v1/'+name(path),'GET',undefined,true)); },
    async query(collection, key, values, limit=100, op='IN') {
      const filter = key && { fieldFilter:{ field:{fieldPath:key}, op, value:encode(values) } };
      const result = await api('Firestore','query',token,url+':runQuery','POST',{
        structuredQuery:{ from:[{collectionId:collection}], ...(filter && {where:filter}), limit }
      });
      return result.filter(v=>v.document).map(v=>doc(v.document));
    },
    async write(...changes) {
      const writes = changes.map(({path,data,time,mask}) => ({
        ...(data ? { update:{name:name(path), fields:fields(data)} } : { delete:name(path) }),
        ...(mask && {updateMask:{fieldPaths:Object.keys(data)}}),
        ...(time !== undefined && {currentDocument: time ? {updateTime:time} : {exists:false}})
      }));
      const result = await api('Firestore','commit',token,url+':commit','POST',{writes});
      return result.writeResults;
    }
  };
}

export function github(token) {
  const url = 'https://api.github.com/repos/ilyasferozi121-svg/Ilyasferozi.me/';
  const request = (operation, path, method='GET', data) => api('GitHub',operation,token,url+path,method,data);
  return {
    async snapshot() {
      // Pin the file list and base tree to the same commit even if main advances.
      const head = await request('read main','commits/main');
      const root = head.commit.tree.sha;
      const {sha,tree,truncated} = await request('read tree','git/trees/'+root+'?recursive=1');
      if (truncated || sha !== root) throw new PublisherError('Incomplete or mismatched repository tree');
      const files = new Map(tree.filter(f=>f.type==='blob').map(f=>[f.path,f.sha]));
      return {
        head:head.sha, tree:sha, files,
        async text(path) {
          if (!files.has(path)) throw new Conflict('The file is missing. Refresh before retrying.');
          const blob = await request('read blob','git/blobs/'+files.get(path));
          if (blob.encoding !== 'base64' || blob.size > 1500000) throw new Conflict('Unsupported article size');
          return Buffer.from(blob.content,'base64').toString('utf8');
        }
      };
    },
    async prepare(snapshot, changes, job) {
      const tree = [];
      for (const {path,bytes,text} of changes) {
        const item = {path, mode:'100644', type:'blob'};
        if (bytes) item.sha = (await request('create blob','git/blobs','POST',{content:bytes.toString('base64'),encoding:'base64'})).sha;
        else if (text !== undefined) item.content = text;
        else item.sha = null;
        tree.push(item);
      }
      const next = await request('create tree','git/trees','POST',{base_tree:snapshot.tree,tree});
      return (await request('create commit','git/commits','POST',{
        message:'Editorial publication '+job, tree:next.sha, parents:[snapshot.head]
      })).sha;
    },
    async advance(sha) { await request('update main','git/refs/heads/main','PATCH',{sha,force:false}); },
    async contains(sha, branch='main') {
      if (!/^[a-f0-9]{40}$/.test(sha) || !(branch==='main'||/^[a-f0-9]{40}$/.test(branch))) throw new Error('Invalid commit');
      const result = await request('compare commits','compare/'+sha+'...'+branch+'?per_page=1');
      return ['identical','ahead'].includes(result.status);
    },
    async pages() { return request('read Pages build','pages/builds/latest'); },
    async perspectivesRevision() {
      // This file is public. Never forward either service credential to Pages.
      const response = await fetch('https://perspectives.ilyasferozi.me/revision.txt?check=' + Date.now(), {
        redirect:'error', signal:AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new RemoteError('Perspectives release check', response.status);
      const sha = (await response.text()).trim();
      if (!/^[a-f0-9]{40}$/.test(sha)) throw new PublisherError('Invalid Perspectives revision');
      return sha;
    }
  };
}
