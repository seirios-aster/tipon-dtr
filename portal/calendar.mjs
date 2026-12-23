import { localDay, stamp, weekday } from "../hours.mjs";

export const moveDay = (day, count) => localDay(stamp(day, count * 1440));

export function weekOf(day) {
  const from = moveDay(day, -((weekday(day) + 6) % 7));
  return { from, to: moveDay(from, 6) };
}

// Custom ranges are inclusive. Page through them without adding out-of-range dates.
export function calendarPage(today, selection, size = 7) {
  const range = selection?.range ?? weekOf(today);
  // Large teams can fit fewer than seven columns within the roster limit.
  const offset = selection
    ? 0
    : Math.floor(((weekday(today) + 6) % 7) / size) * size;
  const from = selection?.start ?? moveDay(range.from, offset);
  const last = moveDay(from, size - 1);
  const to = last < range.to ? last : range.to;
  const custom = !!selection?.custom;
  function step(direction) {
    const start = moveDay(from, size * direction);
    if (start >= range.from && start <= range.to)
      return { range, start, custom };
    if (custom) return null;
    const next = weekOf(moveDay(range.from, direction * 7));
    const offset = direction < 0 ? Math.floor(6 / size) * size : 0;
    return { range: next, start: moveDay(next.from, offset) };
  }
  return { range, from, to, custom, previous: step(-1), next: step(1) };
}
