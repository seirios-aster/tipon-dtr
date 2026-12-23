import { useGrid } from "../Grid.jsx";
import { saveError } from "./saveError.mjs";
import { useConfirmation } from "../Confirmation.jsx";
import React, { useState, useMemo } from "react";
import { Download, ArrowRight, CircleCheck, TriangleAlert } from "lucide-react";
import { downloadBook } from "../excel.mjs";
import { uploadBook, uploadRows, missingShiftCode } from "./uploads.mjs";

export function Uploads({
  data,
  config,
  busy,
  onBusy,
  fillIds,
  blockFill,
  reviewDaily,
  reviewHeld,
  reviewRequests,
}) {
  const [ask, confirmation] = useConfirmation();
  async function fill() {
    onBusy(true);
    fail("");
    try {
      await fillIds();
    } catch (e) {
      fail(
        e.code === "PT422"
          ? "No matching IDs found. Check the employee name, biometric number, shift hours and assigned shift."
          : saveError(e),
      );
    } finally {
      onBusy(false);
    }
  }
  const rows = useMemo(() => uploadRows(data), [data]);
  const [filter, setFilter] = useState(false),
    [page, move] = useState(0),
    [error, fail] = useState("");
  const issues = rows.filter((row) => row.issue);
  const held = rows.filter(({ r }) => r.hold).length;
  const codes = rows.filter(({ r }) => missingShiftCode(r));
  const members = new Set(rows.filter((v) => !v.member).map((v) => v.r.id))
    .size;
  const outside = rows.filter(
    ({ r }) => r.paired && (r.rawStart < 0 || r.rawStart >= 1440),
  ).length;
  const blocked = !rows.length || issues.length > 0;
  const grid = useGrid(
    filter && issues.length ? issues : rows,
    [
      ["Employee", (v) => v.r.name + " · " + v.r.id],
      ["Member ID", (v) => v.member],
      ["Date", (v) => v.r.date, "date"],
      ["No work", (v) => v.off],
      ["Shift code", (v) => v.schedule],
      ["Time in", (v) => v.timeIn, "time"],
      ["Time out", (v) => v.timeOut, "time"],
      ["Exit date", (v) => v.exit, "date"],
      [
        "Review",
        ({ issue, r }) =>
          issue ||
          r.hold ||
          (r.correction
            ? "Corrected"
            : r.paired
              ? "Matched"
              : r.note || "No shift"),
      ],
    ],
    { resetPage: move },
  );
  const visible = grid.rows;
  const size = 50;
  const first =
    Math.min(page, Math.max(0, Math.ceil(visible.length / size) - 1)) * size;
  async function download(kind) {
    onBusy(true);
    fail("");
    try {
      const book = await uploadBook(rows, kind);
      const client = config.name.replace(/[^a-z0-9_-]+/gi, "-");
      await downloadBook(
        kind + "_" + client + "_" + data.from + "_" + data.to,
        book,
      );
    } catch {
      fail("Download failed. Please try again.");
    } finally {
      onBusy(false);
    }
  }
  return (
    <div className="border-b border-slate-200 pb-6">
      {confirmation}
      <div className="line gap-3">
        <h2>Schedule and timekeeping</h2>
        <span
          role="status"
          className={"review-badge" + (blocked || held ? " caution" : "")}
        >
          {blocked || held ? <TriangleAlert /> : <CircleCheck />}
          {blocked
            ? "Export blocked"
            : held
              ? "Check held shifts"
              : "Ready to export"}
        </span>
      </div>
      <p>
        Both Excel files use the same {rows.length}{" "}
        {rows.length === 1 ? "row" : "rows"}. Times are matched or corrected
        punches. Overtime decisions and pay stay in Tipon.
      </p>
      {!rows.length && <p>No rows to export.</p>}
      {codes.length > 0 && (
        <div className="report-check">
          <div>
            <strong>
              {codes.length}{" "}
              {codes.length === 1
                ? "missing shift code"
                : "missing shift codes"}
            </strong>
            <div>
              {reviewDaily
                ? "Review daily shifts before replacing this cutoff. Replacement archives corrections and clears OT decisions."
                : "Ask an admin to check the shift codes for this saved cutoff."}
            </div>
          </div>
          {reviewDaily && (
            <button
              className="quiet"
              disabled={busy || blockFill}
              onClick={() => reviewDaily(codes[0].r.id)}
            >
              Review daily shifts <ArrowRight />
            </button>
          )}
        </div>
      )}
      {members > 0 && (
        <div className="report-check">
          <div>
            <strong>
              {members}{" "}
              {members === 1
                ? "employee needs a Member ID"
                : "employees need Member IDs"}
            </strong>
            <div>
              Check the client directory in Employees. An admin can fill
              matching IDs for this cutoff.
            </div>
          </div>
        </div>
      )}
      {outside > 0 && (
        <div className="report-check">
          <strong>
            {outside} {outside === 1 ? "row has" : "rows have"} a time in
            outside the work date. Check the shift and punch dates.
          </strong>
        </div>
      )}
      {held > 0 && (
        <div className="report-check">
          <div>
            <strong>
              {held} held {held === 1 ? "shift" : "shifts"}
            </strong>
            <div>
              Held shifts export with blank times. Check missing punches before
              sending the files.
            </div>
          </div>
          <button className="quiet" disabled={busy} onClick={reviewHeld}>
            Review held shifts <ArrowRight />
          </button>
          {reviewRequests && (
            <button className="quiet" disabled={busy} onClick={reviewRequests}>
              Review corrections <ArrowRight />
            </button>
          )}
        </div>
      )}
      {issues.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <strong>
            {issues.length} {issues.length === 1 ? "row needs" : "rows need"}{" "}
            attention before download.
          </strong>
          {fillIds &&
            issues.some((item) => item.issue.startsWith("Missing")) && (
              <button
                className="mt-2 mr-2"
                disabled={busy || blockFill}
                onClick={() =>
                  ask({
                    title: "Fill missing IDs for this cutoff?",
                    description:
                      "This saves matching IDs from the current client directory. Existing IDs, punches, corrections and OT decisions stay unchanged.",
                    action: "Fill IDs",
                    destructive: false,
                    onConfirm: fill,
                  })
                }
              >
                Fill missing IDs
              </button>
            )}
          <button
            className="mt-2"
            onClick={() => {
              grid.clear();
              move(0);
              setFilter(!filter);
            }}
          >
            {filter ? "Show all rows" : "Show issues"}
          </button>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        {["SCHEDULE", "TIMEKEEPING"].map((kind, i) => (
          <button
            className="primary"
            key={kind}
            disabled={busy || blocked}
            onClick={() => download(kind)}
          >
            <Download />
            {i ? "Timekeeping (.xlsx)" : "Schedule (.xlsx)"}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {grid.chips}
      <div
        className="scroll max-h-96"
        role="region"
        tabIndex={0}
        aria-label="Combined upload preview"
      >
        <table>
          {grid.header}
          <tbody>
            {visible
              .slice(first, first + size)
              .map(
                ({
                  r,
                  member,
                  off,
                  schedule,
                  timeIn,
                  timeOut,
                  exit,
                  issue,
                }) => (
                  <tr key={r.line}>
                    <td>
                      {r.name}
                      <em>Bio {r.id}</em>
                    </td>
                    <td>{member || "—"}</td>
                    <td>{r.date}</td>
                    <td>{off || "—"}</td>
                    <td>
                      {schedule || "—"}
                      <em>{r.schedule}</em>
                    </td>
                    <td>{timeIn || "—"}</td>
                    <td>{timeOut || "—"}</td>
                    <td>{exit || "—"}</td>
                    <td className={issue || r.hold ? "warn" : ""}>
                      {issue ||
                        r.hold ||
                        (r.correction
                          ? "Corrected"
                          : r.paired
                            ? "Matched"
                            : r.note || "No shift")}
                    </td>
                  </tr>
                ),
              )}
          </tbody>
        </table>
      </div>
      {visible.length > size && (
        <div className="line">
          <span>
            {first + 1}–{Math.min(first + size, visible.length)} of{" "}
            {visible.length}
          </span>
          <div className="flex gap-2">
            <button disabled={!page} onClick={() => move(page - 1)}>
              Previous
            </button>
            <button
              disabled={first + size >= visible.length}
              onClick={() => move(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
