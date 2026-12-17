// Suppress the signed-out link during restoration. Firebase alone verifies access.
try {
  if (isSecureContext && (sessionStorage.getItem('ilyas.account.active') || localStorage.getItem('ilyas.account.active')))
    document.documentElement.setAttribute('data-account-pending','');
} catch { /* Storage-disabled browsers keep an ordinary sign-in link. */ }
