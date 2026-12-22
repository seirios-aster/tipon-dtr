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

import { planShifts } from "./assign.mjs";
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
