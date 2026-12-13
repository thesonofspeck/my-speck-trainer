// Generates a VAPID key pair for Web Push. Run once: node gen-vapid.mjs
const b64url = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pub = await crypto.subtle.exportKey('raw', kp.publicKey);
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
console.log('VAPID_PUBLIC_KEY  (put in wrangler.toml):\n' + b64url(pub));
console.log('\nVAPID_PRIVATE_KEY (paste into `npx wrangler secret put VAPID_PRIVATE_KEY`, never commit):\n' + jwk.d);
