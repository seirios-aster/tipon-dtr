import { useGrid } from "../Grid.jsx";
import { EmployeePicker } from "./EmployeePicker.jsx";
import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  Users,
  UserRound,
} from "lucide-react";
import { dailyPlan, shiftChanges } from "./daily.mjs";
import { saveError } from "./saveError.mjs";
import { statusFor } from "../master.mjs";
import { missingShiftCode } from "./uploads.mjs";
import { shiftLabel } from "../shiftLabel.mjs";

export function DailyShifts({
  workspace,
  input,
  config,
  busy,
  lock,
  onReady,
  initialEmployee,
}) {
  const { roster } = workspace;
  const [id, pick] = useState(initialEmployee || ""),
    [filter, choose] = useState("All days"),
    [page, move] = useState(0),
    [error, fail] = useState(""),
    [message, note] = useState("");
  const plan = useMemo(() => {
    try {
      return dailyPlan(roster, input, config);
    } catch (e) {
      return { error: e.message };
    }
  }, [roster, input, config]);

  const { employees, suggestions, settings, result, outside } = plan;
  const selected = employees?.find((e) => e.id === id) || employees?.[0];
  const shifts = roster.templates || [];
  const size = 31;
  const filters = {
    "All days": () => true,
    "Missing shift code": (d) => missingShiftCode(d.r),
    "Suggested shifts": (d) => !!d.suggestion,
    "Punch issues": (d) =>
      !!(d.r.scheduled
        ? d.r.hold || d.r.note
        : d.scans.length && !d.suggestion),
  };
  const grid = useGrid(
    selected?.days.filter(filters[filter]) || [],
    [
      ["Work date", (d) => d.r.date, "date"],
      ["Punches", (d) => d.scans.map((s) => s.at).join(" / ")],
      ["Shift code", (d) => d.r.scheduleId],
      [
        "Review",
        (d) =>
          missingShiftCode(d.r)
            ? "Needs shift code"
            : statusFor(d.r, config.grace),
      ],
    ],
    { scope: selected?.id, resetPage: move },
  );
  if (plan.error) return <p role="alert">{plan.error}</p>;
  const visible = grid.rows;
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(visible.length / size) - 1),
  );
  const displayed = visible.slice(currentPage * size, (currentPage + 1) * size);
  const scoped = filter !== "All days" || grid.active;
  const personal = (scoped ? displayed : selected.days).flatMap((d) =>
    d.suggestion ? [d.suggestion] : [],
  );
  const unresolved = result.rows.filter(missingShiftCode).length;
  async function save(edits) {
    lock(true);
    fail("");
    note("");
    try {
      await workspace.assign(shiftChanges(roster, edits));
      note(
        edits.length === 1
          ? "Assignment saved."
          : edits.length + " assignments saved.",
      );
    } catch (e) {
      fail(saveError(e));
    } finally {
      lock(false);
    }
  }
  function proceed() {
    onReady(settings, result, plan.master);
  }
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>
          <CalendarClock /> Daily shifts
        </h2>
        <span className="text-sm text-slate-600">
          {result.from} – {result.to} · {result.imported} punches
        </span>
      </div>
      <p>
        Review each workday. Choosing a shift saves it for that employee and
        date. Existing assignments stay in place until you change them.
      </p>
      {!shifts.length && (
        <p className="rounded-lg bg-amber-50 p-3">
          An admin can add shift codes in Schedules → Shifts. You can still
          review the punches.
        </p>
      )}
      <div
        className="mb-4 flex flex-wrap items-center gap-2 text-sm"
        role="status"
      >
        <span className={unresolved ? "review-badge caution" : "review-badge"}>
          {unresolved
            ? unresolved +
              (unresolved === 1
                ? " workday needs a code"
                : " workdays need codes")
            : "All shift codes assigned"}
        </span>
        {suggestions.length > 0 && (
          <span className="text-slate-600">
            {suggestions.length}{" "}
            {suggestions.length === 1 ? "suggestion" : "suggestions"} across the
            cutoff
          </span>
        )}
      </div>
      {!scoped && suggestions.length > 0 && (
        <SuggestionPreview
          suggestions={suggestions}
          people={result.people}
          grace={config.grace}
          busy={busy}
          save={save}
        />
      )}
      <div className="daily-filters">
        <EmployeePicker
          employees={employees}
          selected={selected}
          people={result.people}
          disabled={busy}
          onChange={(value) => {
            pick(value);
            move(0);
            note("");
            fail("");
          }}
        />
        <label className="min-w-0 text-sm font-semibold">
          Workdays
          <select
            aria-label="Workdays"
            className="min-w-0"
            disabled={busy}
            value={filter}
            onChange={(e) => {
              choose(e.target.value);
              move(0);
            }}
          >
            {Object.entries(filters).map(([name, test]) => (
              <option key={name} value={name}>
                {name} ({selected.days.filter(test).length})
              </option>
            ))}
          </select>
        </label>
      </div>
      {personal.length > 0 && (
        <div className="my-3 flex flex-wrap items-center justify-between gap-3">
          <strong className="flex min-w-0 items-center gap-2 wrap-anywhere">
            <UserRound className="shrink-0" /> {selected.name} · {selected.id}
          </strong>
          <button
            disabled={busy}
            className="quiet"
            onClick={() => save(personal)}
          >
            Apply {personal.length}
            {scoped ? " visible" : ""} for this employee only
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
        {grid.toolbar}
        {grid.chips}{" "}
        {!visible.length && (
          <div className="p-4 text-sm">
            No matching workdays.{" "}
            <button
              className="plain link"
              onClick={() => {
                grid.clear();
                choose("All days");
                move(0);
              }}
            >
              Show all days
            </button>
          </div>
        )}
        {displayed.map(({ r, scans, selected: current, suggestion }) => (
          <div
            key={r.line}
            className="grid min-w-0 items-center gap-3 py-3 text-sm tabular-nums lg:grid-cols-[8rem_1fr_1.4fr_9rem] lg:px-3"
          >
            <strong>
              {r.date}
              {r.remark && (
                <span className="block wrap-anywhere">{r.remark}</span>
              )}
            </strong>
            <div>
              {scans.length
                ? scans.map((s) => (
                    <div key={s.punchIndex}>
                      {s.dir?.toUpperCase()} {s.at}{" "}
                      {s.date !== r.date && s.date}
                    </div>
                  ))
                : "No punches"}
            </div>
            <div className="min-w-0">
              <select
                className="w-full min-w-0"
                aria-label={"Shift code for " + r.id + " on " + r.date}
                disabled={busy || (!shifts.length && !r.scheduled)}
                value={current?.id || (r.scheduled ? "current" : "")}
                onChange={(e) =>
                  save([
                    {
                      id: r.id,
                      date: r.date,
                      shift: shifts.find((t) => t.id === e.target.value),
                    },
                  ])
                }
              >
                <option value="" disabled={!r.scheduled}>
                  {r.scheduled ? "Clear assignment" : "Choose shift"}
                </option>
                {r.scheduled && !current && (
                  <option value="current" disabled>
                    {r.scheduleId || "No code"} · {r.schedule}
                  </option>
                )}
                {shifts.map((t) => (
                  <option key={t.id} value={t.id}>
                    {shiftLabel(t)}
                  </option>
                ))}
              </select>
              {suggestion && (
                <button
                  disabled={busy}
                  className="plain link text-left max-w-full whitespace-normal wrap-anywhere"
                  onClick={() => save([suggestion])}
                >
                  Use suggested {shiftLabel(suggestion.shift)}
                </button>
              )}
            </div>
            <span
              className={
                missingShiftCode(r) || r.hold
                  ? "font-semibold text-amber-800"
                  : "text-slate-600"
              }
            >
              {missingShiftCode(r)
                ? "Needs shift code"
                : statusFor(r, config.grace)}
            </span>
          </div>
        ))}
      </div>
      {visible.length > size && (
        <div className="my-3 flex gap-2">
          <button disabled={!currentPage} onClick={() => move(currentPage - 1)}>
            Previous dates
          </button>
          <button
            disabled={(currentPage + 1) * size >= visible.length}
            onClick={() => move(currentPage + 1)}
          >
            Next dates
          </button>
        </div>
      )}
      {outside.length > 0 && (
        <details className="my-4 text-sm">
          <summary>{outside.length} punches outside these work dates</summary>
          <div className="max-h-44 overflow-auto">
            {outside.map((s) => (
              <div key={s.punchIndex}>
                Bio {s.id} · {s.date} {s.at} {s.dir?.toUpperCase()}
              </div>
            ))}
          </div>
        </details>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-40 flex-1">
          {unresolved
            ? unresolved +
              (unresolved === 1 ? " workday needs" : " workdays need") +
              " a shift code before Excel export. You can review the DTR now."
            : "All required shift codes are assigned."}
        </div>
        <button className="primary" disabled={busy} onClick={proceed}>
          Process DTR <ArrowRight />
        </button>
      </div>
    </section>
  );
}

function SuggestionPreview({ suggestions, people, grace, busy, save }) {
  const [expanded, setExpanded] = useState(false);
  const employeeCount = new Set(suggestions.map((s) => s.id)).size;
  return (
    <details
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="scope-preview mb-5 rounded-xl bg-blue-50"
    >
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Users />
          All employees
        </span>
        <span className="inline-flex items-center gap-2 font-semibold text-blue-700">
          Review {suggestions.length}{" "}
          {suggestions.length === 1 ? "suggestion" : "suggestions"}{" "}
          <ChevronDown />
        </span>
      </summary>
      {expanded && (
        <div className="px-4 pb-4">
          <div className="mb-3 text-sm">
            Only one shift fits each pair. Arrivals can be up to 2 hours early
            or {grace} min late. Exits must be within 2 hours of shift end.
          </div>
          <div
            role="region"
            aria-label="All suggested assignments"
            tabIndex={0}
            className="max-h-64 overflow-auto rounded-lg bg-white px-3 text-sm divide-y divide-slate-200"
          >
            {suggestions.map(({ id, date, shift }) => (
              <div
                key={id + "@" + date}
                className="grid items-center gap-1 py-3 wrap-anywhere sm:grid-cols-[1fr_7rem_1.4fr]"
              >
                <strong>
                  {people.get(id)?.name} · {id}
                </strong>
                <span>{date}</span>
                <span>{shiftLabel(shift)}</span>
              </div>
            ))}
          </div>
          <button
            className="primary mt-3"
            disabled={busy}
            onClick={() => save(suggestions)}
          >
            Apply {suggestions.length} for {employeeCount}{" "}
            {employeeCount === 1 ? "employee" : "employees"}
          </button>
        </div>
      )}
    </details>
  );
}
