import { compareRegister } from "./comparison.mjs";
import Papa from "papaparse";
import { stamp, localDay } from "./hours.mjs";
const two = (n) => String(n).padStart(2, "0");
const types = {
  id: [
    "Employee ID",
    "empid",
    "employeeid",
    "biometricno",
    "employee no",
    "personnel no",
    "badge",
    "user id",
    "ac no",
    "enroll no",
    "id",
  ],
  date: ["Date", "workdate", "date", "attendance date"],
  start: ["Time in", "timein", "clockin", "in", "in time", "first in"],
  end: ["Time out", "timeout", "clockout", "out", "out time", "last out"],
  pause: ["Break start", "breakstart", "lunch out"],
  resume: ["Break end", "breakend", "lunch in"],
  timestamp: [
    "Timestamp",
    "timestamp",
    "date time",
    "punch time",
    "datetime",
    "time",
  ],
  event: ["Event", "event", "type", "punch type", "state", "status"],
  terminal: [
    "Terminal",
    "terminal",
    "device",
    "device name",
    "location",
    "site",
  ],
};
const clean = (x) =>
  String(x ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export const columns = (daily) =>
  [
    "id",
    ...(daily
      ? ["date", "start", "end", "pause", "resume"]
      : ["timestamp", "event"]),
    "terminal",
  ].map((k) => [k, types[k][0], !["pause", "resume", "terminal"].includes(k)]);
export function detect(row) {
  const map = {};
  for (const [k, aliases] of Object.entries(types)) {
    const i = row.findIndex((x) => aliases.some((a) => clean(a) === clean(x)));
    if (i >= 0) map[k] = String(i);
  }
  return map;
}
export async function workbook() {
  const Excel = (await import("exceljs")).default;
  return new Excel.Workbook();
}
// Some Open XML writers use explicit SpreadsheetML prefixes (e.g. x:sheet)
// and package-absolute table links. ExcelJS expects bare element names and
// worksheet-relative links. Retry only in memory and leave the file untouched.
async function compatibleXlsx(bytes) {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(bytes);
  if (!zip.file("xl/workbook.xml")) return null;
  const parts = zip.file(
    /^xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+|tables\/table\d+)\.xml$/,
  );
  let changed = false;
  for (const part of parts) {
    const xml = await part.async("string");
    const declaration = xml.match(
      /\bxmlns:([\w.-]+)\s*=\s*["']http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main["']/,
    );
    if (!declaration) continue;
    const prefix = declaration[1] + ":";
    // Keep attributes, escaped cell text and unrelated namespaces intact.
    const normalized = xml.replace(
      /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<(\/?)([\w.-]+:)/g,
      (tag, slash, ns) => (ns === prefix ? "<" + slash : tag),
    );
    if (normalized === xml) continue;
    zip.file(part.name, normalized);
    changed = true;
  }
  for (const part of zip.file(/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/)) {
    const xml = await part.async("string");
    const relative = xml.replace(
      /(\bTarget\s*=\s*["'])\/xl\/tables\//g,
      "$1../tables/",
    );
    if (relative === xml) continue;
    zip.file(part.name, relative);
    changed = true;
  }
  return changed ? zip.generateAsync({ type: "uint8array" }) : null;
}

async function loadWorkbook(bytes) {
  const book = await workbook();
  try {
    await book.xlsx.load(bytes);
    return book;
  } catch {
    try {
      const normalized = await compatibleXlsx(bytes);
      if (normalized) {
        const retry = await workbook();
        await retry.xlsx.load(normalized);
        return retry;
      }
    } catch {
      // Provide one actionable error for malformed or encrypted workbooks.
    }
    throw Error(
      "Unable to read this Excel workbook. Open it in Excel and save an unprotected .xlsx copy, then try again.",
    );
  }
}

function value(c) {
  const v = c.formula ? c.result : c.value;
  if (v instanceof Date) return new Date(Math.round(v.getTime() / 1000) * 1000);
  if (typeof v === "number" && /^0{2,}$/.test(c.numFmt))
    return String(v).padStart(c.numFmt.length, "0");
  return typeof v === "object" ? c.text : v;
}
export function reportHeader(row) {
  const label = (v) =>
    String(v ?? "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");
  return (
    label(row?.[1]) === "DATE" &&
    label(row[3]) === "TIMEIN" &&
    label(row[4]) === "TIMEOUT" &&
    label(row[6]) === "RAWLOGS"
  );
}
export async function readBook(file) {
  if (!file || file.size > 10000000)
    throw Error("Select a workbook under 10 MB.");
  if (/\.csv$/i.test(file.name)) {
    const csv = await file.text();
    let result = Papa.parse(csv);
    // Blank rows can hide the delimiter in short scanner exports.
    if (result.errors.some((e) => e.code === "UndetectableDelimiter")) {
      const compact = Papa.parse(csv, { skipEmptyLines: "greedy" });
      if (!compact.errors.length)
        result = Papa.parse(csv, { delimiter: compact.meta.delimiter });
    }
    // Froneri locates the block ID by row offset. Preserve blank spacer rows.
    if (result.errors.length)
      throw Error("Invalid CSV. Check delimiters and quotes.");
    const rows = result.data.some(reportHeader)
      ? result.data
      : result.data.filter((row) => row.some((v) => v.trim()));
    return [{ name: "CSV", rows, deviceRows: result.data }];
  }
  if (!/\.xlsx$/i.test(file.name))
    throw Error("Save the file as .xlsx or .csv first.");
  const book = await loadWorkbook(await file.arrayBuffer());
  const sheets = book.worksheets
    .filter((s) => s.actualRowCount)
    .map((s) => {
      if (s.rowCount > 10050 || s.columnCount > 250)
        throw Error(
          "Split large sheets into batches under 10,000 rows and 250 columns.",
        );
      const rows = [];
      s.eachRow((row, i) => {
        const data = [];
        row.eachCell((c, j) => {
          data[j - 1] = value(c);
        });
        rows[i - 1] = data;
      });
      return { name: s.name, rows };
    });
  if (!sheets.length) throw Error("No data found.");
  return sheets;
}
function previewValue(value) {
  // Excel stores local clock values as UTC fields. Avoid a browser timezone shift.
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return "Invalid date";
    const iso = value.toISOString();
    if (iso.startsWith("1899-12-30T")) return iso.slice(11, 19);
    return iso.slice(0, 19).replace("T", " ");
  }
  return String(value ?? "");
}

export function filePreview(rows, header) {
  const fields = rows[header - 1];
  if (!fields) return null;
  const preview = rows.slice(header, header + 3).filter(Boolean);
  // Preserve empty cells in sparse Excel rows and limit wide CSVs for display only.
  const width = Math.max(fields.length, ...preview.map((row) => row.length));
  const cells = (row) =>
    Array.from({ length: Math.min(width, 250) }, (_, i) =>
      previewValue(row[i]),
    );
  return {
    headings: cells(fields),
    records: preview.map(cells),
    truncated: width > 250,
  };
}

export function day(v, order) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const m = String(v ?? "")
    .trim()
    .match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:$|[T ])/);
  if (!m) throw Error("Use a date with a four-digit year.");
  const [year, month, date] =
    m[1].length === 4
      ? m.slice(1)
      : order === "MDY"
        ? [m[3], m[1], m[2]]
        : [m[3], m[2], m[1]];
  const d = year + "-" + two(month) + "-" + two(date);
  if (
    year.length !== 4 ||
    !Number.isFinite(stamp(d)) ||
    localDay(stamp(d)) !== d
  )
    throw Error("Invalid date. Check the date order.");
  return d;
}
export function clock(v) {
  if (v instanceof Date) return v.toISOString().slice(11, 19);
  if (typeof v === "number" && v >= 0 && v < 1)
    return new Date(Math.round(v * 86400) * 1000).toISOString().slice(11, 19);
  const m = String(v ?? "")
    .trim()
    .match(/(?:^|[T ])(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*(AM|PM)?$/i);
  if (!m || +m[1] > 23 || (m[4] && (+m[1] < 1 || +m[1] > 12)))
    throw Error("Missing or invalid time. Use HH:MM or HH:MM:SS.");
  return (
    two(m[4] ? (+m[1] % 12) + (/pm/i.test(m[4]) ? 12 : 0) : m[1]) +
    ":" +
    m[2] +
    ":" +
    (m[3] || "00")
  );
}
export function convert(rows, header, map, daily, order) {
  const keys = columns(daily)
    .filter(([k]) => map[k] != null && map[k] !== "")
    .map(([k]) => map[k]);
  if (new Set(keys).size !== keys.length)
    throw Error("Map each field to a different column.");
  const scans = [];
  rows.forEach((row, i) => {
    if (i < header || !row.some((v) => String(v ?? "").trim())) return;
    try {
      const get = (k) => row[map[k]] ?? "";
      const id = String(get("id")).trim();
      if (!id) throw Error("Missing Employee ID.");
      const push = (ts, type) => scans.push([id, ts, type, get("terminal")]);
      if (daily) {
        const d = day(get("date"), order),
          a = clock(get("start")),
          b = clock(get("end"));
        if (a === b) throw Error("In and out times match.");
        const pushTime = (t, type) =>
          push((t < a ? localDay(stamp(d, 1440)) : d) + " " + t, type);
        pushTime(a, "IN");
        if (get("pause") !== "" || get("resume") !== "") {
          const p = clock(get("pause")),
            q = clock(get("resume"));
          if ((p < a ? 1 : 0) + p >= (q < a ? 1 : 0) + q)
            throw Error("Invalid break order.");
          pushTime(p, "BREAK_START");
          pushTime(q, "BREAK_END");
        }
        pushTime(b, "OUT");
      } else {
        const v = get("timestamp");
        const type = {
          in: "IN",
          checkin: "IN",
          clockin: "IN",
          timein: "IN",
          out: "OUT",
          checkout: "OUT",
          clockout: "OUT",
          timeout: "OUT",
          breakstart: "BREAK_START",
          breakend: "BREAK_END",
        }[clean(get("event"))];
        if (!type) throw Error("Use IN, OUT, BREAK_START or BREAK_END.");
        push(day(v, order) + " " + clock(v), type);
      }
    } catch (err) {
      throw Error("Sheet row " + (i + 1) + ": " + err.message);
    }
  });
  return Papa.unparse([
    ["employee_id", "timestamp", "event", "terminal"],
    ...scans,
  ]);
}
export async function buildBook(sheets) {
  const book = await workbook();
  for (const [title, rows] of Object.entries(sheets)) {
    const summary = title === "Summary" || title === "Gross estimate";
    const sheet = book.addWorksheet(title, {
      views: [{ state: "frozen", ySplit: 1, xSplit: summary ? 1 : 0 }],
    });
    sheet.addRows(rows);
    sheet.columns.forEach((col, i) => {
      const header = String(rows[0][i]);
      // Preserve leading zeros when typing IDs into an empty Excel template.
      if (
        ["Biometric No.", "Member ID"].includes(header) ||
        (header === "Employee ID" && ["Employees", "Schedules"].includes(title))
      )
        col.numFmt = "@";
      if (summary && /\bmin\b/.test(header)) {
        sheet.getCell(1, i + 1).value = header.replace(" min", "");
        col.eachCell((cell, n) => {
          if (n === 1 || typeof cell.value !== "number") return;
          // Excel stores elapsed time in days. [h] preserves cutoff totals over 24h.
          cell.value /= 1440;
          cell.numFmt = '[h]"h "mm"m"';
        });
      }
      if (title === "Gross estimate" && header.endsWith("(PHP)")) {
        col.eachCell((cell, n) => {
          if (n === 1) return;
          cell.numFmt = '"₱"#,##0.00';
          if (header.startsWith("Gross"))
            cell.font = { bold: true, color: { argb: "FF1054AD" } };
        });
      }
      col.width = Math.max(19, header.length + 6);
      if (header === "Member Name") col.width = 38;
      if (summary && header === "Name") col.width = 40;
      if (summary && header === "Review status") col.width = 49;
      if (title === "Rules") col.width = i ? 88 : 28;
      if (
        (summary && ["Name", "Review status"].includes(header)) ||
        title === "Rules"
      ) {
        col.eachCell((cell, n) => {
          if (n === 1) return;
          cell.alignment = { wrapText: true, vertical: "middle" };
          const row = sheet.getRow(n);
          row.height = Math.max(
            row.height || 19,
            18 * Math.ceil(String(cell.value).length / (col.width - 8)),
          );
          if (header === "Review status" && cell.value !== "Estimated")
            cell.font = { color: { argb: "FF9A410A" } };
        });
      }
    });
    sheet.getRow(1).eachCell((c) => {
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1054AD" },
      };
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    });
    sheet.getRow(1).height = 24;
    sheet.autoFilter = { from: "A1", to: { row: 1, column: rows[0].length } };
  }
  return book;
}

export async function saveBook(name, sheets) {
  const book = await buildBook(sheets);
  return downloadBook(name, book);
}
export async function downloadBook(name, book) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  a.download = name + ".xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Repeated attendance-register blocks carry the employee ID in column A on
// cutoff rows only. Adjacent raw-log dates are context, not extra workdays.
export function registerSheet(sheets) {
  return sheets.find(
    (s) =>
      s.name.trim().toUpperCase() === "ALL" &&
      s.rows.some(
        (r) => clean(r?.[3]) === "timein" && clean(r?.[4]) === "timeout",
      ),
  );
}
const nonempty = (x) => x != null && String(x).trim() !== "";
const wallMinutes = (v) => {
  const t = clock(v);
  return +t.slice(0, 2) * 60 + +t.slice(3, 5);
};
export function readRegister(sheet, options = {}) {
  const entries = [],
    seen = new Map(),
    ids = new Set(),
    days = new Set();
  let sections = 0,
    blockId = "",
    header = 0;
  sheet.rows.forEach((r, i) => {
    if (!r) return;
    if (clean(r[3]) === "timein" && clean(r[4]) === "timeout") {
      sections++;
      header = i;
      blockId = String(sheet.rows[i - 5]?.[0] ?? "").trim();
      return;
    }
    if (!sections || i <= header + 1 || !(r[1] instanceof Date)) return;
    if (
      !nonempty(r[0]) &&
      !nonempty(r[8]) &&
      !nonempty(r[9]) &&
      !nonempty(r[13]) &&
      !nonempty(r[10])
    )
      return;
    const id = String(r[0] ?? "").trim(),
      date = day(r[1], "MDY");
    const row = {
      id,
      date,
      line: i + 1,
      section: header + 1,
      annotation: typeof r[7] === "string" && r[7].trim().length > 0,
      fileK:
        nonempty(r[10]) && Number.isFinite(+r[10])
          ? Math.round(Number(r[10]) * 60)
          : null,
      ot:
        nonempty(r[11]) && Number.isFinite(+r[11])
          ? Math.round(Number(r[11]) * 60)
          : null,
      fileOverlap: null,
      scheduled: false,
      remark: String(r[13] ?? "").trim(),
      worked: nonempty(r[3]) || nonempty(r[4]),
      issue: "",
    };
    entries.push(row);
    days.add(date);
    if (id) ids.add(id);
    const key = id + "@" + date;
    if (seen.has(key))
      seen.get(key).issue = row.issue = "Duplicate ID and date";
    seen.set(key, row);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || id !== blockId)
      row.issue = "Check employee ID";
    try {
      row.a = wallMinutes(r[8]);
      row.span = (wallMinutes(r[9]) - row.a + 1440) % 1440;
      row.scheduled = row.span > 0;
      if (row.scheduled)
        row.schedule =
          clock(r[8]).slice(0, 5) + " – " + clock(r[9]).slice(0, 5);
    } catch {
      row.scheduled = false;
    }
    if (!row.worked) {
      if (nonempty(r[8]) || nonempty(r[9])) row.issue = "Missing punches";
      return;
    }
    try {
      const start = wallMinutes(r[3]),
        finish = wallMinutes(r[4]);
      row.inTime = clock(r[3]).slice(0, 5);
      row.outTime = clock(r[4]).slice(0, 5);
      const a = wallMinutes(r[8]),
        b = wallMinutes(r[9]);
      row.a = a;
      row.span = (b - a + 1440) % 1440;
      if (!row.span) throw Error();
      row.schedule = clock(r[8]).slice(0, 5) + " – " + clock(r[9]).slice(0, 5);
      const out = day(r[21], "MDY");
      row.outDate = out;
      const end = finish + (stamp(out) - stamp(date)) / 60000;
      if (end <= start || end - start >= 1440) {
        row.issue = "Check DATE OF OUT";
        return;
      }
      row.start = start;
      row.end = end;
      row.overlap = Math.max(
        0,
        Math.min(end, a + row.span) - Math.max(start, a),
      );
      row.fileOverlap = row.overlap;
      row.late = Math.max(0, start - a);
      row.early = Math.max(0, a + row.span - end);
      row.extra = end - start - row.overlap;
      row.ot = nonempty(r[11]) ? Math.round(Number(r[11]) * 60) : null;
      row.expected = Math.floor(Math.max(0, end - a - row.span) / 30) * 30;
      if (row.ot !== row.expected || row.ot > row.extra)
        row.issue = "Check workbook OT";
      if (!nonempty(r[10]) || Math.round(Number(r[10]) * 60) !== row.span)
        row.issue = "Check REG HR";
    } catch {
      row.issue = "Check times or schedule";
    }
  });
  if (!entries.length)
    throw Error(
      "No cutoff rows found. Recalculate the workbook and save it in Excel first.",
    );
  for (const r of entries)
    if (["Duplicate ID and date", "Check employee ID"].includes(r.issue))
      r.identityIssue = r.issue;
  const evidence = compareRegister(sheet, entries, options.otStep);
  return { entries, evidence, sections, ids: ids.size, days: [...days].sort() };
}
