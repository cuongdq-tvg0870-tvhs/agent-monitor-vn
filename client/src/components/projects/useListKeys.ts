/**
 * @file useListKeys.ts
 * @description Keys of the Projects page: j and k move between sessions, / searches, Escape clears
 * the filters. They stay out of the way while the user types or has a dialog open.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useEffect, useRef } from "react";

interface Keys {
  onMove: (step: 1 | -1) => void;
  onSearch: () => void;
  /** Returns whether there was something to clear. */
  onClear: () => boolean;
}

function typing(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export function useListKeys(keys: Keys): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (typing(e.target) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (e.key === "j" || e.key === "k") latest.current.onMove(e.key === "j" ? 1 : -1);
      else if (e.key === "/") latest.current.onSearch();
      else if (e.key !== "Escape" || !latest.current.onClear()) return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
