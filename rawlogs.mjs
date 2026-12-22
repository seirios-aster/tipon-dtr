import Papa from "papaparse";
import { scanTokens } from "./comparison.mjs";
import { day, readRegister, reportHeader } from "./excel.mjs";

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

// A standalone A–G report has the repeated headers from Froneri, without the
// schedule or computed columns of a completed register. Use only raw punches.
// IDs on the block cover adjacent context dates whose column A is blank.
export function readBiometricReport(sheets) {
  if (sheets.length !== 1) return null;
  const { rows } = sheets[0];
  const text = (v) => String(v ?? "").trim();
  if (!rows.some(reportHeader) || rows.some((r) => r?.slice(7).some(text)))
    return null;
  const scans = [["Employee ID", "Timestamp"]],
    lines = [null];
  let id = "";
  const ids = new Set();
  rows.forEach((r, i) => {
    if (!r) return;
    const line = i + 1;
    if (reportHeader(r)) {
      id = text(rows[i - 5]?.[0]);
      if (!id || ids.has(id))
        throw Error(
          "Missing or repeated employee ID five rows above RAWLOGS row " +
            line +
            ".",
        );
      ids.add(id);
      return;
    }
    const dated = r[1] instanceof Date || /^\d{4}-\d\d-\d\d$/.test(text(r[1]));
    if (!dated) {
      if (text(r[6]) || (text(r[0]) && !reportHeader(rows[i + 5])))
        throw Error(
          "Check the employee block or date on report row " +
            line +
            ". Use Excel dates or YYYY-MM-DD.",
        );
      return;
    }
    if (!id || (text(r[0]) && text(r[0]) !== id))
      throw Error("Check the employee ID on report row " + line + ".");
    const date = day(r[1], "MDY");
    for (const time of scanTokens(r[6])) {
      if (!/^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time))
        throw Error("Invalid RAWLOGS time on report row " + line + ".");
      scans.push([id, date + " " + time]);
      lines.push(line);
      if (scans.length > 10001)
        throw Error("Split the report into batches of up to 10,000 scans.");
    }
  });
  if (scans.length === 1) throw Error("No punches found in RAWLOGS column G.");
  return { scans, lines };
}
