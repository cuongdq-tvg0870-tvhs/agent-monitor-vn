/**
 * @file Projects.test.tsx
 * @description The Projects page against a mocked tree API.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { Projects } from "../Projects";
import { api } from "../../lib/api";
import { eventBus } from "../../lib/eventBus";
import type { ProjectSession, ProjectTree } from "../../lib/projectTree";
import type { WSMessage } from "../../lib/types";

vi.mock("../../lib/api", () => ({
  api: {
    projects: { tree: vi.fn() },
    sessions: { transcripts: vi.fn(), transcript: vi.fn() },
  },
}));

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
    lastActivityAt: Date.now(),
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

const tree: ProjectTree = {
  generatedAt: 0,
  relationsAvailable: true,
  projects: [
    {
      key: "p",
      label: "shop",
      path: "/shop",
      kind: "repo",
      counts: { working: 1, waiting: 0, done: 3, total: 4 },
      lastActivityAt: 0,
    },
  ],
  sessions: [
    s("Lead"),
    s("Builder", {
      parentId: "Lead",
      relation: "forked",
      folderLabel: "api",
      prs: [{ number: 7, repo: "a/b", url: "https://example.test/7", state: "OPEN" }],
    }),
    s("Tester", { parentId: "Builder", status: "working", currentTool: "Bash" }),
    s("Archive", { hasOutput: false }),
    s("Finished child", { parentId: "Archive" }),
  ],
};

const transcript = {
  messages: [
    {
      type: "assistant",
      timestamp: null,
      content: [
        { type: "text", text: "All green" },
        { type: "tool_use", id: "t1", name: "SecretTool", input: {} },
      ],
    },
  ],
  total: 1,
  has_more: false,
  first_line: 1,
  last_line: 1,
};

let search = "";
function Probe() {
  search = useLocation().search;
  return null;
}
const renderPage = (url = "/projects") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Projects />
      <Probe />
    </MemoryRouter>
  );
const item = (name: string) =>
  screen.getAllByRole("treeitem").find((el) => el.getAttribute("data-session") === name)!;
const shown = () => screen.getAllByRole("treeitem").map((el) => el.getAttribute("data-session"));

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.projects.tree).mockReset().mockResolvedValue(tree);
  vi.mocked(api.sessions.transcripts).mockResolvedValue({ transcripts: [] } as never);
  vi.mocked(api.sessions.transcript).mockResolvedValue(transcript as never);
});

describe("Projects page", () => {
  it("shows two levels, opens active trees, keeps finished ones collapsed", async () => {
    renderPage();
    await screen.findAllByRole("tree");
    expect(shown()).toEqual(["Lead", "Builder", "Tester", "Archive"]);
    expect(item("Tester")).toHaveAttribute("aria-level", "3");
    expect(within(item("Lead")).getByText("1/2 children")).toBeInTheDocument();
    expect(within(item("Builder")).getByText("Forked")).toBeInTheDocument();
    expect(within(item("Builder")).queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(within(item("Builder")).getByRole("button", { name: "1 PR" }));
    const popover = screen.getByRole("dialog", { name: "Pull requests" });
    expect(popover).toHaveTextContent("Open");
    const link = within(popover).getByRole("link");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.keyDown(link, { key: "Escape" });
    expect(popover).not.toBeInTheDocument();
    // Neither the button nor the popover counts as a click on the row.
    expect(search).toBe("?session=Tester");
    expect(api.projects.tree).toHaveBeenCalledWith({ group: "repo", since: expect.any(Number) });
  });

  it("collapses and expands with the keyboard", async () => {
    renderPage();
    await screen.findAllByRole("tree");
    const lead = item("Lead");
    act(() => lead.focus());
    fireEvent.keyDown(lead, { key: "ArrowLeft" });
    expect(shown()).toEqual(["Lead", "Archive"]);
    fireEvent.keyDown(lead, { key: "ArrowRight" });
    fireEvent.keyDown(lead, { key: "ArrowRight" });
    expect(item("Builder")).toHaveFocus();
    fireEvent.keyDown(item("Builder"), { key: "Enter" });
    expect(search).toBe("?session=Builder");
  });

  it("keeps ancestors while searching", async () => {
    renderPage();
    await screen.findAllByRole("tree");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "test" } });
    expect(shown()).toEqual(["Lead", "Builder", "Tester"]);
  });

  it("keeps selection, collapse state and old data across a live refetch", async () => {
    renderPage("/projects?session=Builder&range=all");
    await screen.findAllByRole("tree");
    expect(await screen.findByText("All green")).toBeInTheDocument();
    expect(screen.queryByText("SecretTool")).not.toBeInTheDocument();
    fireEvent.click(within(item("Builder")).getByRole("button", { name: "Collapse" }));
    vi.useFakeTimers();
    vi.mocked(api.projects.tree).mockRejectedValueOnce(new Error("boom"));
    act(() => eventBus.publish({ type: "session_updated", data: {} } as WSMessage));
    await act(() => vi.advanceTimersByTimeAsync(900));
    vi.useRealTimers();
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
    expect(shown()).toEqual(["Lead", "Builder", "Archive"]);
    expect(item("Builder")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Full" }));
    expect(screen.getByText("SecretTool")).toBeInTheDocument();
    expect(api.projects.tree).toHaveBeenLastCalledWith({ group: "repo", since: undefined });
  });

  it("groups by urgency, folds a group and filters through the URL", async () => {
    vi.mocked(api.projects.tree).mockResolvedValue({
      ...tree,
      sessions: [...tree.sessions, s("Asks", { status: "waiting", needsAction: "Run it?" })],
    });
    renderPage();
    const trees = await screen.findAllByRole("tree");
    expect(trees.map((el) => el.getAttribute("aria-label"))).toEqual([
      "Needs your answer",
      "Running",
      "Done · Today",
    ]);
    // Arrow keys carry on into the next group.
    act(() => item("Asks").focus());
    fireEvent.keyDown(item("Asks"), { key: "ArrowDown" });
    expect(item("Lead")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: /^Done · Today/ }));
    expect(shown()).toEqual(["Asks", "Lead", "Builder", "Tester"]);
    fireEvent.click(screen.getByRole("button", { name: "1 needs you" }));
    expect(shown()).toEqual(["Asks"]);
    expect(search).toContain("status=attention");
    fireEvent.click(screen.getByRole("button", { name: "6 sessions" }));
    expect(search).not.toContain("status");
  });

  it("opens the most urgent session, but never replaces the one being read", async () => {
    renderPage();
    await waitFor(() => expect(search).toBe("?session=Tester"));
    vi.useFakeTimers();
    vi.mocked(api.projects.tree).mockResolvedValue({
      ...tree,
      sessions: [...tree.sessions, s("Asks", { status: "waiting", needsAction: "Run it?" })],
    });
    act(() => eventBus.publish({ type: "session_updated", data: {} } as WSMessage));
    await act(() => vi.advanceTimersByTimeAsync(900));
    vi.useRealTimers();
    expect(shown()[0]).toBe("Asks");
    expect(search).toBe("?session=Tester");
  });

  it("leaves the choice to the user on a narrow screen", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: media.includes("1023"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderPage();
    await screen.findAllByRole("tree");
    expect(search).toBe("");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it("resizes columns with the keyboard and remembers the width", async () => {
    const { unmount } = renderPage();
    await screen.findAllByRole("tree");
    const handle = screen.getByRole("separator", { name: "Resize the session list" });
    const before = Number(handle.getAttribute("aria-valuenow"));
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(handle).toHaveAttribute("aria-valuenow", String(before + 16));
    unmount();
    renderPage();
    await screen.findAllByRole("tree");
    expect(screen.getByRole("separator", { name: "Resize the session list" })).toHaveAttribute(
      "aria-valuenow",
      String(before + 16)
    );
  });

  it("shows the recap once, next to PRs and child sessions", async () => {
    vi.mocked(api.projects.tree).mockResolvedValue({
      ...tree,
      sessions: [s("Root", { recap: "Shipped" }), s("Done: Kid", { parentId: "Root" })],
    });
    renderPage("/projects?session=Root");
    const panel = await screen.findByRole("region", { name: "Selected session" });
    expect(within(panel).getAllByText("Shipped")).toHaveLength(1);
    expect(within(panel).queryByText("Kid")).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: /Child sessions/ }));
    expect(within(panel).getByText("Kid")).toBeInTheDocument();
  });

  it("says why there is no output", async () => {
    renderPage("/projects?session=Archive");
    expect(await screen.findByText(/outside the imported date range/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open detail page" })).toHaveAttribute(
      "href",
      "/sessions/Archive"
    );
  });

  it("offers a retry when the first load fails, and explains missing relations", async () => {
    vi.mocked(api.projects.tree)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue({ ...tree, relationsAvailable: false, sessions: [] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/No Claude desktop app data/)).toBeInTheDocument();
    expect(screen.getByText("No sessions")).toBeInTheDocument();
  });

  it("moves with j and k, searches with /, and leaves the keys alone while typing", async () => {
    renderPage();
    await waitFor(() => expect(search).toBe("?session=Tester"));
    fireEvent.keyDown(document.body, { key: "k" });
    expect(search).toBe("?session=Builder");
    expect(item("Builder")).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "j" });
    expect(search).toBe("?session=Tester");
    fireEvent.keyDown(document.body, { key: "/" });
    const box = screen.getByRole("searchbox");
    expect(box).toHaveFocus();
    fireEvent.keyDown(box, { key: "j" });
    expect(search).toBe("?session=Tester");
    fireEvent.change(box, { target: { value: "arch" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box).toHaveValue("");
  });
});
