/**
 * @file Unit tests for the desktop session reader and the Projects tree builder.
 */

const { after, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { readDesktopSessions, resolveDir, pickRecord } = require("../lib/desktop-sessions");
const { buildProjectTree, repoSlug } = require("../lib/project-tree");

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ccam-project-tree-")));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const record = (name, extra = {}) =>
  pickRecord({
    sessionId: `local_${name}`,
    cliSessionId: name,
    cwd: path.join(ROOT, "plain", name),
    createdAt: 1000,
    lastActivityAt: 2000,
    ...extra,
  });
const row = (id, extra = {}) => ({
  id,
  name: `db ${id}`,
  status: "done",
  cwd: null,
  model: null,
  startedAt: 1000,
  lastActivityAt: 2000,
  remoteUrl: null,
  currentTool: null,
  subagents: { total: 0, running: 0 },
  ...extra,
});
const childOf = (name, extra = {}) => ({ spawnedFrom: { sessionId: `local_${name}` }, ...extra });
const build = (records, extra = {}) =>
  buildProjectTree({ dbSessions: [], records, group: "folder", since: null, ...extra });
const byId = (tree) => Object.fromEntries(tree.sessions.map((s) => [s.id, s]));
const pr = (repo, n = 1) => ({ prNumber: n, repo, url: `https://x.test/${repo}/pull/${n}` });

function makeRepo(name, origin) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(path.join(dir, ".git"), { recursive: true });
  const config = origin ? `[remote "origin"]\n\turl = ${origin}\n` : "[core]\n";
  fs.writeFileSync(path.join(dir, ".git", "config"), config);
  return dir;
}

function makeWorktree(main, name) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ".git"), `gitdir: ${main}/.git/worktrees/${name}\n`);
  return dir;
}

describe("desktop session reader", () => {
  it("reads nested files, skips broken ones, keeps only whitelisted fields, sees changes", async () => {
    const dir = path.join(ROOT, "desktop");
    const nested = path.join(dir, "a", "b");
    fs.mkdirSync(nested, { recursive: true });
    const file = path.join(nested, "local_one.json");
    const data = {
      sessionId: "local_one",
      cliSessionId: "one",
      title: "First",
      remoteMcpServersConfig: [{ token: "secret" }],
      prs: [pr("o/r"), { prNumber: 2, repo: "o/r", url: "http://insecure.test" }, null],
      priorCliSessionIds: "wrong type",
      createdAt: "not a date",
    };
    fs.writeFileSync(file, JSON.stringify(data));
    fs.writeFileSync(path.join(nested, "local_broken.json"), "{ nope");
    fs.writeFileSync(path.join(nested, "local_null.json"), "null");
    fs.writeFileSync(path.join(nested, "other.json"), JSON.stringify(data));

    const first = await readDesktopSessions(dir);
    assert.equal(first.available, true);
    assert.equal(first.records.length, 1);
    assert.deepEqual(
      first.records[0].prs.map((p) => p.number),
      [1]
    );
    assert.deepEqual(first.records[0].priorCliSessionIds, []);
    assert.equal(first.records[0].createdAt, null);
    assert.doesNotMatch(JSON.stringify(first), /secret|remoteMcp/);

    fs.writeFileSync(file, JSON.stringify({ ...data, title: "Renamed session" }));
    assert.equal((await readDesktopSessions(dir)).records[0].title, "Renamed session");
    fs.rmSync(file);
    assert.equal((await readDesktopSessions(dir)).records.length, 0);
  });

  it("reports unavailable for a missing or disabled directory", async () => {
    assert.equal((await readDesktopSessions(path.join(ROOT, "missing"))).available, false);
    assert.equal(resolveDir({ DASHBOARD_DESKTOP_SESSIONS_DIR: "" }), "");
    assert.equal((await readDesktopSessions("")).available, false);
  });
});

describe("project tree", () => {
  it("links two levels and forks, keeping children in the root's project", async () => {
    const tree = await build([
      record("root"),
      record("child", childOf("root")),
      record("grand", childOf("child")),
      record("fork", { forkedFromSessionId: "local_root" }),
      record("userfork", { spawnedFrom: { sessionId: "local_root", userFork: true } }),
      record("orphan", childOf("gone")),
    ]);
    const s = byId(tree);
    assert.equal(s.child.parentId, "root");
    assert.equal(s.grand.parentId, "child");
    assert.equal(s.child.relation, "spawned");
    assert.equal(s.fork.relation, "forked");
    assert.equal(s.userfork.relation, "forked");
    assert.equal(s.orphan.parentId, null);
    assert.equal(s.orphan.relation, null);
    assert.equal(s.grand.projectKey, s.root.projectKey);
    assert.equal(s.grand.folderLabel, "grand");
    assert.equal(tree.projects.length, 2);
  });

  it("breaks cycles", async () => {
    const tree = await build([
      record("a", childOf("b")),
      record("b", childOf("c")),
      record("c", childOf("a")),
      record("self", childOf("self")),
    ]);
    assert.equal(tree.sessions.filter((s) => !s.parentId).length, 2);
    assert.equal(
      tree.projects.reduce((n, p) => n + p.counts.total, 0),
      4
    );
  });

  it("keeps out-of-range ancestors without counting them", async () => {
    const tree = await build(
      [
        record("old", { lastActivityAt: 10 }),
        record("new", childOf("old", { lastActivityAt: 5000 })),
        record("stale", { lastActivityAt: 10 }),
      ],
      { since: 1000 }
    );
    const s = byId(tree);
    assert.equal(s.old.inRange, false);
    assert.equal(s.new.parentId, "old");
    assert.equal(s.stale, undefined);
    assert.equal(tree.projects[0].counts.total, 1);
  });

  it("merges prior ids and database rows without duplicates", async () => {
    const tree = await build(
      [
        record("now", { priorCliSessionIds: ["before"], title: "Desktop title" }),
        record("kid", childOf("now", { needsAction: "x", turnWrapUp: {} })),
      ],
      { dbSessions: [row("before", { startedAt: 500 }), row("now"), row("dbonly")] }
    );
    const s = byId(tree);
    assert.deepEqual(Object.keys(s).sort(), ["dbonly", "kid", "now"]);
    assert.equal(s.now.startedAt, 500);
    assert.equal(s.now.title, "Desktop title");
    assert.equal(s.now.hasOutput, true);
    assert.equal(s.kid.hasOutput, false);
    assert.equal(s.dbonly.title, "db dbonly");
  });

  it("caps the last turn report and hides needsAction while working", async () => {
    const report = { lastTurnReport: "r".repeat(900), postTurnSummary: { needs_action: "Reply" } };
    const tree = await build([record("a", report), record("b", report)], {
      dbSessions: [row("a", { status: "working" })],
    });
    assert.equal(byId(tree).a.needsAction, null);
    assert.equal(byId(tree).b.needsAction, "Reply");
    assert.equal(byId(tree).b.recap.length, 300);
  });

  it("drops a leftover question once the user closed the session", async () => {
    const asks = { postTurnSummary: { needs_action: "Reply" } };
    const tree = await build([
      record("open", { ...asks, title: "Doneness check" }),
      record("renamed", { ...asks, title: "Done: fix login" }),
      record("archived", { ...asks, isArchived: true }),
    ]);
    const nodes = byId(tree);
    assert.equal(nodes.open.needsAction, "Reply");
    assert.equal(nodes.renamed.needsAction, null);
    assert.equal(nodes.archived.needsAction, null);
  });

  it("folds worktree folders into their origin", async () => {
    const tree = await build([
      record("a", { cwd: "/w/app/.claude/worktrees/x" }),
      record("b", { cwd: "/w/app" }),
      record("c", { cwd: "/w/app-wt", originCwd: "/w/app" }),
    ]);
    assert.deepEqual(
      tree.projects.map((p) => p.key),
      ["folder:/w/app"]
    );
  });

  it("groups by repository: PR first, then worktrees, learned paths, remote url, folder", async () => {
    const main = makeRepo("mono", "git@github.com:Org/mono.git");
    const live = makeWorktree(main, "wt-live");
    const bare = makeRepo("local-only", null);
    const gone = path.join(ROOT, "wt-deleted");
    const tree = await build(
      [
        record("pr", { prs: [pr("Org/mono")], writtenRepositories: [gone] }),
        record("worktree", { writtenRepositories: [live] }),
        record("deleted", { writtenRepositories: [gone] }),
        record("unknown", { writtenRepositories: [path.join(ROOT, "wt-nobody")] }),
        record("local", { writtenRepositories: [bare] }),
        record("remote", {}),
        record("cwd", { cwd: live }),
      ],
      {
        group: "repo",
        dbSessions: [row("remote", { remoteUrl: "https://u:p@github.com/org/mono.git" })],
      }
    );
    const s = byId(tree);
    for (const id of ["pr", "worktree", "deleted", "remote", "cwd"]) {
      assert.equal(s[id].projectKey, "repo:org/mono", id);
    }
    assert.equal(s.unknown.projectKey, `folder:${path.join(ROOT, "plain", "unknown")}`);
    assert.equal(s.local.projectKey, `repo:${bare}`);
    assert.equal(tree.projects.find((p) => p.key === "repo:org/mono").path, main);
  });

  it("learns nothing from a path tied to two PR repositories", async () => {
    const gone = path.join(ROOT, "wt-shared");
    const tree = await build(
      [
        record("a", { prs: [pr("o/one")], writtenRepositories: [gone] }),
        record("b", { prs: [pr("o/two")], writtenRepositories: [gone] }),
        record("c", { writtenRepositories: [gone] }),
      ],
      { group: "repo" }
    );
    assert.match(byId(tree).c.projectKey, /^folder:/);
  });

  it("normalizes remote forms to owner/name", () => {
    for (const url of ["o/r", "git@host.com:o/r.git", "ssh://git@host.com/o/r", "github.com/o/r"]) {
      assert.equal(repoSlug(url), "o/r", url);
    }
    for (const value of ["/abs/o/r", "name", "", null, "../a/b"])
      assert.equal(repoSlug(value), null);
  });
});

describe("chatUrl", () => {
  const record = (extra) => pickRecord({ sessionId: "local_a", cliSessionId: "a", ...extra });

  it("links to the newest Remote Control session and ignores anything else", () => {
    assert.equal(
      record({ bridgeSessionIds: ["session_01OldOldOld", "session_01NewNewNew"] }).chatUrl,
      "https://claude.ai/code/session_01NewNewNew"
    );
    for (const ids of [undefined, [], "session_01NewNewNew", [7], ["session_01/../../x?y"]]) {
      assert.equal(record({ bridgeSessionIds: ids }).chatUrl, null);
    }
  });

  it("is dropped for archived sessions", async () => {
    const link = { bridgeSessionIds: ["session_01NewNewNew"], lastActivityAt: 5, createdAt: 1 };
    for (const [isArchived, expected] of [
      [false, "https://claude.ai/code/session_01NewNewNew"],
      [true, null],
    ]) {
      const { sessions } = await buildProjectTree({
        dbSessions: [],
        records: [record({ ...link, isArchived })],
        group: "folder",
        since: null,
      });
      assert.equal(sessions[0].chatUrl, expected);
    }
  });
});
