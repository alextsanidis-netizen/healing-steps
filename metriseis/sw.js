// Η εφαρμογή μεταφέρθηκε στο /body-scan/ — αυτός ο service worker καθαρίζει και αφαιρεί τον εαυτό του.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('hs-metriseis-')).map(k=>caches.delete(k)))).then(()=>self.registration.unregister()).then(()=>self.clients.matchAll()).then(cs=>cs.forEach(c=>c.navigate('https://alextsanidis-netizen.github.io/body-scan/'))));});
