import { revealDialogError, DialogHeading } from "../Confirmation.jsx";
import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { SlidersHorizontal } from "lucide-react";
import { useForm } from "react-hook-form";

const permissions = [
  [
    "can_submit",
    "Submit corrections",
    "Propose missing times or start an outage review.",
  ],
  [
    "can_track",
    "Track own requests",
    "See decisions and withdraw a pending request.",
  ],
  [
    "can_review",
    "Approve or reject",
    "Review other people’s requests for this client.",
  ],
  [
    "can_apply",
    "Apply and undo directly",
    "Change recorded hours without a second reviewer.",
  ],
  [
    "can_audit",
    "View full correction history",
    "Read all requests, reasons and staff identities for this client.",
  ],
];
export const adminPermissions = Object.fromEntries(
  permissions.map(([key]) => [key, true]),
);
export const permissionFields = Object.keys(adminPermissions).join(",");
export function Permissions({ assignment, client, busy, save }) {
  const formId = React.useId();
  const [open, setOpen] = useState(false);
  const [error, fail] = useState("");
  const current = Object.fromEntries(
    permissions.map(([key]) => [key, assignment[key]]),
  );
  const {
    register,
    handleSubmit,
    reset,
    formState: { isDirty, isSubmitting },
  } = useForm({ defaultValues: current });
  const disabled = busy || isSubmitting;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!disabled) {
          reset(current);
          fail("");
          setOpen(v);
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button
          disabled={disabled}
          aria-label={"Permissions for " + assignment.email}
        >
          <SlidersHorizontal />
          Permissions
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal">
          <DialogHeading icon={SlidersHorizontal}>
            Correction permissions
          </DialogHeading>
          <div className="modal-body">
            <Dialog.Description className="wrap-anywhere">
              {assignment.email} · {client.name}
            </Dialog.Description>
            <form
              id={formId}
              onSubmit={handleSubmit(async (values) => {
                if (await save(current, values)) setOpen(false);
                else
                  fail(
                    "Couldn’t save permissions. Refresh to check the latest assignment.",
                  );
              })}
            >
              <fieldset
                disabled={disabled}
                className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50"
              >
                {permissions.map(([key, title, hint]) => (
                  <label
                    key={key}
                    className="flex! cursor-pointer items-start gap-3! p-4"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 shrink-0"
                      aria-label={title}
                      {...register(key)}
                    />
                    <span>
                      {title}
                      <span className="mt-1 block font-normal text-slate-600">
                        {hint}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <p>
                Only admins manage staff, assignments and permissions. You can’t
                approve your own requests.
              </p>
              {error && (
                <p role="alert" ref={revealDialogError}>
                  {error}
                </p>
              )}
            </form>
          </div>
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button type="button" disabled={disabled}>
                Cancel
              </button>
            </Dialog.Close>
            <button
              form={formId}
              className="primary"
              disabled={!isDirty || disabled}
            >
              Save permissions
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
