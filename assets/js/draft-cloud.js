import { documentRef, read } from './desk-access.js?v=profiles-1';
import { Problem } from './contributor-data.js?v=profiles-1';

const conflict = () => new Problem(409, 'A newer copy exists on another device. Your local library is saved separately. Download it, then reload to open the cloud copy.');
const chunkSize = 360000;
// Revisions are part of the snapshot. A single transaction switches the entire
// library so readers can never combine two generations of draft chunks.
export class DraftCloud {
  constructor(desk, report, storage = localStorage) {
    this.desk = desk;
    this.storage = storage;
    this.report = report;
    this.key = 'ilyasferozi.library.v3.' + desk.user.id;
    this.path = ['deskAccounts', desk.user.id, 'library'];
    this.revision = '';
    this.running = null;
    this.pending = null;
  }
  async restore(parse) {
    const {desk,storage,key} = this;
    const previous = storage.getItem(key);
    const dirty = storage.getItem(key+'.pending');
    const header = await read(desk,...this.path,'current');
    this.revision = header?.revision || '';
    if (dirty && previous && dirty === (this.revision || 'new')) {
      this.schedule(previous);
      return;
    }
    if (header) {
      if (header.count < 1 || header.count > 20) throw new Problem(409,'Unsupported library size. Sign in again.');
      const parts = await Promise.all(Array.from({length:header.count},(_,i)=>read(desk,...this.path,String(i))));
      if (parts.some(part=>part?.revision!==header.revision)) throw conflict();
      const stream = new Blob(parts.map(p=>p.bytes.toUint8Array())).stream().pipeThrough(new DecompressionStream('gzip'));
      const remote = await new Response(stream).text();
      parse(remote);
      if (dirty && previous && previous !== remote) {
        storage.setItem(key+'.conflict',previous);
        this.report('A local copy conflicted with the cloud version. Download the recovery copy from the library.',true);
      }
      storage.setItem(key,remote);
      storage.setItem(key+'.revision',this.revision);
      storage.removeItem(key+'.pending');
    } else if (previous) {
      this.schedule(previous);
    }
  }
  schedule(raw) {
    if (this.stopped) return;
    this.pending = raw;
    this.storage.setItem(this.key+'.pending',this.revision || 'new');
    this.report('Sync pending');
    if (!this.timer) this.timer = setTimeout(()=>this.flush(), 5000);
  }
  async save(raw) {
    const {desk,key,storage} = this;
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const count = Math.ceil(bytes.length / chunkSize);
    if (count>20) throw new Problem(400,'Cloud library full. Download a backup and remove unused drafts.');
    const revision = crypto.randomUUID();
    const ref = part => documentRef(desk,...this.path,String(part));
    await desk.store.runTransaction(desk.db,async tx=>{
      const last = (await tx.get(ref('current'))).data();
      if ((last?.revision || '') !== this.revision) throw conflict();
      for (let i=0;i<count;i++) {
        tx.set(ref(i),{revision,bytes:desk.store.Bytes.fromUint8Array(bytes.subarray(i*chunkSize,(i+1)*chunkSize))});
      }
      for (let i=count;i<(last?.count || 0);i++) tx.delete(ref(i));
      tx.set(ref('current'),{revision,count,updated:desk.store.serverTimestamp()});
    });
    this.revision = revision;
    storage.setItem(key+'.revision',revision);
    if (this.pending) storage.setItem(key+'.pending',revision);
    else storage.removeItem(key+'.pending');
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
