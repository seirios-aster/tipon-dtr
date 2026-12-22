import { useGrid } from "../Grid.jsx";
import { saveError } from "./saveError.mjs";
import { useConfirmation } from "../Confirmation.jsx";
import React, { useState, useMemo } from "react";
import { Download } from "lucide-react";
import { downloadBook } from "../excel.mjs";
import { uploadBook, uploadRows } from "./uploads.mjs";

export function Uploads({ data, config, busy, onBusy, fillIds, blockFill }) {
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
      <h2>Schedule and timekeeping</h2>
      <p>
        Both Excel files use the same {rows.length} rows. Times are matched or
        corrected punches. Overtime decisions and pay stay in Tipon.
      </p>
      {held > 0 && (
        <p className="font-medium text-amber-900!">
          {held} held {held === 1 ? "shift has" : "shifts have"} blank times.
          Resolve missing punches before sending these files.
        </p>
      )}
      {issues.length > 0 && (
        <div className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <strong>
            {issues.length} {issues.length === 1 ? "row needs" : "rows need"}{" "}
            attention before download.
          </strong>
          <div>
            Check Member IDs in Employees and shift codes in Schedules → Shifts.
            If several shifts share the same hours, assign the correct shift. An
            admin can fill missing IDs after setup. A time in must fall on the
            work date.
          </div>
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
              move(0);
              setFilter(!filter);
            }}
          >
            {filter ? "Show all rows" : "Show issues"}
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {["SCHEDULE", "TIMEKEEPING"].map((kind, i) => (
          <button
            className="primary"
            key={kind}
            disabled={busy || !!issues.length || !rows.length}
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
