// Work in integer wall-clock minutes. A raw scan has no direction in this report.
// Do not consult D/E/V or saved OT when choosing a punch.
const dayBase = (date) => Date.parse(date + "T00:00Z") / 60000;
const pad = (n) => String(n).padStart(2, "0");
const fmt = (m) => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
export const at = (m) =>
  fmt(((m % 1440) + 1440) % 1440) +
  (m >= 1440 ? " +" + Math.floor(m / 1440) : m < 0 ? " -1" : "");
export function scanTokens(v) {
  if (v == null || v === "") return [];
  if (v instanceof Date) return [v.toISOString().slice(11, 19)];
  if (typeof v === "number" && v >= 0 && v < 1) {
    const sec = Math.round(v * 86400) % 86400;
    return [fmt(Math.floor(sec / 60)) + ":" + pad(sec % 60)];
  }
  return String(v).trim().split(/\s+/).filter(Boolean);
}
export function compareRegister(sheet, entries, otStep = 30) {
  const evidence = [];
  const sections = new Set(entries.map((r) => r.section));
  let section = 0;
  sheet.rows.forEach((row, i) => {
    if (
      String(row?.[3] ?? "")
        .trim()
        .toUpperCase() === "TIME IN" &&
      String(row[4] ?? "")
        .trim()
        .toUpperCase() === "TIME OUT"
    )
      section = i + 1;
    if (!sections.has(section) || !(row[1] instanceof Date)) return;
    const date = row[1].toISOString().slice(0, 10);
    for (const clock of scanTokens(row[6])) {
      evidence.push({ section, date, line: i + 1, clock });
    }
  });
  return matchScans(entries, evidence, otStep, true);
}

// Pair against all shifts before filtering by work date. The master-list path
// has no recorded punches or paid totals to compare against.
export function matchScans(entries, evidence, otStep = 30, compare = false) {
  const groups = new Map();
  for (const row of entries) {
    const key = row.section;
    if (!groups.has(key))
      groups.set(key, { rows: [], scans: new Map(), bad: new Set() });
    groups.get(key).rows.push(row);
  }
  for (const source of evidence) {
    const { section, date, clock } = source;
    const group = groups.get(section);
    if (!group) throw Error("Scan has no matching employee schedule.");
    const valid = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(clock);
    source.role = valid ? "Unassigned" : "Invalid time";
    if (!valid) {
      group.bad.add(date);
      continue;
    }
    const [h, m] = clock.split(":").map(Number);
    const t = dayBase(date) + h * 60 + m;
    if (!group.scans.has(t)) group.scans.set(t, { t, refs: [] });
    group.scans.get(t).refs.push(source);
  }
  for (const { rows, scans, bad } of groups.values()) {
    const slots = rows
      .filter((r) => r.scheduled)
      .map((r) => {
        const d = dayBase(r.date),
          a = d + r.a;
        return { r, d, a, b: a + r.span, in: [], out: [], ties: [] };
      });
    for (const scan of scans.values()) {
      const choices = [];
      for (const slot of slots) {
        const di = Math.abs(scan.t - slot.a),
          offset = scan.t - slot.b;
        if (di <= 120) choices.push({ slot, kind: "in", dist: di });
        if (offset >= -120 && offset <= 720)
          choices.push({ slot, kind: "out", dist: Math.abs(offset) });
      }
      choices.sort((a, b) => a.dist - b.dist);
      if (!choices.length) continue;
      const { slot, kind, dist } = choices[0];
      if (choices[1]?.dist === dist) {
        for (const c of choices.filter((c) => c.dist === dist))
          c.slot.ties.push(scan);
        for (const ref of scan.refs) ref.role = "Tie";
        continue;
      }
      slot[kind].push(scan);
      for (const ref of scan.refs) {
        ref.target = slot.r.line;
        ref.role = kind;
      }
    }
    for (const r of rows) {
      Object.assign(r, {
        paired: false,
        rawIn: "",
        rawOut: "",
        rawStart: null,
        rawEnd: null,
        rawRegular: null,
        rawOT: null,
        rawLate: null,
        rawEarly: null,
        match: false,
        hold: "",
        note: "",
        scans: "",
      });
      if (!r.scheduled) {
        const spare = [...scans.values()]
          .flatMap((s) => s.refs)
          .filter((ref) => ref.date === r.date && !ref.target);
        r.scans = spare.map((ref) => ref.clock).join(" ");
        if (r.worked) r.hold = "Missing schedule";
        else if (spare.length) r.note = "Unassigned scan";
      }
    }
    for (const s of slots) {
      const { r, d, a, b } = s;
      const assigned = [...s.in, ...s.out].sort((l, h) => l.t - h.t);
      const between =
        s.in.length === 1 && s.out.length === 1
          ? [...scans.values()].filter(
              (scan) => scan.t > s.in[0].t && scan.t < s.out[0].t,
            )
          : [];
      const traces = [...new Set([...assigned, ...between, ...s.ties])].sort(
        (l, h) => l.t - h.t,
      );
      // Evidence can explain more than one hold without being assigned as a punch.
      if (!compare)
        for (const scan of traces)
          for (const ref of scan.refs) {
            (ref.related ??= []).push(r.line);
          }
      r.scans = traces
        .flatMap((x) =>
          x.refs.map(
            (v) =>
              (compare ? "G" : "Row ") +
              v.line +
              " " +
              v.clock +
              (v.direction ? " " + v.direction.toUpperCase() : ""),
          ),
        )
        .join(" / ");
      if (s.in.length === 1) r.rawIn = at(s.in[0].t - d);
      if (s.out.length === 1) r.rawOut = at(s.out[0].t - d);
      const x = s.in[0]?.t,
        y = s.out[0]?.t;
      r.recordedIn = s.in.length === 1 ? x - d : null;
      r.recordedOut = s.out.length === 1 ? y - d : null;
      if (r.identityIssue) r.hold = r.identityIssue;
      else if (s.ties.length) r.hold = "Tied scan";
      else if (
        bad.has(r.date) ||
        bad.has(
          new Date(Math.max(b, y ?? b) * 60000).toISOString().slice(0, 10),
        )
      )
        r.hold = "Invalid scan";
      else if (
        assigned.some((scan) =>
          scan.refs.some((ref) => ref.direction && ref.direction !== ref.role),
        )
      )
        r.hold = "Direction conflict";
      else if (s.in.length > 1 || s.out.length > 1)
        r.hold = "Multiple candidates";
      else if (x == null || y == null)
        r.hold =
          x == null && y == null
            ? "No pair"
            : x == null
              ? "Missing in"
              : "Missing out";
      else if (y <= x || y - x >= 1440 || Math.min(b, y) <= Math.max(x, a))
        r.hold = "Check sequence";
      else if (between.length) r.hold = "Intervening scan";
      if (r.hold) {
        r.note = [r.hold, r.issue].filter(Boolean).join(" · ");
        continue;
      }
      Object.assign(r, pairedMinutes(r, x - d, y - d, otStep));
      // Only now compare independent results with the recorded fields.
      r.match = r.start === r.rawStart && r.end === r.rawEnd;
      r.note = [
        r.issue,
        compare && !r.match && "Times differ",
        compare && r.rawOT !== r.ot && "OT differs",
        assigned.some((q) => q.refs.length > 1) && "Repeated minute",
        y - x >= 960 && "16h+ elapsed",
        r.annotation && "See H note",
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }
  return evidence;
}

export function pairedMinutes(row, x, y, otStep) {
  const a = row.a,
    b = a + row.span;
  return {
    paired: true,
    rawStart: x,
    rawEnd: y,
    rawRegular: Math.min(b, y) - Math.max(a, x),
    rawLate: Math.max(0, x - a),
    rawEarly: Math.max(0, b - y),
    rawOT: Math.floor(Math.max(0, y - b) / otStep) * otStep,
  };
}
