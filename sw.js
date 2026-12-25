// Healing Steps — service worker: κάνει την εφαρμογή εγκαταστάσιμη και ανοίγει χωρίς internet.
// Πάντα δοκιμάζει πρώτα το δίκτυο (για να έρχονται αμέσως οι ενημερώσεις) και μόνο αν δεν υπάρχει σύνδεση δίνει την αποθηκευμένη έκδοση.
const CACHE = 'hs-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && /^hs-v\d/.test(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return; // Supabase/Google κλπ. περνούν κατευθείαν
  e.respondWith(fetch(r).then(res => { if (res.ok && (r.mode === 'navigate' || SHELL.some(p => u.pathname.endsWith(p.replace('./', '/'))))) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r.mode === 'navigate' ? './index.html' : r, cp)); } return res; })
    .catch(() => caches.match(r.mode === 'navigate' ? './index.html' : r).then(m => m || caches.match('./index.html'))));
});

// Ειδοποιήσεις: π.χ. «Ο πελάτης συμπλήρωσε το ιστορικό». Πατώντας την ανοίγει η καρτέλα του πελάτη.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Healing Steps', {
    body: d.body || '', icon: './icon-192.png', badge: './icon-192.png', tag: d.tag || 'hs', renotify: true,
    vibrate: [120, 60, 120], data: { client: d.client || '' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const cid = (e.notification.data && e.notification.data.client) || '';
  const url = new URL('./' + (cid ? '?client=' + encodeURIComponent(cid) : ''), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(c => c.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ type: 'hs-open-client', client: cid }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
