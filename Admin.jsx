import { FormDate } from "./DateField.jsx";
import {
  revealDialogError,
  DialogHeading,
  useConfirmation,
} from "./Confirmation.jsx";
import { validDailyRate } from "./pay.mjs";
import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import * as Dialog from "@radix-ui/react-dialog";
import { CalendarDays, UserPlus, UserRoundPen, IdCard, X } from "lucide-react";
import { employeeFields, saveEmployee } from "./admin.mjs";
import { localDay } from "./hours.mjs";

const profile = z.object({
  id: z.string().trim().min(1, "Enter an employee ID."),
  memberId: z.string().trim(),
  name: z.string().trim().min(1, "Enter the employee’s name."),
  position: z.string(),
  check: z.string(),
  rate: z
    .string()
    .trim()
    .refine(
      (v) => !v || (/^\d+(\.\d+)?$/.test(v) && Number.isFinite(Number(v))),
      "Enter a nonnegative rate or leave blank.",
    ),
  schedule: z.array(
    z.object({
      date: z.string(),
      start: z.string(),
      end: z.string(),
      department: z.string(),
      remark: z.string(),
    }),
  ),
});

function EmployeeEditor({
  canPay = true,
  staff = false,
  master,
  client,
  id,
  range,
  save,
  close,
}) {
  const formId = React.useId();
  const [error, fail] = useState("");
  const single = !master && !range?.from;
  const today = localDay(Date.now());
  const [initial] = useState(() =>
    employeeFields(master, id, single ? { from: today, to: today } : range),
  );
  const pageSize = 15;
  const [start, setStart] = useState(0);
  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm({ resolver: zodResolver(profile), defaultValues: initial });
  const [saving, setSaving] = useState(false);
  const pending = saving || isSubmitting;
  const dailyRate = watch("rate").trim();
  async function submit(values) {
    if (saving) return;
    try {
      if (single && !values.schedule[0]?.date)
        throw Error("Choose a shift date.");
      if (staff && (!id || initial.memberId) && !values.memberId)
        throw Error("Enter the Member ID.");
      const updated = saveEmployee(master, client, id, values);
      async function persist() {
        setSaving(true);
        try {
          fail("");
          await save(updated, values.id);
          close();
        } catch (e) {
          fail(e.message);
        } finally {
          setSaving(false);
        }
      }
      if (initial.memberId && values.memberId !== initial.memberId)
        return ask({
          title: "Change Member ID?",
          description: (
            <>
              Biometric No. <strong>{id}</strong> will switch from Member ID{" "}
              <strong>{initial.memberId}</strong> to{" "}
              <strong>{values.memberId}</strong>. Saved reports keep their
              original IDs.
            </>
          ),
          destructive: false,
          icon: IdCard,
          action: "Change Member ID",
          onConfirm: persist,
        });
      await persist();
    } catch (e) {
      fail(e.message);
    }
  }
  const [ask, confirmation] = useConfirmation();
  function cancel() {
    if (pending) return;
    if (!isDirty) return close();
    ask({
      title: "Discard employee changes?",
      description:
        "Your edits to this employee and their schedule will be lost.",
      cancel: "Keep editing",
      action: "Discard changes",
      onConfirm: close,
    });
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) cancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal employee-editor"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="line">
            <DialogHeading icon={id ? UserRoundPen : UserPlus}>
              {id ? "Edit employee" : "Add employee"}
            </DialogHeading>
            <button
              type="button"
              className="plain"
              onClick={cancel}
              disabled={pending}
              aria-label="Close"
            >
              <X />
            </button>
          </div>
          <div className="modal-body">
            <Dialog.Description>
              {client} ·{" "}
              {staff
                ? "Use the Biometric No. from the device and Member ID from the masterlist. Keep leading zeros."
                : "Use the employee ID from the biometric logs, including leading zeros."}
            </Dialog.Description>
            <form
              id={formId}
              autoComplete="off"
              onSubmit={handleSubmit(submit)}
              onChange={() => fail("")}
            >
              <fieldset className="m-0 min-w-0 border-0 p-0" disabled={pending}>
                <div className="profile-fields">
                  <label>
                    {staff ? "Biometric No." : "Employee ID"}
                    <input readOnly={!!id} {...register("id")} />
                    {errors.id && (
                      <small role="alert">{errors.id.message}</small>
                    )}
                  </label>
                  {staff && (
                    <label>
                      Member ID
                      <input
                        readOnly={!!initial.memberId && !canPay}
                        {...register("memberId")}
                      />
                    </label>
                  )}
                  <label>
                    {staff ? "Member Name" : "Name"}
                    <input {...register("name")} />
                    {errors.name && (
                      <small role="alert">{errors.name.message}</small>
                    )}
                  </label>
                  <label>
                    Position
                    <input {...register("position")} />
                  </label>
                  {canPay && (
                    <>
                      <label>
                        Daily rate (PHP)
                        <input inputMode="decimal" {...register("rate")} />
                        {dailyRate &&
                          !validDailyRate(dailyRate) &&
                          !errors.rate && (
                            <small role="status">
                              Estimates need a positive rate with up to two
                              decimals.
                            </small>
                          )}
                        {errors.rate && (
                          <small role="alert">{errors.rate.message}</small>
                        )}
                      </label>
                      <label>
                        Rate check
                        <input
                          placeholder="Optional note"
                          {...register("check")}
                        />
                      </label>
                    </>
                  )}
                </div>
                <h3>
                  <CalendarDays /> Daily schedule
                </h3>
                <p>
                  Leave both times empty for no shift. An earlier end time means
                  the next day. Enter RD in Remark for a rest day.
                </p>
                {single && (
                  <FormDate
                    control={control}
                    name="schedule.0.date"
                    label="Work date"
                    required
                    className="mb-4"
                  />
                )}
                {initial.schedule.length > pageSize && (
                  <div className="line mb-3">
                    <button
                      type="button"
                      disabled={start === 0}
                      onClick={() => setStart(start - pageSize)}
                    >
                      Earlier dates
                    </button>
                    <span aria-live="polite">
                      {start + 1}–
                      {Math.min(start + pageSize, initial.schedule.length)} of{" "}
                      {initial.schedule.length}
                    </span>
                    <button
                      type="button"
                      disabled={start + pageSize >= initial.schedule.length}
                      onClick={() => setStart(start + pageSize)}
                    >
                      Later dates
                    </button>
                  </div>
                )}
                <div className="shift-days">
                  {initial.schedule
                    .slice(start, start + pageSize)
                    .map((s, i) => (
                      <fieldset key={s.date}>
                        <legend>{single ? "Shift" : s.date}</legend>
                        {["start", "end", "department", "remark"].map(
                          (key, j) => (
                            <label key={key}>
                              {["Start", "End", "Department", "Remark"][j]}
                              <input
                                type={j < 2 ? "time" : "text"}
                                {...register(
                                  "schedule." + (start + i) + "." + key,
                                )}
                              />
                            </label>
                          ),
                        )}
                      </fieldset>
                    ))}
                </div>
                {error && (
                  <p role="alert" ref={revealDialogError}>
                    {error}
                  </p>
                )}
              </fieldset>
            </form>
            {confirmation}
          </div>
          <div className="dialog-actions">
            <button disabled={pending} type="button" onClick={cancel}>
              Cancel
            </button>
            <button form={formId} disabled={pending} className="primary">
              {pending ? "Saving…" : "Save employee"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export { EmployeeEditor };
