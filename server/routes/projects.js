/**
 * @file GET /api/projects/tree: sessions grouped by project with their
 * parent/child links (see server/lib/project-tree.js).
 */

const { Router } = require("express");
const { db } = require("../db");
const { readDesktopSessions } = require("../lib/desktop-sessions");
const { buildProjectTree } = require("../lib/project-tree");
const { attachTaskSummaries } = require("./sessions");

const router = Router();

const SESSIONS_SQL = `
  SELECT s.id, s.name, s.status, s.cwd, s.model, s.metadata, s.source, s.provider,
         s.transcript_path, s.repo_remote_url, s.awaiting_input_since, s.started_at,
         COALESCE(
           (SELECT MAX(e.created_at) FROM events e WHERE e.session_id = s.id),
           s.ended_at,
           s.started_at
         ) AS last_activity
  FROM sessions s
  WHERE COALESCE(s.provider, 'claude') IN ('claude', 'codex')`;

const MAIN_AGENTS_SQL = `
  SELECT session_id, status, awaiting_input_since, current_tool
  FROM agents WHERE type = 'main'`;

const SUBAGENTS_SQL = `
  SELECT session_id, COUNT(*) AS total, SUM(status = 'working') AS running
  FROM agents
  WHERE type = 'subagent' AND COALESCE(subagent_type, '') != 'compaction'
  GROUP BY session_id`;

/** session id -> { stamp, todo }; transcripts are only re-read after activity. */
const todoCache = new Map();

/** Same reading as the Kanban board: awaiting input or an idle main agent is "waiting". */
function liveStatus(session, main) {
  if (session.status === "error") return "error";
  if (session.status !== "active") return "done";
  if (session.awaiting_input_since) return "waiting";
  if (main?.status === "error") return "error";
  if (main?.awaiting_input_since && main.status !== "completed") return "waiting";
  return main?.status === "waiting" ? "waiting" : "working";
}

function loadDbSessions() {
  const mains = new Map(
    db
      .prepare(MAIN_AGENTS_SQL)
      .all()
      .map((a) => [a.session_id, a])
  );
  const subagents = new Map(
    db
      .prepare(SUBAGENTS_SQL)
      .all()
      .map((r) => [r.session_id, { total: r.total, running: r.running || 0 }])
  );
  const rows = new Map();
  const sessions = db
    .prepare(SESSIONS_SQL)
    .all()
    .map((row) => {
      rows.set(row.id, row);
      const main = mains.get(row.id);
      return {
        id: row.id,
        name: row.name,
        status: liveStatus(row, main),
        cwd: row.cwd,
        model: row.model,
        startedAt: Date.parse(row.started_at) || 0,
        lastActivityAt: Date.parse(row.last_activity) || 0,
        remoteUrl: row.repo_remote_url,
        currentTool: main?.current_tool || null,
        subagents: subagents.get(row.id) || { total: 0, running: 0 },
      };
    });
  return { sessions, rows };
}

/** Task progress for the newest sessions, computed by the session list's own helper. */
async function attachTodos(sessions, rows, res) {
  const stale = [];
  const newest = sessions.filter((s) => s.hasOutput && s.inRange).slice(0, 100);
  for (const session of newest) {
    const stamp = `${session.lastActivityAt}:${session.status}`;
    const hit = todoCache.get(session.id);
    if (hit?.stamp === stamp) session.todo = hit.todo;
    else stale.push({ session, stamp, row: { ...rows.get(session.id) } });
  }
  await attachTaskSummaries(
    stale.map((s) => s.row),
    res
  );
  for (const { session, stamp, row } of stale) {
    if (row.todo_summary === undefined) continue; // request was aborted
    const summary = row.todo_summary;
    session.todo = summary ? { done: summary.completed, total: summary.total } : null;
    todoCache.set(session.id, { stamp, todo: session.todo });
  }
}

const badRequest = (res, message) =>
  res.status(400).json({ error: { code: "INVALID_INPUT", message } });

router.get("/tree", async (req, res, next) => {
  const group = req.query.group ?? "repo";
  if (group !== "repo" && group !== "folder") {
    return badRequest(res, "group must be 'repo' or 'folder'");
  }
  const raw = req.query.since ?? "";
  if (typeof raw !== "string" || !/^\d{0,15}$/.test(raw)) {
    return badRequest(res, "since must be a time in epoch milliseconds");
  }
  try {
    const desktop = await readDesktopSessions();
    const { sessions: dbSessions, rows } = loadDbSessions();
    const tree = await buildProjectTree({
      dbSessions,
      records: desktop.records,
      group,
      since: raw === "" ? null : Number(raw),
    });
    await attachTodos(tree.sessions, rows, res);
    res.json({ generatedAt: Date.now(), relationsAvailable: desktop.available, ...tree });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
