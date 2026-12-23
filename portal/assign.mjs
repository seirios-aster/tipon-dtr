import { newDates } from "../admin.mjs";
import { localDay, stamp, weekday } from "../hours.mjs";

import { calendarLimit } from "./roster.mjs";

const key = (id, date) => JSON.stringify([id, date]);
export function planShifts(
  roster,
  template,
  selected,
  range,
  weekdays,
  replace,
  includeRestDays = false,
) {
  return planAssignments(roster, selected, range, weekdays, {
    template,
    replace,
    includeRestDays,
  });
}

export function planRemarks(
  roster,
  remark,
  selected,
  range,
  weekdays,
  replace = false,
) {
  return planAssignments(roster, selected, range, weekdays, {
    remark: remark.trim(),
    replace,
  });
}

function shiftUpdate(id, day, old, { template, includeRestDays, replace }) {
  const same =
    old?.[2] === template.starts &&
    old[3] === template.ends &&
    (old[6] || null) === (template.id || null);
  const action =
    old?.[5] && !(includeRestDays && old[5].trim().toUpperCase() === "RD")
      ? "Keep remark"
      : same
        ? "Unchanged"
        : old?.[2]
          ? replace
            ? "Replace"
            : "Keep shift"
          : "Assign";
  const row = [
    id,
    day,
    template.starts,
    template.ends,
    old?.[4] || "",
    old?.[5] || "",
    ...(template.id ? [template.id] : []),
  ];
  return { action, row };
}

function remarkUpdate(id, day, old, { remark, replace }) {
  const before = old?.[5]?.trim();
  if (before === remark) return { action: "Unchanged" };
  if (before && !replace) return { action: "Keep remark" };
  // Copy the stored row verbatim, including custom hours and the optional template link.
  const row = old ? [...old] : [id, day, "", "", "", ""];
  row[5] = remark;
  return { action: before ? "Replace" : "Assign", row };
}

function planAssignments(roster, selected, range, weekdays, operation) {
  const { template, remark } = operation;
  const update = template ? shiftUpdate : remarkUpdate;
  const span = newDates(range);
  const dates = span.filter((day) => weekdays.includes(weekday(day)));
  const people = roster.employees.filter(([id]) => selected.has(id));
  if (!span.length)
    return {
      dates,
      error:
        !range?.from || !range.to
          ? "Choose a start and end date."
          : range.to < range.from
            ? "End date must be on or after the start date."
            : "Choose a shorter date range.",
    };
  if (!dates.length)
    return {
      dates,
      error: "Choose a weekday that falls within this date range.",
    };
  if (!template && !remark) return { dates, error: "Enter a remark." };
  if (!people.length)
    return {
      dates,
      error: "Select employees to see how many assignments will be made.",
    };
  if (dates.length * people.length > calendarLimit)
    return {
      dates,
      error: "Select fewer dates or employees for this assignment.",
    };
  const calendar = new Map(
    roster.shifts.map((row) => [key(row[0], row[1]), row]),
  );
  const preview = [],
    shifts = [];
  let replacements = 0;
  const skipped = { existing: 0, unchanged: 0, remarks: 0 };
  for (const [id, name] of people) {
    for (const day of dates) {
      const old = calendar.get(key(id, day));
      const { action, row } = update(id, day, old, operation);
      const changed = action === "Assign" || action === "Replace";
      if (changed) {
        if (action === "Replace") replacements++;
        shifts.push([old ?? null, row]);
        calendar.set(key(id, day), row);
      } else if (action === "Keep shift") skipped.existing++;
      else if (action === "Keep remark") skipped.remarks++;
      else skipped.unchanged++;
      preview.push({ id, name, day, old, action, changed });
    }
  }
  const conflict = template
    ? checkOverlaps(preview, calendar, template)
    : false;
  // A subset can be assigned for longer than the full directory fits on screen.
  const maxDays = Math.floor(calendarLimit / roster.employees.length);
  const display =
    span.length > maxDays ? { from: span[0], to: span[maxDays - 1] } : range;
  return {
    display,
    dates,
    skipped,
    preview,
    replacements,
    conflict,
    changes: template ? { template, people, shifts } : { people, shifts },
    next: { ...roster, shifts: [...calendar.values()] },
  };
}

function checkOverlaps(preview, calendar, template) {
  let conflict = false;
  for (const item of preview) {
    if (!item.changed) continue;
    const { id, day } = item;
    const prev = calendar.get(key(id, localDay(stamp(day, -1440))));
    const next = calendar.get(key(id, localDay(stamp(day, 1440))));
    if (
      (prev?.[2] && prev[3] < prev[2] && prev[3] > template.starts) ||
      (next?.[2] && template.ends < template.starts && template.ends > next[2])
    ) {
      item.action = "Overlap";
      conflict = true;
    }
  }
  return conflict;
}
