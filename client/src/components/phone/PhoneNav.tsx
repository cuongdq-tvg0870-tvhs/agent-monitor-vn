/**
 * @file PhoneNav.tsx
 * @description Bar at the bottom of the one-column layout: Sessions, Projects, More.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { Link, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { Ellipsis, FolderTree, ListTodo } from "lucide-react";
import "./phone.css";

export type PhoneView = "sessions" | "projects" | "more";

const ITEMS = [
  { view: "sessions", icon: ListTodo },
  { view: "projects", icon: FolderTree },
  { view: "more", icon: Ellipsis },
] as const;

export function phoneView(params: URLSearchParams): PhoneView {
  const view = params.get("view");
  return view === "projects" || view === "more" ? view : "sessions";
}

export function PhoneNav() {
  const { t } = useTranslation("phone");
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  // Every page that is not the session list lives behind "More".
  const current = pathname.startsWith("/projects") ? phoneView(params) : "more";

  const target = (view: PhoneView) => {
    const next = new URLSearchParams();
    for (const key of ["project", "range", "group"]) {
      const value = params.get(key);
      if (value) next.set(key, value);
    }
    if (view !== "sessions") next.set("view", view);
    return { pathname: "/projects", search: next.toString() };
  };

  return (
    <nav
      aria-label={t("nav.label")}
      className="phone-ui fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface-1 pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex h-14 max-w-2xl">
        {ITEMS.map(({ view, icon: Icon }) => {
          const active = view === current;
          return (
            <li key={view} className="flex-1">
              <Link
                to={target(view)}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  // Tapping the tab you are on goes back to the top, as in other phone apps.
                  if (active) document.querySelector("[data-phone-scroll]")?.scrollTo?.({ top: 0 });
                }}
                className={`flex h-full flex-col items-center justify-center gap-0.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                  active ? "text-gray-50" : "text-muted active:text-gray-200"
                }`}
              >
                <Icon
                  className={`h-[22px] w-[22px] ${active ? "text-accent-hover" : ""}`}
                  strokeWidth={active ? 2.25 : 1.75}
                  aria-hidden="true"
                />
                {t(`nav.${view}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
