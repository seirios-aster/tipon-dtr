const minute = 60000;
export const stamp = (date, m = 0) =>
  Date.parse(date + "T00:00:00+08:00") + m * minute;
export const localDay = (t) =>
  new Date(t + 28800000).toISOString().slice(0, 10);
export const weekday = (d) => new Date(d).getUTCDay();
export const sampleWeek = [
  null,
  ...Array.from({ length: 5 }, () => ({ start: 480, end: 1020, unpaid: 60 })),
  null,
];
export const offWeek = Array(7).fill(null);
export function weekAt(data, date) {
  return data.plans.find((p) => p.from <= date)?.week ?? offWeek;
}
export function planned(data, date) {
  return weekAt(data, date)[weekday(date)] ?? null;
}
export function validWeek(week) {
  return (
    Array.isArray(week) &&
    week.length === 7 &&
    week.every((s, i) => {
      if (s === null) return true;
      if (!s || ![s.start, s.end, s.unpaid].every(Number.isInteger))
        return false;
      const next = week[(i + 1) % 7];
      return (
        s.start >= 0 &&
        s.start < 1440 &&
        s.end > s.start &&
        s.end - s.start < 1440 &&
        s.unpaid >= 0 &&
        s.unpaid < s.end - s.start &&
        (!next || s.end <= 1440 + next.start)
      );
    })
  );
}
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
export const target = (s) => (s ? s.end - s.start - s.unpaid : 0);
export function stats(r, now) {
  if (!r)
    return {
      mins: 0,
      worked: 0,
      regular: 0,
      eligible: 0,
      approved: 0,
      payable: 0,
      status: "Not timed in",
    };
  const { start, plan } = r,
    end = r.end ?? now;
  const base = stamp(localDay(start));
  const a = base + (plan?.start ?? 0) * minute,
    b = base + (plan?.end ?? 0) * minute;
  const span = Math.max(0, end - start),
    inside = overlap(start, end, a, b);
  let rest = 0,
    insideRest = 0;
  for (const [from, to] of r.breaks) {
    rest += (to ?? end) - from;
    insideRest += overlap(from, to ?? end, a, b);
  }
  // Legacy corrections specify a duration only. Charge it against scheduled time first.
  if (r.minutes && !r.breaks.length) {
    rest = r.minutes * minute;
    insideRest = Math.min(rest, inside);
  }
  // If no break scans are supplied, reserve the scheduled unpaid interval at mid-shift.
  let assumed = 0;
  if (r.imported && !r.adjusted && !r.breaks.length && plan?.unpaid) {
    const pause = a + Math.floor(target(plan) / 2) * minute;
    assumed = overlap(start, end, pause, pause + plan.unpaid * minute);
    rest += assumed;
    insideRest += assumed;
  }
  const whole = (ms) => Math.max(0, Math.floor(ms / minute));
  const worked = whole(span - rest);
  const regular = Math.min(target(plan), whole(inside - insideRest));
  // A likely shift mismatch needs correction before anyone can approve OT.
  const mismatch = !!(plan && r.end && !inside);
  const step = r.policy?.otStep ?? 1;
  const outside = whole(span - inside - (rest - insideRest));
  const eligible = r.end && !mismatch ? Math.floor(outside / step) * step : 0;
  const approved = Math.min(eligible, r.approved ?? 0);
  const status = mismatch
    ? "Check shift"
    : !r.end
      ? r.breaks.at(-1)?.length === 1
        ? "On break"
        : "Timed in"
      : !plan
        ? "Rest day"
        : start >= a + ((r.policy?.grace ?? 0) + 1) * minute
          ? "Late"
          : "On time";
  const late = plan && !mismatch ? whole(Math.min(start, b) - a) : 0,
    early = plan && r.end && !mismatch ? whole(b - Math.max(a, end)) : 0;
  return {
    mismatch,
    late,
    early,
    assumed: whole(assumed),
    mins: whole(rest),
    worked,
    regular,
    eligible,
    approved,
    payable: r.end ? regular + approved : 0,
    status,
  };
}
