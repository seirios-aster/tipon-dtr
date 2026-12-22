export const cutoffOptions = [
  "Full file",
  "Weekly",
  "Biweekly",
  "Semi-monthly",
  "Custom",
];

const dayMs = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
function dayNumber(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return NaN;
  const ms = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(ms) && iso(ms) === date ? ms / dayMs : NaN;
}

// Treat the supplied calendar dates as whole days, independent of browser timezone.
export function periodFor(cutoff, anchor, date) {
  const empty = { from: "", to: "" };
  const day = dayNumber(date);
  if (!Number.isFinite(day)) return empty;
  if (cutoff === "Semi-monthly") {
    const month = date.slice(0, 8);
    if (+date.slice(8) <= 15) return { from: month + "01", to: month + "15" };
    const end = new Date(day * dayMs);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    return { from: month + "16", to: iso(end.getTime()) };
  }
  const length = cutoff === "Weekly" ? 7 : cutoff === "Biweekly" ? 14 : 0;
  const base = dayNumber(anchor);
  if (!length || !Number.isFinite(base)) return empty;
  const start = base + Math.floor((day - base) / length) * length;
  return { from: iso(start * dayMs), to: iso((start + length - 1) * dayMs) };
}

// A full-file import has no known bounds until the file is read.
// All other selections must identify a specific period before import.
export function importRange({ cutoff, anchor, through }) {
  if (cutoff === "Full file") return { from: "", to: "" };
  if (!Number.isFinite(dayNumber(anchor)) || anchor.startsWith("0000"))
    return null;
  if (cutoff === "Custom") {
    return Number.isFinite(dayNumber(through)) && through >= anchor
      ? { from: anchor, to: through }
      : null;
  }
  const range = periodFor(cutoff, anchor, anchor);
  return Number.isFinite(dayNumber(range.to)) ? range : null;
}
