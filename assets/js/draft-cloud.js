import { documentRef, read } from './desk-access.js?v=profiles-2';
import { digest, Problem } from './account-data.js?v=auth-1';

const conflict = () => new Problem(409, 'A newer copy exists on another device. Download all drafts from Backups & recovery, then reload to compare your saved copy.');
const invalid = () => new Problem(409, 'Could not verify this draft library. Your local copy has been kept. Try again or download a recovery copy.');
const chunkSize = 360000;
const maxBytes = 20 * chunkSize;
const format = 'drafts-v1';
const partName = (id,i) => 'draft-' + id + '-' + i;
const validId = id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id);

// Keep the existing local JSON backup format. Only the private cloud storage
// separates the index (library order and selection) from each draft and its history.
function split(raw) {
  const metadata = JSON.parse(raw);
  const drafts = new Map();
  if ('drafts' in metadata) {
    if (!Array.isArray(metadata.drafts) || metadata.drafts.length > 100) throw invalid();
    for (const draft of metadata.drafts) {
      if (!validId(draft?.id) || drafts.has(draft.id)) throw invalid();
      drafts.set(draft.id,JSON.stringify(draft));
    }
    metadata.drafts = [];
  }
  return {metadata:JSON.stringify(metadata), drafts};
}

async function decompress(parts) {
  const stream = new Blob(parts.map(p=>p.bytes.toUint8Array())).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

async function loadLibrary(desk,path,header,previous) {
  const {entries,metadata} = header;
  if (!Array.isArray(entries) || entries.length > 100 || new Set(entries.map(e=>e.id)).size !== entries.length ||
      entries.some(e=> !validId(e.id) || !Number.isInteger(e.size) || e.size < 1 ||
        e.count !== Math.ceil(e.size/chunkSize) || !/^[a-f0-9]{64}$/.test(e.hash)) ||
      entries.reduce((total,e)=>total+e.size,0) > maxBytes) throw invalid();
  const library = JSON.parse(metadata);
  let local;
  try { if (previous) local = split(previous); } catch { /* Read a fresh copy instead. */ }
  const drafts = await Promise.all(entries.map(async ({id,hash,count}) => {
    // A warm browser normally needs just the index read. Verify every reused
    // draft against the server's digest, including when another tab was editing.
    let raw = local?.drafts.get(id);
    if (!raw || await digest(raw) !== hash) {
      const parts = await Promise.all(Array.from({length:count},(_,i)=>read(desk,...path,partName(id,i))));
      if (parts.some(part=>part?.hash !== hash)) throw conflict();
      raw = await decompress(parts);
      if (await digest(raw) !== hash) throw invalid();
    }
    const draft = JSON.parse(raw);
    if (draft.id !== id) throw invalid();
    return draft;
  }));
  if ('drafts' in library) library.drafts = drafts;
  else if (drafts.length) throw invalid();
  return JSON.stringify(library);
}

export function recoveryKeys(storage,key) {
  const keys = [];
  for (let name = key+'.conflict'; storage.getItem(name); name = key+'.conflict.'+keys.length) keys.push(name);
  return keys;
}

export class DraftCloud {
  constructor(desk, report, storage = localStorage) {
    this.desk = desk;
    this.storage = storage;
    this.report = report;
    this.key = 'ilyasferozi.library.v3.' + desk.user.id;
    this.path = ['deskAccounts', desk.user.id, 'library'];
    this.revision = '';
    this.records = new Map();
    this.running = null;
    this.pending = null;
  }
  async restore(parse) {
    const {desk,storage,key} = this;
    const previous = storage.getItem(key);
    const dirty = storage.getItem(key+'.pending');
    const header = await read(desk,...this.path,'current');
    this.revision = header?.revision || '';
    if (!header) {
      if (previous) { parse(previous); this.schedule(previous); }
      return;
    }
    if (!header.revision || typeof header.revision !== 'string') throw invalid();
    let remote;
    if (header.format === format) {
      remote = await loadLibrary(desk,this.path,header,previous);
      const {drafts} = split(remote);
      for (const entry of header.entries) this.records.set(entry.id,{entry,raw:drafts.get(entry.id)});
    } else {
      // Read the old single gzip snapshot. Migrate only inside the next
      // successful save, deleting numeric chunks in that same transaction.
      if (header.format || !Number.isInteger(header.count) || header.count < 1 || header.count > 20) throw invalid();
      const parts = await Promise.all(Array.from({length:header.count},(_,i)=>read(desk,...this.path,String(i))));
      if (parts.some(part=>part?.revision!==header.revision)) throw conflict();
      remote = await decompress(parts);
    }
    parse(remote);
    if (previous !== storage.getItem(key)) throw conflict();
    if (dirty && previous && previous !== remote) {
      if (dirty === format+':'+this.revision || (!header.format && dirty === this.revision)) {
        parse(previous);
        this.schedule(previous);
        return;
      }
      const copies = recoveryKeys(storage,key);
      if (!copies.some(name=>storage.getItem(name) === previous)) {
        storage.setItem(key+'.conflict'+(copies.length ? '.'+copies.length : ''),previous);
      }
      this.report('A local copy conflicted with the cloud version. Download the recovery copy from the library.',true);
    }
    storage.setItem(key,remote);
    storage.setItem(key+'.revision',this.revision);
    storage.removeItem(key+'.pending');
  }
  schedule(raw) {
    if (this.stopped) return;
    this.pending = raw;
    // A legacy page cannot treat a new-format pending copy as its own retry.
    this.storage.setItem(this.key+'.pending',format+':'+this.revision);
    this.report('Sync pending');
    if (!this.timer) this.timer = setTimeout(()=>this.flush(), 5000);
  }
  async save(raw) {
    const {desk,key,storage} = this;
    const {drafts,metadata} = split(raw);
    const records = new Map(), entries = [], writes = new Map();
    let total = 0;
    for (const [id,json] of drafts) {
      let record = this.records.get(id);
      if (record?.raw !== json) {
        const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
        const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        const count = Math.ceil(bytes.length / chunkSize);
        const hash = await digest(json);
        record = {entry:{id,hash,count,size:bytes.length},raw:json};
        for (let i=0;i<count;i++) writes.set(partName(id,i),{
          hash,bytes:desk.store.Bytes.fromUint8Array(bytes.subarray(i*chunkSize,(i+1)*chunkSize))
        });
      }
      total += record.entry.size;
      if (total > maxBytes) throw new Problem(400,'Cloud library full. Download a backup and remove unused drafts.');
      entries.push(record.entry);
      records.set(id,record);
    }
    if (this.stopped) return; // The pending marker allows recovery on the next sign-in.
    const revision = crypto.randomUUID();
    const ref = part => documentRef(desk,...this.path,String(part));
    // All changed parts, removals and the index commit together. Keep the
    // revision check even for a selection-only update from a stale browser.
    await desk.store.runTransaction(desk.db,async tx=>{
      const last = (await tx.get(ref('current'))).data();
      if ((last?.revision || '') !== this.revision) throw conflict();
      for (const [name,part] of writes) tx.set(ref(name),part);
      for (const [id,{entry}] of this.records) {
        const retained = records.get(id)?.entry.count || 0;
        for (let i=retained;i<entry.count;i++) tx.delete(ref(partName(id,i)));
      }
      for (let i=0;i<(last?.count || 0);i++) tx.delete(ref(i));
      // Old clients reject count=0 before trying to read numeric chunks.
      tx.set(ref('current'),{format,revision,count:0,metadata,entries,updated:desk.store.serverTimestamp()});
    });
    this.records = records;
    this.revision = revision;
    // Another tab can have a newer unsynced copy in the shared storage.
    if (storage.getItem(key) === (this.pending || raw)) {
      storage.setItem(key+'.revision',revision);
      if (this.pending) storage.setItem(key+'.pending',format+':'+revision);
      else storage.removeItem(key+'.pending');
    }
    this.report(this.pending?'Sync pending':'Synced to Google account');
  }
  async flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.running) await this.running;
    if (this.stopped || !this.pending) return;
    const raw = this.pending;
    this.pending = null;
    this.running = this.save(raw).catch(error=>{
      this.pending ||= raw;
      this.report(error instanceof Problem ? error.message : 'Saved on this device. Cloud sync failed. Check access and try again.',true);
    }).finally(()=>{ this.running = null; });
    return this.running;
  }
  close() { this.stopped = true; clearTimeout(this.timer); }
}
