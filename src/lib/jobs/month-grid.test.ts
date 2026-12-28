import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { monthLabel, monthWeeks, parseDay, parseMonth, stepMonth } from "./month-grid";

describe("the month calendar", () => {
  test("weeks run Monday to Sunday and hold every day of the month once, whatever it starts on", () => {
    for (let i = 0; i < 48; i += 1) {
      const month = stepMonth("2025-01", i);
      const weeks = monthWeeks(month);
      const days = weeks.flat();
      assert.ok(weeks.every((week) => week.length === 7), month);
      assert.equal(new Date(`${days[0]!.iso}T00:00:00Z`).getUTCDay(), 1, month);
      const inside = days.filter((day) => day.inMonth);
      const last = new Date(`${stepMonth(month, 1)}-01T00:00:00Z`);
      last.setUTCDate(0);
      assert.deepEqual(inside.map((day) => day.day), Array.from({ length: last.getUTCDate() }, (_, n) => n + 1), month);
      assert.ok(weeks.every((week) => week.some((day) => day.inMonth)), `${month} has a week that is all another month`);
      assert.equal(new Set(days.map((day) => day.iso)).size, days.length);
    }
  });

  test("December 2026 starts on the Tuesday and stepping crosses the year both ways", () => {
    assert.deepEqual(monthWeeks("2026-12")[0]!.map((day) => day.iso).slice(0, 2), ["2026-11-30", "2026-12-01"]);
    assert.equal(stepMonth("2026-12", 1), "2027-01");
    assert.equal(stepMonth("2027-01", -1), "2026-12");
    assert.equal(monthLabel("2027-01"), "January 2027");
  });

  test("anything that is not a month or a day is refused", () => {
    for (const bad of ["2026-13", "2026-00", "2026-1", "december", "", undefined, ["2026-12"]]) assert.equal(parseMonth(bad), null);
    for (const bad of ["2026-02-30", "2026-2-3", "x", undefined]) assert.equal(parseDay(bad), null);
    assert.equal(parseDay("2028-02-29"), "2028-02-29");
  });
});
