import Papa from "papaparse";
import { scheduleFor } from "./schedule.mjs";
import { localDay, planned, stamp } from "./hours.mjs";

const requireRow = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
export function parseScans(csv, employees, now) {
  requireRow(typeof csv === "string" && csv.trim(), "Select a CSV file.");
  const { data, errors, meta } = Papa.parse(csv, {
    header: true,
    skipEmptyLines: "greedy",
    delimiter: ",",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  requireRow(
    !errors.length &&
      ["employee_id", "timestamp", "event"].every((k) =>
        meta.fields.includes(k),
      ) &&
      meta.fields.every((k) =>
        ["employee_id", "timestamp", "event", "terminal"].includes(k),
      ),
    "Use the template columns and comma-separated values.",
  );
  requireRow(
    data.length > 0 && data.length <= 10000,
    "Include 1 to 10,000 scans.",
  );
  // Stage changes until every record in the file has passed validation.
  const byCode = new Map(
    employees.map((e) => [e.code, { ...e, records: { ...e.records } }]),
  );
  const scans = data
    .map((row, i) => {
      const line = "Row " + (i + 2) + ": ";
      const employee = byCode.get(row.employee_id.trim());
      requireRow(employee, line + "unknown employee ID. Check the roster.");
      const text = row.timestamp.trim().replace("T", " ");
      const at = Date.parse(text.replace(" ", "T") + "+08:00");
      requireRow(
        /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(text) &&
          Number.isFinite(at) &&
          localDay(at) === text.slice(0, 10) &&
          at <= now &&
          at >= stamp("2000-01-01"),
        line + "enter a valid past Philippine timestamp.",
      );
      const type = row.event.trim().toUpperCase();
      requireRow(
        ["IN", "OUT", "BREAK_START", "BREAK_END"].includes(type),
        line + "invalid event.",
      );
      const terminal = row.terminal?.trim() || "";
      requireRow(terminal.length <= 80, line + "terminal name too long.");
      return { employee, line, event: { type, at, terminal } };
    })
    .sort((a, b) => a.event.at - b.event.at);
  const open = new Map(),
    result = [],
    seen = new Map();
  let duplicates = 0;
  for (const { employee: e, line, event } of scans) {
    const { type, at } = event;
    const key = e.id + "_" + at;
    if (seen.has(key)) {
      requireRow(
        JSON.stringify(seen.get(key)) === JSON.stringify(event),
        line + "conflicting scans at the same time.",
      );
      duplicates++;
      continue;
    }
    seen.set(key, event);
    const current = open.get(e.id);
    if (type === "IN") {
      requireRow(!current, line + "missing OUT before next IN.");
      open.set(e.id, { start: at, breaks: [], scans: [event] });
      continue;
    }
    requireRow(current, line + "missing IN for employee " + e.code + ".");
    current.scans.push(event);
    const last = current.breaks.at(-1);
    const paused = last?.length === 1;
    if (type === "BREAK_START") {
      requireRow(!paused, line + "missing BREAK_END.");
      current.breaks.push([at]);
      continue;
    }
    if (type === "BREAK_END") {
      requireRow(paused, line + "missing BREAK_START.");
      last.push(at);
      continue;
    }
    requireRow(
      !paused && at - current.start < 86400000,
      line + "close breaks and check shift length (under 24 hours).",
    );
    open.delete(e.id);
    const date = localDay(current.start);
    const previous = e.records[date];
    if (
      previous?.scans &&
      JSON.stringify(previous.scans) === JSON.stringify(current.scans)
    ) {
      duplicates += current.scans.length;
      continue;
    }
    requireRow(
      !previous &&
        !e.requests.some((q) => q.date === date && q.status === "Pending"),
      line +
        "record or pending request already exists for " +
        e.code +
        " on " +
        date +
        ".",
    );
    requireRow(
      !Object.values(e.records).some(
        (r) => r.start < at && (r.end ?? now) > current.start,
      ),
      line + "overlaps another record.",
    );
    const plan = e.scheduleByDate
      ? scheduleFor(e.scheduleByDate, date)
      : e.plans?.some((p) => p.from <= date)
        ? planned(e, date)
        : undefined;
    requireRow(
      plan !== undefined,
      line + "assign a schedule for " + e.code + " on " + date + ".",
    );
    const record = { ...current, plan, end: at, imported: now };
    e.records[date] = record;
    result.push({ id: e.id, date, record });
  }
  requireRow(
    !open.size,
    "Missing OUT. Include complete shifts, including the next day for overnight work.",
  );
  for (const e of employees)
    Object.assign(e.records, byCode.get(e.code).records);
  return { result, duplicates };
}
