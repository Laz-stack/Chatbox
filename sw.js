// Network-first service worker.
// Every same-origin GET asks the server first (revalidating past the browser's
// HTTP cache), so a reload always picks up a new deploy. The last good copy of
// each file is kept so the app still opens when offline.
const CACHE = 'chatbox-v1';
// Lounge models and rooms never change once published (a new one gets a new name): keep them cache-first.
const LOUNGE = 'chatbox-lounge';

// Pages sends Cache-Control: max-age=600, which lets the browser's in-memory
// cache reuse old files on reload without asking this worker. Re-label every
// response as no-cache so each load comes back through here.
function fresh(res) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE && key !== SHARE && key !== LOUNGE) await caches.delete(key);
      await self.clients.claim();
    })()
  );
});

// Android Share › Chatbox (manifest share_target): keep the shared card files (or a shared link)
// in a small cache for a moment, then open #/shared, which takes them out and starts the review.
const SHARE = 'chatbox-share';
async function takeShare(req) {
  const scope = self.registration.scope;
  try {
    const form = await req.formData();
    const cache = await caches.open(SHARE);
    for (const k of await cache.keys()) await cache.delete(k);
    const files = form.getAll('card').filter((f) => f && typeof f === 'object' && f.size > 0 && f.size <= 64 * 1024 * 1024).slice(0, 20);
    let i = 0;
    for (const f of files) await cache.put(new Request(`${scope}shared/${i++}`), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'card.png') } }));
    // What arrived, so #/shared can say why when there's no card (Android app hand-over checks).
    const seen = [];
    for (const [k, v] of form.entries()) seen.push(typeof v === 'object' ? `${k}: file ${v.name || '?'} (${v.type || 'no type'}, ${v.size} bytes)` : `${k}: ${String(v).slice(0, 40)}`);
    await cache.put(new Request(`${scope}shared/info`), new Response(seen.join('; ') || 'an empty form'));
    if (!files.length) {
      const link = String(form.get('url') || '').trim() || (String(form.get('text') || '').match(/https?:\/\/\S+/) || [''])[0];
      if (/^https?:\/\//.test(link)) await cache.put(new Request(`${scope}shared/link`), new Response(link.slice(0, 2000)));
    }
  } catch (err) {
    try {
      await (await caches.open(SHARE)).put(new Request(`${scope}shared/info`), new Response(`couldn't read it (${err?.message || err})`));
    } catch {}
  }
  return Response.redirect(`${scope}#/shared`, 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) return e.respondWith(takeShare(req));
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Archivo from Google Fonts: keep a copy so the installed app keeps its typeface offline.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(req);
        const net = fetch(req)
          .then((res) => {
            if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
            return res;
          })
          .catch(() => null);
        if (hit) return e.waitUntil(net), hit;
        return (await net) || Response.error();
      })()
    );
    return;
  }
  if (url.origin !== self.location.origin) return; // AI APIs: leave alone
  if (/\/proxy(\/|$)/.test(url.pathname)) return; // local relay, never cache
  if (url.pathname.includes('/download/')) return; // the Android app's APK: straight from the site
  if (/\/lounge\/(models|rooms)\//.test(url.pathname)) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(LOUNGE);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) e.waitUntil(cache.put(req, res.clone()));
        return res;
      })()
    );
    return;
  }

  e.respondWith(
    (async () => {
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
        }
        return fresh(res);
      } catch (err) {
        const hit = await caches.match(req);
        if (hit) return fresh(hit);
        if (req.mode === 'navigate') {
          const shell = await caches.match(new URL('./', self.registration.scope).href);
          if (shell) return fresh(shell);
        }
        throw err;
      }
    })()
  );
});

// "<name> replied" notification (js/device.js): open that chat in Chatbox.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = String(e.notification.data?.hash || '');
  const scope = self.registration.scope;
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = all.find((c) => c.url.startsWith(scope));
      if (win) {
        win.postMessage({ type: 'open', hash });
        return win.focus();
      }
      return self.clients.openWindow(`${scope}?open=${encodeURIComponent(hash)}`);
    })()
  );
});
