// Tests the reminder worker with an in-memory KV and a fake push endpoint: node test.mjs
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { handleFetch, runCron, isDue, vapidJwt, b64urlToBytes, bytesToB64url } from './worker.js';

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
const jwkPriv = await crypto.subtle.exportKey('jwk', kp.privateKey);

function memKV() {
  const m = new Map();
  return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}
const env = { REMINDERS: memKV(), VAPID_PUBLIC_KEY: bytesToB64url(pubRaw), VAPID_PRIVATE_KEY: jwkPriv.d, VAPID_SUBJECT: 'mailto:test@example.com', ALLOWED_ORIGIN: 'https://thesonofspeck.github.io' };
const ORIGIN = 'https://thesonofspeck.github.io';
const req = (path, body, method = 'POST') => new Request('https://w.example' + path, { method, headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

// 1. JWT verifies against the public key and has the right claims
const jwt = await vapidJwt('https://web.push.apple.com', env, 1_800_000_000);
const [h, b, s] = jwt.split('.');
const pubKey = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: bytesToB64url(pubRaw.slice(1, 33)), y: bytesToB64url(pubRaw.slice(33)) }, format: 'jwk' });
assert.ok(verify('sha256', Buffer.from(`${h}.${b}`), { key: pubKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(b64urlToBytes(s))), 'JWT signature verifies');
const claims = JSON.parse(Buffer.from(b64urlToBytes(b)).toString());
assert.equal(claims.aud, 'https://web.push.apple.com'); assert.equal(claims.sub, 'mailto:test@example.com'); assert.equal(claims.exp, 1_800_000_000 + 12 * 3600);
console.log('ok  VAPID JWT signs and verifies');

// 2. /config and CORS
let r = await handleFetch(req('/config', null, 'GET'), env);
assert.equal((await r.json()).publicKey, env.VAPID_PUBLIC_KEY);
assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
console.log('ok  /config returns the public key with CORS');

// 3. /sync stores a record; bad input rejected
const id = 'abcdef0123456789abcdef';
const sub = { endpoint: 'https://web.push.apple.com/QWxhZGRpbjpvcGVu', keys: { p256dh: 'x', auth: 'y' } };
r = await handleFetch(req('/sync', { id: 'short' }), env); assert.equal(r.status, 400);
r = await handleFetch(req('/sync', { id, subscription: sub, tz: 'America/Chicago', am: '06:30', pm: '19:30',
  plan: { '2027-01-04': 'Legs · Squat', '2027-01-05': 'Upper · Press' }, done: ['2027-01-05'] }), env);
assert.equal(r.status, 200);
const rec = JSON.parse(env.REMINDERS.m.get('u:' + id));
assert.equal(rec.subscription.endpoint, sub.endpoint); assert.equal(rec.subscription.keys, undefined, 'only the endpoint is kept');
console.log('ok  /sync stores the plan and subscription');

// 4. isDue logic (America/Chicago is UTC-6 in January)
const at = (local) => new Date(local + '-06:00');
const kind = d => d && d.kind;
assert.equal(isDue(rec, at('2027-01-04T06:00')), false, 'before the morning time');
assert.deepEqual(isDue(rec, at('2027-01-04T06:30')), { date: '2027-01-04', kind: 'am' }, 'morning heads-up');
assert.equal(isDue(rec, at('2027-01-04T09:00')), false, 'past the 2-hour morning window');
assert.equal(isDue(rec, at('2027-01-04T19:00')), false, 'between the two');
assert.deepEqual(isDue(rec, at('2027-01-04T19:30')), { date: '2027-01-04', kind: 'pm' }, 'evening nudge, not done');
assert.equal(isDue(rec, at('2027-01-04T23:00')), false, 'past the 3-hour evening window');
assert.equal(isDue(rec, at('2027-01-05T06:45')), false, 'already done that day: no heads-up');
assert.equal(isDue(rec, at('2027-01-05T20:00')), false, 'already done that day: no nudge');
assert.equal(isDue(rec, at('2027-01-06T20:00')), false, 'nothing planned (rest day / unknown)');
assert.equal(isDue({ ...rec, am: null }, at('2027-01-04T06:30')), false, 'morning switched off');
assert.equal(kind(isDue({ ...rec, pm: null }, at('2027-01-04T07:00'))), 'am', 'evening switched off, morning still works');
assert.equal(kind(isDue({ ...rec, am: '19:00' }, at('2027-01-04T19:40'))), 'pm', 'late morning time never fires after the evening one');
console.log('ok  heads-up and nudge only when planned, not done, and in their windows');

// 5. cron sends each reminder once per day with VAPID headers, then stays quiet
const calls = [];
const fakePush = async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 201 }); };
assert.equal(await runCron(env, at('2027-01-04T06:45'), fakePush), 1, 'morning');
assert.equal(await runCron(env, at('2027-01-04T07:00'), fakePush), 0, 'morning only once');
assert.equal(await runCron(env, at('2027-01-04T19:45'), fakePush), 1, 'evening');
assert.equal(calls[0].url, sub.endpoint);
assert.match(calls[0].init.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
assert.equal(calls[0].init.headers.TTL, '10800');
assert.equal(await runCron(env, at('2027-01-04T20:00'), fakePush), 0, 'not twice in one day');
assert.equal(calls.length, 2);
console.log('ok  cron sends one heads-up and one nudge per day');

// 6. marking the day done stops it; a gone subscription is cleaned up
await handleFetch(req('/sync', { id, tz: 'America/Chicago', am: '06:30', pm: '19:30', plan: { '2027-01-11': 'Legs · Squat' }, done: ['2027-01-11'] }), env);
assert.equal(await runCron(env, at('2027-01-11T19:45'), fakePush), 0, 'done today → no push');
await handleFetch(req('/sync', { id, tz: 'America/Chicago', am: '06:30', pm: '19:30', plan: { '2027-01-12': 'Upper · Press' }, done: [] }), env);
assert.equal(await runCron(env, at('2027-01-12T19:45'), async () => new Response(null, { status: 410 })), 0);
assert.equal(env.REMINDERS.m.has('u:' + id), false, 'expired subscription removed');
console.log('ok  done days are skipped, expired subscriptions removed');

// 7. turning off deletes the record
await handleFetch(req('/sync', { id, subscription: sub, plan: {}, done: [] }), env);
await handleFetch(req('/sync', { id, off: true }), env);
assert.equal(env.REMINDERS.m.size, 0);
console.log('ok  off removes everything');
console.log('\nall reminder tests passed');
