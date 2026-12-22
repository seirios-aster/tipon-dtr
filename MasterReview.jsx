import { PayEstimate, usePayEstimate } from "./PayEstimate.jsx";
import React, { useState } from "react";
import { Download } from "lucide-react";
import { ReviewTotals } from "./ReviewTotals.jsx";
import { saveBook } from "./excel.mjs";
import { masterReport, needsAttention, statusFor } from "./master.mjs";
import { stamp } from "./hours.mjs";

const duration = (n) =>
  n == null
    ? "—"
    : Math.floor(n / 60) + "h " + String(n % 60).padStart(2, "0") + "m";
const size = 50;
export function MasterReview({ data, config, onExport }) {
  const { rows, employees, from, to } = data;
  const needsReview = (r) => needsAttention(r, config.grace);
  const [approved, setApproved] = useState(new Set()),
    [query, search] = useState(""),
    [view, filter] = useState(() =>
      rows.some(needsReview) ? "Exceptions and OT" : "All dates",
    ),
    [page, move] = useState(0),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const estimate = usePayEstimate(data, approved);
  const amount = (fn) =>
    duration(rows.reduce((sum, r) => sum + (fn(r) || 0), 0));
  const filters = {
    "Exceptions and OT": needsReview,
    "All dates": () => true,
    "Scheduled shifts": (r) => r.scheduled,
    "Held shifts": (r) => r.hold,
    "Potential OT": (r) => r.rawOT,
    "Scan warnings": (r) => !r.hold && r.note,
    "No schedule": (r) => !r.scheduled,
  };
  const term = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      filters[view](r) && (r.id + " " + r.name).toLowerCase().includes(term),
  );
  const scheduled = rows.filter((r) => r.scheduled).length;
  const partial = data.days !== (stamp(to) - stamp(from)) / 86400000 + 1;
  function toggle(line) {
    const next = new Set(approved);
    if (!next.delete(line)) next.add(line);
    setApproved(next);
  }
  async function download() {
    lock(true);
    fail("");
    try {
      await saveBook(
        "DTR-" + config.code + "-" + from + "-" + to,
        masterReport(data, config, approved, estimate.pay),
      );
      onExport();
    } catch {
      fail("Excel export failed. Please try again.");
    } finally {
      lock(false);
    }
  }
  return (
    <section className="card flat-review">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h2>Attendance review</h2>
        <b>
          {config.name} · {from} – {to}
        </b>
      </div>
      <p>
        {employees} {employees === 1 ? "employee" : "employees"} · {scheduled}{" "}
        scheduled {scheduled === 1 ? "shift" : "shifts"} · {data.scans.length}{" "}
        of {data.imported} scans in this cutoff
      </p>
      {partial && (
        <p role="alert">
          The master covers only {data.days} dates in this cutoff. Missing dates
          are excluded.
        </p>
      )}
      <ReviewTotals
        items={[
          ["Paired shifts", rows.filter((r) => r.paired).length],
          ["Held shifts", rows.filter((r) => r.hold).length],
          ["Before breaks", amount((r) => r.rawRegular)],
          ["Approved OT", amount((r) => (approved.has(r.line) ? r.rawOT : 0))],
        ]}
      />
      <p>
        Regular hours cover only time inside the shift, before break deductions.
        Held shifts have no calculated hours. Potential OT of{" "}
        <b>{amount((r) => r.rawOT)}</b> is rounded down to {config.otStep}
        -minute blocks after shift end. Only checked OT is approved.
      </p>
      <div className="flex gap-4 flex-wrap items-end">
        <label>
          Find employee
          <input
            type="search"
            placeholder="Name or ID"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              move(0);
            }}
          />
        </label>
        <label>
          Show
          <select
            aria-label="Show"
            value={view}
            onChange={(e) => {
              filter(e.target.value);
              move(0);
            }}
          >
            {Object.keys(filters).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="scroll"
        tabIndex={0}
        role="region"
        aria-label="Daily records"
      >
        <table>
          <thead>
            <tr>
              {[
                "Employee",
                "Date",
                "Schedule",
                "In / Out",
                "Status",
                "Regular",
                "Potential OT",
                "Approval",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.slice(page * size, (page + 1) * size).map((r) => (
              <tr key={r.line}>
                <td>
                  {r.name}
                  <em>
                    {r.id} · {r.position}
                  </em>
                </td>
                <td>
                  {r.date}
                  <em>{r.department}</em>
                </td>
                <td>
                  {r.schedule || "—"}
                  {r.scheduled && <em>{r.remark}</em>}
                </td>
                <td>
                  {r.rawIn || "—"} / {r.rawOut || "—"}
                  {r.scans && (
                    <details className="max-w-60 whitespace-normal">
                      <summary className="text-blue-700">Scans</summary>
                      {r.scans}
                    </details>
                  )}
                </td>
                <td
                  className={
                    r.hold ||
                    r.note ||
                    r.rawLate > config.grace ||
                    r.rawEarly > 0
                      ? "warn"
                      : ""
                  }
                >
                  {statusFor(r, config.grace)}
                </td>
                <td>{duration(r.rawRegular)}</td>
                <td>{duration(r.rawOT)}</td>
                <td>
                  {r.rawOT > 0 ? (
                    <label className="flat-check">
                      <input
                        type="checkbox"
                        aria-label={"Approve OT for " + r.id + " on " + r.date}
                        disabled={busy}
                        checked={approved.has(r.line)}
                        onChange={() => toggle(r.line)}
                      />
                      Approve OT
                    </label>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="line">
        <span aria-live="polite">
          {visible.length ? page * size + 1 : 0}–
          {Math.min(visible.length, (page + 1) * size)} of {visible.length}{" "}
          records
        </span>
        <div className="flex gap-2">
          <button disabled={!page} onClick={() => move(page - 1)}>
            Previous
          </button>
          <button
            disabled={(page + 1) * size >= visible.length}
            onClick={() => move(page + 1)}
          >
            Next
          </button>
        </div>
      </div>
      <PayEstimate state={estimate} busy={busy} duration={duration} />
      <p>
        The Excel review includes every employee in the cutoff, daily records
        and scan evidence. Summary times are shown in hours and minutes.
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary"
        disabled={busy || (estimate.enabled && !estimate.pay)}
        onClick={download}
      >
        <Download />
        Export review
      </button>
    </section>
  );
}
