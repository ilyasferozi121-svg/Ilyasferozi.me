// Mobile account gestures use the same open/close functions as ordinary taps.
// Move/end listeners exist only while a touch starts on the avatar or header.
export function bindAccountGestures({ toggle, header, panel, media, open, close, signal } = {}) {
  if (!toggle?.ownerDocument || !header || !panel || !media ||
      typeof open !== 'function' || typeof close !== 'function') {
    throw new TypeError('Provide account drawer gesture controls.');
  }
  if (signal?.aborted) return () => {};

  const doc = toggle.ownerDocument;
  const win = doc.defaultView;
  const lifetime = new win.AbortController();
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const controls = 'a,button,input,textarea,select,summary,label,' +
    '[contenteditable]:not([contenteditable="false"]),[role="button"],[role="link"],[data-no-swipe]';
  let gesture = null;
  let tracking = null;

  function clearVisual() {
    // Direct manipulation still follows the finger with reduced motion, but
    // snapping back must not introduce an animation in that preference.
    if (reduced.matches) {
      panel.style.removeProperty('--drawer-offset');
      if (panel.open) panel.getBoundingClientRect(); // Flush the non-animated position before restoring CSS.
      panel.classList.remove('is-dragging');
    } else {
      panel.classList.remove('is-dragging');
      panel.style.removeProperty('--drawer-offset');
    }
  }

  function release() {
    const previous = gesture;
    gesture = null;
    tracking?.abort();
    tracking = null;
    return previous;
  }

  function reset() {
    const previous = release();
    clearVisual();
    // Clear ownership before invoking close: the caller may itself call reset.
    if (previous?.provisional && panel.open) close();
  }

  function point(event) {
    if (!gesture) return null;
    return [...event.touches, ...event.changedTouches]
      .find(touch => touch.identifier === gesture.identifier);
  }

  function start(event, kind) {
    if (gesture || !media.matches || event.touches.length !== 1) return;
    if (kind === 'open' && (panel.open || toggle.disabled || toggle.hidden)) return;
    if (kind === 'close' && (!panel.open || event.target.closest?.(controls))) return;
    if (win.getSelection()?.toString()) return;

    const touch = event.touches[0];
    gesture = {
      kind, identifier: touch.identifier, x: touch.clientX, y: touch.clientY,
      lastX: touch.clientX, time: event.timeStamp, lastMove: event.timeStamp,
      velocity: 0, axis: 'pending', width: 0, provisional: false
    };
    tracking = new win.AbortController();
    const options = { capture: true, passive: false, signal: tracking.signal };
    doc.addEventListener('touchmove', move, options);
    doc.addEventListener('touchend', end, options);
    doc.addEventListener('touchcancel', reset, { ...options, passive: true });
    doc.addEventListener('touchstart', multiTouch, { ...options, passive: true });
  }

  function multiTouch(event) {
    if (gesture && event.touches.length !== 1) reset();
  }

  function move(event) {
    if (!gesture) return;
    if (!media.matches || event.touches.length !== 1) { reset(); return; }
    const touch = point(event);
    if (!touch) return;
    const current = gesture;
    const dx = touch.clientX - current.x;
    const horizontal = Math.abs(dx);
    const vertical = Math.abs(touch.clientY - current.y);

    if (current.axis === 'pending') {
      if (win.getSelection()?.toString()) { release(); return; }
      if (vertical > 10 && vertical > horizontal * 1.15) { release(); return; }
      if (horizontal < 12 || horizontal < vertical * 1.2) return;
      // A non-cancelable move means the browser already owns a scroll gesture.
      if (!event.cancelable) { release(); return; }
      if ((current.kind === 'open' && dx > 0) || (current.kind === 'close' && dx < 0)) {
        current.axis = 'rejected';
      } else {
        current.axis = 'horizontal';
        panel.classList.add('is-dragging');
        if (current.kind === 'open') {
          current.provisional = true;
          try { open(); } catch { reset(); return; }
          if (gesture !== current || !panel.open) { reset(); return; }
        }
        current.width = panel.getBoundingClientRect().width || panel.offsetWidth || Math.min(360, win.innerWidth);
      }
    }

    // Cancel only recognized horizontal gestures. This also prevents their
    // synthesized click without suppressing a genuine subsequent tap.
    if (event.cancelable) event.preventDefault();
    if (current.axis !== 'horizontal') return;
    if (!panel.open) { reset(); return; }
    const elapsed = Math.max(1, event.timeStamp - current.time);
    if (touch.clientX !== current.lastX) {
      current.velocity = (touch.clientX - current.lastX) / elapsed;
      current.lastMove = event.timeStamp;
    }
    current.lastX = touch.clientX;
    current.time = event.timeStamp;
    const offset = current.kind === 'open' ? current.width + dx : dx;
    panel.style.setProperty('--drawer-offset', Math.max(0, Math.min(current.width, offset)) + 'px');
  }

  function end(event) {
    if (!gesture) return;
    const touch = point(event);
    if (!touch) return;
    const current = release();
    if (current.axis === 'pending') return;
    if (event.cancelable) event.preventDefault();
    if (current.axis !== 'horizontal') { clearVisual(); return; }

    const dx = touch.clientX - current.x;
    const distance = current.kind === 'open' ? -dx : dx;
    const recentVelocity = event.timeStamp - current.lastMove < 90 ? current.velocity : 0;
    const velocity = current.kind === 'open' ? -recentVelocity : recentVelocity;
    const commit = distance >= Math.min(120, current.width * .3) || (distance >= 40 && velocity > .5);
    clearVisual();
    if (current.kind === 'open') {
      if (!commit && panel.open) close();
    } else if (commit && panel.open) close();
  }

  toggle.addEventListener('touchstart', event => start(event, 'open'), { passive: true, signal: lifetime.signal });
  header.addEventListener('touchstart', event => start(event, 'close'), { passive: true, signal: lifetime.signal });
  win.addEventListener('resize', reset, { passive: true, signal: lifetime.signal });
  media.addEventListener('change', reset, { signal: lifetime.signal });
  signal?.addEventListener('abort', () => { reset(); lifetime.abort(); }, { once: true });
  return reset;
}
