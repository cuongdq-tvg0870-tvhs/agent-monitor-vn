/**
 * @file phone.ts
 * @description Which screen layout applies, whether the page is served by the phone port, and what
 * happens when that port no longer accepts this device.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useSyncExternalStore } from "react";
import type { ProjectSession } from "./projectTree";

const COMPACT = "(max-width: 767px)";

/**
 * True on the read-only phone port, at any width: the server marks its page with a meta tag. Only
 * a short list of API reads exists there, so nothing else of the dashboard may be mounted.
 */
export function isPhoneMode(): boolean {
  return document.querySelector('meta[name="dashboard-mode"]')?.getAttribute("content") === "phone";
}

export function useMediaQuery(media: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia?.(media);
      query?.addEventListener("change", notify);
      return () => query?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(media).matches ?? false
  );
}

/** The one-column layout with the bar at the bottom: the phone port, or a narrow window. */
export function useCompact(): boolean {
  return useMediaQuery(COMPACT) || isPhoneMode();
}

/** Remote Control link of a session. The value comes from files on disk: only claude.ai passes. */
export function chatUrlOf(session: Pick<ProjectSession, "chatUrl">): string | null {
  const url = session.chatUrl;
  return url && /^https:\/\/claude\.ai\//.test(url) ? url : null;
}

const RELOAD_KEY = "phone-unpaired-reload";
const RELOAD_GAP_MS = 60_000;
let unpaired = false;
let stuck = false;
const watchers = new Set<() => void>();

/**
 * The phone port answered 401 (or closed the socket with 4401). Reloading shows its page asking for
 * a code. If the page comes back here within a minute, stop and let the user reload by hand.
 */
export function handleUnpaired(reload: () => void = () => window.location.reload()): void {
  if (!isPhoneMode() || unpaired) return;
  unpaired = true;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // Without storage a loop could not be noticed, so leave the reload to the user.
    last = Date.now();
  }
  if (Date.now() - last > RELOAD_GAP_MS) {
    reload();
    return;
  }
  stuck = true;
  watchers.forEach((notify) => notify());
}

/** True once this device was refused and the automatic reload did not help. */
export function useUnpaired(): boolean {
  return useSyncExternalStore(
    (notify) => {
      watchers.add(notify);
      return () => watchers.delete(notify);
    },
    () => stuck
  );
}

/** Test hook. */
export function resetUnpaired(): void {
  unpaired = false;
  stuck = false;
}
