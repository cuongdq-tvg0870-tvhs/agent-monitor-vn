/**
 * @file projectTree.ts
 * @description Types of `GET /api/projects/tree` plus the pure logic of the Projects page:
 * building the parent/child forest, ordering, aggregating, grouping, filtering and flattening it.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

export type ProjectGroup = "repo" | "folder";
export type ProjectRange = "today" | "3d" | "7d" | "all";
/** What a session means to the reader; also the order of the groups in the list. */
export type SessionState = "attention" | "working" | "idle" | "done";
export type StatusFilter = "all" | SessionState;
export type TreeStatus = "working" | "waiting" | "error" | "done";

export interface ProjectSummary {
  key: string;
  label: string;
  path: string | null;
  kind: "repo" | "folder";
  counts: { working: number; waiting: number; done: number; total: number };
  lastActivityAt: number;
}

export interface ProjectSession {
  id: string;
  projectKey: string;
  parentId: string | null;
  relation: "spawned" | "forked" | null;
  title: string;
  cwd: string | null;
  folderLabel: string;
  status: TreeStatus;
  needsAction: string | null;
  currentTool: string | null;
  model: string | null;
  startedAt: number;
  lastActivityAt: number;
  recap: string | null;
  prs: { number: number; repo: string; url: string; state: string }[];
  todo: { done: number; total: number } | null;
  subagents: { total: number; running: number };
  hasOutput: boolean;
  inRange: boolean;
  archived: boolean;
  /** Opens the session in Claude when Remote Control is on. Read it through `chatUrlOf`. */
  chatUrl?: string | null;
}

export interface ProjectTree {
  generatedAt: number;
  relationsAvailable: boolean;
  projects: ProjectSummary[];
  sessions: ProjectSession[];
}

export interface TreeNode {
  session: ProjectSession;
  children: TreeNode[];
  /** Totals over every descendant (the node itself excluded). */
  below: { total: number } & Record<SessionState, number>;
  /** Most urgent state in the tree, node included: index into {@link SESSION_STATES}. */
  rank: number;
  latest: number;
}

export interface TreeRow {
  node: TreeNode;
  depth: number;
  parentId: string | null;
  expanded: boolean;
  isLast: boolean;
  /** One entry per ancestor level below the root: does that ancestor have a later sibling? */
  guides: boolean[];
  position: number;
  siblings: number;
}

export const SESSION_STATES: SessionState[] = ["attention", "working", "idle", "done"];

/** `error` counts as done: the session stopped, and nothing is asked of the user. */
export function stateOf(s: ProjectSession): SessionState {
  if (s.needsAction) return "attention";
  if (s.status === "working") return "working";
  return s.status === "waiting" ? "idle" : "done";
}

/** Drops the "Done:" prefix people put on finished sessions; the status icon already says it. */
export function displayTitle(s: ProjectSession): string {
  if (stateOf(s) !== "done") return s.title;
  return s.title.replace(/^\s*(done\s*:\s*)+/i, "") || s.title;
}

export function countStates(sessions: ProjectSession[]) {
  const counts = { total: 0, attention: 0, working: 0, idle: 0, done: 0 };
  for (const s of sessions) {
    if (!s.inRange) continue;
    counts.total++;
    counts[stateOf(s)]++;
  }
  return counts;
}

export function sinceFor(range: ProjectRange, now = Date.now()): number | undefined {
  if (range === "all") return undefined;
  if (range === "today") return new Date(now).setHours(0, 0, 0, 0);
  return now - (range === "3d" ? 3 : 7) * 86_400_000;
}

function rootOrder(a: TreeNode, b: TreeNode): number {
  return a.rank - b.rank || b.latest - a.latest || a.session.id.localeCompare(b.session.id);
}

function childOrder(a: TreeNode, b: TreeNode): number {
  return a.session.startedAt - b.session.startedAt || a.session.id.localeCompare(b.session.id);
}

export function buildForest(sessions: ProjectSession[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>();
  for (const session of sessions) {
    nodes.set(session.id, {
      session,
      children: [],
      below: { total: 0, attention: 0, working: 0, idle: 0, done: 0 },
      rank: SESSION_STATES.length - 1,
      latest: session.lastActivityAt,
    });
  }
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.session.parentId ? nodes.get(node.session.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }

  const seen = new Set<TreeNode>();
  const visit = (node: TreeNode) => {
    seen.add(node);
    // Ancestors kept only to complete the tree must not lift it into a more urgent group.
    if (node.session.inRange) node.rank = SESSION_STATES.indexOf(stateOf(node.session));
    node.children = node.children.filter((c) => !seen.has(c));
    for (const child of node.children) {
      visit(child);
      node.below.total += 1 + child.below.total;
      for (const state of SESSION_STATES) node.below[state] += child.below[state];
      node.below[stateOf(child.session)]++;
      node.rank = Math.min(node.rank, child.rank);
      node.latest = Math.max(node.latest, child.latest);
    }
    node.children.sort(childOrder);
  };
  roots.forEach(visit);
  // Sessions caught in a parent cycle have no root; surface them instead of dropping them.
  for (const node of nodes.values()) {
    if (!seen.has(node)) {
      visit(node);
      roots.push(node);
    }
  }
  return roots.sort(rootOrder);
}

export function hasActiveBelow(node: TreeNode): boolean {
  return node.below.total > node.below.done;
}

export function matchesStatus(s: ProjectSession, filter: StatusFilter): boolean {
  return filter === "all" || (stateOf(s) === filter && s.inRange);
}

const fold = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

/** Keeps matching nodes and their ancestors. Aggregates stay those of the unfiltered tree. */
export function filterForest(forest: TreeNode[], query: string, status: StatusFilter): TreeNode[] {
  const q = fold(query.trim());
  if (!q && status === "all") return forest;
  const walk = (node: TreeNode): TreeNode | null => {
    const children = node.children.map(walk).filter((c): c is TreeNode => !!c);
    const self = matchesStatus(node.session, status) && fold(node.session.title).includes(q);
    return self || children.length ? { ...node, children } : null;
  };
  return forest.map(walk).filter((n): n is TreeNode => !!n);
}

export interface TreeSection {
  key: string;
  state: SessionState;
  /** Local midnight of the day the trees were last active; only for finished ones. */
  day: number | null;
  nodes: TreeNode[];
}

/** Splits an ordered forest by urgency; finished trees are split again by day, newest first. */
export function groupForest(forest: TreeNode[], status: StatusFilter = "all"): TreeSection[] {
  const sections = new Map<string, TreeSection>();
  for (const node of forest) {
    // Under a status filter every tree is there because of that status, whatever else it holds.
    const state = status === "all" ? SESSION_STATES[node.rank]! : status;
    const day = state === "done" ? new Date(node.latest).setHours(0, 0, 0, 0) : null;
    const key = day === null ? state : `done:${day}`;
    const section = sections.get(key);
    if (section) section.nodes.push(node);
    else sections.set(key, { key, state, day, nodes: [node] });
  }
  return [...sections.values()].sort(
    (a, b) =>
      SESSION_STATES.indexOf(a.state) - SESSION_STATES.indexOf(b.state) ||
      (b.day ?? 0) - (a.day ?? 0)
  );
}

/** The session worth opening first: the first question shown, else the newest running one. */
export function defaultSession(forest: TreeNode[]): string | null {
  const all: ProjectSession[] = [];
  const walk = (node: TreeNode) => {
    if (node.session.inRange) all.push(node.session);
    node.children.forEach(walk);
  };
  forest.forEach(walk);
  const asking = all.find((s) => stateOf(s) === "attention");
  if (asking) return asking.id;
  const running = all.filter((s) => stateOf(s) === "working");
  return running.sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0]?.id ?? null;
}

export function flattenForest(
  roots: TreeNode[],
  isExpanded: (node: TreeNode) => boolean
): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (list: TreeNode[], depth: number, parentId: string | null, guides: boolean[]) => {
    list.forEach((node, index) => {
      const isLast = index === list.length - 1;
      const expanded = node.children.length > 0 && isExpanded(node);
      rows.push({
        node,
        depth,
        parentId,
        expanded,
        isLast,
        guides,
        position: index + 1,
        siblings: list.length,
      });
      if (expanded) {
        walk(node.children, depth + 1, node.session.id, depth ? [...guides, !isLast] : guides);
      }
    });
  };
  walk(roots, 0, null, []);
  return rows;
}

/** Chain from the root down to the session itself; empty when the id is unknown. */
export function pathTo(sessions: ProjectSession[], id: string): ProjectSession[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const path: ProjectSession[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

export interface PhoneItem {
  session: ProjectSession;
  parent: ProjectSession | null;
  below: TreeNode["below"];
}

export interface PhoneSection {
  key: string;
  state: SessionState;
  day: number | null;
  items: PhoneItem[];
}

/**
 * The phone list is flat: a child asking something stands on its own instead of inside its
 * parent's tree. Finished children stay out (their parent lists them), unless searched for.
 */
export function phoneSections(sessions: ProjectSession[], query = ""): PhoneSection[] {
  const q = fold(query.trim());
  const items: PhoneItem[] = [];
  const walk = (node: TreeNode, parent: ProjectSession | null) => {
    const { session, below } = node;
    const wanted = q
      ? fold(session.title).includes(q)
      : !parent?.inRange || stateOf(session) !== "done";
    if (session.inRange && wanted) items.push({ session, parent, below });
    node.children.forEach((child) => walk(child, session));
  };
  buildForest(sessions).forEach((node) => walk(node, null));
  items.sort((a, b) => b.session.lastActivityAt - a.session.lastActivityAt);

  const sections = new Map<string, PhoneSection>();
  for (const item of items) {
    const state = stateOf(item.session);
    const day =
      state === "done" ? new Date(item.session.lastActivityAt).setHours(0, 0, 0, 0) : null;
    const key = day === null ? state : `done:${day}`;
    const section = sections.get(key);
    if (section) section.items.push(item);
    else sections.set(key, { key, state, day, items: [item] });
  }
  return [...sections.values()].sort(
    (a, b) =>
      SESSION_STATES.indexOf(a.state) - SESSION_STATES.indexOf(b.state) ||
      (b.day ?? 0) - (a.day ?? 0)
  );
}

export interface ProjectRow {
  key: string;
  label: string;
  path: string | null;
  /** Parent folder, only when two projects share a name. */
  hint: string;
  counts: ReturnType<typeof countStates>;
  latest: number;
}

/** Projects with their session counts, in the server's order. */
export function projectRows(projects: ProjectSummary[], sessions: ProjectSession[]): ProjectRow[] {
  const byKey = new Map<string, ProjectSession[]>();
  for (const s of sessions) {
    const list = byKey.get(s.projectKey);
    if (list) list.push(s);
    else byKey.set(s.projectKey, [s]);
  }
  const uses = new Map<string, number>();
  projects.forEach((p) => uses.set(p.label, (uses.get(p.label) ?? 0) + 1));
  return projects.map((p) => ({
    key: p.key,
    label: p.label,
    path: p.path,
    hint:
      uses.get(p.label)! > 1 ? (p.path?.split(/[\\/]/).filter(Boolean).slice(-2, -1)[0] ?? "") : "",
    counts: countStates(byKey.get(p.key) ?? []),
    latest: p.lastActivityAt,
  }));
}

/** On a phone the projects that need something come first. */
export function byUrgency(a: ProjectRow, b: ProjectRow): number {
  return (
    Number(b.counts.attention > 0) - Number(a.counts.attention > 0) ||
    Number(b.counts.working > 0) - Number(a.counts.working > 0) ||
    b.latest - a.latest
  );
}

/** Direct children, the ones that need something first. */
export function childrenOf(sessions: ProjectSession[], id: string): ProjectSession[] {
  return sessions
    .filter((s) => s.parentId === id)
    .sort(
      (a, b) =>
        SESSION_STATES.indexOf(stateOf(a)) - SESSION_STATES.indexOf(stateOf(b)) ||
        a.startedAt - b.startedAt
    );
}
