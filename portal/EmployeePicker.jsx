import React, { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { missingShiftCode } from "./uploads.mjs";

const normalize = (s) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function matches(value, query, keywords) {
  const fields = normalize(keywords.join(" "));
  return normalize(query)
    .trim()
    .split(/\s+/)
    .every((word) => fields.includes(word))
    ? 1
    : 0;
}
function summary(e) {
  const n = e.days.filter((d) => missingShiftCode(d.r)).length;
  return (
    e.count +
    (e.count === 1 ? " punch" : " punches") +
    " · " +
    n +
    (n === 1 ? " missing code" : " missing codes")
  );
}

export function EmployeePicker({
  employees,
  selected,
  people,
  disabled,
  onChange,
}) {
  const [open, toggle] = useState(false);
  return (
    <div className="min-w-0">
      <div className="mb-1 text-sm font-semibold">Employee</div>
      <Popover.Root open={open} onOpenChange={toggle}>
        <Popover.Trigger asChild>
          <button
            aria-label={"Employee · " + selected.name + " · " + selected.id}
            className="w-full min-w-0 justify-between! py-2 text-left"
            disabled={disabled}
          >
            <span className="min-w-0">
              <strong className="block truncate">
                {selected.name} · {selected.id}
              </strong>
              <span className="block text-xs text-slate-600">
                {summary(selected)}
              </span>
            </span>
            <ChevronsUpDown size={17} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            aria-label="Choose employee"
            align="start"
            sideOffset={6}
            collisionPadding={10}
            className="employee-options z-30 flex max-h-[var(--radix-popover-content-available-height)] w-[var(--radix-popover-trigger-width)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <Command
              label="Find employee"
              loop
              filter={matches}
              className="flex min-h-0 flex-col"
            >
              <div className="relative p-2">
                <Search
                  className="absolute top-5 left-5 text-slate-500"
                  size={17}
                />
                <Command.Input
                  placeholder="Name, biometric or member ID"
                  autoComplete="off"
                  className="w-full min-w-0 pl-9!"
                />
              </div>
              <Command.List className="max-h-64 overflow-y-auto overscroll-contain px-2 pb-2">
                <Command.Empty className="p-3 text-sm text-slate-600">
                  No matching employees.
                </Command.Empty>
                {employees.map((e) => {
                  const member = people.get(e.id)?.memberId || "";
                  return (
                    <Command.Item
                      key={e.id}
                      value={e.id}
                      keywords={[e.name, e.id, member]}
                      onSelect={() => {
                        onChange(e.id);
                        toggle(false);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg p-3 text-sm text-slate-900 data-[selected=true]:bg-blue-50"
                    >
                      <span className="min-w-0 wrap-anywhere">
                        <strong>{e.name}</strong>
                        <span className="block text-xs text-slate-600">
                          Bio {e.id}
                          {member && " · Member " + member}
                        </span>
                        <span className="block text-xs text-slate-600">
                          {summary(e)}
                        </span>
                      </span>
                      {selected.id === e.id && (
                        <Check
                          size={18}
                          className="text-blue-700"
                          aria-label="Current employee"
                        />
                      )}
                    </Command.Item>
                  );
                })}
              </Command.List>
            </Command>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
