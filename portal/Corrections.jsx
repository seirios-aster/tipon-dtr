import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { History, PencilLine, Undo2 } from "lucide-react";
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

export function CorrectionHistory({ events }) {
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
          <Dialog.Title>Correction history</Dialog.Title>
          <Dialog.Description>
            Newest first · Philippine time. Archived entries belong to a
            previous import.
          </Dialog.Description>
          <ol className="divide-y divide-slate-200 wrap-anywhere">
            {[...events].reverse().map((e) => (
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
          <Dialog.Close asChild>
            <button className="w-full">Close</button>
          </Dialog.Close>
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
function CorrectionForm({ row, data, onApply, close, disabled }) {
  const undo = row.correction;
  const [error, fail] = useState("");
  const {
    register,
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
  const action = undo ? "Undo correction" : "Apply correction";
  return (
    <>
      <Dialog.Title>
        {undo ? "Undo correction?" : "Correct attendance"}
      </Dialog.Title>
      <Dialog.Description className="wrap-anywhere">
        {row.name} · Bio {row.id} · {row.date}
      </Dialog.Description>
      <div className="rounded-xl bg-blue-50 p-3 text-sm tabular-nums">
        <div>Scheduled shift · {row.schedule}</div>
        <div>Device in / out · {pair(row.recordedIn, row.recordedOut)}</div>
        {undo && (
          <div>
            Corrected · {row.rawIn} / {row.rawOut}
          </div>
        )}
        {row.scans && (
          <div className="mt-1 wrap-anywhere text-xs text-slate-600">
            {row.scans}
          </div>
        )}
      </div>
      <form
        className="mt-4 grid gap-4"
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
                  <div key={key} className="grid grid-cols-2 gap-2">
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
        <label>
          Reason
          <textarea
            className="rounded-lg border border-slate-300 p-3 font-sans font-normal"
            rows={2}
            required
            maxLength={500}
            placeholder="How did you verify this change?"
            {...register("reason")}
          />
        </label>
        {(errors.reason || error) && (
          <div role="alert">{errors.reason?.message || error}</div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Dialog.Close asChild>
            <button type="button" disabled={disabled || isSubmitting}>
              Cancel
            </button>
          </Dialog.Close>
          <button
            className="primary"
            type="submit"
            disabled={disabled || isSubmitting}
          >
            {isSubmitting ? "Saving…" : action}
          </button>
        </div>
      </form>
    </>
  );
}

export function Correction(props) {
  const { row, disabled } = props;
  const [open, setOpen] = useState(false);
  if (!row.correction && !missingKind(row)) return null;
  const label = row.correction ? "Undo correction" : "Correct attendance";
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
            className="quiet"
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
