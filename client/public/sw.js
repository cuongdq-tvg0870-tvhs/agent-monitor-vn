/**
 * @description Service Worker: keeps the app shell so the installed app opens without a connection,
 * and shows push notifications. Never stores data: only what is on the list below.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

// Bump this when the caching rules change. New builds need no bump: pages are network-first and a
// new page brings its own files (see `keepShell`).
const CACHE_NAME = "dashboard-v3";
/** The one page kept, whatever address it was opened with. The query part cannot clash: no request
 *  with a query is ever stored. */
const SHELL_KEY = "?app-shell";
/** A phone waking up can hang on a dead connection for a minute; show the app well before that. */
const PAGE_WAIT_MS = 4000;

const scope = new URL(self.registration.scope);

/** Addresses served by the app itself. Anything else that is opened goes straight to the network. */
const PAGE =
  /^(projects|kanban|sessions(\/[^/]+)?|activity|analytics|workflows|cc-config|run|settings)?$/;
const ASSET = /^assets\/[\w.-]+$/;
const FILE = /^(manifest\.json|favicon\.svg|icons\/[a-z0-9-]+\.png)$/;

/**
 * What to do with a request: "page", "asset" or "file"; null leaves it to the browser, which is
 * where all data (/api, /ws) and everything unknown goes.
 */
function kindOf(request) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return null;
  const path = url.pathname.slice(scope.pathname.length);
  if (request.mode === "navigate") return PAGE.test(path) ? "page" : null;
  if (url.search) return null;
  if (ASSET.test(path)) return "asset";
  return FILE.test(path) ? "file" : null;
}

const isHtml = (response) => /^text\/html\b/i.test(response.headers.get("content-type") || "");

/** Only a plain 200 from this server. The pairing page is a 401, so it never gets past here. */
function isKeepable(response, kind) {
  if (response.status !== 200 || response.type !== "basic" || response.redirected) return false;
  // A missing file is answered with the app page; it must not be stored in the file's place.
  return isHtml(response) === (kind === "page");
}

const assetsIn = (html) => [...new Set(html.match(/assets\/[\w.-]+/g) || [])];

/**
 * Stores the page once every file it names is stored too, so the kept page always starts. Then
 * drops the files of earlier builds; fonts are named by the stylesheet, not by the page.
 */
async function keepShell(response) {
  const cache = await caches.open(CACHE_NAME);
  const html = await response.clone().text();
  const names = assetsIn(html);
  for (const name of names) {
    const url = new URL(name, scope).href;
    if (await cache.match(url)) continue;
    const file = await fetch(url);
    if (!isKeepable(file, "asset")) return;
    await cache.put(url, file);
  }
  await cache.put(new URL(SHELL_KEY, scope).href, response);

  let named = html;
  for (const name of names.filter((n) => n.endsWith(".css"))) {
    const sheet = await cache.match(new URL(name, scope).href);
    if (sheet) named += await sheet.text();
  }
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname.slice(scope.pathname.length);
    if (ASSET.test(path) && !named.includes(path.slice("assets/".length))) {
      await cache.delete(request);
    }
  }
}

async function openPage(event) {
  const { request } = event;
  const network = fetch(request).then((response) => {
    // A page opened with a query is the same page, but by rule only plain addresses are stored.
    if (isKeepable(response, "page") && !new URL(request.url).search) {
      event.waitUntil(keepShell(response.clone()).catch(() => {}));
    }
    return response;
  });
  const cache = await caches.open(CACHE_NAME);
  const shell = await cache.match(new URL(SHELL_KEY, scope).href);
  if (!shell) return network;

  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), PAGE_WAIT_MS);
  });
  // Keeps the worker alive until the late answer is stored for next time.
  event.waitUntil(network.catch(() => {}));
  try {
    const response = await Promise.race([network, late]);
    // 502 to 504: the proxy answers, but the computer or the dashboard behind it does not.
    if (response && ![502, 503, 504].includes(response.status)) return response;
  } catch {
    // No connection: the shell explains what to check.
  } finally {
    clearTimeout(timer);
  }
  return shell;
}

/** Build files have a hash in their name and never change. */
async function openAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const kept = await cache.match(request.url);
  if (kept) return kept;
  const response = await fetch(request);
  if (isKeepable(response, "asset")) await cache.put(request.url, response.clone());
  return response;
}

async function openFile(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (isKeepable(response, "file")) await cache.put(request.url, response.clone());
    return response;
  } catch (error) {
    const kept = await cache.match(request.url);
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // The page that installs the worker was loaded without it: fetch the shell now, or the first
  // start without a connection would find nothing. A failure must not block the install.
  event.waitUntil(
    fetch(new URL("projects", scope).href, { cache: "no-store" })
      .then((response) => (isKeepable(response, "page") ? keepShell(response) : undefined))
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const kind = kindOf(event.request);
  if (kind === "page") event.respondWith(openPage(event));
  else if (kind === "asset") event.respondWith(openAsset(event.request));
  else if (kind === "file") event.respondWith(openFile(event.request));
});

// --- Push notifications (existing) ---

self.addEventListener("push", (event) => {
  const data = event.data
    ? event.data.json()
    : { title: "Agent Monitor", body: "New notification" };
  const { title, ...options } = data;
  event.waitUntil(self.registration.showNotification(title, { silent: false, ...options }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: "window" }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.focus) {
          return client.focus();
        }
      }
    })
  );
});
