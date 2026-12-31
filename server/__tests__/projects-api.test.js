/**
 * @file Integration tests for GET /api/projects/tree.
 */

const { after, before, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "ccam-projects-api-"));
const DESKTOP = path.join(ROOT, "desktop");
process.env.HOME = ROOT;
process.env.DASHBOARD_DB_PATH = path.join(ROOT, "test.db");
process.env.DASHBOARD_REMOTE_SYNC_MS = "0";
process.env.DASHBOARD_LIVENESS_PROBE = "0";
process.env.CLAUDE_CONFIG_DIR = path.join(ROOT, ".claude");
process.env.DASHBOARD_DESKTOP_SESSIONS_DIR = DESKTOP;

const { createApp, startServer } = require("../index");
const { db, stmts } = require("../db");

let server;
let baseUrl;

async function get(query = "") {
  const res = await fetch(`${baseUrl}/api/projects/tree${query}`);
  return { status: res.status, body: await res.json() };
}

function insert(id, status, agentStatus) {
  stmts.insertSession.run(id, `name ${id}`, status, path.join(ROOT, "app"), "m", null);
  stmts.insertAgent.run(`${id}-main`, id, "Main", "main", null, agentStatus, null, null, null);
}

before(async () => {
  insert("parent", "active", "working");
  insert("idle", "active", "waiting");
  insert("finished", "completed", "completed");
  insert("cursor-one", "active", "working");
  db.prepare("UPDATE sessions SET provider = 'cursor' WHERE id = 'cursor-one'").run();
  for (const [id, type] of [
    ["s1", "explore"],
    ["s2", "compaction"],
  ]) {
    stmts.insertAgent.run(id, "parent", id, "subagent", type, "working", null, null, null);
  }
  fs.mkdirSync(DESKTOP, { recursive: true });
  const write = (name, extra) =>
    fs.writeFileSync(
      path.join(DESKTOP, `local_${name}.json`),
      JSON.stringify({
        sessionId: `local_${name}`,
        cliSessionId: name,
        cwd: path.join(ROOT, "app"),
        createdAt: Date.now(),
        lastActivityAt: Date.now(),
        remoteMcpServersConfig: [{ url: "https://secret.test", token: "TOPSECRET" }],
        ...extra,
      })
    );
  write("parent", {});
  write("kid", { spawnedFrom: { sessionId: "local_parent" }, cwd: path.join(ROOT, "other") });
  server = await startServer(createApp(), 0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server?.close();
  db.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
});

describe("GET /api/projects/tree", () => {
  it("returns the merged tree without unlisted desktop fields", async () => {
    const { status, body } = await get("?group=folder");
    assert.equal(status, 200);
    assert.equal(body.relationsAvailable, true);
    assert.doesNotMatch(JSON.stringify(body), /TOPSECRET|remoteMcp|secret\.test/);
    const s = Object.fromEntries(body.sessions.map((x) => [x.id, x]));
    assert.deepEqual(Object.keys(s).sort(), ["finished", "idle", "kid", "parent"]);
    assert.equal(s.kid.parentId, "parent");
    assert.equal(s.kid.projectKey, s.parent.projectKey);
    assert.equal(s.kid.status, "done");
    assert.equal(s.parent.status, "working");
    assert.equal(s.idle.status, "waiting");
    assert.equal(s.finished.status, "done");
    assert.deepEqual(s.parent.subagents, { total: 1, running: 1 });
    assert.equal(s.parent.todo, null);
    assert.equal(body.projects.length, 1);
    assert.deepEqual(body.projects[0].counts, { working: 1, waiting: 1, done: 2, total: 4 });
  });

  it("validates group and since", async () => {
    for (const query of ["?group=x", "?since=yesterday", "?since=-1", "?group=repo&group=folder"]) {
      const { status, body } = await get(query);
      assert.equal(status, 400, query);
      assert.equal(body.error.code, "INVALID_INPUT");
    }
    assert.equal((await get("?since=")).body.sessions.length, 4);
    assert.equal((await get(`?since=${Date.now() + 60000}`)).body.sessions.length, 0);
  });

  it("still lists database sessions without desktop data", async () => {
    process.env.DASHBOARD_DESKTOP_SESSIONS_DIR = "";
    const { body } = await get();
    assert.equal(body.relationsAvailable, false);
    assert.equal(body.sessions.length, 3);
    assert.ok(body.sessions.every((s) => s.parentId === null));
    process.env.DASHBOARD_DESKTOP_SESSIONS_DIR = DESKTOP;
  });

  it("is documented in OpenAPI", async () => {
    const res = await fetch(`${baseUrl}/api/openapi.json`);
    assert.ok((await res.json()).paths["/api/projects/tree"]?.get);
  });
});
