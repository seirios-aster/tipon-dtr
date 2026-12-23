import { DateField } from "../DateField.jsx";
import { useTabUnderline } from "./useTabUnderline.mjs";
import { useGrid } from "../Grid.jsx";
import React, { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { schema } from "./shiftImport.mjs";
import { ShiftImport } from "./ShiftImport.jsx";
import {
  CalendarDays,
  CalendarPlus,
  Clock3,
  Plus,
  SlidersHorizontal,
  MessageSquareText,
  X,
} from "lucide-react";
import {
  revealDialogError,
  DialogHeading,
  useConfirmation,
} from "../Confirmation.jsx";
import { shiftName, shiftLabel, shiftHours } from "../shiftLabel.mjs";
import { planShifts, planRemarks } from "./assign.mjs";
import { saveError } from "./saveError.mjs";

const empty = { schedule_id: "", name: "", starts: "08:00", ends: "17:00" };
export function ScheduleTabs({ children, workspace, busy, lock }) {
  const [tab, setTab] = useState("assignments");
  const list = useTabUnderline(tab);
  return (
    <Tabs.Root value={tab} onValueChange={setTab}>
      <Tabs.List
        ref={list}
        className="schedule-tabs sliding-tabs"
        aria-label="Schedules"
      >
        <Tabs.Trigger value="assignments" disabled={busy}>
          <CalendarDays aria-hidden="true" /> Assignments
        </Tabs.Trigger>
        <Tabs.Trigger value="templates" disabled={busy}>
          <Clock3 aria-hidden="true" /> Shifts
        </Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content
        value="assignments"
        forceMount
        className="data-[state=inactive]:hidden"
      >
        {children}
      </Tabs.Content>
      <Tabs.Content
        value="templates"
        forceMount
        className="data-[state=inactive]:hidden"
      >
        <Templates {...{ workspace, busy, lock }} />
      </Tabs.Content>
    </Tabs.Root>
  );
}
function Templates({ workspace, busy, lock }) {
  const formId = React.useId();
  const [editing, edit] = useState(null),
    [error, fail] = useState(""),
    [message, note] = useState("");
  const [ask, confirmation] = useConfirmation();
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    reset,
    watch,
    formState: { errors, isDirty },
  } = useForm({ defaultValues: empty, resolver: zodResolver(schema) });
  const list = workspace.roster.templates || [];
  const shifts = useGrid(list, [
    ["Shift name", (r) => r.name],
    ["Shift code", (r) => r.schedule_id],
    ["Start", (r) => r.starts, "time"],
    ["End", (r) => r.ends, "time"],
    ...(workspace.isAdmin ? [["Actions"]] : []),
  ]);
  const [showEditor, show] = useState(false);
  const trigger = React.useRef(null);
  function closeEditor() {
    if (busy) return;
    const close = () => {
      show(false);
      edit(null);
      fail("");
    };
    if (!isDirty) return close();
    ask({
      title: "Discard shift changes?",
      description: "Your unsaved shift details will be lost.",
      cancel: "Keep editing",
      action: "Discard changes",
      onConfirm: close,
    });
  }
  function start(row, button) {
    trigger.current = button;
    show(true);
    reset({ ...empty, ...row, schedule_id: row?.schedule_id || "" });
    edit(row);

    fail("");
    note("");
  }
  async function persist(old, values) {
    lock(true);
    fail("");
    note("");
    try {
      await workspace.template(old, values);
      show(false);
      reset(empty);
      edit(null);
      note(
        values
          ? "Shift saved."
          : "Shift removed. Existing assignments are unchanged.",
      );
    } catch (e) {
      if (e.code === "23505" && values) {
        const code = values.schedule_id;
        setError(code ? "schedule_id" : "name", {
          message: code
            ? "Shift code " +
              code +
              " is already in use for this client. Enter a different code."
            : "This client already has a shift with this name and no code. Add a shift code or change the name.",
        });
        return;
      }
      fail(
        e.code === "23503"
          ? "This shift is assigned. Reassign employees before removing it."
          : saveError(e),
      );
    } finally {
      lock(false);
    }
  }
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="m-0!">
          <Clock3 /> Shifts
        </h2>
        {workspace.isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <ShiftImport
              {...{ workspace, busy, lock }}
              done={(n) => {
                fail("");
                note(n === 1 ? "1 shift imported." : n + " shifts imported.");
              }}
            />
            <button
              disabled={busy}
              className="primary"
              onClick={(e) => start(null, e.currentTarget)}
            >
              <Plus />
              New shift
            </button>
          </div>
        )}
      </div>
      <p>
        Shift codes must be unique within {workspace.client.name}. Editing a
        shift keeps existing assignments and processed cutoffs unchanged.
      </p>
      {shifts.chips}
      {!!list.length && (
        <div className="shift-directory">
          <div
            className="shift-scroll"
            tabIndex={0}
            role="region"
            aria-label="Saved shifts"
          >
            <table aria-label="Shifts">
              {shifts.header}
              <tbody>
                {shifts.rows.map((t) => (
                  <tr key={t.id}>
                    <td className="font-semibold whitespace-normal! wrap-anywhere">
                      {t.name}
                    </td>
                    <td>
                      <span
                        className={
                          t.schedule_id
                            ? "rounded-md bg-blue-50 px-2 py-1 font-semibold text-blue-800"
                            : "text-amber-800"
                        }
                      >
                        {t.schedule_id || "No code"}
                      </span>
                    </td>
                    <td>
                      <span className="shift-time-label">Start </span>
                      {t.starts}
                    </td>
                    <td>
                      <span className="shift-time-label">End </span>
                      {t.ends}
                      {t.ends < t.starts && (
                        <span className="ml-1 whitespace-nowrap text-xs text-blue-700">
                          Next day
                        </span>
                      )}
                    </td>
                    {workspace.isAdmin && (
                      <td>
                        <div className="flex gap-1 justify-end">
                          <button
                            className="quiet"
                            disabled={busy}
                            aria-label={"Edit " + shiftName(t)}
                            onClick={(e) => start(t, e.currentTarget)}
                          >
                            Edit
                          </button>
                          <button
                            className="quiet danger-action"
                            disabled={busy}
                            aria-label={"Remove " + shiftName(t)}
                            onClick={() =>
                              ask({
                                title: "Remove " + shiftName(t) + "?",
                                description:
                                  "Only unassigned shifts can be removed.",
                                action: "Remove shift",
                                onConfirm: () => persist(t, null),
                              })
                            }
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!shifts.rows.length && (
              <p className="p-4">No shifts match these filters.</p>
            )}
          </div>
        </div>
      )}
      {!list.length && !workspace.isAdmin && (
        <p>Ask your admin to add a shift.</p>
      )}
      {workspace.isAdmin && (
        <Dialog.Root
          open={showEditor}
          onOpenChange={(open) => {
            if (!open) closeEditor();
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="shade" />
            <Dialog.Content
              className="modal w-[min(530px,94vw)]!"
              onInteractOutside={(e) => e.preventDefault()}
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                setFocus("name");
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                trigger.current?.focus({ preventScroll: true });
              }}
            >
              <div className="line">
                <DialogHeading icon={Clock3}>
                  {editing ? "Edit shift" : "New shift"}
                </DialogHeading>
                <button
                  aria-label="Close"
                  className="plain"
                  disabled={busy}
                  onClick={closeEditor}
                >
                  <X />
                </button>
              </div>
              <div className="modal-body">
                <Dialog.Description className="wrap-anywhere">
                  {workspace.client.name} ·{" "}
                  {editing
                    ? shiftName(editing)
                    : "Use the shift code from the receiving system."}
                </Dialog.Description>
                <form
                  id={formId}
                  className="shift-form"
                  onSubmit={handleSubmit((v) => persist(editing, v))}
                  noValidate
                >
                  <label className="min-w-0 flex-auto">
                    Shift name
                    <input
                      placeholder="e.g. Day shift"
                      maxLength={60}
                      disabled={busy}
                      aria-invalid={!!errors.name}
                      {...register("name")}
                    />
                  </label>
                  <label className="min-w-0 flex-auto">
                    Shift code
                    <input
                      inputMode="numeric"
                      maxLength={15}
                      placeholder="From receiving system"
                      disabled={busy}
                      aria-invalid={!!errors.schedule_id}
                      {...register("schedule_id")}
                    />
                  </label>
                  <label className="flex-auto">
                    Shift start
                    <input
                      type="time"
                      disabled={busy}
                      aria-invalid={!!errors.starts}
                      {...register("starts")}
                    />
                  </label>
                  <label className="flex-auto">
                    Shift end
                    <input
                      type="time"
                      disabled={busy}
                      aria-invalid={!!errors.ends}
                      {...register("ends")}
                    />
                  </label>
                  {watch("ends") && watch("ends") < watch("starts") && (
                    <span className="w-full text-sm">
                      Ends the following day.
                    </span>
                  )}
                  {Object.keys(errors).length > 0 && (
                    <small
                      ref={revealDialogError}
                      role="alert"
                      className="w-full"
                    >
                      {Object.values(errors)[0].message}
                    </small>
                  )}
                  {error && (
                    <p role="alert" ref={revealDialogError}>
                      {error}
                    </p>
                  )}
                </form>
              </div>
              <div className="dialog-actions">
                <button type="button" disabled={busy} onClick={closeEditor}>
                  Cancel
                </button>
                <button form={formId} className="primary" disabled={busy}>
                  {editing ? "Update shift" : "Add shift"}
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {!showEditor && error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {confirmation}
    </section>
  );
}
const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function toggle(set, value) {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}
export function AssignShift({ workspace, range, busy, lock, onApplied }) {
  const list = workspace.roster.templates || [];
  const [open, show] = useState(false);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!busy) show(v);
      }}
    >
      <Dialog.Trigger asChild>
        <button className="primary" disabled={busy}>
          {list.length ? (
            <>
              <CalendarPlus /> Assign shift
            </>
          ) : (
            <>
              <MessageSquareText /> Assign remark
            </>
          )}
        </button>
      </Dialog.Trigger>
      {open && (
        <Assignment
          {...{ workspace, range, busy, lock, list }}
          done={(dates, n, limited, kind) => {
            show(false);
            onApplied(dates, n, limited, kind);
          }}
        />
      )}
    </Dialog.Root>
  );
}
const monthLabel = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  timeZone: "Asia/Manila",
});
function matchingDates(dates, showYear) {
  return dates
    .map((day, i) => {
      const number = Number(day.slice(-2));
      if (day.slice(0, 7) === dates[i - 1]?.slice(0, 7)) return ", " + number;
      const month = monthLabel.format(new Date(day));
      const year = showYear ? " " + day.slice(0, 4) + " ·" : "";
      return (i ? " / " : "") + month + year + " " + number;
    })
    .join("");
}

function countLabel(n, label) {
  return n + " " + label + (n === 1 ? "" : "s");
}

function assignmentTotals(plan) {
  if (plan.conflict) return "Overlap detected · Review before applying";
  return (
    plan.changes.shifts.length +
    " to apply · " +
    countLabel(plan.replacements, "replacement") +
    " · " +
    (plan.preview.length - plan.changes.shifts.length) +
    " skipped"
  );
}

function AssignmentSummary({ live, selected }) {
  const { dates, error, skipped } = live;
  const showYear = dates[0]?.slice(0, 4) !== dates.at(-1)?.slice(0, 4);
  const reasons =
    skipped &&
    [
      skipped.existing && countLabel(skipped.existing, "existing shift"),
      skipped.remarks && countLabel(skipped.remarks, "protected remark"),
      skipped.unchanged && skipped.unchanged + " unchanged",
    ].filter(Boolean);
  return (
    <div
      className="flex gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-sm text-slate-700"
      aria-live="polite"
      aria-atomic="true"
    >
      <CalendarDays
        className="mt-0.5 shrink-0 text-blue-700"
        size={18}
        aria-hidden="true"
      />
      <div className="grid min-w-0 gap-1">
        <strong className="text-blue-900">
          {countLabel(dates.length, "matching date")}
        </strong>
        {dates.length > 0 && (
          <span>{matchingDates(dates.slice(0, 7), showYear)}</span>
        )}
        {dates.length > 7 && (
          <details>
            <summary className="cursor-pointer font-medium text-blue-700">
              {countLabel(dates.length - 7, "more date")}
            </summary>
            <div tabIndex={0} className="mt-1 max-h-28 overflow-auto">
              {matchingDates(dates.slice(7), showYear)}
            </div>
          </details>
        )}
        {error ? (
          <span role={!dates.length || selected ? "alert" : undefined}>
            {error}
          </span>
        ) : (
          <>
            <span>
              {countLabel(live.changes.people.length, "employee")} ×{" "}
              {countLabel(dates.length, "date")} ={" "}
              {countLabel(live.preview.length, "possible assignment")}
            </span>
            {reasons.length > 0 && <span>Skipping {reasons.join(" · ")}</span>}
          </>
        )}
      </div>
    </div>
  );
}

function Assignment({ workspace, range, busy, lock, list, done }) {
  const { roster } = workspace;
  const optionsId = React.useId();
  const [remarks, setRemarks] = useState(!list.length);
  const [preset, setPreset] = useState("RD");
  const [custom, setCustom] = useState("");
  const remark = preset === "custom" ? custom.trim() : preset;
  function switchMode(next) {
    if (next === remarks) return;
    setRemarks(next);
    overwrite(false);
    include(false);
  }
  const [templateId, select] = useState(list[0]?.id),
    [people, choose] = useState(new Set()),
    [filter, search] = useState("");
  const [from, start] = useState(range.from),
    [to, end] = useState(range.to);
  const [days, week] = useState(new Set([0, 1, 2, 3, 4, 5, 6])),
    [replace, overwrite] = useState(false),
    [includeRestDays, include] = useState(false);
  const [plan, preview] = useState(null),
    [error, fail] = useState("");
  const template = list.find((t) => t.id === templateId);
  const byId = new Map(list.map((t) => [t.id, t]));
  function currentShift(old) {
    if (!old?.[2]) return "";
    const previous = byId.get(old[6]);
    if (previous && previous.starts === old[2] && previous.ends === old[3])
      return shiftLabel(previous);
    return shiftHours(old[2], old[3]);
  }
  const visible = roster.employees.filter(([id, name, , memberId]) =>
    [id, name, memberId]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const grid = useGrid(
    plan?.preview || [],
    [
      ["Employee", (r) => r.name + " · " + r.id],
      ["Date", (r) => r.day, "date"],
      [
        "Current",
        ({ old }) => [currentShift(old), old?.[5]].filter(Boolean).join(" · "),
      ],
      ["Action", (r) => r.action],
    ],
    { scope: !!plan },
  );
  const live = React.useMemo(
    () =>
      remarks
        ? planRemarks(roster, remark, people, { from, to }, [...days], replace)
        : planShifts(
            roster,
            template,
            people,
            { from, to },
            [...days],
            replace,
            includeRestDays,
          ),
    [
      roster,
      template,
      people,
      from,
      to,
      days,
      replace,
      includeRestDays,
      remarks,
      remark,
    ],
  );
  async function apply() {
    lock(true);
    fail("");
    try {
      await workspace.assign(plan);
      done(
        plan.display,
        plan.changes.shifts.length,
        plan.display.to !== to,
        remarks ? "remark" : "shift",
      );
    } catch (e) {
      fail(saveError(e));
    } finally {
      lock(false);
    }
  }
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="shade" />
      <Dialog.Content
        className="modal w-[min(680px,94vw)]!"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="line">
          <DialogHeading icon={remarks ? MessageSquareText : CalendarPlus}>
            {plan
              ? remarks
                ? "Review remarks"
                : "Review assignments"
              : remarks
                ? "Assign remark"
                : "Assign shift"}
          </DialogHeading>
          <Dialog.Close asChild>
            <button className="plain" aria-label="Close" disabled={busy}>
              <X />
            </button>
          </Dialog.Close>
        </div>
        <div className="modal-body" key={plan ? "preview" : "assignment"}>
          <Dialog.Description className="wrap-anywhere">
            {workspace.client.name} ·{" "}
            {remarks ? (
              plan ? (
                <>
                  Apply <strong>{remark}</strong> and keep shift hours and
                  codes.
                </>
              ) : (
                "Add a remark with or without a shift. Hours and shift codes stay the same."
              )
            ) : plan ? (
              shiftLabel(template)
            ) : (
              "Choose a shift, work dates and employees."
            )}
          </Dialog.Description>
          {!plan ? (
            <div className="grid gap-4">
              {list.length > 0 ? (
                <div
                  role="group"
                  aria-label="Assignment type"
                  className="assignment-kind"
                >
                  <button
                    type="button"
                    aria-pressed={!remarks}
                    onClick={() => switchMode(false)}
                  >
                    <CalendarPlus aria-hidden="true" />
                    Assign shift
                  </button>
                  <button
                    type="button"
                    aria-pressed={remarks}
                    onClick={() => switchMode(true)}
                  >
                    <MessageSquareText aria-hidden="true" />
                    Assign remark
                  </button>
                </div>
              ) : (
                <small>
                  {workspace.isAdmin
                    ? "Open Shifts to create your first reusable shift."
                    : "Ask an admin to add a shift in Shifts."}
                </small>
              )}
              {remarks ? (
                <>
                  <label>
                    Remark
                    <select
                      value={preset}
                      onChange={(e) => {
                        setPreset(e.target.value);
                        overwrite(false);
                      }}
                    >
                      <option value="RD">Rest day (RD)</option>
                      <option value="SH">Special holiday (SH)</option>
                      <option value="RH">Regular holiday (RH)</option>
                      <option value="LEAVE">Leave</option>
                      <option value="custom">Custom remark</option>
                    </select>
                  </label>
                  {preset === "custom" && (
                    <label>
                      Custom remark
                      <input
                        type="text"
                        required
                        value={custom}
                        onChange={(e) => setCustom(e.target.value)}
                        placeholder="Enter a remark"
                      />
                    </label>
                  )}
                </>
              ) : (
                <label>
                  Shift
                  <select
                    value={templateId}
                    onChange={(e) => select(e.target.value)}
                  >
                    {list.map((t) => (
                      <option key={t.id} value={t.id}>
                        {shiftLabel(t)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <DateField label="Start date" value={from} onChange={start} />
                <DateField
                  label="End date"
                  min={from}
                  value={to}
                  onChange={end}
                />
              </div>
              <div
                role="group"
                aria-label="Days of week"
                className="flex flex-wrap gap-1"
              >
                {labels.map((day, i) => (
                  <button
                    key={day}
                    className={days.has(i) ? "quiet" : "plain"}
                    aria-pressed={days.has(i)}
                    onClick={() => week(toggle(days, i))}
                  >
                    {day}
                  </button>
                ))}
                <button
                  className="plain link"
                  onClick={() => week(new Set([1, 2, 3, 4, 5]))}
                >
                  Weekdays
                </button>
              </div>
              <AssignmentSummary live={live} selected={people.size > 0} />
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex-1 basis-52">
                  Employees · {people.size} selected
                  <input
                    type="search"
                    placeholder="Find by name or ID"
                    value={filter}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      choose(new Set([...people, ...visible.map(([id]) => id)]))
                    }
                  >
                    {filter ? "Select matches" : "Select all"}
                  </button>
                  <button className="plain" onClick={() => choose(new Set())}>
                    Clear
                  </button>
                </div>
              </div>
              <div
                role="group"
                aria-label="Employees"
                className="max-h-44 overflow-auto rounded-lg bg-slate-50 p-2"
              >
                {visible.map(([id, name, , memberId]) => (
                  <label
                    className="flex cursor-pointer items-center gap-2 p-2 wrap-anywhere"
                    key={id}
                  >
                    <input
                      type="checkbox"
                      checked={people.has(id)}
                      onChange={() => choose(toggle(people, id))}
                    />
                    {name} · Bio {id}
                    {memberId && " · Member " + memberId}
                  </label>
                ))}
                {!visible.length && <p>No matching employees.</p>}
              </div>
              <div className="border-t border-[var(--line)] pt-4">
                <fieldset className="assignment-options">
                  <legend className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <SlidersHorizontal
                      size={16}
                      className="text-[var(--blue)]"
                      aria-hidden="true"
                    />
                    Assignment options
                  </legend>
                  <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)]">
                    <label>
                      <input
                        type="checkbox"
                        checked={replace}
                        aria-labelledby={optionsId + "-replace-label"}
                        aria-describedby={optionsId + "-replace"}
                        onChange={(e) => overwrite(e.target.checked)}
                      />
                      <span>
                        <span id={optionsId + "-replace-label"}>
                          {remarks
                            ? "Replace existing remarks"
                            : "Replace existing shifts"}
                        </span>
                        <small id={optionsId + "-replace"}>
                          {remarks
                            ? "Overwrite other remarks on the selected dates. Matching remarks stay unchanged."
                            : "Overwrite shifts already assigned on the selected dates."}
                        </small>
                      </span>
                    </label>
                    {!remarks && (
                      <label>
                        <input
                          type="checkbox"
                          checked={includeRestDays}
                          aria-labelledby={optionsId + "-rest-label"}
                          aria-describedby={optionsId + "-rest"}
                          onChange={(e) => include(e.target.checked)}
                        />
                        <span>
                          <span id={optionsId + "-rest-label"}>
                            Include rest days marked RD
                          </span>
                          <small id={optionsId + "-rest"}>
                            Keep the RD marker when assigning a shift. Skip
                            dates with other remarks.
                          </small>
                        </span>
                      </label>
                    )}
                  </div>
                </fieldset>
              </div>
            </div>
          ) : (
            <>
              <strong
                role="status"
                className={plan.conflict ? "text-amber-800!" : undefined}
              >
                {assignmentTotals(plan)}
              </strong>
              {grid.chips}
              {grid.active && (
                <p>
                  Applying {remarks ? "remarks" : "shifts"} includes all planned
                  changes.
                </p>
              )}
              <div className="sm:hidden">{grid.toolbar}</div>
              <div
                className={
                  "mg-table assignment-preview mt-4 max-h-[42dvh]! overflow-auto" +
                  (remarks ? " remark-preview" : "")
                }
                role="region"
                tabIndex={0}
                aria-label="Assignment preview"
              >
                <table>
                  {grid.header}
                  <tbody>
                    {grid.rows.map(
                      ({ id, day, name, old, action, changed }) => (
                        <tr key={id + day}>
                          <td>
                            {name}
                            <em>{id}</em>
                          </td>
                          <td>{day}</td>
                          <td>
                            <span className="sm:hidden">Current · </span>
                            {currentShift(old) || (remarks ? "No shift" : "—")}
                            {remarks ? (
                              <em>{old?.[5] || "No remark"}</em>
                            ) : (
                              old?.[5] && <em>{old[5]}</em>
                            )}
                          </td>
                          <td
                            className={
                              action === "Overlap" ? "text-red-700!" : ""
                            }
                          >
                            {action}
                            {remarks && <em>{changed ? remark : old?.[5]}</em>}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              {plan.display.to !== to && (
                <p>
                  All selected dates will be saved. The calendar will show the
                  first part of the range through {plan.display.to}.
                </p>
              )}
              {plan.conflict && (
                <p role="alert">
                  An overnight shift overlaps another shift. Adjust the hours or
                  dates before applying.
                </p>
              )}
            </>
          )}
          {error && (
            <p role="alert" ref={revealDialogError}>
              {error}
            </p>
          )}
        </div>
        <div className="dialog-actions">
          {plan ? (
            <>
              <button
                disabled={busy}
                onClick={() => {
                  fail("");
                  preview(null);
                }}
              >
                Back
              </button>
              <button
                className="primary"
                disabled={busy || plan.conflict || !plan.changes.shifts.length}
                onClick={apply}
              >
                {busy ? "Saving…" : remarks ? "Apply remarks" : "Apply shifts"}
              </button>
            </>
          ) : (
            <>
              <span
                className={
                  "mr-auto basis-full text-sm font-semibold sm:flex-1 " +
                  (live.conflict ? "text-amber-800" : "text-blue-900")
                }
                aria-live="polite"
              >
                {live.error
                  ? remarks && !remark
                    ? "Enter a remark"
                    : people.size
                      ? "Check the selected dates and employees"
                      : countLabel(live.dates.length, "matching date")
                  : assignmentTotals(live)}
              </span>
              <Dialog.Close asChild>
                <button type="button" disabled={busy}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                className="primary"
                onClick={() => preview(live)}
                disabled={!!live.error}
              >
                {remarks ? "Preview remarks" : "Preview assignments"}
              </button>
            </>
          )}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
