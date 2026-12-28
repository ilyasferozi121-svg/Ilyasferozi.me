// Cloudflare module Worker. Deploy this file separately from GitHub Pages.
const origin = 'https://ilyasferozi.me';
const sender = 'Mohammad Ilyas website <notifications@mail.ilyasferozi.me>';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff'
};
const json = (status, body = {success:false}) => Response.json(body,{status,headers});

function mailbox(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const [local,domain,...extra] = value.split('@');
  return !extra.length && local.length <= 64 &&
    local.split('.').every(part => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(part)) &&
    !!domain && /^[a-z]{2,63}$/i.test(domain.split('.').at(-1)) && domain.includes('.') &&
    domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

async function readForm(request) {
  // Bound chunked requests too. A UTF-8 message may occupy several bytes per character.
  const limit = 65536;
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes = 0, raw = '';
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) { await reader.cancel(); return null; }
    raw += decoder.decode(value,{stream:true});
  }
  return JSON.parse(raw + decoder.decode());
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/submit') return json(404);
    const site = request.headers.get('Origin');
    if (site !== origin && !(request.method === 'GET' && !site)) return json(403);
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY ||
        !env.RESEND_API_KEY || !mailbox(env.CONTACT_TO)) return json(503);
    if (request.method === 'GET') return json(200,{sitekey:env.TURNSTILE_SITE_KEY});
    if (request.method !== 'POST') return json(405);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type'))) return json(415);
    const data = await readForm(request).catch(()=>null);
    if (!data || data.botcheck || !['name','email','message','token','id'].every(
      key => typeof data[key] === 'string' && data[key].trim())) return json(400);
    const {name,email,message,token,id} = data;
    if (name.length > 120 || /[\x00-\x1f\x7f]/.test(name) || !mailbox(email) ||
        message.length > 10000 || token.length > 2048 ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) return json(400);
    try {
      const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
        body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:token})
      });
      if (!verification.ok) return json(502);
      const check = await verification.json();
      if (check.success !== true || check.hostname !== 'ilyasferozi.me' ||
          check.action !== 'contact') return json(403);
      const result = await fetch('https://api.resend.com/emails',{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json',
          'Idempotency-Key':'portfolio/'+id},
        body:JSON.stringify({from:sender,to:[env.CONTACT_TO],reply_to:email,
          subject:'New enquiry from ilyasferozi.me',
          text:'Name: '+name.trim()+'\nEmail: '+email+'\n\n'+message.trim()})
      });
      if (result.status === 429) return json(429);
      if (!result.ok || !(await result.json()).id) return json(502);
      return json(200,{success:true});
    } catch {
      // Never return provider errors, addresses or credentials to the visitor.
      return json(502);
    }
  }
};
