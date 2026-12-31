/**
 * @file useProjectTree.ts
 * @description Loads the project tree, keeps it fresh, and says when what is on screen is old.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { eventBus } from "../../lib/eventBus";
import { isRemoteDataRefreshMessage } from "../../lib/remoteDataEvents";
import {
  sinceFor,
  type ProjectGroup,
  type ProjectRange,
  type ProjectTree,
} from "../../lib/projectTree";

const REFRESH_DELAY_MS = 800;
const IDLE_REFRESH_MS = 30_000;
/** Two missed idle refreshes and some slack: past this the page can no longer claim "running". */
const STALE_MS = 75_000;
/** Between tries while nothing could be loaded at all. */
const FIRST_RETRY_MS = 5_000;
/** After a wake-up, how long a quick catch-up may take before the page mentions it. */
const WAKE_GRACE_MS = 1_500;

export interface TreeState {
  data: ProjectTree | null;
  error: string | null;
  /** The last load never got an answer (as opposed to a refusal or a server error). */
  offline: boolean;
  /** What is shown may be out of date: "running" must not look live. */
  stale: boolean;
  /** Stale for long enough to tell the reader. */
  lost: boolean;
  /** When the data on screen was loaded, epoch ms. */
  updatedAt: number;
  retry: () => void;
}

/** Old data stays on screen while a new load runs. */
export function useProjectTree(group: ProjectGroup, range: ProjectRange): TreeState {
  const [data, setData] = useState<ProjectTree | null>(null);
  const [failure, setFailure] = useState<{ message: string; offline: boolean } | null>(null);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [aged, setAged] = useState(false);
  const [lost, setLost] = useState(false);
  const reload = useRef<() => void>(() => {});
  const loadedAt = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    let again = false;
    let timer: number | null = null;
    let grace: number | null = null;
    let run = 0;
    let first = 0;
    const old = () => loadedAt.current > 0 && Date.now() - loadedAt.current > STALE_MS;

    // One request at a time: a burst of events during a slow load costs one follow-up.
    const load = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      const mine = ++run;
      try {
        const next = await api.projects.tree({ group, since: sinceFor(range) });
        if (cancelled || mine !== run) return;
        loadedAt.current = Date.now();
        setData(next);
        setUpdatedAt(loadedAt.current);
        setFailure(null);
        setAged(false);
        setLost(false);
      } catch (err) {
        if (!cancelled && mine === run) {
          const error = err instanceof Error ? err : new Error(String(err));
          // fetch() rejects with TypeError when nothing answers; the timeout has its own name.
          // 502 to 504 come from the proxy in front of the phone port when nothing is behind it.
          const offline =
            error instanceof TypeError ||
            /^(Timeout|Abort)Error$/.test(error.name) ||
            /^HTTP 50[234]$/.test(error.message);
          setFailure({ message: error.message, offline });
          if (!loadedAt.current) {
            // Nothing on screen yet: come back by itself soon after the machine does.
            window.clearTimeout(first);
            first = window.setTimeout(() => void load(), FIRST_RETRY_MS);
          }
        }
      } finally {
        if (mine === run) {
          busy = false;
          if (!cancelled && again) {
            again = false;
            schedule();
          }
        }
      }
    };
    const schedule = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void load();
      }, REFRESH_DELAY_MS);
    };
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      if (old()) setAged(true);
      // A request from before the phone slept may never settle: forget it and ask again.
      busy = false;
      run++;
      void load();
      if (grace !== null) window.clearTimeout(grace);
      grace = window.setTimeout(() => old() && setLost(true), WAKE_GRACE_MS);
    };

    reload.current = () => void load();
    void load();
    const unsubscribe = eventBus.subscribe((msg) => {
      if (isRemoteDataRefreshMessage(msg) || /^(session_|agent_)|^new_event$/.test(msg.type)) {
        schedule();
      }
    });
    // Losing the socket is a reason to ask as well: the answer tells whether the server is there.
    const offConnection = eventBus.onConnection(schedule);
    const idle = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (old()) {
        setAged(true);
        setLost(true);
      }
      schedule();
    }, IDLE_REFRESH_MS);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      cancelled = true;
      unsubscribe();
      offConnection();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.clearInterval(idle);
      window.clearTimeout(first);
      if (timer !== null) window.clearTimeout(timer);
      if (grace !== null) window.clearTimeout(grace);
    };
  }, [group, range]);

  return {
    data,
    error: failure?.message ?? null,
    offline: failure?.offline ?? false,
    stale: aged || !!failure,
    lost: lost || !!failure,
    updatedAt,
    retry: () => reload.current(),
  };
}
