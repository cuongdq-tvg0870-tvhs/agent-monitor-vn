/**
 * @file projectTree.test.ts
 * @description Pure tree logic of the Projects page.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { describe, it, expect } from "vitest";
import {
  buildForest,
  countStates,
  defaultSession,
  displayTitle,
  filterForest,
  flattenForest,
  groupForest,
  pathTo,
  sinceFor,
  type ProjectSession,
  type TreeNode,
} from "../projectTree";

function s(id: string, patch: Partial<ProjectSession> = {}): ProjectSession {
  return {
    id,
    projectKey: "p",
    parentId: null,
    relation: null,
    title: id,
    cwd: null,
    folderLabel: "p",
    status: "done",
    needsAction: null,
    currentTool: null,
    model: null,
    startedAt: 1,
    lastActivityAt: 1,
    recap: null,
    prs: [],
    todo: null,
    subagents: { total: 0, running: 0 },
    hasOutput: true,
    inRange: true,
    archived: false,
    ...patch,
  };
}
const ids = (nodes: TreeNode[]) => nodes.map((n) => n.session.id);

describe("buildForest", () => {
  it("nests two levels and aggregates every descendant", () => {
    const [root] = buildForest([
      s("leaf", { parentId: "mid", status: "waiting" }),
      s("root"),
      s("mid", { parentId: "root", status: "working" }),
      s("other", { parentId: "root", startedAt: 2 }),
    ]);
    expect(ids(root!.children)).toEqual(["mid", "other"]);
    expect(ids(root!.children[0]!.children)).toEqual(["leaf"]);
    expect(root!.below).toEqual({ total: 3, attention: 0, working: 1, idle: 1, done: 1 });
    expect(root!.rank).toBe(1);
  });

  it("orders roots: a question, then running, then idle, then newest", () => {
    const forest = buildForest([
      s("old", { lastActivityAt: 1 }),
      s("new", { lastActivityAt: 9 }),
      s("run", { status: "working" }),
      s("idle", { status: "waiting" }),
      s("parent"),
      s("child", { parentId: "parent", needsAction: "approve" }),
    ]);
    expect(ids(forest)).toEqual(["parent", "run", "idle", "new", "old"]);
  });

  it("keeps sessions with a missing parent or a parent cycle", () => {
    const forest = buildForest([
      s("orphan", { parentId: "gone" }),
      s("a", { parentId: "b" }),
      s("b", { parentId: "a" }),
    ]);
    const all = flattenForest(forest, () => true).map((r) => r.node.session.id);
    expect(all.sort()).toEqual(["a", "b", "orphan"]);
    expect(pathTo([s("a", { parentId: "b" }), s("b", { parentId: "a" })], "a")).toHaveLength(2);
  });
});

describe("filterForest and flattenForest", () => {
  const forest = buildForest([
    s("root"),
    s("mid", { parentId: "root" }),
    s("leaf", { parentId: "mid", title: "Sửa đơn hàng", status: "working" }),
    s("sib", { parentId: "root", startedAt: 2 }),
  ]);

  it("keeps ancestors of a match, ignoring accents", () => {
    const rows = flattenForest(filterForest(forest, "sua don", "all"), () => true);
    expect(rows.map((r) => r.node.session.id)).toEqual(["root", "mid", "leaf"]);
    expect(filterForest(forest, "", "attention")).toEqual([]);
    expect(
      flattenForest(filterForest(forest, "", "working"), () => true).map((r) => r.depth)
    ).toEqual([0, 1, 2]);
  });

  it("hides collapsed children and describes connectors", () => {
    expect(flattenForest(forest, () => false)).toHaveLength(1);
    const rows = flattenForest(forest, () => true);
    expect(rows[2]).toMatchObject({ depth: 2, guides: [true], isLast: true, parentId: "mid" });
    expect(rows[3]).toMatchObject({ depth: 1, position: 2, siblings: 2 });
  });
});

describe("groupForest", () => {
  const day = (offset: number) => new Date(2026, 0, 5 - offset, 10).getTime();
  const sessions = [
    s("asks", { status: "waiting", needsAction: "Run it?" }),
    s("runs", { status: "working" }),
    s("rests", { status: "waiting" }),
    s("failed", { status: "error", lastActivityAt: day(1) }),
    s("today", { lastActivityAt: day(0) }),
    s("today-too", { lastActivityAt: day(0) - 1 }),
    s("busy parent", { lastActivityAt: day(3) }),
    s("busy child", { parentId: "busy parent", status: "working" }),
  ];

  it("puts each tree in the group of its most urgent session, finished ones by day", () => {
    const groups = groupForest(buildForest(sessions));
    expect(groups.map((g) => [g.state, ids(g.nodes)])).toEqual([
      ["attention", ["asks"]],
      ["working", ["busy parent", "runs"]],
      ["idle", ["rests"]],
      ["done", ["today", "today-too"]],
      ["done", ["failed"]],
    ]);
    expect(groups[3]!.day).toBe(new Date(2026, 0, 5).getTime());
  });

  it("keeps one group per status filter, whatever else a tree holds", () => {
    const forest = buildForest([
      s("root", { needsAction: "?" }),
      s("kid", { parentId: "root", status: "working" }),
    ]);
    const groups = groupForest(filterForest(forest, "", "working"), "working");
    expect(groups.map((g) => g.key)).toEqual(["working"]);
  });

  it("does not let an out-of-range ancestor lift its tree or the counts", () => {
    const list = [
      s("old", { needsAction: "?", inRange: false }),
      s("kid", { parentId: "old", lastActivityAt: day(0) }),
    ];
    expect(groupForest(buildForest(list)).map((g) => g.state)).toEqual(["done"]);
    expect(countStates(list)).toEqual({ total: 1, attention: 0, working: 0, idle: 0, done: 1 });
    expect(defaultSession(buildForest(list))).toBeNull();
  });
});

describe("defaultSession", () => {
  it("prefers a question, then the newest running session, then nothing", () => {
    const running = [
      s("a", { status: "working", lastActivityAt: 5 }),
      s("p"),
      s("b", { parentId: "p", status: "working", lastActivityAt: 9 }),
    ];
    expect(defaultSession(buildForest(running))).toBe("b");
    expect(defaultSession(buildForest([...running, s("q", { needsAction: "?" })]))).toBe("q");
    expect(defaultSession(buildForest([s("x"), s("y", { status: "waiting" })]))).toBeNull();
  });
});

describe("displayTitle", () => {
  it("drops the Done prefix only once the session is done", () => {
    expect(displayTitle(s("1", { title: "Done: Sửa đơn" }))).toBe("Sửa đơn");
    expect(displayTitle(s("2", { title: "DONE : done: x" }))).toBe("x");
    expect(displayTitle(s("3", { title: "Done: x", status: "working" }))).toBe("Done: x");
    expect(displayTitle(s("4", { title: "Done:" }))).toBe("Done:");
    expect(displayTitle(s("5", { title: "Donely" }))).toBe("Donely");
  });
});

describe("sinceFor", () => {
  it("handles today, rolling days and all", () => {
    const now = new Date(2026, 0, 5, 15, 30).getTime();
    expect(sinceFor("today", now)).toBe(new Date(2026, 0, 5).getTime());
    expect(sinceFor("3d", now)).toBe(now - 3 * 86_400_000);
    expect(sinceFor("all", now)).toBeUndefined();
  });
});
