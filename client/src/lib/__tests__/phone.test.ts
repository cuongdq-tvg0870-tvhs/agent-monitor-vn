/**
 * @file phone.test.ts
 * @description Remote Control links, the reload when a phone is no longer paired, and the split of
 * a conversation into the latest answer and the rest.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatUrlOf, handleUnpaired, resetUnpaired } from "../phone";
import { splitNewest } from "../../components/conversation/NewestFirst";
import { buildOf, watchForNewBuild } from "../appUpdate";
import type { TranscriptMessage } from "../types";

afterEach(() => {
  document.head.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("accepts only claude.ai links", () => {
  expect(chatUrlOf({ chatUrl: "https://claude.ai/code/session_1" })).toBe(
    "https://claude.ai/code/session_1"
  );
  for (const chatUrl of [
    null,
    undefined,
    "",
    "http://claude.ai/x",
    "https://claude.ai.evil.com/",
  ]) {
    expect(chatUrlOf({ chatUrl })).toBeNull();
  }
});

describe("a phone that is no longer paired", () => {
  beforeEach(() => {
    sessionStorage.clear();
    resetUnpaired();
  });

  it("reloads once, not in a loop", () => {
    document.head.innerHTML = '<meta name="dashboard-mode" content="phone">';
    const reload = vi.fn();
    handleUnpaired(reload);
    handleUnpaired(reload);
    expect(reload).toHaveBeenCalledTimes(1);
    // The page came back and was refused again right away.
    resetUnpaired();
    handleUnpaired(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does nothing on the computer's own port", () => {
    const reload = vi.fn();
    handleUnpaired(reload);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("splitNewest", () => {
  const m = (type: "user" | "assistant", text: string, more: object[] = []): TranscriptMessage =>
    ({ type, sender: type, timestamp: null, content: [{ type: "text", text }, ...more] }) as never;

  it("keeps the tools of the latest answer in its turn", () => {
    const tool = { type: "tool_use", id: "t", name: "Bash", input: {} };
    const { latest, turns, sent } = splitNewest([
      m("user", "a"),
      m("assistant", "b"),
      m("user", "c"),
      m("assistant", "d", [tool]),
    ]);
    expect(latest!.content).toEqual([{ type: "text", text: "d" }]);
    expect(turns.map((turn) => turn.length)).toEqual([2, 2]);
    expect(turns[0]![1]!.content).toEqual([tool]);
    expect(sent).toEqual([]);
  });

  it("shows a message that has no answer yet apart from the older answer", () => {
    const { latest, sent } = splitNewest([m("assistant", "old"), m("user", "and now?")]);
    expect(latest!.content[0]!.text).toBe("old");
    expect(sent).toHaveLength(1);
    expect(splitNewest([])).toEqual({ sent: [], latest: null, turns: [] });
  });
});

describe("new builds", () => {
  const page = (build: string) =>
    `<script type="module" src="./assets/index-${build}.js"></script>`;
  const look = (state: string) => {
    Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  afterEach(() => look("visible"));

  it("reloads after a long absence only, and not once the reader is active", async () => {
    vi.useFakeTimers();
    document.head.innerHTML = page("one");
    vi.stubGlobal("fetch", async () => new Response(page("two")));
    const reload = vi.fn();
    const stop = watchForNewBuild(reload);

    look("hidden");
    await vi.advanceTimersByTimeAsync(60_000);
    look("visible");
    await vi.advanceTimersByTimeAsync(10);
    expect(reload).not.toHaveBeenCalled();

    look("hidden");
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    look("visible");
    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(10);
    expect(reload).not.toHaveBeenCalled();

    look("hidden");
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    look("visible");
    await vi.advanceTimersByTimeAsync(10);
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does not take the pairing page for a build", () => {
    expect(buildOf("<title>Pair this phone</title>")).toBeNull();
  });
});
