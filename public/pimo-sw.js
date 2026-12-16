/* Network-only worker: never cache invitations, sessions or readings. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.mode !== "navigate" ||
      new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }).catch(() =>
    new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PIMO – Offline</title><body style="font-family:system-ui;padding:2rem;color:#5b4574"><h1>Keine Internetverbindung</h1><p>Bitte verbinden Sie Ihr Gerät mit dem Internet und öffnen Sie die Seite erneut. Zählerstände werden nur online übermittelt.</p><button onclick="location.reload()">Erneut versuchen</button></body></html>', {
      status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
    })
  ));
});
