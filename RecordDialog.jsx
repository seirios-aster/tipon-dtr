import { DialogHeading } from "./Confirmation.jsx";
import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus, X, Pencil, Settings2, Building2 } from "lucide-react";
export function RecordDialog({ add, busy, original, demo = false, children }) {
  const [open, show] = useState(false);
  const title = original
    ? demo
      ? "Rename client"
      : "Client settings"
    : "Add client";
  const Icon = original && !demo ? Settings2 : Building2;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) show(next);
      }}
    >
      <Dialog.Trigger asChild>
        {original ? (
          <button
            type="button"
            className="plain link client-action"
            disabled={busy}
            title={title}
            aria-label={
              demo
                ? `Rename client ${original}`
                : `Client settings for ${original}`
            }
          >
            {demo ? <Pencil /> : <Settings2 />}
          </button>
        ) : (
          <button className="quiet" disabled={busy}>
            <Plus />
            {title}
          </button>
        )}
      </Dialog.Trigger>
      {open && (
        <RecordContent {...{ add, busy, original, demo, title, Icon, show }}>
          {children}
        </RecordContent>
      )}
    </Dialog.Root>
  );
}

function RecordContent({
  add,
  busy,
  original,
  demo,
  title,
  Icon,
  show,
  children,
}) {
  const formId = React.useId();
  const errorId = React.useId();
  const {
    register,
    setError,
    setFocus,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    defaultValues: { value: original || "" },
    resolver: zodResolver(
      z.object({
        value: z
          .string()
          .trim()
          .min(1, "Enter a client name.")
          .max(60, "Use up to 60 characters.")
          .transform((s) => s.replace(/\s+/g, " ")),
      }),
    ),
  });
  const saving = busy || isSubmitting;
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="shade" />
      <Dialog.Content
        className="modal staff-add"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          setFocus("value");
        }}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="line">
          <DialogHeading icon={Icon}>{title}</DialogHeading>
          <Dialog.Close asChild>
            <button className="plain" aria-label="Close" disabled={saving}>
              <X />
            </button>
          </Dialog.Close>
        </div>
        <div className="modal-body">
          <Dialog.Description>
            {original
              ? demo
                ? "Your settings will move to the new name for this session."
                : "Employees, schedules and saved cutoffs will stay with this client."
              : "This client will have its own employees, shifts and cutoffs."}
          </Dialog.Description>
          <form
            id={formId}
            noValidate
            onSubmit={handleSubmit(async ({ value }) => {
              if (original === value) {
                show(false);
                return;
              }
              const ok = await add(value, (message) =>
                setError("value", { message }, { shouldFocus: true }),
              );
              if (ok) show(false);
            })}
          >
            <label>
              Client name
              <input
                autoComplete="off"
                readOnly={saving}
                type="text"
                placeholder="Enter the company name"
                aria-invalid={!!errors.value}
                aria-describedby={errors.value ? errorId : undefined}
                {...register("value")}
              />
            </label>
            {errors.value && (
              <small className="block mt-2" id={errorId} role="alert">
                {errors.value.message}
              </small>
            )}
          </form>
          {children}
        </div>
        <div className="dialog-actions">
          <Dialog.Close asChild>
            <button type="button" disabled={saving}>
              Cancel
            </button>
          </Dialog.Close>
          <button
            form={formId}
            className="primary"
            disabled={saving || (!!original && !isDirty)}
          >
            {saving ? "Saving…" : original ? "Save name" : "Create client"}
          </button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
