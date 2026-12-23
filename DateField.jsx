import React, { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CalendarDays } from "lucide-react";
import { DayPicker } from "react-day-picker";
import { useController } from "react-hook-form";
import { localDay, stamp } from "./hours.mjs";

// The picker and the roster both use Manila civil dates, even on a remote laptop.
export function asDate(day) {
  // Native date fields can contain a five-digit year while typing.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const time = stamp(day);
  return Number.isFinite(time) && localDay(time) === day
    ? new Date(time)
    : undefined;
}
export function Calendar({ today = localDay(Date.now()), ...props }) {
  return (
    <DayPicker
      timeZone="Asia/Manila"
      today={asDate(today)}
      weekStartsOn={1}
      showOutsideDays
      captionLayout="dropdown"
      navLayout="around"
      startMonth={asDate("1900-01-01")}
      endMonth={asDate("2100-12-01")}
      className="tipon-calendar"
      {...props}
    />
  );
}

export function FormDate({ control, name, rules, ...props }) {
  const { field } = useController({ control, name, rules });
  return <DateField {...field} {...props} />;
}

export function DateField({
  label,
  value = "",
  onChange,
  min,
  readOnly,
  disabled,
  className = "",
  ...props
}) {
  const id = React.useId();
  const [open, show] = useState(false);
  const today = localDay(Date.now());
  const editable = !disabled && !readOnly;
  const selected = asDate(value);
  const earliest = asDate(min);
  function pick(date) {
    onChange(localDay(date.getTime()));
    show(false);
  }
  function launch(event) {
    if (!editable || event.currentTarget.matches(":disabled")) return;
    event.preventDefault();
    show(true);
  }
  return (
    <div className={"date-field grid min-w-0 gap-[7px] " + className}>
      <label htmlFor={id}>{label}</label>
      <div className="relative min-w-0">
        <input
          {...props}
          id={id}
          type="date"
          value={value}
          min={min || undefined}
          readOnly={readOnly}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onClick={launch}
          onKeyDown={(e) => {
            if (e.key === " " || (e.altKey && e.key === "ArrowDown")) launch(e);
          }}
        />
        {editable && (
          <Popover.Root modal open={open} onOpenChange={show}>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="plain date-trigger"
                aria-label={"Choose date for " + label}
              >
                <CalendarDays aria-hidden="true" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                aria-label={label + " calendar"}
                align="end"
                collisionPadding={8}
                sideOffset={6}
                className="date-popover rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
                onOpenAutoFocus={(event) => {
                  const day = event.currentTarget.querySelector(
                    '.rdp-day_button[tabindex="0"]',
                  );
                  if (day) {
                    event.preventDefault();
                    day.focus({ preventScroll: true });
                  }
                }}
              >
                <Calendar
                  mode="single"
                  required
                  today={today}
                  selected={selected}
                  defaultMonth={
                    earliest && (!selected || selected < earliest)
                      ? earliest
                      : (selected ?? asDate(today))
                  }
                  disabled={earliest ? { before: earliest } : undefined}
                  onSelect={pick}
                />
                <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2">
                  <Popover.Close asChild>
                    <button type="button" className="plain">
                      Cancel
                    </button>
                  </Popover.Close>
                  <button
                    type="button"
                    className="quiet"
                    disabled={!!earliest && today < min}
                    onClick={() => pick(asDate(today))}
                  >
                    Today
                  </button>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
      </div>
    </div>
  );
}
