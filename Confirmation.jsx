import React, { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Info, TriangleAlert } from "lucide-react";

export function DialogHeading({ icon: Icon = Info, danger = false, children }) {
  return (
    <Dialog.Title className="dialog-heading">
      <span className="dialog-icon" data-danger={danger} aria-hidden="true">
        <Icon />
      </span>
      <span>{children}</span>
    </Dialog.Title>
  );
}

// Footer actions can run while the end of a long form is out of view.
export function revealDialogError(element) {
  element?.scrollIntoView({ block: "nearest" });
}

export function ConfirmationDialog({
  title,
  description,
  cancel = "Cancel",
  action,
  destructive = true,
  icon = destructive ? TriangleAlert : Info,
  actionIcon: ActionIcon,
  role = "alertdialog",
  onCancel,
  onConfirm,
}) {
  const trigger = useRef(document.activeElement);
  const safeAction = useRef(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="shade confirmation-shade" />
        <Dialog.Content
          role={role}
          className="modal confirmation-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            safeAction.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (trigger.current?.isConnected) trigger.current.focus();
          }}
        >
          <DialogHeading icon={icon} danger={destructive}>
            {title}
          </DialogHeading>
          <div className="modal-body">
            <Dialog.Description>{description}</Dialog.Description>
          </div>
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button type="button" ref={safeAction}>
                {cancel}
              </button>
            </Dialog.Close>
            <button
              type="button"
              className={destructive ? "primary danger" : "primary"}
              onClick={onConfirm}
            >
              {ActionIcon && <ActionIcon aria-hidden="true" />}
              {action}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function useConfirmation() {
  const [pending, ask] = useState(null);
  const dialog = pending && (
    <ConfirmationDialog
      {...pending}
      onCancel={() => ask(null)}
      onConfirm={() => {
        ask(null);
        pending.onConfirm();
      }}
    />
  );
  return [ask, dialog];
}
