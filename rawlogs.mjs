import Papa from "papaparse";
import { readRegister } from "./excel.mjs";

const columns = ["Employee ID", "Timestamp", "ALL row"];
export const isRawExtract = (sheets) =>
  sheets.length === 1 &&
  sheets[0].rows[0]?.length === columns.length &&
  columns.every((h, i) => sheets[0].rows[0][i] === h);

// Preserve repeated scans and context dates. Direction is never inferred for the CSV.
export function rawCSV(data) {
  const ids = new Map(data.entries.map((r) => [r.section, r.id]));
  if (!data.evidence.length) throw Error("No dated scans found.");
  return Papa.unparse([
    columns,
    ...data.evidence.map((r) => {
      const id = ids.get(r.section);
      if (
        !/^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/.test(id || "") ||
        r.role === "Invalid time"
      )
        throw Error(
          "Check employee ID and raw scan on ALL row " + r.line + ".",
        );
      return [id, r.date + " " + r.clock, r.line];
    }),
  ]);
}

export function replayScans(rows, template, config) {
  if (!template)
    throw Error(
      "Select the original ALL workbook for schedules and comparison.",
    );
  if (rows.length < 2) throw Error("The RAWLOGS file contains no scans.");
  // Empty every original G value, including context dates, before reading the CSV.
  const sheet = {
    rows: template.sheet.rows.map((row) => {
      if (!(row?.[1] instanceof Date)) return row;
      const copy = row.slice();
      copy[6] = "";
      return copy;
    }),
  };
  for (const [i, row] of rows.entries()) {
    if (!i) continue;
    const [id, stamp, line] = row;
    const m = /^(\d{4}-\d\d-\d\d) ([01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.exec(
      stamp,
    );
    if (
      row.length !== 3 ||
      !m ||
      !/^\d+$/.test(line) ||
      template.context.get(id + "@" + m[1]) !== Number(line)
    )
      throw Error(
        "CSV row " +
          (i + 1) +
          " does not match the employee, date and ALL row in this workbook.",
      );
    const target = sheet.rows[Number(line) - 1];
    target[6] = (target[6] + " " + stamp.slice(11)).trim();
  }
  const data = readRegister(sheet, config);
  if (data.evidence.length !== rows.length - 1)
    throw Error("Some scans could not be assigned to the workbook.");
  return { ...data, fromCSV: true };
}
