import { paySheet, payNotes, validDailyRate, paidMinutes } from "./pay.mjs";
import { clock, day } from "./excel.mjs";
import { matchScans } from "./comparison.mjs";
import { stamp } from "./hours.mjs";

const text = (v) => String(v ?? "").trim();
const tab = (sheets, name) =>
  sheets.find((s) => s.name.trim().toLowerCase() === name);
export const isMaster = (sheets) =>
  !!tab(sheets, "employees") && !!tab(sheets, "schedules");
export function isClockLog(sheets) {
  const header = sheets[0]?.rows[0];
  return (
    sheets.length === 1 &&
    header?.length === 2 &&
    ["employee id", "biometric no.", "biometric no"].includes(
      text(header[0]).toLowerCase(),
    ) &&
    text(header[1]).toLowerCase() === "timestamp"
  );
}

function readTable(sheet, required, consume) {
  const headers = Array.from(sheet.rows[0] || [], (v) => text(v).toLowerCase());
  if (
    required.some((key) => !headers.includes(key)) ||
    new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length
  )
    throw Error(
      sheet.name +
        " needs unique headers including " +
        required.join(", ") +
        ".",
    );
  sheet.rows.forEach((row, i) => {
    if (!i || !row.some(text)) return;
    try {
      consume((key) => row[headers.indexOf(key)], i + 1);
    } catch (e) {
      throw Error(sheet.name + " row " + (i + 1) + ". " + e.message);
    }
  });
}

function minutes(v) {
  const [h, m, s] = clock(v).split(":").map(Number);
  if (s) throw Error("Use whole minutes for shift times.");
  return h * 60 + m;
}

export const masterlistSheet = "Pay Group Members";
export const masterlistHeaders = [
  "Biometric No.",
  "Member ID",
  "Member Name",
  "Position",
  "Daily Rate",
];

function identifier(value, label) {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value.trim();
  if (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value < 1e15
  )
    return String(value);
  throw Error("Enter " + label + " as text to preserve the exact ID.");
}

function readPeople(employees, client, list = false, dual = false) {
  const members = new Set();
  const people = new Map();
  readTable(
    employees,
    dual
      ? ["biometric no.", "member id", "member name"]
      : ["employee id", "name", ...(list ? [] : ["client"])],
    (get) => {
      const id = identifier(
          get(dual ? "biometric no." : "employee id"),
          "Biometric No.",
        ),
        memberId = identifier(get("member id"), "Member ID"),
        name = text(get(dual ? "member name" : "name"));
      if (dual && (!id || !memberId || !name))
        throw Error("Biometric No., Member ID and Member Name are required.");
      if (dual && people.has(id)) throw Error("Duplicate Biometric No.");
      if (memberId && members.has(memberId))
        throw Error("Duplicate Member ID.");
      if (memberId) members.add(memberId);
      if (!id || !name || people.has(id))
        throw Error("Missing name or missing or duplicate employee ID.");
      if (
        (!list || text(get("client"))) &&
        text(get("client")).toLowerCase() !== client.toLowerCase()
      )
        throw Error("Client does not match the selected client.");
      // Invalid rates must not block attendance or turn dates into peso amounts.
      const rawRate = get(dual ? "daily rate" : "daily rate (php)");
      const rate =
        typeof rawRate === "number"
          ? rawRate
          : rawRate instanceof Date && Number.isFinite(rawRate.getTime())
            ? rawRate.toISOString().slice(0, 10)
            : text(rawRate);
      const invalidRate = rate !== "" && !validDailyRate(rate);
      people.set(id, {
        name,
        ...(memberId ? { memberId } : {}),
        position: text(get("position")),
        rate,
        check: text(get("rate check")) || (invalidRate ? "Verify rate" : ""),
      });
    },
  );
  if (!people.size)
    throw Error("Add at least one employee to the Employees sheet.");
  return people;
}

export function readEmployeeList(sheets, client) {
  const source = tab(sheets, masterlistSheet.toLowerCase());
  const employees = source || tab(sheets, "employees");
  if (!employees || sheets.length !== 1)
    throw Error("Choose a masterlist with one Pay Group Members sheet.");
  const dual =
    !!source ||
    employees.rows[0]?.some((h) => text(h).toLowerCase() === "biometric no.");
  return {
    people: readPeople(employees, client, true, dual),
    days: [],
    entries: [],
  };
}

export function readMaster(sheets, client) {
  const entries = [],
    dates = new Set(),
    seen = new Set();
  const employees = tab(sheets, "employees"),
    schedules = tab(sheets, "schedules");
  if (!employees || !schedules)
    throw Error("The employee master needs Employees and Schedules sheets.");
  const people = readPeople(employees, client);
  readTable(
    schedules,
    ["employee id", "date", "shift start", "shift end"],
    (get, line) => {
      const id = text(get("employee id")),
        date = day(get("date"), "MDY"),
        key = id + "@" + date;
      if (!people.has(id)) throw Error("Employee ID missing from Employees.");
      if (seen.has(key)) throw Error("Duplicate employee and work date.");
      seen.add(key);
      dates.add(date);
      const start = get("shift start"),
        end = get("shift end");
      const scheduled = !!(text(start) || text(end));
      const a = scheduled ? minutes(start) : 0,
        span = scheduled ? (minutes(end) - a + 1440) % 1440 : 0;
      if (scheduled && !span) throw Error("Shift start and end must differ.");
      entries.push({
        id,
        name: people.get(id).name,
        position: people.get(id).position,
        date,
        scheduled,
        a,
        span,
        line,
        section: id,
        schedule: scheduled
          ? clock(start).slice(0, 5) +
            " – " +
            clock(end).slice(0, 5) +
            (a + span >= 1440 ? " +1" : "")
          : "",
        department: text(get("department")),
        remark: text(get("remark")),
      });
    },
  );
  if (!entries.length) throw Error("No dated schedules in the master.");
  const days = [...dates].sort();
  if (entries.length !== people.size * days.length)
    throw Error(
      "Include every employee for each date, even if shift times are blank.",
    );
  const ends = new Map();
  entries.sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  for (const r of entries) {
    if (!r.scheduled) continue;
    const start = stamp(r.date, r.a);
    if (start < ends.get(r.id))
      throw Error("Overlapping shifts on schedule row " + r.line + ".");
    ends.set(r.id, start + r.span * 60000);
  }
  return { people, days, entries };
}

export function processMaster(
  logs,
  master,
  config,
  sourceLines,
  directions,
  outage = false,
) {
  const { days, people } = master;
  const from = config.range.from || days[0],
    to = config.range.to || days.at(-1);
  const entries = master.entries.map((r) => ({ ...r }));
  const rows = entries.filter((r) => r.date >= from && r.date <= to);
  if (!rows.length)
    throw Error(
      "No employee dates in this cutoff. Check the cutoff or master file.",
    );
  if (logs.length > 10001)
    throw Error("Split this export into batches of up to 10,000 scans.");
  const evidence = [];
  logs.forEach((row, i) => {
    if (!i) return;
    const line = sourceLines?.[i] ?? i + 1;
    const id = text(row[0]),
      value = row[1];
    if (!people.has(id))
      throw Error(
        "Unknown employee ID on scan row " + line + ". Check the master file.",
      );
    if (
      row.length !== 2 ||
      (!(value instanceof Date) &&
        !/^\d{4}-\d\d-\d\d[ T]\d{1,2}:\d\d(:\d\d)?$/.test(text(value)))
    )
      throw Error("Use YYYY-MM-DD HH:MM:SS on scan row " + line + ".");
    const date = day(value, "MDY");
    if (
      stamp(date) < stamp(days[0], -1440 * 2) ||
      stamp(date) > stamp(days.at(-1), 1440 * 2)
    )
      throw Error(
        "Scan row " +
          line +
          " falls outside the master period and its adjacent dates.",
      );
    evidence.push({
      punchIndex: i,
      section: id,
      date,
      clock: clock(value),
      line,
      direction: directions?.[i],
    });
  });
  if (outage && (evidence.length || !rows.some((r) => r.scheduled)))
    throw Error("Choose scheduled work dates without a file for an outage.");
  if (!outage && !evidence.length) throw Error("No biometric scans found.");
  matchScans(entries, evidence, config.otStep);
  // Keep out-of-window punches visible without treating them as payable.
  const byDate = new Map(rows.map((r) => [r.id + "@" + r.date, r]));
  for (const scan of evidence) {
    const r = byDate.get(scan.section + "@" + scan.date);
    // A next-day IN may fall inside the prior shift's extended OT window.
    // Keep the conflict on that shift, but also require a code for this day.
    if (
      r &&
      !r.scheduled &&
      scan.target &&
      scan.direction &&
      scan.direction !== scan.role
    ) {
      r.scans = [r.scans, scan.clock].filter(Boolean).join(" ");
      r.note = "Direction conflict";
      scan.reviewLine = r.line;
      (scan.related ??= []).push(r.line);
    }
    if (scan.target || scan.related?.length) continue;
    if (!r?.scheduled) continue;
    const trace =
      "Row " +
      scan.line +
      " " +
      scan.clock +
      (scan.direction ? " " + scan.direction.toUpperCase() : "") +
      " (unassigned)";
    r.scans = [r.scans, trace].filter(Boolean).join(" / ");
    if (!r.note.includes("Unassigned scan"))
      r.note = [r.note, "Unassigned scan"].filter(Boolean).join(" · ");
    scan.related = [r.line];
  }
  const included = new Set(rows.map((r) => r.line));
  const scans = evidence.filter(
    (s) =>
      s.related?.some((line) => included.has(line)) ||
      (!s.target && s.date >= from && s.date <= to),
  );
  return {
    rows,
    contextRows: entries.filter((r) => r.scheduled && !included.has(r.line)),
    scans,
    from,
    to,
    people,
    ...(outage ? { outage: true } : {}),
    punches: evidence.map((s) => [
      s.section,
      s.date + " " + s.clock,
      s.line,
      s.direction ?? null,
    ]),
    imported: evidence.length,
    employees: people.size,
    days: days.filter((d) => d >= from && d <= to).length,
  };
}

export function masterReport(data, config, approved, pay, decisions) {
  const people = new Map();
  const detail = [
    [
      "Employee ID",
      "Name",
      "Position",
      "Work date",
      "Department",
      "Schedule",
      "Remark",
      "In",
      "Out",
      "Status",
      "Late min",
      "Early exit min",
      "Regular min before breaks",
      "Potential OT min",
      "Approved OT min",
      "Scan references",
      ...(decisions ? ["OT decision"] : []),
      ...(pay
        ? [
            "Unpaid break min",
            "Regular min after breaks",
            "Total min incl. approved OT",
          ]
        : []),
    ],
  ];
  const targets = new Map();
  for (const r of data.rows) {
    targets.set(r.line, r.date);
    if (!people.has(r.id)) people.set(r.id, [r.id, r.name, 0, 0, 0, 0, 0, 0]);
    const total = people.get(r.id);
    total[2] += Number(r.scheduled);
    total[3] += Number(r.paired);
    total[4] += Number(!!r.hold);
    total[5] += r.rawRegular || 0;
    total[6] += r.rawOT || 0;
    const ot = r.paired && approved.has(r.line) ? r.rawOT : 0;
    total[7] += ot;
    detail.push([
      r.id,
      r.name,
      r.position,
      r.date,
      r.department,
      r.schedule,
      r.remark,
      r.rawIn,
      r.rawOut,
      statusFor(r, config.grace),
      r.rawLate,
      r.rawEarly,
      r.rawRegular,
      r.rawOT,
      ot,
      r.scans,
      ...(decisions
        ? [
            r.rawOT > 0
              ? approved.has(r.line)
                ? "Approved"
                : decisions.get(r.line) === false
                  ? "Rejected"
                  : "Pending"
              : "",
          ]
        : []),
      ...(pay ? paidMinutes(r, pay.rules, ot) : []),
    ]);
  }
  const corrected = data.rows.filter((r) => r.correction);
  const sheets = {
    Summary: [
      [
        "Employee ID",
        "Name",
        "Scheduled shifts",
        "Paired shifts",
        "Held shifts",
        "Regular min before breaks",
        "Potential OT min",
        "Approved OT min",
      ],
      ...people.values(),
    ],
    ...(pay ? { "Gross estimate": paySheet(pay.items) } : {}),
    "Daily records": detail,
    ...(corrected.length
      ? {
          Corrections: [
            [
              "Employee ID",
              "Name",
              "Work date",
              "Recorded in",
              "Recorded out",
              "Corrected in",
              "Corrected out",
            ],
            ...corrected.map((r) => [
              r.id,
              r.name,
              r.date,
              r.original.rawIn,
              r.original.rawOut,
              r.rawIn,
              r.rawOut,
            ]),
          ],
        }
      : {}),
    "Scan evidence": [
      [
        "Employee ID",
        "Scan date",
        "Scan time",
        "Source row",
        "Candidate edge",
        "Work date",
        ...(data.labeled ? ["Device direction"] : []),
      ],
      ...data.scans.map((v) => [
        v.section,
        v.date,
        v.clock,
        v.line,
        v.role,
        (v.related || [])
          .map((line) => targets.get(line))
          .filter(Boolean)
          .join(", "),
        ...(data.labeled ? [v.direction.toUpperCase()] : []),
      ]),
    ],
    Rules: [
      ["Field", "Value"],
      ["Client", config.name],
      ...(data.deviceSheet
        ? [
            ["Scan worksheet", data.deviceSheet],
            [
              "Punch matching",
              data.labeled
                ? "Device directions checked against schedules. Conflicts held."
                : "Directions inferred from scheduled shifts.",
            ],
          ]
        : []),
      ["From", data.from],
      ["Through", data.to],
      ["Grace minutes", config.grace],
      ["OT step minutes", config.otStep],
      [
        "Regular time",
        "Shift overlap before break deductions. Held shifts have no calculated hours.",
      ],
      ["Overtime", "Only approved post-shift OT counts."],
      [
        "Units",
        "Summary durations use elapsed hours and minutes. Daily records use minutes.",
      ],
      ...(pay ? payNotes(pay.rules) : []),
    ],
  };
  // Keep the original scan key and add the external ID to each employee row.
  if ([...data.people.values()].some((p) => p.memberId)) {
    for (const rows of Object.values(sheets)) {
      if (rows[0][0] !== "Employee ID") continue;
      rows[0][0] = "Biometric No.";
      rows[0].splice(1, 0, "Member ID");
      for (const row of rows.slice(1))
        row.splice(1, 0, data.people.get(row[0])?.memberId || "");
    }
  }
  return sheets;
}
export function needsAttention(r, grace) {
  return Boolean(
    r.correction ||
    r.hold ||
    r.note ||
    r.rawOT ||
    r.rawLate > grace ||
    r.rawEarly > 0,
  );
}

export function statusFor(r, grace) {
  if (!r.paired) return r.hold || r.note || r.remark || "No schedule";
  const late = r.rawLate > grace;
  return [
    r.correction && "Corrected",
    late ? "Late" : !r.rawEarly && "On time",
    r.rawEarly > 0 && "Early exit",
    r.note,
  ]
    .filter(Boolean)
    .join(" · ");
}
