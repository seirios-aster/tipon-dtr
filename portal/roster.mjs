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
  for (const [id, name, position, memberId] of roster.employees) {
    const rate = rates.get(id);
    sheets.Employees.push([
      id,
      name,
      client,
      position,
      rate?.[1] ?? "",
      rate?.[2] ?? "",
      memberId ?? "",
    ]);
    for (const date of days)
      sheets.Schedules.push(
        shifts.get(JSON.stringify([id, date])) || [id, date, "", "", "", ""],
      );
  }
  try {
    const master = readMaster(
      Object.entries(sheets).map(([name, rows]) => ({ name, rows })),
      client,
    );
    const templates = new Map();
    for (const t of roster.templates || []) {
      const hours = t.starts + "-" + t.ends;
      templates.set(hours, templates.has(hours) ? null : t);
      templates.set(t.id, t);
    }
    for (const r of master.entries) {
      if (!r.scheduled) continue;
      const shift = shifts.get(JSON.stringify([r.id, r.date]));
      const t = templates.get(shift[6] || shift[2] + "-" + shift[3]);
      if (t?.schedule_id && t.starts === shift[2] && t.ends === shift[3])
        r.scheduleId = t.schedule_id;
    }
    return { master };
  } catch {
    return {
      problem:
        "Could not load these shifts. Check the dates and employee directory.",
    };
  }
}

// Reject cross-links before preview and again before saving. A legacy list
// can omit Member ID but cannot remove a previously linked number.
export function validateLinks(roster, master) {
  const byDevice = index(roster.employees);
  const byMember = new Map(
    roster.employees.filter((r) => r[3]).map((r) => [r[3], r[0]]),
  );
  for (const [id, { memberId }] of master.people) {
    if (!memberId) continue;
    const current = byDevice.get(id)?.[3];
    if (current && current !== memberId)
      throw Error(
        "Biometric No. " +
          id +
          " is already linked to another Member ID. Check the employee record before importing.",
      );
    if (byMember.has(memberId) && byMember.get(memberId) !== id)
      throw Error(
        "Member ID " +
          memberId +
          " is already linked to another biometric number.",
      );
  }
}

// Keep absent people, other dates and hidden rates intact during edits/imports.
export function rosterEdit(roster, master, admin, employee, importing = false) {
  if (importing) validateLinks(roster, master);
  const { Employees, Schedules } = masterSheets(master, "");
  const people = Employees.slice(1).filter(
    (r) => !employee || employee === r[0],
  );
  const edits = {
    employees: people.map(([id, name, , position, , , member]) =>
      member ? [id, name, position, member] : [id, name, position],
    ),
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
        kind === "shifts" &&
        previous?.[6] &&
        previous[2] === row[2] &&
        previous[3] === row[3]
      )
        row.push(previous[6]);
      if (kind === "employees" && previous?.[3] && !row[3])
        row.push(previous[3]);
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
  // A dependent edit still needs to match the same person if someone
  // changed a member link since the directory was opened.
  const checkIds = new Set(
    [...changes.shifts, ...changes.rates].map(([, row]) => row[0]),
  );
  for (const [, row] of changes.employees) checkIds.delete(row[0]);
  if (checkIds.size)
    changes.people = roster.employees.filter(([id]) => checkIds.has(id));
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
