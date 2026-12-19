// Only static app files belong in this cache. Requests for chats, media,
// credentials, pairing links and status snapshots are always network-only.
const version = "acode-shell-v4"
const shell = ["./", "index.html", "app.js", "desktop.js", "style.css", "workflow.js", "workflow.css",
  "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest"]
const files = new Set(shell.map(name => new URL(name, self.registration.scope).href))
self.addEventListener("install", event => event.waitUntil(caches.open(version).then(cache => cache.addAll(shell))))
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(
  keys.filter(key => key.startsWith("acode-shell-") && key !== version).map(key => caches.delete(key)),
))))
self.addEventListener("fetch", event => {
  const request = event.request
  if (request.method !== "GET" || request.headers.has("authorization") || !files.has(request.url)) return
  event.respondWith(fetch(request).catch(async () => (await caches.open(version)).match(request)))
})
