/**
 * @file SessionTree.tsx
 * @description One group of the session list as an ARIA tree with roving focus. Arrow keys carry on
 * into the next group's tree (every tree inside the same `data-tree-scope`).
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ChevronRight, GitFork } from "lucide-react";
import { displayTitle, stateOf, type TreeRow } from "../../lib/projectTree";
import { ChatLink } from "../phone/ChatLink";
import { Ago, ChildProgress, PrPopover, StatusIcon, safePrs } from "./shared";

const INDENT = 28;
/** Connectors hang from the centre of the parent's status icon. */
const lineX = (depth: number) => depth * INDENT + 32;

interface Props {
  label: string;
  rows: TreeRow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggle: (id: string, expanded: boolean) => void;
  /** Touch layout: the PR count is plain text, the list itself is in the session panel. */
  narrow: boolean;
  projectLabel: (key: string) => string | undefined;
}

export function SessionTree(props: Props) {
  const { label, rows, selectedId, onSelect, onToggle, narrow, projectLabel } = props;
  const { t } = useTranslation("projects");
  const [focusId, setFocusId] = useState<string | null>(null);
  const has = (id: string | null) => rows.some((r) => r.node.session.id === id);
  const tabId = has(focusId) ? focusId : has(selectedId) ? selectedId : rows[0]?.node.session.id;

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>, row: TreeRow) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const id = row.node.session.id;
    const scope = e.currentTarget.closest("[data-tree-scope]") ?? e.currentTarget.parentElement!;
    const items = [...scope.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const at = items.indexOf(e.currentTarget);
    if (e.key === "ArrowDown") items[at + 1]?.focus();
    else if (e.key === "ArrowUp") items[at - 1]?.focus();
    else if (e.key === "Home") items[0]?.focus();
    else if (e.key === "End") items[items.length - 1]?.focus();
    else if (e.key === "ArrowRight") {
      if (row.node.children.length && !row.expanded) onToggle(id, true);
      else if (row.expanded) items[at + 1]?.focus();
    } else if (e.key === "ArrowLeft") {
      if (row.expanded) onToggle(id, false);
      else items.find((el) => el.dataset.session === row.parentId)?.focus();
    } else if (e.key === "Enter" || e.key === " ") onSelect(id);
    else return;
    e.preventDefault();
  };

  return (
    <div role="tree" aria-label={label}>
      {rows.map((row) => {
        const { node, depth } = row;
        const s = node.session;
        const selected = s.id === selectedId;
        const state = stateOf(s);
        const parentFolder = rows.find((r) => r.node.session.id === row.parentId)?.node.session
          .folderLabel;
        const prs = safePrs(s.prs);
        const prText = t("pr.count", { count: prs.length });
        const detail =
          s.needsAction || (state === "working" && s.currentTool) || s.recap?.trim() || "";
        // Most telling first: whatever does not fit on the line is cut from the end.
        const meta = [
          node.below.total > 0 && (
            <ChildProgress
              key="children"
              done={node.below.done}
              total={node.below.total}
              short={!!s.needsAction}
            />
          ),
          s.todo && s.todo.total > 0 && <span key="todo">{t("tree.todo", s.todo)}</span>,
          prs.length > 0 &&
            (narrow ? (
              <span key="prs">{prText}</span>
            ) : (
              <PrPopover
                key="prs"
                prs={prs}
                tabIndex={s.id === tabId ? 0 : -1}
                className="outline-none hover:text-gray-100 hover:underline focus-visible:text-gray-100 focus-visible:underline"
              >
                {prText}
              </PrPopover>
            )),
          s.subagents.total > 0 && (
            <span key="agents">{t("tree.agents", { count: s.subagents.total })}</span>
          ),
          depth > 0 && s.folderLabel !== parentFolder && (
            <span key="folder" className="max-w-[8rem] truncate">
              {s.folderLabel}
            </span>
          ),
        ].filter(Boolean);
        // A question is what the reader came for: it gets the line, with one fact beside it.
        if (s.needsAction) meta.splice(1);
        return (
          <div
            key={s.id}
            role="treeitem"
            aria-level={depth + 1}
            aria-posinset={row.position}
            aria-setsize={row.siblings}
            aria-expanded={node.children.length ? row.expanded : undefined}
            aria-selected={selected}
            data-session={s.id}
            tabIndex={s.id === tabId ? 0 : -1}
            onFocus={() => setFocusId(s.id)}
            onClick={() => onSelect(s.id)}
            onKeyDown={(e) => onKeyDown(e, row)}
            style={{ paddingLeft: depth * INDENT + 8 }}
            className={`relative flex min-h-[52px] scroll-mt-9 cursor-pointer rounded-md py-[7px] pr-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
              selected
                ? "bg-surface-4"
                : s.needsAction
                  ? "bg-yellow-400/[0.08] hover:bg-yellow-400/[0.12]"
                  : "hover:bg-surface-2"
            }`}
          >
            {selected && (
              <span
                aria-hidden="true"
                className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent"
              />
            )}
            {row.guides.map((more, i) => more && <Line key={i} depth={i} className="inset-y-0" />)}
            {depth > 0 && !row.isLast && <Line depth={depth - 1} className="inset-y-0" />}
            {depth > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-0 h-[18px] rounded-bl border-b border-l border-border-light ${
                  node.children.length ? "w-1" : "w-3.5"
                }`}
                style={{ left: lineX(depth - 1) }}
              />
            )}
            {row.expanded && <Line depth={depth} className="bottom-0 top-[29px]" />}
            <span className="flex h-5 w-4 shrink-0 items-center justify-center">
              {node.children.length > 0 && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={row.expanded ? t("tree.collapse") : t("tree.expand")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(s.id, !row.expanded);
                  }}
                  className="relative z-[1] rounded text-muted before:absolute before:-inset-[13px] before:content-[''] hover:text-gray-100 lg:before:-inset-[5px]"
                >
                  <ChevronRight
                    className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${
                      row.expanded ? "rotate-90" : ""
                    }`}
                  />
                </button>
              )}
            </span>
            <StatusIcon session={s} />
            <div className="ml-2 min-w-0 flex-1 self-center">
              <div className="flex h-5 items-center gap-1.5">
                <span
                  className={`min-w-0 truncate text-[13px] font-medium ${
                    !s.inRange
                      ? "text-muted"
                      : selected || state !== "done"
                        ? "text-gray-100"
                        : "text-gray-300"
                  }`}
                  title={s.title}
                >
                  {displayTitle(s)}
                </span>
                {s.relation === "forked" && (
                  <span title={t("tree.forked")} className="shrink-0 text-muted">
                    <GitFork className="h-3 w-3" aria-hidden="true" />
                    <span className="sr-only">{t("tree.forked")}</span>
                  </span>
                )}
                {s.archived && (
                  <span title={t("tree.archived")} className="shrink-0 text-muted">
                    <Archive className="h-3 w-3" aria-hidden="true" />
                    <span className="sr-only">{t("tree.archived")}</span>
                  </span>
                )}
                <Ago ms={s.lastActivityAt} className="ml-auto pl-2" />
                {s.needsAction && (
                  <span className="-my-1 -mr-1.5 flex">
                    <ChatLink session={s} look="icon" tabIndex={s.id === tabId ? 0 : -1} />
                  </span>
                )}
              </div>
              <div className="mt-px flex min-h-4 items-start gap-3 text-xs leading-4 text-muted">
                <span
                  className={`min-w-0 flex-1 ${s.needsAction ? "line-clamp-2 text-yellow-200" : "truncate"}`}
                  title={detail || undefined}
                >
                  {detail || projectLabel(s.projectKey) || s.folderLabel}
                </span>
                {meta.length > 0 && (
                  <span className="flex h-4 max-w-[60%] shrink-0 flex-wrap justify-end gap-x-2.5 overflow-hidden text-[11px] tabular-nums">
                    {meta}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Line({ depth, className }: { depth: number; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute w-px bg-border-light ${className}`}
      style={{ left: lineX(depth) }}
    />
  );
}
