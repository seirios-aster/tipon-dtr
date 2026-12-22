import { z } from "zod";
import { clock, day, detect } from "./excel.mjs";
import { isClockLog, processMaster } from "./master.mjs";

const text = (v) => String(v ?? "").trim();
const code = (v) => text(v).toUpperCase();
const nonempty = (row) => row?.some(text);
export const deviceRows = (sheet) => sheet.deviceRows ?? sheet.rows;

function guess(row) {
  const found = detect(row);
  // These names vary by scanner. They are suggestions the user can change.
  for (const [key, pattern] of [
    ["id", /^(badge (id|no)|pin|employee code|person id|user no)$/i],
    [
      "timestamp",
      /^(scan time|punch|check time|attendance time|log time|punch date time)$/i,
    ],
    ["event", /^(direction|in.out|punch state|movement)$/i],
    ["date", /^(scan date|punch date)$/i],
  ]) {
    if (found[key] != null) continue;
    const i = row.findIndex((v) => pattern.test(text(v)));
    if (i >= 0) found[key] = String(i);
  }
  return found;
}

export function deviceDefaults(rows, first) {
  if (first == null) {
    const header = rows.findIndex((r) => {
      if (!r) return false;
      const fields = guess(r);
      return fields.id != null && fields.timestamp != null;
    });
    first =
      header >= 0 ? header + 2 : Math.max(1, rows.findIndex(nonempty) + 1);
  }
  const fields = guess(rows[first - 2] || []);
  return {
    first,
    id: fields.id ?? "",
    timestamp: fields.timestamp ?? "",
    date: fields.date ?? "",
    event: fields.event ?? "",
    inCode: "IN",
    outCode: "OUT",
    order: "ISO",
  };
}

// Preserve the one-click path for the existing two-column template. Other
// device layouts go through the preview, including non-ISO text dates.
export function standardLog(sheets) {
  if (!isClockLog(sheets)) return null;
  const sheet = sheets[0];
  if (
    !sheet.rows
      .slice(1)
      .every(
        (row) =>
          row.length === 2 &&
          (row[1] instanceof Date ||
            /^\d{4}-\d\d-\d\d[ T]\d{1,2}:\d\d(:\d\d)?$/.test(text(row[1]))),
      )
  )
    return null;
  const lines = sheet.deviceRows?.flatMap((row, i) =>
    nonempty(row) ? [i + 1] : [],
  );
  return { standard: true, scans: sheet.rows, lines };
}

export function looksUnlabeled(sheets) {
  if (sheets.length !== 1) return false;
  const rows = deviceRows(sheets[0]);
  const { first, id, timestamp, date, event } = deviceDefaults(rows);
  if (!id || !timestamp || event) return false;
  // An unfamiliar column could contain manually mapped IN / OUT events.
  // Preserve the existing labeled-file path unless every column is known.
  const fields = rows[first - 2];
  const known = new Set([id, timestamp, date, guess(fields).terminal]);
  return (
    fields.every((_, i) => known.has(String(i))) &&
    rows.every((row, i) => i < first - 1 || row.length <= fields.length)
  );
}

const index = z.string().regex(/^\d+$/, "Choose a column.");
const optional = z.union([index, z.literal("")]);
export const deviceSchema = z
  .object({
    first: z.number({ error: "Choose the first scan row." }).int().positive(),
    id: index,
    timestamp: index,
    date: optional,
    event: optional,
    order: z.enum(["ISO", "MDY", "DMY"]),
    inCode: z.string(),
    outCode: z.string(),
  })
  .superRefine((map, ctx) => {
    const used = new Set();
    for (const key of ["id", "timestamp", "date", "event"]) {
      if (!map[key]) continue;
      if (used.has(map[key]))
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Choose a different column for each field.",
        });
      used.add(map[key]);
    }
    if (
      map.event &&
      (!code(map.inCode) ||
        !code(map.outCode) ||
        code(map.inCode) === code(map.outCode))
    )
      ctx.addIssue({
        code: "custom",
        path: ["outCode"],
        message: "Enter distinct IN and OUT codes.",
      });
  });

// Use Philippine wall time directly. Reject ambiguous text dates until an
// order is chosen, and reject timezone suffixes or incomplete timestamps.
function timestamp(dateValue, timeValue, order) {
  const split = dateValue !== undefined;
  const date = split ? dateValue : timeValue;
  const datePart =
    /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})$/;
  const timePart = /^\d{1,2}:\d\d(?::\d\d)?(?:\s*(?:AM|PM))?$/i;
  const parts = split
    ? [text(date), text(timeValue)]
    : text(date).split(/[T ](.+)/);
  if (!(date instanceof Date)) {
    if (!datePart.test(parts[0]))
      throw Error("Check the date and time columns.");
    if (order === "ISO" && !/^\d{4}/.test(parts[0]))
      throw Error("Choose a text date order for this file.");
  }
  if (
    !(timeValue instanceof Date) &&
    !(
      split &&
      typeof timeValue === "number" &&
      timeValue >= 0 &&
      timeValue < 1
    ) &&
    !timePart.test(parts[1])
  )
    throw Error("Use a time like 08:15 or 08:15:30.");
  return day(date, order) + " " + clock(timeValue);
}

export function deviceInput(sheet, settings) {
  const map = deviceSchema.parse(settings);
  const rows = deviceRows(sheet);
  const punches = [["Employee ID", "Timestamp"]],
    lines = [null],
    directions = [null];
  for (let i = map.first - 1; i < rows.length; i++) {
    const row = rows[i];
    if (!nonempty(row)) continue;
    if (punches.length > 10000)
      throw Error("Split this export into batches of up to 10,000 scans.");
    try {
      const id = text(row[map.id]);
      if (!id || row[map.id] instanceof Date)
        throw Error("Check the employee ID.");
      const time = timestamp(
        map.date ? (row[map.date] ?? null) : undefined,
        row[map.timestamp],
        map.order,
      );
      let direction = null;
      if (map.event) {
        const value = code(row[map.event]);
        if (value === code(map.inCode)) direction = "in";
        else if (value === code(map.outCode)) direction = "out";
        else throw Error("Unrecognized direction. Check the IN and OUT codes.");
      }
      punches.push([id, time]);
      lines.push(i + 1);
      directions.push(direction);
    } catch (e) {
      throw Error("Scan row " + (i + 1) + ". " + e.message);
    }
  }
  return {
    clockLog: punches,
    sourceLines: lines,
    directions,
    deviceSheet: sheet.name,
  };
}
export function readDevice(sheet, settings, master, config) {
  const {
    clockLog: punches,
    sourceLines: lines,
    directions,
  } = deviceInput(sheet, settings);
  const data = processMaster(punches, master, config, lines, directions);
  return {
    ...data,
    deviceSheet: sheet.name,
    labeled: directions.some(Boolean),
  };
}
