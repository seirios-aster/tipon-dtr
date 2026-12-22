import { at, pairedMinutes } from "../comparison.mjs";
import { stamp } from "../hours.mjs";

export const missingKind = (row) =>
  ({
    "Missing in": "Missed time in",
    "Missing out": "Missed time out",
    "No pair": "Missed both",
  })[row.hold];

export function pairError(row, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return "Enter both times.";
  if (x < -1440 || y >= 4320 || y <= x || y - x >= 1440)
    return "Time out must follow time in by less than 24 hours. Check both dates.";
  if (y <= row.a || x >= row.a + row.span)
    return "The times must overlap the scheduled shift.";
  if (
    !missingKind(row) ||
    (row.recordedIn != null && row.recordedIn !== x) ||
    (row.recordedOut != null && row.recordedOut !== y)
  )
    return "Keep the recorded punch unchanged.";
}
export function overlapsShift(data, row, x, y) {
  const start = stamp(row.date, x),
    end = stamp(row.date, y);
  return [...data.rows, ...data.contextRows].some(
    (other) =>
      other.id === row.id &&
      other.date !== row.date &&
      other.scheduled &&
      stamp(
        other.date,
        Math.min(other.a, other.rawStart ?? other.recordedIn ?? other.a),
      ) < end &&
      stamp(
        other.date,
        Math.max(other.a + other.span, other.rawEnd ?? other.recordedOut ?? 0),
      ) > start,
  );
}

// Replay events in revision order against a fresh import, never against a
// corrected pair. Do not attach private reasons to report data.
export function applyCorrections(data, events, step) {
  if (!data || !events?.length) return data;
  const latest = new Map();
  for (const event of events) {
    if (event.archived) continue;
    const key = event.employee_id + "@" + event.work_date;
    if (event.kind === "Undo") latest.delete(key);
    else latest.set(key, event);
  }
  if (!latest.size) return data;
  const rows = data.rows.map((r) => {
    const key = r.id + "@" + r.date;
    const event = latest.get(key);
    if (!event) return r;
    latest.delete(key);
    const { in_min: x, out_min: y } = event;
    if (pairError(r, x, y))
      throw Error("Correction does not match the imported shift.");
    return {
      ...r,
      ...pairedMinutes(r, x, y, step),
      rawIn: at(x),
      rawOut: at(y),
      original: { rawIn: r.rawIn, rawOut: r.rawOut },
      correction: true,
      hold: "",
      note: [
        r.note.includes("Unassigned scan") && "Unassigned scan",
        y - x >= 960 && "16h+ elapsed",
      ]
        .filter(Boolean)
        .join(" · "),
    };
  });
  if (latest.size) throw Error("Unknown corrected shift.");
  return { ...data, rows };
}
