import { revealDialogError, DialogHeading } from "../Confirmation.jsx";
import { useGrid } from "../Grid.jsx";
import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  History,
  PencilLine,
  Undo2,
  CircleCheck,
  TriangleAlert,
} from "lucide-react";
import { at } from "../comparison.mjs";
import { localDay, stamp } from "../hours.mjs";
import { missingKind, overlapsShift, pairError } from "./corrections.mjs";
import { saveError } from "./saveError.mjs";

const when = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
  timeStyle: "short",
});
const display = (m) => (m == null ? "—" : at(m));
const pair = (x, y) => display(x) + " / " + display(y);

function PunchComparison({ row, start, end, label = "Requested" }) {
  return (
    <div role="group" aria-label="Punch comparison" className="punch-compare">
      <div className="text-slate-600">
        <strong>Device</strong>
        <span>
          In · {row.recordedIn == null ? "Missing" : display(row.recordedIn)}
        </span>
        <span>
          Out · {row.recordedOut == null ? "Missing" : display(row.recordedOut)}
        </span>
      </div>
      <div className="bg-blue-50 text-blue-900">
        <strong>{label}</strong>
        <span>In · {display(start)}</span>
        <span>Out · {display(end)}</span>
      </div>
    </div>
  );
}

export function CorrectionHistory({ events }) {
  const grid = useGrid([...(events || [])].reverse(), [
    ["Biometric No.", (r) => r.employee_id],
    ["Work date", (r) => r.work_date, "date"],
    ["Type", (r) => r.kind],
    ["Staff", (r) => r.actor],
  ]);
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className="quiet">
          <History />
          Correction history
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal">
          <DialogHeading icon={History}>Correction history</DialogHeading>
          <div className="modal-body">
            <Dialog.Description>
              Times are in Philippine time. Archived entries belong to a
              previous import.
            </Dialog.Description>
            {grid.toolbar}
            {grid.chips}
            <ol className="divide-y divide-slate-200 wrap-anywhere">
              {grid.rows.map((e) => (
                <li key={e.revision} className="py-4">
                  <div className="font-semibold text-blue-900">
                    {e.kind}
                    {e.archived ? " · Archived" : ""}
                  </div>
                  <div>
                    Bio {e.employee_id} · {e.work_date}
                  </div>
                  <div className="my-2 rounded-lg bg-slate-50 p-2 tabular-nums">
                    {pair(e.before_in, e.before_out)} →{" "}
                    {pair(e.in_min, e.out_min)}
                  </div>
                  <div>{e.reason}</div>
                  <div className="mt-1 text-xs text-slate-600">
                    {e.actor} · {when.format(new Date(e.created_at))}
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button>Close</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const schema = z.object({
  kind: z.string(),
  reason: z
    .string()
    .trim()
    .min(1, "Enter a reason for the audit history.")
    .max(500),
  start: z.string().optional(),
  end: z.string().optional(),
  startDay: z.string().optional(),
  endDay: z.string().optional(),
});
function minutes(value, day) {
  if (!value) return null;
  const [h, m] = value.split(":").map(Number);
  return Number(day) * 1440 + h * 60 + m;
}
function CorrectionForm({ row, data, onApply, close, disabled, permissions }) {
  const formId = React.useId();
  const undo = row.correction;
  const [request, propose] = useState(!permissions.can_apply);
  const [error, fail] = useState("");
  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      kind: undo ? "Undo" : data.outage ? "Power outage" : missingKind(row),
      startDay: "0",
      endDay: String(Math.floor((row.a + row.span) / 1440)),
      reason: "",
    },
  });
  async function submit(v) {
    if (disabled || isSubmitting) return;
    const change = {
      operation: request ? "submit" : "apply",
      employee: row.id,
      date: row.date,
      kind: v.kind,
      reason: v.reason,
    };
    if (!undo) {
      const x = row.recordedIn ?? minutes(v.start, v.startDay);
      const y = row.recordedOut ?? minutes(v.end, v.endDay);
      const problem = pairError(row, x, y);
      if (problem) return fail(problem);
      if (overlapsShift(data, row, x, y))
        return fail("The times overlap another shift. Check both dates.");
      change.in_min = x;
      change.out_min = y;
    }
    fail("");
    try {
      await onApply(row, change);
      close();
    } catch (e) {
      fail(
        e.code === "PT422"
          ? "Check the original punches, dates and adjacent shifts before correcting this record."
          : saveError(e),
      );
    }
  }
  const action = undo
    ? "Undo correction"
    : request
      ? "Submit request"
      : "Apply correction";
  return (
    <>
      <DialogHeading icon={undo ? Undo2 : PencilLine} danger={undo}>
        {undo ? "Undo correction?" : "Correct attendance"}
      </DialogHeading>
      <div className="modal-body">
        <Dialog.Description className="wrap-anywhere">
          {row.name} · Bio {row.id} · {row.date}
        </Dialog.Description>
        <div className="rounded-xl bg-blue-50 p-3 text-sm tabular-nums">
          <div>Scheduled shift · {row.schedule}</div>
          <PunchComparison
            row={row}
            label={undo ? "Corrected" : request ? "Requested" : "Proposed"}
            start={
              undo
                ? row.rawStart
                : (row.recordedIn ?? minutes(watch("start"), watch("startDay")))
            }
            end={
              undo
                ? row.rawEnd
                : (row.recordedOut ?? minutes(watch("end"), watch("endDay")))
            }
          />
          {row.scans && (
            <div className="mt-1 wrap-anywhere text-xs text-slate-600">
              {row.scans}
            </div>
          )}
        </div>
        <form
          id={formId}
          className="mt-5 grid gap-5"
          onSubmit={handleSubmit(submit)}
          noValidate
        >
          {undo ? (
            <p>
              This returns the shift to hold and removes its hours and any OT
              decision. The history stays available.
            </p>
          ) : (
            <>
              <label>
                Correction type
                <select {...register("kind")}>
                  <option>{missingKind(row)}</option>
                  <option>Power outage</option>
                </select>
              </label>
              {[
                [row.recordedIn, "start", "Time in"],
                [row.recordedOut, "end", "Time out"],
              ].map(
                ([recorded, key, label]) =>
                  recorded == null && (
                    <div
                      key={key}
                      className="correction-times grid grid-cols-2 gap-4"
                    >
                      <label>
                        {label} date
                        <select {...register(key + "Day")}>
                          {(key === "start" ? [-1, 0, 1] : [0, 1, 2]).map(
                            (offset) => (
                              <option key={offset} value={offset}>
                                {localDay(stamp(row.date, offset * 1440))}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label>
                        {label}
                        <input required type="time" {...register(key)} />
                      </label>
                    </div>
                  ),
              )}
              <div className="text-sm text-slate-600">
                Use verified Philippine times. Regular hours count within the
                shift. OT needs separate approval.
              </div>
            </>
          )}
          {!undo && permissions.can_submit && permissions.can_apply && (
            <label>
              Action
              <select
                value={request ? "submit" : "apply"}
                onChange={(e) => propose(e.target.value === "submit")}
              >
                <option value="apply">Apply directly</option>
                <option value="submit">Request another reviewer</option>
              </select>
            </label>
          )}
          {request && (
            <div className="text-sm text-blue-800">
              Hours stay on hold until another reviewer approves.
            </div>
          )}
          <label>
            Reason
            <textarea
              className="rounded-lg border border-slate-300 p-3 font-sans font-normal"
              rows={2}
              required
              maxLength={500}
              aria-invalid={!!errors.reason}
              placeholder="How did you verify this change?"
              {...register("reason")}
            />
          </label>
          {(errors.reason || error) && (
            <div role="alert" ref={revealDialogError}>
              {errors.reason?.message || error}
            </div>
          )}
        </form>
      </div>
      <div className="dialog-actions">
        <Dialog.Close asChild>
          <button type="button" disabled={disabled || isSubmitting}>
            Cancel
          </button>
        </Dialog.Close>
        <button
          form={formId}
          className={undo ? "primary danger" : "primary"}
          type="submit"
          disabled={disabled || isSubmitting}
        >
          {isSubmitting ? "Saving…" : action}
        </button>
      </div>
    </>
  );
}

export function Correction(props) {
  const { row, disabled } = props;
  const [open, setOpen] = useState(false);
  if (!row.correction && !missingKind(row)) return null;
  if (props.pending)
    return <div className="mt-1 text-xs text-blue-800">Correction pending</div>;
  if (
    row.correction
      ? !props.permissions.can_apply
      : !props.permissions.can_apply && !props.permissions.can_submit
  )
    return null;
  const label = row.correction
    ? "Undo correction"
    : props.permissions.can_apply
      ? "Correct attendance"
      : "Request correction";
  return (
    <div className="mt-1">
      <Dialog.Root
        open={open}
        onOpenChange={(v) => {
          if (!disabled) setOpen(v);
        }}
      >
        <Dialog.Trigger asChild>
          <button
            className={row.correction ? "quiet danger-action" : "quiet"}
            disabled={disabled}
            aria-label={label + " for " + row.id + " on " + row.date}
          >
            {row.correction ? <Undo2 /> : <PencilLine />}
            {label}
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="shade" />
          <Dialog.Content
            className="modal"
            onPointerDownOutside={(e) => e.preventDefault()}
          >
            <CorrectionForm {...props} close={() => setOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function Decision({ q, row, operation, onApply, disabled }) {
  const formId = React.useId();
  const [open, toggle] = useState(false),
    [error, fail] = useState("");
  const reject = operation === "reject";
  const label = { approve: "Approve", reject: "Reject", withdraw: "Withdraw" }[
    operation
  ];
  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting },
  } = useForm();
  const busy = disabled || isSubmitting;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          toggle(v);
          fail("");
          reset();
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button
          disabled={disabled}
          className={operation === "approve" ? "primary" : "danger-action"}
          aria-label={label + " request for " + row.id + " on " + row.date}
        >
          {label}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal">
          <DialogHeading
            icon={operation === "approve" ? CircleCheck : TriangleAlert}
            danger={operation !== "approve"}
          >
            {label} correction?
          </DialogHeading>
          <div className="modal-body">
            <Dialog.Description className="wrap-anywhere">
              {row.name} · Bio {row.id} · {row.date} · {row.schedule}
            </Dialog.Description>
            <PunchComparison row={row} start={q.in_min} end={q.out_min} />
            <div className="wrap-anywhere text-sm">
              <strong>Reason</strong> · {q.reason}
            </div>
            <p>
              {operation === "approve"
                ? "The DTR will use these times immediately. Overtime still needs separate approval."
                : "This closes the request and leaves the shift on hold."}
            </p>
            <form
              id={formId}
              onSubmit={handleSubmit(async ({ reason }) => {
                if (reject && !reason?.trim())
                  return fail("Give the timekeeper a reason.");
                try {
                  await onApply(row, {
                    operation,
                    id: q.id,
                    reason: reason?.trim(),
                  });
                  toggle(false);
                } catch (e) {
                  fail(saveError(e));
                }
              })}
              noValidate
            >
              {reject && (
                <label>
                  Rejection reason
                  <textarea
                    required
                    maxLength={500}
                    className="rounded-lg border border-slate-300 p-3 font-sans"
                    {...register("reason")}
                  />
                </label>
              )}
              {error && (
                <p role="alert" ref={revealDialogError}>
                  {error}
                </p>
              )}
            </form>
          </div>
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button type="button" disabled={busy}>
                Cancel
              </button>
            </Dialog.Close>
            <button
              form={formId}
              className={operation === "approve" ? "primary" : "primary danger"}
              disabled={busy}
            >
              {label} request
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Requests({
  requests,
  data,
  permissions,
  onApply,
  disabled,
  events,
  go,
}) {
  const rows = new Map(data.rows.map((r) => [r.id + "@" + r.date, r]));
  const sorted = [...requests].sort(
    (a, b) =>
      Number(b.status === "Pending" && !b.archived) -
      Number(a.status === "Pending" && !a.archived),
  );
  const grid = useGrid(sorted, [
    [
      "Employee",
      (q) =>
        ((!q.archived && rows.get(q.employee_id + "@" + q.work_date)?.name) ||
          "Bio") +
        " · " +
        q.employee_id,
    ],
    ["Date", (q) => q.work_date, "date"],
    ["Status", (q) => (q.archived ? "Archived · " : "") + q.status],
    ["Type", (q) => q.kind],
  ]);
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Attendance corrections</h2>
        {permissions.can_audit && events?.length > 0 && (
          <CorrectionHistory events={events} />
        )}
      </div>
      <p>
        Pending requests do not count toward hours. Open DTR processing to
        select a missing punch.
      </p>
      <button className="quiet" onClick={go}>
        Open DTR processing
      </button>
      {!requests.length && <p>No requests to show for this cutoff.</p>}
      <div className="mt-5 divide-y divide-slate-200">
        {requests.length > 0 && grid.toolbar}
        {grid.chips}
        {grid.rows.map((q) => {
          const row =
            !q.archived && rows.get(q.employee_id + "@" + q.work_date);
          const pending = row && q.status === "Pending";
          return (
            <article
              className="flex flex-wrap items-center gap-4 py-4"
              key={q.id}
            >
              <div className="min-w-0 flex-auto basis-60 wrap-anywhere">
                <div className="flex flex-wrap items-center gap-3">
                  <strong>
                    {row?.name || "Bio " + q.employee_id} · {q.work_date}
                  </strong>
                  <span
                    className={
                      "rounded-md px-2 py-1 text-xs font-semibold " +
                      (pending
                        ? "bg-amber-50 text-amber-900"
                        : "bg-slate-100 text-slate-700")
                    }
                  >
                    {q.archived ? "Archived · " : ""}
                    {q.status}
                  </span>
                </div>
                <p>
                  {q.kind} · {q.mine ? "You" : q.requester} ·{" "}
                  {when.format(new Date(q.created_at))}
                </p>
                {row ? (
                  <>
                    <div>
                      Bio {row.id} · Shift {row.schedule}
                    </div>
                    <PunchComparison
                      row={row}
                      start={q.in_min}
                      end={q.out_min}
                    />
                    {row.scans && (
                      <div className="mb-2 text-sm text-slate-600">
                        Scans · {row.scans}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="my-2 font-semibold text-blue-800 tabular-nums">
                    Requested {pair(q.in_min, q.out_min)}
                  </div>
                )}
                <div>
                  <strong>Reason</strong> · {q.reason}
                </div>
                {q.decided_at && (
                  <p>
                    {q.reviewer && q.reviewer + " · "}
                    {when.format(new Date(q.decided_at))}
                    {q.rejection && " · " + q.rejection}
                  </p>
                )}
              </div>
              {pending &&
                (q.mine && permissions.can_track
                  ? ["withdraw"]
                  : !q.mine && permissions.can_review
                    ? ["reject", "approve"]
                    : []
                ).map((operation) => (
                  <Decision
                    key={operation}
                    {...{ q, row, operation, onApply, disabled }}
                  />
                ))}
            </article>
          );
        })}
      </div>
    </section>
  );
}
