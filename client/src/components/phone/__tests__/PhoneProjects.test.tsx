/**
 * @file PhoneProjects.test.tsx
 * @description The phone view as the phone port serves it: order, Back, links to Claude, and the
 * short list of requests it may make.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "../../../App";
import { resetUnpaired } from "../../../lib/phone";
import type { ProjectSession } from "../../../lib/projectTree";

const NOW = Date.now();

function s(id: string, patch: Partial<ProjectSession> = {}): ProjectSession {
  return {
    id,
    projectKey: "p",
    parentId: null,
    relation: null,
    title: id,
    cwd: null,
    folderLabel: "shop",
    status: "done",
    needsAction: null,
    currentTool: null,
    model: null,
    startedAt: 1,
    lastActivityAt: NOW,
    recap: null,
    prs: [],
    todo: null,
    subagents: { total: 0, running: 0 },
    hasOutput: true,
    inRange: true,
    archived: false,
    chatUrl: null,
    ...patch,
  };
}

const project = (key: string) => ({
  key,
  label: key,
  path: `/${key}`,
  kind: "repo",
  counts: { working: 0, waiting: 0, done: 0, total: 0 },
  lastActivityAt: 0,
});
const tree = {
  generatedAt: 0,
  relationsAvailable: true,
  projects: [project("quiet"), project("p")],
  sessions: [
    s("Finished"),
    s("Finished child", { parentId: "Runs" }),
    s("Runs", { status: "working", currentTool: "Bash" }),
    s("Asks", {
      parentId: "Runs",
      status: "waiting",
      needsAction: "Ship it?",
      chatUrl: "https://claude.ai/code/session_1",
    }),
    s("Elsewhere", { projectKey: "quiet", chatUrl: "javascript:alert(1)" }),
  ],
};
const transcript = {
  messages: [
    { type: "user", sender: "user", timestamp: null, content: [{ type: "text", text: "First?" }] },
    { type: "assistant", timestamp: null, content: [{ type: "text", text: "Old answer" }] },
    { type: "user", sender: "user", timestamp: null, content: [{ type: "text", text: "Second?" }] },
    { type: "assistant", timestamp: null, content: [{ type: "text", text: "New answer" }] },
  ],
  total: 4,
  has_more: false,
  first_line: 1,
  last_line: 4,
};

const ALLOWED =
  /^\/api\/(projects\/tree\?group=(repo|folder)(&since=\d+)?|sessions\/[^/]+\/transcripts?(\?limit=50|\?after=\d+&limit=50)?|phone\/(me|unpair))$/;
let asked: string[];
let reply: (path: string) => Response;
const json = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), { status });

class Socket {
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 0;
  close() {}
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetUnpaired();
  document.head.insertAdjacentHTML("beforeend", '<meta name="dashboard-mode" content="phone">');
  window.history.replaceState(null, "", "/projects");
  asked = [];
  reply = (path) => {
    if (path.includes("/projects/tree")) return json(tree);
    if (path.includes("/transcripts")) return json({ transcripts: [] });
    if (path.includes("/transcript")) return json(transcript);
    if (path.endsWith("/phone/me")) {
      return json({ device: { id: "1", name: "iPhone", createdAt: 1, expiresAt: 2e12 } });
    }
    return json(null, 204);
  };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return reply(String(input));
  });
  vi.stubGlobal("WebSocket", Socket);
});
afterEach(() => {
  cleanup();
  document.querySelector('meta[name="dashboard-mode"]')?.remove();
  vi.unstubAllGlobals();
});

const row = (id: string) => document.querySelector<HTMLElement>(`[data-phone-row="${id}"]`)!;
const order = () =>
  [...document.querySelectorAll<HTMLElement>("[data-phone-row]")].map((e) => e.dataset.phoneRow);

describe("phone view", () => {
  it("puts questions first, then what runs, and leaves finished children to their parent", async () => {
    render(<App />);
    await screen.findByText("Ship it?");
    expect(order()).toEqual(["Asks", "Runs", "Elsewhere", "Finished"]);
    const sections = screen.getAllByRole("region").map((e) => e.getAttribute("aria-label"));
    expect(sections.slice(0, 3)).toEqual(["Needs your answer", "Running", "Done · Today"]);
    expect(screen.getByRole("link", { name: /Message session: Asks/ })).toHaveAttribute(
      "href",
      "https://claude.ai/code/session_1"
    );
    // The project with a question leads the chips.
    const chips = within(screen.getByRole("group", { name: "Project list" })).getAllByRole(
      "button"
    );
    expect(chips.map((c) => c.textContent)).toEqual(["All", "p11 needs you", "quiet"]);
    fireEvent.click(chips[2]!);
    expect(order()).toEqual(["Elsewhere"]);
  });

  it("opens a session with the question and the latest answer on top, and comes back in place", async () => {
    render(<App />);
    await screen.findByText("Ship it?");
    const list = screen.getByTestId("phone-scroll");
    list.scrollTop = 240;
    fireEvent.scroll(list);
    fireEvent.click(row("Asks"));
    const panel = await screen.findByRole("dialog", { name: "Asks" });
    await within(panel).findByText("New answer");
    const text = panel.textContent!;
    const at = ["Ship it?", "New answer", "Second?", "First?", "Old answer"].map((x) =>
      text.indexOf(x)
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(-1);
    const chat = within(panel).getByRole("link", { name: /Message session/ });
    expect(chat).toHaveAttribute("target", "_blank");
    expect(chat).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("navigation", { name: "Main navigation" })).toBeNull();

    // The browser's own Back, as a swipe from the edge does.
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("phone-scroll").scrollTop).toBe(240);
    expect(row("Asks")).toHaveFocus();
  });

  it("the back button returns too, also after opening a session from a link", async () => {
    window.history.replaceState(null, "", "/projects?session=Runs");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("");
  });

  it("explains instead of linking when there is no usable chat address", async () => {
    render(<App />);
    await screen.findByText("Ship it?");
    fireEvent.click(row("Elsewhere"));
    const panel = await screen.findByRole("dialog", { name: "Elsewhere" });
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(within(panel).getByText(/turn on Remote Control/)).toBeInTheDocument();
  });

  it("asks only for what the phone port allows, whatever page was requested", async () => {
    window.history.replaceState(null, "", "/settings");
    localStorage.setItem("agent-monitor-notifications", '{"enabled":true}');
    render(<App />);
    await screen.findByText("Ship it?");
    expect(window.location.pathname).toBe("/projects");
    fireEvent.click(row("Runs"));
    await screen.findByText("New answer");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(await screen.findByRole("link", { name: "More" }));
    await screen.findByText("iPhone");
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    expect(asked.filter((path) => !ALLOWED.test(path))).toEqual([]);
  });

  it("disconnects this device only after asking", async () => {
    window.history.replaceState(null, "", "/projects?view=more");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect this device" }));
    expect(asked.some((p) => p.endsWith("/unpair"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(asked.some((p) => p.endsWith("/unpair"))).toBe(true));
  });

  it("without any data says what to check, and tries again", async () => {
    const good = reply;
    reply = () => {
      throw new TypeError("Load failed");
    };
    render(<App />);
    await screen.findByText("Cannot reach your computer");
    expect(screen.getByText(/Tailscale is on/)).toBeInTheDocument();
    reply = good;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Ship it?")).toBeInTheDocument();
  });

  it("with old data says from when it is, and no longer claims anything is running", async () => {
    render(<App />);
    await screen.findByText("Ship it?");
    expect(screen.getByRole("region", { name: "Running" })).toBeInTheDocument();
    reply = () => {
      throw new TypeError("Load failed");
    };
    act(() => void window.dispatchEvent(new Event("online")));
    expect(await screen.findByText(/^Connection lost\. Data from/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Running" })).toBeNull();
    expect(screen.getByRole("region", { name: /^Running at/ })).toBeInTheDocument();
  });
});
