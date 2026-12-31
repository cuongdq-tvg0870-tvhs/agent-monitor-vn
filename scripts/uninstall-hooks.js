#!/usr/bin/env node
/**
 * @file `npm run uninstall-hooks`: removes only the hooks that run this checkout's handlers from
 * Claude Code, Codex and Cursor, after backing each file up. Other hooks are preserved.
 * Narrow the scope with `-- --claude`, `-- --codex` or `-- --cursor`.
 */

const path = require("path");
const { getSettingsPath } = require("../server/lib/claude-home");
const { getCodexHooksPath } = require("../server/lib/codex-home");
const { getCursorHome } = require("../server/lib/cursor-home");
const { removeHandlerHooks } = require("./lib/hook-files");

const handler = (name) => path.resolve(__dirname, name).replace(/\\/g, "/");

function targets() {
  // The Cursor installer embeds the native path, so match it unchanged.
  return [
    { id: "claude", file: getSettingsPath(), handler: handler("hook-handler.js") },
    { id: "codex", file: getCodexHooksPath(), handler: handler("codex-hook-handler.js") },
    {
      id: "cursor",
      file: path.join(getCursorHome(), "hooks.json"),
      handler: require("./install-cursor-hooks").HOOK_HANDLER,
    },
  ];
}

function uninstallHooks(providers = []) {
  let ok = true;
  for (const target of targets()) {
    if (providers.length && !providers.includes(target.id)) continue;
    try {
      const { removed, backup } = removeHandlerHooks(target.file, target.handler);
      console.log(`${target.id}: removed ${removed} hook(s) from ${target.file}`);
      if (backup) console.log(`${target.id}: backup saved to ${backup}`);
    } catch (error) {
      ok = false;
      console.error(`${target.id}: could not update ${target.file}: ${error.message}`);
    }
  }
  return ok;
}

if (require.main === module) {
  const providers = ["claude", "codex", "cursor"].filter((id) => process.argv.includes(`--${id}`));
  if (!uninstallHooks(providers)) process.exitCode = 1;
}

module.exports = { uninstallHooks };
