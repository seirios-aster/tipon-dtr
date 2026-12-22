import { test } from "node:test";
import assert from "node:assert/strict";
import { archive, restore } from "./archive.mjs";
import { rosterView } from "./roster.mjs";
import { applyCorrections, pairError, overlapsShift } from "./corrections.mjs";
import { processMaster, masterReport } from "../master.mjs";
import { estimatePay, exampleRules } from "../pay.mjs";

const client = { name: "Example", id: "test" };
const date = "2026-12-01",
  next = "2026-12-02",
  range = { from: date, to: next };
const settings = {
  cutoff: "Custom",
  anchor: date,
  through: next,
  grace: 0,
  otStep: 30,
};
const config = { ...settings, range, name: client.name };
const { master } = rosterView(
  {
    employees: [["01", "Alex", "", "0003"]],
    shifts: [
      ["01", date, "22:00", "06:00", "", ""],
      ["01", next, "10:00", "19:00", "", ""],
    ],
    rates: [["01", "800", ""]],
  },
  client.name,
  range,
);
const header = ["Employee ID", "Timestamp"];
const events = [
  {
    employee_id: "01",
    work_date: date,
    in_min: 1320,
    out_min: 1870,
    kind: "Missed time out",
    reason: "Private note",
  },
  {
    employee_id: "01",
    work_date: next,
    in_min: 600,
    out_min: 1140,
    kind: "Missed time in",
  },
];
test("Verified hours and OT replay without changing scan evidence or publishing reasons", () => {
  const raw = processMaster(
    [header, ["01", date + " 22:00:43"], ["01", next + " 19:00:41"]],
    master,
    config,
  );
  assert.deepEqual(
    raw.rows.map((r) => r.hold),
    ["Missing out", "Missing in"],
  );
  const data = applyCorrections(raw, events, 30);
  assert.equal(data.rows[0].rawOut, "07:10 +1");
  assert.equal(data.rows[0].rawOT, 60);
  assert.equal(data.rows[1].rawRegular, 540);
  assert.equal(raw.rows[0].rawOut, "");
  assert.equal(estimatePay(data, new Set(), exampleRules)[0].gross, 1600);
  const approved = new Set([data.rows[0].line]);
  assert.equal(estimatePay(data, approved, exampleRules)[0].gross, 1725);
  const report = masterReport(data, config, approved);
  assert.equal(report["Scan evidence"][1][3], "22:00:43");
  assert.deepEqual(report.Corrections[1], [
    "01",
    "0003",
    "Alex",
    date,
    "22:00",
    "",
    "22:00",
    "07:10 +1",
  ]);
  assert.doesNotMatch(JSON.stringify(report), /Private note/);
  const { p_attendance } = archive({ client, settings, master, result: raw });
  const reopened = restore(client, {
    starts: date,
    ends: next,
    attendance: p_attendance,
    corrections: events,
    decisions: [["01", date, true, 60]],
  });
  assert.equal(reopened.decisions.get(data.rows[0].line), true);
  assert.deepEqual(reopened.run.result.punches, raw.punches);
  assert.equal(
    applyCorrections(raw, [...events, { ...events[0], kind: "Undo" }], 30)
      .rows[0].hold,
    "Missing out",
  );
  assert.equal(
    applyCorrections(
      raw,
      events.map((e) => ({ ...e, archived: true })),
      30,
    ),
    raw,
  );
  assert.throws(
    () => applyCorrections(raw, [{ ...events[0], in_min: 1319 }], 30),
    /does not match/,
  );
  assert.ok(overlapsShift(data, raw.rows[0], 1320, 2041));
  assert.ok(pairError(raw.rows[0], 1320, 360));
});
test("Only an explicit outage allows a scanless review. Unverified shifts stay held.", () => {
  assert.throws(() => processMaster([header], master, config), /No biometric/);
  const raw = processMaster(
    [header],
    master,
    config,
    undefined,
    undefined,
    true,
  );
  const { p_attendance } = archive({ client, settings, master, result: raw });
  const saved = restore(
    client,
    { starts: date, ends: next, attendance: p_attendance, decisions: [] },
    { rates: [["01", "Alex", "800", ""]] },
  );
  const verified = applyCorrections(
    saved.run.result,
    [{ ...events[0], kind: "Power outage" }],
    30,
  );
  assert.equal(verified.rows[1].hold, "No pair");
  assert.equal(verified.scans.length, 0);
  assert.equal(verified.punches.length, 0);
  assert.equal(estimatePay(verified, new Set(), exampleRules)[0].gross, 800);
});

test("A last-day correction cannot overlap a next-day arrival outside the cutoff", () => {
  const data = processMaster(
    [
      header,
      ["01", date + " 22:00:00"],
      ["01", next + " 09:00:00"],
      ["01", next + " 19:00:00"],
    ],
    master,
    { ...config, range: { from: date, to: date } },
  );
  assert.equal(data.rows.length, 1);
  assert.equal(overlapsShift(data, data.rows[0], 1320, 2010), true);
  assert.equal(overlapsShift(data, data.rows[0], 1320, 1980), false);
});
