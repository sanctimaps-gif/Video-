/*
 * Service worker du studio vidéo SanctiMaps.
 *
 * Il ne met rien en cache (le studio change souvent : les fichiers viennent
 * toujours du réseau, comme avant). Il sert à trois choses :
 *  - afficher les notifications « vidéo terminée » (sur iPhone, une application
 *    posée sur l'écran d'accueil ne peut en afficher que par un service worker) ;
 *  - au toucher d'une notification, rouvrir le studio sur la bonne vidéo ;
 *  - recevoir un vrai message push si un serveur en envoie un jour (même format).
 */
const VERSION = '2026-12-22 a';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Un message push (serveur) : { title, body, url, tag }.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() || '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Studio vidéo SanctiMaps', {
    body: data.body || '', tag: data.tag || 'studio', icon: 'studio/icons/icon-192.png', badge: 'studio/icons/icon-192.png',
    data: { url: data.url || './' },
  }));
});

// Toucher la notification : le studio déjà ouvert passe au premier plan et montre
// la vidéo ; sinon il s'ouvre directement dessus.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => c.url.startsWith(self.registration.scope));
    if (open) {
      open.postMessage({ type: 'open-video', url });
      return open.focus();
    }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'version') event.source?.postMessage({ type: 'sw-version', version: VERSION });
});
