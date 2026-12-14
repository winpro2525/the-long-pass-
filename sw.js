const VERSION = 'tlp-creator-v33';
const SHELL = [
  './', './index.html', './works.html', './notes.html', './about.html', './item.html', './admin.html', './privacy.html',
  './students.html', './announcements.html', './content.html', './exams.html',
  './homework.html', './results.html', './members.html', './hall.html', './chat.html',
  './contact.html', './icons/creator-mark.svg', './assets/app.css', './assets/app.js', './offline.html',
  './manifest.json', './assets/vendor/supabase.js', './icons/favicon-32.png', './icons/icon-192.png',
  './icons/icon-512.png', './icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(caches.open(VERSION).then(cache => Promise.all(
    SHELL.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => null))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name !== VERSION).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) caches.open(VERSION).then(cache => cache.put(request, response.clone())).catch(() => {});
        return response;
      } catch {
        return (await caches.match(request, { ignoreSearch: true })) || caches.match('./offline.html');
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) caches.open(VERSION).then(cache => cache.put(request, response.clone())).catch(() => {});
      return response;
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
