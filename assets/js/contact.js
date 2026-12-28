(() => {
  'use strict';
  const form = document.querySelector('#contact-form');
  if (!form) return;

  const status = document.querySelector('#contact-status');
  const button = document.querySelector('#contact-submit');
  const label = button.querySelector('.submit-label');
  const name = form.elements.namedItem('name');
  const message = form.elements.namedItem('message');
  const controls = [...form.querySelectorAll('input:not([type="hidden"]), #contact-message, button')];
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
    label.textContent = busy ? 'Sending…' : 'Send message';
  }

  let widget, token = '', lastSubmission;
  const unavailable = () => {
    token = '';
    showStatus('Verification is unavailable. Refresh this page or use the LinkedIn link above.', 'error');
  };

  async function loadVerification() {
    const response = await fetch(form.action, { credentials:'omit', signal:AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Contact service unavailable');
    const {sitekey} = await response.json();
    if (!sitekey) throw new Error('Missing site key');
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    const timer = setTimeout(unavailable, 15000);
    script.onerror = () => { clearTimeout(timer); unavailable(); };
    script.onload = () => {
      clearTimeout(timer);
      try {
        widget = window.turnstile.render('#contact-verification', {
          sitekey, action:'contact', size:'compact', 'response-field':false,
          callback(value) {
            token = value;
            if (!sending && !lastSubmission && status.classList.contains('is-error')) status.hidden = true;
          },
          'expired-callback': () => { token = ''; },
          'error-callback': unavailable
        });
        button.disabled = false;
      } catch { unavailable(); }
    };
    document.head.append(script);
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
      try { window.turnstile.reset(widget); } catch { if (lastSubmission) unavailable(); }
      setSending(false);
    }
  });
  loadVerification().catch(unavailable);
})();
