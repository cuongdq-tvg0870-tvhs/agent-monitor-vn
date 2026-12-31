/**
 * @file Pure assembly of the "Projects" tree: merges dashboard sessions with
 * Claude desktop records, links parents to children and assigns each tree to
 * the project of its root. The only I/O is reading `.git` files to map a
 * worktree or a local checkout to its repository (no git process is run).
 */

const fs = require("node:fs");
const path = require("node:path");

const WORKTREE_MARKER = `${path.sep}.claude${path.sep}worktrees${path.sep}`;
const RECAP_MAX = 300;

function foldWorktreePath(dir) {
  if (!dir) return null;
  const at = dir.indexOf(WORKTREE_MARKER);
  return at > 0 ? dir.slice(0, at) : dir.length > 1 ? dir.replace(/[/\\]+$/, "") : dir;
}

/** `owner/name` out of a remote URL or slug; credentials are never carried over. */
function repoSlug(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\/+$/, "");
  if (!text || path.isAbsolute(text) || text.startsWith(".") || text.startsWith("~")) return null;
  let rest = text;
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(text);
  const scp = /^(?:[^/@]+@)?[^/:@]+\.[^/:@]+:(.+)$/.exec(text);
  if (scheme) rest = text.slice(scheme[0].length).split("/").slice(1).join("/");
  else if (scp) rest = scp[1];
  else if (/^(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\//i.test(text)) {
    rest = text.slice(text.indexOf("/") + 1);
  }
  const parts = rest
    .replace(/\.git$/i, "")
    .split("/")
    .filter(Boolean);
  if (parts.length < 2 || parts.some((p) => !/^[\w.-]+$/.test(p))) return null;
  return parts.join("/");
}

async function readText(file) {
  try {
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || stat.size > 256 * 1024) return null;
    return await fs.promises.readFile(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * Resolve a directory to its main repository. A `.git` FILE marks a worktree
 * whose `gitdir:` points into `<main>/.git/worktrees/<name>`.
 * @returns {Promise<{root: string, slug: string|null}|null>}
 */
async function inspectRepo(dir) {
  let stat;
  try {
    stat = await fs.promises.stat(path.join(dir, ".git"));
  } catch {
    return null;
  }
  let root = dir;
  if (stat.isFile()) {
    const match = /^gitdir:\s*(.+)$/m.exec((await readText(path.join(dir, ".git"))) || "");
    if (!match) return null;
    const gitdir = path.resolve(dir, match[1].trim());
    const marker = `${path.sep}.git${path.sep}worktrees${path.sep}`;
    const at = gitdir.indexOf(marker);
    // Submodules also use a `.git` file; they stay their own repository.
    if (at > 0) root = gitdir.slice(0, at);
  }
  const config = (await readText(path.join(root, ".git", "config"))) || "";
  const origin = /\[remote "origin"\][^[]*?^\s*url\s*=\s*(.+)$/m.exec(config);
  return { root, slug: origin ? repoSlug(origin[1]) : null };
}

function mostCommon(values) {
  const counts = new Map();
  let best = null;
  for (const value of values) {
    const key = value.toLowerCase();
    const entry = counts.get(key) || { value, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
    if (!best || entry.count > best.count) best = entry;
  }
  return best?.value ?? null;
}

/**
 * Repository resolver shared by every node of one request. `learned` maps a
 * written path to a slug when some session wrote it and had exactly one PR
 * repository, which is how deleted worktrees are still attributed.
 */
async function createRepoResolver(nodes) {
  const inspected = new Map();
  const inspect = (dir) => {
    if (!inspected.has(dir)) inspected.set(dir, inspectRepo(dir));
    return inspected.get(dir);
  };
  const votes = new Map();
  const slugRoots = new Map();
  for (const node of nodes) {
    const repos = new Map(node.prs.map((pr) => [pr.repo.toLowerCase(), pr.repo]));
    if (repos.size !== 1) continue;
    const [slug] = repos.values();
    // A session writing several repositories says nothing about which one the PR is for.
    const paths = [...new Set(node.writtenRepositories.filter((r) => path.isAbsolute(r)))].map(
      foldWorktreePath
    );
    if (new Set(paths).size !== 1) continue;
    if (!votes.has(paths[0])) votes.set(paths[0], new Map());
    votes.get(paths[0]).set(slug.toLowerCase(), slug);
  }
  const learned = new Map();
  for (const [dir, slugs] of votes) {
    if (slugs.size === 1) learned.set(dir, slugs.values().next().value);
  }

  async function fromPath(raw) {
    const dir = foldWorktreePath(raw);
    const repo = await inspect(dir);
    if (repo) {
      const slug = repo.slug || learned.get(repo.root) || learned.get(dir) || null;
      if (slug && !slugRoots.has(slug.toLowerCase())) slugRoots.set(slug.toLowerCase(), repo.root);
      return { slug, root: repo.root };
    }
    const slug = learned.get(dir);
    return slug ? { slug, root: null } : null;
  }

  // Learn where each slug lives on disk, for the project's `path`.
  for (const node of nodes) {
    if (node.folder && path.isAbsolute(node.folder)) await fromPath(node.folder);
    for (const ref of node.writtenRepositories) {
      if (path.isAbsolute(ref)) await fromPath(ref);
    }
  }
  return { fromPath, rootOf: (slug) => slugRoots.get(slug.toLowerCase()) || null };
}

function folderProject(node) {
  const dir = node.folder;
  return {
    key: `folder:${dir || ""}`,
    label: dir ? path.basename(dir) || dir : "?",
    path: dir,
    kind: "folder",
  };
}

async function repoProject(node, resolver) {
  const bySlug = (slug) => ({
    key: `repo:${slug.toLowerCase()}`,
    label: slug.split("/").pop(),
    path: resolver.rootOf(slug),
    kind: "repo",
  });
  const byRepo = (repo) => {
    if (repo.slug) return bySlug(repo.slug);
    return {
      key: `repo:${repo.root}`,
      label: path.basename(repo.root),
      path: repo.root,
      kind: "repo",
    };
  };

  const prRepo = mostCommon(node.prs.map((pr) => pr.repo));
  if (prRepo) return bySlug(repoSlug(prRepo) || prRepo);

  const written = [];
  for (const ref of node.writtenRepositories) {
    if (path.isAbsolute(ref)) {
      const repo = await resolver.fromPath(ref);
      if (repo) written.push(repo);
    } else if (repoSlug(ref)) {
      written.push({ slug: repoSlug(ref), root: null });
    }
  }
  const top = mostCommon(written.map((r) => r.slug || r.root));
  if (top) return byRepo(written.find((r) => (r.slug || r.root) === top));

  const remote = repoSlug(node.remoteUrl);
  if (remote) return bySlug(remote);

  // The folder itself may be a checkout of a repository already listed by name.
  const repo = node.folder ? await resolver.fromPath(node.folder) : null;
  return repo?.slug ? bySlug(repo.slug) : folderProject(node);
}

/** Merge desktop records and dashboard rows into one node per CLI session. */
function mergeNodes(dbSessions, records) {
  const byCli = new Map();
  for (const record of records) {
    const held = byCli.get(record.cliSessionId);
    if (!held || (record.lastActivityAt || 0) > (held.lastActivityAt || 0)) {
      byCli.set(record.cliSessionId, record);
    }
  }
  const localToCli = new Map(records.map((r) => [r.sessionId, r.cliSessionId]));
  const priorToCli = new Map();
  for (const record of byCli.values()) {
    for (const prior of record.priorCliSessionIds) {
      if (!byCli.has(prior)) priorToCli.set(prior, record.cliSessionId);
    }
  }
  const db = new Map(dbSessions.map((s) => [s.id, s]));
  const earlier = new Map();
  for (const row of dbSessions) {
    const current = priorToCli.get(row.id);
    if (!current) continue;
    if (!earlier.has(current)) earlier.set(current, []);
    earlier.get(current).push(row);
  }

  const ids = new Set([...byCli.keys(), ...db.keys()].filter((id) => !priorToCli.has(id)));
  const nodes = new Map();
  for (const id of ids) {
    const row = db.get(id) || null;
    const record = byCli.get(id) || null;
    const history = [row, ...(earlier.get(id) || [])].filter(Boolean);
    const starts = [record?.createdAt, ...history.map((r) => r.startedAt)].filter(Boolean);
    const activity = [record?.lastActivityAt, ...history.map((r) => r.lastActivityAt)].filter(
      Boolean
    );
    const startedAt = starts.length ? Math.min(...starts) : 0;
    const cwd = record?.cwd || row?.cwd || null;
    const folded = foldWorktreePath(cwd);
    const parentLocal = record?.spawnedFrom?.sessionId || record?.forkedFromSessionId || null;
    const parentCli = parentLocal ? localToCli.get(parentLocal) : null;
    const parentId = parentCli ? priorToCli.get(parentCli) || parentCli : null;
    const forked =
      record?.spawnedFrom?.userFork || (parentLocal && parentLocal === record?.forkedFromSessionId);
    const status = row ? row.status : "done";
    // A question left over from a session the user closed (archived, or renamed
    // "Done: ...") is no longer waiting for anyone.
    const closed = record?.isArchived === true || /^done\s*:/i.test(record?.title || "");
    const report = record?.wrapUp || record?.lastTurnReport?.slice(0, RECAP_MAX) || null;
    nodes.set(id, {
      id,
      parentId: parentId && parentId !== id && ids.has(parentId) ? parentId : null,
      relation: forked ? "forked" : "spawned",
      title: record?.title || row?.name || `Session ${id.slice(0, 8)}`,
      cwd,
      folder: folded !== cwd ? folded : foldWorktreePath(record?.originCwd) || folded,
      status,
      needsAction: closed || status === "working" ? null : record?.needsAction || null,
      currentTool: status === "working" ? row.currentTool : null,
      model: row?.model || record?.model || null,
      startedAt,
      lastActivityAt: activity.length ? Math.max(...activity) : startedAt,
      recap: report,
      prs: record?.prs || [],
      chatUrl: record?.isArchived ? null : record?.chatUrl || null,
      writtenRepositories: record?.writtenRepositories || [],
      remoteUrl: row?.remoteUrl || null,
      todo: null,
      subagents: {
        total: row?.subagents.total || 0,
        running: status === "done" ? 0 : row?.subagents.running || 0,
      },
      hasOutput: !!row,
      archived: record?.isArchived === true,
    });
  }
  return nodes;
}

function breakCycles(nodes) {
  const safe = new Set();
  for (const start of nodes.values()) {
    const chain = new Set();
    let node = start;
    while (node && !safe.has(node.id)) {
      chain.add(node.id);
      if (node.parentId && chain.has(node.parentId)) node.parentId = null;
      node = node.parentId ? nodes.get(node.parentId) : null;
    }
    for (const id of chain) safe.add(id);
  }
}

function rootOf(node, nodes) {
  let current = node;
  while (current.parentId) current = nodes.get(current.parentId);
  return current;
}

/**
 * @param {object} input
 * @param {object[]} input.dbSessions normalized dashboard rows
 * @param {object[]} input.records desktop records from readDesktopSessions()
 * @param {"repo"|"folder"} input.group
 * @param {number|null} input.since epoch ms
 */
async function buildProjectTree({ dbSessions, records, group, since }) {
  const nodes = mergeNodes(dbSessions, records);
  breakCycles(nodes);

  const inRange = new Set();
  const included = new Set();
  for (const node of nodes.values()) {
    if (since !== null && since !== undefined && node.lastActivityAt < since) continue;
    inRange.add(node.id);
    for (let c = node; c && !included.has(c.id); c = c.parentId ? nodes.get(c.parentId) : null) {
      included.add(c.id);
    }
  }

  const resolver = group === "repo" ? await createRepoResolver([...nodes.values()]) : null;
  const projects = new Map();
  const rootProjects = new Map();
  const sessions = [];
  for (const id of included) {
    const node = nodes.get(id);
    const root = rootOf(node, nodes);
    if (!rootProjects.has(root.id)) {
      rootProjects.set(root.id, resolver ? await repoProject(root, resolver) : folderProject(root));
    }
    const found = rootProjects.get(root.id);
    if (!projects.has(found.key)) {
      projects.set(found.key, {
        ...found,
        counts: { working: 0, waiting: 0, done: 0, total: 0 },
        lastActivityAt: 0,
      });
    }
    const project = projects.get(found.key);
    if (inRange.has(id)) {
      project.counts.total += 1;
      if (node.status !== "error") project.counts[node.status] += 1;
      project.lastActivityAt = Math.max(project.lastActivityAt, node.lastActivityAt);
    }
    sessions.push({
      id,
      projectKey: found.key,
      parentId: node.parentId,
      relation: node.parentId ? node.relation : null,
      title: node.title,
      cwd: node.cwd,
      folderLabel: node.folder ? path.basename(node.folder) || node.folder : "?",
      status: node.status,
      needsAction: node.needsAction,
      currentTool: node.currentTool,
      model: node.model,
      startedAt: node.startedAt,
      lastActivityAt: node.lastActivityAt,
      recap: node.recap,
      prs: node.prs,
      chatUrl: node.chatUrl,
      todo: node.todo,
      subagents: node.subagents,
      hasOutput: node.hasOutput,
      inRange: inRange.has(id),
      archived: node.archived,
    });
  }
  sessions.sort((a, b) => b.lastActivityAt - a.lastActivityAt || a.id.localeCompare(b.id));
  return {
    projects: [...projects.values()].sort(
      (a, b) => b.lastActivityAt - a.lastActivityAt || a.key.localeCompare(b.key)
    ),
    sessions,
  };
}

module.exports = { buildProjectTree, repoSlug, foldWorktreePath };
