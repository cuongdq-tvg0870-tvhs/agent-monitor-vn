/**
 * @file PhoneMore.tsx
 * @description The "More" screen. On the phone port: this device and how to disconnect it. In a
 * narrow window on the machine itself: the way to the other pages.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Activity,
  BarChart3,
  Boxes,
  ChevronDown,
  ChevronRight,
  Columns3,
  FolderOpen,
  LayoutDashboard,
  Play,
  Settings,
  Workflow,
} from "lucide-react";
import { api, type PhoneDevice } from "../../lib/api";
import { isPhoneMode } from "../../lib/phone";
import { clock } from "../projects/shared";
import { InstallCard } from "./InstallCard";
import { OpenOnPhone } from "./PhoneDialog";

const PAGES = [
  { to: "/", icon: LayoutDashboard, key: "dashboard" },
  { to: "/sessions", icon: FolderOpen, key: "sessions" },
  { to: "/kanban", icon: Columns3, key: "agentBoard" },
  { to: "/activity", icon: Activity, key: "activityFeed" },
  { to: "/analytics", icon: BarChart3, key: "analytics" },
  { to: "/workflows", icon: Workflow, key: "workflows" },
  { to: "/cc-config", icon: Boxes, key: "ccConfig" },
  { to: "/run", icon: Play, key: "run" },
  { to: "/settings", icon: Settings, key: "settings" },
] as const;

/** Each language in its own words, so it can be found from any other. */
const LANGUAGES = [
  ["vi", "Tiếng Việt"],
  ["en", "English"],
  ["es", "Español"],
  ["ko", "한국어"],
  ["zh", "中文"],
] as const;

export function PhoneMore({ lost, updatedAt }: { lost: boolean; updatedAt: number }) {
  const { t, i18n } = useTranslation("phone");
  const phone = isPhoneMode();
  const time = updatedAt ? clock(updatedAt, i18n.language) : "";
  const state = lost ? "lost" : updatedAt ? "live" : "connecting";
  return (
    <div className="space-y-7 pt-3">
      {!phone && (
        <nav aria-label={t("more.pages")}>
          <ul className="-mx-4 divide-y divide-border/70">
            {PAGES.map(({ to, icon: Icon, key }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="flex h-14 items-center gap-3.5 px-4 text-base text-gray-100 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent active:bg-surface-2"
                >
                  <Icon className="h-5 w-5 text-muted" aria-hidden="true" />
                  <span className="flex-1">{t(`nav:${key}`)}</span>
                  <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <section aria-labelledby="more-connection">
        <h2 id="more-connection" className="mb-1 text-[15px] font-semibold text-gray-200">
          {t("more.connection")}
        </h2>
        <p role="status" className="flex min-h-11 items-center gap-2.5 text-base text-gray-100">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              { connecting: "border border-muted", lost: "bg-red-400", live: "bg-emerald-400" }[
                state
              ]
            }`}
          />
          {state === "connecting"
            ? t("more.connecting")
            : state === "live"
              ? t("more.connected", { time })
              : time
                ? t("stale.offline", { time })
                : t("offline.title")}
        </p>
        {phone && <ThisDevice />}
      </section>

      <InstallCard keep />

      <section>
        <h2 id="more-language" className="mb-2 text-[15px] font-semibold text-gray-200">
          {t("nav:language")}
        </h2>
        <span className="relative block">
          <select
            aria-labelledby="more-language"
            value={i18n.resolvedLanguage}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
            className="h-12 w-full appearance-none rounded-xl bg-surface-3 px-4 text-base text-gray-50 outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {LANGUAGES.map(([code, name]) => (
              <option key={code} value={code} lang={code}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
        </span>
      </section>

      {!phone && <OpenOnPhone look="row" />}
    </div>
  );
}

function ThisDevice() {
  const { t, i18n } = useTranslation("phone");
  const [device, setDevice] = useState<PhoneDevice | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api.phone.me().then(
      (result) => setDevice(result.device),
      () => setFailed(true)
    );
  }, []);
  useEffect(load, [load]);

  const unpair = async () => {
    setBusy(true);
    setError(false);
    try {
      await api.phone.unpair();
      window.location.reload();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const facts: [string, string][] = device
    ? [
        [t("device.name"), device.name],
        [
          t("device.expires"),
          new Date(device.expiresAt).toLocaleDateString(i18n.language, {
            day: "numeric",
            month: "numeric",
            year: "numeric",
          }),
        ],
      ]
    : [];
  return (
    <>
      {facts.length > 0 && (
        <dl className="divide-y divide-border/70 border-t border-border/70">
          {facts.map(([name, value]) => (
            <div key={name} className="flex min-h-12 items-center justify-between gap-4 text-base">
              <dt className="shrink-0 text-muted">{name}</dt>
              <dd className="min-w-0 break-words text-right text-gray-100">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {failed && (
        <p className="flex items-center gap-3 text-[15px] text-muted">
          <span className="flex-1">{t("device.failed")}</span>
          <button type="button" onClick={load} className="h-11 shrink-0 font-medium text-gray-100">
            {t("stale.retry")}
          </button>
        </p>
      )}
      {!asking ? (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="mt-3 h-12 w-full rounded-xl bg-surface-3 text-base font-medium text-red-300 outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-surface-4"
        >
          {t("device.unpair")}
        </button>
      ) : (
        <div
          role="group"
          aria-labelledby="unpair-question"
          className="mt-3 rounded-xl bg-surface-3 p-4"
        >
          <p id="unpair-question" className="text-pretty text-base text-gray-100">
            {t("device.confirm")}
          </p>
          {error && (
            <p role="alert" className="mt-2 text-[15px] text-red-300">
              {t("device.unpairFailed")}
            </p>
          )}
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              autoFocus
              onClick={() => setAsking(false)}
              className="h-12 flex-1 rounded-xl bg-surface-5 text-base font-medium text-gray-50 outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {t("device.keep")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void unpair()}
              className="h-12 flex-1 rounded-xl bg-red-600 text-base font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
            >
              {t("device.disconnect")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
