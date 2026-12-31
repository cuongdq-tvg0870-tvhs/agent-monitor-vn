/**
 * @file The phone port end to end: what an unpaired, a paired and a revoked
 * device can reach, and that only the main port manages pairing.
 */

const { after, before, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const WebSocket = require("ws");

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "ccam-phone-server-"));
process.env.HOME = ROOT;
process.env.DASHBOARD_DATA_DIR = ROOT;
process.env.DASHBOARD_DB_PATH = path.join(ROOT, "test.db");
process.env.DASHBOARD_REMOTE_SYNC_MS = "0";
process.env.DASHBOARD_LIVENESS_PROBE = "0";
process.env.CLAUDE_CONFIG_DIR = path.join(ROOT, ".claude");
process.env.DASHBOARD_DESKTOP_SESSIONS_DIR = "";
process.env.DASHBOARD_PHONE_PORT = "4821";
process.env.DASHBOARD_PHONE_URL = "https://mac.example.ts.net:8443/ignored";

const { createApp, startServer } = require("../index");
const { startPhoneServer, liveMessage } = require("../phone-server");
const { getPhoneAccess } = require("../lib/phone-config");
const { broadcast } = require("../websocket");
const { stmts } = require("../db");

const HOST = "mac.example.ts.net:8443";
const ORIGIN = `https://${HOST}`;
const DIST = path.join(ROOT, "dist");
let main;
let phone;

/** Raw request: fetch() would not let a test choose Host. */
function call(port, url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: url, method, headers: { host: HOST, ...headers } },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
      }
    );
    req.on("error", reject);
    req.end(body);
  });
}
const onPhone = (url, options) => call(phone.port, url, options);
const onMain = (url, { headers, ...options } = {}) =>
  call(main.address().port, url, { ...options, headers: { host: "localhost", ...headers } });

const pairWith = (code, headers = {}) =>
  onPhone("/api/phone/pair", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify({ code }),
  });

async function pairDevice() {
  const created = await onMain("/api/phone/codes", { method: "POST" });
  const res = await pairWith(JSON.parse(created.text).code);
  assert.equal(res.status, 201);
  return {
    cookie: res.headers["set-cookie"][0].split(";")[0],
    setCookie: res.headers["set-cookie"][0],
    id: JSON.parse(res.text).device.id,
  };
}

function connect(headers) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${phone.port}/ws`, {
      headers: { host: HOST, ...headers },
    });
    ws.on("open", () => resolve({ ws }));
    ws.on("unexpected-response", (_req, res) => resolve({ status: res.statusCode }));
    ws.on("error", () => {});
  });
}

before(async () => {
  fs.mkdirSync(path.join(DIST, "assets"), { recursive: true });
  fs.mkdirSync(path.join(DIST, "icons"));
  fs.writeFileSync(path.join(DIST, "index.html"), "RAW");
  fs.writeFileSync(path.join(DIST, "assets", "app.js"), "APP");
  fs.writeFileSync(path.join(DIST, "icons", "icon-180.png"), "PNG");
  fs.writeFileSync(path.join(DIST, "manifest.json"), "{}");
  stmts.insertSession.run("sess-1", "one", "active", ROOT, "m", null);
  main = await startServer(createApp(), 0);
  phone = await startPhoneServer({
    port: 0,
    access: getPhoneAccess(),
    origin: ORIGIN,
    clientDist: DIST,
    renderIndex: () => "SHELL",
    projectsRouter: require("../routes/projects"),
    sessionsRouter: require("../routes/sessions"),
  });
});

after(() => {
  phone.close();
  require("../websocket").closeWebSocket();
  main.close();
  main.closeAllConnections();
  fs.rmSync(ROOT, { recursive: true, force: true });
});

describe("unpaired device", () => {
  it("gets 401 everywhere, with the pairing page instead of the app", async () => {
    for (const url of ["/", "/projects", "/index.html", "/assets/app.js", "/sw.js"]) {
      const res = await onPhone(url);
      assert.equal(res.status, 401, url);
      assert.match(res.text, /id="form"/);
      assert.doesNotMatch(res.text, /SHELL|RAW|APP/);
    }
    for (const url of [
      "/api/projects/tree",
      "/api/phone/me",
      "/api/health",
      "/api/settings/info",
    ]) {
      assert.equal((await onPhone(url)).status, 401, url);
    }
    assert.equal((await onPhone("/api/run", { method: "POST" })).status, 401);
    assert.equal((await connect({ origin: ORIGIN })).status, 401);
  });

  it("is not trusted for claiming to be local", async () => {
    const headers = { host: "localhost", "x-forwarded-for": "127.0.0.1" };
    assert.equal((await onPhone("/api/projects/tree", { headers })).status, 401);
    assert.equal((await onPhone("/api/phone/codes", { method: "POST", headers })).status, 401);
  });

  it("can load only the icons and the manifest", async () => {
    assert.equal((await onPhone("/icons/icon-180.png")).status, 200);
    assert.equal((await onPhone("/manifest.json")).status, 200);
    assert.equal((await onPhone("/icons/..%2findex.html")).status, 401);
  });

  it("cannot pair with a wrong code or from another site", async () => {
    const { code } = JSON.parse((await onMain("/api/phone/codes", { method: "POST" })).text);
    assert.equal((await pairWith(code, { origin: "https://evil.example" })).status, 403);
    assert.equal((await pairWith(code, { origin: "null" })).status, 403);
    assert.equal((await pairWith("AAAA-AAAA")).status, 401);
    assert.equal((await pairWith(code)).status, 201);
    assert.equal((await pairWith(code)).status, 401);
  });
});

describe("paired device", () => {
  let device;
  before(async () => {
    device = await pairDevice();
  });
  const get = (url, headers) => onPhone(url, { headers: { cookie: device.cookie, ...headers } });

  it("gets a hardened cookie", () => {
    assert.match(device.setCookie, /^__Host-am_phone=[\w-]{43}; Path=\/; Max-Age=2592000;/);
    for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"]) {
      assert.ok(device.setCookie.includes(flag), flag);
    }
  });

  it("reads the app and the allowed API", async () => {
    assert.equal((await get("/projects")).text, "SHELL");
    assert.equal((await get("/assets/app.js")).text, "APP");
    const tree = await get("/api/projects/tree?group=repo&since=");
    assert.equal(tree.status, 200);
    assert.ok(JSON.parse(tree.text).sessions.some((s) => s.id === "sess-1"));
    assert.equal((await get("/api/sessions/sess-1/transcripts")).status, 200);
    assert.equal((await get("/api/sessions/sess-1/transcript?limit=50")).status, 200);
    assert.equal(JSON.parse((await get("/api/phone/me")).text).device.id, device.id);
  });

  it("is refused every other API path, in any spelling", async () => {
    for (const url of [
      "/api",
      "/api/health",
      "/api/hooks/event",
      "/api/run",
      "/api/run/files?cwd=/",
      "/api/settings/info",
      "/api/settings/export",
      "/api/cc-config",
      "/api/codex-config",
      "/api/events",
      "/api/metrics",
      "/api/openapi.json",
      "/api/docs/",
      "/api/phone/status",
      "/api/sessions",
      "/api/sessions/sess-1",
      "/api/sessions/sess-1/stats",
      "/api/projects/tree/",
      "/API/settings/info",
      "/api/sessions/..%2f..%2fsettings/transcript",
      "/api/sessions/sess-1/transcript?agent_id=../../x",
      "/api/sessions/sess-1/transcript?agent_id=a&agent_id=b",
      "/api/projects/tree?providers=claude",
      "/api/projects/tree?cwd=/",
      "/api/projects/tree?__proto__=x",
    ]) {
      assert.equal((await get(url)).status, 403, url);
    }
    // Not under /api once parsed: the app shell, never an API answer.
    for (const url of ["//api/settings/info", "/x/../api/settings/info"]) {
      assert.ok(["SHELL"].includes((await get(url)).text), url);
    }
  });

  it("cannot write", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const url of [
        "/api/run",
        "/api/hooks/event",
        "/api/sessions/sess-1",
        "/api/phone/codes",
        "/",
      ]) {
        const res = await onPhone(url, {
          method,
          headers: { cookie: device.cookie, origin: ORIGIN },
        });
        assert.equal(res.status, 403, `${method} ${url}`);
      }
    }
  });

  it("is refused when the port is exposed through a public funnel", async () => {
    assert.equal((await get("/", { "tailscale-funnel-request": "?1" })).status, 403);
    const live = await connect({
      origin: ORIGIN,
      cookie: device.cookie,
      "tailscale-funnel-request": "?1",
    });
    assert.equal(live.status, 403);
  });

  it("gets reduced live updates until it is disconnected on the main port", async () => {
    assert.equal(
      (await connect({ origin: "https://evil.example", cookie: device.cookie })).status,
      403
    );
    const { ws } = await connect({ origin: ORIGIN, cookie: device.cookie });
    const received = [];
    ws.on("message", (m) => received.push(JSON.parse(m)));
    broadcast("run_stream", { text: "SECRET" });
    broadcast("new_event", { id: 7, session_id: "sess-1", tool_input: "SECRET" });
    await new Promise((resolve) => ws.once("message", resolve));
    assert.equal(received.length, 1);
    assert.deepEqual(received[0].data, { session_id: "sess-1" });

    const closed = new Promise((resolve) => ws.once("close", resolve));
    const res = await onMain(`/api/phone/devices/${device.id}`, { method: "DELETE" });
    assert.equal(res.status, 204);
    assert.equal(await closed, 4401);
    assert.equal((await get("/api/projects/tree")).status, 401);
  });

  it("can disconnect itself", async () => {
    device = await pairDevice();
    const leave = (origin) =>
      onPhone("/api/phone/unpair", { method: "POST", headers: { cookie: device.cookie, origin } });
    assert.equal((await leave("https://evil.example")).status, 403);
    assert.equal((await leave(ORIGIN)).status, 204);
    assert.equal((await get("/api/phone/me")).status, 401);
  });
});

describe("main port", () => {
  it("describes the phone view without any secret", async () => {
    const { id } = await pairDevice();
    const status = JSON.parse((await onMain("/api/phone/status")).text);
    assert.equal(status.enabled, true);
    assert.equal(status.url, ORIGIN);
    assert.ok(status.devices.some((d) => d.id === id && d.hash === undefined));
    const code = JSON.parse((await onMain("/api/phone/codes", { method: "POST" })).text);
    assert.match(code.code, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    assert.equal(code.pairUrl, `${ORIGIN}/#pair=${code.code.replace("-", "")}`);
  });

  it("refuses pairing requests started by another website", async () => {
    const headers = { origin: "https://evil.example" };
    assert.equal((await onMain("/api/phone/codes", { method: "POST", headers })).status, 403);
    assert.equal((await onMain("/api/phone/status", { headers: { host: HOST } })).status, 403);
  });

  it("is off without a port and never makes a code without an https address", async () => {
    const { DASHBOARD_PHONE_PORT: port, DASHBOARD_PHONE_URL: url } = process.env;
    try {
      process.env.DASHBOARD_PHONE_URL = "http://mac.example";
      assert.equal((await onMain("/api/phone/codes", { method: "POST" })).status, 409);
      delete process.env.DASHBOARD_PHONE_PORT;
      const status = JSON.parse((await onMain("/api/phone/status")).text);
      assert.deepEqual(status, { enabled: false, url: null, devices: [] });
    } finally {
      process.env.DASHBOARD_PHONE_PORT = port;
      process.env.DASHBOARD_PHONE_URL = url;
    }
  });
});

it("relays only known message types", () => {
  assert.equal(liveMessage("update_status", {}), null);
  assert.equal(liveMessage("alert_triggered", { id: "a" }), null);
  assert.deepEqual(JSON.parse(liveMessage("session_updated", { id: "a", cwd: "/x" })).data, {
    id: "a",
  });
});
