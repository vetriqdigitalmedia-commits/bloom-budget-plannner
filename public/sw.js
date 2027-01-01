/*
 * Bloom service worker.
 *
 * Responsibilities:
 *  - Receive Web Push messages from the send-reminders Edge Function and show
 *    them as system notifications (works while Bloom is closed).
 *  - Focus an existing Bloom tab (or open one) when a notification is clicked.
 *  - Keep the app shell installable with a network-first navigation fallback.
 *
 * It never caches API calls or partner/cloud requests.
 */

const CACHE_NAME = 'bloom-shell-v1';
const SHELL_URL = '/index.html';
const ICON_URL = '/icons/icon-192.png';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll([SHELL_URL, ICON_URL]))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for page navigations so deployments are picked up immediately,
  // falling back to the cached shell when the device is offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(SHELL_URL, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches.match(SHELL_URL).then(
            (cached) =>
              cached ||
              new Response(
                '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bloom — offline</title></head><body style="font-family:system-ui,sans-serif;padding:32px;max-width:34rem;margin:0 auto"><h1>Bloom is offline</h1><p>Reconnect to the internet to load Bloom. Your saved data will sync when you are back online.</p></body></html>',
                { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
              ),
          ),
        ),
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'Bloom reminder';
  const options = {
    body: payload.body || 'You have a reminder from Bloom.',
    icon: payload.icon || ICON_URL,
    badge: payload.badge || ICON_URL,
    tag: payload.tag || undefined,
    renotify: Boolean(payload.tag),
    data: { url: payload.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  const url = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && new URL(client.url).origin === self.location.origin) {
          return client.focus().then((focused) => {
            if (focused && 'navigate' in focused) {
              return focused.navigate(url).catch(() => focused);
            }
            return focused;
          });
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return undefined;
    }),
  );
});
