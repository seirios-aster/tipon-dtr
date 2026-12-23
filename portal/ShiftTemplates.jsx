import { useGrid } from "../Grid.jsx";
import React, { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CalendarPlus, Clock3, Plus, X } from "lucide-react";
import { DialogHeading, useConfirmation } from "../Confirmation.jsx";
import { shiftName, shiftLabel, shiftHours } from "../shiftLabel.mjs";
import { planShifts } from "./assign.mjs";
import { saveError } from "./saveError.mjs";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time.");
const schema = z
  .object({
    name: z.string().trim().min(1, "Name this shift.").max(60),
    schedule_id: z
      .string()
      .trim()
      .regex(
        /^([1-9]\d{0,14})?$/,
        "Use a positive shift code of up to 15 digits.",
      )
      .transform((v) => v || null),
    starts: time,
    ends: time,
  })
  .refine((v) => v.starts !== v.ends, {
    path: ["ends"],
    message: "Start and end must differ.",
  });
const empty = { schedule_id: "", name: "", starts: "08:00", ends: "17:00" };
export function ScheduleTabs({ children, workspace, busy, lock }) {
  return (
    <Tabs.Root defaultValue="assignments">
      <Tabs.List className="workspace-nav mb-4 w-fit" aria-label="Schedules">
        <Tabs.Trigger value="assignments" disabled={busy}>
          Assignments
        </Tabs.Trigger>
        <Tabs.Trigger value="templates" disabled={busy}>
          Shifts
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
  const [editing, edit] = useState(null),
    [error, fail] = useState(""),
    [message, note] = useState("");
  const [ask, confirmation] = useConfirmation();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    watch,
    formState: { errors },
  } = useForm({ defaultValues: empty, resolver: zodResolver(schema) });
  const list = workspace.roster.templates || [];
  const shifts = useGrid(list, [
    ["Shift name", (r) => r.name],
    ["Shift code", (r) => r.schedule_id],
    ["Start", (r) => r.starts, "time"],
    ["End", (r) => r.ends, "time"],
  ]);
  function start(row) {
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
      <h2>
        <Clock3 /> Shifts
      </h2>
      <p>
        Shifts can share a name. Each shift code must be unique for{" "}
        {workspace.client.name}. Use the receiving system’s numeric codes for
        Excel exports. Edits leave assigned hours and processed cutoffs
        unchanged.
      </p>
      {list.length > 0 && shifts.toolbar}
      {shifts.chips}
      {shifts.rows.map((t) => (
        <div key={t.id} className="flex flex-wrap items-center gap-2 py-2">
          <div className="mr-auto min-w-0 wrap-anywhere">
            <strong className={t.schedule_id ? undefined : "text-amber-800"}>
              {shiftName(t)}
            </strong>
            <div className="text-sm text-slate-600">
              {shiftHours(t.starts, t.ends)}
            </div>
          </div>
          {workspace.isAdmin && (
            <>
              <button
                className="quiet"
                disabled={busy}
                aria-label={"Edit " + shiftName(t)}
                onClick={() => start(t)}
              >
                Edit
              </button>
              <button
                className="plain"
                disabled={busy}
                aria-label={"Remove " + shiftName(t)}
                onClick={() =>
                  ask({
                    title: "Remove " + shiftName(t) + "?",
                    description: "Only unassigned shifts can be removed.",
                    action: "Remove shift",
                    onConfirm: () => persist(t, null),
                  })
                }
              >
                Remove
              </button>
            </>
          )}
        </div>
      ))}
      {!list.length && !workspace.isAdmin && (
        <p>Ask your admin to add a shift.</p>
      )}
      {workspace.isAdmin && (
        <form
          className="shift-form"
          onSubmit={handleSubmit((v) => persist(editing, v))}
          noValidate
        >
          <h3>{editing ? "Edit shift" : "New shift"}</h3>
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
            <span className="w-full text-sm">Ends the following day.</span>
          )}
          {Object.keys(errors).length > 0 && (
            <small role="alert" className="w-full">
              {Object.values(errors)[0].message}
            </small>
          )}
          <div className="dialog-actions">
            {" "}
            <button className="primary" disabled={busy}>
              {!editing && <Plus />}
              {editing ? "Update shift" : "Add shift"}
            </button>
            {editing && (
              <button type="button" disabled={busy} onClick={() => start(null)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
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
export function AssignShift({ workspace, master, busy, lock, onApplied }) {
  const list = workspace.roster.templates || [];
  const [open, show] = useState(false);
  if (!list.length)
    return (
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span>
          {workspace.isAdmin
            ? "Open Shifts to create your first reusable shift."
            : "Ask an admin to add a shift in Shifts."}
        </span>
      </div>
    );
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!busy) show(v);
      }}
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Dialog.Trigger asChild>
          <button className="primary" disabled={busy}>
            <CalendarPlus /> Assign shift
          </button>
        </Dialog.Trigger>
      </div>
      {open && (
        <Assignment
          {...{ workspace, master, busy, lock, list }}
          done={(dates, n, limited) => {
            show(false);
            onApplied(dates, n, limited);
          }}
        />
      )}
    </Dialog.Root>
  );
}
function Assignment({ workspace, master, busy, lock, list, done }) {
  const { roster } = workspace;
  const [templateId, select] = useState(list[0].id),
    [people, choose] = useState(new Set()),
    [filter, search] = useState("");
  const [from, start] = useState(master.days[0]),
    [to, end] = useState(master.days.at(-1));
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
      ["Current", ({ old }) => currentShift(old) || old?.[5]],
      ["Action", (r) => r.action],
    ],
    { scope: !!plan },
  );
  function check() {
    const next = planShifts(
      roster,
      template,
      people,
      { from, to },
      [...days],
      replace,
      includeRestDays,
    );
    fail(next.error || "");
    if (!next.error) preview(next);
  }
  async function apply() {
    lock(true);
    fail("");
    try {
      await workspace.assign(plan);
      done(plan.display, plan.changes.shifts.length, plan.display.to !== to);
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
          <DialogHeading icon={CalendarPlus}>
            {plan ? "Review assignments" : "Assign shift"}
          </DialogHeading>
          <Dialog.Close asChild>
            <button className="plain" aria-label="Close" disabled={busy}>
              <X />
            </button>
          </Dialog.Close>
        </div>
        <Dialog.Description>
          {workspace.client.name} ·{" "}
          {plan
            ? shiftLabel(template)
            : "Choose a shift, work dates and employees."}
        </Dialog.Description>
        {!plan ? (
          <div className="grid gap-4">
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
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Start date
                <input
                  type="date"
                  value={from}
                  onChange={(e) => start(e.target.value)}
                />
              </label>
              <label>
                End date
                <input
                  type="date"
                  min={from}
                  value={to}
                  onChange={(e) => end(e.target.value)}
                />
              </label>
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
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex-1">
                Employees · {people.size} selected
                <input
                  type="search"
                  placeholder="Find by name or ID"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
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
            <div className="max-h-44 overflow-auto rounded-lg bg-slate-50 p-2">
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
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => overwrite(e.target.checked)}
              />{" "}
              Replace existing shifts
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeRestDays}
                onChange={(e) => include(e.target.checked)}
              />{" "}
              Include rest days marked RD
            </label>
            <span className="text-sm text-slate-600">
              Worked rest days keep the RD marker. Dates with other remarks are
              skipped.
            </span>
          </div>
        ) : (
          <>
            <strong role="status">
              {plan.changes.shifts.length} to apply · {plan.replacements}{" "}
              replacements · {plan.preview.length - plan.changes.shifts.length}{" "}
              skipped
            </strong>
            {grid.chips}
            {grid.active && (
              <p>Applying shifts includes all planned changes.</p>
            )}
            <div className="sm:hidden">{grid.toolbar}</div>
            <div
              className="mg-table assignment-preview mt-4 max-h-[42dvh]! overflow-auto"
              role="region"
              tabIndex={0}
              aria-label="Assignment preview"
            >
              <table>
                {grid.header}
                <tbody>
                  {grid.rows.map(({ id, day, name, old, action }) => (
                    <tr key={id + day}>
                      <td>
                        {name}
                        <em>{id}</em>
                      </td>
                      <td>{day}</td>
                      <td>
                        <span className="sm:hidden">Current · </span>
                        {currentShift(old) || "—"}
                        {old?.[5] && <em>{old[5]}</em>}
                      </td>
                      <td
                        className={action === "Overlap" ? "text-red-700!" : ""}
                      >
                        {action}
                      </td>
                    </tr>
                  ))}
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
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions flex flex-wrap gap-2">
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
                {busy ? "Saving…" : "Apply shifts"}
              </button>
            </>
          ) : (
            <button
              className="primary"
              onClick={check}
              disabled={!people.size || !days.size || !from || !to}
            >
              Preview assignments
            </button>
          )}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
