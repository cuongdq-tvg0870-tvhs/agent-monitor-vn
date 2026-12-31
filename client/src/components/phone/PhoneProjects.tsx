/**
 * @file PhoneProjects.tsx
 * @description The Projects page in one column: sessions by urgency, projects, and "More". The
 * view, the project filter and the open session live in the URL, so the browser's Back works.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Search, X } from "lucide-react";
import { useUnpaired } from "../../lib/phone";
import {
  byUrgency,
  phoneSections,
  projectRows,
  type ProjectGroup,
  type ProjectRange,
  type ProjectRow,
} from "../../lib/projectTree";
import type { OutputMode } from "../projects/SessionPanel";
import { Segmented, StaleSince } from "../projects/shared";
import { useProjectTree } from "../projects/useProjectTree";
import { InstallCard } from "./InstallCard";
import { LoadNotice } from "./LoadNotice";
import { ProjectView, SessionView } from "./PhoneLists";
import { PhoneMore } from "./PhoneMore";
import { phoneView } from "./PhoneNav";
import { PhoneSession } from "./PhoneSession";
import { Unreachable } from "./Unreachable";
import { forgetScroll, useKeptScroll } from "./useKeptScroll";
import "./phone.css";

const RANGES: ProjectRange[] = ["today", "3d", "7d", "all"];

export function PhoneProjects() {
  const { t } = useTranslation("phone");
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const view = phoneView(params);
  const group: ProjectGroup = params.get("group") === "folder" ? "folder" : "repo";
  const range = RANGES.find((r) => r === params.get("range")) ?? "3d";
  const project = params.get("project");
  const selected = params.get("session");
  const tree = useProjectTree(group, range);
  const { data } = tree;
  const unpaired = useUnpaired();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [mode, setMode] = useState<OutputMode>("answers");

  const scrollKey = `${view}:${view === "sessions" ? (project ?? "") : ""}`;
  const scroll = useKeptScroll(scrollKey, !!data || view === "more");

  const go = useCallback(
    (changes: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(location.search);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      // Marks entries added by this page: going back from one of them stays inside it.
      const state = replace ? location.state : { inside: true };
      navigate({ pathname: "/projects", search: next.toString() }, { replace, state });
    },
    [navigate, location]
  );
  const open = (id: string) => go({ session: id });
  const back = () => {
    if ((location.state as { inside?: boolean } | null)?.inside) navigate(-1);
    else go({ session: null }, true);
  };

  // Hand the focus back to the row the session was opened from.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (selected) {
      // Through child sessions, the row in the list is still the first one.
      opened.current ??= selected;
    } else if (opened.current) {
      [...document.querySelectorAll<HTMLElement>("[data-phone-row]")]
        .find((row) => row.dataset.phoneRow === opened.current)
        ?.focus({ preventScroll: true });
      opened.current = null;
    }
  }, [selected]);

  const rows = useMemo(
    () => (data ? projectRows(data.projects, data.sessions).sort(byUrgency) : []),
    [data]
  );
  const labels = useMemo(() => new Map(rows.map((r) => [r.key, r.label])), [rows]);
  const sections = useMemo(() => {
    const all = data?.sessions ?? [];
    return phoneSections(project ? all.filter((s) => s.projectKey === project) : all, query);
  }, [data, project, query]);

  const running = sections.find((s) => s.state === "working")?.items.length ?? 0;

  const pick = (key: string | null) => {
    forgetScroll(`sessions:${key ?? ""}`);
    // Between chips the Back button would only replay taps; from the project list it leads back.
    go({ project: key, view: null }, view === "sessions");
  };

  return (
    <StaleSince.Provider value={tree.stale && data ? tree.updatedAt : null}>
      <div
        className="phone-ui fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] top-0 flex flex-col bg-surface-0"
        inert={!!selected}
      >
        <header className="shrink-0 pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex h-14 max-w-2xl items-center gap-2 pl-4 pr-2">
            {searching && view === "sessions" ? (
              <label className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label={t("projects:filter.search")}
                  placeholder={t("projects:filter.search")}
                  enterKeyHint="search"
                  autoCorrect="off"
                  className="h-11 w-full rounded-xl bg-surface-3 pl-10 pr-3 text-base text-gray-50 outline-none placeholder:text-muted focus:ring-2 focus:ring-accent [&::-webkit-search-cancel-button]:hidden"
                />
              </label>
            ) : (
              <h1 className="text-[22px] font-semibold text-gray-50">{t(`nav.${view}`)}</h1>
            )}
            {!searching && (
              // The questions can fill the screen, so say here that something else is going on.
              <p className="mr-auto min-w-0 truncate pt-1.5 text-[15px] text-muted">
                {view === "sessions" &&
                  running > 0 &&
                  !tree.stale &&
                  t("projects:summary.working", { count: running })}
              </p>
            )}
            {view === "sessions" && data && (
              <button
                type="button"
                aria-label={t(searching ? "search.close" : "search.open")}
                onClick={() => {
                  setSearching(!searching);
                  setQuery("");
                }}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-300 outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-surface-3"
              >
                {searching ? (
                  <X className="h-[22px] w-[22px]" aria-hidden="true" />
                ) : (
                  <Search className="h-[22px] w-[22px]" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
          {view === "sessions" && rows.length > 1 && (
            <Chips rows={rows} selected={project} onSelect={pick} />
          )}
        </header>
        {unpaired ? (
          <div role="alert" className="bg-red-500/15 px-4 py-3 text-[15px] text-red-200">
            <p>{t("unpaired.text")}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 h-11 rounded-lg bg-red-500/20 px-4 font-medium"
            >
              {t("unpaired.action")}
            </button>
          </div>
        ) : (
          <LoadNotice tree={tree} className="px-4 py-2.5 text-[15px]" />
        )}

        <div
          ref={scroll.ref}
          onScroll={scroll.onScroll}
          data-phone-scroll
          data-testid="phone-scroll"
          className="phone-scroll min-h-0 flex-1"
        >
          <div className="mx-auto max-w-2xl px-4 pb-8">
            {view === "more" ? (
              <PhoneMore lost={tree.lost} updatedAt={tree.updatedAt} />
            ) : !data ? (
              tree.error !== null ? (
                <Unreachable tree={tree} />
              ) : (
                <Loading label={t("projects:loading")} />
              )
            ) : view === "projects" ? (
              <ProjectView
                rows={rows}
                selected={project}
                onSelect={pick}
                group={group}
                onGroup={(g) => go({ group: g === "repo" ? null : g, project: null }, true)}
              />
            ) : (
              <>
                <SessionView
                  key={scrollKey}
                  sections={sections}
                  searching={!!query.trim()}
                  labels={project ? null : labels}
                  onOpen={open}
                />
                <InstallCard />
                <div className="mt-6 border-t border-border pt-4">
                  <p className="mb-2 text-[15px] text-muted" aria-hidden="true">
                    {t("projects:range.label")}
                  </p>
                  <div className="[&>div]:h-11 [&_button]:text-[15px]">
                    <Segmented
                      label={t("projects:range.label")}
                      value={range}
                      onChange={(value) => go({ range: value === "3d" ? null : value }, true)}
                      options={RANGES.map((value) => ({
                        value,
                        label: t(`projects:range.${value}`),
                      }))}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {selected && (
        <PhoneSession
          tree={tree}
          id={selected}
          mode={mode}
          onMode={setMode}
          onBack={back}
          onSelect={open}
          onShowAll={range === "all" ? null : () => go({ range: "all" }, true)}
        />
      )}
    </StaleSince.Provider>
  );
}

function Chips({
  rows,
  selected,
  onSelect,
}: {
  rows: ProjectRow[];
  selected: string | null;
  onSelect: (key: string | null) => void;
}) {
  const { t } = useTranslation("phone");
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    const chip = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && chip) el.scrollLeft = chip.offsetLeft - (el.clientWidth - chip.offsetWidth) / 2;
  }, [selected]);
  const chip = (key: string | null, label: string, attention: number) => {
    const active = key === selected;
    return (
      <button
        key={key ?? ""}
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(active ? null : key)}
        className="flex h-11 shrink-0 items-center outline-none [&:focus-visible>span]:ring-2 [&:focus-visible>span]:ring-accent"
      >
        <span
          className={`flex h-9 max-w-[14rem] items-center gap-1.5 rounded-full px-3.5 text-[15px] ${
            active ? "bg-gray-100 font-medium text-surface-0" : "bg-surface-3 text-gray-200"
          }`}
        >
          <span className="truncate">{label}</span>
          {attention > 0 && (
            <span
              className={`font-semibold tabular-nums ${active ? "text-yellow-800" : "text-yellow-300"}`}
            >
              <span aria-hidden="true">{attention}</span>
              <span className="sr-only">
                {t("projects:summary.attention", { count: attention })}
              </span>
            </span>
          )}
        </span>
      </button>
    );
  };
  return (
    <div
      ref={strip}
      role="group"
      aria-label={t("projects:list.label")}
      className="no-scrollbar relative mx-auto flex max-w-2xl gap-2 overflow-x-auto px-4 pb-1.5"
    >
      {chip(null, t("projects:list.all"), 0)}
      {rows.map((r) =>
        chip(r.key, r.hint ? `${r.label} (${r.hint})` : r.label, r.counts.attention)
      )}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="pt-5">
      <span className="sr-only">{label}</span>
      {[72, 58, 80, 64, 76, 54].map((width) => (
        <div
          key={width}
          aria-hidden="true"
          className="flex h-[68px] animate-pulse flex-col justify-center gap-2.5 motion-reduce:animate-none"
        >
          <div className="h-4 rounded bg-surface-3" style={{ width: `${width}%` }} />
          <div className="h-3 rounded bg-surface-2" style={{ width: `${width - 22}%` }} />
        </div>
      ))}
    </div>
  );
}
