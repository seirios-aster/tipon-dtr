import { test } from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { archive, restore } from "./archive.mjs";
import { rosterView, rosterEdit } from "./roster.mjs";
import { processMaster } from "../master.mjs";
import { applyCorrections } from "./corrections.mjs";
import { uploadRows, uploadBook } from "./uploads.mjs";
import { planShifts } from "./assign.mjs";

const date = "2026-12-01",
  next = "2026-12-02";
const client = { id: "client", name: "Test" };
const range = { from: date, to: next };
const settings = {
  cutoff: "Custom",
  anchor: date,
  through: next,
  grace: 0,
  otStep: 30,
};
const template = {
  id: "test-id",
  name: "Night",
  starts: "22:00",
  ends: "06:00",
  schedule_id: "52",
};
const base = {
  employees: [
    ["012", "Alex", "", "123"],
    ["345", "Sam", "", "00123"],
  ],
  rates: [],
  templates: [template],
  shifts: [
    ["012", date, "22:00", "06:00", "", "RD"],
    ["012", next, "", "", "", "RD"],
    ["345", date, "22:00", "06:00", "", "", template.id],
  ],
};
const logs = [
  ["Employee ID", "Timestamp"],
  ["012", date + " 22:05:23"],
  ["012", next + " 06:31:56"],
  ["345", date + " 22:00:00"],
];
const load = async (rows, kind) => {
  const source = await uploadBook(rows, kind);
  const book = await new Excel.Workbook().xlsx.load(
    await source.xlsx.writeBuffer(),
  );
  assert.equal(book.worksheets.length, 1);
  return book.worksheets[0];
};
test("One combined preview produces the two receiving formats, with separate device and member keys", async () => {
  const { master } = rosterView(base, client.name, range);
  const result = processMaster(logs, master, { ...settings, range });
  const { p_attendance } = archive({ client, master, settings, result });
  const saved = restore(client, {
    attendance: p_attendance,
    starts: date,
    ends: next,
    decisions: [],
  });
  const rows = uploadRows(saved.run.result);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].exit, next);
  const schedule = await load(rows, "SCHEDULE"),
    time = await load(rows, "TIMEKEEPING");
  assert.equal(schedule.name, "Sheet2");
  assert.equal(time.name, "DAILIES");
  assert.deepEqual(schedule.getRow(1).values.slice(1), [
    "MEMBERID",
    "DATE",
    "NOWORK",
    "SCHEDULE",
  ]);
  assert.deepEqual(time.getRow(1).values.slice(1), [
    "MemberId",
    "Date",
    "TimeIn",
    "TimeOut",
    "DateTimeOut",
  ]);
  assert.deepEqual(schedule.getRow(2).values.slice(1), [
    123,
    new Date(date),
    "RD",
    52,
  ]);
  assert.deepEqual(schedule.getRow(3).values.slice(1), [
    123,
    new Date(next),
    "RD",
    "",
  ]);
  assert.deepEqual(time.getRow(2).values.slice(1), [
    123,
    new Date(date),
    new Date("1899-12-30T22:05:23Z"),
    new Date("1899-12-30T06:31:56Z"),
    new Date(next),
  ]);
  assert.equal(time.getCell("C2").numFmt, "h:mm:ss;@");
  assert.equal(time.getCell("A4").value, "00123");
  assert.equal(time.getCell("C4").value, null);
  const corrected = applyCorrections(
    saved.run.result,
    [{ employee_id: "345", work_date: date, in_min: 1320, out_min: 1815 }],
    30,
  );
  const approved = await load(uploadRows(corrected), "TIMEKEEPING");
  assert.equal(+approved.getCell("D4").value, +new Date("1899-12-30T06:15Z"));
  assert.equal(+approved.getCell("E4").value, +new Date(next));
});
test("Equal-hour templates need explicit assignment, and missing identifiers block both files", async () => {
  const second = { ...template, id: "other", schedule_id: "99", name: "Other" };
  const roster = { ...base, templates: [template, second] };
  const { master } = rosterView(roster, client.name, range);
  const data = processMaster(logs, master, { ...settings, range });
  const rows = uploadRows(data);
  assert.equal(rows[0].issue, "Missing schedule ID");
  assert.equal(rows[2].schedule, "52");
  for (const kind of ["SCHEDULE", "TIMEKEEPING"])
    await assert.rejects(uploadBook(rows, kind), /missing IDs/);
  assert.equal(
    rosterEdit(roster, master, false, "345").changes.shifts.length,
    0,
  );
  const assigned = planShifts(
    roster,
    second,
    new Set(["345"]),
    { from: date, to: date },
    [2],
    true,
  );
  assert.equal(assigned.changes.shifts[0][1][6], "other");
  const after = rosterView(assigned.next, client.name, range);
  assert.equal(
    after.master.entries.find((r) => r.id === "345" && r.scheduled).scheduleId,
    "99",
  );
  data.people.get("345").memberId = "";
  assert.equal(uploadRows(data)[2].issue, "Missing Member ID");
});

test("Including a worked rest day is opt-in and keeps RD alongside the assigned code", () => {
  const roster = { ...base, shifts: [["012", date, "", "", "", "RD"]] };
  const args = [
    roster,
    template,
    new Set(["012"]),
    { from: date, to: date },
    [2],
    false,
  ];
  assert.equal(planShifts(...args).changes.shifts.length, 0);
  const worked = planShifts(...args, true);
  assert.deepEqual(worked.changes.shifts[0][1].slice(5), ["RD", template.id]);
});
