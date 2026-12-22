import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus, X, Pencil, Building2, UserRoundCog } from "lucide-react";
export function RecordDialog({
  kind = "Client name",
  add,
  busy,
  original,
  demo = false,
}) {
  const people = kind === "Timekeeper email";
  const [open, show] = useState(false);
  const title = original
    ? "Rename client"
    : people
      ? "Add timekeeper"
      : "Add client";
  const Icon = people ? UserRoundCog : Building2;
  const errorId = React.useId();
  const {
    register,
    setError,
    setFocus,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    defaultValues: { value: original || "" },
    resolver: zodResolver(
      z.object({
        value: people
          ? z.string().trim().email("Enter your work email.").toLowerCase()
          : z
              .string()
              .trim()
              .min(1, "Enter a client name.")
              .max(60, "Use up to 60 characters.")
              .transform((s) => s.replace(/\s+/g, " ")),
      }),
    ),
  });
  const saving = busy || isSubmitting;
  function change(next) {
    if (saving) return;
    reset({ value: original || "" });
    show(next);
  }
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        {original ? (
          <button
            type="button"
            className="plain link"
            disabled={busy}
            title={title}
            aria-label={title}
          >
            <Pencil />
          </button>
        ) : (
          <button className="quiet" disabled={busy}>
            <Plus />
            {title}
          </button>
        )}
      </Dialog.Trigger>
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
            <Dialog.Title className="flex items-center gap-3">
              <Icon />
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button className="plain" aria-label="Close" disabled={saving}>
                <X />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {people
              ? "Use an existing verified account. Assign clients separately after adding the timekeeper. No invitation is sent."
              : original
                ? demo
                  ? "Your settings will move to the new name for this session."
                  : "Employees, schedules and saved cutoffs will stay with this client."
                : "This client will have its own employees, shifts and cutoffs."}
          </Dialog.Description>
          <form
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
              {kind}
              <input
                autoComplete="off"
                readOnly={saving}
                type={people ? "email" : "text"}
                placeholder={
                  people ? "name@company.com" : "Enter the company name"
                }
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
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button type="button" disabled={saving}>
                  Cancel
                </button>
              </Dialog.Close>
              <button className="primary" disabled={saving}>
                {saving
                  ? "Saving…"
                  : original
                    ? "Save name"
                    : people
                      ? "Add timekeeper"
                      : "Create client"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
