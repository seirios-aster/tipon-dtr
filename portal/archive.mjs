import { applyCorrections } from "./corrections.mjs";
import { z } from "zod";
import { masterSheets } from "../admin.mjs";
import { readMaster, processMaster } from "../master.mjs";
import { importRange, cutoffOptions } from "../cutoff.mjs";

const settingsSchema = z.object({
  cutoff: z.enum(cutoffOptions),
  anchor: z.string(),
  through: z.string(),
  grace: z.number().int().min(0).max(60),
  otStep: z.union([1, 15, 30, 60].map((n) => z.literal(n))),
});
const text = z.string();
const snapshot = z.object({
  employees: z
    .array(
      z.union([
        z.tuple([text, text, text, text]),
        z.tuple([text, text, text, text, text]),
      ]),
    )
    .min(1)
    .max(10049),
  schedules: z
    .array(
      z.union([
        z.tuple([text, text, text, text, text, text]),
        z.tuple([text, text, text, text, text, text, text]),
      ]),
    )
    .min(1)
    .max(10049),
  punches: z
    .array(
      z.tuple([
        text,
        text,
        z.number().int().positive(),
        z.enum(["in", "out"]).nullable(),
      ]),
    )
    .max(10000),
  settings: settingsSchema,
  deviceSheet: text.optional(),
  outage: z.literal(true).optional(),
});
const decisionSchema = z.array(
  z.tuple([text, text, z.boolean(), z.number().int().positive()]),
);
function bounds(settings, master) {
  const range = importRange(settings);
  if (!range) throw Error("Choose valid cutoff dates.");
  const from = range.from || master.days[0],
    to = range.to || master.days.at(-1);
  if (!master.days.some((d) => d >= from && d <= to))
    throw Error("The cutoff has no matching work dates.");
  return { from, to };
}

export function archive({ client, period, master, settings, result }) {
  const { Employees, Schedules } = masterSheets(master, client.name);
  const rules = settingsSchema.safeParse(settings);
  if (!rules.success)
    throw Error("Check the cutoff and time rules before saving.");
  const { from, to } = bounds(rules.data, master);
  if (period && (period.starts !== from || period.ends !== to))
    throw Error(
      "Saved cutoff dates are fixed. Start a new cutoff to change them.",
    );
  const attendance = snapshot.parse({
    employees: Employees.slice(1).map((r) =>
      r[6] ? [...r.slice(0, 4), r[6]] : r.slice(0, 4),
    ),
    schedules: Schedules.slice(1).map((s, i) =>
      master.entries[i].scheduleId ? [...s, master.entries[i].scheduleId] : s,
    ),
    punches: result?.punches || [],
    deviceSheet: result?.deviceSheet,
    ...(result?.outage ? { outage: true } : {}),
    settings: rules.data,
  });
  return {
    p_client: client.id,
    p_start: from,
    p_end: to,
    p_id: period?.id ?? null,
    p_revision: period?.revision ?? 0,
    p_attendance: attendance,
  };
}

export function restore(client, period, details) {
  const { employees, schedules, punches, settings, deviceSheet, outage } =
    snapshot.parse(period.attendance);
  const rates = new Map(
    (details?.rates || []).map(([id, name, rate, check]) => [
      id,
      { name, rate, check },
    ]),
  );
  // The stored label may predate a rename. Only trust the current label for a matching client UUID.
  if (period.client_id != null && period.client_id !== client.id)
    throw Error("Client mismatch");
  const sheets = masterSheets(null, client.name);
  for (const row of employees) {
    const rate = rates.get(row[0]);
    sheets.Employees.push([
      row[0],
      row[1],
      period.client_id && period.client_id === client.id ? client.name : row[2],
      row[3],
      ...(rate && rate.name === row[1] ? [rate.rate, rate.check] : [null, ""]),
      row[4] || "",
    ]);
  }
  sheets.Schedules.push(...schedules.map((s) => s.slice(0, 6)));
  const master = readMaster(
    Object.entries(sheets).map(([name, rows]) => ({ name, rows })),
    client.name,
  );
  const codes = new Map(schedules.map((s) => [s[0] + "@" + s[1], s[6]]));
  for (const r of master.entries) {
    const code = codes.get(r.id + "@" + r.date);
    if (code) r.scheduleId = code;
  }
  const range = bounds(settings, master);
  if (range.from !== period.starts || range.to !== period.ends)
    throw Error("Invalid saved period");
  const config = {
    ...settings,
    range,
    name: client.name,
    code: "Tipon",
    unpaid: 60,
  };
  const shifts = { master, name: "Saved employee master" };
  const choices = decisionSchema.parse(period.decisions);
  const decisions = new Map();
  if (!punches.length && !outage) {
    if (choices.length) throw Error("Missing punches");
    return { shifts, config, decisions };
  }
  const logs = {
    name: "Saved biometric punches",
    deviceSheet,
    clockLog: [
      ["Employee ID", "Timestamp"],
      ...punches.map(([id, time]) => [id, time]),
    ],
    sourceLines: [null, ...punches.map((r) => r[2])],
    directions: [null, ...punches.map((r) => r[3])],
  };
  const result = processMaster(
    logs.clockLog,
    master,
    config,
    logs.sourceLines,
    logs.directions,
    outage,
  );
  result.deviceSheet = deviceSheet;
  result.labeled = logs.directions.some(Boolean);
  const effective = applyCorrections(result, period.corrections, config.otStep);
  const dates = new Map(effective.rows.map((r) => [r.id + "@" + r.date, r]));
  for (const [id, date, yes, minutes] of choices) {
    const row = dates.get(id + "@" + date);
    if (!row || row.rawOT !== minutes) throw Error("Inconsistent overtime");
    decisions.set(row.line, yes);
  }
  return {
    shifts,
    config,
    logs: outage ? undefined : logs,
    run: { config, result },
    decisions,
    payRules: details?.rules,
  };
}
