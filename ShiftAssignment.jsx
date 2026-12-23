import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CalendarDays, X } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  revealDialogError,
  DialogHeading,
  useConfirmation,
} from "./Confirmation.jsx";
import { shiftLabel } from "./shiftLabel.mjs";
import { shiftFields } from "./admin.mjs";

const schema = z
  .object({
    choice: z.string(),
    start: z.string(),
    end: z.string(),
    department: z.string().trim(),
    remark: z.string().trim(),
  })
  .refine(
    (v) => v.choice !== "custom" || (v.start && v.end && v.start !== v.end),
    {
      path: ["end"],
      message: "Enter different start and end times.",
    },
  );

export function ShiftAssignment({ row, roster, save, close, trigger }) {
  const formId = React.useId();
  const shifts = roster?.templates || [];
  const original = roster?.shifts.find(
    ([id, date]) => id === row.id && date === row.date,
  );
  const initial = shiftFields(row);
  const current = shifts.find(
    (t) =>
      t.id === original?.[6] &&
      t.starts === initial.start &&
      t.ends === initial.end,
  );
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { isSubmitting, isDirty, errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      ...initial,
      choice: current?.id || (row.scheduled ? "custom" : "none"),
    },
  });
  const [ask, confirmation] = useConfirmation();
  const choice = watch("choice"),
    shift = shifts.find((t) => t.id === choice);
  const start = shift?.starts ?? watch("start"),
    end = shift?.ends ?? watch("end");
  const remark = watch("remark");
  function cancel() {
    if (isSubmitting) return;
    if (!isDirty) return close();
    ask({
      title: "Discard shift changes?",
      description: "Your changes for " + row.date + " will be lost.",
      cancel: "Keep editing",
      action: "Discard changes",
      onConfirm: close,
    });
  }
  async function submit(v) {
    try {
      await save(
        {
          start: v.choice === "none" ? "" : start,
          end: v.choice === "none" ? "" : end,
          department: v.department,
          remark: v.remark,
          detach: !!current && v.choice === "custom",
        },
        shift,
      );
      close();
    } catch (e) {
      setError("root", { message: e.message });
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal"
          onInteractOutside={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (trigger?.isConnected && !trigger.disabled) trigger.focus();
            else
              document.querySelector(".mg-toolbar .mg-search input")?.focus();
          }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            e.currentTarget.querySelector("select")?.focus();
          }}
        >
          <div className="line">
            <DialogHeading icon={CalendarDays}>Shift assignment</DialogHeading>
            <button
              type="button"
              aria-label="Close"
              className="plain"
              disabled={isSubmitting}
              onClick={cancel}
            >
              <X />
            </button>
          </div>
          <div className="modal-body">
            <Dialog.Description className="my-4 rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
              <strong className="block wrap-anywhere text-base">
                {row.name}
              </strong>
              <span className="mt-1 flex flex-wrap items-center gap-2">
                <CalendarDays size={16} />
                {row.date} · {roster ? "Biometric No." : "Employee ID"} {row.id}
              </span>
            </Dialog.Description>
            <form id={formId} noValidate onSubmit={handleSubmit(submit)}>
              <fieldset
                disabled={isSubmitting}
                className="assignment-fields grid min-w-0"
              >
                <label className="grid min-w-0 gap-1">
                  Shift
                  <select
                    aria-label="Shift"
                    className="w-full min-w-0"
                    {...register("choice")}
                  >
                    <option value="none">No shift</option>
                    {shifts.map((t) => (
                      <option key={t.id} value={t.id}>
                        {shiftLabel(t)}
                      </option>
                    ))}
                    <option value="custom">Custom hours</option>
                  </select>
                </label>
                {choice !== "none" && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      {["start", "end"].map((key, i) => (
                        <label key={key} className="grid min-w-0 gap-1">
                          {i ? "End" : "Start"}
                          {shift ? (
                            <input
                              className="w-full min-w-0"
                              type="time"
                              key="fixed"
                              readOnly
                              value={i ? end : start}
                            />
                          ) : (
                            <input
                              className="w-full min-w-0"
                              type="time"
                              key="custom"
                              {...register(key)}
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    {start && end && end < start && (
                      <small>Ends the following day.</small>
                    )}
                    {errors.end && (
                      <small role="alert">{errors.end.message}</small>
                    )}
                  </>
                )}
                <label className="grid gap-1 min-w-0">
                  Department
                  <input
                    className="min-w-0 w-full"
                    {...register("department")}
                  />
                </label>
                <label className="grid gap-1 min-w-0">
                  Remark
                  <input className="min-w-0 w-full" {...register("remark")} />
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={remark.trim().toUpperCase() === "RD"}
                    disabled={
                      !!remark.trim() && remark.trim().toUpperCase() !== "RD"
                    }
                    onChange={(e) =>
                      setValue("remark", e.target.checked ? "RD" : "", {
                        shouldDirty: true,
                      })
                    }
                  />
                  Rest day (RD)
                </label>
                {remark.trim() && remark.trim().toUpperCase() !== "RD" && (
                  <small>Clear the remark to mark a rest day.</small>
                )}
                {errors.root && (
                  <p role="alert" ref={revealDialogError}>
                    {errors.root.message}
                  </p>
                )}
              </fieldset>
            </form>
            {confirmation}
          </div>
          <div className="dialog-actions">
            <button disabled={isSubmitting} type="button" onClick={cancel}>
              Cancel
            </button>
            <button
              form={formId}
              className="primary"
              disabled={isSubmitting || !isDirty}
            >
              {isSubmitting ? "Saving…" : "Save schedule"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
