/**
 * @file PhoneLists.tsx
 * @description The two lists of the one-column layout: sessions by urgency, and projects.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import {
  displayTitle,
  stateOf,
  type PhoneItem,
  type PhoneSection,
  type ProjectGroup,
  type ProjectRow,
} from "../../lib/projectTree";
import { Ago, ChildProgress, Segmented, StatusIcon, useStateLabel } from "../projects/shared";
import { ChatLink } from "./ChatLink";

/** Finished sessions shown per day before "show more". */
const DONE_PAGE = 6;
const PAGE = 50;

export function SessionView({
  sections,
  searching,
  labels,
  onOpen,
}: {
  sections: PhoneSection[];
  searching: boolean;
  /** Project names, or null when the list shows one project only. */
  labels: Map<string, string> | null;
  onOpen: (id: string) => void;
}) {
  const { t, i18n } = useTranslation("phone");
  const stateLabel = useStateLabel();
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const today = new Date().setHours(0, 0, 0, 0);
  const yesterday = new Date(today - 1).setHours(0, 0, 0, 0);
  const dayName = (day: number) =>
    day === today
      ? t("projects:section.today")
      : day === yesterday
        ? t("projects:section.yesterday")
        : new Date(day).toLocaleDateString(i18n.language, {
            weekday: "short",
            day: "numeric",
            month: "numeric",
          });

  if (!sections.length) {
    return (
      <div className="px-4 py-14 text-center text-[15px] text-muted">
        <p className="text-base font-medium text-gray-100">{t("projects:empty.title")}</p>
        <p className="mt-1.5 text-pretty">
          {t(searching ? "projects:empty.filtered" : "projects:empty.description")}
        </p>
      </div>
    );
  }
  return (
    <>
      {sections[0]!.state !== "attention" && !searching && (
        <p className="pt-3 text-[15px] text-muted">{t("list.nothing")}</p>
      )}
      {sections.map(({ key, state, day, items }) => {
        const limit = limits.get(key) ?? (state === "done" && !searching ? DONE_PAGE : PAGE);
        const name = [stateLabel(state), day !== null && dayName(day)].filter(Boolean).join(" · ");
        return (
          <section key={key} aria-label={name} className="pt-4">
            <h2
              className={`mb-1.5 flex items-baseline gap-2 text-[15px] font-semibold ${
                state === "attention"
                  ? "text-yellow-300"
                  : state === "done"
                    ? "text-muted"
                    : "text-gray-200"
              }`}
            >
              {name}
              <span className="font-normal tabular-nums text-muted">{items.length}</span>
            </h2>
            <ul
              className={state === "attention" ? "space-y-2.5" : "-mx-4 divide-y divide-border/70"}
            >
              {items.slice(0, limit).map((item) => {
                const project = labels?.get(item.session.projectKey);
                return (
                  <li key={item.session.id}>
                    {state === "attention" ? (
                      <Question item={item} project={project} onOpen={onOpen} />
                    ) : (
                      <Row item={item} project={project} onOpen={onOpen} />
                    )}
                  </li>
                );
              })}
            </ul>
            {items.length > limit && (
              <button
                type="button"
                onClick={() => setLimits((prev) => new Map(prev).set(key, limit + PAGE))}
                className="h-12 w-full text-left text-[15px] font-medium text-gray-300 outline-none focus-visible:underline"
              >
                {t("projects:section.more", { count: items.length - limit })}
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}

interface ItemProps {
  item: PhoneItem;
  project: string | undefined;
  onOpen: (id: string) => void;
}

/** A session waiting for the user: the question itself, and the way to answer right below it. */
function Question({ item, project, onOpen }: ItemProps) {
  const { session, parent } = item;
  const place = [project, parent && displayTitle(parent)].filter(Boolean).join(" · ");
  return (
    <div className="relative rounded-xl bg-yellow-400/[0.1]">
      {/* The button covers the whole card; the link lies on top of it, not inside. */}
      <button
        type="button"
        data-phone-row={session.id}
        onClick={() => onOpen(session.id)}
        className="block min-h-[5.5rem] w-full rounded-xl px-4 pb-16 pt-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-yellow-400/10"
      >
        <span className="flex items-start gap-3">
          <span className="line-clamp-2 min-w-0 flex-1 break-words text-base font-semibold leading-snug text-gray-50">
            {displayTitle(session)}
          </span>
          <Ago ms={session.lastActivityAt} className="mt-0.5 !text-[13px]" />
        </span>
        <span className="mt-1 line-clamp-4 whitespace-pre-line break-words text-base leading-normal text-yellow-100">
          {session.needsAction}
        </span>
      </button>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-16 items-center justify-between gap-3 px-4 pb-1">
        <span className="min-w-0 truncate text-sm text-muted">{place}</span>
        <span className="pointer-events-auto flex shrink-0">
          <ChatLink session={session} look="card" />
        </span>
      </div>
    </div>
  );
}

function Row({ item, project, onOpen }: ItemProps) {
  const { session, parent, below } = item;
  const state = stateOf(session);
  const doing = state === "working" ? session.currentTool : null;
  return (
    <button
      type="button"
      data-phone-row={session.id}
      onClick={() => onOpen(session.id)}
      className="flex min-h-[64px] w-full items-start gap-2.5 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent active:bg-surface-2"
    >
      <span className="mt-0.5">
        <StatusIcon session={session} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-3">
          <span
            className={`line-clamp-2 min-w-0 flex-1 break-words text-base leading-snug ${
              state === "done" ? "text-gray-300" : "font-medium text-gray-50"
            }`}
          >
            {displayTitle(session)}
          </span>
          <Ago ms={session.lastActivityAt} className="mt-0.5 !text-[13px]" />
        </span>
        <Context parts={[project, parent && displayTitle(parent), doing]}>
          {below.total > 0 && <ChildProgress done={below.done} total={below.total} />}
        </Context>
      </span>
    </button>
  );
}

function Context({
  parts,
  children,
}: {
  parts: (string | null | undefined)[];
  children?: ReactNode;
}) {
  const text = parts.filter(Boolean).join(" · ");
  if (!text && !children) return null;
  return (
    <span className="mt-1 flex items-center gap-3 text-sm text-muted">
      {text && <span className="min-w-0 truncate">{text}</span>}
      {children && <span className="shrink-0 text-[13px]">{children}</span>}
    </span>
  );
}

export function ProjectView({
  rows,
  selected,
  onSelect,
  group,
  onGroup,
}: {
  rows: ProjectRow[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  group: ProjectGroup;
  onGroup: (group: ProjectGroup) => void;
}) {
  const { t } = useTranslation("phone");
  const stateLabel = useStateLabel();
  const total = rows.reduce((sum, r) => sum + r.counts.total, 0);
  const count = (n: number, state: "attention" | "working") =>
    n > 0 && (
      <span className={state === "attention" ? "font-medium text-yellow-300" : "text-gray-300"}>
        {n} {stateLabel(state).toLocaleLowerCase()}
      </span>
    );
  return (
    <>
      <div className="flex pb-2 pt-1 [&>div]:h-11 [&>div]:flex-1 [&_button]:text-[15px]">
        <Segmented
          label={t("projects:group.label")}
          value={group}
          onChange={onGroup}
          options={[
            { value: "repo", label: t("projects:group.repo") },
            { value: "folder", label: t("projects:group.folder") },
          ]}
        />
      </div>
      <ul aria-label={t("projects:list.label")} className="-mx-4 divide-y divide-border/70">
        <li>
          <ProjectButton
            label={t("projects:list.allProjects")}
            active={selected === null}
            onClick={() => onSelect(null)}
          >
            {t("projects:summary.all", { count: total })}
          </ProjectButton>
        </li>
        {rows.map((row) => (
          <li key={row.key}>
            <ProjectButton
              label={row.label}
              hint={row.hint}
              active={row.key === selected}
              onClick={() => onSelect(row.key)}
            >
              {count(row.counts.attention, "attention")}
              {count(row.counts.working, "working")}
              {!row.counts.attention && !row.counts.working && (
                <span>{t("projects:summary.all", { count: row.counts.total })}</span>
              )}
            </ProjectButton>
          </li>
        ))}
      </ul>
    </>
  );
}

function ProjectButton({
  label,
  hint,
  active,
  onClick,
  children,
}: {
  label: string;
  hint?: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={`flex min-h-[64px] w-full items-center gap-3 px-4 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent active:bg-surface-3 ${
        active ? "bg-surface-2" : ""
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-medium text-gray-50">
          {label}
          {hint && <span className="ml-2 text-sm font-normal text-muted">{hint}</span>}
        </span>
        <span className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted">{children}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
    </button>
  );
}
