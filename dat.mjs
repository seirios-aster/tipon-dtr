import { day, clock } from "./excel.mjs";

// Headerless, tab-separated attendance export. Do not interpret the other
// device fields or send them to the staff database.
export function parseDat(text) {
  const clockLog = [["Employee ID", "Timestamp"]],
    sourceLines = [null],
    directions = [null];
  for (const [i, line] of text
    .replace(/^\uFEFF/, "")
    .split(/\r\n?|\n/)
    .entries()) {
    if (!line.trim()) continue;
    const fields = line.split("\t").map((v) => v.trim());
    const [id, time, , flag] = fields;
    if (clockLog.length > 10000)
      throw Error("Split the DAT file into batches of up to 10,000 scans.");
    try {
      if (
        fields.length !== 6 ||
        !/^\d+$/.test(id) ||
        !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time) ||
        !fields.slice(2).every((v) => /^\d+$/.test(v)) ||
        !/^[01]$/.test(flag)
      )
        throw Error();
      clockLog.push([id, day(time, "ISO") + " " + clock(time)]);
    } catch {
      throw Error(
        "Invalid DAT row " +
          (i + 1) +
          ". Expected six tab-separated fields with Biometric No., YYYY-MM-DD HH:MM:SS and 0 or 1 in column four.",
      );
    }
    sourceLines.push(i + 1);
    directions.push(flag === "0" ? "in" : "out");
  }
  if (clockLog.length === 1) throw Error("No punches found in this DAT file.");
  return { clockLog, sourceLines, directions, deviceSheet: "DAT" };
}
