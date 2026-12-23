import { test } from "node:test";
import assert from "node:assert/strict";
import { rosterView, rosterEdit } from "./roster.mjs";
import { employeeFields, saveEmployee } from "../admin.mjs";

const roster = {
  employees: [
    ["007", "Alex", ""],
    ["005", "Sam", ""],
  ],
  shifts: [["007", "2025-02-03", "08:00", "17:00", "", ""]],
  rates: [["007", "700", ""]],
};

test("A new date reuses people and rates without carrying over another day's shift", () => {
  const range = { from: "2025-02-04", to: "2025-02-04" };
  const { master } = rosterView(roster, "Example", range);
  assert.equal(master.people.size, 2);
  assert.equal(master.people.get("007").rate, "700");
  assert.ok(master.entries.every((r) => !r.scheduled));
  const form = employeeFields(master, "007", range);
  Object.assign(form.schedule[0], { start: "22:00", end: "06:00" });
  const edit = saveEmployee(master, "Example", "007", form);
  const { changes, next } = rosterEdit(roster, edit, true, "007");
  assert.deepEqual(changes, {
    people: [roster.employees[0]],
    employees: [],
    rates: [],
    shifts: [[null, ["007", "2025-02-04", "22:00", "06:00", "", ""]]],
  });
  assert.equal(next.shifts.length, 2);
  assert.equal(roster.shifts.length, 1);
  assert.equal(
    rosterView(next, "Example", range).master.entries.find(
      (r) => r.id === "007",
    ).span,
    480,
  );
});
test("Merging a partial master preserves other people and rates, including timekeeper imports", () => {
  const subset = {
    employees: [["007", "Alex", "Lead"]],
    rates: [],
    shifts: roster.shifts,
  };
  const { master } = rosterView(subset, "Example");
  for (const admin of [false, true]) {
    const { changes, next } = rosterEdit(roster, master, admin, null, true);
    assert.deepEqual(changes.employees, [
      [roster.employees[0], subset.employees[0]],
    ]);
    assert.deepEqual(changes.rates, []);
    assert.deepEqual(next.rates, roster.rates);
    assert.equal(next.employees.length, 2);
  }
});

import { processMaster } from "../master.mjs";
import { archive, restore } from "./archive.mjs";
test("A next-day arrival cannot complete an overnight shift, including after replay", () => {
  const client = { name: "Test", id: "test" };
  const from = "2025-02-01",
    range = { from, to: from };
  const employee = {
    employees: [["01", "Test", ""]],
    rates: [],
    shifts: [
      ["01", from, "22:00", "06:00", "", ""],
      ["01", "2025-02-02", "08:00", "17:00", "", ""],
    ],
  };
  const settings = {
    cutoff: "Custom",
    anchor: from,
    through: from,
    grace: 0,
    otStep: 30,
  };
  const { master } = rosterView(employee, client.name, range, true);
  const result = processMaster(
    [
      ["Employee ID", "Timestamp"],
      ["01", from + " 22:00:00"],
      ["01", "2025-02-02 08:00:00"],
    ],
    master,
    { ...settings, range },
  );
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].paired, false);
  assert.ok(!result.rows[0].rawOT);
  const { p_attendance } = archive({ client, master, result, settings });
  const reopened = restore(client, {
    starts: from,
    ends: from,
    attendance: p_attendance,
    decisions: [],
  });
  assert.equal(reopened.run.result.rows[0].paired, false);
});

import { planShifts, planRemarks } from "./assign.mjs";
test("Batch assignment previews skip existing shifts, protect remarks, and keep template hours independent", () => {
  const source = {
    ...roster,
    shifts: [...roster.shifts, ["005", "2025-02-04", "", "", "", "RD"]],
  };
  const template = {
    id: "night",
    name: "Night",
    starts: "22:00",
    ends: "06:00",
  };
  const args = [
    source,
    template,
    new Set(["007", "005"]),
    { from: "2025-02-02", to: "2025-02-04" },
    [1, 2],
  ];
  const first = planShifts(...args, false);
  assert.deepEqual(first.dates, ["2025-02-03", "2025-02-04"]);
  assert.deepEqual(first.skipped, { existing: 1, remarks: 1, unchanged: 0 });
  const restIncluded = planShifts(...args, false, true);
  assert.deepEqual(restIncluded.skipped, {
    existing: 1,
    remarks: 0,
    unchanged: 0,
  });
  assert.equal(restIncluded.changes.shifts.length, 3);
  const repeat = planShifts(restIncluded.next, ...args.slice(1), false, true);
  assert.deepEqual(repeat.skipped, { existing: 1, remarks: 0, unchanged: 3 });
  assert.equal(first.preview.length, 4);
  assert.equal(first.changes.shifts.length, 2);
  assert.equal(first.replacements, 0);
  const second = planShifts(...args, true);
  assert.equal(second.changes.shifts.length, 3);
  assert.equal(second.replacements, 1);
  assert.equal(
    second.next.shifts.find((s) => s[0] === "005" && s[1] === "2025-02-04")[5],
    "RD",
  );
  template.starts = "23:00";
  assert.equal(second.next.shifts.find((s) => s[0] === "007")[2], "22:00");
  assert.equal(source.shifts.length, 2);
});
test("Assignment dates are available before selecting employees and invalid selections have no changes", () => {
  const range = { from: "2025-02-02", to: "2025-02-04" };
  const empty = planShifts(roster, {}, new Set(), range, [1, 2]);
  assert.deepEqual(empty.dates, ["2025-02-03", "2025-02-04"]);
  assert.ok(empty.error);
  for (const [dates, weekdays] of [
    [range, [5]],
    [{ ...range, to: "2025-01-31" }, [1]],
    [{ ...range, to: "" }, [2]],
  ]) {
    const invalid = planShifts(roster, {}, new Set(["007"]), dates, weekdays);
    assert.deepEqual(invalid.dates, []);
    assert.ok(invalid.error);
    assert.equal(invalid.changes, undefined);
  }
});
test("Batch preview blocks overnight conflicts on either side of the assignment", () => {
  const source = {
    ...roster,
    shifts: [
      ["007", "2025-02-03", "22:00", "07:00", "", ""],
      ["007", "2025-02-05", "05:00", "14:00", "", ""],
    ],
  };
  for (const [starts, ends] of [
    ["06:00", "14:00"],
    ["22:00", "07:00"],
  ]) {
    const preview = planShifts(
      source,
      { starts, ends },
      new Set(["007"]),
      { from: "2025-02-04", to: "2025-02-04" },
      [2],
      false,
    );
    assert.equal(preview.conflict, true);
  }
});

test("A large assignment displays a smaller calendar without losing work dates", () => {
  const employees = Array.from({ length: 350 }, (_, i) => [
    String(i),
    "Example",
    "",
  ]);
  const plan = planShifts(
    { employees, shifts: [] },
    { starts: "08:00", ends: "17:00" },
    new Set(["0"]),
    { from: "2025-03-01", to: "2025-03-31" },
    [0, 1, 2, 3, 4, 5, 6],
    false,
  );
  assert.equal(plan.display.to, "2025-03-28");
  assert.equal(plan.changes.shifts.length, 31);
  assert.equal(plan.next.shifts.at(-1)[1], "2025-03-31");
});

import { readEmployeeList } from "../master.mjs";
test("Employee lists need only ID and name and preserve existing shifts, position and rates", () => {
  const list = (...rows) =>
    readEmployeeList([{ name: "Employees", rows }], "Example");
  const headers = ["Employee ID", "Name"];
  const saved = { ...roster, employees: [["007", "Alex", "Operator"]] };
  const batch = list(headers, ["007", "Alex"], ["008", "Morgan"]);
  const { changes, next } = rosterEdit(saved, batch, true, null, true);
  assert.deepEqual(changes.employees, [[null, ["008", "Morgan", ""]]]);
  assert.deepEqual(next.rates, saved.rates);
  assert.deepEqual(next.shifts, saved.shifts);
  assert.throws(() => list(headers), /at least one/);
  assert.throws(
    () => list(headers, ["007", "Alex"], ["007", "Morgan"]),
    /duplicate/,
  );
  assert.throws(
    () => list([...headers, "Client"], ["007", "Alex", "Other"]),
    /Client does not match/,
  );
});

import {
  masterReport,
  masterlistHeaders,
  masterlistSheet,
} from "../master.mjs";
import { standardLog } from "../device.mjs";
const payGroup = (...rows) =>
  readEmployeeList(
    [{ name: masterlistSheet, rows: [masterlistHeaders, ...rows] }],
    "Example",
  );
test("Pay Group Members requires distinct, intact identifiers and preserves links through edits and legacy imports", () => {
  const list = payGroup(["007", "0123", "Alex", "Lead", 750], [5, 5, "Taylor"]);
  const { next } = rosterEdit(roster, list, true, null, true);
  assert.deepEqual(next.employees[0], ["007", "Alex", "Lead", "0123"]);
  assert.deepEqual(next.employees.at(-1), ["5", "Taylor", "", "5"]);
  assert.deepEqual(next.rates, [["007", "750", ""]]);
  const rateUpdate = rosterEdit(
    next,
    payGroup(["007", "0123", "Alex", "Lead", 800]),
    true,
    null,
    true,
  );
  assert.deepEqual(rateUpdate.changes.people, [next.employees[0]]);
  const old = readEmployeeList(
    [
      {
        name: "Employees",
        rows: [
          ["Employee ID", "Name"],
          ["007", "Alex"],
        ],
      },
    ],
    "Example",
  );
  assert.deepEqual(
    rosterEdit(next, old, true, null, true).next.employees,
    next.employees,
  );
  const { master } = rosterView(next, "Example");
  const form = employeeFields(master, "007");
  form.position = "Clerk";
  assert.equal(
    saveEmployee(master, "Example", "007", form).people.get("007").memberId,
    "0123",
  );
  assert.throws(() => payGroup(["007", "", "Alex"]), /required/);
  assert.throws(
    () => payGroup([1, 2, "Alex"], [1, 3, "Taylor"]),
    /Duplicate Biometric/,
  );
  assert.throws(
    () => payGroup([1, 2, "Alex"], [3, "2", "Taylor"]),
    /Duplicate Member/,
  );
  assert.throws(() => payGroup([1, 1234567890123456, "Alex"]), /as text/);
  for (const pair of [
    ["007", "456"],
    ["123", "0123"],
  ])
    assert.throws(
      () => rosterEdit(next, payGroup([...pair, "Name"]), true, null, true),
      /already linked/,
    );
});
test("Device matching uses Biometric No. and the original Member ID survives cutoff replay and report export", () => {
  const client = { id: "test", name: "Example" },
    date = "2025-02-03";
  const { master } = rosterView(
    { ...roster, employees: [["007", "Alex", "", "00021"]] },
    client.name,
  );
  const settings = {
    cutoff: "Custom",
    anchor: date,
    through: date,
    otStep: 30,
    grace: 0,
  };
  const { scans } = standardLog([
    {
      rows: [
        ["Biometric No.", "Timestamp"],
        ["007", date + " 08:00"],
        ["007", date + " 17:00"],
      ],
    },
  ]);
  const config = { ...settings, range: { from: date, to: date } };
  assert.throws(
    () => processMaster([scans[0], ["00021", date + " 08:00"]], master, config),
    /Unknown employee/,
  );
  const result = processMaster(scans, master, config);
  const { p_attendance } = archive({ client, settings, master, result });
  const restored = restore(client, {
    starts: date,
    ends: date,
    attendance: p_attendance,
    decisions: [],
  });
  const renamed = { ...client, name: "Renamed" };
  const snapshot = {
    client_id: client.id,
    starts: date,
    ends: date,
    attendance: p_attendance,
    decisions: [],
  };
  const after = restore(renamed, snapshot);
  assert.equal(after.config.name, "Renamed");
  assert.equal(
    after.run.result.rows[0].rawRegular,
    restored.run.result.rows[0].rawRegular,
  );
  assert.equal(p_attendance.employees[0][2], client.name);
  assert.throws(
    () => restore({ ...renamed, id: "other" }, snapshot),
    /Client mismatch/,
  );
  const report = masterReport(after.run.result, config, new Set());
  for (const sheet of ["Summary", "Daily records", "Scan evidence"]) {
    assert.deepEqual(report[sheet][0].slice(0, 2), [
      "Biometric No.",
      "Member ID",
    ]);
    assert.deepEqual(report[sheet][1].slice(0, 2), ["007", "00021"]);
  }
});

test("Bulk remarks preserve hours, departments and shift links and only replace when requested", () => {
  const shifts = [
    ["007", "2025-02-03", "22:00", "06:00", "Packing", "", "night"],
    ["007", "2025-02-04", "15:00", "22:00", "Packing", "RD", "late"],
    ["005", "2025-02-03", "", "", "", "SH"],
    ["005", "2025-02-05", "10:00", "14:00", "", "Leave"],
  ];
  const source = { ...roster, shifts };
  const before = structuredClone(source);
  const args = [
    new Set(["007", "005"]),
    { from: "2025-02-02", to: "2025-02-05" },
    [1, 2],
  ];
  const plan = planRemarks(source, " SH ", ...args);
  assert.deepEqual(plan.dates, ["2025-02-03", "2025-02-04"]);
  assert.deepEqual(plan.skipped, { existing: 0, remarks: 1, unchanged: 1 });
  assert.deepEqual(plan.changes, {
    people: roster.employees,
    shifts: [
      [
        shifts[0],
        ["007", "2025-02-03", "22:00", "06:00", "Packing", "SH", "night"],
      ],
      [null, ["005", "2025-02-04", "", "", "", "SH"]],
    ],
  });
  assert.equal(plan.conflict, false);
  assert.equal(planRemarks(plan.next, "SH", ...args).changes.shifts.length, 0);
  const replace = planRemarks(plan.next, "SH", ...args, true);
  assert.equal(replace.replacements, 1);
  assert.deepEqual(replace.changes.shifts, [
    [
      shifts[1],
      ["007", "2025-02-04", "15:00", "22:00", "Packing", "SH", "late"],
    ],
  ]);
  assert.deepEqual(replace.next.shifts[3], shifts[3]);
  assert.deepEqual(source, before);
  assert.equal(planRemarks(source, "   ", ...args, true).changes, undefined);
  assert.equal(
    planRemarks(source, "Training", ...args).changes.shifts[0][1][5],
    "Training",
  );
});
