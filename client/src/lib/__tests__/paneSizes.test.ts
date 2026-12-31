/**
 * @file paneSizes.test.ts
 * @description Column widths of the Projects page.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { beforeEach, describe, expect, it } from "vitest";
import { loadPaneChoice, paneWidths, savePaneChoice } from "../paneSizes";

describe("paneWidths", () => {
  it("gives the output at least half by default", () => {
    for (const total of [736, 1000, 1152, 1632, 2300]) {
      const { projects, list } = paneWidths(total, {});
      expect(total - projects - list).toBeGreaterThanOrEqual(total / 2);
    }
  });

  it("folds the project column when space is short", () => {
    expect(paneWidths(736, { projects: 300 }).projects).toBe(0);
    expect(paneWidths(1152, {}).projects).toBe(200);
  });

  it("keeps a saved width within what the window allows", () => {
    expect(paneWidths(1152, { projects: 9999, list: 9999 })).toEqual({
      projects: 320,
      list: 452,
      listMax: 452,
    });
    expect(paneWidths(1152, { projects: 1, list: 1 })).toMatchObject({ projects: 160, list: 260 });
  });
});

describe("stored widths", () => {
  beforeEach(() => localStorage.clear());

  it("round-trips and ignores broken data", () => {
    savePaneChoice({ list: 420 });
    expect(loadPaneChoice()).toEqual({ list: 420 });
    localStorage.setItem("projects-pane-widths", '{"list":"wide","projects":null}');
    expect(loadPaneChoice()).toEqual({});
    localStorage.setItem("projects-pane-widths", "nope");
    expect(loadPaneChoice()).toEqual({});
  });
});
