import JSZip from "jszip";
import { compareRegister } from "./comparison.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScans } from "./imports.mjs";
import { readSchedules, scheduleProfiles } from "./schedule.mjs";
import Excel from "exceljs";
import { importRange, periodFor } from "./cutoff.mjs";
import {
  readBook,
  filePreview,
  convert,
  detect,
  readRegister,
  registerSheet,
} from "./excel.mjs";
import { stats, stamp, sampleWeek } from "./hours.mjs";

test("Native Excel numbers and date / time cells, leading zeros and text dates", async () => {
  const book = new Excel.Workbook(),
    sheet = book.addWorksheet("Punches");
  sheet.addRow(["Employee ID", "Date", "Time In", "Time Out"]);
  sheet.addRow([49, new Date("2025-02-03T00:00:00Z"), 8 / 24, 17 / 24]);
  sheet.getCell("A2").numFmt = "0000";
  sheet.getCell("C2").numFmt = "hh:mm";
  const data = await book.xlsx.writeBuffer();
  const [{ rows }] = await readBook({
    name: "test.xlsx",
    arrayBuffer: () => data,
  });
  const map = detect(rows[0]);
  const csv = convert(rows, 1, map, true, "MDY");
  assert.match(csv, /0049,2025-02-03 08:00:00,IN/);
  assert.match(csv, /0049,2025-02-03 17:00:00,OUT/);
  rows[1] = ["0050", "25/02/2025", "10:00 PM", "6:00 AM"];
  assert.match(
    convert(rows, 1, map, true, "DMY"),
    /0050,2025-02-26 06:00:00,OUT/,
  );
  rows[1][3] = "";
  assert.throws(() => convert(rows, 1, map, true, "DMY"), /row 2/);
});
test("Schedule overlap excludes breaks and handles overnight and rest days", () => {
  const t = (m) => stamp("2025-02-03", m);
  const r = {
    start: t(1290),
    end: t(1830),
    plan: { start: 1320, end: 1800, unpaid: 0 },
    breaks: [
      [t(1310), t(1330)],
      [t(1440), t(1460)],
    ],
  };
  const s = stats(r);
  assert.equal(s.regular, 450);
  assert.equal(s.eligible, 50);
  assert.equal(s.payable, 450);
  assert.equal(stats({ ...r, plan: null }).payable, 0);
  assert.equal(stats({ ...r, plan: null }).eligible, 500);
});
test("Register layout reads cached IDs, excludes context dates and withholds unusual OT and date spans", () => {
  const rows = [];
  rows[0] = ["0042"];
  rows[5] = [null, "DATE", "DAY", "TIME IN", "TIME OUT"];
  const date = new Date("2025-01-06T00:00:00Z");
  rows[7] = [null, date, null, "08:00", "17:00"];
  for (let i = 0; i < 3; i++) {
    const d = new Date(+date + 86400000 * i);
    const row = [
      "0042",
      d,
      null,
      "07:55",
      "18:25",
      null,
      null,
      null,
      "8:00",
      "17:00",
      9,
      i === 1 ? 2 : 1,
    ];
    row[21] = i === 2 ? new Date(+d + 86400000) : d;
    rows[i + 8] = row;
  }
  const result = readRegister(registerSheet([{ name: "ALL", rows }]));
  assert.equal(result.ids, 1);
  assert.equal(result.entries.length, 3);
  assert.deepEqual(
    result.entries.map((r) => r.issue),
    ["", "Check workbook OT", "Check DATE OF OUT"],
  );
  assert.equal(result.entries[0].ot, 60);
});

function testRegister(daily, policy) {
  const rows = [];
  rows[0] = ["0042"];
  rows[5] = [null, "DATE", "DAY", "TIME IN", "TIME OUT", null, "RAWLOGS"];
  daily.forEach(({ raw, plan, record, ot }, index) => {
    const date = new Date(Date.UTC(2026, 11, 1 + index));
    const r = [
      plan ? "0042" : null,
      date,
      null,
      record?.[0],
      record?.[1],
      null,
      raw,
    ];
    if (plan) {
      r[8] = plan[0];
      r[9] = plan[1];
      r[10] = 8;
      r[11] = ot ?? 0;
      r[21] = new Date(+date + (record?.[1] < record?.[0] ? 86400000 : 0));
    }
    rows[index + 8] = r;
  });
  return readRegister({ rows }, policy);
}
test("G pairs across midnight before cutoff filtering and excludes early arrival from OT", () => {
  const { entries, evidence } = testRegister([
    { plan: ["22:00", "06:00"], record: ["22:10", "06:00"], raw: "21:20:00" },
    { raw: "07:02:59" },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].rawRegular, 480);
  assert.equal(entries[0].rawOT, 60);
  assert.equal(entries[0].rawEnd, 1862);
  assert.equal(entries[0].fileOverlap, 470);
  assert.equal(entries[0].match, false);
  assert.deepEqual(
    evidence.map((s) => s.role),
    ["in", "out"],
  );
});
test("Raw pairing is independent of edited times and file OT. Preserve repeat scans and hold incomplete rows", () => {
  const plan = ["08:00", "16:00"],
    record = ["08:00", "16:00"];
  const { entries: r, evidence } = testRegister([
    { plan, record, raw: "08:15:00 08:15:46 16:59:59" },
    { plan, record: ["10:00", "19:00"], ot: 3, raw: "08:15:00 16:59:59" },
    { plan, record, raw: "08:00:00" },
    { plan, record, raw: "07:58:00 12:00:00 16:01:00" },
    { plan, record, raw: "" },
    { plan, record, raw: "07:58:00 15:00:00 16:01:00" },
    { plan, raw: "08:15:00 16:59:59" },
  ]);
  for (const i of [0, 1, 6]) {
    assert.equal(r[i].rawRegular, 465);
    assert.equal(r[i].rawOT, 30);
  }
  assert.equal(r[0].scans.split(" / ").length, 3);
  assert.equal(evidence.filter((v) => v.target === r[0].line).length, 3);
  for (const i of [2, 3, 4, 5]) {
    assert.ok(r[i].hold);
    assert.equal(r[i].rawRegular, null);
    assert.equal(r[i].rawOT, null);
  }
});
test("Adjacent schedule candidates never reuse a scan", () => {
  const { entries: r, evidence } = testRegister([
    {
      plan: ["14:00", "22:00"],
      record: ["14:00", "22:00"],
      raw: "14:00:00 22:01:00",
    },
    {
      plan: ["02:00", "10:00"],
      record: ["02:00", "10:00"],
      raw: "01:39:00 10:00:00",
    },
  ]);
  assert.equal(r[0].rawOut, "22:01");
  assert.equal(r[1].rawIn, "01:39");
  assert.equal(evidence.filter((v) => v.target === r[0].line).length, 2);
  assert.equal(evidence.filter((v) => v.target === r[1].line).length, 2);
});

test("Client cutoff boundaries use calendar days and include dates before the anchor", () => {
  const anchor = "2026-01-05";
  for (const [kind, day, from, to] of [
    ["Weekly", "2026-01-04", "2025-12-29", "2026-01-04"],
    ["Weekly", "2026-01-05", "2026-01-05", "2026-01-11"],
    ["Biweekly", "2025-12-31", "2025-12-22", "2026-01-04"],
    ["Biweekly", "2026-01-18", "2026-01-05", "2026-01-18"],
    ["Biweekly", "2026-01-19", "2026-01-19", "2026-02-01"],
    ["Semi-monthly", "2024-02-15", "2024-02-01", "2024-02-15"],
    ["Semi-monthly", "2024-02-16", "2024-02-16", "2024-02-29"],
    ["Semi-monthly", "2025-02-28", "2025-02-16", "2025-02-28"],
    ["Semi-monthly", "2026-12-31", "2026-12-16", "2026-12-31"],
    ["Full file", "2025-01-14", "", ""],
    ["Custom", "2025-01-14", "", ""],
    ["Weekly", "2025-02-29", "", ""],
  ])
    assert.deepEqual(
      periodFor(kind, anchor, day),
      { from, to },
      kind + " " + day,
    );
  assert.deepEqual(periodFor("Weekly", "", anchor), { from: "", to: "" });
});

test("Raw-register OT follows each client's increment without changing source OT or regular minutes", () => {
  for (const [otStep, minutes] of [
    [1, 107],
    [15, 105],
    [30, 90],
    [60, 60],
  ]) {
    const {
      entries: [row],
    } = testRegister(
      [
        {
          plan: ["08:00", "16:00"],
          raw: "07:55:00 17:47:00",
          record: ["08:00", "17:47"],
          ot: 1.5,
        },
      ],
      { otStep },
    );
    assert.equal(row.rawOT, minutes);
    assert.equal(row.rawRegular, 480);
    assert.equal(row.ot, 90);
  }
});

// Synthetic weekday and overnight profiles, created fresh for each import.
const workDate = "2025-02-03";
const asOf = stamp("2025-02-10");
function roster() {
  const shift = (id, code, week) => ({
    id,
    code,
    records: {},
    requests: [],
    plans: [{ from: "2025-02-01", week }],
  });
  const night = { start: 1320, end: 1800, unpaid: 30 };
  return [
    shift(1, "0004", sampleWeek),
    shift(2, "0005", [null, night, night, night, night, night, null]),
  ];
}
function flatFile(rows, daily = true) {
  return convert(rows, 1, detect(rows[0]), daily, "MDY");
}
const dailyHeader = [
  "Employee ID",
  "Date",
  "Time in",
  "Time out",
  "Break start",
  "Break end",
  "Terminal",
];
const scanHeader = ["Employee ID", "Timestamp", "Event", "Terminal"];

test("Daily imports use each ID's schedule, roll midnight breaks over and skip duplicate rows", () => {
  const day = ["0004", workDate, "08:07", "17:47", "", "", "North"];
  const night = ["0005", workDate, "22:04", "06:44", "00:00", "00:30", "South"];
  const csv = flatFile([dailyHeader, night, day, day]);
  const employees = roster();
  const { result, duplicates } = parseScans(csv, employees, asOf);
  assert.equal(duplicates, 2);
  assert.deepEqual(
    result.map((x) => [x.id, x.date]),
    [
      [1, workDate],
      [2, workDate],
    ],
  );
  const first = result[0].record,
    second = result[1].record;
  assert.equal(first.plan.start, 480);
  assert.equal(second.plan.start, 1320);
  assert.equal(second.end, stamp("2025-02-04", 404));
  assert.deepEqual(second.breaks, [
    [stamp("2025-02-04", 0), stamp("2025-02-04", 30)],
  ]);
  const dayStats = stats({ ...first, policy: { grace: 7, otStep: 15 } });
  assert.equal(dayStats.assumed, 60);
  assert.equal(dayStats.late, 7);
  assert.equal(dayStats.status, "On time");
  assert.equal(dayStats.regular, 473);
  assert.equal(dayStats.eligible, 45);
  assert.equal(dayStats.payable, 473);
  const strict = stats({
    ...first,
    policy: { grace: 6, otStep: 30 },
    approved: 45,
  });
  assert.equal(strict.status, "Late");
  assert.equal(strict.regular, 473);
  assert.equal(strict.eligible, 30);
  assert.equal(strict.approved, 30);
  assert.equal(strict.payable, 503);
  const nightStats = stats({ ...second, policy: { grace: 0, otStep: 30 } });
  assert.equal(nightStats.assumed, 0);
  assert.equal(nightStats.mins, 30);
  assert.equal(nightStats.regular, 446);
  assert.equal(nightStats.eligible, 30);
  assert.equal(nightStats.payable, 446);
  const replay = parseScans(
    flatFile([dailyHeader, day, night]),
    employees,
    asOf,
  );
  assert.deepEqual(replay, { result: [], duplicates: 6 });
  assert.throws(
    () =>
      parseScans(
        flatFile([dailyHeader, [...day.slice(0, 3), "17:48"]]),
        employees,
        asOf,
      ),
    /already exists/,
  );
});

test("A flat CSV pairs unordered individual scans independently by employee and preserves timestamps", async () => {
  const input = [
    scanHeader.join(","),
    "0005,2025-02-04 06:30:25,OUT,Door",
    "0004,2025-02-03 17:00:00,Clock out,Desk",
    "0005,2025-02-03 22:00:00,Check in,Door",
    "0004,2025-02-03 08:00:00,IN,Desk",
    "0004,2025-02-03 08:00:00,IN,Desk",
  ].join("\n");
  const [{ rows }] = await readBook({
    name: "scans.csv",
    text: async () => input,
  });
  const { result, duplicates } = parseScans(
    flatFile(rows, false),
    roster(),
    asOf,
  );
  assert.equal(duplicates, 1);
  assert.equal(result.length, 2);
  const [day, night] = result.map((x) => x.record);
  assert.deepEqual(
    day.scans.map((s) => s.type),
    ["IN", "OUT"],
  );
  assert.equal(day.scans[0].terminal, "Desk");
  assert.equal(stats(day).regular, 480);
  assert.equal(night.scans[1].terminal, "Door");
  assert.equal(night.end, stamp("2025-02-04", 390) + 25000);
  assert.equal(stats(night).regular, 450);
  assert.equal(stats(night).eligible, 30);
});

test("Flat files reject invalid daily rows, missing schedules and conflicting or incomplete scans", () => {
  const daily = (code, date, start, end) =>
    flatFile([dailyHeader, [code, date, start, end]]);
  assert.throws(() => daily("0004", workDate, "08:00", "08:00"), /times match/);
  assert.throws(
    () => daily("0004", "2025-02-31", "08:00", "17:00"),
    /Invalid date/,
  );
  assert.throws(
    () => parseScans(daily("004", workDate, "08:00", "17:00"), roster(), asOf),
    /unknown employee ID/,
  );
  assert.throws(
    () =>
      parseScans(daily("0004", "2025-01-31", "08:00", "17:00"), roster(), asOf),
    /assign a schedule/,
  );
  assert.throws(
    () =>
      parseScans(daily("0004", "2025-02-11", "08:00", "17:00"), roster(), asOf),
    /past Philippine timestamp/,
  );
  const scan = (date, time, type, device = "Gate") => [
    "0004",
    date + " " + time,
    type,
    device,
  ];
  const start = scan(workDate, "08:00", "IN"),
    end = scan(workDate, "17:00", "OUT");
  const check = (...punches) =>
    parseScans(flatFile([scanHeader, ...punches], false), roster(), asOf);
  assert.throws(() => check(start), /Missing OUT/);
  assert.throws(() => check(end), /missing IN/);
  assert.throws(
    () => check(start, scan(workDate, "08:00", "IN", "Other"), end),
    /conflicting scans/,
  );
  assert.throws(
    () => check(start, scan(workDate, "12:00", "BREAK_END"), end),
    /missing BREAK_START/,
  );
  assert.throws(
    () => check(start, scan("2025-02-04", "08:00", "OUT")),
    /under 24 hours/,
  );
});

const scheduleHeader = [
  "Employee ID",
  "Date",
  "Shift start",
  "Shift end",
  "Unpaid minutes",
  "Rest day",
];
const scheduleRows = (...rows) =>
  readSchedules([{ rows: [scheduleHeader, ...rows] }]);
const scheduleDefault = { start: 480, end: 1020, unpaid: 60 };

test("Without a schedule file use only the explicit default and keep profiles isolated", () => {
  const codes = new Set(["0004", "4"]);
  const employees = scheduleProfiles(codes, null, scheduleDefault);
  assert.deepEqual(
    employees.map((e) => e.code),
    ["0004", "4"],
  );
  const file = flatFile([dailyHeader, ["0004", workDate, "08:00", "17:00"]]);
  const { result } = parseScans(file, employees, asOf);
  assert.deepEqual(result[0].record.plan, scheduleDefault);
  assert.equal(stats(result[0].record).regular, 480);
  assert.deepEqual(employees[1].records, {});
  assert.deepEqual(
    scheduleProfiles(codes, null, scheduleDefault)[0].records,
    {},
  );
  assert.throws(() => scheduleProfiles(codes, null), /default shift/);
});

test("Excel schedules match IDs, dated shift and rest overrides, overnight work and recurring days", async () => {
  const book = new Excel.Workbook();
  book.addWorksheet("Notes").addRow(["Sample instructions"]);
  const sheet = book.addWorksheet("Schedules");
  sheet.addRows([
    ["Test schedules"],
    scheduleHeader,
    [4, "*", 8 / 24, 17 / 24, 60, "No"],
    [4, new Date("2025-02-03T00:00:00Z"), "9:00 AM", "5:00 PM", 0],
    [4, "2025-02-04", null, null, null, "Yes"],
    ["4", null, "22:00", "06:00", 30],
  ]);
  for (let i = 3; i <= 5; i++) sheet.getCell("A" + i).numFmt = "0000";
  const data = await book.xlsx.writeBuffer();
  const schedules = readSchedules(
    await readBook({ name: "test.xlsx", arrayBuffer: () => data }),
  );
  assert.equal(schedules.count, 4);
  assert.equal(schedules.byId.size, 2);
  const employees = scheduleProfiles(["0004", "4"], schedules);
  const { result } = parseScans(
    flatFile([
      dailyHeader,
      ["0004", workDate, "09:00", "17:00"],
      ["4", workDate, "22:00", "06:00"],
      ["0004", "2025-02-04", "12:00", "13:00"],
      ["0004", "2025-02-05", "08:00", "17:00"],
    ]),
    employees,
    asOf,
  );
  assert.deepEqual(
    result.map((x) => x.record.plan),
    [
      { start: 540, end: 1020, unpaid: 0 },
      { start: 1320, end: 1800, unpaid: 30 },
      null,
      scheduleDefault,
    ],
  );
  assert.deepEqual(
    result.map((x) => stats(x.record).regular),
    [480, 450, 0, 480],
  );
  assert.equal(stats(result[2].record).eligible, 60);
});

test("A supplied schedule file never silently fills missing IDs or dates from a default", async () => {
  const sheets = await readBook({
    name: "test.csv",
    text: async () =>
      [scheduleHeader.join(","), "0004,2025-02-03,08:00,17:00,60,No"].join(
        "\n",
      ),
  });
  const schedules = readSchedules(sheets);
  assert.throws(
    () => scheduleProfiles(["0004", "4"], schedules, scheduleDefault),
    /Missing schedule/,
  );
  const employees = scheduleProfiles(["0004"], schedules, scheduleDefault);
  const csv = flatFile([
    dailyHeader,
    ["0004", workDate, "08:00", "17:00"],
    ["0004", "2025-02-04", "08:00", "17:00"],
  ]);
  assert.throws(() => parseScans(csv, employees, asOf), /schedule.*2025-02-04/);
  assert.deepEqual(employees[0].records, {});
});

test("Schedule files reject invalid times, dates, unpaid minutes, ambiguous and overlapping shifts", () => {
  const valid = ["0004", workDate, "08:00", "17:00", 60];
  assert.throws(() => readSchedules([{ rows: [dailyHeader] }]), /Expected/);
  assert.throws(() => scheduleRows(), /No schedules/);
  assert.throws(() => scheduleRows(valid, valid), /Duplicate/);
  assert.throws(
    () => scheduleRows(["0004", "2025-02-30", "08:00", "17:00", 60]),
    /Invalid date/,
  );
  assert.throws(
    () => scheduleRows(["0004", "*", "08:00", "08:00", 60]),
    /distinct shift/,
  );
  assert.throws(
    () => scheduleRows(["0004", "", "08:00", "17:00", ""]),
    /unpaid minutes/,
  );
  assert.throws(
    () => scheduleRows(["0004", "", "08:00", "17:00", 540]),
    /Unpaid minutes/,
  );
  assert.throws(() => scheduleRows([...valid, "Yes"]), /rest days/);
  assert.throws(
    () =>
      scheduleRows(
        ["0004", workDate, "22:00", "06:00", 30],
        ["0004", "2025-02-04", "05:00", "12:00", 0],
      ),
    /Overlapping/,
  );
});

test("A completely mismatched shift is held instead of turning the whole night into OT", () => {
  const r = {
    start: stamp("2025-02-03", 1332),
    end: stamp("2025-02-03", 1800),
    breaks: [],
    plan: { start: 480, end: 1020, unpaid: 60 },
    policy: { otStep: 30, grace: 0 },
    approved: 450,
    imported: true,
  };
  const s = stats(r);
  assert.equal(s.status, "Check shift");
  assert.equal(s.eligible, 0);
  assert.equal(s.payable, 0);
  assert.equal(s.late, 0);
  assert.equal(stats({ ...r, plan: null }).eligible, 450);
  assert.equal(
    stats({ ...r, plan: { start: 1320, end: 1800, unpaid: 0 } }).regular,
    468,
  );
});

import { sampleSheets } from "./sample.mjs";
import { indexTemplate, matchRows, templateSchedules } from "./template.mjs";

test("Register output uses IDs and dates, with overnight exits on the next scan date", () => {
  const template = indexTemplate(sampleSheets()[0]);
  assert.equal(template.ids, 3);
  const shifts = templateSchedules(template, 60);
  const code = "DEMO-03",
    date = "2026-10-07";
  assert.deepEqual(shifts.byId.get(code).get(date), {
    start: 1320,
    end: 1800,
    unpaid: 60,
  });
  const row = {
    code,
    date,
    record: { scans: [{ at: stamp(date, 1320) }, { at: stamp(date, 1810) }] },
  };
  const { scans, matched } = matchRows(template, [row]);
  const [line] = matched.keys();
  assert.deepEqual(scans.get(line), ["22:00:00"]);
  assert.deepEqual(scans.get(line + 1), ["06:10:00"]);
  assert.throws(
    () => matchRows(template, [{ ...row, code: "OTHER" }]),
    /No template row/,
  );
  assert.throws(
    () => matchRows(template, [{ ...row, date: "2025-01-02" }]),
    /No template row/,
  );
  assert.throws(
    () => matchRows(template, [{ ...row, mismatch: true }]),
    /Check the shift/,
  );
  assert.throws(() => matchRows(template, [row, row]), /Duplicate/);
});

test("Template import rejects a changed column layout", () => {
  const [sheet] = sampleSheets();
  sheet.rows[6][11] = "Other";
  assert.throws(() => indexTemplate(sheet), /Unexpected ALL layout/);
});

import { rawCSV, replayScans, isRawExtract } from "./rawlogs.mjs";
test("CSV round trip keeps all original timestamps and never fills deleted punches from the reference", async () => {
  const [sheet] = sampleSheets();
  const template = indexTemplate(sheet);
  const full = readRegister(sheet);
  const csv = rawCSV(full);
  const sheets = await readBook({ name: "test.csv", text: () => csv });
  assert.ok(isRawExtract(sheets));
  const rows = sheets[0].rows;
  const replay = replayScans(rows, template, {});
  assert.deepEqual(replay.evidence, full.evidence);
  assert.deepEqual(replay.entries, full.entries);
  const reduced = replayScans(rows.slice(0, -1), template, {});
  assert.equal(reduced.evidence.length, full.evidence.length - 1);
  assert.notDeepEqual(reduced.entries, full.entries);
  assert.throws(
    () =>
      replayScans([rows[0], ["UNKNOWN", ...rows[1].slice(1)]], template, {}),
    /does not match/,
  );
  assert.deepEqual(readRegister(sheet).entries, full.entries);
});

test("File preview keeps sparse cells aligned and shows original Excel clock values", () => {
  const rows = [
    [],
    ["ID", , "Time"],
    ["001", , new Date("1899-12-30T08:04:23Z")],
    ["002", 0, new Date("2025-01-01T17:15:10Z")],
    ["003"],
    ["004"],
  ];
  const preview = filePreview(rows, 2);
  assert.deepEqual(preview.headings, ["ID", "", "Time"]);
  assert.deepEqual(preview.records, [
    ["001", "", "08:04:23"],
    ["002", "0", "2025-01-01 17:15:10"],
    ["003", "", ""],
  ]);
  assert.equal(filePreview(rows, 0), null);
  assert.equal(
    filePreview([["Date"], [new Date(NaN)]], 1).records[0][0],
    "Invalid date",
  );
  const wide = [Array(251).fill("x")];
  assert.equal(filePreview(wide, 1).headings.length, 250);
  assert.equal(filePreview(wide, 1).truncated, true);
  assert.equal(wide[0].length, 251);
});

test("Import waits for a complete and ordered cutoff", () => {
  const range = (cutoff, anchor = "", through = "") =>
    importRange({ cutoff, anchor, through });
  for (const kind of [
    "",
    "Weekly",
    "Biweekly",
    "Semi-monthly",
    "Custom",
    "Other",
  ])
    assert.equal(range(kind), null);
  assert.equal(range("Custom", "2025-02-01"), null);
  assert.equal(range("Custom", "2025-02-05", "2025-02-03"), null);
  assert.equal(range("Weekly", "2025-02-29"), null);
  assert.deepEqual(range("Full file"), { from: "", to: "" });
  assert.deepEqual(range("Custom", "2025-02-03", "2025-02-03"), {
    from: "2025-02-03",
    to: "2025-02-03",
  });
  assert.deepEqual(range("Weekly", "2025-01-30"), {
    from: "2025-01-30",
    to: "2025-02-05",
  });
  assert.deepEqual(range("Biweekly", "2025-12-25"), {
    from: "2025-12-25",
    to: "2026-01-07",
  });
  assert.deepEqual(range("Semi-monthly", "2024-02-22"), {
    from: "2024-02-16",
    to: "2024-02-29",
  });
});

import {
  readMaster,
  isMaster,
  processMaster,
  isClockLog,
  masterReport,
} from "./master.mjs";
function masterFixture() {
  return [
    {
      name: "Employees",
      rows: [
        ["Employee ID", "Name", "Client"],
        ["001", "Sample A", "Froneri"],
        ["002", "Sample B", "Froneri"],
      ],
    },
    {
      name: "Schedules",
      rows: [
        ["Employee ID", "Date", "Shift start", "Shift end"],
        ["002", "2025-02-03", "08:00", "17:00"],
        ["001", "2025-02-03", "22:00", "06:00"],
        ["001", "2025-02-04", "", ""],
        ["002", "2025-02-04", "", ""],
      ],
    },
  ];
}
const punches = [
  ["Employee ID", "Timestamp"],
  ["001", "2025-02-03 21:59:27"],
  ["001", "2025-02-04 06:51:16"],
];
const setup = {
  range: { from: "2025-02-03", to: "2025-02-03" },
  name: "Froneri",
  otStep: 30,
  grace: 0,
};
test("Two-file review pairs past the cutoff, holds missing scans and exports only approved OT", () => {
  assert.ok(isClockLog([{ rows: punches }]));
  const master = readMaster(masterFixture(), "Froneri");
  const data = processMaster(punches, master, setup);
  assert.equal(data.rows.length, 2);
  const [a, b] = data.rows;
  assert.equal(a.name, "Sample A");
  assert.equal(a.rawRegular, 480);
  assert.equal(a.rawOT, 30);
  assert.equal(a.rawOut, "06:51 +1");
  assert.equal(b.hold, "No pair");
  assert.equal(data.scans[1].clock, "06:51:16");
  assert.equal(masterReport(data, setup, new Set()).Summary[1][7], 0);
  assert.equal(masterReport(data, setup, new Set([a.line])).Summary[1][7], 30);
  const next = processMaster(punches, master, {
    ...setup,
    range: { from: "2025-02-04" },
  });
  assert.equal(next.scans.length, 0);
  assert.equal(next.rows[0].scheduled, false);
});
test("Master validates client, identity, dates, conflicting shifts and unknown scans", () => {
  assert.throws(() => readMaster(masterFixture(), "Wrong"), /Client/);
  for (const [row, pattern] of [
    [["001", "2025-02-03", "09:00", "17:00"], /Duplicate/],
    [["001", "2025-02-04", "05:00", "12:00"], /Overlapping/],
    [["001", "2025-02-04", "08:00", ""], /invalid time/],
    [["009", "2025-02-04", "08:00", "12:00"], /missing from Employees/],
  ]) {
    const fixture = masterFixture();
    fixture[1].rows[3] = row;
    assert.throws(() => readMaster(fixture, "Froneri"), pattern);
  }
  const master = readMaster(masterFixture(), "Froneri");
  assert.throws(
    () => processMaster([...punches, ["1", "2025-02-03 08:00"]], master, setup),
    /Unknown employee/,
  );
  assert.throws(
    () => processMaster(punches, master, { range: { from: "2025-02-05" } }),
    /cutoff/,
  );
});

test("Overnight holds retain intervening evidence after the last cutoff day", () => {
  const master = readMaster(masterFixture(), "Froneri");
  const data = processMaster(
    [...punches, ["001", "2025-02-04 02:00:00"]],
    master,
    setup,
  );
  assert.equal(data.rows[0].hold, "Intervening scan");
  assert.equal(data.scans.length, 3);
  assert.equal(
    masterReport(data, setup, new Set())["Scan evidence"][3][5],
    "2025-02-03",
  );
});
test("Register context scans without any work rows are ignored", () => {
  const rows = [
    [null, null, null, "TIME IN", "TIME OUT"],
    [null, new Date("2025-02-03"), null, null, null, null, "08:00"],
  ];
  assert.deepEqual(compareRegister({ rows }, []), []);
});
test("An Employees tab alone does not force the master workflow", () => {
  assert.equal(isMaster([{ name: "Employees", rows: punches }]), false);
  assert.equal(isMaster(masterFixture()), true);
});

test("XLSX import handles prefixed SpreadsheetML and absolute table links", async () => {
  const source = new Excel.Workbook();
  const scan = source.addWorksheet("RAWLOGS");
  const time = new Date("2026-12-02T05:48:56Z");
  scan.addTable({
    name: "Scans",
    ref: "A1",
    columns: [{ name: "Employee ID" }, { name: "Timestamp" }],
    rows: [["001", time]],
  });
  scan.getCell("B2").numFmt = "yyyy-mm-dd hh:mm:ss";
  source.addWorksheet("Employees").addRow(["001", "<x:sheet> & test"]);
  const zip = await JSZip.loadAsync(await source.xlsx.writeBuffer());
  const rel = "xl/worksheets/_rels/sheet1.xml.rels";
  const links = await zip.file(rel).async("string");
  assert.match(links, /\.\.\/tables\//);
  zip.file(rel, links.replace("../tables/", "/xl/tables/"));
  for (const part of zip.file(/^xl\/.*\.xml$/)) {
    const xml = await part.async("string");
    if (
      !xml.includes(
        'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      )
    )
      continue;
    zip.file(
      part.name,
      xml
        .replace('xmlns="', 'xmlns:x="')
        .replace(/<(\/?)([a-zA-Z][\w.-]*)(?=[ />])/g, "<$1x:$2"),
    );
  }
  const bytes = await zip.generateAsync({ type: "uint8array" });
  const [logs, people] = await readBook({
    name: "data.xlsx",
    arrayBuffer: () => bytes,
  });
  assert.equal(logs.name, "RAWLOGS");
  assert.deepEqual(logs.rows[1], ["001", time]);
  assert.deepEqual(people.rows[0], ["001", "<x:sheet> & test"]);
});

test("Unreadable Excel files show recovery instructions instead of parser errors", async () => {
  await assert.rejects(
    readBook({
      name: "broken.xlsx",
      arrayBuffer: () => new Uint8Array([0, 1]),
    }),
    /save an unprotected .xlsx copy/,
  );
});

import {
  employeeFields,
  masterSheets,
  newDates,
  saveEmployee,
} from "./admin.mjs";
test("One manually entered employee and one shift can process a device log without a separate master file", () => {
  const record = employeeFields(null, "", setup.range);
  Object.assign(record, { id: "001", name: "Alex", rate: "700" });
  Object.assign(record.schedule[0], { start: "22:00", end: "06:00" });
  const master = saveEmployee(null, setup.name, "", record);
  const data = processMaster(punches, master, setup);
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].id, "001");
  assert.equal(data.rows[0].rawRegular, 480);
  assert.equal(data.rows[0].rawOT, 30);
});

test("Admin reports distinguish pending and rejected OT, and count only approvals", () => {
  const data = processMaster(
    punches,
    readMaster(masterFixture(), setup.name),
    setup,
  );
  const { line } = data.rows[0];
  for (const [choice, label] of [
    [undefined, "Pending"],
    [false, "Rejected"],
    [true, "Approved"],
  ]) {
    const decisions = new Map(choice === undefined ? [] : [[line, choice]]);
    const approved = new Set(choice ? [line] : []);
    const report = masterReport(data, setup, approved, undefined, decisions);
    assert.equal(report.Summary[1][7], choice ? 30 : 0);
    const daily = report["Daily records"];
    assert.equal(daily[0][16], "OT decision");
    assert.equal(daily[1][16], label);
    assert.equal(daily[2][16], "");
  }
  assert.equal(
    masterReport(data, setup, new Set())["Daily records"][0].includes(
      "OT decision",
    ),
    false,
  );
});

test("Admin edits preserve rates, leading zeros, unscheduled days and overnight shifts across master round trips", () => {
  const range = { from: "2026-12-01", to: "2026-12-02" };
  const record = employeeFields(null, "", range);
  assert.deepEqual(newDates(range), ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(newDates({ from: "", to: "" }), []);
  Object.assign(record, {
    name: "Alex",
    id: "001",
    rate: "650.25",
    position: "Operator",
    check: "Verify",
  });
  Object.assign(record.schedule[0], {
    start: "22:00",
    end: "06:00",
    department: "Packing",
  });
  record.schedule[1].remark = "RD";
  const first = saveEmployee(null, "Froneri", "", record);
  assert.equal(first.entries[0].span, 480);
  assert.equal(first.entries[1].scheduled, false);
  assert.throws(
    () => saveEmployee(first, "Froneri", "", record),
    /already exists/,
  );
  const next = employeeFields(first, "001");
  next.name = "Alex Taylor";
  const changed = saveEmployee(first, "Froneri", "001", next);
  assert.equal(first.people.get("001").name, "Alex");
  assert.equal(changed.entries[0].name, "Alex Taylor");
  assert.equal(changed.people.get("001").rate, 650.25);
  assert.equal(changed.entries[0].rate, undefined);
  const second = saveEmployee(changed, "Froneri", "", {
    ...employeeFields(changed, ""),
    id: "002",
    name: "Morgan",
  });
  const tables = masterSheets(second, "Froneri");
  assert.deepEqual(tables.Employees[1], [
    "001",
    "Alex Taylor",
    "Froneri",
    "Operator",
    650.25,
    "Verify",
  ]);
  assert.equal(tables.Schedules.length, 5);
  const reloaded = readMaster(
    Object.entries(tables).map(([name, rows]) => ({ name, rows })),
    "Froneri",
  );
  assert.deepEqual(employeeFields(reloaded, "001"), next);
});
test("Admin rejects incomplete or overlapping shifts without changing the employee", () => {
  const master = readMaster(masterFixture(), "Froneri");
  const edit = employeeFields(master, "001");
  edit.schedule[1].start = "05:30";
  assert.throws(
    () => saveEmployee(master, "Froneri", "001", edit),
    /both shift times/,
  );
  edit.schedule[1].end = "08:00";
  assert.throws(
    () => saveEmployee(master, "Froneri", "001", edit),
    /Overlapping/,
  );
  assert.equal(employeeFields(master, "001").schedule[1].start, "");
});

test("Unexpected date in a rate cell stays out of calculations and is flagged in Admin", () => {
  const sheets = masterFixture();
  sheets[0].rows[0].push("Daily rate (PHP)");
  sheets[0].rows[1].push(new Date("2025-02-03T00:00:00Z"));
  const master = readMaster(sheets, "Froneri");
  const person = master.people.get("001");
  assert.equal(person.rate, "2025-02-03");
  assert.equal(person.check, "Verify rate");
  assert.equal(processMaster(punches, master, setup).rows[0].rawRegular, 480);
});

import { buildBook } from "./excel.mjs";
import { estimatePay, exampleRules, paySchema, breakOverlap } from "./pay.mjs";

test("Excel Summary stores elapsed time over 24h, including zero, without changing raw detail or shift counts", async () => {
  const rows = [
    ["Employee ID", "Shifts", "Regular min", "Approved OT min", "Total min"],
    ["007", 12, 6480, 0, 6485],
  ];
  const book = await buildBook({ Summary: rows, Daily: rows });
  const summary = book.getWorksheet("Summary");
  assert.equal(summary.getCell("A2").value, "007");
  assert.equal(summary.getCell("B2").value, 12);
  assert.equal(summary.getCell("C1").value, "Regular");
  assert.equal(summary.getCell("C2").value, 4.5);
  assert.equal(summary.getCell("D2").value, 0);
  assert.equal(summary.getCell("E2").value, 6485 / 1440);
  assert.equal(summary.getCell("D2").numFmt, '[h]"h "mm"m"');
  assert.equal(book.getWorksheet("Daily").getCell("C2").value, 6480);
  assert.equal(rows[1][2], 6480);
  const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer());
  assert.match(
    await zip.file("xl/worksheets/sheet1.xml").async("string"),
    /<c r="C2"[^>]*><v>4\.5<\/v>/,
  );
});

test("Gross estimate uses paired shift overlap and only approved OT, rounding at the cutoff", async () => {
  const data = processMaster(
    punches,
    readMaster(masterFixture(), "Froneri"),
    setup,
  );
  data.people.get("001").rate = 700;
  data.people.get("002").rate = 800;
  const overnight = data.rows[0];
  assert.equal(estimatePay(data, new Set(), exampleRules)[0].gross, 700);
  assert.equal(
    estimatePay(data, new Set([overnight.line]), {
      ...exampleRules,
      shortBreak: 30,
      multiplier: 1.5,
      hours: 7.5,
    })[0].gross,
    770,
  );
  data.rows = Array.from({ length: 12 }, (_, i) => ({
    ...overnight,
    line: i + 1,
    span: 540,
    rawRegular: 540,
    rawOT: i < 10 ? 30 : 0,
    rawEnd: overnight.a + 570,
  }));
  data.rows.push({
    ...data.rows[0],
    line: 13,
    paired: false,
    rawOT: null,
    rawRegular: null,
    hold: "Missing in",
  });
  const approved = new Set(data.rows.map((r) => r.line));
  const [r] = estimatePay(data, approved, exampleRules);
  assert.equal(r.regular, 5760);
  assert.equal(r.breaks, 720);
  assert.equal(r.ot, 300);
  assert.equal(r.base, 8400);
  assert.equal(r.extra, 546.88);
  assert.equal(r.gross, 8946.88);
  assert.match(r.status, /1 held/);
  assert.equal(estimatePay(data, new Set(), exampleRules)[0].gross, 8400);
  const normal = masterReport(data, setup, approved);
  assert.equal(normal["Gross estimate"], undefined);
  assert.ok(!JSON.stringify(normal).includes("700"));
  const withPay = masterReport(data, setup, approved, {
    rules: exampleRules,
    items: [r],
  });
  assert.deepEqual(withPay.Summary, normal.Summary);
  const book = await buildBook(withPay);
  assert.equal(book.getWorksheet("Summary").getCell("F2").value, 4.5);
  assert.equal(book.getWorksheet("Daily records").getCell("M2").value, 540);
  const pay = book.getWorksheet("Gross estimate");
  assert.equal(pay.getCell("E2").value, 4);
  assert.equal(pay.getCell("I2").value, 8946.88);
  assert.match(pay.getCell("I2").numFmt, /₱/);
});

test("Invalid rates, flags and missing pairs have blank pay, dates and scan warnings stay visible", () => {
  const data = processMaster(
    punches,
    readMaster(masterFixture(), "Froneri"),
    setup,
  );
  const person = data.people.get("001");
  data.people.get("002").rate = 800;
  for (const rate of [
    "",
    0,
    -1,
    Infinity,
    "2026-01-01",
    "1e2",
    "700.001",
    null,
  ]) {
    person.rate = rate;
    const [a, b] = estimatePay(data, new Set(), exampleRules);
    assert.equal(a.gross, null);
    assert.match(a.status, /Verify daily rate/);
    assert.equal(b.gross, null);
    assert.match(b.status, /No paired shifts/);
  }
  person.rate = "725.25";
  person.check = "Review";
  data.days = 0;
  data.rows[0].note = "Repeated minute";
  const [a] = estimatePay(data, new Set(), exampleRules);
  assert.equal(a.gross, null);
  assert.match(a.status, /Missing dates/);
  assert.match(a.status, /Check scans/);
  person.check = "";
  assert.equal(estimatePay(data, new Set(), exampleRules)[0].gross, 725.25);
});

test("Break overlap respects actual attendance and validation rejects invalid pay settings", () => {
  const shift = {
    a: 1320,
    span: 540,
    scheduled: true,
    rawStart: 1320,
    rawEnd: 1580,
  };
  assert.equal(breakOverlap(shift, 60), 20);
  assert.equal(breakOverlap({ ...shift, rawEnd: 1559 }, 60), 0);
  const schema = paySchema([shift, { scheduled: true, span: 120 }]);
  assert.ok(schema.safeParse(exampleRules).success);
  for (const change of [
    { hours: NaN },
    { hours: 0 },
    { hours: 24.1 },
    { multiplier: 0.8 },
    { shortBreak: -1 },
    { shortBreak: 120 },
    { longBreak: 540 },
    { longBreak: 0.1 },
  ]) {
    assert.ok(!schema.safeParse({ ...exampleRules, ...change }).success);
  }
});

import { readBiometricReport } from "./rawlogs.mjs";

test("Standalone A–G report uses raw times only and retains row references across overnight dates", () => {
  const rows = [
    ["001"],
    [],
    [],
    [],
    [],
    ["", "Date", "Day", "Time In", "Time Out", "Regular", "RAWLOGS"],
    [
      "001",
      new Date("2025-02-03T00:00Z"),
      "Mon",
      "01:00",
      "02:00",
      1,
      "21:59:27",
    ],
    ["", "2025-02-04", "Tue", "", "", "", "06:51:16 06:51:16"],
    ["002"],
    [],
    [],
    [],
    [],
    ["", "Date", "Day", "Time In", "Time Out", "Regular", "RAWLOGS"],
    ["002", "2025-02-03", "Mon", "", "", "", "08:12 17:00"],
  ];
  const read = () => readBiometricReport([{ name: "ALL", rows }]);
  const { scans, lines } = read();
  const data = processMaster(
    scans,
    readMaster(masterFixture(), "Froneri"),
    setup,
    lines,
  );
  assert.equal(data.imported, 5);
  assert.deepEqual(
    data.scans.map((r) => r.line),
    [7, 8, 8, 15, 15],
  );
  assert.equal(data.rows[0].rawRegular, 480);
  assert.equal(data.rows[0].rawOT, 30);
  assert.match(data.rows[0].note, /Repeated minute/);
  assert.equal(data.rows[1].rawRegular, 528);
  rows[6][8] = "22:00";
  assert.equal(read(), null);
  rows[6].length = 7;
  rows[6][0] = "002";
  assert.throws(read, /employee ID/);
  rows[6][0] = "001";
  rows[6][6] = "28:31";
  assert.throws(read, /time on report row 7/);
  rows[6][6] = "21:00";
  rows[6][1] = "02/03/25";
  assert.throws(read, /date on report row 7/);
  rows[0] = [];
  assert.throws(read, /employee ID/);
});

test("Unassigned punches are flagged in gross estimates, and unsupported rates are marked in Admin", () => {
  const fixture = masterFixture();
  fixture[0].rows[0].push("Daily rate (PHP)");
  fixture[0].rows[1].push(700);
  fixture[0].rows[2].push(700.001);
  const master = readMaster(fixture, "Froneri");
  assert.equal(master.people.get("002").check, "Verify rate");
  const data = processMaster(
    [...punches, ["001", "2025-02-04 20:00"]],
    master,
    { ...setup, range: {} },
  );
  const [item] = estimatePay(data, new Set(), exampleRules);
  assert.equal(item.gross, 700);
  assert.match(item.status, /Check scans/);
});

import { needsAttention, statusFor } from "./master.mjs";
test("Review includes early exits and late starts beyond grace even without OT", () => {
  const r = { paired: true, rawLate: 5, rawEarly: 0, rawOT: 0 };
  assert.equal(needsAttention(r, 5), false);
  assert.equal(needsAttention(r, 4), true);
  assert.equal(needsAttention({ ...r, rawEarly: 2 }, 5), true);
  assert.equal(statusFor({ ...r, rawEarly: 2 }, 5), "Early exit");
  assert.equal(statusFor({ ...r, rawEarly: 2 }, 0), "Late · Early exit");
});

test("Repeated headers preserve blank CSV rows for block ID offsets and scan references", async () => {
  const csv = [
    "001,Sample,,,,,",
    ",,,,,,",
    ",,,,,,",
    ",,,,,,",
    ",,,,,,",
    ",DATE,DAY,TIME IN,TIME OUT,REGULAR,RAWLOGS",
    ",2025-02-03,Mon,,,,09:15 17:00",
  ].join("\n");
  const sheets = await readBook({ name: "report.csv", text: async () => csv });
  const { scans, lines } = readBiometricReport(sheets);
  assert.equal(scans[1][0], "001");
  assert.deepEqual(lines, [null, 7, 7]);
});

import {
  deviceDefaults,
  deviceRows,
  readDevice,
  looksUnlabeled,
  standardLog,
} from "./device.mjs";

test("Device CSV infers overnight pairs from split columns, retains blank row offsets and pays only approved OT", async () => {
  const [sheet] = await readBook({
    name: "scanner.csv",
    text: async () =>
      [
        "Terminal,Badge No,Scan date,Scan time",
        "Gate A,001,2025-02-03,21:59:27",
        "",
        "Gate A,001,2025-02-04,06:51:16",
      ].join("\n"),
  });
  assert.equal(looksUnlabeled([sheet]), true);
  const map = deviceDefaults(deviceRows(sheet));
  assert.equal(map.first, 2);
  const master = readMaster(masterFixture(), "Froneri");
  master.people.get("001").rate = 700;
  const data = readDevice(sheet, map, master, setup);
  assert.deepEqual(
    data.scans.map((s) => [s.line, s.clock]),
    [
      [2, "21:59:27"],
      [4, "06:51:16"],
    ],
  );
  assert.equal(data.rows[0].rawRegular, 480);
  assert.equal(data.rows[0].rawOT, 30);
  const approved = new Set([data.rows[0].line]);
  const pay = {
    rules: exampleRules,
    items: estimatePay(data, approved, exampleRules),
  };
  assert.equal(estimatePay(data, new Set(), exampleRules)[0].gross, 700);
  assert.equal(pay.items[0].gross, 754.69);
  const report = masterReport(data, setup, approved, pay);
  assert.deepEqual(report["Daily records"][1].slice(-3), [0, 480, 510]);
  assert.deepEqual(report["Daily records"][2].slice(-3), [null, null, null]);
  assert.equal(report["Scan evidence"][2][3], 4);
});

test("Device codes require explicit mapping and direction conflicts cannot be approved", () => {
  const sheet = {
    name: "Reader",
    rows: [
      ["User ID", "Date Time", "State"],
      ["001", "2025-02-03 21:59", 0],
      ["001", "2025-02-04 06:51", 1],
    ],
  };
  assert.equal(looksUnlabeled([sheet]), false);
  const map = deviceDefaults(sheet.rows);
  const run = (fields) =>
    readDevice(
      sheet,
      { ...map, ...fields },
      readMaster(masterFixture(), "Froneri"),
      setup,
    );
  assert.throws(() => run({}), /Scan row 2.*direction/);
  assert.throws(() => run({ inCode: "0", outCode: "0" }), /distinct/);
  assert.throws(() => run({ event: "1" }), /different column/);
  const reversed = run({ inCode: "1", outCode: "0" });
  assert.equal(reversed.rows[0].hold, "Direction conflict");
  assert.equal(reversed.rows[0].rawRegular, null);
  assert.equal(
    masterReport(reversed, setup, new Set([reversed.rows[0].line]))
      .Summary[1][7],
    0,
  );
  const data = run({ inCode: "0", outCode: "1" });
  assert.equal(data.rows[0].rawOT, 30);
  assert.equal(
    masterReport(data, setup, new Set())["Scan evidence"][2][6],
    "OUT",
  );
});

test("Device mapper supports alternate headers, regional and native dates, rejects bad input", () => {
  const sheet = {
    name: "Logs",
    rows: [
      ["Report"],
      ["Ac No", "Punch time"],
      ["001", "03/02/2025 9:59 PM"],
      ["001", "04/02/2025 6:51 AM"],
    ],
  };
  const map = deviceDefaults(sheet.rows);
  assert.equal(map.first, 3);
  const run = (fields) =>
    readDevice(
      sheet,
      { ...map, ...fields },
      readMaster(masterFixture(), "Froneri"),
      setup,
    );
  assert.throws(() => run({}), /text date order/);
  assert.equal(run({ order: "DMY" }).rows[0].rawOT, 30);
  sheet.rows[2][1] = "2025-02-03 07:00:00Z";
  assert.throws(() => run({}), /Scan row 3/);
  sheet.rows[2][1] = new Date("2025-02-03T21:59:07Z");
  sheet.rows[3][1] = new Date("2025-02-04T06:51:00Z");
  assert.equal(run({}).scans[0].clock, "21:59:07");
  sheet.rows[2][0] = "1";
  assert.throws(() => run({}), /Unknown employee ID on scan row 3/);
});

test("Quick import keeps CSV source positions and routes regional dates to the mapper", async () => {
  const sheets = await readBook({
    name: "logs.csv",
    text: async () =>
      "Employee ID,Timestamp\n\n001,2025-02-03 21:59\n001,2025-02-04 06:51",
  });
  const file = standardLog(sheets);
  assert.deepEqual(file.lines, [1, 3, 4]);
  assert.equal(file.scans.length, 3);
  sheets[0].rows[1][1] = "02/03/2025 21:59";
  assert.equal(standardLog(sheets), null);
  assert.ok(looksUnlabeled(sheets));
});

test("Unfamiliar direction headers keep the labeled-file mapper available", () => {
  for (const name of ["Movement", "Reader action"]) {
    const sheets = [
      {
        rows: [
          ["Employee ID", "Timestamp", name],
          ["001", "2025-02-03 08:00", "IN"],
          ["001", "2025-02-03 17:00", "OUT"],
        ],
      },
    ];
    assert.equal(looksUnlabeled(sheets), false);
    const { rows } = sheets[0];
    assert.match(
      convert(rows, 1, { id: "0", timestamp: "1", event: "2" }, false, "MDY"),
      /08:00:00,IN/,
    );
  }
});

test("Scans outside the shift windows remain visible and flag the estimate without adding time", () => {
  const sheet = {
    name: "Reader",
    rows: [
      ["ID", "Timestamp", "Event"],
      ["002", "2025-02-03 05:59", "IN"],
      ["002", "2025-02-03 08:00", "IN"],
      ["002", "2025-02-03 17:00", "OUT"],
    ],
  };
  const master = readMaster(masterFixture(), "Froneri");
  master.people.get("002").rate = 700;
  const data = readDevice(sheet, deviceDefaults(sheet.rows), master, setup);
  const shift = data.rows[1];
  assert.equal(shift.rawRegular, 540);
  assert.equal(shift.rawOT, 0);
  assert.match(shift.scans, /05:59:00 IN \(unassigned\)/);
  assert.match(shift.note, /Unassigned scan/);
  const [, item] = estimatePay(data, new Set(), exampleRules);
  assert.match(item.status, /Check scans/);
  assert.equal(item.gross, 700);
});
