/**
 * @file PhoneDialog.tsx
 * @description "Open on phone": the button, and the dialog that pairs a phone with this machine by
 * QR code or typed code, and lists the paired ones.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check, ChevronRight, Smartphone, X } from "lucide-react";
import { api, type PhoneCode, type PhoneDevice, type PhoneStatus } from "../../lib/api";
import { QrCode } from "./QrCode";

/** How often the open dialog looks whether the phone has been paired. */
const POLL_MS = 3_000;

export function OpenOnPhone({ look }: { look: "sidebar" | "rail" | "row" }) {
  const { t } = useTranslation("phone");
  const [open, setOpen] = useState(false);
  const label = t("pair.open");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={look === "rail" ? label : undefined}
        aria-label={look === "rail" ? label : undefined}
        className={
          look === "row"
            ? "flex h-12 w-full items-center gap-3 rounded-xl bg-surface-3 px-4 text-base text-gray-100 active:bg-surface-4"
            : `flex h-10 w-full items-center rounded-lg text-sm font-medium text-gray-400 outline-none transition-colors hover:bg-surface-3 hover:text-gray-200 focus-visible:ring-2 focus-visible:ring-accent ${
                look === "rail" ? "justify-center" : "gap-3 px-3"
              }`
        }
      >
        <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
        {look !== "rail" && <span className="flex-1 text-left">{label}</span>}
        {look === "row" && <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />}
      </button>
      {open && createPortal(<PhoneDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

export function PhoneDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("phone");
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [paired, setPaired] = useState<PhoneDevice | null>(null);
  const known = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.phone.status();
      const fresh = known.current && next.devices.find((d) => !known.current!.has(d.id));
      known.current = new Set(next.devices.map((d) => d.id));
      if (fresh) setPaired(fresh);
      setStatus(next);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => before?.focus?.();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const stops = panel.current!.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]");
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel.current)) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  return (
    <div
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-full w-full max-w-[640px] flex-col rounded-xl border border-border bg-surface-1 shadow-xl shadow-black/50 outline-none"
      >
        <header className="flex shrink-0 items-center gap-3 pl-6 pr-3 pt-3">
          <h2 id={titleId} className="flex-1 text-base font-semibold text-gray-50">
            {t("pair.open")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("pair.close")}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-muted outline-none hover:bg-surface-3 hover:text-gray-100 focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-6 pb-6 pt-2 text-sm leading-relaxed text-gray-300">
          {failed && (
            <div role="alert" className={status ? "mb-4 text-red-300" : ""}>
              <p>{t("pair.statusFailed")}</p>
              {!status && (
                <button type="button" onClick={() => void load()} className={`mt-3 ${BUTTON}`}>
                  {t("stale.retry")}
                </button>
              )}
            </div>
          )}
          {!status && !failed && (
            <div
              role="status"
              className="h-52 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none"
            >
              <span className="sr-only">{t("projects:loading")}</span>
            </div>
          )}
          {status && (
            <>
              {!status.enabled || !status.url ? (
                <Setup enabled={status.enabled} />
              ) : paired ? (
                <div
                  role="status"
                  className="flex items-start gap-3 rounded-lg bg-emerald-500/10 p-4"
                >
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-gray-50">
                      {t("pair.done", { name: paired.name })}
                    </p>
                    <p className="mt-0.5 text-pretty">{t("pair.doneHint")}</p>
                    <button
                      type="button"
                      onClick={() => setPaired(null)}
                      className={`mt-3 ${BUTTON}`}
                    >
                      {t("pair.newCode")}
                    </button>
                  </div>
                </div>
              ) : (
                <Code url={status.url} onRefused={load} />
              )}
              <Devices devices={status.devices} onChange={load} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const BUTTON =
  "inline-flex h-9 items-center rounded-lg bg-surface-4 px-3.5 text-sm font-medium text-gray-100 outline-none transition-colors hover:bg-surface-5 focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60";

function Setup({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation("phone");
  const address = { text: t("setup.address"), command: "bash local/dien-thoai.sh bat" };
  const steps = enabled
    ? [address]
    : [{ text: t("setup.start"), command: "DIEN_THOAI=1 npm run start:safe" }, address];
  return (
    <div>
      <p className="font-medium text-gray-50">{t(enabled ? "setup.noAddress" : "setup.off")}</p>
      <p className="mt-1 text-pretty">{t("setup.intro")}</p>
      <ol className="mt-4 space-y-4">
        {steps.map((step, i) => (
          <li key={step.command}>
            <p>
              {steps.length > 1 && `${i + 1}. `}
              {step.text}
            </p>
            <pre className="mt-1.5 select-all overflow-x-auto rounded-lg bg-surface-3 px-3 py-2.5 font-mono text-[13px] text-gray-100">
              {step.command}
            </pre>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Code({ url, onRefused }: { url: string; onRefused: () => void }) {
  const { t } = useTranslation("phone");
  const [code, setCode] = useState<PhoneCode | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const turn = useRef(0);

  const create = useCallback(async () => {
    // Each new code cancels the one before, so only the newest answer counts.
    const mine = ++turn.current;
    setFailed(false);
    try {
      const next = await api.phone.createCode();
      if (mine !== turn.current) return;
      setNow(Date.now());
      setCode(next);
    } catch {
      if (mine !== turn.current) return;
      setCode(null);
      setFailed(true);
      onRefused();
    }
  }, [onRefused]);
  useEffect(() => {
    void create();
    return () => {
      turn.current++;
    };
  }, [create]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const left = code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0;
  const live = !!code && left > 0;
  return (
    <div className="flex flex-col gap-6 sm:flex-row">
      <div className="mx-auto w-52 shrink-0 sm:mx-0">
        {live ? (
          <QrCode text={code.pairUrl} label={t("pair.qr")} />
        ) : (
          <div
            role="status"
            className="flex aspect-square items-center justify-center rounded-lg bg-surface-3 p-4 text-center text-muted"
          >
            {failed ? t("pair.failed") : code ? t("pair.expired") : t("pair.creating")}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-muted">{t("pair.code")}</p>
        <p
          data-testid="pair-code"
          className={`mt-0.5 select-all whitespace-nowrap font-mono text-[26px] font-medium leading-tight tracking-wide ${
            live ? "text-gray-50" : "text-muted"
          }`}
        >
          {live ? code.code : "····-····"}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void create()} className={BUTTON}>
            {t("pair.newCode")}
          </button>
          {live && (
            <span role="timer" className="tabular-nums text-muted">
              {t("pair.left", {
                time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`,
              })}
            </span>
          )}
        </div>
        <ol className="mt-5 list-decimal space-y-1.5 pl-5 marker:text-muted">
          <li>{t("pair.step1")}</li>
          <li>{t("pair.step2")}</li>
          <li>{t("pair.step3")}</li>
          <li>{t("pair.step4")}</li>
        </ol>
        <p className="mt-3 select-all break-all text-[13px] text-muted">{url}</p>
      </div>
    </div>
  );
}

function Devices({ devices, onChange }: { devices: PhoneDevice[]; onChange: () => Promise<void> }) {
  const { t, i18n } = useTranslation("phone");
  const [asking, setAsking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  if (!devices.length) return null;
  const format = (ms: number, time?: "2-digit") =>
    new Date(ms).toLocaleString(i18n.language, {
      day: "numeric",
      month: "numeric",
      hour: time,
      minute: time,
    });
  const remove = async (id: string) => {
    setFailed(false);
    try {
      await api.phone.removeDevice(id);
      setAsking(null);
      await onChange();
    } catch {
      setFailed(true);
    }
  };
  return (
    <section aria-labelledby="phone-devices" className="mt-6 border-t border-border pt-4">
      <h3 id="phone-devices" className="font-medium text-gray-100">
        {t("devices.title")}
      </h3>
      {failed && (
        <p role="alert" className="mt-1 text-red-300">
          {t("devices.failed")}
        </p>
      )}
      <ul className="mt-1 divide-y divide-border/70">
        {devices.map((device) => (
          <li key={device.id} className="flex min-h-14 flex-wrap items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-gray-100">{device.name}</p>
              <p className="text-[13px] text-muted">
                {[
                  device.lastSeenAt &&
                    t("devices.seen", { time: format(device.lastSeenAt, "2-digit") }),
                  t("devices.until", { date: format(device.expiresAt) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {asking === device.id ? (
              <div className="flex gap-2">
                <button type="button" onClick={() => setAsking(null)} className={BUTTON}>
                  {t("device.keep")}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => void remove(device.id)}
                  className="h-9 rounded-lg bg-red-600 px-3.5 text-sm font-medium text-white outline-none hover:bg-red-500 focus-visible:ring-2 focus-visible:ring-white"
                >
                  {t("device.disconnect")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAsking(device.id)}
                aria-label={t("devices.removeName", { name: device.name })}
                className={BUTTON}
              >
                {t("device.disconnect")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
