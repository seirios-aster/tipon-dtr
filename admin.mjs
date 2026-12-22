import { readMaster } from "./master.mjs";
import { stamp, localDay } from "./hours.mjs";

const clock = (minutes) =>
  String(Math.floor(minutes / 60) % 24).padStart(2, "0") +
  ":" +
  String(minutes % 60).padStart(2, "0");

export function newDates(range) {
  if (!range?.from || !range.to) return [];
  const count = 1 + (stamp(range.to) - stamp(range.from)) / 86400000;
  if (!Number.isInteger(count) || count < 1 || count > 10049) return [];
  return Array.from({ length: count }, (_, i) =>
    localDay(stamp(range.from, i * 1440)),
  );
}

export function shiftFields(row) {
  return {
    date: row.date,
    start: row.scheduled ? clock(row.a) : "",
    end: row.scheduled ? clock(row.a + row.span) : "",
    department: row.department || "",
    remark: row.remark || "",
  };
}
export function employeeFields(master, id, range) {
  const person = master?.people.get(id);
  const schedule = person
    ? master.entries.filter((r) => r.id === id).map(shiftFields)
    : (master?.days || newDates(range)).map((date) => shiftFields({ date }));
  return {
    id: id || "",
    memberId: person?.memberId || "",
    name: person?.name || "",
    position: person?.position || "",
    rate: String(person?.rate ?? ""),
    check: person?.check || "",
    schedule,
  };
}
function scheduleRow(id, s) {
  return [id, s.date, s.start, s.end, s.department, s.remark];
}
export function masterSheets(master, client) {
  const Employees = [
    [
      "Employee ID",
      "Name",
      "Client",
      "Position",
      "Daily rate (PHP)",
      "Rate check",
      "Member ID",
    ],
  ];
  const Schedules = [
    ["Employee ID", "Date", "Shift start", "Shift end", "Department", "Remark"],
  ];
  if (master) {
    for (const [id, p] of master.people)
      Employees.push([
        id,
        p.name,
        client,
        p.position,
        p.rate ?? null,
        p.check || "",
        ...(p.memberId ? [p.memberId] : []),
      ]);
    for (const row of master.entries)
      Schedules.push(scheduleRow(row.id, shiftFields(row)));
  }
  return { Employees, Schedules };
}

// Apply to a fresh copy. Both manual edits and uploaded files must satisfy
// the same ID, coverage and overnight overlap checks.
export function saveEmployee(master, client, original, person) {
  const id = person.id.trim();
  if (original && original !== id)
    throw Error("An existing employee ID cannot change.");
  if (!original && master?.people.has(id))
    throw Error("That employee ID already exists.");
  const sheets = masterSheets(master, client);
  const record = [
    id,
    person.name.trim(),
    client,
    person.position.trim(),
    person.rate === "" ? null : Number(person.rate),
    person.check.trim(),
    person.memberId?.trim() || master?.people.get(id)?.memberId || "",
  ];
  if (original) {
    const i = sheets.Employees.findIndex((r, i) => i > 0 && r[0] === original);
    if (i === -1) throw Error("Employee not found.");
    sheets.Employees[i] = record;
    sheets.Schedules = sheets.Schedules.filter(
      (r, i) => i === 0 || r[0] !== original,
    );
  } else sheets.Employees.push(record);
  if (sheets.Schedules.length + person.schedule.length > 10050)
    throw Error(
      "This master exceeds the workbook row limit. Use a shorter cutoff.",
    );
  for (const day of person.schedule) {
    if (!!day.start !== !!day.end || (day.start && day.start === day.end))
      throw Error("Check both shift times for " + day.date + ".");
    sheets.Schedules.push(scheduleRow(id, day));
  }
  return readMaster(
    Object.entries(sheets).map(([name, rows]) => ({ name, rows })),
    client,
  );
}

// Save one calendar cell without rebuilding an employee or submitting any rates.
export function editShift(master, client, id, date, values) {
  const sheets = masterSheets(master, client);
  const index = sheets.Schedules.findIndex(
    (r, i) => i > 0 && r[0] === id && r[1] === date,
  );
  if (index < 0) throw Error("This work date is no longer available.");
  sheets.Schedules[index] = scheduleRow(id, { ...values, date });
  return readMaster(
    Object.entries(sheets).map(([name, rows]) => ({ name, rows })),
    client,
  );
}
