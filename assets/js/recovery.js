import { localKey, decrypt } from './contributor-data.js?v=6';
const form = document.querySelector('#recovery');
const status = document.querySelector('#result');
const list = document.querySelector('#exports');
const token = document.querySelector('#old-token');
if (!window.isSecureContext || !window.crypto?.subtle) {
  token.disabled = true;
  status.textContent = 'Open the HTTPS version of this site to recover a draft.';
} else form.querySelector('button').disabled = false;
form.onsubmit = async event => {
  event.preventDefault();
  list.replaceChildren();
  const original = token.value.trim();
  token.value = '';
  let count = 0;
  try {
    for (const name of Object.keys(localStorage)) {
      const id = name.match(/^ilyas\.contributor\.v1\.(\d+)\./)?.[1];
      if (!id) continue;
      let draft;
      try { draft = await decrypt(await localKey(original, Number(id)), name, localStorage.getItem(name)); }
      catch { continue; }
      const button = document.createElement('button');
      button.className = 'btn secondary';
      button.textContent = 'Download ' + (draft.data.title || draft.data.name || draft.kind);
      button.onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify({kind:draft.kind,data:draft.data,feedback:draft.feedback},null,2)],
          {type:'application/json'}));
        a.download = 'recovered-draft.json';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),5000);
      };
      list.append(button);
      count++;
    }
    status.textContent = count ? 'Download a copy and transfer the text to your Google desk.' :
      'No matching drafts found. Check the original browser and token.';
  } catch { status.textContent = 'This browser does not allow access to saved drafts.'; }
};
