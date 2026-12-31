/**
 * @file Projects.tsx
 * @description Projects page: sessions grouped by urgency, as parent/child trees, next to the
 * selected session's live output. Selection, grouping, range and status filter live in the URL.
 * The one-column layout for phones is a component of its own.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  ListFilter,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  SESSION_STATES,
  buildForest,
  countStates,
  defaultSession,
  filterForest,
  flattenForest,
  groupForest,
  hasActiveBelow,
  pathTo,
  type ProjectGroup,
  type ProjectRange,
  type SessionState,
  type StatusFilter,
  type TreeNode,
  type TreeRow,
  type TreeSection,
} from "../lib/projectTree";
import {
  LIST_MIN,
  PROJECTS_MAX,
  PROJECTS_MIN,
  loadPaneChoice,
  paneWidths,
  savePaneChoice,
  type PaneChoice,
} from "../lib/paneSizes";
import { useCompact, useMediaQuery } from "../lib/phone";
import { EmptyState } from "../components/EmptyState";
import { LoadNotice } from "../components/phone/LoadNotice";
import { PhoneProjects } from "../components/phone/PhoneProjects";
import { ProjectList } from "../components/projects/ProjectList";
import { ResizeHandle } from "../components/projects/ResizeHandle";
import { SessionTree } from "../components/projects/SessionTree";
import { SessionPanel, type OutputMode } from "../components/projects/SessionPanel";
import { Segmented, StaleSince, StateGlyph, useStateLabel } from "../components/projects/shared";
import { useProjectTree } from "../components/projects/useProjectTree";
import { useListKeys } from "../components/projects/useListKeys";

const PAGE = 50;
/** Finished trees shown per day before "show more". */
const DONE_PAGE = 8;
const RANGES: ProjectRange[] = ["today", "3d", "7d", "all"];

/** Column widths for the space the page really has (the app sidebar can be open or closed). */
function usePanes() {
  const [total, setTotal] = useState(1152);
  const [choice, setChoice] = useState<PaneChoice>(loadPaneChoice);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!el || typeof ResizeObserver === "undefined") return;
    setTotal(el.clientWidth);
    observer.current = new ResizeObserver(() => setTotal(el.clientWidth));
    observer.current.observe(el);
  }, []);
  const choose = (change: PaneChoice) => {
    const next = { ...choice, ...change };
    setChoice(next);
    savePaneChoice(next);
  };
  return { ref, choose, ...paneWidths(total, choice) };
}

export function Projects() {
  return useCompact() ? <PhoneProjects /> : <WideProjects />;
}

function WideProjects() {
  const { t, i18n } = useTranslation("projects");
  const [params, setParams] = useSearchParams();
  const group: ProjectGroup = params.get("group") === "folder" ? "folder" : "repo";
  const rawRange = params.get("range") as ProjectRange;
  const range = RANGES.includes(rawRange) ? rawRange : "3d";
  const project = params.get("project");
  const selected = params.get("session");
  const narrow = useMediaQuery("(max-width: 1023px)");
  const stateLabel = useStateLabel();
  const tree = useProjectTree(group, range);
  const { data, error, retry } = tree;
  const panes = usePanes();
  const foldProjects = narrow || !panes.projects;
  const rawStatus = params.get("status") as SessionState;
  const status: StatusFilter = SESSION_STATES.includes(rawStatus) ? rawStatus : "all";

  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<OutputMode>("answers");
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  /** Sections the user opened or closed, and how many trees each one shows. */
  const [openSections, setOpenSections] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  // Trees that ever had something running stay open when it finishes, so rows don't vanish.
  const autoOpen = useRef(new Set<string>());

  const update = useCallback(
    (changes: Record<string, string | null>, replace = true) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace }
      );
    },
    [setParams]
  );
  const select = useCallback((id: string) => update({ session: id }, false), [update]);

  useEffect(() => setLimits(new Map()), [group, range, project, query, status]);

  const inProject = useMemo(() => {
    const sessions = data?.sessions ?? [];
    return project ? sessions.filter((s) => s.projectKey === project) : sessions;
  }, [data, project]);
  const forest = useMemo(() => buildForest(inProject), [inProject]);
  const counts = useMemo(() => countStates(inProject), [inProject]);

  const filtering = !!query.trim() || status !== "all";
  const filtered = useMemo(() => filterForest(forest, query, status), [forest, query, status]);

  // Open the most urgent session when the URL names none. On a narrow screen a selection covers
  // the list, so there the choice stays with the user.
  const suggested = !selected && !narrow ? defaultSession(forest) : null;
  useEffect(() => {
    if (suggested) update({ session: suggested });
  }, [suggested, update]);

  // A session opened from a link or the panel has to be visible in the tree.
  const loaded = !!data;
  useEffect(() => {
    if (!selected || !data) return;
    const ancestors = pathTo(data.sessions, selected).slice(0, -1);
    if (ancestors.length) {
      setOverrides((prev) => {
        const next = new Map(prev);
        ancestors.forEach((a) => next.set(a.id, true));
        return next;
      });
    }
  }, [selected, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedRoot = selected && data ? pathTo(data.sessions, selected)[0]?.id : undefined;
  const isExpanded = (node: TreeNode) => {
    if (hasActiveBelow(node)) autoOpen.current.add(node.session.id);
    if (filtering) return true;
    return overrides.get(node.session.id) ?? autoOpen.current.has(node.session.id);
  };
  const today = new Date().setHours(0, 0, 0, 0);
  const yesterday = new Date(today - 1).setHours(0, 0, 0, 0);
  const sections = groupForest(filtered, status).map((section) => {
    const at = section.nodes.findIndex((n) => n.session.id === selectedRoot);
    const page = section.state === "done" && !filtering ? DONE_PAGE : PAGE;
    // Older days start closed, unless they hold what the user is looking at or for.
    const recent = section.day === null || section.day >= yesterday;
    const open = openSections.get(section.key) ?? (recent || filtering || at >= 0);
    const shown = Math.max(limits.get(section.key) ?? page, at + 1);
    return {
      ...section,
      open,
      shown,
      rows: open ? flattenForest(section.nodes.slice(0, shown), isExpanded) : [],
    };
  });
  const dayLabel = (day: number) =>
    day === today
      ? t("section.today")
      : day === yesterday
        ? t("section.yesterday")
        : new Date(day).toLocaleDateString(i18n.language, {
            weekday: "short",
            day: "numeric",
            month: "numeric",
          });
  const filterBy = (value: StatusFilter) => update({ status: value === "all" ? null : value });
  const projectLabels = useMemo(() => new Map(data?.projects.map((p) => [p.key, p.label])), [data]);
  const projectLabel = (key: string) => projectLabels.get(key);
  const current = data?.sessions.find((s) => s.id === selected);

  const toggle = (id: string, expanded: boolean) =>
    setOverrides((prev) => new Map(prev).set(id, expanded));

  const search = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const visible = sections.flatMap((section) => section.rows.map((row) => row.node.session.id));
  useListKeys({
    onMove: (step) => {
      const at = selected ? visible.indexOf(selected) : -1;
      const next = at < 0 ? visible[0] : visible[at + step];
      if (!next) return;
      // Replaces the entry: Back should not replay every step.
      update({ session: next });
      const row = [
        ...(page.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []),
      ].find((el) => el.dataset.session === next);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView?.({ block: "nearest" });
    },
    onSearch: () => search.current?.focus(),
    onClear: () => {
      if (!filtering) return false;
      setQuery("");
      filterBy("all");
      return true;
    },
  });

  const close = useCallback(() => {
    update({ session: null });
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[role="treeitem"][tabindex="0"]`)?.focus()
    );
  }, [update]);

  const overlay = narrow && !!selected && !!data;
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [overlay, close]);

  const panel =
    selected && data ? (
      current ? (
        <SessionPanel
          sessions={data.sessions}
          id={selected}
          projectLabel={projectLabel(current.projectKey)}
          mode={mode}
          onMode={setMode}
          onSelect={select}
        />
      ) : (
        <div className="space-y-3 p-6 text-center text-[13px] text-muted">
          <p>{t("panel.missing")}</p>
          {range !== "all" && (
            <button type="button" className="btn-ghost" onClick={() => update({ range: "all" })}>
              {t("panel.showAll")}
            </button>
          )}
        </div>
      )
    ) : (
      <p className="p-6 text-center text-[13px] text-muted">{t("panel.empty")}</p>
    );

  const renderSection = (
    section: TreeSection & { open: boolean; shown: number; rows: TreeRow[] }
  ) => {
    const name = stateLabel(section.state);
    const day = section.day === null ? "" : dayLabel(section.day);
    const label = [name, day].filter(Boolean).join(" · ");
    const active = status === section.state;
    const only = t("section.only", { name });
    return (
      <section key={section.key} className="pb-2">
        <h2 className="group/head sticky top-0 z-10 flex h-10 items-center bg-surface-0 lg:h-8">
          <button
            type="button"
            aria-expanded={section.open}
            aria-label={`${label} (${section.nodes.length})`}
            onClick={() => setOpenSections((prev) => new Map(prev).set(section.key, !section.open))}
            className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <ChevronRight
              aria-hidden="true"
              className={`h-3.5 w-4 shrink-0 text-muted transition-transform motion-reduce:transition-none ${
                section.open ? "rotate-90" : ""
              }`}
            />
            <span
              className={`truncate font-semibold ${
                section.state === "attention"
                  ? "text-yellow-300"
                  : section.state === "done"
                    ? "text-gray-400"
                    : "text-gray-200"
              }`}
            >
              {name}
            </span>
            {day && <span className="shrink-0 text-muted">{day}</span>}
            <span className="shrink-0 tabular-nums text-muted">{section.nodes.length}</span>
          </button>
          <button
            type="button"
            aria-pressed={active}
            aria-label={only}
            title={only}
            onClick={() => filterBy(active ? "all" : section.state)}
            className={`flex h-full w-10 shrink-0 items-center justify-center rounded-md outline-none transition-opacity hover:text-gray-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent lg:w-8 ${
              active
                ? "text-accent-hover"
                : "text-muted lg:opacity-0 lg:group-hover/head:opacity-100"
            }`}
          >
            <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </h2>
        {section.open && (
          <SessionTree
            label={label}
            rows={section.rows}
            selectedId={selected}
            onSelect={select}
            onToggle={toggle}
            narrow={narrow}
            projectLabel={projectLabel}
          />
        )}
        {section.open && section.nodes.length > section.shown && (
          <button
            type="button"
            className="ml-8 h-10 rounded-md px-2 text-xs text-muted outline-none hover:text-gray-100 focus-visible:ring-2 focus-visible:ring-accent lg:h-8"
            onClick={() =>
              setLimits((prev) => new Map(prev).set(section.key, section.shown + PAGE))
            }
          >
            {t("section.more", { count: section.nodes.length - section.shown })}
          </button>
        )}
      </section>
    );
  };

  const projectList = data && (
    <ProjectList
      projects={data.projects}
      sessions={data.sessions}
      selected={project}
      onSelect={(key) => update({ project: key })}
      compact={foldProjects}
    />
  );

  return (
    <StaleSince.Provider value={tree.stale && data ? tree.updatedAt : null}>
      <div
        ref={page}
        className="flex min-w-0 animate-fade-in flex-col motion-reduce:animate-none lg:h-[calc(100vh-3rem)] lg:min-h-[32rem]"
      >
        <header className="flex flex-wrap items-center gap-x-2 gap-y-2 pb-3 xl:gap-x-4">
          <h1 className="mr-auto text-base font-semibold text-gray-100 sm:mr-0">{t("title")}</h1>
          {data && (
            <div
              role="group"
              aria-label={t("summary.label")}
              className="order-1 -mx-2 flex w-[calc(100%+1rem)] min-w-0 flex-wrap items-center text-[13px] tabular-nums sm:order-none sm:mx-0 sm:w-auto"
            >
              {(["attention", "working", "all"] as const).map((value) => {
                const count = value === "all" ? counts.total : counts[value];
                const active = status === value;
                const strong =
                  value === "attention"
                    ? "text-yellow-300"
                    : value === "working"
                      ? tree.stale
                        ? "text-gray-300"
                        : "text-emerald-300"
                      : "text-gray-300";
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => filterBy(active ? "all" : value)}
                    className={`flex h-10 items-center gap-1.5 whitespace-nowrap rounded-md px-2 outline-none transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-accent lg:h-8 ${
                      active && value !== "all" ? "bg-surface-4" : ""
                    } ${count ? strong : "text-muted"}`}
                  >
                    {value !== "all" && count > 0 && (
                      <span className="flex w-3.5 justify-center" aria-hidden="true">
                        <StateGlyph state={value} />
                      </span>
                    )}
                    {t(`summary.${value}`, { count })}
                  </button>
                );
              })}
            </div>
          )}
          {/* On a phone the grouping sits beside the title and the range gets its own row. */}
          <div className="contents sm:ml-auto sm:flex sm:flex-wrap sm:gap-2">
            <div className="order-1 sm:order-none">
              <Segmented
                label={t("range.label")}
                value={range}
                onChange={(value) => update({ range: value === "3d" ? null : value })}
                options={RANGES.map((value) => ({ value, label: t(`range.${value}`) }))}
              />
            </div>
            <Segmented
              label={t("group.label")}
              value={group}
              onChange={(value) =>
                update({ group: value === "repo" ? null : value, project: null })
              }
              options={[
                { value: "repo", label: t("group.repo") },
                { value: "folder", label: t("group.folder") },
              ]}
            />
          </div>
        </header>

        <LoadNotice tree={tree} className="mb-3 rounded-lg px-3 py-1.5 text-[13px]" />
        {data && !data.relationsAvailable && (
          <p className="mb-3 text-xs text-muted">{t("relationsUnavailable")}</p>
        )}

        {!data ? (
          error ? (
            <EmptyState
              icon={AlertTriangle}
              title={t("error.title")}
              description={error}
              action={
                <button type="button" className="btn-primary" onClick={retry}>
                  <RefreshCw className="h-4 w-4" />
                  {t("error.retry")}
                </button>
              }
            />
          ) : (
            <Loading label={t("loading")} />
          )
        ) : (
          <div ref={panes.ref} className="flex min-h-0 min-w-0 flex-1 border-t border-border/70">
            {!foldProjects && (
              <>
                <aside
                  className="shrink-0 overflow-y-auto pr-1 pt-2"
                  style={{ width: panes.projects }}
                >
                  {projectList}
                </aside>
                <ResizeHandle
                  label={t("resize.projects")}
                  value={panes.projects}
                  min={PROJECTS_MIN}
                  max={PROJECTS_MAX}
                  onChange={(projects) => panes.choose({ projects })}
                  onReset={() => panes.choose({ projects: undefined })}
                />
              </>
            )}

            <div
              className={`flex min-h-0 min-w-0 flex-col ${narrow ? "flex-1" : "shrink-0"}`}
              style={narrow ? undefined : { width: panes.list }}
            >
              <div className="space-y-2 px-1 pb-1 pt-2">
                {foldProjects && projectList}
                <label className="relative block">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                  />
                  <input
                    ref={search}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Escape") return;
                      e.preventDefault();
                      if (query) setQuery("");
                      else e.currentTarget.blur();
                    }}
                    placeholder={t("filter.search")}
                    aria-label={t("filter.search")}
                    className="h-10 w-full rounded-lg bg-surface-2 pl-8 pr-2.5 text-[13px] text-gray-100 outline-none transition-colors placeholder:text-muted hover:bg-surface-3 focus:ring-1 focus:ring-accent lg:h-8"
                  />
                </label>
              </div>
              <div
                className="min-h-0 flex-1 px-1 lg:overflow-y-auto"
                data-testid="tree-scroll"
                data-tree-scope
              >
                {sections.length ? (
                  sections.map(renderSection)
                ) : (
                  <div className="px-3 py-12 text-center text-[13px] text-muted">
                    <p className="font-medium text-gray-200">{t("empty.title")}</p>
                    <p className="mt-1 text-pretty">
                      {t(forest.length ? "empty.filtered" : "empty.description")}
                    </p>
                  </div>
                )}
              </div>
              {!narrow && (
                <p className="flex h-8 shrink-0 items-center gap-3 overflow-hidden whitespace-nowrap border-t border-border/70 px-3 text-[11px] text-muted">
                  {(
                    [
                      [["J", "K"], "keys.move"],
                      [["/"], "keys.search"],
                      [["Esc"], "keys.clear"],
                    ] as const
                  ).map(([keys, label]) => (
                    <span key={label} className="flex items-center gap-1">
                      {keys.map((key) => (
                        <kbd
                          key={key}
                          className="rounded border border-border-light px-1 font-sans leading-4 text-gray-300"
                        >
                          {key}
                        </kbd>
                      ))}
                      {t(`phone:${label}`)}
                    </span>
                  ))}
                </p>
              )}
            </div>

            {!narrow && (
              <>
                <ResizeHandle
                  label={t("resize.list")}
                  value={panes.list}
                  min={LIST_MIN}
                  max={panes.listMax}
                  onChange={(list) => panes.choose({ list })}
                  onReset={() => panes.choose({ list: undefined })}
                />
                <section
                  aria-label={t("panel.label")}
                  className="min-h-0 min-w-0 flex-1 bg-surface-1"
                >
                  {panel}
                </section>
              </>
            )}
          </div>
        )}

        {overlay && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("panel.label")}
            className="fixed inset-0 z-40 flex flex-col bg-surface-1"
          >
            <button
              type="button"
              autoFocus
              onClick={close}
              className="btn-ghost m-1 h-10 shrink-0 self-start"
            >
              <ArrowLeft className="h-4 w-4" />
              {t("panel.back")}
            </button>
            <div className="min-h-0 flex-1">{panel}</div>
          </div>
        )}
      </div>
    </StaleSince.Provider>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="border-t border-border/70 pt-3 lg:max-w-md">
      <span className="sr-only">{label}</span>
      {[70, 55, 80, 62, 74].map((width) => (
        <div
          key={width}
          aria-hidden="true"
          className="flex h-[52px] animate-pulse flex-col justify-center gap-2 pl-8 motion-reduce:animate-none"
        >
          <div className="h-3 rounded bg-surface-3" style={{ width: `${width}%` }} />
          <div className="h-2.5 rounded bg-surface-2" style={{ width: `${width - 20}%` }} />
        </div>
      ))}
    </div>
  );
}
