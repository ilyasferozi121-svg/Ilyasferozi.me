// Accept a single plain mailbox. The display name is set here, never by a caller.
export function validAddress(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (local.length > 64 || !local.split('.').every(atom => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(atom))) return false;
  const labels = domain.split('.');
  return labels.length >= 2 && /^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/i.test(labels.at(-1))
    && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

class SendError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

const nonempty = value => typeof value === 'string' && value.trim().length > 0;

export function resend(config, request = fetch) {
  const {apiKey, from, replyTo} = config ?? {};
  if (typeof apiKey !== 'string' || !/^[a-zA-Z0-9._~-]{1,512}$/.test(apiKey)
      || !validAddress(from) || !validAddress(replyTo)) {
    throw new SendError('Invalid Resend configuration.');
  }

  return async function send(message) {
    const {to, subject, text, html, key} = message ?? {};
    if (!validAddress(to) || !nonempty(subject) || /[\x00-\x1f\x7f]/.test(subject)
        || !nonempty(text) || !nonempty(html)
        || typeof key !== 'string' || !/^[a-zA-Z0-9_./:-]{1,256}$/.test(key)) {
      throw new SendError('Invalid transactional email.', 400);
    }

    let status = 0;
    try {
      const response = await request('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': key
        },
        body: JSON.stringify({
          from: 'Perspectives <' + from + '>', reply_to: replyTo, to: [to], subject, text, html
        })
      });
      if (response.ok) {
        const id = (await response.json())?.id;
        if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) return id;
      } else if (Number.isInteger(response.status) && response.status >= 300 && response.status <= 599) {
        status = response.status;
        await response.body?.cancel();
      }
    } catch {
      // Transport and parsing errors may contain the original message or credentials.
    }
    throw new SendError(status ? 'Resend returned HTTP ' + status : 'Resend delivery status is unknown.', status);
  };
}
