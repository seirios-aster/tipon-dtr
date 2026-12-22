import { validDailyRate } from "./pay.mjs";
import React, { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowRight,
  CalendarDays,
  Download,
  FileSpreadsheet,
  Pencil,
  UserPlus,
  X,
} from "lucide-react";
import {
  employeeFields,
  masterSheets,
  newDates,
  saveEmployee,
} from "./admin.mjs";
import { saveBook } from "./excel.mjs";

const profile = z.object({
  id: z.string().trim().min(1, "Enter an employee ID."),
  name: z.string().trim().min(1, "Enter the employee’s name."),
  position: z.string(),
  check: z.string(),
  rate: z
    .string()
    .trim()
    .refine(
      (v) => !v || (/^\d+(\.\d+)?$/.test(v) && Number.isFinite(Number(v))),
      "Enter a nonnegative rate or leave blank.",
    ),
  schedule: z.array(
    z.object({
      date: z.string(),
      start: z.string(),
      end: z.string(),
      department: z.string(),
      remark: z.string(),
    }),
  ),
});

function EmployeeEditor({ master, client, id, range, save, close }) {
  const [error, fail] = useState("");
  const [initial] = useState(() => employeeFields(master, id, range));
  const [start, setStart] = useState(0);
  const pageSize = 15;
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(profile), defaultValues: initial });
  const dailyRate = watch("rate").trim();
  function submit(values) {
    try {
      save(saveEmployee(master, client, id, values));
      close();
    } catch (e) {
      fail(e.message);
    }
  }
  function cancel() {
    if (!isDirty || window.confirm("Discard the changes to this employee?"))
      close();
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) cancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal employee-editor"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="line">
            <Dialog.Title>{id ? "Edit employee" : "Add employee"}</Dialog.Title>
            <button
              type="button"
              className="plain"
              onClick={cancel}
              aria-label="Close"
            >
              <X />
            </button>
          </div>
          <Dialog.Description>
            {client} · Use the employee ID from the biometric logs, including
            leading zeros.
          </Dialog.Description>
          <form
            autoComplete="off"
            onSubmit={handleSubmit(submit)}
            onChange={() => fail("")}
          >
            <div className="profile-fields">
              <label>
                Employee ID
                <input readOnly={!!id} {...register("id")} />
                {errors.id && <small role="alert">{errors.id.message}</small>}
              </label>
              <label>
                Name
                <input {...register("name")} />
                {errors.name && (
                  <small role="alert">{errors.name.message}</small>
                )}
              </label>
              <label>
                Position
                <input {...register("position")} />
              </label>
              <label>
                Daily rate (PHP)
                <input inputMode="decimal" {...register("rate")} />
                {dailyRate && !validDailyRate(dailyRate) && !errors.rate && (
                  <small role="status">
                    Estimates need a positive rate with up to two decimals.
                  </small>
                )}
                {errors.rate && (
                  <small role="alert">{errors.rate.message}</small>
                )}
              </label>
              <label>
                Rate check
                <input placeholder="Optional note" {...register("check")} />
              </label>
            </div>
            <h3>
              <CalendarDays /> Daily schedule
            </h3>
            <p>
              Leave both times empty for no shift. An earlier end time means the
              next day. Enter RD in Remark for a rest day.
            </p>
            {initial.schedule.length > pageSize && (
              <div className="line mb-3">
                <button
                  type="button"
                  disabled={start === 0}
                  onClick={() => setStart(start - pageSize)}
                >
                  Earlier dates
                </button>
                <span aria-live="polite">
                  {start + 1}–
                  {Math.min(start + pageSize, initial.schedule.length)} of{" "}
                  {initial.schedule.length}
                </span>
                <button
                  type="button"
                  disabled={start + pageSize >= initial.schedule.length}
                  onClick={() => setStart(start + pageSize)}
                >
                  Later dates
                </button>
              </div>
            )}
            <div className="shift-days">
              {initial.schedule.slice(start, start + pageSize).map((s, i) => (
                <fieldset key={s.date}>
                  <legend>{s.date}</legend>
                  {["start", "end", "department", "remark"].map((key, j) => (
                    <label key={key}>
                      {["Start", "End", "Department", "Remark"][j]}
                      <input
                        type={j < 2 ? "time" : "text"}
                        {...register("schedule." + (start + i) + "." + key)}
                      />
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            <div className="editor-foot">
              {error && <p role="alert">{error}</p>}
              <div className="dialog-actions">
                <button type="button" onClick={cancel}>
                  Cancel
                </button>
                <button className="primary">Save employee</button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AdminStart({
  ready,
  busy,
  blocked,
  range,
  upload,
  add,
  error,
}) {
  const input = useRef();
  const dates = newDates(range);
  return (
    <div className="files admin-start" data-locked={!ready}>
      <h2>
        <span className="step-number">3</span>Employee records
      </h2>
      {blocked ? (
        <p role="alert">
          Remove the schedule-only file, register or incompatible logs in DTR
          processing before opening an employee master.
        </p>
      ) : (
        <>
          <input
            hidden
            type="file"
            aria-label="Employee master file"
            ref={input}
            accept=".xlsx"
            disabled={!ready || busy}
            onChange={(e) => {
              if (e.target.files.length) upload(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            className="open-master"
            type="button"
            disabled={!ready || busy}
            onClick={() => input.current.click()}
          >
            <FileSpreadsheet />
            <b>Open employee master</b>
            <span>Excel workbook with Employees and Schedules sheets</span>
          </button>
          <div className="line mt-5">
            <b>Starting a new master?</b>
            <button
              type="button"
              disabled={!ready || busy || !dates.length}
              onClick={add}
            >
              <UserPlus />
              Add employee
            </button>
          </div>
          <p>
            {dates.length
              ? "Add the first employee and assign shifts for the selected dates."
              : "Choose a dated cutoff to create records from scratch."}
          </p>
        </>
      )}
      {busy && <p role="status">Reading employee records…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function Directory({
  master,
  client,
  changed,
  edit,
  proceed,
  busy,
  lock,
}) {
  const [query, search] = useState(""),
    [error, fail] = useState(""),
    [notice, note] = useState("");
  const term = query.trim().toLowerCase();
  const people = [...master.people].filter(([id, p]) =>
    (id + " " + p.name + " " + p.position).toLowerCase().includes(term),
  );
  const counts = new Map();
  for (const r of master.entries)
    if (r.scheduled) counts.set(r.id, (counts.get(r.id) || 0) + 1);
  const first = master.days[0],
    last = master.days.at(-1);
  async function download() {
    lock(true);
    fail("");
    note("");
    try {
      await saveBook(
        client + "-Master-" + first + "-" + last,
        masterSheets(master, client),
      );
      note("Download started. Check your copy before clearing this session.");
    } catch {
      fail("Download failed. Please try again.");
    } finally {
      lock(false);
    }
  }
  return (
    <section className="card directory">
      <div className="line">
        <div>
          <h2>{client} employees</h2>
          <em>
            Master dates · {first} – {last}
          </em>
        </div>
        <div className="line">
          <button disabled={busy} onClick={download}>
            <Download />
            Download master
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              search("");
              note("");
              edit("");
            }}
          >
            <UserPlus />
            Add employee
          </button>
        </div>
      </div>
      <p>
        {changed
          ? "Changes are active in this tab. Download the master to keep them."
          : "Edit an employee to change their details or dated shifts. Edits apply to this tab only."}
      </p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="line">
        <label>
          Find employee
          <input
            type="search"
            value={query}
            placeholder="Name, ID or position"
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <b>
          {people.length} of {master.people.size}{" "}
          {master.people.size === 1 ? "employee" : "employees"}
        </b>
      </div>
      <div
        className="scroll"
        role="region"
        tabIndex={0}
        aria-label="Employee directory"
      >
        <table>
          <thead>
            <tr>
              {[
                "Employee",
                "Schedule",
                "Position",
                "Daily rate (PHP)",
                "Rate check",
                "Actions",
              ].map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map(([id, p]) => (
              <tr key={id}>
                <td>
                  <b>{p.name}</b>
                  <em>{id}</em>
                </td>
                <td>
                  {counts.get(id) || 0} / {master.days.length}{" "}
                  {master.days.length === 1 ? "day" : "days"}
                </td>
                <td>{p.position || "—"}</td>
                <td>{p.rate !== "" ? p.rate : "—"}</td>
                <td className="warn">{p.check}</td>
                <td>
                  <button
                    className="quiet"
                    aria-label={"Edit employee " + id}
                    disabled={busy}
                    onClick={() => {
                      note("");
                      edit(id);
                    }}
                  >
                    <Pencil />
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!people.length && <p>No employees match your search.</p>}
      <div className="line">
        <em>
          Includes all dates in the master. The cutoff filters the DTR review.
        </em>
        <button className="primary" disabled={busy} onClick={proceed}>
          Process DTR <ArrowRight />
        </button>
      </div>
    </section>
  );
}
export { EmployeeEditor };
