/**
 * @file The phone port: a second, read-only HTTP server for paired devices.
 *
 * It is a separate Express app on its own loopback port, meant to sit behind a
 * private HTTPS proxy such as `tailscale serve`. Every request that arrives
 * here is remote by definition; nothing is inferred from Host or forwarded
 * headers. The rules, in order:
 *
 *   1. icons and the manifest are public (iOS fetches them without cookies);
 *   2. POST /api/phone/pair trades a one-time code for a cookie;
 *   3. everything else needs that cookie, otherwise 401;
 *   4. only GET/HEAD, plus POST /api/phone/unpair for the device itself;
 *   5. only the API paths in {@link READABLE}; the rest is 403.
 */

const http = require("node:http");
const path = require("node:path");
const express = require("express");
const { WebSocketServer } = require("ws");
const { COOKIE_NAME, DEVICE_TTL_MS } = require("./lib/phone-access");
const { pairingPage } = require("./lib/phone-pairing-page");
const { onBroadcast } = require("./websocket");

const HOST = "127.0.0.1";
const HEARTBEAT_MS = 30_000;
const MAX_SOCKETS = 20;
/** Close code the client understands as "no longer paired". */
const UNPAIRED = 4401;

const ID = "[A-Za-z0-9_-]{1,128}";
/** The complete list of API reads a phone may do, with the query keys each accepts. */
const READABLE = [
  { path: /^\/api\/phone\/me$/, query: {} },
  { path: /^\/api\/projects\/tree$/, query: { group: /^(repo|folder)$/, since: /^\d{0,15}$/ } },
  { path: new RegExp(`^/api/sessions/${ID}/transcripts$`), query: {} },
  {
    path: new RegExp(`^/api/sessions/${ID}/transcript$`),
    query: {
      agent_id: new RegExp(`^${ID}$`),
      run_id: new RegExp(`^${ID}$`),
      limit: /^\d{1,4}$/,
      after: /^\d{1,12}$/,
      before: /^\d{1,12}$/,
      offset: /^\d{1,12}$/,
    },
  },
  {
    path: new RegExp(`^/api/sessions/${ID}/transcript-image$`),
    query: {
      line: /^\d{1,12}$/,
      index: /^\d{1,6}$/,
      agent_id: new RegExp(`^${ID}$`),
      run_id: new RegExp(`^${ID}$`),
    },
  },
];
const PUBLIC_FILE = /^\/(manifest\.json|favicon\.svg|icons\/[a-z0-9-]+\.png)$/;
const LIVE_TYPE =
  /^(session_(created|updated)|agent_(created|updated)|new_event|remote_data\.updated)$/;

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });

function isReadable(req) {
  const rule = READABLE.find((r) => r.path.test(req.path));
  if (!rule) return false;
  return Object.entries(req.query).every(
    ([key, value]) =>
      Object.hasOwn(rule.query, key) && typeof value === "string" && rule.query[key].test(value)
  );
}

/** Browsers always send Origin on POST and WebSocket upgrades; it must be this very site. */
function sameOrigin(req) {
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** Live updates only say that something changed; the content is then read through the API. */
function liveMessage(type, data) {
  if (!LIVE_TYPE.test(type)) return null;
  const slim = {};
  for (const key of ["id", "session_id"]) {
    if (typeof data?.[key] === "string") slim[key] = data[key];
  }
  return JSON.stringify({ type, data: slim, timestamp: new Date().toISOString() });
}

function cookie(value, maxAgeMs) {
  const maxAge = Math.floor(maxAgeMs / 1000);
  return `${COOKIE_NAME}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

/**
 * @param {object} deps
 * @param {ReturnType<import("./lib/phone-access").createPhoneAccess>} deps.access
 * @param {string|null} deps.origin public https origin, for the WebSocket CSP entry
 * @param {string} deps.clientDist
 * @param {() => string} deps.renderIndex the app shell's HTML
 * @param {import("express").Router} deps.projectsRouter
 * @param {import("express").Router} deps.sessionsRouter
 */
function createPhoneApp({
  access,
  origin,
  clientDist,
  renderIndex,
  projectsRouter,
  sessionsRouter,
}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");
  // Allowed paths are matched exactly, so the routers must not match more loosely.
  app.enable("case sensitive routing");
  app.enable("strict routing");

  const socketSource = origin ? ` ${origin.replace(/^https/, "wss")}` : "";
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        `img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'${socketSource}; ` +
        "manifest-src 'self'; worker-src 'self'; base-uri 'self'; form-action 'none'; " +
        "frame-ancestors 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    });
    // Tailscale marks requests that came in from the public internet. This port is private.
    if (req.headers["tailscale-funnel-request"] !== undefined) {
      return fail(res, 403, "PRIVATE_ONLY", "not available from the public internet");
    }
    next();
  });

  const files = express.static(clientDist, {
    index: false,
    dotfiles: "ignore",
    redirect: false,
    setHeaders(res, file) {
      const hashed = file.startsWith(path.join(clientDist, "assets") + path.sep);
      res.set("Cache-Control", hashed ? "private, max-age=31536000, immutable" : "no-cache");
    },
  });
  app.use((req, res, next) => {
    const read = req.method === "GET" || req.method === "HEAD";
    return read && PUBLIC_FILE.test(req.path) ? files(req, res, next) : next();
  });

  app.post("/api/phone/pair", express.json({ limit: "1kb" }), (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "BAD_ORIGIN", "origin not allowed");
    const paired = access.pair(req.body?.code, req.headers["user-agent"]);
    if (!paired) return fail(res, 401, "BAD_CODE", "wrong or expired code");
    res.set("Set-Cookie", cookie(paired.secret, DEVICE_TTL_MS));
    res.status(201).json({ device: paired.device });
  });

  app.use((req, res, next) => {
    req.phoneDevice = access.authenticate(req.headers.cookie);
    if (req.phoneDevice) return next();
    if (req.path.startsWith("/api") || !["GET", "HEAD"].includes(req.method)) {
      return fail(res, 401, "UNPAIRED", "this device is not paired");
    }
    const page = pairingPage();
    res.set("Content-Security-Policy", page.csp);
    res.status(401).type("html").send(page.html);
  });

  app.post("/api/phone/unpair", (req, res) => {
    if (!sameOrigin(req)) return fail(res, 403, "BAD_ORIGIN", "origin not allowed");
    access.revoke(req.phoneDevice.id);
    res.set("Set-Cookie", cookie("", 0));
    res.status(204).end();
  });

  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return fail(res, 403, "READ_ONLY", "the phone view is read-only");
    }
    if (/^\/api(\/|$)/i.test(req.path) && !isReadable(req)) {
      return fail(res, 403, "NOT_ALLOWED", "not available on the phone view");
    }
    next();
  });

  app.get("/api/phone/me", (req, res) => {
    const { id, name, createdAt, expiresAt } = req.phoneDevice;
    res.json({ device: { id, name, createdAt, expiresAt } });
  });
  app.use("/api/projects", projectsRouter);
  app.use("/api/sessions", sessionsRouter);

  app.get("/index.html", (_req, res) => res.redirect("/"));
  app.use(files);
  app.get("*", (_req, res) => {
    res.set("Cache-Control", "no-cache");
    res.type("html").send(renderIndex());
  });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error?.status >= 400 && error?.status < 500 ? error.status : 500;
    fail(res, status, "REQUEST_FAILED", "Request failed");
  });
  return app;
}

function attachLiveUpdates(server, access) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const refuse = (socket, status) => {
    socket.on("error", () => {});
    socket.once("finish", () => socket.destroy());
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };

  server.on("upgrade", (req, socket, head) => {
    if (req.headers["tailscale-funnel-request"] !== undefined) {
      return refuse(socket, "403 Forbidden");
    }
    const device = access.authenticate(req.headers.cookie);
    if (!device) return refuse(socket, "401 Unauthorized");
    if (req.url.split("?")[0] !== "/ws" || !sameOrigin(req)) return refuse(socket, "403 Forbidden");
    if (wss.clients.size >= MAX_SOCKETS) return refuse(socket, "503 Service Unavailable");
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.deviceId = device.id;
      ws.isAlive = true;
      ws.on("pong", () => (ws.isAlive = true));
      ws.on("error", () => ws.terminate());
    });
  });

  const offBroadcast = onBroadcast((type, data) => {
    const message = wss.clients.size ? liveMessage(type, data) : null;
    if (!message) return;
    for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(message);
  });
  const offRevoke = access.onRevoke((id) => {
    for (const ws of wss.clients) if (ws.deviceId === id) ws.close(UNPAIRED, "unpaired");
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!access.isPaired(ws.deviceId)) ws.close(UNPAIRED, "unpaired");
      else if (!ws.isAlive) ws.terminate();
      else {
        ws.isAlive = false;
        ws.ping();
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return () => {
    offBroadcast();
    offRevoke();
    clearInterval(heartbeat);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  };
}

/** Listens on loopback only, whatever DASHBOARD_HOST says. */
function startPhoneServer({ port, access, ...deps }) {
  const server = http.createServer(createPhoneApp({ access, ...deps }));
  const detach = attachLiveUpdates(server, access);
  return new Promise((resolve, reject) => {
    server.once("error", (error) => {
      detach();
      reject(error);
    });
    server.listen(port, HOST, () => {
      resolve({
        port: server.address().port,
        close() {
          detach();
          server.close();
          server.closeAllConnections();
        },
      });
    });
  });
}

module.exports = { createPhoneApp, startPhoneServer, liveMessage };
