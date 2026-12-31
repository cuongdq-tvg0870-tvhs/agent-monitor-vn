/**
 * @file useKeptScroll.ts
 * @description Remembers how far each list was scrolled, across tabs, sessions and page reloads
 * (iOS drops background pages often).
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

const STORE = "phone-scroll";
let kept: Map<string, number> | null = null;

function positions(): Map<string, number> {
  if (!kept) {
    try {
      kept = new Map(Object.entries(JSON.parse(sessionStorage.getItem(STORE) ?? "{}")));
    } catch {
      kept = new Map();
    }
  }
  return kept;
}

export function forgetScroll(key: string): void {
  positions().delete(key);
}

export function useKeptScroll(key: string, ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (ready && ref.current) ref.current.scrollTop = positions().get(key) ?? 0;
  }, [key, ready]);

  const onScroll = useCallback(() => {
    if (ready && ref.current) positions().set(key, ref.current.scrollTop);
  }, [key, ready]);

  useEffect(() => {
    const save = () => {
      try {
        sessionStorage.setItem(STORE, JSON.stringify(Object.fromEntries(positions())));
      } catch {
        // Private mode: positions still last as long as the page.
      }
    };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, []);

  return { ref, onScroll };
}
