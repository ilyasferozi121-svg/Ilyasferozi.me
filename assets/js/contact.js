(() => {
  'use strict';
  const form = document.querySelector('#contact-form');
  if (!form) return;

  const status = document.querySelector('#contact-status');
  const button = document.querySelector('#contact-submit');
  const label = button.querySelector('.submit-label');
  const name = form.elements.namedItem('name');
  const message = form.elements.namedItem('message');
  const controls = [...form.querySelectorAll('input:not([type="hidden"]), #contact-message')];
  let sending = false;

  function showStatus(text, state) {
    status.textContent = text;
    status.className = `form-status is-${state}`;
    status.hidden = false;
  }

  function setSending(busy) {
    sending = busy;
    form.setAttribute('aria-busy', String(busy));
    controls.forEach(control => { control.disabled = busy; });
    button.disabled = busy || !token;
    label.textContent = busy ? 'Sending…' : 'Send message';
  }

  let widget, token = '', lastSubmission;
  const verification = document.querySelector('#contact-verification');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn';
  retry.textContent = 'Retry verification';
  retry.hidden = true;
  verification.after(retry);

  function verificationError(reason) {
    token = '';
    button.disabled = true;
    verification.hidden = !verification.childElementCount;
    retry.hidden = false;
    // Never surface raw exceptions, the site key, a visitor's message or a token.
    showStatus(reason + ' Retry verification or use the LinkedIn link above.', 'error');
  }

  function loadTurnstile() {
    if (window.turnstile?.render) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timer = setTimeout(fail, 15000);
      function fail() {
        clearTimeout(timer);
        script.remove();
        reject(new Error('Turnstile script unavailable'));
      }
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.onerror = fail;
      script.onload = () => {
        if (!window.turnstile?.render) return fail();
        clearTimeout(timer);
        resolve();
      };
      document.head.append(script);
    });
  }

  async function loadVerification() {
    retry.hidden = true;
    verification.hidden = false;
    button.disabled = true;
    token = '';
    if (widget !== undefined) {
      try { window.turnstile.remove(widget); } catch { verification.replaceChildren(); }
      widget = undefined;
    }
    showStatus('Loading verification…', 'pending');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let sitekey;
    try {
      const response = await fetch(form.action, {credentials:'omit', signal:controller.signal});
      if (!response.ok) return verificationError('The contact service returned HTTP ' + response.status + '.');
      const config = await response.json().catch(() => null);
      sitekey = typeof config?.sitekey === 'string' ? config.sitekey.trim() : '';
      if (!/^[a-zA-Z0-9_-]+$/.test(sitekey)) {
        return verificationError('The contact service returned invalid verification settings.');
      }
    } catch {
      return verificationError('This page could not reach the contact service.');
    } finally {
      clearTimeout(timeout);
    }

    try {
      await loadTurnstile();
    } catch {
      return verificationError('The Cloudflare verification script could not load.');
    }
    status.hidden = true;
    try {
      widget = window.turnstile.render(verification, {
        sitekey, action:'contact', size:'compact', 'response-field':false,
        callback(value) {
          token = value;
          retry.hidden = true;
          button.disabled = sending || !token;
          if (!sending && !lastSubmission && status.classList.contains('is-error')) status.hidden = true;
        },
        'expired-callback'() {
          token = '';
          button.disabled = true;
          retry.hidden = false;
        },
        'error-callback'(code) {
          if (sending) return;
          const detail = /^\d{6}$/.test(String(code)) ? ' (' + code + ')' : '';
          verificationError('Cloudflare verification failed' + detail + '.');
        }
      });
    } catch (error) {
      verificationError(/sitekey/i.test(error?.message || '')
        ? 'Cloudflare could not use the configured site key.'
        : 'The Cloudflare verification widget could not start.');
    }
  }

  [name, message].forEach(field => field.addEventListener('input', () => field.setCustomValidity('')));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    name.setCustomValidity(name.value.trim() ? '' : 'Please enter your name.');
    message.setCustomValidity(message.value.trim() ? '' : 'Please enter your message.');
    if (!form.reportValidity()) return;
    if (form.elements.namedItem('botcheck').checked) return;
    if (!token) {
      showStatus('Please complete the human verification before sending.', 'error');
      return;
    }

    const fields = {name:name.value.trim(), email:form.elements.namedItem('email').value.trim(),
      message:message.value.trim()};
    const content = JSON.stringify(fields);
    // A timed-out request may already have reached Resend. Reuse its key on retry.
    if (lastSubmission?.content !== content) lastSubmission = {content, id:crypto.randomUUID()};
    const payload = {...fields, token, id:lastSubmission.id};
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    setSending(true);
    showStatus('Sending your message…', 'pending');

    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'omit',
        signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok || result?.success !== true) throw new Error('Message was not accepted.');
      form.reset();
      lastSubmission = null;
      showStatus('Thank you. Your message was accepted for delivery.', 'success');
    } catch {
      showStatus('We couldn’t confirm that your message was sent. Your text is still here—please complete the verification again and retry, or use the LinkedIn link above.', 'error');
    } finally {
      clearTimeout(timeout);
      token = '';
      setSending(false);
      try { window.turnstile.reset(widget); } catch {
        if (lastSubmission) verificationError('Your message was not confirmed. Your text is still here.');
        else retry.hidden = false;
      }
    }
  });
  retry.addEventListener('click', loadVerification);
  loadVerification();
})();
