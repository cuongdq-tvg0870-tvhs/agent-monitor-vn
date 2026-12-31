/**
 * @file SessionPanel.tsx
 * @description Main column of the Projects page: where the session sits, what it asks, its recap,
 * PRs and child sessions, then the live transcript.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, CircleAlert, GitPullRequest, Maximize2 } from "lucide-react";
import { ConversationView } from "../conversation/ConversationView";
import { formatModelName } from "../../lib/format";
import { chatUrlOf } from "../../lib/phone";
import {
  childrenOf,
  displayTitle,
  pathTo,
  stateOf,
  type ProjectSession,
} from "../../lib/projectTree";
import { ChatLink } from "../phone/ChatLink";
import { Ago, PrIcon, PrPopover, Segmented, StatusIcon, prState, safePrs } from "./shared";

export type OutputMode = "answers" | "full";

interface Props {
  sessions: ProjectSession[];
  id: string;
  projectLabel: string | undefined;
  mode: OutputMode;
  onMode: (mode: OutputMode) => void;
  onSelect: (id: string) => void;
}

export function SessionPanel({ sessions, id, projectLabel, mode, onMode, onSelect }: Props) {
  const { t } = useTranslation("projects");
  const path = pathTo(sessions, id);
  const session = path[path.length - 1];
  if (!session) return null;
  const ancestors = path.slice(0, -1);
  const children = childrenOf(sessions, id);
  const facts = [
    projectLabel ?? session.folderLabel,
    formatModelName(session.model)?.replace(/^Claude /, ""),
    session.todo?.total ? t("tree.todo", session.todo) : null,
    session.subagents.total ? t("tree.agents", { count: session.subagents.total }) : null,
  ].filter(Boolean);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="max-h-[50%] shrink-0 overflow-y-auto border-b border-border/70 px-4 pb-3 pt-3 lg:px-5">
        {ancestors.length > 0 && (
          <nav
            aria-label={t("panel.path")}
            className="flex min-h-10 min-w-0 items-center gap-1 text-xs lg:mb-0.5 lg:min-h-5"
          >
            {ancestors.map((a) => (
              <span key={a.id} className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelect(a.id)}
                  title={a.title}
                  className="min-h-10 min-w-0 truncate text-muted outline-none hover:text-gray-100 focus-visible:text-gray-100 focus-visible:underline lg:min-h-0"
                >
                  {displayTitle(a)}
                </button>
                <ChevronRight className="h-3 w-3 shrink-0 text-muted" aria-hidden="true" />
              </span>
            ))}
          </nav>
        )}
        <div className="flex items-start gap-2">
          <StatusIcon session={session} />
          <h2
            className="min-w-0 flex-1 text-pretty break-words text-[15px] font-semibold leading-5 text-gray-100"
            title={session.title}
          >
            {displayTitle(session)}
          </h2>
          {!session.needsAction && <ChatLink session={session} look="panel" />}
          <Link
            to={`/sessions/${encodeURIComponent(session.id)}`}
            aria-label={t("panel.open")}
            title={t("panel.open")}
            className="-mr-1.5 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted outline-none hover:bg-surface-4 hover:text-gray-100 focus-visible:ring-2 focus-visible:ring-accent lg:h-7 lg:w-7"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <p
          className="mt-0.5 flex items-center gap-1.5 pl-6 text-xs text-muted"
          title={session.cwd ?? undefined}
        >
          <span className="min-w-0 truncate">{facts.join(" · ")}</span>
          <span aria-hidden="true">·</span>
          <Ago ms={session.lastActivityAt} className="!text-xs" />
        </p>
        {session.needsAction && (
          <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2.5 rounded-lg bg-yellow-400/[0.12] px-3.5 py-3">
            <div className="flex min-w-[14rem] flex-1 gap-2.5 text-sm leading-relaxed text-yellow-50">
              <CircleAlert className="mt-1 h-4 w-4 shrink-0 text-yellow-400" aria-hidden />
              <p className="min-w-0 whitespace-pre-wrap break-words">{session.needsAction}</p>
            </div>
            <ChatLink session={session} look="panel" />
          </div>
        )}
        {stateOf(session) !== "done" && !chatUrlOf(session) && (
          <p className="mt-2 text-pretty pl-6 text-xs text-muted">{t("phone:chat.off")}</p>
        )}
        {session.recap?.trim() && <Recap key={`recap:${id}`} text={session.recap.trim()} />}
        <Related
          key={`related:${id}`}
          prs={safePrs(session.prs)}
          items={children}
          onSelect={onSelect}
        />
      </header>
      {session.hasOutput ? (
        <ConversationView
          key={session.id}
          sessionId={session.id}
          answersOnly={mode === "answers"}
          fill
          toolbarStart={
            <Segmented
              label={t("panel.mode")}
              value={mode}
              onChange={onMode}
              options={[
                { value: "answers", label: t("panel.answers") },
                { value: "full", label: t("panel.full") },
              ]}
            />
          }
        />
      ) : (
        <p className="mx-auto max-w-sm text-pretty px-6 py-12 text-center text-[13px] text-muted">
          {t("panel.noOutput")}
        </p>
      )}
    </div>
  );
}

/** Two lines of recap, with a toggle only when something is cut. */
export function Recap({ text, flush = false }: { text: string; flush?: boolean }) {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);

  return (
    <section
      aria-label={t("panel.recap")}
      className={`mt-2 max-w-[84ch] ${flush ? "" : "pl-6"} ${open ? "" : "flex items-end gap-3"}`}
    >
      <p
        ref={ref}
        className={`min-w-0 break-words text-gray-400 ${flush ? "text-[15px] leading-normal" : "text-xs leading-[18px]"} ${
          open ? "whitespace-pre-line" : "line-clamp-2"
        }`}
      >
        {text}
      </p>
      {(cut || open) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="min-h-10 shrink-0 text-xs font-medium leading-[18px] text-gray-300 outline-none hover:text-gray-100 focus-visible:underline lg:min-h-0"
        >
          {open ? t("panel.less") : t("panel.more")}
        </button>
      )}
    </section>
  );
}

const CHIP =
  "inline-flex h-10 items-center gap-1.5 rounded-md bg-surface-3 px-2 text-xs text-gray-300 outline-none transition-colors hover:bg-surface-5 hover:text-gray-100 focus-visible:ring-2 focus-visible:ring-accent lg:h-6";

function PrSummary({ prs }: { prs: ProjectSession["prs"] }) {
  const { t } = useTranslation("projects");
  if (prs.length === 1) {
    const pr = prs[0]!;
    const state = prState(pr);
    return (
      <a href={pr.url} target="_blank" rel="noopener noreferrer" title={pr.repo} className={CHIP}>
        <PrIcon pr={pr} />
        PR #{pr.number}
        <span className="text-muted">{state ? t(`pr.${state}`) : pr.state}</span>
      </a>
    );
  }
  const states = (["open", "draft", "merged", "closed"] as const)
    .map((state) => ({ state, n: prs.filter((pr) => prState(pr) === state).length }))
    .filter(({ n }) => n > 0)
    .map(({ state, n }) => `${n} ${t(`pr.${state}`).toLowerCase()}`);
  return (
    <PrPopover prs={prs} className={CHIP}>
      <GitPullRequest className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
      {t("pr.count", { count: prs.length })}
      <span className="hidden text-muted sm:inline">{states.join(", ")}</span>
    </PrPopover>
  );
}

/**
 * PRs and child sessions on one row. Children still going are always listed; the finished ones
 * come with the toggle.
 */
export function Related({
  prs,
  items,
  onSelect,
  flush = false,
}: {
  prs: ProjectSession["prs"];
  items: ProjectSession[];
  onSelect: (id: string) => void;
  /** No indent, larger text: the phone layout. */
  flush?: boolean;
}) {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false);
  if (!prs.length && !items.length) return null;
  const going = items.filter((s) => stateOf(s) !== "done");
  const done = items.length - going.length;
  const listed = open ? items : going;
  return (
    <div className="mt-2.5">
      <div className={`flex flex-wrap gap-2 ${flush ? "" : "pl-6"}`}>
        {prs.length > 0 && <PrSummary prs={prs} />}
        {items.length > 0 && (
          <button
            type="button"
            aria-expanded={open || !done}
            disabled={!done}
            onClick={() => setOpen(!open)}
            className={CHIP}
          >
            {t("panel.children")}
            <span className="tabular-nums text-muted">
              {t("panel.childrenDone", { done, total: items.length })}
            </span>
            {done > 0 && (
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 text-muted transition-transform motion-reduce:transition-none ${
                  open ? "rotate-180" : ""
                }`}
              />
            )}
          </button>
        )}
      </div>
      {listed.length > 0 && (
        <ul aria-label={t("panel.children")} className="mt-1.5">
          {listed.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                title={c.title}
                className={`flex w-full items-center gap-2 rounded-md text-left text-gray-300 ${flush ? "min-h-12 text-[15px]" : "min-h-10 pl-6 pr-1.5 text-xs lg:min-h-7"} outline-none hover:bg-surface-3 hover:text-gray-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}
              >
                <StatusIcon session={c} />
                <span className="min-w-0 flex-1 truncate">{displayTitle(c)}</span>
                <Ago ms={c.lastActivityAt} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
