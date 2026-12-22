import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDat } from "../dat.mjs";
import { dailyPlan, shiftChanges } from "./daily.mjs";
import { uploadRows, uploadBook } from "./uploads.mjs";
const date = "2026-12-01",
  next = "2026-12-02";
const day = {
  name: "Day",
  id: "day",
  starts: "08:00",
  ends: "17:00",
  schedule_id: "7",
};
const night = {
  name: "Night",
  id: "night",
  starts: "22:00",
  ends: "06:00",
  schedule_id: "9",
};
const roster = {
  employees: [["001", "Test", "", "998"]],
  rates: [],
  shifts: [],
  templates: [day, night],
};
const config = {
  name: "Test",
  grace: 5,
  otStep: 30,
  range: { from: date, to: next },
};
const line = (d, t, flag) =>
  "   001\t" + d + " " + t + "\t1\t" + flag + "\t1\t0";
const text = [
  line(date, "08:05:22", 0),
  line(date, "17:35:01", 1),
  line(next, "21:57:00", 0),
  line("2026-12-03", "06:02:01", 1),
].join("\r\n");
const input = parseDat(text);
test("DAT preserves source lines, leading zeros, seconds, directions and rejects corrupt exports", () => {
  const v = parseDat("\uFEFF\r\n" + text + "\n");
  assert.deepEqual(v.sourceLines, [null, 2, 3, 4, 5]);
  assert.deepEqual(v.clockLog[1], ["001", date + " 08:05:22"]);
  assert.deepEqual(v.directions, [null, "in", "out", "in", "out"]);
  for (const bad of [
    "",
    text.replace("08:05", "28:00"),
    text.replace("12-01", "02-30"),
    text.replace("\t0\t", "\t4\t"),
    "\x00",
    text + "\nbad",
  ])
    assert.throws(() => parseDat(bad));
});
test("Daily suggestions handle rotating shifts and next-day outs without modifying attendance", async () => {
  const a = dailyPlan(roster, input, config);
  assert.deepEqual(
    a.suggestions.map((c) => c.shift.id),
    ["day", "night"],
  );
  assert.equal(roster.shifts.length, 0);
  for (const kind of ["SCHEDULE", "TIMEKEEPING"])
    await assert.rejects(uploadBook(uploadRows(a.result), kind));
  const b = dailyPlan(shiftChanges(roster, a.suggestions).next, input, config);
  assert.equal(b.outside.length, 0);
  assert.deepEqual(
    b.result.rows.map((r) => r.paired),
    [true, true],
  );
  assert.equal(b.result.rows[0].rawLate, 5);
  const uploads = uploadRows(b.result);
  assert.deepEqual(
    uploads.map((r) => r.schedule),
    ["7", "9"],
  );
  assert.equal(uploads[0].timeIn, "08:05:22");
  assert.equal(uploads[1].exit, "2026-12-03");
  assert.equal(uploads[1].member, "998");
  assert.equal(b.suggestions.length, 0);
});
test("Late, missing, ambiguous, conflicting and protected dates stay manual", () => {
  assert.equal(
    dailyPlan(roster, input, { ...config, grace: 4 }).suggestions.length,
    1,
  );
  for (const t of [
    text.split("\r")[0],
    text.replace("\t0\t", "\t1\t"),
    text + "\n" + text.split("\r")[0],
  ])
    assert.equal(
      dailyPlan(roster, parseDat(t), config).suggestions.filter(
        (s) => s.date === date,
      ).length,
      0,
    );
  const ambiguous = {
    ...roster,
    templates: [day, { ...day, id: "second", schedule_id: "8" }],
  };
  assert.equal(dailyPlan(ambiguous, input, config).suggestions.length, 0);
  const marked = { ...roster, shifts: [["001", date, "", "", "Team", "RD"]] };
  assert.equal(dailyPlan(marked, input, config).suggestions.length, 1);
  const assigned = shiftChanges(marked, [{ id: "001", date, shift: day }]);
  assert.deepEqual(assigned.next.shifts[0].slice(4), ["Team", "RD", "day"]);
  assert.equal(dailyPlan(assigned.next, input, config).suggestions.length, 1);
  assert.throws(
    () => dailyPlan(roster, parseDat(text.replace("001", "007")), config),
    /Unknown employee/,
  );
});
test("Excel scans sharing one row keep their workdays and original source lines", () => {
  const batch = { ...input, sourceLines: [null, 7, 7, 7, 8] };
  const a = dailyPlan(roster, batch, config);
  assert.equal(a.suggestions.length, 2);
  const b = dailyPlan(shiftChanges(roster, a.suggestions).next, batch, config);
  assert.deepEqual(
    b.employees[0].days.map((d) => d.scans.map((s) => s.at)),
    [
      ["08:05:22", "17:35:01"],
      ["21:57:00", "06:02:01"],
    ],
  );
  assert.deepEqual(
    b.result.punches.map((p) => p[2]),
    [7, 7, 7, 8],
  );
});
test("An uncoded shift still makes an identical coded shift ambiguous", () => {
  const same = { ...day, id: "no-code", schedule_id: null };
  assert.equal(
    dailyPlan({ ...roster, templates: [day, same] }, input, config).suggestions
      .length,
    0,
  );
});
test("Adjacent IN conflicting with an earlier OT window needs its own code, including on restore", async () => {
  const { archive, restore } = await import("./archive.mjs");
  const client = { name: "Test", id: "test" };
  const fixed = {
    ...roster,
    shifts: [["001", date, "08:00", "17:00", "", "", day.id]],
  };
  const scans = parseDat(
    [
      line(date, "08:00:00", 0),
      line(date, "17:00:00", 1),
      line(next, "04:30:00", 0),
    ].join("\n"),
  );
  const settings = { ...config, cutoff: "Custom", anchor: date, through: next };
  const plan = dailyPlan(fixed, scans, settings);
  assert.equal(plan.employees[0].days[1].scans[0].at, "04:30:00");
  const { p_attendance } = archive({ ...plan, client, settings });
  const saved = restore(client, {
    attendance: p_attendance,
    starts: date,
    ends: next,
    decisions: [],
  });
  for (const result of [plan.result, saved.run.result]) {
    const rows = uploadRows(result);
    assert.equal(rows[1].issue, "Missing shift code");
    await assert.rejects(uploadBook(rows, "TIMEKEEPING"));
  }
});

test("Calendar edits update only one shift, preserving employee records, rates and dates", () => {
  const base = {
    ...roster,
    rates: [["001", "700", ""]],
    shifts: [
      ["001", date, "08:00", "17:00", "Desk", "", day.id],
      ["001", next, "22:00", "06:00", "", "", night.id],
    ],
  };
  const edits = [
    {
      id: "001",
      date,
      fields: { start: "", end: "", department: "Team", remark: "RD" },
    },
  ];
  const { changes, next: updated } = shiftChanges(base, edits);
  assert.deepEqual(changes.shifts, [
    [base.shifts[0], ["001", date, "", "", "Team", "RD"]],
  ]);
  assert.equal(changes.employees, undefined);
  assert.equal(changes.rates, undefined);
  assert.equal(updated.employees, base.employees);
  assert.equal(updated.rates, base.rates);
  assert.deepEqual(updated.shifts[1], base.shifts[1]);
  const named = shiftChanges(updated, [{ ...edits[0], shift: night }]);
  assert.deepEqual(named.changes.shifts[0][1], [
    "001",
    date,
    "22:00",
    "06:00",
    "Team",
    "RD",
    night.id,
  ]);
  assert.equal(named.changes.template, night);
  const fields = { start: night.starts, end: night.ends, detach: true };
  const custom = shiftChanges(named.next, [{ id: "001", date, fields }]);
  assert.equal(custom.changes.shifts[0][1].length, 6);
});
