import { z } from "zod";
import { stamp } from "./hours.mjs";

export const exampleRules = {
  hours: 8,
  multiplier: 1.25,
  shortBreak: 0,
  longBreak: 60,
};

export function paySchema(rows) {
  let short = 480,
    long = 1440;
  for (const { span, scheduled } of rows) {
    if (!scheduled) continue;
    if (span <= 480) short = Math.min(short, span);
    else long = Math.min(long, span);
  }
  const minutes = (limit) => {
    const message = "Enter whole minutes from 0 to " + (limit - 1) + ".";
    return z
      .number({ error: message })
      .int(message)
      .min(0, message)
      .lt(limit, message);
  };
  const decimal = (test, error) =>
    z
      .number({ error })
      .refine((v) => test(v) && /^\d+(\.\d{1,2})?$/.test(String(v)), error);
  return z.object({
    hours: decimal(
      (v) => v > 0 && v <= 24,
      "Use more than 0 and up to 24 hours, with up to 2 decimals.",
    ),
    multiplier: decimal(
      (v) => v >= 1 && v <= 100,
      "Use 1 to 100, with up to 2 decimals.",
    ),
    shortBreak: minutes(short),
    longBreak: minutes(long),
  });
}

// All offsets use the shift's work date, even after midnight.
export function breakOverlap(r, unpaid) {
  const mid = r.a + Math.floor((r.span - unpaid) / 2);
  return Math.max(
    0,
    Math.min(mid + unpaid, r.rawEnd) - Math.max(mid, r.rawStart),
  );
}

// Keep the rate in centavos. Round each employee's cutoff components once,
// including half centavos, without rounding the hourly rate first.
function component(rate, minutes, hours, multiplier = 1) {
  const hundredths = (v) => BigInt(Math.round(v * 100));
  const numerator = hundredths(rate) * BigInt(minutes) * hundredths(multiplier);
  const denominator = hundredths(hours) * 60n;
  return Number((numerator + denominator / 2n) / denominator);
}

export function validDailyRate(rate) {
  return (
    /^\d+(\.\d{1,2})?$/.test(String(rate)) &&
    Number(rate) > 0 &&
    Number.isSafeInteger(Math.round(Number(rate) * 100))
  );
}

export function paidMinutes(r, rules, approvedOT) {
  if (!r.paired) return [null, null, null];
  const deduction = breakOverlap(
    r,
    r.span <= 480 ? rules.shortBreak : rules.longBreak,
  );
  const regular = r.rawRegular - deduction;
  return [deduction, regular, regular + approvedOT];
}

export function estimatePay(data, approved, rules) {
  const totals = new Map();
  const partial =
    data.days !== (stamp(data.to) - stamp(data.from)) / 86400000 + 1;
  for (const r of data.rows) {
    if (!totals.has(r.id))
      totals.set(r.id, {
        id: r.id,
        name: r.name,
        paired: 0,
        held: 0,
        breaks: 0,
        regular: 0,
        ot: 0,
        warning: false,
      });
    const item = totals.get(r.id);
    if (r.hold) item.held++;
    if (!r.hold && r.note) item.warning = true;
    if (!r.paired) continue;
    item.paired++;
    const [deduction, regular] = paidMinutes(
      r,
      rules,
      approved.has(r.line) ? r.rawOT : 0,
    );
    item.breaks += deduction;
    item.regular += regular;
    if (approved.has(r.line)) item.ot += r.rawOT;
  }
  return [...totals.values()].map((item) => {
    const { rate, check } = data.people.get(item.id);
    const valid = !check && validDailyRate(rate);
    const flags = [];
    if (!valid) flags.push("Verify daily rate");
    if (!item.paired) flags.push("No paired shifts");
    if (item.held) flags.push(item.held + " held");
    if (item.warning) flags.push("Check scans");
    if (partial) flags.push("Missing dates");
    const result = {
      ...item,
      rate: valid ? Number(rate) : null,
      base: null,
      extra: null,
      gross: null,
    };
    if (valid && item.paired) {
      const base = component(rate, item.regular, rules.hours);
      const extra = component(rate, item.ot, rules.hours, rules.multiplier);
      if (Number.isSafeInteger(base + extra)) {
        result.base = base / 100;
        result.extra = extra / 100;
        result.gross = (base + extra) / 100;
      } else flags.push("Check rate and rules");
    }
    return { ...result, status: flags.join(" · ") || "Estimated" };
  });
}

export function paySheet(items) {
  return [
    [
      "Employee ID",
      "Name",
      "Daily rate (PHP)",
      "Unpaid break min",
      "Regular min after breaks",
      "Approved OT min",
      "Regular pay (PHP)",
      "OT pay (PHP)",
      "Gross estimate (PHP)",
      "Review status",
    ],
    ...items.map((r) => [
      r.id,
      r.name,
      r.rate,
      r.breaks,
      r.regular,
      r.ot,
      r.base,
      r.extra,
      r.gross,
      r.status,
    ]),
  ];
}

export function payNotes(rules) {
  return [
    ["Paid hours per day", rules.hours],
    ["OT multiplier", rules.multiplier],
    ["Break ≤ 8h (min)", rules.shortBreak],
    ["Break > 8h (min)", rules.longBreak],
    [
      "Break timing",
      "Only attendance overlapping the centered scheduled break is deducted.",
    ],
    [
      "Pay basis",
      "Daily rate divided by paid hours per day, applied to regular hours after breaks. Approved OT uses the same hourly rate times the OT multiplier.",
    ],
    [
      "Rounding",
      "Regular and OT pay are rounded separately to centavos per employee for the cutoff.",
    ],
    [
      "Scope",
      "Estimate only. Held shifts excluded. No allowances, holiday, rest-day or night premiums, or deductions.",
    ],
    [
      "Review",
      "Blank amounts need a verified rate and paired shifts. Resolve flags and change rules in Tipon, then export again.",
    ],
  ];
}
