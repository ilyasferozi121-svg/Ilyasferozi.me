import { sharedDesk, friendlyGoogleError } from './contributor-firebase.js?v=9';
import { watchAccess } from './desk-access.js?v=2';
import { accountFor, quickLinks } from './account-model.js';

const marker = 'ilyas.account.active';
function hasHint(local) {
  try { return !!(local ? localStorage : sessionStorage).getItem(marker); }
  catch { return false; }
}
function hint(local, active) {
  try {
    const storage = local ? localStorage : sessionStorage;
    if (active) storage.setItem(marker, '1');
    else storage.removeItem(marker);
  } catch { /* Firebase reports persistence errors during login. */ }
}

export function avatar(container, account) {
  const initials = account.name.trim().split(/\s+/).slice(0,2).map(part => [...part][0]).join('');
  container.textContent = initials.toUpperCase() || '?';
  const images = [...account.photos];
  if (!images.length) return;
  const image = document.createElement('img');
  image.referrerPolicy = 'no-referrer';
  image.alt = '';
  image.onerror = () => {
    if (images.length) image.src = images.shift();
    else image.remove();
  };
  image.src = images.shift();
  container.append(image);
}

function showMenu(account) {
  const nav = document.querySelector('.account-nav');
  const enter = nav.querySelector('.account-enter');
  const toggle = nav.querySelector('.account-toggle');
  const panel = nav.querySelector('#account-panel');
  avatar(toggle.querySelector('.account-avatar'),account);
  toggle.setAttribute('aria-label', 'Account menu for ' + account.name);
  const identity = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = account.name;
  identity.append(name,account.role);
  panel.replaceChildren(identity);
  for (const [label,href] of quickLinks(account)) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    panel.append(link);
  }
  const out = document.createElement('button');
  out.type = 'button';
  out.dataset.signOut = '';
  out.textContent = 'Sign out';
  panel.append(out);
  enter.hidden = true;
  toggle.hidden = false;
  return () => {
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-label','Account menu');
    toggle.querySelector('.account-avatar').replaceChildren();
    panel.hidden = true;
    panel.replaceChildren();
    enter.hidden = false;
  };
}

// Each page has one connection and one access watcher. Desks supply their own
// draft guard and cleanup. Public headers can restore an identity but never prompt.
export async function mountAccount({ ready, beforeSignOut, clear, canRefresh } = {}) {
  const login = document.querySelector('[data-google-login]');
  const remember = document.querySelector('#remember-device');
  const notice = document.querySelector('.account-message');
  const report = message => { if (notice) notice.textContent = message; };
  if (!window.isSecureContext || !window.crypto?.subtle) {
    report('Use HTTPS in a current browser to sign in.');
    if (notice && location.protocol === 'http:') {
      const secure = document.createElement('a');
      const url = new URL(location.href);
      url.protocol = 'https:';
      secure.href = url.href;
      secure.textContent = 'Open secure sign-in';
      notice.append(' ',secure);
    }
    return;
  }
  let local = hasHint(true) && !hasHint(false);
  let desk, stopAccess, stopAuth, hideMenu;
  let busy = false, leaving = false;
  function disable(value) {
    if (login) login.disabled = remember.disabled = value;
  }

  async function leave(reason) {
    if (leaving) return;
    leaving = true;
    if (reason === 'manual' && beforeSignOut) {
      try {
        if (!await beforeSignOut()) { leaving = false; return; }
      } catch {
        leaving = false;
        window.alert('Could not save before signing out. Check your draft and try again.');
        return;
      }
    }
    stopAccess?.();
    stopAuth?.();
    hideMenu?.();
    clear?.();
    if (reason !== 'switched') {
      try {
        await desk.connection.close();
        hint(local,false);
      } catch {
        window.alert('Could not confirm sign-out. Check your connection and try again.');
      }
    }
    if (login) location.replace('/profile/');
    else location.reload();
  }

  async function start(interactive) {
    if (busy || leaving) return;
    busy = true;
    disable(true);
    try {
      if (!desk) desk = await sharedDesk(local);
      if (!interactive && !desk.connection.hasSession()) {
        hint(local,false);
        return;
      }
      // A remembered session can expire independently of its browser hint.
      // Always honor the visible checkbox when starting a fresh sign-in.
      if (interactive && local !== remember.checked) {
        await desk.connection.remember(remember.checked);
        local = remember.checked;
      }
      report('Checking your account…');
      await desk.signIn({ interactive, readOnly:!login });
      const uid = desk.user.id;
      if (uid !== desk.connection.currentId()) throw new Error('Account changed');
      hint(local,true);
      stopAuth = desk.connection.observe(id => {
        if (id !== uid) leave('switched');
      });
      if (desk.unified) {
        stopAccess = watchAccess(desk, () => leave('revoked'), () => {
          if (!canRefresh || canRefresh()) location.reload();
        });
      }
      const account = accountFor(desk);
      hideMenu = showMenu(account);
      report('');
      await ready?.(desk,account);
    } catch (error) {
      if (leaving) return;
      stopAuth?.();
      stopAccess?.();
      hideMenu?.();
      hideMenu = null;
      if (desk && login) {
        clear?.();
        hint(local,false);
        await desk.connection.close().catch(()=>{});
      }
      if (login) report(friendlyGoogleError(error));
      else document.querySelector('.account-enter').textContent = 'Profile';
    } finally {
      busy = false;
      if (!hideMenu || !desk?.connection.hasSession()) disable(false);
    }
  }

  document.addEventListener('click', event => {
    if (hideMenu && event.target.closest('[data-sign-out]')) leave('manual');
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && login) location.reload();
  });
  if (login) {
    window.addEventListener('storage', event => {
      if (event.key === marker && event.newValue && !busy && !leaving && !hideMenu) location.reload();
    });
    remember.checked = false;
    remember.onchange = async () => {
      disable(true);
      try {
        desk ||= await sharedDesk(local);
        await desk.connection.remember(remember.checked);
        local = remember.checked;
        report('');
      } catch {
        remember.checked = local;
        report('Could not change sign-in duration. Check your browser storage settings.');
      } finally { disable(false); }
    };
    login.onclick = () => start(true);
  }
  await start(false);
}
