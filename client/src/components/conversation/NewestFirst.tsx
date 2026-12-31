/**
 * @file NewestFirst.tsx
 * @description The conversation as a phone reads it: the latest answer on top, then what came
 * before, turn by turn, newest turn first. Nothing scrolls by itself while the reader is down the
 * page: new messages are announced and the text stays where it was.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp } from "lucide-react";
import { MessageList } from "./MessageList";
import { clock } from "../projects/shared";
import type { TranscriptMessage } from "../../lib/types";

export interface NewestSplit {
  /** Sent by the user after the latest answer, so still unanswered. */
  sent: TranscriptMessage[];
  latest: TranscriptMessage | null;
  /** Everything else as turns, newest turn first; inside a turn the order is chronological. */
  turns: TranscriptMessage[][];
}

const says = (m: TranscriptMessage) => m.content.some((c) => c.type === "text" && !!c.text?.trim());
const isPrompt = (m: TranscriptMessage) =>
  m.type === "user" && says(m) && (!m.sender || m.sender === "user" || m.sender === "orchestrator");
const isWord = (type: string) => type === "text" || type === "image";

export function splitNewest(messages: TranscriptMessage[]): NewestSplit {
  let at = messages.length - 1;
  while (at >= 0 && !(messages[at]!.type === "assistant" && says(messages[at]!))) at--;
  const found = messages[at];
  const latest = found ? { ...found, content: found.content.filter((c) => isWord(c.type)) } : null;

  const asked = messages.findIndex((m, i) => i > at && isPrompt(m));
  const sent = asked >= 0 ? messages.slice(asked) : [];
  const rest = (asked >= 0 ? messages.slice(0, asked) : messages).flatMap((m) => {
    if (m !== found) return [m];
    // Its words are on top already; tool calls of the same message stay in their turn.
    const content = m.content.filter((c) => !isWord(c.type));
    return content.length ? [{ ...m, content }] : [];
  });

  const turns: TranscriptMessage[][] = [];
  for (const message of rest) {
    if (!turns.length || isPrompt(message)) turns.push([message]);
    else turns[turns.length - 1]!.push(message);
  }
  return { sent, latest, turns: turns.reverse() };
}

interface Props {
  messages: TranscriptMessage[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadingHistory: boolean;
  onHistory: () => void;
  /** Above the latest answer: what the session is asking. */
  top?: ReactNode;
  /** Between the latest answer and the rest: recap, PRs, child sessions. */
  middle?: ReactNode;
  /** Controls of the "earlier" part. */
  controls?: ReactNode;
  empty: string;
}

export function NewestFirst(props: Props) {
  const { messages, loading, error, hasMore, loadingHistory, onHistory, top, middle } = props;
  const { t } = useTranslation("phone");
  const { sent, latest, turns } = useMemo(() => splitNewest(messages), [messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const before = useRef({ height: 0, last: null as TranscriptMessage | null });
  const [unseen, setUnseen] = useState(false);

  const last = messages[messages.length - 1] ?? null;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const was = before.current;
    // Older messages are added at the end of the page and move nothing; newer ones push it down.
    if (was.last && last && was.last !== last && el.scrollTop > 80) {
      el.scrollTop += el.scrollHeight - was.height;
      setUnseen(true);
    }
    before.current = { height: el.scrollHeight, last };
  }, [messages, last]);

  const seen = new Map<string, number>();
  const keyOf = (turn: TranscriptMessage[]) => {
    const base = turn[0]!.id ?? turn[0]!.timestamp ?? "turn";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}:${n}`;
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        data-testid="newest-scroll"
        onScroll={(e) => {
          before.current.height = e.currentTarget.scrollHeight;
          if (unseen && e.currentTarget.scrollTop < 80) setUnseen(false);
        }}
        className="phone-scroll phone-reading min-h-0 flex-1 px-4 pb-8 pt-3"
      >
        <div className="mx-auto max-w-2xl">
          {top}
          {loading ? (
            <div role="status" className="space-y-3 py-3">
              <span className="sr-only">{t("answer.loading")}</span>
              {[92, 100, 84, 60].map((width) => (
                <div
                  key={width}
                  aria-hidden="true"
                  className="h-4 animate-pulse rounded bg-surface-3 motion-reduce:animate-none"
                  style={{ width: `${width}%` }}
                />
              ))}
            </div>
          ) : (
            <>
              {error !== null && (
                <p role="alert" className="mb-3 rounded-lg bg-red-500/10 px-3 py-2.5 text-red-300">
                  {error || t("answer.failed")}
                </p>
              )}
              {sent.length > 0 && (
                <section aria-label={t("answer.sent")} className="mb-5">
                  <Heading>{t("answer.sent")}</Heading>
                  <MessageList messages={sent} loading={false} reading />
                </section>
              )}
              {latest && (
                <section aria-label={t("answer.latest")} data-testid="latest-answer">
                  <Heading time={latest.timestamp}>{t("answer.latest")}</Heading>
                  <MessageList messages={[latest]} loading={false} reading bare />
                </section>
              )}
              {!latest && !sent.length && error === null && (
                <p className="py-6 text-[15px] text-muted">{props.empty}</p>
              )}
            </>
          )}
          {middle}
          {!loading && (turns.length > 0 || hasMore || props.controls) && (
            <section aria-label={t("answer.earlier")} className="mt-6 border-t border-border pt-4">
              <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                <h3 className="mr-auto text-[15px] font-semibold text-gray-200">
                  {t("answer.earlier")}
                </h3>
                {props.controls}
              </div>
              <div className="space-y-6">
                {turns.map((turn) => (
                  <MessageList key={keyOf(turn)} messages={turn} loading={false} reading />
                ))}
              </div>
              {hasMore && (
                <button
                  type="button"
                  disabled={loadingHistory}
                  onClick={onHistory}
                  className="mt-5 h-12 w-full rounded-xl bg-surface-3 text-[15px] font-medium text-gray-200 outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-surface-4 disabled:text-muted"
                >
                  {t(loadingHistory ? "answer.loadingOlder" : "answer.older")}
                </button>
              )}
            </section>
          )}
        </div>
      </div>
      {unseen && (
        <button
          type="button"
          onClick={() => {
            scroller.current!.scrollTop = 0;
            setUnseen(false);
          }}
          className="absolute left-1/2 top-3 flex h-11 -translate-x-1/2 items-center gap-2 rounded-full border border-border-light bg-surface-4 px-4 text-[15px] font-medium text-gray-50 shadow-lg shadow-black/50 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
          {t("answer.new")}
        </button>
      )}
    </div>
  );
}

function Heading({ time, children }: { time?: string | null; children: ReactNode }) {
  const { i18n } = useTranslation("phone");
  return (
    <h3 className="mb-1.5 flex items-baseline gap-2 text-[13px] font-medium text-muted">
      {children}
      {time && <span className="tabular-nums">{clock(Date.parse(time), i18n.language)}</span>}
    </h3>
  );
}
