(() => {
  'use strict';
  const form = document.querySelector('#contact-form');
  if (!form) return;

  const status = document.querySelector('#contact-status');
  const button = document.querySelector('#contact-submit');
  const label = button.querySelector('.submit-label');
  const name = form.elements.namedItem('name');
  const message = form.elements.namedItem('message');
  const topic = new URLSearchParams(window.location.search).get('topic');
  let prefix = '';
  if (topic === 'pitch' || topic === 'privacy') {
    const pitch = topic === 'pitch';
    document.querySelector('#form-heading').textContent = pitch ? 'Pitch an idea to Perspectives' : 'Privacy or correction request';
    message.placeholder = pitch ? 'What is your question, which sources will you use, and why does it matter?' : 'Include the page link and describe the change you need. Avoid sensitive details.';
    prefix = pitch ? '[Perspectives pitch] ' : '[Privacy] ';
    // Only carry a public Perspectives article address into a correction request.
    const article = new URLSearchParams(location.search).get('article');
    if (!pitch && article && /^https:\/\/perspectives\.ilyasferozi\.me\/blogs\/[a-zA-Z0-9_-]{1,240}\/$/.test(article)) {
      document.querySelector('#form-heading').textContent = 'Suggest an article correction';
      if (!message.value) message.value = article + '\n\n';
      prefix = '[Perspectives correction] ';
    }
    message.maxLength -= prefix.length;
  }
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
  const hint = document.querySelector('#verification-status');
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
    hint.classList.add('is-error');
    hint.textContent = reason + ' Retry verification or ';
    const fallback = document.querySelector('.contact-option[href*="linkedin.com"]').cloneNode(false);
    fallback.removeAttribute('class');
    fallback.textContent = 'contact me on LinkedIn';
    hint.append(fallback, '.');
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
    hint.classList.remove('is-error');
    hint.textContent = 'Loading verification…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let sitekey;
    try {
      const response = await fetch(form.action, {credentials:'omit', signal:controller.signal});
      if (!response.ok) return verificationError('The contact service is temporarily unavailable.');
      const config = await response.json().catch(() => null);
      sitekey = typeof config?.sitekey === 'string' ? config.sitekey.trim() : '';
      if (!/^[a-zA-Z0-9_-]+$/.test(sitekey)) {
        return verificationError('Verification is temporarily unavailable.');
      }
    } catch {
      return verificationError('This page could not reach the contact service.');
    } finally {
      clearTimeout(timeout);
    }

    try {
      await loadTurnstile();
    } catch {
      return verificationError('Verification couldn’t load.');
    }
    hint.textContent = 'Please verify that you’re human before sending.';
    try {
      widget = window.turnstile.render(verification, {
        sitekey, action:'contact', size:'compact', 'response-field':false,
        callback(value) {
          token = value;
          retry.hidden = true;
          button.disabled = sending || !token;
          hint.classList.remove('is-error');
          hint.textContent = 'Verification complete.';
        },
        'expired-callback'() {
          if (!sending) verificationError('Verification expired.');
        },
        'error-callback'() {
          if (!sending) verificationError('Verification failed.');
        }
      });
    } catch {
      verificationError('Verification couldn’t start.');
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
      message:prefix + message.value.trim()};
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
      showStatus('We couldn’t confirm that your message was sent. Your message is still here. Verify again and retry.', 'error');
    } finally {
      clearTimeout(timeout);
      token = '';
      setSending(false);
      hint.textContent = 'Please verify that you’re human before sending.';
      try { window.turnstile.reset(widget); } catch {
        verificationError('Verification couldn’t restart.');
      }
    }
  });
  retry.addEventListener('click', loadVerification);
  loadVerification();
})();
