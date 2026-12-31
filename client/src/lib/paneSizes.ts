/**
 * @file paneSizes.ts
 * @description Widths of the Projects page columns: defaults, limits and persistence.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

const KEY = "projects-pane-widths";
export const PROJECTS_MIN = 160;
export const PROJECTS_MAX = 320;
const PROJECTS_DEFAULT = 200;
export const LIST_MIN = 260;
const OUTPUT_MIN = 380;
/** Below this the project column becomes a dropdown so the output keeps its room. */
const THREE_COLUMNS = 960;

/** Widths the user chose, in px. A missing one follows the default for the available width. */
export interface PaneChoice {
  projects?: number;
  list?: number;
}

export interface PaneWidths {
  /** 0 when the project column is folded into a dropdown. */
  projects: number;
  list: number;
  listMax: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.round(Math.max(min, Math.min(max, value)));

/** Resolves the columns for `total` px. The output takes the rest: about half or more. */
export function paneWidths(total: number, choice: PaneChoice): PaneWidths {
  const projects =
    total < THREE_COLUMNS
      ? 0
      : clamp(choice.projects ?? PROJECTS_DEFAULT, PROJECTS_MIN, PROJECTS_MAX);
  const listMax = Math.max(LIST_MIN, total - projects - OUTPUT_MIN);
  const auto = projects ? clamp(total * 0.48 - projects, 300, 460) : total * 0.4;
  return { projects, list: clamp(choice.list ?? auto, LIST_MIN, listMax), listMax };
}

export function loadPaneChoice(): PaneChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown> | null;
    const read = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    return { projects: read(raw?.projects), list: read(raw?.list) };
  } catch {
    return {};
  }
}

export function savePaneChoice(choice: PaneChoice): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // Private mode or quota: the widths simply last until the page is closed.
  }
}
