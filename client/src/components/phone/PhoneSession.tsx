/**
 * @file PhoneSession.tsx
 * @description One session on the whole phone screen: what it asks, its latest answer, then the
 * rest; the button to write to it stays at the bottom.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, CircleAlert, CornerLeftUp } from "lucide-react";
import { ConversationView } from "../conversation/ConversationView";
import { NewestFirst } from "../conversation/NewestFirst";
import { chatUrlOf } from "../../lib/phone";
import {
  childrenOf,
  displayTitle,
  pathTo,
  stateOf,
  type ProjectSession,
} from "../../lib/projectTree";
import { Recap, Related, type OutputMode } from "../projects/SessionPanel";
import { Ago, Segmented, StatusIcon, safePrs, useStateLabel } from "../projects/shared";
import type { TreeState } from "../projects/useProjectTree";
import { ChatLink } from "./ChatLink";
import { LoadNotice } from "./LoadNotice";
import { Unreachable } from "./Unreachable";

interface Props {
  tree: TreeState;
  id: string;
  mode: OutputMode;
  onMode: (mode: OutputMode) => void;
  onBack: () => void;
  onSelect: (id: string) => void;
  /** Null when everything is loaded already. */
  onShowAll: (() => void) | null;
}

export function PhoneSession({ tree, id, mode, onMode, onBack, onSelect, onShowAll }: Props) {
  const { t } = useTranslation("phone");
  const stateLabel = useStateLabel();
  const back = useRef<HTMLButtonElement>(null);
  const leave = useRef(onBack);
  leave.current = onBack;
  const sessions = tree.data?.sessions ?? [];
  const path = pathTo(sessions, id);
  const session = path[path.length - 1];
  const parent = path[path.length - 2];

  useEffect(() => back.current?.focus({ preventScroll: true }), [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) leave.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const project = tree.data?.projects.find((p) => p.key === session?.projectKey)?.label;
  const state = session ? stateOf(session) : null;
  const shownState = session?.status === "error" && state === "done" ? "error" : state;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={session ? displayTitle(session) : t("projects:panel.label")}
      className="phone-ui fixed inset-x-0 top-0 z-40 flex h-dvh flex-col bg-surface-0"
    >
      <header className="shrink-0 border-b border-border bg-surface-1 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-[60px] max-w-2xl items-center gap-1 py-1.5 pl-1 pr-4">
          <button
            ref={back}
            type="button"
            onClick={onBack}
            aria-label={t("projects:panel.back")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-200 outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-surface-4"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
          {session && (
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 break-words text-base font-semibold leading-snug text-gray-50">
                {displayTitle(session)}
              </h2>
              <p className="flex items-center gap-1.5 text-[13px] text-muted">
                <StatusIcon session={session} />
                <span className="min-w-0 truncate">
                  <span aria-hidden="true">{shownState && stateLabel(shownState)}</span>
                  {project && ` · ${project}`}
                </span>
                <span aria-hidden="true">·</span>
                <Ago ms={session.lastActivityAt} className="!text-[13px]" />
              </p>
            </div>
          )}
        </div>
      </header>
      <LoadNotice tree={tree} className="px-4 py-2.5 text-[15px]" />

      {!session ? (
        <div className="flex-1 overflow-y-auto px-6 text-center text-[15px] text-muted">
          {tree.data ? (
            <div className="py-12">
              <p className="text-pretty">{t("projects:panel.missing")}</p>
              {onShowAll && (
                <button
                  type="button"
                  onClick={onShowAll}
                  className="mt-4 h-11 rounded-lg bg-surface-3 px-4 font-medium text-gray-100"
                >
                  {t("projects:panel.showAll")}
                </button>
              )}
            </div>
          ) : tree.error !== null ? (
            <Unreachable tree={tree} />
          ) : (
            <p role="status" className="py-12">
              {t("projects:loading")}
            </p>
          )}
        </div>
      ) : (
        <>
          <Body
            key={session.id}
            session={session}
            parent={parent}
            items={childrenOf(sessions, id)}
            mode={mode}
            onMode={onMode}
            onSelect={onSelect}
          />
          <footer className="shrink-0 border-t border-border bg-surface-1 px-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5">
            <div className="mx-auto max-w-2xl">
              {chatUrlOf(session) ? (
                <ChatLink session={session} look="bar" />
              ) : (
                <p className="text-pretty py-1 text-sm leading-snug text-muted">{t("chat.off")}</p>
              )}
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

function Body({
  session,
  parent,
  items,
  mode,
  onMode,
  onSelect,
}: {
  session: ProjectSession;
  parent: ProjectSession | undefined;
  items: ProjectSession[];
  mode: OutputMode;
  onMode: (mode: OutputMode) => void;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation("phone");
  const top = (
    <>
      {parent && (
        <button
          type="button"
          onClick={() => onSelect(parent.id)}
          className="-mt-2 mb-1 flex min-h-11 max-w-full items-center gap-2 text-left text-[15px] text-muted outline-none focus-visible:underline active:text-gray-200"
        >
          <CornerLeftUp className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">
            {t("answer.parent", { title: displayTitle(parent) })}
          </span>
        </button>
      )}
      {session.needsAction && (
        <section
          aria-label={t("answer.question")}
          className="mb-5 rounded-xl bg-yellow-400/[0.12] px-4 py-3.5"
        >
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-yellow-300">
            <CircleAlert className="h-[18px] w-[18px]" aria-hidden="true" />
            {t("answer.question")}
          </h3>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-base leading-relaxed text-yellow-50">
            {session.needsAction}
          </p>
        </section>
      )}
    </>
  );
  const recap = session.recap?.trim();
  const prs = safePrs(session.prs);
  const middle = (recap || prs.length > 0 || items.length > 0) && (
    <div className="mt-6 border-t border-border pt-3">
      {recap && <Recap text={recap} flush />}
      <Related prs={prs} items={items} onSelect={onSelect} flush />
    </div>
  );

  if (!session.hasOutput) {
    return (
      <NewestFirst
        messages={[]}
        loading={false}
        error={null}
        hasMore={false}
        loadingHistory={false}
        onHistory={() => {}}
        top={top}
        middle={middle}
        empty={t("projects:panel.noOutput")}
      />
    );
  }
  return (
    <ConversationView
      sessionId={session.id}
      answersOnly={mode === "answers"}
      newestFirst={{ top, middle }}
      toolbarStart={
        <Segmented
          label={t("projects:panel.mode")}
          value={mode}
          onChange={onMode}
          options={[
            { value: "answers", label: t("answer.short") },
            { value: "full", label: t("projects:panel.full") },
          ]}
        />
      }
    />
  );
}
