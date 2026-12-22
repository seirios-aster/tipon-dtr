import { useGrid } from "./Grid.jsx";
import { ReviewTotals } from "./ReviewTotals.jsx";
import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, CalendarClock, Download, FileCheck2 } from "lucide-react";
import { columns, convert, detect, filePreview, saveBook } from "./excel.mjs";
import { parseScans } from "./imports.mjs";
import { stats, localDay, weekday } from "./hours.mjs";
import { periodFor, cutoffOptions } from "./cutoff.mjs";
import "./flat.css";
import { fillTemplate, matchRows } from "./template.mjs";
import { scheduleProfiles } from "./schedule.mjs";

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fmt = (m) =>
  Math.floor(m / 60) + "h " + String(m % 60).padStart(2, "0") + "m";
const local = (t) =>
  new Date(t + 28800000).toISOString().slice(0, 19).replace("T", " ");
const time = (t) => local(t).slice(11);
const hoursKey = (t) =>
  String(Math.floor(t / 60) % 24).padStart(2, "0") +
  ":" +
  String(t % 60).padStart(2, "0");
const schedule = (p) =>
  p
    ? hoursKey(p.start) + " – " + hoursKey(p.end) + (p.end >= 1440 ? " +1" : "")
    : "Rest day";
function makeRoster(rows, header, map, daily, order, schedules) {
  const csv = convert(rows, header, map, daily, order);
  const codes = new Set();
  rows.forEach((row, i) => {
    if (i >= header && row[map.id] != null && String(row[map.id]).trim())
      codes.add(String(row[map.id]).trim());
  });
  // Parse the whole sheet first. An overnight OUT can occur beyond the cutoff.
  const employees = scheduleProfiles(codes, schedules, {
    start: 480,
    end: 1020,
    unpaid: 60,
  });
  const { result, duplicates } = parseScans(csv, employees, Date.now());
  if (!result.length) throw Error("No complete shifts found.");
  return { employees, result, duplicates, supplied: !!schedules };
}

export function FilePreview({ rows, header }) {
  const preview = filePreview(rows, header);
  const grid = useGrid(
    preview?.records || [],
    (preview?.headings || []).map((h, i) => [
      h || "Column " + (i + 1),
      (r) => r[i],
    ]),
    { scope: header },
  );
  if (!preview) return null;
  const { truncated } = preview;
  return (
    <div className="rounded-xl bg-slate-50 border border-solid border-slate-200 px-4 py-3 my-5">
      <div className="flex flex-wrap items-center gap-2 font-semibold text-sm mb-2">
        <FileCheck2 className="text-emerald-600" />
        File preview
        <span className="text-slate-600 font-normal text-xs">
          First 3 rows{truncated && " · first 250 columns"}
        </span>
      </div>
      {grid.chips}
      <div
        className="overflow-x-auto"
        role="region"
        aria-label="Source rows"
        tabIndex={0}
      >
        <table aria-label="File preview">
          {grid.header}
          <tbody>
            {grid.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mapper({ rows, onReady, schedules }) {
  const found = rows.findIndex((row) => row && detect(row).id != null);
  const h = found < 0 ? Math.max(0, rows.findIndex(Boolean)) : found;
  const initial = detect(rows[h] || []);
  const [header, setHeader] = useState(h + 1),
    [map, setMap] = useState(initial),
    [daily, mode] = useState(initial.event == null || initial.start != null),
    [order, setOrder] = useState("MDY"),
    [error, fail] = useState("");
  function submit(e) {
    e.preventDefault();
    fail("");
    try {
      if (daily && !!map.pause !== !!map.resume)
        throw Error("Map both break columns or leave both unselected.");
      onReady(makeRoster(rows, header, map, daily, order, schedules));
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <form onSubmit={submit} onChange={() => fail("")}>
      <div className="mapping">
        <label>
          Header row
          <input
            type="number"
            min="1"
            max={rows.length}
            required
            value={header || ""}
            onChange={(e) => {
              const n = +e.target.value;
              setHeader(n);
              setMap(detect(rows[n - 1] || []));
            }}
          />
        </label>
        <label>
          Layout
          <select
            value={daily ? "day" : "scan"}
            onChange={(e) => mode(e.target.value === "day")}
          >
            <option value="day">Daily in / out</option>
            <option value="scan">Individual scans</option>
          </select>
        </label>
        <label>
          Text dates
          <select value={order} onChange={(e) => setOrder(e.target.value)}>
            <option value="MDY">MM/DD/YYYY or ISO</option>
            <option value="DMY">DD/MM/YYYY or ISO</option>
          </select>
        </label>
      </div>
      <h3>Column assignments</h3>
      <div className="mapping">
        {columns(daily).map(([k, title, required]) => (
          <label key={k}>
            {title}
            {required ? " *" : ""}
            <select
              required={required}
              value={map[k] ?? ""}
              onChange={(e) => setMap({ ...map, [k]: e.target.value })}
            >
              <option value="">
                {required ? "Select column" : "Optional"}
              </option>
              {(rows[header - 1] || []).map((v, i) => (
                <option key={i} value={i}>
                  {i + 1}. {String(v)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <FilePreview rows={rows} header={header} />
      <p>
        {daily
          ? "An earlier time out is treated as next day."
          : "Use IN, OUT, BREAK_START and BREAK_END events."}{" "}
        Include complete shifts in Philippine time, one per employee per start
        date.
      </p>
      {error && <p role="alert">{error}</p>}
      <button className="primary">
        <FileCheck2 />
        Preview import
      </button>
    </form>
  );
}

const shiftSchema = z
  .object({
    start: z.string().regex(/^\d\d:\d\d$/, "Choose a start time."),
    end: z.string().regex(/^\d\d:\d\d$/, "Choose an end time."),
    unpaid: z.number({ error: "Enter break minutes." }).int().min(0).max(1439),
    rest: z.array(z.string()),
  })
  .refine(
    (s) =>
      s.rest.length === 7 ||
      (minutes(s.end) - minutes(s.start) + 1440) % 1440 > s.unpaid,
    {
      path: ["end"],
      message:
        "The shift must be longer than the break and shorter than 24 hours.",
    },
  );
function ShiftForm({ value, code, save, onCancel }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(shiftSchema), defaultValues: value });
  return (
    <form className="flat-shift" onSubmit={handleSubmit(save)} noValidate>
      <h3>
        <CalendarClock />
        {code ? "Employee ID " + code : "Default shift"}
      </h3>
      <div className="mapping">
        <label>
          Start
          <input type="time" {...register("start")} />
          {errors.start && <small>{errors.start.message}</small>}
        </label>
        <label>
          End
          <input type="time" {...register("end")} />
          {errors.end && <small>{errors.end.message}</small>}
        </label>
        <label>
          Unpaid break (min)
          <input
            type="number"
            min={0}
            {...register("unpaid", { valueAsNumber: true })}
          />
          {errors.unpaid && <small>{errors.unpaid.message}</small>}
        </label>
      </div>
      <fieldset>
        <legend>Rest days</legend>
        {[1, 2, 3, 4, 5, 6, 0].map((i) => (
          <label className="flat-check" key={i}>
            <input type="checkbox" value={String(i)} {...register("rest")} />
            {dayNames[i]}
          </label>
        ))}
      </fieldset>
      <p>
        An end time before the start means an overnight shift. Recorded breaks
        take priority. Without scans, the unpaid break is centered in the shift.
      </p>
      <div className="flat-actions">
        <button className="primary">
          {code ? "Apply to employee" : "Confirm default"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
function planFor(shift, date) {
  if (shift.rest.includes(String(weekday(date)))) return null;
  const start = minutes(shift.start),
    end = minutes(shift.end);
  return { start, end: end < start ? end + 1440 : end, unpaid: shift.unpaid };
}
function compute(roster, base, overrides, config) {
  return roster.result.map(({ id, date, record }) => {
    const code = roster.employees[id - 1].code;
    const plan = roster.supplied
      ? record.plan
      : planFor(overrides.get(id) || base, date);
    const s = stats({
      ...record,
      plan,
      policy: { grace: config.grace, otStep: config.otStep },
    });
    return { id, code, date, record, plan, key: id + "-" + date, ...s };
  });
}
async function exportRows(rows, config, from, to, sheet, period, anchor) {
  const totals = new Map();
  for (const r of rows) {
    if (!totals.has(r.id)) totals.set(r.id, [r.code, 0, 0, 0, 0, 0, 0, 0]);
    const t = totals.get(r.id);
    t[1]++;
    t[2] += r.late;
    t[3] += r.early;
    t[4] += r.regular;
    t[5] += r.eligible;
    t[6] += r.approved;
    t[7] += r.payable;
  }
  await saveBook(
    "DTR-" +
      (config.code || config.name).replace(/[^a-z0-9_-]+/gi, "-").slice(0, 60) +
      "-" +
      from +
      "-" +
      to,
    {
      Summary: [
        [
          "Employee ID",
          "Shifts",
          "Late min",
          "Early exit min",
          "Regular min",
          "Potential OT min",
          "Approved OT min",
          "Total min",
        ],
        ...totals.values(),
      ],
      Daily: [
        [
          "Employee ID",
          "Work date",
          "In PHT",
          "Out PHT",
          "Shift",
          "Break rule min",
          "Deducted min",
          "Break source",
          "Status",
          "Late min",
          "Early exit min",
          "Worked min",
          "Regular min",
          "Potential OT min",
          "Approved OT min",
          "Total min",
        ],
        ...rows.map((r) => [
          r.code,
          r.date,
          local(r.record.start),
          local(r.record.end),
          schedule(r.plan),
          r.plan?.unpaid,
          r.mins,
          r.record.breaks.length ? "Recorded" : r.plan ? "Scheduled" : "None",
          r.status,
          r.late,
          r.early,
          r.worked,
          r.regular,
          r.eligible,
          r.approved,
          r.payable,
        ]),
      ],
      Scans: [
        ["Employee ID", "Work date", "Time PHT", "Event", "Terminal"],
        ...rows.flatMap((r) =>
          r.record.scans.map((x) => [
            r.code,
            r.date,
            local(x.at),
            x.type,
            x.terminal,
          ]),
        ),
      ],
      Rules: [
        ["Field", "Value"],
        ["Client", config.name],
        ["Period", period],
        [
          "Units",
          "Summary durations use elapsed hours and minutes. Daily records use minutes.",
        ],
        ["Cycle anchor", ["Weekly", "Biweekly"].includes(period) ? anchor : ""],
        ["Worksheet", sheet],
        ["From", from],
        ["Through", to],
        ["Grace minutes", config.grace],
        ["OT step minutes", config.otStep],
        [
          "OT basis",
          "Flat files use all worked minutes outside the scheduled window, including rest days. Only checked OT counts.",
        ],
        [
          "Break policy",
          "Recorded breaks or a centered break. Regular minutes cannot exceed the scheduled paid duration.",
        ],
      ],
    },
  );
}
function Results({ calculated, config, onExport, edit, sheet, supplied }) {
  const dates = calculated.map((r) => r.date).sort(),
    first = dates[0],
    last = dates.at(-1);
  const [period, cycle] = useState(config.cutoff || "Full file"),
    [start, setStart] = useState(config.range.from || first),
    [end, setEnd] = useState(config.range.to || last),
    [query, search] = useState(""),
    [approved, allow] = useState(new Set()),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const full = period === "Full file",
    custom = period === "Custom";
  const { from, to } = full
    ? { from: first, to: last }
    : custom
      ? { from: start, to: end }
      : periodFor(period, config.anchor || first, start);
  const rows = calculated
    .filter((r) => r.date >= from && r.date <= to && from && to)
    .map((r) => {
      const ot = approved.has(r.key) ? r.eligible : 0;
      return { ...r, approved: ot, payable: r.regular + ot };
    });
  const found = rows.filter((r) =>
    r.code.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const grid = useGrid(found, [
    ["Employee ID", (r) => r.code],
    ["Work date", (r) => r.date, "date"],
    ["In / Out", (r) => time(r.record.start) + " – " + time(r.record.end)],
    ["Shift", (r) => schedule(r.plan)],
    ["Break", (r) => r.mins, "minutes"],
    ["Regular", (r) => r.regular, "minutes"],
    ["Potential OT", (r) => r.eligible, "minutes"],
    [
      "Approval",
      (r) =>
        r.eligible ? (approved.has(r.key) ? "Approved" : "Pending") : "No OT",
    ],
    ["Total", (r) => r.payable, "minutes"],
  ]);
  const visible = grid.rows;
  function toggle(key) {
    const next = new Set(approved);
    if (!next.delete(key)) next.add(key);
    allow(next);
  }
  const template = config.template;
  let issue = "";
  if (template)
    try {
      matchRows(template, rows);
    } catch (err) {
      issue = err.message;
    }
  async function downloadTemplate() {
    lock(true);
    fail("");
    try {
      const blob = await fillTemplate(template, rows);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "DTR-" + config.code + "-" + from + "-" + to + ".xlsx";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      onExport();
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  async function download() {
    lock(true);
    fail("");
    try {
      await exportRows(
        rows,
        config,
        from,
        to,
        sheet,
        period,
        config.anchor || first,
      );
      onExport();
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  const total = (k) => fmt(rows.reduce((t, r) => t + r[k], 0));
  return (
    <>
      <div className="line">
        <h3>Review hours</h3>
        <button type="button" onClick={edit} disabled={busy}>
          {supplied ? "Edit columns" : "Edit shifts"}
        </button>
      </div>
      <div className="mapping">
        <label>
          Cutoff
          <select
            value={period}
            onChange={(e) => {
              cycle(e.target.value);
              setStart(first);
              setEnd(last);
            }}
          >
            {cutoffOptions.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            readOnly={full}
            value={from}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            readOnly={!custom}
            value={to}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label>
          Find ID
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      {["Weekly", "Biweekly"].includes(period) && (
        <p>
          Cycles start from {config.anchor || first}. Choose any date in From to
          view its cycle.
        </p>
      )}
      {rows.some((r) => r.mismatch) && (
        <p role="alert">
          Some punches fall entirely outside the assigned shift. Check the
          schedule before exporting. These rows are marked “Check shift” with no
          payable hours.
        </p>
      )}
      {!from || !to || to < from ? (
        <p role="alert">Choose a valid date range.</p>
      ) : (
        (from < first || to > last) && (
          <p role="alert">
            Scans cover {first} through {last}. Review this partial period
            before export.
          </p>
        )
      )}
      <ReviewTotals
        items={[
          ["Shifts", rows.length],
          ["Regular hours", total("regular")],
          ["Approved OT", total("approved")],
          ["Total hours", total("payable")],
        ]}
      />
      {grid.chips}
      <div className="scroll">
        <table>
          {grid.header}
          <tbody>
            {visible.map((r) => (
              <tr key={r.key}>
                <td>{r.code}</td>
                <td>
                  {r.date}
                  <em>
                    <span
                      className={
                        r.status === "On time"
                          ? "rounded bg-emerald-50 px-2 py-0.5 text-emerald-700 font-semibold"
                          : "rounded bg-amber-50 px-2 py-0.5 text-amber-800 font-semibold"
                      }
                    >
                      {r.status}
                    </span>
                  </em>
                </td>
                <td>
                  {time(r.record.start)} – {time(r.record.end)}
                  {localDay(r.record.end) !== r.date ? " +1" : ""}
                  {r.plan && !r.mismatch && (
                    <em>
                      Late {r.late}m · Early exit {r.early}m
                    </em>
                  )}
                </td>
                <td>{schedule(r.plan)}</td>
                <td>
                  {r.mins}m
                  <em>
                    {r.record.breaks.length
                      ? "Recorded"
                      : r.plan
                        ? "Scheduled"
                        : "None"}
                  </em>
                </td>
                <td>{fmt(r.regular)}</td>
                <td>{fmt(r.eligible)}</td>
                <td>
                  {r.eligible > 0 ? (
                    <label className="flat-check">
                      <input
                        type="checkbox"
                        checked={approved.has(r.key)}
                        disabled={busy}
                        onChange={() => toggle(r.key)}
                      />
                      Approve OT
                    </label>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{fmt(r.payable)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && <p>No shifts match these filters.</p>}
      <p>
        Only checked overtime counts. Potential OT includes early arrivals, late
        departures and rest-day work after breaks, rounded down to{" "}
        {config.otStep}-minute blocks. The {config.grace}-minute grace period
        only affects the late marker.
      </p>
      <p>
        Export includes all IDs in the cutoff. Editing columns, shifts or the
        worksheet clears OT selections.
      </p>
      {template && (
        <div className="template-summary">
          <h3>
            <FileCheck2 /> Existing workbook · {template.file.name}
          </h3>
          {issue ? (
            <p role="alert">{issue}</p>
          ) : (
            <>
              <p>
                Write {rows.length} shifts to ALL by employee ID and date. K
                will contain regular hours after breaks and L will contain
                approved OT. The other {template.slots.size - rows.length}{" "}
                attendance rows will have blank punches, hours and day counts,
                including dates outside this cutoff.
              </p>
              <p>
                All employee details, remarks, rates and allowance data remain
                in the copy. Verify them separately before sharing or using it
                for payroll.
              </p>
              <button
                className="primary"
                disabled={!rows.length || busy}
                onClick={downloadTemplate}
              >
                <Download />
                Export completed workbook
              </button>
            </>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className={template ? "" : "primary"}
        disabled={!rows.length || busy}
        onClick={download}
      >
        <Download />
        Export review
      </button>
    </>
  );
}
function Roster({ roster, config, onExport, back, sheet }) {
  const [base, setBase] = useState(null),
    [overrides, change] = useState(new Map()),
    [edit, choose] = useState("default"),
    [calculated, set] = useState(() =>
      roster.supplied ? compute(roster, null, null, config) : null,
    ),
    [query, search] = useState("");
  const employee = roster.employees.find((e) => e.id === edit);
  const shift = (e) => overrides.get(e.id) || base;
  const grid = useGrid(
    base
      ? roster.employees.filter((e) =>
          e.code.toLowerCase().includes(query.trim().toLowerCase()),
        )
      : [],
    [
      ["Employee ID", (e) => e.code],
      [
        "First in / out",
        (e) => {
          const f = Object.values(e.records)[0];
          return f ? time(f.start) + " – " + time(f.end) : null;
        },
      ],
      ["Shift", (e) => shift(e).start + " – " + shift(e).end],
      ["Unpaid min", (e) => +shift(e).unpaid, "number"],
      [
        "Rest days",
        (e) =>
          shift(e)
            .rest.map((i) => dayNames[i])
            .join(", ") || "None",
      ],
      ["Assignment", (e) => (overrides.has(e.id) ? "Override" : "Default")],
      ["Actions", null],
    ],
  );
  function save(v) {
    if (employee) change(new Map(overrides).set(employee.id, v));
    else setBase(v);
    choose(null);
  }
  return (
    <>
      <p className="text-xs">
        {roster.employees.length} employee{" "}
        {roster.employees.length === 1 ? "ID" : "IDs"} · {roster.result.length}{" "}
        {roster.result.length === 1 ? "shift" : "shifts"}
        {roster.duplicates > 0 &&
          " · " + roster.duplicates + " duplicate scans skipped"}
      </p>
      {calculated ? (
        <Results
          {...{ calculated, config, onExport, sheet }}
          supplied={roster.supplied}
          edit={roster.supplied ? back : () => set(null)}
        />
      ) : (
        <>
          <div className="line">
            <h3>Assign shifts</h3>
            <button type="button" onClick={back}>
              Edit columns
            </button>
          </div>
          {edit ? (
            <ShiftForm
              key={edit}
              value={
                overrides.get(edit) ||
                base || {
                  start: "08:00",
                  end: "17:00",
                  unpaid: config.unpaid ?? 60,
                  rest: [],
                }
              }
              code={employee?.code}
              save={save}
              onCancel={base ? () => choose(null) : null}
            />
          ) : (
            <>
              <p>
                Each ID uses the default shift on all dates unless you assign an
                override. Confirm each schedule before calculating hours.
              </p>
              <div className="flat-actions">
                <input
                  aria-label="Find employee ID"
                  placeholder="Find employee ID"
                  type="search"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <button onClick={() => choose("default")}>
                  Edit default shift
                </button>
              </div>
              {grid.chips}
              <div className="scroll">
                <table>
                  {grid.header}
                  <tbody>
                    {grid.rows.map((e) => {
                      const s = overrides.get(e.id) || base;
                      const first = Object.values(e.records)[0];
                      return (
                        <tr key={e.id}>
                          <td>{e.code}</td>
                          <td>
                            {first
                              ? time(first.start) +
                                " – " +
                                time(first.end) +
                                (localDay(first.end) !== localDay(first.start)
                                  ? " +1"
                                  : "")
                              : "—"}
                          </td>
                          <td>
                            {s.start} – {s.end}
                            {s.end < s.start ? " +1" : ""}
                          </td>
                          <td>{s.unpaid}</td>
                          <td>
                            {s.rest.map((i) => dayNames[i]).join(", ") ||
                              "None"}
                          </td>
                          <td>
                            {overrides.has(e.id) ? "Override" : "Default"}
                          </td>
                          <td>
                            <button type="button" onClick={() => choose(e.id)}>
                              Edit shift
                            </button>
                            {overrides.has(e.id) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const m = new Map(overrides);
                                  m.delete(e.id);
                                  change(m);
                                }}
                              >
                                Use default
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button
                className="primary"
                type="button"
                onClick={() => set(compute(roster, base, overrides, config))}
              >
                Calculate hours
                <ArrowRight />
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}

export function FlatReview({ sheets, config, onExport, schedules }) {
  const [index, select] = useState(0),
    [roster, ready] = useState(null);
  const sheet = sheets[index];
  return (
    <section className="card flat-review">
      <div className="flex items-center gap-3 flex-wrap">
        <h2>{!roster ? "Match your columns" : "Attendance review"}</h2>
        <span className="rounded-md bg-blue-50 px-3 py-1 text-blue-700 text-sm font-semibold">
          {config.name}
        </span>
      </div>
      <p>
        {schedules
          ? "Schedules come from your file. Dated assignments override recurring shifts."
          : "Confirm the columns, assign shifts and review overtime before exporting."}
      </p>
      {sheets.length > 1 && (
        <label className="flat-sheet">
          Worksheet
          <select
            value={index}
            onChange={(e) => {
              ready(null);
              select(+e.target.value);
            }}
          >
            {sheets.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {roster ? (
        <Roster
          roster={roster}
          config={config}
          sheet={sheet.name}
          onExport={onExport}
          back={() => ready(null)}
        />
      ) : (
        <Mapper
          key={index}
          rows={sheet.rows}
          onReady={ready}
          schedules={schedules}
        />
      )}
    </section>
  );
}
