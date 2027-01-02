import { sharedDesk, friendlyGoogleError } from './contributor-firebase.js?v=reliable-1';
import { watchAccess } from './desk-access.js?v=profiles-2';
import { accountFor } from './account-model.js?v=guided-1';
import { createAccountNavigation } from './settings-navigation.js?v=guided-1';
import { deskPath, afterSignIn } from './desk-routes.js?v=guided-1';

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
  const navigation = createAccountNavigation({toggle, panel, account, avatar});
  // Promote the same authorized destination in the publication header.
  const compose = navigation.destinations.find(item => item.id === 'new');
  const publish = document.querySelector('.pub-write');
  let shortcut;
  if (publish && compose) {
    shortcut = publish.cloneNode(true);
    shortcut.href = compose.href;
    shortcut.removeAttribute('aria-current');
    shortcut.querySelector('.pub-long').textContent = 'New article';
    shortcut.querySelector('.pub-short').textContent = 'Write';
    publish.replaceWith(shortcut);
  }
  enter.hidden = true;
  toggle.hidden = false;
  function dispose() {
    navigation.dispose();
    shortcut?.replaceWith(publish);
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-label','Account menu');
    toggle.querySelector('.account-avatar').replaceChildren();
    enter.hidden = false;
  }
  return {navigation, dispose};
}

const root = document.documentElement;
function finishRestore() {
  root.removeAttribute('data-account-pending');
}

function showRetry(message, signOut) {
  root.dataset.accountPending = 'retry';
  const wait = document.querySelector('.account-wait');
  wait.querySelector('p').textContent = message;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn';
  retry.textContent = 'Try again';
  retry.onclick = () => location.reload();
  wait.append(retry);
  if (signOut) {
    const out = document.createElement('button');
    out.type = 'button';
    out.className = 'btn secondary';
    out.textContent = 'Sign out';
    out.onclick = signOut;
    wait.append(out);
  }
}

// Firebase owns the session. A browser hint only chooses which persistence to
// restore and lets anonymous public pages skip loading the SDK.
export async function mountAccount({ ready, beforeSignOut, clear, canRefresh } = {}) {
  const login = document.querySelector('[data-google-login]');
  const remember = document.querySelector('#remember-device');
  const profileRemember = document.querySelector('#profile-remember');
  const notice = document.querySelector('.account-message');
  const report = message => { if (notice) notice.textContent = message; };
  const protectedPage = !!ready && !login;
  function openProfile() {
    const path = deskPath(location.pathname + location.search + location.hash);
    leaving = true;
    location.replace('/profile/' + (path ? '?next=' + encodeURIComponent(path) : ''));
  }
  if (!window.isSecureContext || !window.crypto?.subtle) {
    finishRestore();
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
  // Respect existing tab-only sessions. New sign-ins remember the device by default.
  let local = !hasHint(false);
  let desk, stopAccess, stopAuth, menu;
  let busy = false, leaving = false;
  function disable(value) {
    if (login) login.disabled = remember.disabled = value;
  }

  function resetView() {
    stopAccess?.();
    stopAuth?.();
    menu?.dispose();
    menu = null;
    clear?.();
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
    resetView();
    if (reason !== 'switched') {
      try {
        await desk.connection.close();
        hint(local,false);
      } catch {
        window.alert('Could not confirm sign-out. Check your connection and try again.');
      }
    }
    // A change in another tab must never navigate this one to another tool.
    if (ready && reason !== 'switched') location.replace('/profile/');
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
        // A closed tab session can leave a stale hint. Use the default for the next login.
        if (ready && !local) {
          if (hasHint(true)) { location.reload(); return; }
          await desk.connection.remember(true);
          local = true;
        }
        if (protectedPage) openProfile();
        return;
      }
      if (interactive && local !== remember.checked) {
        await desk.connection.remember(remember.checked);
        local = remember.checked;
      }
      if (interactive) report('Signing in…');
      await desk.signIn({ interactive, readOnly:!ready });
      const uid = desk.user.id;
      if (uid !== desk.connection.currentId()) return leave('switched');
      hint(local,true);
      stopAuth = desk.connection.observe(id => {
        if (id !== uid) leave('switched');
      });
      if (desk.unified) {
        stopAccess = watchAccess(desk, () => leave('revoked'), () => {
          if (!canRefresh || canRefresh()) location.reload();
        });
      }
      const perspectives = root.hasAttribute('data-perspectives-desk') || root.dataset.publication === 'perspectives';
      const account = accountFor(desk, perspectives ? 'https://ilyasferozi.me/' : '/');
      if (login) {
        const target = afterSignIn(new URLSearchParams(location.search).get('next'), account);
        if (target) { leaving = true; location.replace(target); return; }
        if (location.search) history.replaceState(null, '', location.pathname + location.hash);
      }
      menu = showMenu(account);
      if (profileRemember) {
        profileRemember.checked = local;
        profileRemember.disabled = false;
      }
      report('');
      await ready?.(desk, account, menu.navigation);
    } catch (error) {
      if (leaving) return;
      resetView();
      const active = desk?.connection.hasSession();
      const denied = error.status === 403 || error.code === 'permission-denied' ||
        ['auth/user-disabled','auth/user-token-expired','auth/invalid-user-token'].includes(error.code);
      if (denied) {
        hint(local,false);
        if (active) await desk.connection.close().catch(()=>{});
        if (protectedPage && !desk?.connection.hasSession()) { openProfile(); return; }
      } else if (ready && (active || (!desk && hasHint(local)))) {
        // A dropped connection or an unavailable draft library is not a logout.
        // Keep private views closed until a fresh access check succeeds.
        if (active) hint(local,true);
        showRetry(friendlyGoogleError(error), active ? () => leave('retry') : null);
        return;
      }
      if (ready) report(friendlyGoogleError(error));
      else if (!denied) document.querySelector('.account-enter').textContent = 'Profile';
    } finally {
      busy = false;
      if (!leaving) {
        if (root.dataset.accountPending !== 'retry') finishRestore();
        if (!menu) disable(false);
      }
    }
  }

  document.addEventListener('click', event => {
    if (menu && event.target.closest('[data-sign-out]')) leave('manual');
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && ready) location.reload();
  });
  if (login) {
    window.addEventListener('storage', event => {
      if (event.key === marker && event.newValue && !busy && !leaving && !menu) location.reload();
    });
    remember.checked = true;
    async function changeDuration(event) {
      const input = event.currentTarget;
      const signedIn = input === profileRemember;
      const message = signedIn ? document.querySelector('#profile-duration') : notice;
      const enabled = input.checked;
      const focused = document.activeElement === input;
      input.disabled = true;
      if (signedIn) {
        message.textContent = 'Updating sign-in…';
        message.removeAttribute('data-error');
      } else login.disabled = true;
      try {
        desk ||= await sharedDesk(local);
        await desk.connection.remember(enabled);
        if (signedIn) {
          hint(local,false);
          hint(enabled,true);
        }
        local = enabled;
        message.textContent = !signedIn ? '' : enabled ? 'Sign-in saved on this device.' : 'Signed in for this tab only.';
      } catch {
        input.checked = local;
        if (signedIn) message.dataset.error = 'true';
        message.textContent = 'Could not change sign-in duration. Check your browser storage settings.';
      } finally {
        input.disabled = false;
        if (focused && document.activeElement === document.body) input.focus({preventScroll:true});
        if (!signedIn) login.disabled = false;
      }
    }
    remember.onchange = changeDuration;
    if (profileRemember) profileRemember.onchange = changeDuration;
    login.onclick = () => start(true);
  }
  await start(false);
}
