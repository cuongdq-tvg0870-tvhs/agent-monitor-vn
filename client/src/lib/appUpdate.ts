/**
 * @file appUpdate.ts
 * @description Registers the service worker and picks up new builds. An app on the home screen can
 * stay open for days without loading a page, so it looks for a new build whenever it comes back to
 * the foreground, and reloads only when nobody is in the middle of reading.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { withDashboardBase } from "./baseUrl";

/** Away for this long, the reader starts over anyway. */
const AWAY_MS = 10 * 60_000;

/** Name of the build's entry file in a page, or null (dev server, pairing page). */
export function buildOf(html: string): string | null {
  return /assets\/index-[\w-]+\.js/.exec(html)?.[0] ?? null;
}

async function newBuildExists(running: string): Promise<boolean> {
  try {
    const response = await fetch(withDashboardBase("/projects"), { cache: "no-store" });
    if (response.status !== 200) return false;
    const served = buildOf(await response.text());
    return served !== null && served !== running;
  } catch {
    return false;
  }
}

export function watchForNewBuild(reload: () => void = () => window.location.reload()): () => void {
  const running = buildOf(document.querySelector("script[type=module][src]")?.outerHTML ?? "");
  if (!running) return () => {};
  let hiddenAt = 0;
  let touched = false;
  const touch = () => {
    touched = true;
  };
  const onVisibility = async () => {
    if (document.visibilityState !== "visible") {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt > 0 && Date.now() - hiddenAt >= AWAY_MS;
    if (!away) return;
    touched = false;
    // Once the reader has touched the page the new build waits for the next long absence.
    if ((await newBuildExists(running)) && !touched) reload();
  };
  const events = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
  events.forEach((name) => window.addEventListener(name, touch, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    events.forEach((name) => window.removeEventListener(name, touch, { capture: true }));
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    // The worker file itself must never come from the HTTP cache, or an old one could stay.
    .register(withDashboardBase("/sw.js"), { updateViaCache: "none" })
    .then((registration) => {
      const check = () => {
        if (document.visibilityState === "visible") registration.update().catch(() => {});
      };
      check();
      document.addEventListener("visibilitychange", check);
    })
    .catch(() => {});
}
