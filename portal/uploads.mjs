import { workbook } from "../excel.mjs";
import { stamp, localDay } from "../hours.mjs";

export const missingShiftCode = (r) =>
  !!((r.scheduled || r.scans) && !r.scheduleId);
export function uploadRows(data) {
  // Matching and OT use whole minutes. Retain seconds from the matched
  // device punch for the receiving system, even on a corrected shift.
  const exact = new Map();
  for (const scan of data.scans || []) {
    if (!scan.target || !["in", "out"].includes(scan.role)) continue;
    const key = scan.target + scan.role,
      prior = exact.get(key);
    if (
      !prior ||
      (scan.role === "in" ? scan.clock < prior : scan.clock > prior)
    )
      exact.set(key, scan.clock);
  }
  const rows = [...data.rows].sort(
    (a, b) => a.id.localeCompare(b.id) || a.date.localeCompare(b.date),
  );
  return rows.map((r) => {
    const member = data.people.get(r.id).memberId;
    const schedule = r.scheduled ? r.scheduleId : null;
    const off = r.remark?.trim().toUpperCase() === "RD" ? "RD" : "";
    const issue = !member
      ? "Missing Member ID"
      : missingShiftCode(r)
        ? "Missing shift code"
        : r.paired && (r.rawStart < 0 || r.rawStart >= 1440)
          ? "Time in outside work date"
          : "";
    return {
      r,
      member,
      off,
      schedule,
      issue,
      timeIn: r.paired
        ? exact.get(r.line + "in") || r.rawIn.slice(0, 5) + ":00"
        : null,
      timeOut: r.paired
        ? exact.get(r.line + "out") || r.rawOut.slice(0, 5) + ":00"
        : null,
      exit: r.paired ? localDay(stamp(r.date, r.rawEnd)) : null,
    };
  });
}
const excelDate = (d) => new Date(d + "T00:00:00Z");
const memberValue = (id) => (/^[1-9]\d{0,14}$/.test(id) ? Number(id) : id);
function timeValue(clock) {
  const [h, m, s] = clock.split(":").map(Number);
  return (h * 3600 + m * 60 + s) / 86400;
}

export async function uploadBook(rows, kind) {
  if (!rows.length || rows.some((r) => r.issue))
    throw Error("Review the missing IDs and dates before downloading.");
  const schedule = kind === "SCHEDULE";
  if (!schedule && kind !== "TIMEKEEPING")
    throw Error("Unknown upload format.");
  const book = await workbook();
  const sheet = book.addWorksheet(schedule ? "Sheet2" : "DAILIES");
  sheet.addRow(
    schedule
      ? ["MEMBERID", "DATE", "NOWORK", "SCHEDULE"]
      : ["MemberId", "Date", "TimeIn", "TimeOut", "DateTimeOut"],
  );
  for (const { r, member, off, schedule: id, timeIn, timeOut, exit } of rows) {
    const common = [memberValue(member), excelDate(r.date)];
    sheet.addRow([
      ...common,
      ...(schedule
        ? [off, id ? Number(id) : ""]
        : r.paired
          ? [timeValue(timeIn), timeValue(timeOut), excelDate(exit)]
          : [null, null, null]),
    ]);
  }
  sheet.getColumn(2).numFmt = "mm-dd-yy";
  if (!schedule) {
    sheet.getColumn(3).numFmt = sheet.getColumn(4).numFmt = "h:mm:ss;@";
    sheet.getColumn(5).numFmt = "mm-dd-yy";
  }
  sheet.columns.forEach((col) => {
    col.width = 16;
  });
  return book;
}
