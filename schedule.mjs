import { clock, day } from "./excel.mjs";
import { localDay, stamp } from "./hours.mjs";

const headers = {
  id: ["employeeid", "employeeno", "empid", "badge", "id"],
  date: ["date", "workdate", "shiftdate"],
  start: ["shiftstart", "start", "schedulestart", "starttime"],
  end: ["shiftend", "end", "scheduleend", "endtime"],
  unpaid: ["unpaidminutes", "unpaidmin", "breakminutes", "unpaid"],
  rest: ["restday", "dayoff", "rest"],
};
const text = (value) => String(value ?? "").trim();
function scheduleHeader(row) {
  const map = {};
  for (const [key, aliases] of Object.entries(headers)) {
    const matches = [];
    row.forEach((value, j) => {
      const label = text(value)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      if (aliases.includes(label)) matches.push(j);
    });
    if (matches.length) map[key] = matches;
  }
  if (!["id", "start", "end", "unpaid"].every((key) => map[key])) return null;
  if (Object.values(map).some((m) => m.length > 1))
    throw Error("Use each schedule column only once.");
  return Object.fromEntries(
    Object.entries(map).map(([k, indexes]) => [k, indexes[0]]),
  );
}

function scheduleDate(v) {
  if (!text(v) || text(v) === "*") return "*";
  if (!(v instanceof Date) && !/^\d{4}-\d{2}-\d{2}$/.test(text(v)))
    throw Error("Use YYYY-MM-DD or an Excel date.");
  const date = day(v, "MDY");
  if (date < "2000-01-01") throw Error("Check schedule date.");
  return date;
}
function timeInMinutes(v) {
  const [hour, minute, seconds] = clock(v).split(":").map(Number);
  if (seconds) throw Error("Shift boundaries must be whole minutes.");
  return hour * 60 + minute;
}
function checkedPlan({ start, end, unpaid }) {
  if (
    !Number.isInteger(start) ||
    start < 0 ||
    start >= 1440 ||
    !Number.isInteger(end) ||
    end <= start ||
    end - start >= 1440
  )
    throw Error("Enter distinct shift times less than 24 hours apart.");
  if (!Number.isInteger(unpaid) || unpaid < 0 || unpaid >= end - start)
    throw Error(
      "Unpaid minutes must be a whole number from zero to less than the shift length.",
    );
  return { start, end, unpaid };
}
function readPlan(get) {
  const rest = text(get("rest")).toLowerCase();
  const unpaid = text(get("unpaid"));
  if (["yes", "true", "y", "1", "rd"].includes(rest)) {
    if (text(get("start")) || text(get("end")) || (unpaid && unpaid !== "0"))
      throw Error("Leave shift times and unpaid minutes blank on rest days.");
    return null;
  }
  if (!["", "no", "false", "n", "0"].includes(rest))
    throw Error("Set Rest day to Yes or No.");
  if (!/^\d+$/.test(unpaid))
    throw Error("Enter unpaid minutes, including 0 for a fully paid shift.");
  const start = timeInMinutes(get("start")),
    end = timeInMinutes(get("end"));
  return checkedPlan({
    start,
    end: end < start ? end + 1440 : end,
    unpaid: Number(unpaid),
  });
}

// A dated rest day is a deliberate null that overrides a recurring shift.
export function scheduleFor(plans, date) {
  return plans.has(date) ? plans.get(date) : plans.get("*");
}

export function readSchedules(sheets) {
  let tab;
  for (const sheet of sheets) {
    const index = sheet.rows.findIndex((row) => row && scheduleHeader(row));
    if (index < 0) continue;
    if (tab) throw Error("Provide only one worksheet containing schedules.");
    tab = { rows: sheet.rows, index, map: scheduleHeader(sheet.rows[index]) };
  }
  if (!tab)
    throw Error(
      "Expected Employee ID, Shift start, Shift end and Unpaid minutes columns.",
    );
  const byId = new Map();
  let count = 0;
  tab.rows.forEach((row, i) => {
    if (i <= tab.index || !row.some((value) => text(value))) return;
    const get = (k) => row[tab.map[k]];
    try {
      const code = text(get("id"));
      if (!code) throw Error("Missing Employee ID.");
      const date = scheduleDate(get("date"));
      const plans = byId.get(code) ?? new Map();
      if (plans.has(date))
        throw Error("Duplicate schedule for this Employee ID and date.");
      plans.set(date, readPlan(get));
      byId.set(code, plans);
      count++;
    } catch (error) {
      throw Error("Schedule row " + (i + 1) + ": " + error.message);
    }
  });
  if (!count) throw Error("No schedules found below the header.");
  for (const [id, plans] of byId) {
    for (const [date, plan] of plans) {
      if (date === "*" || !plan) continue;
      const prev = scheduleFor(plans, localDay(stamp(date, -1440)));
      const next = scheduleFor(plans, localDay(stamp(date, 1440)));
      if (
        (prev && prev.end > 1440 + plan.start) ||
        (next && plan.end > 1440 + next.start)
      )
        throw Error("Overlapping schedules for " + id + " near " + date + ".");
    }
  }
  return { byId, count };
}

export function scheduleProfiles(codes, schedules, defaultPlan) {
  let fallback;
  if (schedules == null) {
    if (!defaultPlan)
      throw Error("Set a default shift or choose a schedule file.");
    fallback = checkedPlan(defaultPlan);
  }
  const unique = new Set(Array.from(codes, text));
  return Array.from(unique, (code, i) => {
    if (!code) throw Error("Missing Employee ID.");
    const plans = fallback
      ? new Map([["*", fallback]])
      : schedules.byId.get(code);
    if (!plans) throw Error("Missing schedule for Employee ID " + code + ".");
    return {
      id: i + 1,
      code,
      scheduleByDate: plans,
      records: {},
      requests: [],
    };
  });
}
