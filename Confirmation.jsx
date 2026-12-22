import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { TriangleAlert } from "lucide-react";

export function useConfirmation() {
  const [pending, setPending] = useState(null);
  function ask(options) {
    setPending({ returnFocus: document.activeElement, ...options });
  }
  const dialog = pending && (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-xs" />
        <Dialog.Content
          role="alertdialog"
          className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(92vw,430px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl bg-white p-6 shadow-xl sm:p-7"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            pending.returnFocus?.focus();
          }}
        >
          <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <TriangleAlert aria-hidden="true" className="size-6" />
          </div>
          <Dialog.Title>{pending.title}</Dialog.Title>
          <Dialog.Description className="wrap-anywhere">
            {pending.description}
          </Dialog.Description>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Dialog.Close asChild>
              <button type="button">{pending.cancel || "Cancel"}</button>
            </Dialog.Close>
            <button
              type="button"
              className={
                pending.destructive === false
                  ? "primary"
                  : "bg-red-700! border-red-700! text-white! hover:bg-red-800!"
              }
              onClick={() => {
                setPending(null);
                pending.onConfirm();
              }}
            >
              {pending.action}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
  return [ask, dialog];
}
