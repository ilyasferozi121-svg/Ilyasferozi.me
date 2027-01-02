// A one-time, explicit merge on a private page. Public reading never loads Firebase for this.
import { mergeReadingLists, readingKey } from '../perspectives/reading-store.js?v=reading-1';

const failure = code => Object.assign(new Error(code),{code});
const messages = {
  'permission-denied':'Account copies are unavailable. Your browser list is still here. Contact the editor if this continues.',
  'invalid-data':'A reading list could not be verified. Check this browser’s list before trying again.',
  'list-full':'The combined list exceeds 200 articles, 100 authors or the storage limit. Shorten it and try again.',
  'local-read':'Enable browser storage and try again.',
  'local-write':'The account copy is up to date. Free some browser storage and merge again to update this device.',
  'list-changed':'The list changed during this operation. Review it and try again.',
  'session-ended':'Your sign-in changed. Sign in again and retry.'
};

function readLocal(storage) {
  try { return storage.getItem(readingKey); }
  catch { throw failure('local-read'); }
}

export async function syncReading({desk,signal,storage,origin,clear = false}) {
  const uid = desk.user.id;
  function checkSession() {
    if (signal.aborted || desk.connection.currentId() !== uid || desk.user?.id !== uid)
      throw failure('session-ended');
  }
  checkSession();
  const before = clear ? null : readLocal(storage);
  const {store} = desk;
  const ref = store.doc(desk.db,'deskAccounts',uid,'preferences','reading');
  let clearing;
  const merged = await store.runTransaction(desk.db, async tx => {
    const remote = (await tx.get(ref)).data();
    checkSession();
    if (clear) {
      // A concurrent merge can cause Firestore to rerun this transaction.
      if (clearing && clearing.content !== remote?.content) throw failure('list-changed');
      if (remote) { clearing = remote; tx.delete(ref); }
      return;
    }
    if (readLocal(storage) !== before) throw failure('list-changed');
    if (remote && (remote.version !== 1 || typeof remote.content !== 'string')) throw failure('invalid-data');
    const state = mergeReadingLists(before,remote?.content ?? null,origin);
    const content = JSON.stringify(state);
    if (new TextEncoder().encode(content).length > 400000) throw failure('list-full');
    if (remote?.content !== content && (state.articles.length || state.authors.length))
      tx.set(ref,{version:1,content,updated:store.serverTimestamp()});
    return {state,content};
  });
  checkSession();
  if (clear) return;
  // Only touch the browser after a successful transaction. Another tab might
  // have changed its copy while waiting for the server to acknowledge the write.
  if (readLocal(storage) !== before) throw failure('list-changed');
  if (merged.content !== before && (merged.state.articles.length || merged.state.authors.length)) {
    try { storage.setItem(readingKey,merged.content); }
    catch { throw failure('local-write'); }
  }
  return merged.state;
}

export function mountReadingSync(desk,name,signal) {
  const panel = document.querySelector('#reading-sync');
  const merge = panel.querySelector('#reading-merge');
  const remove = panel.querySelector('#reading-clear');
  const status = panel.querySelector('#reading-sync-status');
  panel.hidden = false;
  function reset() {
    merge.disabled = remove.disabled = false;
    status.textContent = '';
    status.removeAttribute('data-error');
  }
  reset();
  signal.addEventListener('abort',()=>{
    panel.hidden = true;
    panel.open = false;
    reset();
  },{once:true});
  async function run(event) {
    const button = event.currentTarget;
    const clear = button === remove;
    const prompt = clear
      ? 'Delete the reading list saved to '+name+'’s account? Lists in your browsers will stay on those devices.'
      : 'Merge this browser’s entire reading list with '+name+'’s account? This can include other people’s choices on a shared device. The combined list stays here after sign-out.';
    if (!window.confirm(prompt)) return;
    const focused = document.activeElement === button;
    merge.disabled = remove.disabled = true;
    status.removeAttribute('data-error');
    status.textContent = clear ? 'Deleting the account copy…' : 'Merging reading lists…';
    try {
      let storage;
      if (!clear) {
        try { storage = window.localStorage; } catch { throw failure('local-read'); }
      }
      const state = await syncReading({desk,signal,storage,origin:location.origin,clear});
      if (signal.aborted) return;
      if (clear) status.textContent = 'Account copy removed. Browser lists are unchanged.';
      else if (!state.articles.length && !state.authors.length) status.textContent = 'Both reading lists are empty.';
      else status.textContent = 'Lists merged. Saved articles ('+state.articles.length+') and followed authors ('+state.authors.length+') are available here and in your account.';
    } catch (error) {
      if (signal.aborted) return;
      status.dataset.error = 'true';
      status.textContent = messages[error.code] || 'Could not confirm the change. Check your connection and try again.';
    } finally {
      if (!signal.aborted) {
        merge.disabled = remove.disabled = false;
        if (focused && document.activeElement === document.body) button.focus({preventScroll:true});
      }
    }
  }
  merge.addEventListener('click',run,{signal});
  remove.addEventListener('click',run,{signal});
}
