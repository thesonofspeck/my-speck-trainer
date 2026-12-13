/* MySpeckTrainer reminder service — a Cloudflare Worker.

   The app is a static page, so it can't wake itself up. This worker can:
   - the app sends it the plan for the next 4 weeks, which days are done,
     a reminder time and a push subscription (POST /sync)
   - every 15 minutes a cron trigger checks each user for two reminders:
       am  a morning heads-up on training days ("today is a training day")
       pm  an evening nudge if the session still isn't done
     Each is sent at most once a day, only on planned days that aren't done yet.

   Pushes carry no payload (so no message encryption is needed); the app's
   service worker writes the notification text itself.

   Bindings (see wrangler.toml): KV namespace REMINDERS, vars VAPID_PUBLIC_KEY,
   VAPID_SUBJECT, ALLOWED_ORIGIN, secret VAPID_PRIVATE_KEY. */

const KEY = id => `u:${id}`;
const WINDOW_MIN = { am: 120, pm: 180 }; // keep trying this long after each reminder time

/* ---------- base64url ---------- */
export function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
export function bytesToB64url(bytes) {
  let s = ''; new Uint8Array(bytes).forEach(b => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const enc = s => bytesToB64url(new TextEncoder().encode(s));

/* ---------- VAPID (RFC 8292) ---------- */
export async function vapidJwt(audience, env, nowSec = Math.floor(Date.now() / 1000)) {
  const pub = b64urlToBytes(env.VAPID_PUBLIC_KEY); // 0x04 || x || y
  const jwk = { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: bytesToB64url(pub.slice(1, 33)), y: bytesToB64url(pub.slice(33, 65)), ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = enc(JSON.stringify({ aud: audience, exp: nowSec + 12 * 3600, sub: env.VAPID_SUBJECT }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${bytesToB64url(sig)}`;
}

export async function sendPush(sub, env, fetchFn = fetch) {
  const aud = new URL(sub.endpoint).origin;
  const jwt = await vapidJwt(aud, env);
  const res = await fetchFn(sub.endpoint, {
    method: 'POST',
    headers: { TTL: '10800', Urgency: 'normal', Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}` },
    body: '',
  });
  return res.status;
}

/* ---------- time ---------- */
export function localNow(tz, now = new Date()) {
  let parts;
  try { parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now); }
  catch { parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now); }
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
const toMinutes = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const validTime = t => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t);

// Which reminder (if any) this user should get right now: { date, kind: 'am' | 'pm' } or false.
export function isDue(rec, now = new Date()) {
  if (!rec || !rec.subscription || !rec.plan) return false;
  const { date, minutes } = localNow(rec.tz, now);
  if (!rec.plan[date]) return false;               // rest day
  if ((rec.done || []).includes(date)) return false; // already trained
  const sent = rec.sent || {};
  const inWindow = kind => rec[kind] && minutes >= toMinutes(rec[kind]) && minutes < toMinutes(rec[kind]) + WINDOW_MIN[kind];
  if (inWindow('pm') && sent.pm !== date) return { date, kind: 'pm' };
  // The morning one is pointless once the evening time has come.
  if (inWindow('am') && sent.am !== date && sent.pm !== date && !(rec.pm && minutes >= toMinutes(rec.pm))) return { date, kind: 'am' };
  return false;
}

/* ---------- HTTP ---------- */
function cors(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGIN || '*').split(',').map(s => s.trim());
  const ok = allowed.includes('*') || allowed.includes(origin);
  return { 'Access-Control-Allow-Origin': ok ? (allowed.includes('*') ? '*' : origin) : 'null', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
}
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const validId = id => typeof id === 'string' && /^[A-Za-z0-9-]{16,64}$/.test(id);
const validSub = s => s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000;

function cleanPlan(plan) {
  const out = {};
  if (plan && typeof plan === 'object') Object.entries(plan).slice(0, 60).forEach(([d, v]) => { if (/^\d{4}-\d{2}-\d{2}$/.test(d) && typeof v === 'string') out[d] = v.slice(0, 60); });
  return out;
}

export async function handleFetch(req, env, fetchFn = fetch) {
  const h = cors(env, req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === '/config') return json({ publicKey: env.VAPID_PUBLIC_KEY }, 200, h);
  if (req.method !== 'POST') return json({ error: 'not found' }, 404, h);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
  if (!validId(body.id)) return json({ error: 'bad id' }, 400, h);

  if (url.pathname === '/sync') {
    if (body.off) { await env.REMINDERS.delete(KEY(body.id)); return json({ ok: true, off: true }, 200, h); }
    const prev = JSON.parse(await env.REMINDERS.get(KEY(body.id)) || 'null') || {};
    const rec = {
      subscription: validSub(body.subscription) ? { endpoint: body.subscription.endpoint } : prev.subscription,
      tz: typeof body.tz === 'string' ? body.tz.slice(0, 64) : (prev.tz || 'UTC'),
      am: 'am' in body ? (validTime(body.am) ? body.am : null) : (prev.am ?? null),
      pm: 'pm' in body ? (validTime(body.pm) ? body.pm : null) : validTime(body.time) ? body.time : (prev.pm ?? '19:30'),
      plan: cleanPlan(body.plan),
      done: Array.isArray(body.done) ? body.done.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 60) : [],
      sent: prev.sent || {},
    };
    if (!rec.subscription) return json({ error: 'no subscription' }, 400, h);
    await env.REMINDERS.put(KEY(body.id), JSON.stringify(rec), { expirationTtl: 60 * 60 * 24 * 45 });
    return json({ ok: true }, 200, h);
  }
  if (url.pathname === '/test') {
    const rec = JSON.parse(await env.REMINDERS.get(KEY(body.id)) || 'null');
    if (!rec || !rec.subscription) return json({ error: 'not subscribed' }, 404, h);
    const status = await sendPush(rec.subscription, env, fetchFn);
    return json({ ok: status >= 200 && status < 300, status }, 200, h);
  }
  return json({ error: 'not found' }, 404, h);
}

export async function runCron(env, now = new Date(), fetchFn = fetch) {
  let cursor, sent = 0;
  do {
    const page = await env.REMINDERS.list({ prefix: 'u:', cursor });
    for (const { name } of page.keys) {
      const rec = JSON.parse(await env.REMINDERS.get(name) || 'null');
      const due = isDue(rec, now);
      if (!due) continue;
      const status = await sendPush(rec.subscription, env, fetchFn);
      if (status === 404 || status === 410) { await env.REMINDERS.delete(name); continue; } // subscription gone
      if (status >= 200 && status < 300) { rec.sent = { ...(rec.sent || {}), [due.kind]: due.date }; sent++; await env.REMINDERS.put(name, JSON.stringify(rec), { expirationTtl: 60 * 60 * 24 * 45 }); }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return sent;
}

export default {
  fetch: (req, env) => handleFetch(req, env),
  scheduled: (event, env, ctx) => { ctx.waitUntil(runCron(env)); },
};
