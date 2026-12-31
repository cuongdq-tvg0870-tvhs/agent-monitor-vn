/**
 * @file ConversationView.fill.test.tsx
 * @description Reading layout of the conversation: one toolbar row, merged rename events, folded or
 * hidden system blocks, and the jump-to-end button.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TranscriptMessage } from "../../../lib/types";

const mocks = vi.hoisted(() => ({
  transcript: vi.fn(),
  transcripts: vi.fn(),
  handlers: new Set<(m: { type: string; data: { id?: string } }) => void>(),
}));

vi.mock("../../../lib/api", () => ({
  api: { sessions: { transcripts: mocks.transcripts, transcript: mocks.transcript } },
}));
vi.mock("../../../lib/eventBus", () => ({
  eventBus: {
    subscribe: vi.fn((h: (m: { type: string; data: { id?: string } }) => void) => {
      mocks.handlers.add(h);
      return () => mocks.handlers.delete(h);
    }),
    onConnection: vi.fn(() => () => {}),
  },
}));

import { ConversationView } from "../ConversationView";
import { splitSystemTags } from "../systemTags";

const user = (text: string): TranscriptMessage => ({
  type: "user",
  sender: "user",
  timestamp: "2026-08-01T12:00:00.000Z",
  content: [{ type: "text", text }],
});
const rename = (title: string): TranscriptMessage => ({
  type: "session_event",
  title,
  timestamp: "2026-08-01T12:00:00.000Z",
  content: [],
});
const page = (messages: TranscriptMessage[]) => ({
  messages,
  total: messages.length,
  first_line: 1,
  last_line: messages.length,
  has_more: false,
});

beforeEach(() => {
  mocks.transcripts.mockResolvedValue({ transcripts: [] });
});
afterEach(() => {
  mocks.transcript.mockReset();
  mocks.handlers.clear();
});

describe("ConversationView reading layout", () => {
  it("puts the caller's controls in the toolbar with an icon-only reload and no lone picker", async () => {
    mocks.transcript.mockResolvedValue(page([user("Hello there")]));
    mocks.transcripts.mockResolvedValue({
      transcripts: [{ id: "main", name: "Main Agent", type: "main", has_transcript: true }],
    });
    render(<ConversationView sessionId="s" fill toolbarStart={<span>mode switch</span>} />);
    expect(screen.getByText("mode switch")).toBeInTheDocument();
    await screen.findByText("Hello there");
    const reload = screen.getByRole("button", { name: "Refresh conversation" });
    expect(reload).toHaveTextContent("");
    expect(reload).toHaveAttribute("title", "Refresh conversation");
    expect(screen.getByText("1 message")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("offers the picker when there are several transcripts", async () => {
    mocks.transcript.mockResolvedValue(page([user("Hello there")]));
    mocks.transcripts.mockResolvedValue({
      transcripts: [
        { id: "main", name: "Main Agent", type: "main", has_transcript: true },
        { id: "a", name: "Explore", type: "subagent", has_transcript: true },
      ],
    });
    render(<ConversationView sessionId="s" fill />);
    expect(await screen.findByRole("combobox")).toHaveTextContent("Main AgentExplore");
  });

  it("merges identical rename events that follow each other", async () => {
    mocks.transcript.mockResolvedValue(
      page([rename("Alpha"), rename("Alpha"), rename("Beta"), user("hi"), rename("Beta")])
    );
    render(<ConversationView sessionId="s" fill />);
    await screen.findByText("hi");
    const rows = screen.getAllByTestId("session-event").map((r) => r.textContent);
    expect(rows).toEqual([
      "Renamed session to Alpha",
      "Renamed session to Beta",
      "Renamed session to Beta",
    ]);
  });

  const noisy = [
    user("<system-reminder>\nsecret rules\n</system-reminder>\nReal question"),
    user("<task-notification>\n<task-id>1</task-id>\n</task-notification>"),
  ];

  it("folds system blocks in the full view and opens them as plain text", async () => {
    mocks.transcript.mockResolvedValue(page(noisy));
    render(<ConversationView sessionId="s" fill />);
    await screen.findByText("Real question");
    expect(screen.queryByText("secret rules")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Task Notification" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "System reminder" }));
    expect(screen.getByText("secret rules")).toBeInTheDocument();
  });

  it("hides system blocks in answers only", async () => {
    mocks.transcript.mockResolvedValue(page(noisy));
    render(<ConversationView sessionId="s" fill answersOnly />);
    await screen.findByText("Real question");
    expect(screen.queryByRole("button", { name: "System reminder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Task Notification" })).not.toBeInTheDocument();
    expect(screen.queryByText(/task-id/)).not.toBeInTheDocument();
  });

  it("shows the jump button only when scrolled up, with a dot for new messages", async () => {
    mocks.transcript
      .mockResolvedValueOnce(page([user("first")]))
      .mockResolvedValue({ ...page([user("second")]), last_line: 2 });
    render(<ConversationView sessionId="s" fill />);
    await screen.findByText("first");
    expect(screen.queryByRole("button", { name: "Jump to end" })).not.toBeInTheDocument();

    await new Promise(requestAnimationFrame);
    const box = screen.getByTestId("transcript-scroll-container");
    Object.defineProperties(box, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 200 },
    });
    box.scrollTop = 100;
    fireEvent.scroll(box);
    expect(screen.getByRole("button", { name: "Jump to end" })).toBeInTheDocument();
    expect(screen.queryByTestId("new-message-dot")).not.toBeInTheDocument();

    for (const handle of mocks.handlers) handle({ type: "session_updated", data: { id: "s" } });
    const jump = await screen.findByRole("button", { name: "New messages" });
    expect(screen.getByTestId("new-message-dot")).toBeInTheDocument();
    expect(box.scrollTop).toBe(100);

    fireEvent.click(jump);
    await waitFor(() => expect(box.scrollTop).toBe(1000));
    expect(screen.queryByTestId("new-message-dot")).not.toBeInTheDocument();
  });
});

describe("splitSystemTags", () => {
  it("leaves a tag quoted inside a sentence or never closed in the prose", () => {
    for (const text of ["what is <system-reminder>x</system-reminder>?", "<system-reminder>open"]) {
      expect(splitSystemTags(text)).toEqual([{ system: false, text }]);
    }
  });
});
