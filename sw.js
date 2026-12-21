// Healing Steps — service worker: κάνει την εφαρμογή εγκαταστάσιμη και ανοίγει χωρίς internet.
// Πάντα δοκιμάζει πρώτα το δίκτυο (για να έρχονται αμέσως οι ενημερώσεις) και μόνο αν δεν υπάρχει σύνδεση δίνει την αποθηκευμένη έκδοση.
const CACHE = 'hs-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && /^hs-v\d/.test(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return; // Supabase/Google κλπ. περνούν κατευθείαν
  e.respondWith(fetch(r).then(res => { if (res.ok && (r.mode === 'navigate' || SHELL.some(p => u.pathname.endsWith(p.replace('./', '/'))))) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r.mode === 'navigate' ? './index.html' : r, cp)); } return res; })
    .catch(() => caches.match(r.mode === 'navigate' ? './index.html' : r).then(m => m || caches.match('./index.html'))));
});
