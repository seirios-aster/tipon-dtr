import React, { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CalendarRange, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Calendar, asDate } from "../DateField.jsx";
import { DialogHeading } from "../Confirmation.jsx";
import { localDay, stamp } from "../hours.mjs";
import { calendarLimit, rosterView } from "./roster.mjs";
import { calendarPage } from "./calendar.mjs";

const format = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "Asia/Manila",
});
function label(from, to) {
  return from === to
    ? format.format(asDate(from))
    : format.formatRange(asDate(from), asDate(to));
}

export function useAssignmentCalendar(roster, client) {
  const active = !!roster;
  const [today, setToday] = useState(() => localDay(Date.now()));
  const [selection, select] = useState(null);
  const [jump, setJump] = useState(0);
  useEffect(() => {
    if (!active) return;
    let timer;
    function refresh() {
      const now = Date.now();
      const day = localDay(now);
      setToday(day);
      clearTimeout(timer);
      timer = setTimeout(refresh, stamp(day, 1440) - now + 50);
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [active]);
  const size = Math.max(
    1,
    Math.min(7, Math.floor(calendarLimit / (roster?.employees.length || 1))),
  );
  const page = calendarPage(today, selection, size);
  const { from, to } = page;
  const view = useMemo(
    () => (roster ? rosterView(roster, client, { from, to }) : null),
    [roster, client, from, to],
  );
  if (!view) return null;
  function go(next) {
    select(next);
    setJump((n) => n + 1);
  }
  return { ...page, ...view, today, jump, go };
}

function CustomRange({ range, go }) {
  const [open, show] = useState(false);
  const [draft, setDraft] = useState();
  const from = draft && localDay(draft.from.getTime());
  const to = draft?.to && localDay(draft.to.getTime());
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (v) setDraft({ from: asDate(range.from), to: asDate(range.to) });
        show(v);
      }}
    >
      <Dialog.Trigger asChild>
        <button type="button">
          <CalendarRange aria-hidden="true" />
          Custom range
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal w-[min(395px,95vw)]!">
          <div className="line">
            <DialogHeading icon={CalendarRange}>Custom range</DialogHeading>
            <Dialog.Close asChild>
              <button type="button" className="plain" aria-label="Close">
                <X />
              </button>
            </Dialog.Close>
          </div>
          <div className="modal-body">
            <Dialog.Description>
              Choose a start and end date, or select one day.
            </Dialog.Description>
            <div
              className="rounded-xl bg-blue-50 px-3 py-2 mb-3 text-center font-semibold text-blue-800"
              aria-live="polite"
            >
              {from && label(from, to || from)}
            </div>
            <Calendar
              mode="range"
              required
              resetOnSelect
              defaultMonth={asDate(range.from)}
              selected={draft}
              onSelect={setDraft}
            />
          </div>
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button>Cancel</button>
            </Dialog.Close>
            <button
              className="primary"
              disabled={!from}
              onClick={() => {
                go({ range: { from, to: to || from }, custom: true });
                show(false);
              }}
            >
              Apply range
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CalendarNavigation({ view }) {
  const { previous, next, from, to, custom, range, go } = view;
  const unit =
    custom || from !== range.from || to !== range.to ? "dates" : "week";
  return (
    <div className="calendar-navigation flex flex-wrap items-center gap-2">
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          className="plain"
          aria-label={"Previous " + unit}
          disabled={!previous}
          onClick={() => go(previous)}
        >
          <ChevronLeft />
        </button>
        <div className="text-center" aria-live="polite" aria-atomic="true">
          <strong className="block">{label(from, to)}</strong>
          {custom && (from !== range.from || to !== range.to) && (
            <span className="block text-xs text-slate-600">
              Range · {label(range.from, range.to)}
            </span>
          )}
        </div>
        <button
          type="button"
          className="plain"
          aria-label={"Next " + unit}
          disabled={!next}
          onClick={() => go(next)}
        >
          <ChevronRight />
        </button>
      </div>
      <button type="button" className="quiet" onClick={() => go(null)}>
        Today
      </button>
      <CustomRange range={range} go={go} />
    </div>
  );
}
