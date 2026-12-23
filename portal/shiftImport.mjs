import { z } from "zod";
import { buildBook, clock } from "../excel.mjs";
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time.");
export const schema = z
  .object({
    name: z.string().trim().min(1, "Name this shift.").max(60),
    schedule_id: z
      .string()
      .trim()
      .regex(
        /^([1-9]\d{0,14})?$/,
        "Use a positive shift code of up to 15 digits.",
      )
      .transform((v) => v || null),
    starts: time,
    ends: time,
  })
  .refine((v) => v.starts !== v.ends, {
    path: ["ends"],
    message: "Start and end must differ.",
  });

export const headers = ["Code", "Time In", "Time Out", "Shift name"];
export async function shiftWorkbook() {
  const book = await buildBook({
    Shifts: [headers],
    Examples: [
      headers,
      [35, "0800", "1700", "Day shift"],
      [36, "1200", "2100", "Day shift"],
      [39, "2200", "0700", "Night shift"],
    ],
  });
  for (const sheet of book.worksheets) {
    sheet.getColumn(4).width = 32;
    for (const i of [2, 3]) sheet.getColumn(i).numFmt = "@";
  }
  return book;
}
const text = (v) => String(v ?? "").trim();
function parseTime(value, field) {
  try {
    if (
      (typeof value === "string" && /^\d{3,4}$/.test(value.trim())) ||
      (Number.isInteger(value) && value >= 1 && value <= 2359)
    ) {
      const digits = text(value).padStart(4, "0");
      value = digits.slice(0, 2) + ":" + digits.slice(2);
    }
    if (typeof value === "string" && /^0{1,2}$/.test(value.trim()))
      value = "00:00";
    if (
      typeof value === "string" &&
      !/^\d{1,2}:\d\d(?::00)?\s*(am|pm)?$/i.test(value.trim())
    )
      throw Error();
    if (typeof value === "number" && (value < 0 || value >= 1)) throw Error();
    const time = clock(value);
    if (time.endsWith(":00")) return time.slice(0, 5);
  } catch {}
  throw Error("Use HH:MM for " + field + ".");
}
function key(t) {
  return t.schedule_id || "name:" + t.name.toLowerCase();
}
export function reviewShifts(sheets, templates = []) {
  const sheet =
    sheets.find((s) => s.name.trim().toLowerCase() === "shifts") ||
    (sheets.length === 1 && sheets[0].name.toLowerCase() !== "examples"
      ? sheets[0]
      : null);
  const columns = Array.from(sheet?.rows[0] || [], (v) =>
    text(v).toLowerCase(),
  );
  const indexes = [
    ["shift name"],
    ["code", "shift code"],
    ["time in", "start time"],
    ["time out", "end time"],
  ].map((names) => columns.findIndex((c) => names.includes(c)));
  if (indexes.includes(-1) || columns.length !== 4)
    throw Error(
      "Use the Shifts sheet with these four columns. " +
        headers.join(", ") +
        ".",
    );
  const existing = new Map(templates.map((t) => [key(t), t]));
  const seen = new Map(),
    rows = [],
    added = [];
  sheet.rows.forEach((cells, i) => {
    if (!i || !cells.some(text)) return;
    const [name, code, start, end] = indexes.map((j) => cells[j]);
    const row = {
      number: i + 1,
      name: text(name),
      schedule_id: text(code),
      status: "New",
    };
    rows.push(row);
    try {
      if (cells.slice(4).some(text)) throw Error("Remove extra columns.");
      const result = schema.safeParse({
        name: text(name),
        schedule_id: text(code),
        starts: parseTime(start, "start time"),
        ends: parseTime(end, "end time"),
      });
      if (!result.success) throw Error(result.error.issues[0].message);
      const shift = result.data;
      Object.assign(row, shift);
      const id = key(shift);
      if (seen.has(id))
        throw Error(
          "Duplicate of row " +
            seen.get(id) +
            ". Keep one row per shift code or uncoded name.",
        );
      seen.set(id, row.number);
      const old = existing.get(id);
      if (!old) added.push(shift);
      else if (
        old.name === shift.name &&
        old.starts === shift.starts &&
        old.ends === shift.ends
      )
        row.status = "Exists";
      else
        throw Error(
          "Already saved as " +
            old.name +
            " (" +
            old.starts +
            "–" +
            old.ends +
            "). Check the name, code and hours.",
        );
    } catch (e) {
      row.status = "Check";
      row.error = e.message;
    }
  });
  if (!rows.length)
    throw Error(
      "Add your shifts to the Shifts sheet. Example rows are not imported.",
    );
  if (rows.length > 1000)
    throw Error("Split the file into batches of up to 1,000 shifts.");
  return {
    rows,
    added,
    issues: rows.filter((r) => r.error).length,
    skipped: rows.filter((r) => r.status === "Exists").length,
  };
}
