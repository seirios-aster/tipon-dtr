import { useGrid } from "./Grid.jsx";
import { breakOverlap } from "./pay.mjs";
import { ReviewTotals } from "./ReviewTotals.jsx";
import "./register.css";
import { rawCSV } from "./rawlogs.mjs";
import React, { useState } from "react";
import { useForm } from "react-hook-form";
import {
  Download,
  ShieldCheck,
  CalendarRange,
  ChevronDown,
} from "lucide-react";
import { saveBook } from "./excel.mjs";
import { stamp } from "./hours.mjs";
import { periodFor, cutoffOptions as periods } from "./cutoff.mjs";

const num = Number.isFinite;
const fmt = (m) =>
  num(m)
    ? (m < 0 ? "−" : "") +
      Math.floor(Math.abs(m) / 60) +
      "h " +
      String(Math.abs(m) % 60).padStart(2, "0") +
      "m"
    : "—";
const sum = (rows, key) => {
  const valid = rows.filter((r) => num(r[key]));
  return valid.length ? valid.reduce((a, r) => a + r[key], 0) : null;
};
const comparison = [
  ["Regular · K vs scans", "fileK", "rawRegular"],
  ["Regular · D/E/V overlap vs scans", "fileOverlap", "rawRegular"],
  ["Overtime · L vs scans", "ot", "rawOT"],
];
function compare(rows, file, raw) {
  const both = rows.filter((r) => r.paired && num(r[file]) && num(r[raw]));
  const a = sum(both, file),
    b = sum(both, raw);
  return [both.length, a, b, both.length ? b - a : null];
}
const reason = (r) =>
  [
    ...new Set(
      [r.hold, r.issue, r.note].filter(Boolean).flatMap((x) => x.split(" · ")),
    ),
  ].join(" · ");
const clearRow = (r) =>
  r.paired &&
  r.match &&
  !reason(r) &&
  num(r.rawStart) &&
  num(r.rawEnd) &&
  num(r.rawRegular) &&
  num(r.rawOT);
const numberCell = (n) => (num(n) ? n : null);
function simulate(r, policy, approved) {
  const minutes = policy[r.span];
  if (!clearRow(r) || minutes == null || minutes === "") return r;
  const unpaid = Number(minutes);
  const deduction = breakOverlap(r, unpaid);
  const net = Math.max(0, r.rawRegular - deduction);
  const otOK = approved[r.line] ? r.rawOT : 0;
  return { ...r, unpaid, deduction, net, otOK, total: net + otOK };
}

function Comparison({ rows }) {
  const grid = useGrid(
    comparison.map(([label, file, raw]) => [
      label,
      ...compare(rows, file, raw),
    ]),
    [
      "Before breaks",
      "Paired rows",
      "Workbook",
      "Raw scans",
      "Scans − file",
    ].map((h, i) => [
      h,
      (r) => r[i],
      i === 0 ? null : i === 1 ? "number" : "minutes",
    ]),
  );
  return (
    <div className="scroll">
      {grid.chips}
      <table>
        {grid.header}
        <tbody>
          {grid.rows.map(([label, n, a, b, d]) => {
            return (
              <tr key={label}>
                <td>{label}</td>
                <td>{n}</td>
                <td>{fmt(a)}</td>
                <td>{fmt(b)}</td>
                <td
                  className={
                    d
                      ? "font-semibold text-amber-800 bg-amber-50"
                      : "font-semibold text-emerald-700"
                  }
                >
                  {d > 0 ? "+" : ""}
                  {fmt(d)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
function totals(rows) {
  return [
    rows.length,
    rows.filter((r) => r.scheduled).length,
    rows.filter((r) => r.paired).length,
    rows.filter((r) => r.hold).length,
    rows.filter((r) => reason(r)).length,
    ...comparison.flatMap(([, f, b]) => compare(rows, f, b)),
    rows.filter((r) => num(r.total)).length,
    ...["net", "otOK", "total"].map((k) => sum(rows, k)),
  ];
}
async function exportReview({
  config,
  from,
  through,
  rows,
  coverage,
  period,
  evidence = [],
}) {
  const { code, name, grace, otStep, unpaid } = config;
  const people = new Map();
  for (const r of rows) {
    const id = r.id || "Missing ID";
    if (!people.has(id)) people.set(id, []);
    people.get(id).push(r);
  }
  const targets = new Map(rows.map((r) => [r.line, r]));
  const sections = new Map(rows.map((r) => [r.section, r.id]));
  const scans = evidence.filter((v) =>
    v.target
      ? targets.has(v.target)
      : sections.has(v.section) && v.date >= from && v.date <= through,
  );
  const heading = [
    "Rows",
    "Scheduled",
    "Paired",
    "Held",
    "Flagged",
    ...["K", "D/E/V", "L OT"].flatMap((s) => [
      s + " paired count",
      s + " file min",
      s + " raw min",
      s + " raw minus file min",
    ]),
    "Scenario rows",
    "Scenario net min",
    "Selected OT min",
    "Scenario total min",
  ];
  const line = (r) => [
    r.id,
    r.date,
    r.line,
    r.remark,
    r.schedule,
    r.inTime,
    r.outTime,
    r.outDate,
    r.rawIn,
    r.rawOut,
    ...[
      r.fileK,
      r.fileOverlap,
      r.rawRegular,
      r.ot,
      r.rawOT,
      r.rawLate,
      r.rawEarly,
    ].map(numberCell),
    graceStatus(r, grace),
    r.paired ? "Yes" : "No",
    r.paired ? (r.match ? "Yes" : "No") : null,
    r.hold,
    r.issue,
    r.note,
    r.scans,
    ...[r.unpaid, r.deduction, r.net, r.otOK, r.total].map(numberCell),
  ];
  const detail = [
    "Employee ID",
    "Work date",
    "ALL row",
    "Remark",
    "Schedule",
    "D in",
    "E out",
    "V out date",
    "Raw in",
    "Raw out",
    "K min",
    "File overlap min",
    "Raw regular min",
    "L OT min",
    "Raw OT min",
    "Raw late min",
    "Raw early min",
    "Grace status",
    "Paired",
    "Times match",
    "Hold reason",
    "Workbook issue",
    "Review notes",
    "Raw evidence",
    "Unpaid rule min",
    "Break deducted min",
    "Scenario net min",
    "Selected OT min",
    "Scenario total min",
  ];
  await saveBook(
    "DTR-review-" +
      code.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 60) +
      "-" +
      from +
      "-" +
      through,
    {
      Cutoff: [
        [
          "Client",
          "File label",
          "Period",
          "From",
          "Through",
          "Coverage",
          ...heading,
        ],
        [name, code, period, from, through, coverage, ...totals(rows)],
      ],
      "Employee totals": [
        ["Employee ID", ...heading],
        ...[...people].map(([id, group]) => [id, ...totals(group)]),
      ],
      "Daily records": [detail, ...rows.map(line)],
      "Review flags": [detail, ...rows.filter(reason).map(line)],
      "Scan evidence": [
        [
          "Employee ID",
          "Scan date",
          "Scan time",
          "Source row G",
          "Candidate edge",
          "Target row",
          "Work date",
          "Hold reason",
        ],
        ...scans.map((v) => [
          sections.get(v.section),
          v.date,
          v.clock,
          v.line,
          v.role,
          v.target,
          targets.get(v.target)?.date,
          targets.get(v.target)?.hold,
        ]),
      ],
      Method: [
        ["Field", "Meaning"],
        ["Client", name],
        ["File label", code],
        ["Default cycle", config.cutoff],
        [
          "Cycle anchor",
          ["Weekly", "Biweekly"].includes(period) ? config.anchor : "",
        ],
        [
          "Unpaid preset",
          unpaid +
            " minutes. Only explicitly selected breaks count in the scenario.",
        ],
        [
          "Grace",
          grace +
            " minutes. Marker only. Regular and OT minutes do not change.",
        ],
        [
          "Scan assignment",
          "Nearest scheduled edge. Start ±120 min. Exit −120 to +720 min. Pair across midnight before filtering on work date.",
        ],
        [
          "Precision",
          "Round scans down to the minute. Collapse repeats in the same minute for matching and retain every event in Scan evidence.",
        ],
        [
          "Holds",
          "Ties, missing, conflicting and intervening scans require review. No automatic pay.",
        ],
        [
          "Comparison",
          "Paired shifts with both values only. Held scans remain blank.",
        ],
        ["K", "File scheduled span vs raw time within the schedule."],
        [
          "D/E/V",
          "File punches clipped to schedule vs raw time within the schedule.",
        ],
        [
          "L OT",
          "The workbook check uses completed 30-minute blocks. Raw OT uses completed " +
            otStep +
            "-minute blocks after shift end.",
        ],
        [
          "Scenario",
          "Clear rows with a break rule entered only. Selected OT is provisional. No pay authorization.",
        ],
        [
          "Cutoff",
          "Scheduled date in Philippine time. +1 indicates next-day scans.",
        ],
      ],
    },
  );
}
const options = [
  "All days",
  "Paired",
  "Differences",
  "Held",
  "Exceptions",
  "OT review",
  "Beyond grace",
];
function graceStatus(r, grace) {
  if (!r.paired || !num(r.rawLate)) return "";
  if (!r.rawLate) return "On time";
  return r.rawLate <= grace ? "Within grace" : "Beyond grace";
}
const matches = (r, view) =>
  ({
    "All days": true,
    Paired: r.paired,
    Differences:
      r.paired &&
      (!r.match ||
        r.fileK !== r.rawRegular ||
        r.ot !== r.rawOT ||
        r.fileOverlap !== r.rawRegular),
    Held: !!r.hold,
    Exceptions: !!reason(r),
    "OT review": clearRow(r) && r.rawOT > 0,
    "Beyond grace": r.beyondGrace,
  })[view];
export function RegisterReview({ data, clientConfig: config, onExport }) {
  const { entries, days } = data;
  const first = days[0],
    last = days.at(-1);
  const { name, cutoff, grace, unpaid, otStep } = config;
  const anchor = config.anchor || first;
  const initial = config.range;
  const { register, watch, setValue } = useForm({
    defaultValues: {
      period: cutoff,
      start: initial.from || first,
      end: initial.to || last,
    },
  });
  const { period, start, end } = watch();
  const [query, search] = useState(""),
    [person, pick] = useState(""),
    [view, select] = useState("All days"),
    [policy, change] = useState({}),
    [approved, allow] = useState({}),
    [error, fail] = useState(""),
    [saving, busy] = useState(false),
    [page, move] = useState(0);
  const full = period === "Full file";
  const cycle = periodFor(period, anchor, start);
  const from = full ? first : period === "Custom" ? start : cycle.from;
  const through = full ? last : period === "Custom" ? end : cycle.to;
  const valid = from && through && through >= from;
  const expected = valid
    ? 1 + Math.round((stamp(through) - stamp(from)) / 86400000)
    : 0;
  const present = valid
    ? days.filter((d) => d >= from && d <= through).length
    : 0;
  const coverage = present + " of " + expected + " dates in file";
  // Pairing already ran on all adjacent calendar days in readRegister.
  const rows = valid
    ? entries
        .filter((r) => r.date >= from && r.date <= through)
        .map((r) => ({
          ...simulate(r, policy, approved),
          beyondGrace: graceStatus(r, grace) === "Beyond grace",
        }))
    : [];
  const people = [...new Set(rows.map((r) => r.id))].sort();
  const focused = person ? rows.filter((r) => r.id === person) : rows;
  const lengths = [...new Set(rows.filter(clearRow).map((r) => r.span))].sort(
    (a, b) => a - b,
  );
  const candidates = focused.filter(
    (r) =>
      matches(r, view) &&
      r.id.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const ready = rows.filter((r) => num(r.total));
  const grid = useGrid(
    candidates,
    [
      ["Employee / row", (r) => r.id],
      ["Work date", (r) => r.date, "date"],
      [
        "File → scans",
        (r) => [r.inTime, r.outTime, r.rawIn, r.rawOut].join(" · "),
      ],
      ["File K → raw", (r) => fmt(r.fileK) + " → " + fmt(r.rawRegular)],
      ["File OT → raw", (r) => fmt(r.ot) + " → " + fmt(r.rawOT)],
      [
        "Review",
        (r) =>
          r.hold
            ? "Held"
            : reason(r)
              ? "Review"
              : r.paired
                ? "Paired"
                : "No shift",
      ],
      ["Scenario", (r) => r.total, "minutes"],
    ],
    { resetPage: move },
  );
  const visible = grid.rows;
  const pageSize = 40;
  function reset() {
    move(0);
    pick("");
    search("");
    fail("");
  }
  function cut(e) {
    reset();
    const next = e.target.value;
    if (next === "Custom") {
      setValue("start", from || first);
      setValue("end", through || last);
    } else {
      const limits = periodFor(next, anchor, first);
      setValue("start", limits.from || first);
      setValue("end", limits.to || last);
    }
  }
  function chooseStart(e) {
    reset();
    if (period === "Custom") return;
    const limits = periodFor(period, anchor, e.target.value);
    if (limits.from) setValue("start", limits.from);
  }
  async function download() {
    busy(true);
    fail("");
    try {
      await exportReview({
        config: { ...config, anchor },
        from,
        through,
        rows,
        coverage,
        period,
        evidence: data.evidence,
      });
      onExport();
    } catch (e) {
      fail(e.message);
    } finally {
      busy(false);
    }
  }
  return (
    <section className="card register">
      <h2>
        <ShieldCheck />
        Workbook comparison
      </h2>
      <p>
        {data.fromCSV
          ? "The imported CSV replaces all original scans in G for this comparison."
          : "RAWLOGS (G) supplies the scans."}{" "}
        Shifts come from columns I and J. Recorded times and totals are used for
        comparison only.
      </p>
      <div className="reg-client">
        <b>{name}</b> <span>{data.ids} employee IDs</span>
        {!data.fromCSV && (
          <button
            onClick={() => {
              try {
                const a = document.createElement("a");
                a.download = "RAWLOGS-" + config.code + ".csv";
                a.href = URL.createObjectURL(
                  new Blob([rawCSV(data)], { type: "text/csv;charset=utf-8" }),
                );
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 3000);
              } catch (e) {
                fail(e.message);
              }
            }}
          >
            <Download />
            Download all raw scans
          </button>
        )}
      </div>
      <p>
        {["Weekly", "Biweekly"].includes(period)
          ? "Cycles start from " + anchor + ". "
          : ""}
        Raw OT uses completed {otStep}-minute blocks. The {grace}-minute grace
        period marks attendance only and does not add time.
      </p>
      <div className="mapping reg-cycle">
        <label>
          Cutoff
          <select {...register("period", { onChange: cut })}>
            {periods.map((v, i) => (
              <option key={v} value={v}>
                {v}
                {i === 1 ? " · 7 days" : i === 2 ? " · 14 days" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            readOnly={full}
            {...register("start", { onChange: chooseStart })}
          />
        </label>
        <label>
          Through
          {period === "Custom" ? (
            <input
              key="custom"
              type="date"
              {...register("end", { onChange: reset })}
            />
          ) : (
            <input key="calculated" type="date" readOnly value={through} />
          )}
        </label>
      </div>
      {!full && period !== "Custom" && (
        <p>
          Choose any date in From to select the containing cycle. Use Custom to
          override both dates.
        </p>
      )}
      {!valid ? (
        <p role="alert">Select valid start and end dates in order.</p>
      ) : (
        present < expected && (
          <p role="alert">
            Partial coverage · {coverage}. Missing dates are excluded. Workbook
            dates run from {first} through {last}.
          </p>
        )
      )}
      <div className="line">
        <b>
          <CalendarRange /> {from} – {through}
        </b>
      </div>
      <ReviewTotals
        items={[
          ["Employees", people.length],
          ["Scheduled shifts", rows.filter((r) => r.scheduled).length],
          ["Paired scans", rows.filter((r) => r.paired).length],
          ["Held for review", rows.filter((r) => r.hold).length],
        ]}
      />
      {!!rows.length && (
        <>
          <div className="reg-controls">
            <h3>Workbook vs raw scans</h3>
            <label>
              Employee
              <select
                aria-label="Employee detail"
                value={person}
                onChange={(e) => {
                  pick(e.target.value);
                  move(0);
                  search("");
                }}
              >
                <option value="">All employees</option>
                {people.filter(Boolean).map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
          </div>
          <Comparison rows={focused} />
          <p>
            {focused.filter((r) => r.paired && r.match).length} pairs agree with
            recorded times. {focused.filter((r) => r.paired && !r.match).length}{" "}
            pairs differ. File OT on held shifts is{" "}
            {fmt(
              sum(
                focused.filter((r) => r.hold),
                "ot",
              ),
            )}{" "}
            and is excluded from the comparison.
          </p>
          <p>
            Only paired rows with both values are compared. K is the scheduled
            span. D/E/V uses recorded attendance inside that window. Raw OT uses
            completed {otStep}-minute blocks after shift end. Workbook OT checks
            always use 30-minute blocks. Held values stay blank.
          </p>
          <details>
            <summary>How scans are matched</summary>
            <p>
              Scans in G are matched to the nearest scheduled edge before cutoff
              filtering. Start allows two hours either side. End allows two
              hours early through twelve hours late. Repeats in one minute
              collapse. Missing, conflicting or intermediate scans require
              review. +1 means next day. Each shift uses its scheduled work
              date.
            </p>
          </details>
          <details>
            <summary>Optional scenario · unpaid breaks and OT</summary>
            <p>
              Only unflagged matches are eligible. Enter minutes for each shift
              length, using zero for paid breaks. Deductions apply to the
              portion of a mid-shift break inside attendance. In OT review,
              check individual rows to include raw OT. Changing a rule clears
              the OT selections.
            </p>
            {lengths.length > 0 && (
              <div className="reg-preset">
                <button
                  type="button"
                  disabled={!lengths.some((n) => n > unpaid)}
                  onClick={() => {
                    change(
                      Object.fromEntries(
                        lengths
                          .filter((n) => n > unpaid)
                          .map((n) => [n, String(unpaid)]),
                      ),
                    );
                    allow({});
                  }}
                >
                  Use preset · {unpaid} min
                </button>
                <button
                  type="button"
                  onClick={() => {
                    change({});
                    allow({});
                  }}
                >
                  Clear scenario
                </button>
                {lengths.some((n) => n <= unpaid) && (
                  <em>Set shorter shifts manually.</em>
                )}
              </div>
            )}
            <div className="mapping">
              {lengths.map((n) => (
                <label key={n}>
                  {fmt(n)} shift
                  <input
                    type="number"
                    min={0}
                    max={n - 1}
                    step="1"
                    placeholder="Minutes"
                    value={policy[n] ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (
                        v !== "" &&
                        (!Number.isInteger(+v) || +v < 0 || +v >= n)
                      )
                        return;
                      change({ ...policy, [n]: v });
                      allow({});
                    }}
                  />
                </label>
              ))}
            </div>
            <p>
              Cutoff scenario · {ready.length} shifts · {fmt(sum(ready, "net"))}{" "}
              regular · {fmt(sum(ready, "otOK"))} selected OT ·{" "}
              {fmt(sum(ready, "total"))} total. No wage premiums or payroll
              authorization.
            </p>
          </details>
          <div className="reg-controls">
            <h3>Daily evidence · {visible.length} rows</h3>
            <select
              aria-label="Review filter"
              value={view}
              onChange={(e) => {
                select(e.target.value);
                move(0);
              }}
            >
              {options.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <input
              placeholder="Find employee ID"
              aria-label="Find ID"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                move(0);
              }}
            />
          </div>
          {grid.chips}
          <div className="scroll">
            <table className="reg-daily">
              {grid.header}
              <tbody>
                {visible
                  .slice(page * pageSize, (page + 1) * pageSize)
                  .map((r) => (
                    <tr key={r.line}>
                      <td>
                        {r.id || "Missing"}
                        <em>ALL {r.line}</em>
                        {r.beyondGrace && (
                          <em className="warn">Beyond grace</em>
                        )}
                      </td>
                      <td>
                        {r.date}
                        <em>
                          {r.schedule || "—"} {r.remark}
                        </em>
                      </td>
                      <td>
                        {r.inTime || "—"} – {r.outTime || "—"}
                        {r.outDate && r.outDate !== r.date ? " +1" : ""}
                        <em>
                          {r.rawIn || "—"} – {r.rawOut || "—"}
                        </em>
                      </td>
                      <td>
                        {fmt(r.fileK)}
                        <em>{fmt(r.rawRegular)}</em>
                      </td>
                      <td>
                        {fmt(r.ot)}
                        <em>{fmt(r.rawOT)}</em>
                      </td>
                      <td>
                        <details>
                          <summary className={reason(r) ? "warn" : ""}>
                            {r.hold
                              ? "Held"
                              : reason(r)
                                ? "Review"
                                : r.paired
                                  ? "Paired"
                                  : "No shift"}{" "}
                            <ChevronDown />
                          </summary>
                          {reason(r) && <strong>{reason(r)}</strong>}
                          <div>G · {r.scans || "—"}</div>
                          <div>{graceStatus(r, grace)}</div>
                          <div>V · {r.outDate || "—"}</div>
                          <div>File overlap · {fmt(r.fileOverlap)}</div>
                          <div>
                            Late · {fmt(r.rawLate)} · Early · {fmt(r.rawEarly)}
                          </div>
                        </details>
                      </td>
                      <td>
                        {clearRow(r) && !num(r.total)
                          ? "Set break rule"
                          : fmt(r.total)}
                        {num(r.total) && r.rawOT > 0 && (
                          <label className="approval">
                            <input
                              type="checkbox"
                              checked={!!approved[r.line]}
                              onChange={(e) =>
                                allow({
                                  ...approved,
                                  [r.line]: e.target.checked,
                                })
                              }
                            />
                            Approve OT
                          </label>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {!visible.length && <p>No matching rows.</p>}
          {visible.length > pageSize && (
            <div className="reg-pages">
              <button disabled={!page} onClick={() => move(page - 1)}>
                Previous
              </button>{" "}
              {page + 1} / {Math.ceil(visible.length / pageSize)}{" "}
              <button
                disabled={(page + 1) * pageSize >= visible.length}
                onClick={() => move(page + 1)}
              >
                Next
              </button>
            </div>
          )}
          <p>
            Export includes every employee and all {rows.length} rows for the
            selected cutoff, including flags and held records. Employee and
            display filters only change the view.
          </p>
          <button className="primary" disabled={saving} onClick={download}>
            <Download />
            Export full review
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
