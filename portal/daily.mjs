import { day, clock } from "../excel.mjs";
import { processMaster } from "../master.mjs";
import { rosterView } from "./roster.mjs";
import { stamp, localDay } from "../hours.mjs";

const key = (id, date) => id + "@" + date;
const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const start = (date, time) => stamp(date, mins(time)) / 60000;

export function shiftChanges(roster, edits) {
  const byDay = new Map(roster.shifts.map((r) => [key(r[0], r[1]), r]));
  const ids = new Set();
  const shifts = edits.map(({ id, date, shift, fields }) => {
    ids.add(id);
    const k = key(id, date),
      old = byDay.get(k);
    const row = [
      id,
      date,
      shift?.starts ?? fields?.start ?? "",
      shift?.ends ?? fields?.end ?? "",
      fields?.department ?? old?.[4] ?? "",
      fields?.remark ?? old?.[5] ?? "",
      ...(shift ? [shift.id] : []),
    ];
    if (
      fields &&
      !fields.detach &&
      !shift &&
      old?.[6] &&
      row[2] === old[2] &&
      row[3] === old[3]
    )
      row.push(old[6]);
    byDay.set(k, row);
    return [old ?? null, row];
  });
  const people = roster.employees.filter(([id]) => ids.has(id));
  const changes = { people, shifts };
  if (edits.length === 1 && edits[0].shift) changes.template = edits[0].shift;
  return { changes, next: { ...roster, shifts: [...byDay.values()] } };
}

function suggest(roster, punches, rows, grace) {
  const shifts = roster.templates || [];
  const options = new Map();
  for (const [id, scans] of punches) {
    for (let i = 0; i + 1 < scans.length; i++) {
      const a = scans[i],
        b = scans[i + 1];
      const k = key(id, a.date),
        row = rows.get(k);
      if (
        !row ||
        row.scheduled ||
        row.remark ||
        a.dir === "out" ||
        b.dir === "in" ||
        b.minute <= a.minute ||
        b.minute - a.minute >= 1440
      )
        continue;
      for (const shift of shifts) {
        const x = start(a.date, shift.starts),
          y =
            start(a.date, shift.ends) + (shift.ends < shift.starts ? 1440 : 0);
        if (
          a.minute < x - 120 ||
          a.minute > x + grace ||
          Math.abs(b.minute - y) > 120 ||
          a.minute >= y ||
          b.minute <= x
        )
          continue;
        if (!options.has(k)) options.set(k, []);
        options.get(k).push({ id, date: a.date, shift, a, b, x, y });
      }
    }
  }
  // Never suggest two shifts using the same punch, or overlapping shifts.
  const boundaries = new Map();
  for (const [id, date, s, e] of roster.shifts) {
    if (!s) continue;
    boundaries.set(key(id, date), {
      x: start(date, s),
      y: start(date, e) + (e < s ? 1440 : 0),
    });
  }
  for (const [k, choices] of options)
    if (choices.length === 1 && choices[0].shift.schedule_id)
      boundaries.set(k, choices[0]);
  const accepted = [];
  for (const row of [...boundaries.values()].sort((a, b) => a.x - b.x)) {
    if (!row.id) continue;
    const { id, date } = row;
    const adjacent = (n) =>
      boundaries.get(key(id, localDay(stamp(date, n * 1440))));
    const before = adjacent(-1),
      after = adjacent(1);
    if (
      before?.y > row.x ||
      after?.x < row.y ||
      before?.b === row.a ||
      after?.a === row.b
    )
      continue;
    accepted.push(row);
  }
  return accepted;
}

export function dailyPlan(roster, input, config) {
  const punches = new Map(),
    dates = [];
  for (const [i, [id, time]] of input.clockLog.entries()) {
    if (!i) continue;
    const date = day(time, "ISO"),
      at = clock(time),
      code = String(id).trim();
    if (!punches.has(code)) punches.set(code, []);
    punches.get(code).push({
      id: code,
      date,
      at,
      minute: start(date, at),
      dir: input.directions?.[i],
      punchIndex: i,
    });
    dates.push(date);
  }
  if (!dates.length) throw Error("No biometric scans found.");
  dates.sort();
  for (const list of punches.values())
    list.sort((a, b) => a.minute - b.minute || a.at.localeCompare(b.at));
  const range = config.range.from
    ? config.range
    : { from: dates[0], to: dates.at(-1) };
  const settings = { ...config, range };
  function preview(source) {
    const { master, problem } = rosterView(source, config.name, range, true);
    if (!master)
      throw Error(problem || "Check the employee list and cutoff dates.");
    const result = processMaster(
      input.clockLog,
      master,
      settings,
      input.sourceLines,
      input.directions,
    );
    if (input.deviceSheet) {
      result.deviceSheet = input.deviceSheet;
      result.labeled = !!input.directions?.some(Boolean);
    }
    return { master, result };
  }
  const actual = preview(roster);
  const rows = new Map(actual.result.rows.map((r) => [key(r.id, r.date), r]));
  const candidates = suggest(roster, punches, rows, config.grace);
  const suggestions = new Map();
  if (candidates.length) {
    const trial = preview(shiftChanges(roster, candidates).next);
    const matched = new Map(
      trial.result.rows.map((r) => [key(r.id, r.date), r]),
    );
    const linked = new Map(trial.result.scans.map((s) => [s.punchIndex, s]));
    for (const c of candidates) {
      const k = key(c.id, c.date),
        r = matched.get(k);
      if (
        r.paired &&
        !r.note.includes("Repeated minute") &&
        linked.get(c.a.punchIndex)?.target === r.line &&
        linked.get(c.b.punchIndex)?.target === r.line
      )
        suggestions.set(k, c);
    }
  }
  const stored = new Map(roster.shifts.map((s) => [key(s[0], s[1]), s]));
  const groups = new Map();
  const targets = new Map(
    actual.result.scans.map((s) => [s.punchIndex, s.reviewLine ?? s.target]),
  );
  const scansByRow = new Map();
  for (const [id, list] of punches)
    for (const s of list) {
      const line = targets.get(s.punchIndex) ?? rows.get(key(id, s.date))?.line;
      if (!scansByRow.has(line)) scansByRow.set(line, []);
      scansByRow.get(line).push(s);
    }
  for (const [k, r] of rows) {
    if (!groups.has(r.id))
      groups.set(r.id, {
        id: r.id,
        name: r.name,
        days: [],
        count: punches.get(r.id)?.length || 0,
      });
    const old = stored.get(k),
      scans = scansByRow.get(r.line) || [];
    const selected =
      r.scheduled &&
      roster.templates?.find(
        (t) =>
          (old?.[6]
            ? t.id === old[6]
            : t.schedule_id === r.scheduleId && r.scheduleId) &&
          t.starts === old[2] &&
          t.ends === old[3],
      );
    groups
      .get(r.id)
      .days.push({ r, scans, selected, suggestion: suggestions.get(k) });
  }
  const employees = [...groups.values()].sort(
    (a, b) =>
      Number(!a.count) - Number(!b.count) || a.name.localeCompare(b.name),
  );
  return {
    ...actual,
    settings,
    employees,
    suggestions: [...suggestions.values()],
    outside: scansByRow.get(undefined) || [],
  };
}
