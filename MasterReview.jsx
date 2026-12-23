import { useGrid } from "./Grid.jsx";
import { missingShiftCode } from "./portal/uploads.mjs";
import { PayEstimate, usePayEstimate } from "./PayEstimate.jsx";
import React, { useState, useEffect } from "react";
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
export function MasterReview({
  data,
  config,
  onExport,
  section,
  decisions,
  decide,
  onBusy,
  saving = false,
  canPay = true,
  initialRules,
  onRules,
  corrections,
  uploads: Uploads,
  reportActions,
  fillIds,
  blockFill,
}) {
  const overtime = section === "Overtime",
    reports = section === "Reports";
  const [localDecisions, setLocal] = useState(new Map());
  const choices = decisions ?? localDecisions;
  const approved = new Set(
    [...choices].filter(([, yes]) => yes).map(([line]) => line),
  );

  const { rows, employees, from, to } = data;
  const needsReview = (r) =>
    needsAttention(r, config.grace) || !!(Uploads && missingShiftCode(r));
  const [query, search] = useState(""),
    [view, filter] = useState(() =>
      rows.some(needsReview) ? "Exceptions and OT" : "All dates",
    ),
    [page, move] = useState(0),
    [exporting, lock] = useState(false),
    [error, fail] = useState("");
  const busy = saving || exporting;
  const estimate = usePayEstimate(data, approved, initialRules);
  const rules =
    estimate.enabled && !estimate.pay
      ? undefined
      : JSON.stringify(estimate.pay?.rules || null, [
          "hours",
          "multiplier",
          "shortBreak",
          "longBreak",
        ]);
  useEffect(() => {
    onRules?.(rules);
  }, [onRules, rules]);
  useEffect(() => {
    move(0);
    search("");
  }, [section]);
  const amount = (fn) =>
    duration(rows.reduce((sum, r) => sum + (fn(r) || 0), 0));
  const filters = {
    "Exceptions and OT": needsReview,
    "All dates": () => true,
    "Scheduled shifts": (r) => r.scheduled,
    "Held shifts": (r) => r.hold,
    "Potential OT": (r) => r.rawOT,
    ...(corrections
      ? {
          "Missing punches": (r) =>
            ["Missing in", "Missing out", "No pair"].includes(r.hold),
        }
      : {}),
    ...(rows.some((r) => r.correction)
      ? { "Corrected shifts": (r) => r.correction }
      : {}),
    "Scan warnings": (r) => !r.hold && r.note,
    ...(Uploads ? { "Missing shift code": missingShiftCode } : {}),
    "No schedule": (r) => !r.scheduled,
  };
  const term = query.trim().toLowerCase();
  const candidates = rows.filter(
    (r) =>
      (overtime ? r.rawOT > 0 : (filters[view] ?? needsReview)(r)) &&
      [r.id, r.name, data.people.get(r.id)?.memberId]
        .join(" ")
        .toLowerCase()
        .includes(term),
  );
  const grid = useGrid(
    candidates,
    [
      ["Employee", (r) => r.name + " · " + r.id],
      ["Date", (r) => r.date, "date"],
      [
        "Schedule",
        (r) => [r.schedule, r.scheduleId].filter(Boolean).join(" · "),
      ],
      ["In / Out", (r) => [r.rawIn || "—", r.rawOut || "—"].join(" / ")],
      ["Status", (r) => statusFor(r, config.grace)],
      ["Regular", (r) => r.rawRegular, "minutes"],
      ["Potential OT", (r) => r.rawOT, "minutes"],
      [
        "Approval",
        (r) =>
          !r.rawOT
            ? "No OT"
            : approved.has(r.line)
              ? "Approved"
              : choices.has(r.line)
                ? "Rejected"
                : "Pending",
      ],
    ],
    { resetPage: move, scope: section },
  );
  const visible = grid.rows;
  useEffect(() => {
    if (!filters[view]) filter("Exceptions and OT");
    if (page && page * size >= visible.length)
      move(Math.max(0, Math.ceil(visible.length / size) - 1));
  }, [view, visible.length, page, section, data]);
  const missingCodes = Uploads && rows.filter(missingShiftCode).length;
  const scheduled = rows.filter((r) => r.scheduled).length;
  const partial = data.days !== (stamp(to) - stamp(from)) / 86400000 + 1;
  function toggle(line, yes = true) {
    const next = new Map(choices);
    if (next.get(line) === yes) next.delete(line);
    else if (!section && !yes) next.delete(line);
    else next.set(line, yes);
    (decide ?? setLocal)(next);
  }
  async function download() {
    lock(true);
    onBusy?.(true);
    fail("");
    try {
      await saveBook(
        "DTR-" + config.code + "-" + from + "-" + to,
        masterReport(data, config, approved, estimate.pay, decisions),
      );
      onExport();
    } catch {
      fail("Excel export failed. Please try again.");
    } finally {
      lock(false);
      onBusy?.(false);
    }
  }
  return (
    <section className="card flat-review">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h2>
          {reports
            ? "Upload files"
            : overtime
              ? "Overtime decisions"
              : "Attendance review"}
        </h2>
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
        -minute blocks after shift end.{" "}
        {section
          ? "Only approved OT counts toward pay."
          : "Only checked OT is approved."}
      </p>
      {!reports && (
        <>
          {overtime && (
            <p>
              {rows.filter((r) => r.rawOT > 0 && !choices.has(r.line)).length}{" "}
              pending · {approved.size} approved ·{" "}
              {choices.size - approved.size} rejected.{" "}
              {canPay
                ? "Select a decision again to undo it."
                : "Only an admin can decide overtime."}
            </p>
          )}
          {data.outage && !overtime && (
            <p>
              Power outage · No device scans. Only verified corrections count
              toward hours.
            </p>
          )}
          <div className="review-filters">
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
            {!overtime && (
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
            )}
            {!overtime && corrections?.history}
          </div>
          {grid.chips}
          <div
            className="scroll"
            tabIndex={0}
            role="region"
            aria-label="Daily records"
          >
            <table>
              {grid.header}
              <tbody>
                {visible.slice(page * size, (page + 1) * size).map((r) => (
                  <tr key={r.line}>
                    <td>
                      {r.name}
                      <em>
                        {data.people.get(r.id)?.memberId
                          ? "Bio " +
                            r.id +
                            " · Member " +
                            data.people.get(r.id).memberId
                          : r.id}{" "}
                        · {r.position}
                      </em>
                    </td>
                    <td>
                      {r.date}
                      <em>{r.department}</em>
                    </td>
                    <td>
                      {r.schedule || "—"}
                      {Uploads && missingShiftCode(r) ? (
                        <em className="text-amber-800!">Missing shift code</em>
                      ) : (
                        r.scheduleId && <em>Shift code · {r.scheduleId}</em>
                      )}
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
                      {corrections && (
                        <corrections.Action
                          row={r}
                          data={data}
                          permissions={corrections.permissions}
                          pending={corrections.openRequests.has(
                            r.id + "@" + r.date,
                          )}
                          disabled={corrections.disabled}
                          onApply={corrections.onApply}
                        />
                      )}
                    </td>
                    <td>{duration(r.rawRegular)}</td>
                    <td>{duration(r.rawOT)}</td>
                    <td>
                      {r.rawOT > 0 && !canPay ? (
                        approved.has(r.line) ? (
                          "Approved"
                        ) : choices.has(r.line) ? (
                          "Rejected"
                        ) : (
                          "Pending admin review"
                        )
                      ) : r.rawOT > 0 && section ? (
                        <div className="mg-decisions">
                          {[true, false].map((yes) => (
                            <button
                              type="button"
                              disabled={busy}
                              key={String(yes)}
                              className={yes ? undefined : "danger-action"}
                              aria-label={
                                (yes ? "Approve" : "Reject") +
                                " OT for " +
                                r.id +
                                " on " +
                                r.date
                              }
                              aria-pressed={choices.get(r.line) === yes}
                              onClick={() => toggle(r.line, yes)}
                            >
                              {yes
                                ? approved.has(r.line)
                                  ? "Approved"
                                  : "Approve"
                                : choices.get(r.line) === false
                                  ? "Rejected"
                                  : "Reject"}
                            </button>
                          ))}
                        </div>
                      ) : r.rawOT > 0 ? (
                        <label className="flat-check">
                          <input
                            type="checkbox"
                            aria-label={
                              "Approve OT for " + r.id + " on " + r.date
                            }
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
          {!visible.length && (
            <p>No matching {overtime ? "overtime requests" : "shifts"}.</p>
          )}
        </>
      )}
      {!!missingCodes && !reports && (
        <p className="rounded-lg bg-amber-50 p-3 text-amber-900!">
          {missingCodes}{" "}
          {missingCodes === 1 ? "workday needs" : "workdays need"} a shift code
          before Excel export. Review daily shifts from the inputs before making
          corrections or OT decisions. Replacing a processed report archives
          corrections and clears OT decisions.
        </p>
      )}
      {(!section || reports) && (
        <>
          {reports && Uploads && (
            <Uploads
              reviewDaily={reportActions.daily}
              reviewRequests={reportActions.requests}
              reviewHeld={() => {
                filter("Held shifts");
                reportActions.held();
              }}
              fillIds={fillIds}
              blockFill={blockFill}
              data={data}
              config={config}
              busy={busy}
              onBusy={onBusy}
            />
          )}
          {reports && <h2 className="mt-6">Internal review</h2>}
          {reports && (
            <p>
              Export attendance for the entire cutoff. Held shifts have no
              payable time.{" "}
              {canPay &&
                "Turn on the estimate below to include rates and gross pay."}
            </p>
          )}
          {canPay && (
            <PayEstimate state={estimate} busy={busy} duration={duration} />
          )}
          <p>
            The Excel review includes every employee in the cutoff, daily
            records and scan evidence. Summary times are shown in hours and
            minutes.
          </p>
          {error && <p role="alert">{error}</p>}
          <button
            className={reports ? "quiet" : "primary"}
            disabled={
              busy || !!missingCodes || (estimate.enabled && !estimate.pay)
            }
            onClick={download}
          >
            <Download />
            {reports ? "Export Excel report" : "Export review"}
          </button>
        </>
      )}
    </section>
  );
}
