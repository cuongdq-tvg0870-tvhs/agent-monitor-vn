/**
 * @file Install-then-uninstall round trips: only this checkout's hooks are removed, other hooks
 * survive, files are backed up, and nothing is installed automatically without opting in.
 */
const { describe, it, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "ccam-uninstall-"));
process.env.CLAUDE_HOME = path.join(ROOT, "claude");
process.env.CODEX_HOME = path.join(ROOT, "codex");
delete process.env.DASHBOARD_CODEX_HOME;
process.env.DASHBOARD_CURSOR_HOME = path.join(ROOT, "cursor");
process.env.CCAM_FORCE_HOST = "1";

const { installHooks } = require("../../scripts/install-hooks");
const { installCodexHooks } = require("../../scripts/install-codex-hooks");
const { installCursorHooks } = require("../../scripts/install-cursor-hooks");
const { uninstallHooks } = require("../../scripts/uninstall-hooks");

const FILES = {
  claude: path.join(process.env.CLAUDE_HOME, "settings.json"),
  codex: path.join(process.env.CODEX_HOME, "hooks.json"),
  cursor: path.join(process.env.DASHBOARD_CURSOR_HOME, "hooks.json"),
};

// Another checkout's handler that really exists: it must be neither replaced nor removed.
const OTHER = path.join(ROOT, "other", "hook-handler.js").replace(/\\/g, "/");
fs.mkdirSync(path.dirname(OTHER), { recursive: true });
fs.writeFileSync(OTHER, "");

// Deliberately unusual formatting, so "restored" means byte for byte.
const ORIGINAL = {
  claude: `{"model":"x",\n    "hooks": {"Stop": [{"matcher":"*","hooks":[{"type":"command","command":"say done"}]}],\n "PreToolUse":[{"hooks":[{"type":"command","command":"node \\"${OTHER}\\" PreToolUse"}]}], "PostToolUse": []}}\n`,
  codex: `{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"keep-me"}]}]}}`,
  cursor: `{"hooks":{"stop":[{"command":"keep-me"}]}}\n`,
};

const read = (id) => fs.readFileSync(FILES[id], "utf8");
const backups = (id) =>
  fs.readdirSync(path.dirname(FILES[id])).filter((name) => name.includes(".agent-monitor-backup-"));
const quiet = (fn) => {
  const { log } = console;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = log;
  }
};
const installAll = () => {
  assert.equal(installHooks(true, { dashboardPort: 4820 }), true);
  assert.equal(installCodexHooks({ silent: true }).ok, true);
  assert.equal(installCursorHooks({ silent: true }).ok, true);
};

beforeEach(() => {
  for (const id of Object.keys(FILES)) {
    fs.rmSync(path.dirname(FILES[id]), { recursive: true, force: true });
    fs.mkdirSync(path.dirname(FILES[id]), { recursive: true });
    fs.writeFileSync(FILES[id], ORIGINAL[id]);
  }
});

after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

describe("uninstall-hooks", () => {
  it("restores every hook file byte for byte after install, keeping a backup", () => {
    installAll();
    for (const id of Object.keys(FILES)) {
      assert.notEqual(read(id), ORIGINAL[id], `${id} was not installed`);
      assert.equal(backups(id).length, 1, `${id} install must back up once`);
    }
    assert.equal(
      quiet(() => uninstallHooks()),
      true
    );
    for (const id of Object.keys(FILES)) {
      assert.equal(read(id), ORIGINAL[id], `${id} differs from the original`);
      assert.equal(backups(id).length, 2, `${id} uninstall must back up too`);
    }
  });

  it("keeps hooks added after installation", () => {
    installAll();
    const settings = JSON.parse(read("claude"));
    settings.hooks.SessionStart.push({ hooks: [{ type: "command", command: "added-later" }] });
    fs.writeFileSync(FILES.claude, JSON.stringify(settings));
    quiet(() => uninstallHooks(["claude"]));
    const result = JSON.parse(read("claude"));
    const expected = JSON.parse(ORIGINAL.claude);
    assert.deepEqual(result.hooks.SessionStart, [
      { hooks: [{ type: "command", command: "added-later" }] },
    ]);
    assert.deepEqual(result.hooks.Stop, expected.hooks.Stop);
    assert.deepEqual(result.hooks.PreToolUse, expected.hooks.PreToolUse);
    assert.equal(result.model, "x");
  });

  it("does not write when nothing of ours is installed or the file is absent", () => {
    quiet(() => uninstallHooks());
    for (const id of Object.keys(FILES)) {
      assert.equal(read(id), ORIGINAL[id]);
      assert.equal(backups(id).length, 0);
      fs.rmSync(FILES[id]);
    }
    assert.equal(
      quiet(() => uninstallHooks()),
      true
    );
    assert.equal(fs.existsSync(FILES.claude), false);
  });

  it("reports failure and leaves an unparseable file untouched", () => {
    fs.writeFileSync(FILES.claude, "{ not json");
    const { error } = console;
    console.error = () => {};
    try {
      assert.equal(
        quiet(() => uninstallHooks(["claude"])),
        false
      );
    } finally {
      console.error = error;
    }
    assert.equal(read("claude"), "{ not json");
  });
});

describe("automatic installation is opt-in", () => {
  it("writes nothing unless CCAM_AUTO_HOOKS=1", () => {
    delete process.env.CCAM_AUTO_HOOKS;
    delete process.env.CCAM_NO_AUTO_HOOKS;
    assert.equal(installHooks(true, { automatic: true }), false);
    assert.equal(read("claude"), ORIGINAL.claude);
    process.env.CCAM_AUTO_HOOKS = "1";
    try {
      assert.equal(installHooks(true, { automatic: true }), true);
    } finally {
      delete process.env.CCAM_AUTO_HOOKS;
    }
  });
});
