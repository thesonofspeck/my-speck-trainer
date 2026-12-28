const CACHE = 'speck-kb-v18';
const STATE = 'speck-state'; // written by the app: this month's plan, for wording reminders
const ASSETS = ['./', './index.html', './css/style.css?v=18', './js/config.js?v=18', './js/moves.js?v=18', './js/app.js?v=18', './data/program.json?v=18', './manifest.json', './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png'];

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
const mins = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return h*60 + (m||0); };
// Pushes carry no text, so the wording comes from the plan the app last saved here.
// Two kinds: the morning heads-up (before the evening time) and the not-done nudge (after it).
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let title = 'Today’s 30 minutes', body = 'Open the app to see today’s plan.';
    try {
      const r = await (await caches.open(STATE)).match('./__state');
      if(r) {
        const s = await r.json(), now = new Date(), today = localISO(now), name = s.plan && s.plan[today];
        const done = (s.done || []).includes(today), nowMin = now.getHours()*60 + now.getMinutes();
        const morning = s.am && (!s.pm || nowMin < mins(s.pm));
        if(!name) { title = 'Rest day'; body = 'Nothing planned today. A walk still counts.'; }
        else if(done) { title = 'Done for today'; body = `${name} is logged. A walk tonight is a bonus.`; }
        else if(morning) { title = `Training day: ${name}`; body = (s.info && s.info[today]) || 'Open the app to see what’s in store.'; }
        else { title = 'We noticed you haven’t trained yet'; body = `${name} is still open. 30 minutes, or just the A pair. It still counts.`; }
      }
    } catch {}
    await self.registration.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'daily-reminder', renotify: true, data: { url: './' } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for(const c of list) if('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
