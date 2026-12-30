/* Preserve the early queues; yield to rendering before fetching either vendor. */
(() => {
  'use strict';
  const config = document.currentScript?.dataset;
  const google = /^G-[A-Z0-9]+$/.test(config?.measurementId || '') ? config.measurementId : '';
  const clarity = /^[a-z0-9]{5,20}$/.test(config?.clarityProject || '') ? config.clarityProject : '';
  if ((!google && !clarity) || window.__ilyasAnalyticsScheduled) return;
  window.__ilyasAnalyticsScheduled = true;
  const requested = new Set();
  let started = false, deadline, idle, clarityTimer;

  function privateSession() {
    try { return !!(sessionStorage.getItem('ilyas.account.active') || localStorage.getItem('ilyas.account.active')); }
    catch { return true; }
  }
  function request(provider, id) {
    if (!id || requested.has(provider)) return;
    requested.add(provider);
    // A session may have been restored since the early public-page queue.
    if (provider === 'clarity' && (privateSession() || typeof window.clarity !== 'function')) return;
    const script = document.createElement('script');
    script.async = true;
    script.fetchPriority = 'low';
    script.dataset.analyticsProvider = provider;
    script.src = provider === 'google'
      ? 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id)
      : 'https://www.clarity.ms/tag/' + encodeURIComponent(id);
    document.head.append(script);
  }
  function start() {
    if (started) return;
    started = true;
    clearTimeout(deadline);
    if (idle !== undefined) window.cancelIdleCallback?.(idle);
    request('google', google);
    // Separate the requests without depending on Google's load/error events.
    // A blocked Google request must not prevent Clarity from starting.
    clarityTimer = window.setTimeout(() => request('clarity', clarity), 300);
  }
  function schedule() {
    if (started) return;
    // This deadline also covers background tabs where animation frames pause.
    // It does not wait for unrelated image or captcha requests (window.load).
    deadline = window.setTimeout(start, 1500);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (started) return;
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(start, { timeout:1000 });
      else window.setTimeout(start, 0);
    }));
  }
  // Best effort for short visits. No unload/beforeunload listener interferes
  // with back/forward caching, and the per-provider guard prevents duplicates.
  window.addEventListener('pagehide', () => {
    start();
    clearTimeout(clarityTimer);
    request('clarity', clarity);
  }, { once:true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once:true });
  else schedule();
})();
