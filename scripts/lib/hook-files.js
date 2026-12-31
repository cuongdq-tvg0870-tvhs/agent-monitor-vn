/**
 * @file Shared, conservative editing of agent hook files: decide which entries belong to this
 * checkout, back a file up before changing it, and remove only this checkout's entries.
 */

const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("util");

const BACKUP_MARK = ".agent-monitor-backup-";

function commandsOf(entry) {
  return [
    entry?.command,
    ...(Array.isArray(entry?.hooks) ? entry.hooks.map((hook) => hook?.command) : []),
  ].filter((command) => typeof command === "string");
}

/** True when `command` runs exactly this handler file. */
function runsHandler(command, handler) {
  return typeof command === "string" && command.includes(`"${handler}"`);
}

/** Handler path named by a hook command, for a script called `fileName`. */
function handlerIn(command, fileName) {
  const escaped = fileName.replace(/\./g, "\\.");
  const quoted = command.match(new RegExp(`"([^"]*[\\\\/]${escaped})"`));
  const bare = command.match(new RegExp(`(?:^|\\s)([^\\s"']*[\\\\/]${escaped})(?=\\s|$)`));
  return quoted?.[1] || bare?.[1] || null;
}

/**
 * An entry the installer may overwrite: it runs this checkout's handler, or a same-named handler
 * that no longer exists (a moved or deleted checkout). Another live dashboard is left alone.
 */
function isReplaceable(entry, handler) {
  const fileName = path.basename(handler);
  return commandsOf(entry).some((command) => {
    if (runsHandler(command, handler)) return true;
    const other = handlerIn(command, fileName);
    return Boolean(other && !fs.existsSync(other));
  });
}

/** Paths of same-named handlers from other checkouts that are still installed. */
function otherHandlers(config, handler) {
  const fileName = path.basename(handler);
  const found = new Set();
  for (const entries of Object.values(config?.hooks || {})) {
    if (!Array.isArray(entries)) continue;
    for (const command of entries.flatMap(commandsOf)) {
      const other = handlerIn(command, fileName);
      if (other && other !== handler && fs.existsSync(other)) found.add(other);
    }
  }
  return [...found];
}

/** Put one replacement entry where the first replaceable one was; drop any further duplicates. */
function upsertEntry(entries, entry, handler) {
  const first = entries.findIndex((candidate) => isReplaceable(candidate, handler));
  if (first < 0) {
    entries.push(entry);
    return false;
  }
  for (let index = entries.length - 1; index > first; index--) {
    if (isReplaceable(entries[index], handler)) entries.splice(index, 1);
  }
  entries[first] = entry;
  return true;
}

/** Copy `filePath` aside before writing `nextBody` over it. No-op when nothing would change. */
function backupBeforeWrite(filePath, nextBody) {
  let current;
  try {
    current = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (current === nextBody) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let backup = `${filePath}${BACKUP_MARK}${stamp}`;
  for (let n = 1; fs.existsSync(backup); n++) backup = `${filePath}${BACKUP_MARK}${stamp}-${n}`;
  fs.writeFileSync(backup, current, { encoding: "utf8", mode: fs.statSync(filePath).mode & 0o777 });
  return backup;
}

/** Comparable form: empty hook lists (and a defaulted Cursor `version`) do not count. */
function normalized(config, reference) {
  const copy = { ...config };
  const hooks = Object.fromEntries(
    Object.entries(copy.hooks || {}).filter(([, list]) => !Array.isArray(list) || list.length)
  );
  if (Object.keys(hooks).length) copy.hooks = hooks;
  else delete copy.hooks;
  if (reference && reference.version === undefined && copy.version === 1) delete copy.version;
  return copy;
}

/** Newest backup meaning the same as `config`, so uninstall can restore the original bytes. */
function matchingBackup(filePath, config, handler) {
  const directory = path.dirname(filePath);
  const prefix = path.basename(filePath) + BACKUP_MARK;
  const names = fs.readdirSync(directory).filter((name) => name.startsWith(prefix));
  for (const name of names.sort().reverse()) {
    try {
      const body = fs.readFileSync(path.join(directory, name), "utf8");
      if (body.includes(`${handler}`)) continue;
      const saved = JSON.parse(body);
      if (isDeepStrictEqual(normalized(saved), normalized(config, saved))) return body;
    } catch {
      // Unreadable or invalid backups are simply not candidates.
    }
  }
  return null;
}

/**
 * Remove every hook that runs `handler` from one hook file, keeping everything else.
 * @returns {{ removed: number, backup: string|null }}
 */
function removeHandlerHooks(filePath, handler) {
  if (!fs.existsSync(filePath)) return { removed: 0, backup: null };
  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  let removed = 0;
  for (const [type, entries] of Object.entries(config?.hooks || {})) {
    if (!Array.isArray(entries)) continue;
    const kept = [];
    let touched = 0;
    for (const entry of entries) {
      if (runsHandler(entry?.command, handler)) {
        touched++;
        continue;
      }
      if (Array.isArray(entry?.hooks)) {
        const hooks = entry.hooks.filter((hook) => !runsHandler(hook?.command, handler));
        if (hooks.length !== entry.hooks.length) {
          touched += entry.hooks.length - hooks.length;
          if (hooks.length) kept.push({ ...entry, hooks });
          continue;
        }
      }
      kept.push(entry);
    }
    if (!touched) continue;
    removed += touched;
    if (kept.length) config.hooks[type] = kept;
    else delete config.hooks[type];
  }
  if (!removed) return { removed: 0, backup: null };
  if (!Object.keys(config.hooks).length) delete config.hooks;
  const body = matchingBackup(filePath, config, handler) ?? `${JSON.stringify(config, null, 2)}\n`;
  const backup = backupBeforeWrite(filePath, body);
  // Write through the existing path so symlinked dotfiles stay symlinks.
  fs.writeFileSync(filePath, body, "utf8");
  return { removed, backup };
}

module.exports = {
  backupBeforeWrite,
  isReplaceable,
  otherHandlers,
  removeHandlerHooks,
  upsertEntry,
};
