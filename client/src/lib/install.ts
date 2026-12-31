/**
 * @file install.ts
 * @description Whether this browser can put the phone view on the home screen, and how.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useState, useSyncExternalStore } from "react";
import { isPhoneMode } from "./phone";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let offered: InstallPrompt | null = null;
const watchers = new Set<() => void>();
const set = (value: InstallPrompt | null) => {
  offered = value;
  watchers.forEach((notify) => notify());
};

/** The event fires once, often before React has mounted, so main.tsx starts listening early. */
export function watchInstallPrompt(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    if (!isPhoneMode()) return;
    event.preventDefault();
    set(event as InstallPrompt);
  });
  window.addEventListener("appinstalled", () => set(null));
}

export function isStandalone(): boolean {
  return (
    (navigator as { standalone?: boolean }).standalone === true ||
    !!window.matchMedia?.("(display-mode: standalone)").matches
  );
}

/** iPadOS presents itself as a Mac, but no Mac has a touch screen. */
export function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

const DISMISSED = "phone-install-dismissed";

/** What the install card should offer, or null when there is nothing to offer. */
export function useInstallOffer() {
  const prompt = useSyncExternalStore(
    (notify) => {
      watchers.add(notify);
      return () => watchers.delete(notify);
    },
    () => offered
  );
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED) === "1";
    } catch {
      return false;
    }
  });
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      // Private mode: hidden until the page is closed.
    }
  };
  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    // A prompt can be used only once, whatever the answer was.
    set(null);
  };
  const way = prompt ? "prompt" : isIos() ? "ios" : null;
  return {
    way: isPhoneMode() && !isStandalone() ? way : null,
    dismissed,
    dismiss,
    install,
  } as const;
}
