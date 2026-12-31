/**
 * @file shared.tsx
 * @description Small pieces shared by the Projects page: status icon, short times, PR popover,
 * child progress and the segmented control.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  Check,
  CircleAlert,
  CircleX,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
} from "lucide-react";
import { stateOf, type ProjectSession, type SessionState } from "../../lib/projectTree";

/**
 * When the page could not refresh for a while: the time of its data (epoch ms), otherwise null.
 * Nothing below may then look like it is running right now.
 */
export const StaleSince = createContext<number | null>(null);

/** Time of day, with the date in front when it was not today. */
export function clock(ms: number, language: string): string {
  const at = new Date(ms);
  const today = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(language, {
    ...(today ? {} : { day: "numeric", month: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Name of a state. "Running" gets the time it was last known to be true once the data is old. */
export function useStateLabel(): (state: SessionState | "error") => string {
  const { t, i18n } = useTranslation("projects");
  const since = useContext(StaleSince);
  return (state) =>
    state === "working" && since !== null
      ? t("phone:stale.working", { time: clock(since, i18n.language) })
      : t(`state.${state}`);
}

/** Each state has its own shape, so it reads without relying on color. */
export function StateGlyph({ state }: { state: SessionState | "error" }) {
  const since = useContext(StaleSince);
  if (state === "attention") return <CircleAlert className="h-3.5 w-3.5 text-yellow-400" />;
  if (state === "error") return <CircleX className="h-3.5 w-3.5 text-red-400" />;
  if (state === "done") return <Check className="h-3.5 w-3.5 text-muted" />;
  if (state === "idle") return <span className="h-2 w-2 rounded-full border border-muted" />;
  if (since !== null) return <span className="h-2 w-2 rounded-full bg-muted" />;
  return (
    <span className="h-2 w-2 animate-pulse-dot rounded-full bg-emerald-400 motion-reduce:animate-none" />
  );
}

export function StatusIcon({ session }: { session: ProjectSession }) {
  const state = stateOf(session);
  const shown = state === "done" && session.status === "error" ? "error" : state;
  const label = useStateLabel()(shown);
  return (
    <span className="flex h-5 w-4 shrink-0 items-center justify-center" title={label}>
      <span className="contents" aria-hidden="true">
        <StateGlyph state={shown} />
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function Ago({ ms, className = "" }: { ms: number; className?: string }) {
  const { t, i18n } = useTranslation("projects");
  const minutes = Math.floor((Date.now() - ms) / 60_000);
  let text = t("time.now");
  if (minutes >= 1440) text = t("time.d", { n: Math.floor(minutes / 1440) });
  else if (minutes >= 60) text = t("time.h", { n: Math.floor(minutes / 60) });
  else if (minutes >= 1) text = t("time.m", { n: minutes });
  return (
    <time
      dateTime={new Date(ms).toISOString()}
      title={new Date(ms).toLocaleString(i18n.language)}
      className={`shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted ${className}`}
    >
      {text}
    </time>
  );
}

/** `short` leaves the noun to the tooltip, for rows whose text needs the space. */
export function ChildProgress({
  done,
  total,
  short,
}: {
  done: number;
  total: number;
  short?: boolean;
}) {
  const { t } = useTranslation("projects");
  const label = t("tree.children", { done, total });
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap"
      title={short ? label : undefined}
    >
      <span className="h-1 w-6 overflow-hidden rounded-full bg-surface-5" aria-hidden="true">
        <span
          className="block h-full rounded-full bg-gray-400"
          style={{ width: `${total ? (done / total) * 100 : 0}%` }}
        />
      </span>
      {short ? (
        <>
          <span aria-hidden="true">
            {done}/{total}
          </span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        label
      )}
    </span>
  );
}

type Pr = ProjectSession["prs"][number];
const PR_STATES = ["open", "merged", "closed", "draft"] as const;

/** Only http(s) links: the data comes from files other tools wrote. */
export function safePrs(prs: Pr[]): Pr[] {
  return prs.filter((pr) => /^https?:\/\//i.test(pr.url));
}

export function prState(pr: Pr): (typeof PR_STATES)[number] | null {
  return PR_STATES.find((s) => s === pr.state?.toLowerCase()) ?? null;
}

export function PrIcon({ pr }: { pr: Pr }) {
  const state = prState(pr);
  const Icon =
    state === "merged" ? GitMerge : state === "closed" ? GitPullRequestClosed : GitPullRequest;
  const color =
    state === "open" ? "text-emerald-400" : state === "closed" ? "text-red-400" : "text-muted";
  return <Icon className={`h-3.5 w-3.5 shrink-0 ${color}`} aria-hidden="true" />;
}

const POPOVER_WIDTH = 272;

/** "6 PR" button opening the list of pull requests with their state. */
export function PrPopover({
  prs,
  tabIndex,
  className = "",
  children,
}: {
  prs: Pr[];
  tabIndex?: number;
  className?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<React.CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return;
    const at = button.current.getBoundingClientRect();
    const height = panel.current.offsetHeight;
    const below = at.bottom + 6;
    setPlace({
      width: POPOVER_WIDTH,
      left: Math.max(8, Math.min(at.left, window.innerWidth - POPOVER_WIDTH - 8)),
      top: below + height > window.innerHeight - 8 ? Math.max(8, at.top - height - 6) : below,
    });
    panel.current.querySelector("a")?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        tabIndex={tabIndex}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className={className}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={t("pr.list")}
            style={place}
            // React events bubble through portals: keep them away from the row underneath.
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key !== "Escape") return;
              e.preventDefault();
              setOpen(false);
              button.current?.focus();
            }}
            className="fixed z-50 max-h-72 overflow-y-auto rounded-lg border border-border-light bg-surface-3 p-1 shadow-lg shadow-black/50"
          >
            {prs.map((pr) => {
              const state = prState(pr);
              return (
                <a
                  key={pr.url}
                  href={pr.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-10 items-center gap-2 rounded-md px-2 text-xs text-gray-200 outline-none hover:bg-surface-5 focus-visible:bg-surface-5 lg:min-h-8"
                >
                  <PrIcon pr={pr} />
                  <span className="font-medium tabular-nums">#{pr.number}</span>
                  <span className="min-w-0 flex-1 truncate text-gray-400" title={pr.repo}>
                    {pr.repo.split("/").pop()}
                  </span>
                  <span className="shrink-0 text-gray-400">
                    {state ? t(`pr.${state}`) : pr.state}
                  </span>
                </a>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex h-10 shrink-0 rounded-lg bg-surface-2 lg:h-8 lg:p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`flex-auto whitespace-nowrap rounded-md px-2 text-xs font-medium outline-none xl:px-2.5 transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
            o.value === value ? "bg-surface-5 text-gray-100" : "text-muted hover:text-gray-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
