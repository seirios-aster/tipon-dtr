import { masterSheets, newDates } from "../admin.mjs";
import { readMaster } from "../master.mjs";
import { localDay, stamp } from "../hours.mjs";

export const calendarLimit = 10049;
const key = (row, kind) =>
  kind === "shifts" ? JSON.stringify([row[0], row[1]]) : row[0];
const index = (rows, kind) => new Map(rows.map((row) => [key(row, kind), row]));

export function rosterView(roster, client, range, forProcessing = false) {
  if (!roster.employees.length) return {};
  const dates = [...new Set(roster.shifts.map((s) => s[1]))].sort();
  const days = range?.from
    ? newDates(range)
    : dates.length
      ? dates
      : [localDay(Date.now())];
  // Adjacent shifts compete for early arrivals and late exits. Preserve those
  // rows in the review snapshot, but report only the requested work dates.
  if (forProcessing && range?.from && days.length) {
    const first = localDay(stamp(range.from, -2880)),
      last = localDay(stamp(range.to, 2880));
    const extra = new Set(
      roster.shifts
        .filter(
          ([, day, start]) =>
            start &&
            day >= first &&
            day <= last &&
            (day < range.from || day > range.to),
        )
        .map((r) => r[1]),
    );
    days.push(...extra);
    days.sort();
  }
  if (!days.length || days.length * roster.employees.length > calendarLimit)
    return {
      problem:
        "Choose a shorter date range to display up to 10,049 employee shifts.",
    };
  const rates = index(roster.rates),
    shifts = index(roster.shifts, "shifts");
  const sheets = masterSheets(null, client);
  for (const [id, name, position] of roster.employees) {
    const rate = rates.get(id);
    sheets.Employees.push([
      id,
      name,
      client,
      position,
      rate?.[1] ?? "",
      rate?.[2] ?? "",
    ]);
    for (const date of days)
      sheets.Schedules.push(
        shifts.get(JSON.stringify([id, date])) || [id, date, "", "", "", ""],
      );
  }
  try {
    return {
      master: readMaster(
        Object.entries(sheets).map(([name, rows]) => ({ name, rows })),
        client,
      ),
    };
  } catch {
    return {
      problem:
        "Could not load these shifts. Check the dates and employee directory.",
    };
  }
}

// Keep absent people, other dates and hidden rates intact during edits/imports.
export function rosterEdit(roster, master, admin, employee, importing = false) {
  const { Employees, Schedules } = masterSheets(master, "");
  const people = Employees.slice(1).filter(
    (r) => !employee || employee === r[0],
  );
  const edits = {
    employees: people.map(([id, name, , position]) => [id, name, position]),
    shifts: Schedules.slice(1).filter((r) => !employee || employee === r[0]),
    rates: admin
      ? people.map(([id, , , , rate, note]) => [id, String(rate ?? ""), note])
      : [],
  };
  const changes = {},
    next = { ...roster };
  for (const kind of Object.keys(edits)) {
    const rows = index(roster[kind], kind);
    changes[kind] = [];
    for (const row of edits[kind]) {
      const k = key(row, kind),
        previous = rows.get(k);
      if (
        importing &&
        kind === "employees" &&
        !master.days.length &&
        previous &&
        !row[2]
      )
        row[2] = previous[2];
      if (
        !previous &&
        kind === "shifts" &&
        row.slice(2).every((x) => !x) &&
        !importing
      )
        continue;
      if (kind === "rates" && !row[1] && !row[2] && (!previous || importing))
        continue;
      if (JSON.stringify(previous) === JSON.stringify(row)) continue;
      changes[kind].push([previous || null, row]);
      rows.set(k, row);
    }
    next[kind] = [...rows.values()];
  }
  const renamed = new Set(
    changes.employees
      .filter(([prev, row]) => prev && prev[1] !== row[1])
      .map(([, row]) => row[0]),
  );
  next.rates = next.rates.map((row) =>
    renamed.has(row[0]) && row[1]
      ? [row[0], row[1], "Verify rate after name change"]
      : row,
  );
  return { changes, next };
}
