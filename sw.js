const CACHE = 'speck-kb-v8';
const STATE = 'speck-state'; // written by the app: this month's plan, for wording reminders
const ASSETS = ['./', './index.html', './css/style.css?v=8', './js/config.js?v=8', './js/moves.js?v=8', './js/app.js?v=8', './data/program.json?v=8', './manifest.json', './icons/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== STATE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (so updates land), fall back to cache when offline.
self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});

/* ---------- reminders ---------- */
const localISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
// The reminder service only pushes when today's session isn't done, and sends no text,
// so the wording comes from the plan the app last saved here.
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let title = 'Today’s 30 minutes', body = 'Your session isn’t logged yet. Even just the A pair counts.';
    try {
      const r = await (await caches.open(STATE)).match('./__state');
      if(r) {
        const s = await r.json(), today = localISO(new Date()), name = s.plan && s.plan[today];
        const done = (s.done || []).includes(today);
        if(name && !done) { title = `${name} isn’t done yet`; body = '30 minutes, or just the A pair. It still counts.'; }
        else if(name && done) { title = 'Done for today'; body = `${name} is logged. A walk tonight is a bonus.`; }
        else { title = 'Rest day'; body = 'Nothing planned today. A walk still counts.'; }
      }
    } catch {}
    await self.registration.showNotification(title, { body, icon: 'icons/icon.svg', badge: 'icons/icon.svg', tag: 'daily-reminder', renotify: false, data: { url: './' } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for(const c of list) if('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
