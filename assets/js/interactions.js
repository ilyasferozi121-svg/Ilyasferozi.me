(() => {
  'use strict';

  const root = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 701px)');
  const revealItems = [...document.querySelectorAll('.page-card, .panel, .interest, .item, .training-card, .blog-card, .section-heading, .page-hero, .post-header, .interest-explorer')];
  let observer;
  let portraitBounds;

  root.classList.add('interactions-ready');

  function reveal(item) {
    item.style.setProperty('--reveal-delay', '0ms');
    item.classList.add('is-revealed');
    if (observer) observer.unobserve(item);
  }

  function setupReveals() {
    if (observer) observer.disconnect();
    if (reducedMotion.matches || !('IntersectionObserver' in window)) {
      root.classList.remove('motion-ready');
      revealItems.forEach(reveal);
      return;
    }
    // Read geometry together before changing reveal classes. Content already on
    // screen should stay visible while the observer handles sections below it.
    const viewportHeight = window.innerHeight;
    const inViewport = new Set(revealItems.filter(item => {
      const bounds = item.getBoundingClientRect();
      return bounds.bottom > 0 && bounds.top < viewportHeight;
    }));
    observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -24px 0px' });
    revealItems.forEach((item, index) => {
      item.classList.add('reveal-item');
      item.style.setProperty('--reveal-delay', `${Math.min(index % 3, 2) * 65}ms`);
      if (inViewport.has(item) || item.contains(document.activeElement)) reveal(item);
      else if (!item.classList.contains('is-revealed')) observer.observe(item);
    });
    root.classList.add('motion-ready');
  }

  document.addEventListener('focusin', event => {
    let target = event.target;
    while (target && target !== document) {
      if (target.classList && target.classList.contains('reveal-item')) reveal(target);
      target = target.parentElement;
    }
  });

  setupReveals();

  const explorer = document.querySelector('.interest-explorer');
  let panelAnimation;
  if (explorer) {
    const tabs = [...explorer.querySelectorAll('[role="tab"][data-theme]')];
    const panels = [...explorer.querySelectorAll('[role="tabpanel"]')];
    const tablist = explorer.querySelector('[role="tablist"]');

    function selectTheme(tab, focus = false, animate = true) {
      const panelId = tab.getAttribute('aria-controls');
      const panel = panels.find(item => item.id === panelId);
      if (!panel) return;
      if (panelAnimation) panelAnimation.cancel();
      tabs.forEach(item => {
        const selected = item === tab;
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
      });
      panels.forEach(item => { item.hidden = item !== panel; });
      explorer.dataset.activeTheme = tab.dataset.theme;
      if (focus) tab.focus();
      if (animate && !reducedMotion.matches && typeof panel.animate === 'function') {
        panelAnimation = panel.animate(
          [{ opacity: 0.45, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' }
        );
      }
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => selectTheme(tab));
      tab.addEventListener('keydown', event => {
        let next;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        selectTheme(tabs[next], true);
      });
    });
    const initial = tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0];
    if (initial) {
      selectTheme(initial, false, false);
      if (tablist) tablist.hidden = false;
    }
  }

  // Keep the full text for large screens, print and readers without scripts.
  for (const card of document.querySelectorAll('.home-section:not(.home-blogs):not(.home-contact)')) {
    const index = card.querySelector('.card-index');
    const body = card.querySelector('.home-section-body');
    const toggle = document.createElement('button');
    body.id = card.id + '-preview';
    toggle.type = 'button';
    toggle.className = 'preview-toggle';
    toggle.textContent = 'Details';
    toggle.setAttribute('aria-label', 'Details for ' + index.textContent.split('/').pop().trim());
    toggle.setAttribute('aria-controls', body.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => {
      const folded = card.classList.toggle('is-folded');
      toggle.setAttribute('aria-expanded', String(!folded));
      invalidateScrollMetrics();
    });
    card.classList.add('is-folded');
    index.after(toggle);
  }

  const filters = document.querySelector('.portfolio-filters');
  if (filters) {
    const buttons = [...filters.querySelectorAll('[data-filter]')];
    const cards = [...document.querySelectorAll('.page-card[data-category]')];
    const status = document.querySelector('#filter-status');
    if (cards.length && buttons.length) {
      filters.hidden = false;
      buttons.forEach(button => {
        button.addEventListener('click', () => {
          const category = button.dataset.filter;
          let count = 0;
          buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
          cards.forEach(card => {
            const visible = category === 'all' || card.dataset.category.split(/\s+/).includes(category);
            card.hidden = !visible;
            if (visible) { count++; reveal(card); }
          });
          if (status) status.textContent = `${count} ${count === 1 ? 'section' : 'sections'} shown.`;
          invalidateScrollMetrics();
        });
      });
    }
  }

  const progress = document.querySelector('.reading-progress > span');
  const header = document.querySelector('.topbar');
  const backToTop = document.querySelector('[data-back-to-top]');
  let scrollFrame;
  let scrollMetricsDirty = true;
  let scrollAvailable = 0;
  let previousAmount = -1;
  let previousScrolled;
  let previousBackToTop;

  function updateScroll() {
    scrollFrame = null;
    const distance = Math.max(0, window.scrollY);
    // Document height changes on resize/filter/image/font layout, not on an
    // ordinary scroll. Avoid a layout-dependent read in every scroll frame.
    if (scrollMetricsDirty) {
      scrollAvailable = document.documentElement.scrollHeight - window.innerHeight;
      scrollMetricsDirty = false;
    }
    const amount = scrollAvailable > 0 ? Math.min(1, distance / scrollAvailable) : 0;
    const scrolled = distance > 24;
    const hideBackToTop = distance < 500;
    if (progress && amount !== previousAmount) {
      progress.style.transform = `scaleX(${amount})`;
      previousAmount = amount;
    }
    if (header && scrolled !== previousScrolled) {
      header.classList.toggle('is-scrolled', scrolled);
      previousScrolled = scrolled;
    }
    if (backToTop && hideBackToTop !== previousBackToTop) {
      backToTop.hidden = hideBackToTop;
      previousBackToTop = hideBackToTop;
    }
  }

  function scheduleScrollUpdate() {
    if (!scrollFrame) scrollFrame = window.requestAnimationFrame(updateScroll);
  }

  function invalidateScrollMetrics() {
    scrollMetricsDirty = true;
    portraitBounds = null;
    scheduleScrollUpdate();
  }

  if (progress || header || backToTop) {
    window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    window.addEventListener('resize', invalidateScrollMetrics, { passive: true });
    window.addEventListener('load', invalidateScrollMetrics);
    window.addEventListener('pageshow', invalidateScrollMetrics);
    if ('ResizeObserver' in window) {
      const sizeObserver = new ResizeObserver(invalidateScrollMetrics);
      sizeObserver.observe(document.body);
      sizeObserver.observe(document.documentElement);
    } else {
      // Keep older browsers correct when a picture or embedded resource loads.
      document.addEventListener('load', invalidateScrollMetrics, true);
      document.addEventListener('toggle', invalidateScrollMetrics, true);
      document.fonts?.ready.then(invalidateScrollMetrics);
    }
    updateScroll();
  }
  if (backToTop) {
    backToTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      const focusTarget = document.querySelector('.brand');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    });
  }

  const portrait = document.querySelector('.portrait-frame:not(.profile-portrait)');
  let portraitFrame;
  let pointerX = 0;
  let pointerY = 0;
  function resetPortrait() {
    if (portraitFrame) window.cancelAnimationFrame(portraitFrame);
    portraitFrame = null;
    portraitBounds = null;
    if (portrait) {
      portrait.style.removeProperty('--portrait-rotate-x');
      portrait.style.removeProperty('--portrait-rotate-y');
    }
  }
  if (portrait) {
    // Keep the hover surface stable while its transform changes. Measuring the
    // transformed frame on every move both flushes styles and feeds the tilt
    // back into its own geometry.
    const invalidatePortraitBounds = () => { portraitBounds = null; };
    portrait.addEventListener('pointerenter', invalidatePortraitBounds);
    window.addEventListener('scroll', invalidatePortraitBounds, { passive: true });
    window.addEventListener('resize', invalidatePortraitBounds, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(invalidatePortraitBounds).observe(portrait);
    portrait.addEventListener('pointermove', event => {
      if (!finePointer.matches || reducedMotion.matches || event.pointerType === 'touch') return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (!portraitFrame) portraitFrame = window.requestAnimationFrame(() => {
        portraitFrame = null;
        const bounds = portraitBounds ||= portrait.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const relativeX = Math.max(-1, Math.min(1, (pointerX - bounds.left) / bounds.width * 2 - 1));
        const relativeY = Math.max(-1, Math.min(1, (pointerY - bounds.top) / bounds.height * 2 - 1));
        portrait.style.setProperty('--portrait-rotate-x', `${(-relativeY * 2.5).toFixed(2)}deg`);
        portrait.style.setProperty('--portrait-rotate-y', `${(relativeX * 2.5).toFixed(2)}deg`);
      });
    });
    portrait.addEventListener('pointerleave', resetPortrait);
    finePointer.addEventListener('change', resetPortrait);
  }

  reducedMotion.addEventListener('change', () => {
    if (panelAnimation) panelAnimation.cancel();
    resetPortrait();
    setupReveals();
  });
})();
