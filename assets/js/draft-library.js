// Local export only. Never start another Google login, send draft data across
// origins, or enumerate other accounts' storage on a shared computer.
import { sharedDesk } from './contributor-firebase.js?v=reliable-1';
import { recoveryKeys } from './draft-cloud.js?v=drafts-1';

const message = document.querySelector('#archive-status');
const files = document.querySelector('#archive-files');
const end = document.querySelector('#end-session');
const marker = 'ilyas.account.active';
const unavailable = 'No active administrator session here. Check your synced drafts in the writing desk.';

function exportFile(key, label, filename, desk) {
  if (!localStorage.getItem(key)) return;
  const uid = desk.user.id;
  const button = document.createElement('button');
  button.className = 'btn';
  button.textContent = label;
  button.onclick = async () => {
    try {
      await desk.signIn({interactive:false,readOnly:true});
      if (!desk.user.admin || desk.user.id !== uid || desk.connection.currentId() !== uid) throw new Error();
      let body = localStorage.getItem(key);
      if (!body) throw new Error();
      if (key === 'ilyasferozi.blog-draft.v1') {
        const id = crypto.randomUUID();
        body = JSON.stringify({version:2,activeId:id,drafts:[{id,values:JSON.parse(body)}]});
      }
      const link = document.createElement('a');
      link.download = filename + '.json';
      link.href = URL.createObjectURL(new Blob([body],{type:'application/json'}));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),30000);
    } catch {
      message.textContent = 'Could not verify access or read this backup. Refresh the page and try again.';
    }
  };
  files.append(button);
}

async function restore() {
  if (!window.isSecureContext || !(sessionStorage.getItem(marker) || localStorage.getItem(marker))) return;
  const local = !sessionStorage.getItem(marker);
  const desk = await sharedDesk(local);
  if (!desk.connection.hasSession()) return;
  end.hidden = false;
  end.onclick = async () => {
    try {
      await desk.connection.close();
      (local ? localStorage : sessionStorage).removeItem(marker);
      location.reload();
    } catch { message.textContent = 'Sign-out failed. Check your connection and try again.'; }
  };
  await desk.signIn({interactive:false,readOnly:true});
  const {admin,owner,id} = desk.user;
  if (!admin || desk.connection.currentId() !== id) return;
  desk.connection.observe(current => { if (current !== id) files.replaceChildren(); });
  const key = 'ilyasferozi.library.v3.' + id;
  exportFile(key,'Download drafts','portfolio-drafts',desk);
  const copies = recoveryKeys(localStorage,key);
  copies.forEach((name,index) => {
    const number = copies.length > 1 ? index+1 : '';
    exportFile(name, 'Download conflicting copy' + (number ? ' ' + number : ''),
      'portfolio-conflict' + (number ? '-'+number : ''),desk);
  });
  if (owner) {
    exportFile('ilyasferozi.blog-drafts.v2','Download earlier library','earlier-drafts',desk);
    exportFile('ilyasferozi.blog-draft.v1','Download original draft','original-draft',desk);
  }
  message.textContent = files.childElementCount ? 'Choose a backup to save.' : 'No local drafts found for your account.';
}

message.textContent = unavailable;
restore().catch(() => { message.textContent = 'Could not verify the previous session. Check your connection and access.'; });
