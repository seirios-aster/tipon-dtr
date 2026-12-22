import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, ScanLine } from "lucide-react";
import {
  deviceRows,
  deviceSchema,
  deviceDefaults,
  readDevice,
  deviceInput,
} from "./device.mjs";
import { FilePreview } from "./flat.jsx";

function Columns({ sheet, master, config, onReady, onInput }) {
  const rows = deviceRows(sheet);
  const [error, fail] = useState("");
  const [initial] = useState(() => deviceDefaults(rows));
  const {
    register,
    watch,
    reset,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(deviceSchema),
    defaultValues: initial,
  });
  const { first, event, date } = watch();
  const valid = Number.isInteger(first) && first >= 1 && first <= rows.length;
  const header = valid ? first - 1 : 0;
  const fields = rows[header - 1] || [];
  const examples = rows
    .slice(header)
    .filter((r) => r?.some((v) => String(v ?? "").trim()))
    .slice(0, 3);
  const width = Math.max(fields.length, ...examples.map((r) => r.length));
  function submit(map) {
    try {
      if (onInput) return onInput(deviceInput(sheet, map));
      onReady(readDevice(sheet, map, master, config));
    } catch (e) {
      fail(e.message);
    }
  }
  function selector(key, label, empty) {
    return (
      <label key={key}>
        {label}
        <select
          aria-label={label}
          aria-invalid={!!errors[key]}
          {...register(key)}
        >
          <option value="" disabled={!empty} hidden={!empty}>
            {empty || "Select column"}
          </option>
          {Array.from({ length: width }, (_, i) => (
            <option key={i} value={i}>
              {i + 1}. {String(fields[i] ?? "") || "Column " + (i + 1)}
            </option>
          ))}
        </select>
        {errors[key] && <small role="alert">{errors[key].message}</small>}
      </label>
    );
  }
  return (
    <form
      autoComplete="off"
      noValidate
      onSubmit={handleSubmit(submit)}
      onChange={() => fail("")}
    >
      <div className="device-fields">
        <label>
          First scan row
          <input
            type="number"
            aria-label="First scan row"
            min="1"
            max={rows.length}
            {...register("first", {
              valueAsNumber: true,
              onChange: (e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 1 && n <= rows.length)
                  reset(deviceDefaults(rows, n));
              },
            })}
          />
          {!valid && (
            <small role="alert">Choose a row from 1 to {rows.length}.</small>
          )}
        </label>
        <label>
          Text dates
          <select aria-label="Text dates" {...register("order")}>
            <option value="ISO">YYYY-MM-DD or Excel</option>
            <option value="MDY">MM/DD/YYYY</option>
            <option value="DMY">DD/MM/YYYY</option>
          </select>
        </label>
      </div>
      {valid && (
        <>
          <FilePreview rows={[fields, ...examples]} header={1} />
          <h3>Match the punch columns</h3>
          <div className="device-fields">
            {selector("id", "Employee ID")}
            {selector("timestamp", date ? "Time" : "Timestamp")}
            {selector("date", "Date", "Included in timestamp")}
            {selector("event", "Direction", "Infer from schedule")}
            {!!event && (
              <>
                <label>
                  IN code
                  <input {...register("inCode")} />
                </label>
                <label>
                  OUT code
                  <input {...register("outCode")} />
                  {errors.outCode && (
                    <small role="alert">{errors.outCode.message}</small>
                  )}
                </label>
              </>
            )}
          </div>
          <p>
            {event
              ? "Confirm the device codes. Punches that conflict with the schedule will be held for review."
              : "Tipon will infer IN and OUT from each employee’s schedule. Choose a direction column if your device records one."}{" "}
            Missing and ambiguous pairs are excluded from estimates until
            resolved.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!valid}>
        {onInput ? "Review daily shifts" : "Match punches to shifts"}{" "}
        <ArrowRight />
      </button>
    </form>
  );
}

export function DeviceImport({ sheets, master, config, onReady, onInput }) {
  const [selected, select] = useState(0);
  return (
    <section className="card flat-review">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <h2 className="flex items-center gap-2">
          <ScanLine aria-hidden className="text-blue-700" />
          Device punches
        </h2>
        <b>
          {config.name} · {master.people.size}{" "}
          {master.people.size === 1 ? "employee" : "employees"}
        </b>
      </div>
      <p>
        Use one row per punch in Philippine time. Check the first scan and the
        columns below before processing the cutoff.
      </p>
      {sheets.length > 1 && (
        <label className="flat-sheet">
          Worksheet
          <select
            aria-label="Worksheet"
            value={selected}
            onChange={(e) => select(Number(e.target.value))}
          >
            {sheets.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Columns
        key={selected}
        sheet={sheets[selected]}
        master={master}
        config={config}
        onReady={onReady}
        onInput={onInput}
      />
    </section>
  );
}
