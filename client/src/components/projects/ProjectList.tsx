/**
 * @file ProjectList.tsx
 * @description Project column of the Projects page (a dropdown when there is no room for it).
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "../Select";
import {
  countStates,
  projectRows,
  type ProjectSession,
  type ProjectSummary,
} from "../../lib/projectTree";

interface Props {
  projects: ProjectSummary[];
  sessions: ProjectSession[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  compact: boolean;
}

export function ProjectList({ projects, sessions, selected, onSelect, compact }: Props) {
  const { t } = useTranslation("projects");
  const rows = useMemo(
    () => [
      {
        key: null as string | null,
        label: t("list.all"),
        path: null as string | null,
        hint: "",
        counts: countStates(sessions),
      },
      ...projectRows(projects, sessions),
    ],
    [projects, sessions, t]
  );

  if (compact) {
    return (
      <div className="min-w-0 [&>div>button]:h-10 [&>div>button]:text-xs lg:[&>div>button]:h-8 [&_[role=option]]:min-h-10">
        <Select
          value={selected ?? ""}
          onChange={(key) => onSelect(key || null)}
          options={rows.map((r) => ({
            value: r.key ?? "",
            label: r.key === null ? t("list.allProjects") : r.label,
            hint: [r.hint, t("list.counts", r.counts)].filter(Boolean).join(" · "),
          }))}
        />
      </div>
    );
  }

  return (
    <ul aria-label={t("list.label")} className="space-y-px">
      {rows.map(({ key, label, path, hint, counts }) => {
        const active = key === selected;
        const summary = t("list.counts", counts);
        const open = counts.total > counts.done;
        return (
          <li key={key ?? ""}>
            <button
              type="button"
              aria-current={active ? "true" : undefined}
              onClick={() => onSelect(key)}
              title={[path, summary].filter(Boolean).join("\n")}
              className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                active
                  ? "bg-surface-4 font-medium text-gray-100"
                  : `hover:bg-surface-2 hover:text-gray-100 ${open ? "text-gray-200" : "text-muted"}`
              }`}
            >
              <span className="min-w-0 flex-1 truncate">
                {label}
                {hint && <span className="ml-1.5 text-[11px] font-normal text-muted">{hint}</span>}
              </span>
              <span
                className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums"
                aria-hidden="true"
              >
                {counts.attention > 0 && (
                  <span className="flex items-center gap-1 text-yellow-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-yellow-400" />
                    {counts.attention}
                  </span>
                )}
                {counts.working > 0 && (
                  <span className="flex items-center gap-1 text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {counts.working}
                  </span>
                )}
                <span className="min-w-4 text-right font-normal text-muted">{counts.total}</span>
              </span>
              <span className="sr-only">{summary}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
