/**
 * @file Read-only reader of the Claude desktop app's session records
 * (`claude-code-sessions/**\/local_*.json`), the only local source that says
 * which session opened which. The files belong to another app: they are never
 * written, every field may be missing or mistyped, and they also hold MCP and
 * permission configuration. Only the whitelisted fields below are copied out;
 * nothing is logged or persisted.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const CONCURRENCY = 8;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 6;
const FILE_PATTERN = /^local_.*\.json$/;

/** file path -> { mtimeMs, size, record } (record is null for unusable files) */
const cache = new Map();
/** dir -> in-flight read, so concurrent requests share one pass */
const inFlight = new Map();

function defaultDir() {
  return path.join(
    os.homedir(),
    "Library",
    "Application Support",
    "Claude",
    "claude-code-sessions"
  );
}

/** An env var that is set but empty disables the source. */
function resolveDir(env = process.env) {
  const value = env.DASHBOARD_DESKTOP_SESSIONS_DIR;
  return value === undefined ? defaultDir() : value.trim();
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v) => (Array.isArray(v) ? v : []);

function time(v) {
  const ms = typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function httpsUrl(v) {
  const value = str(v);
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** Repository references arrive as strings or small objects; keep the string. */
function repoRef(v) {
  if (str(v)) return str(v);
  if (!isObject(v)) return null;
  for (const key of ["path", "root", "repoPath", "repo", "nameWithOwner", "fullName"]) {
    if (str(v[key])) return str(v[key]);
  }
  return str(v.owner) && str(v.name) ? `${str(v.owner)}/${str(v.name)}` : null;
}

function reportText(v) {
  if (str(v)) return str(v);
  if (!isObject(v)) return null;
  return str(v.text) || str(v.summary) || str(v.report) || str(v.description);
}

function pickRecord(data) {
  if (!isObject(data)) return null;
  const sessionId = str(data.sessionId);
  const cliSessionId = str(data.cliSessionId);
  if (!sessionId || !cliSessionId) return null;
  const spawned = isObject(data.spawnedFrom) ? data.spawnedFrom : null;
  const wrapUp = isObject(data.turnWrapUp) ? data.turnWrapUp : null;
  const summary = isObject(data.postTurnSummary) ? data.postTurnSummary : null;
  return {
    sessionId,
    cliSessionId,
    priorCliSessionIds: list(data.priorCliSessionIds).map(str).filter(Boolean),
    cwd: str(data.cwd),
    originCwd: str(data.originCwd),
    title: str(data.title),
    createdAt: time(data.createdAt),
    lastActivityAt: time(data.lastActivityAt),
    isArchived: data.isArchived === true,
    model: str(data.model),
    spawnedFrom: spawned
      ? { sessionId: str(spawned.sessionId), userFork: spawned.userFork === true }
      : null,
    forkedFromSessionId: str(data.forkedFromSessionId),
    wrapUp: str(wrapUp?.description),
    lastTurnReport: reportText(data.lastTurnReport),
    needsAction: str(summary?.needs_action),
    prs: list(data.prs)
      .filter(isObject)
      .map((pr) => ({
        number: Number(pr.prNumber),
        repo: str(pr.repo),
        url: httpsUrl(pr.url),
        state: str(pr.state) || "unknown",
      }))
      .filter((pr) => Number.isInteger(pr.number) && pr.repo && pr.url),
    chatUrl: remoteControlUrl(data.bridgeSessionIds),
    writtenRepositories: list(data.writtenRepositories).map(repoRef).filter(Boolean),
    worktreePath: str(data.worktreePath),
    sourceRepo: repoRef(data.sourceRepo),
  };
}

/** Page of the session's newest Remote Control link, where the user can message it. */
function remoteControlUrl(ids) {
  const id = list(ids).map(str).filter(Boolean).at(-1);
  return id && /^session_[A-Za-z0-9]{8,64}$/.test(id) ? `https://claude.ai/code/${id}` : null;
}

async function mapLimit(items, worker) {
  let next = 0;
  const run = async () => {
    while (next < items.length) await worker(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, run));
}

async function listFiles(dir, depth, out) {
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (depth === 0) throw error;
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && depth < MAX_DEPTH) await listFiles(full, depth + 1, out);
    else if (entry.isFile() && FILE_PATTERN.test(entry.name)) out.push(full);
  }
  return out;
}

async function loadFile(file) {
  try {
    const stat = await fs.promises.stat(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.record;
    let record = null;
    if (stat.size <= MAX_FILE_BYTES) {
      try {
        record = pickRecord(JSON.parse(await fs.promises.readFile(file, "utf8")));
      } catch {
        record = null; // broken or half-written file: skipped until it changes
      }
    }
    cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, record });
    return record;
  } catch {
    return null;
  }
}

async function readDir(dir) {
  let files;
  try {
    files = await listFiles(dir, 0, []);
  } catch {
    return { available: false, records: [] };
  }
  const records = [];
  await mapLimit(files, async (file) => {
    const record = await loadFile(file);
    if (record) records.push(record);
  });
  const seen = new Set(files);
  for (const file of cache.keys()) {
    if (file.startsWith(dir + path.sep) && !seen.has(file)) cache.delete(file);
  }
  return { available: true, records };
}

/** @returns {Promise<{available: boolean, records: object[]}>} */
function readDesktopSessions(dir = resolveDir()) {
  if (!dir) return Promise.resolve({ available: false, records: [] });
  const root = path.resolve(dir);
  if (!inFlight.has(root)) {
    inFlight.set(
      root,
      readDir(root).finally(() => inFlight.delete(root))
    );
  }
  return inFlight.get(root);
}

module.exports = { readDesktopSessions, resolveDir, pickRecord };
