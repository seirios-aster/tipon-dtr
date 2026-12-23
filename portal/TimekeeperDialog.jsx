import { revealDialogError, DialogHeading } from "../Confirmation.jsx";
import React, { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { Check, Plus, Search, UserRoundCog, X } from "lucide-react";
import { db } from "./connection.mjs";

export function TimekeeperDialog({ busy, add }) {
  const [open, show] = useState(false);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) show(next);
      }}
    >
      <Dialog.Trigger asChild>
        <button className="quiet" disabled={busy}>
          <Plus />
          Add timekeeper
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Picker busy={busy} add={add} close={() => show(false)} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Picker({ busy, add, close }) {
  const input = useRef(null);
  const [query, search] = useState("");
  const [selected, select] = useState(null);
  const [matches, setMatches] = useState(null);
  const [error, fail] = useState("");
  const term = query.trim().toLowerCase();
  const ready = term.length >= 2 && !selected;

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const { data, error } = await db
        .rpc("tipon_search_timekeepers", { p_search: term })
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error)
        fail("Couldn’t search accounts. Check your connection and try again.");
      else setMatches(data);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [ready, term]);

  function change(value) {
    if (selected || value.trim().toLowerCase() !== term) {
      setMatches(null);
      fail("");
      select(null);
    }
    search(value);
  }
  return (
    <Dialog.Content
      className="modal staff-add"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        input.current?.focus();
      }}
      onInteractOutside={(e) => e.preventDefault()}
    >
      <div className="line">
        <DialogHeading icon={UserRoundCog}>Add timekeeper</DialogHeading>
        <Dialog.Close asChild>
          <button className="plain" aria-label="Close" disabled={busy}>
            <X />
          </button>
        </Dialog.Close>
      </div>
      <div className="modal-body">
        <Dialog.Description>
          Choose a verified account. You can assign clients after adding the
          timekeeper.
        </Dialog.Description>
        <Command label="Timekeeper email" loop shouldFilter={false}>
          <div className="mb-2 text-sm font-semibold">Timekeeper email</div>
          <div className="relative">
            <Search className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500" />
            <Command.Input
              ref={input}
              className="mt-0! pl-10!"
              placeholder="Search by email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              value={query}
              onValueChange={change}
              disabled={busy}
            />
          </div>
          <Command.List className="mt-2 max-h-52 overflow-y-auto overscroll-contain">
            {ready &&
              matches?.map((account) => (
                <Command.Item
                  key={account.user_id}
                  value={account.email}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-3 text-sm font-medium wrap-anywhere data-[selected=true]:bg-blue-50 data-[selected=true]:text-blue-700"
                  onSelect={() => {
                    select(account);
                    search(account.email);
                    setMatches(null);
                  }}
                >
                  {account.email}
                </Command.Item>
              ))}
          </Command.List>
        </Command>
        {error ? (
          <p role="alert" ref={revealDialogError}>
            {error}
          </p>
        ) : (
          <div className="mt-2 text-sm text-slate-600" aria-live="polite">
            {selected ? (
              <span className="flex items-center gap-2 text-emerald-700">
                <Check />
                Account selected
              </span>
            ) : !ready ? (
              "Enter at least 2 characters."
            ) : !matches ? (
              "Searching verified accounts…"
            ) : !matches.length ? (
              "No matches. Check the email and make sure the account is verified and hasn’t already been added."
            ) : matches.length === 10 ? (
              "Showing the first 10 matches. Type more to narrow the list."
            ) : (
              "Select an email to continue."
            )}
          </div>
        )}
      </div>
      <div className="dialog-actions">
        <Dialog.Close asChild>
          <button disabled={busy}>Cancel</button>
        </Dialog.Close>
        <button
          className="primary"
          disabled={busy || !selected}
          onClick={async () => {
            const ok = await add(selected, (message) => {
              change("");
              fail(message);
              requestAnimationFrame(() => input.current?.focus());
            });
            if (ok) close();
          }}
        >
          {busy ? "Adding…" : "Add timekeeper"}
        </button>
      </div>
    </Dialog.Content>
  );
}
