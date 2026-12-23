import test from "node:test";
import assert from "node:assert/strict";
import { calendarPage, weekOf } from "./calendar.mjs";
import { localDay } from "../hours.mjs";

test("Assignments follow Monday through Sunday across Manila midnight, year end and leap day", () => {
  const before = localDay(Date.parse("2025-12-28T15:59:59Z"));
  const after = localDay(Date.parse("2025-12-28T16:00:00Z"));
  assert.deepEqual(weekOf(before), { from: "2025-12-22", to: "2025-12-28" });
  assert.deepEqual(weekOf(after), { from: "2025-12-29", to: "2026-01-04" });
  const current = calendarPage(after);
  assert.deepEqual(calendarPage(after, current.previous).range, weekOf(before));
  assert.deepEqual(calendarPage(after, current.next).range, {
    from: "2026-01-05",
    to: "2026-01-11",
  });
  assert.deepEqual(weekOf("2024-02-29"), {
    from: "2024-02-26",
    to: "2024-03-03",
  });
});

test("A custom window stays put and pages only inside the chosen dates", () => {
  const range = { from: "2026-12-25", to: "2027-01-02" };
  const page = calendarPage("2026-12-15", { range, custom: true });
  assert.equal(page.previous, null);
  assert.equal(page.to, "2026-12-31");
  const next = calendarPage("2026-12-16", page.next);
  assert.equal(next.from, "2027-01-01");
  assert.equal(next.to, range.to);
  assert.equal(next.next, null);
  assert.equal(next.previous.start, range.from);
  const single = calendarPage("2026-12-30", {
    range: { from: range.from, to: range.from },
    custom: true,
  });
  assert.equal(single.to, single.from);
  assert.equal(single.next, null);
});
