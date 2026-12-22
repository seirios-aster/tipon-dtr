import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  ArrowRight,
  ArrowLeft,
  CalendarClock,
  Check,
  ChevronDown,
  CircleHelp,
  CloudUpload,
  Download,
  FileSpreadsheet,
  Files,
  FolderOpen,
  LockKeyhole,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import "./style.css";
import { readBook, readRegister, registerSheet } from "./excel.mjs";
import { readSchedules } from "./schedule.mjs";
import { cutoffOptions } from "./cutoff.mjs";
import { FlatReview } from "./flat.jsx";
import { RegisterReview } from "./register.jsx";
import { loadTemplate, templateSchedules } from "./template.mjs";
import { isRawExtract, replayScans } from "./rawlogs.mjs";
import { sampleSheets } from "./sample.mjs";

const scheduleTemplate = [
  [
    "Employee ID",
    "Date",
    "Shift start",
    "Shift end",
    "Unpaid minutes",
    "Rest day",
  ],
  ["1", "*", "08:00", "17:00", 60, "No"],
  ["1", "2025-02-04", "09:00", "18:00", 60, "No"],
  ["1", "2025-02-09", "", "", 0, "Yes"],
];
const example = {
  logs: {
    name: "Sample scans.csv",
    sheets: [
      {
        name: "Scans",
        rows: [
          ["Employee ID", "Timestamp", "Event", "Terminal"],
          ["001", "2025-02-03 07:54", "IN", "Gate A"],
          ["001", "2025-02-03 18:02", "OUT", "Gate A"],
          ["002", "2025-02-03 22:12", "IN", "Gate B"],
          ["002", "2025-02-04 06:00", "OUT", "Gate B"],
          ["001", "2025-02-04 08:10", "IN", "Gate A"],
          ["001", "2025-02-04 16:50", "OUT", "Gate A"],
          ["002", "2025-02-04 22:00", "IN", "Gate B"],
          ["002", "2025-02-05 06:50", "OUT", "Gate B"],
        ],
      },
    ],
  },
  shifts: {
    name: "Sample schedules.csv",
    schedules: readSchedules([
      {
        name: "Schedules",
        rows: [
          scheduleTemplate[0],
          ["001", "*", "08:00", "17:00", 60, "No"],
          ["002", "*", "22:00", "06:00", 0, "No"],
        ],
      },
    ]),
  },
};
const validCycle = (v) => v === "Weekly" || v === "Biweekly";
const schema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Enter the client name for this export.")
      .max(80),
    cutoff: z.enum(cutoffOptions),
    anchor: z.string(),
    grace: z.number().int().min(0).max(60),
    unpaid: z.number().int().min(0).max(180),
    otStep: z.number().refine((n) => [1, 15, 30, 60].includes(n)),
  })
  .refine(
    (v) => !validCycle(v.cutoff) || z.iso.date().safeParse(v.anchor).success,
    { path: ["anchor"], message: "Enter the first day of a pay cycle." },
  );
const defaults = {
  name: "",
  cutoff: "Full file",
  anchor: "",
  grace: 0,
  unpaid: 60,
  otStep: 30,
};
function FileInput({ isSchedule = false, item, busy, onFile, remove }) {
  const ref = useRef();
  const [drag, setDrag] = useState(false);
  const label = isSchedule ? "Schedule file" : "Biometric file";
  return (
    <div
      className={[
        "file",
        isSchedule ? "schedule-file" : "logs-file",
        drag ? "drag" : "",
        item ? "chosen" : "",
      ].join(" ")}
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!busy) onFile(e.dataTransfer.files);
      }}
    >
      <input
        type="file"
        ref={ref}
        hidden
        aria-label={label}
        accept=".csv,.xlsx"
        disabled={busy}
        onChange={(e) => {
          if (e.target.files.length) onFile(e.target.files);
          e.target.value = "";
        }}
      />
      {item ? (
        <>
          <span className="icon">
            <FileSpreadsheet />
          </span>
          <div className="file-info">
            <b>{item.name}</b>
            <em>
              {isSchedule
                ? item.schedules.byId.size +
                  " employee ID" +
                  (item.schedules.byId.size === 1 ? "" : "s")
                : item.sheet
                  ? "Attendance register · ALL"
                  : item.sheets.length +
                    " worksheet" +
                    (item.sheets.length === 1 ? "" : "s")}
            </em>
          </div>
          <button
            className="plain"
            type="button"
            disabled={busy}
            aria-label={"Remove " + label.toLowerCase()}
            onClick={remove}
          >
            <X />
          </button>
        </>
      ) : isSchedule ? (
        <>
          <CalendarClock />
          <div className="file-info">
            <b>Employee schedules</b>
            <em>Or set shifts during review</em>
          </div>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => ref.current.click()}
          >
            <Plus />
            Add file
          </button>
        </>
      ) : (
        <button
          type="button"
          className="browse"
          disabled={busy}
          onClick={() => ref.current.click()}
        >
          <span className="icon">
            <CloudUpload />
          </span>
          <b>Drop biometric logs here</b>
          <span>Excel (.xlsx) or CSV · Up to 10 MB</span>
          <span className="browse-label">
            <FolderOpen />
            Choose file
          </span>
        </button>
      )}
    </div>
  );
}
function Popup({ title, close, children }) {
  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal" aria-describedby={undefined}>
          <div className="line">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="plain" aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Guide() {
  return (
    <>
      <h3>1. Start with one client</h3>
      <p>
        Export Excel or CSV from the biometric system. Keep employee IDs as text
        so leading zeros survive. All times use Philippine time. Include the
        next day’s exit for overnight shifts.
      </p>
      <h3>2. Match the file format</h3>
      <p>
        <b>Individual scans</b> need employee ID, timestamp and event. Use IN,
        OUT, BREAK_START and BREAK_END. Unlabeled punches need review before
        importing.
      </p>
      <p>
        <b>Daily rows</b> need employee ID, date, time in and time out. Break
        start, break end and terminal are optional. Use four-digit years.
      </p>
      <p>
        <b>Comparing a completed workbook?</b> Load it in the same box. A
        supported ALL sheet supplies its own RAWLOGS and dated schedules. Save
        it in Excel first to update formula results.
      </p>
      <h3>Use a client’s workbook for output</h3>
      <p>
        Choose the biometric file first. Under Attendance files, select the
        existing Excel register for the same client and dates. Its ALL sheet
        must contain dated employee blocks with resolved IDs. Save and
        recalculate it in Excel first. Confirm unpaid minutes under Time rules.
        A separate schedule file takes priority.
      </p>
      <h3>3. Check shifts and cutoff</h3>
      <p>
        Use the schedule template for rotating shifts, or enter weekly shifts
        during review. A blank date or * applies every day. A dated row
        overrides that default. Enter unpaid minutes explicitly and mark rest
        days with Yes.
      </p>
      <p>
        Weekly and biweekly cycles start on the date you specify and repeat
        every 7 or 14 days. Semi-monthly covers days 1–15 and 16–month end.
      </p>
      <h3>4. Review and export</h3>
      <p>
        Check exceptions and break deductions. Only approved overtime counts
        toward totals. Export the Excel file, check your download and clear this
        session. There is no saved history or account.
      </p>
    </>
  );
}
function App() {
  const [logs, setLogs] = useState(null),
    [shifts, setShifts] = useState(null),
    [template, setTemplate] = useState(null),
    [useRoster, setRoster] = useState(true),
    [run, setRun] = useState(null),
    [dialog, open] = useState(""),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [notice, note] = useState("");
  const {
    register,
    watch,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm({ defaultValues: defaults, resolver: zodResolver(schema) });
  const cutoff = watch("cutoff");
  const active = !!(logs || shifts || template || run || isDirty);
  function start(values, input = logs, assigned = shifts) {
    if (!input) {
      fail("Choose a biometric file to start.");
      return;
    }
    const config = {
      ...values,
      code:
        values.name
          .replace(/[^a-z0-9_-]+/gi, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40) || "DTR",
      anchor: validCycle(values.cutoff) ? values.anchor : "",
    };
    try {
      const data = input.raw
        ? replayScans(input.sheets[0].rows, template, config)
        : input.sheet
          ? readRegister(input.sheet, config)
          : null;
      const schedules = data
        ? undefined
        : assigned?.schedules ||
          (template && useRoster
            ? templateSchedules(template, values.unpaid)
            : undefined);
      setRun({ config: { ...config, template }, data, schedules });
      fail("");
      note("");
      window.scrollTo(0, 0);
    } catch (e) {
      fail(e.message);
    }
  }
  async function load(files, schedule) {
    fail("");
    note("");
    if (files.length !== 1) {
      fail("Choose one file at a time.");
      return;
    }
    const file = files[0];
    lock(true);
    try {
      const sheets = await readBook(file);
      if (schedule) {
        setShifts({ name: file.name, schedules: readSchedules(sheets) });
      } else {
        const sheet = registerSheet(sheets);
        if (sheet && (shifts || template))
          throw Error(
            "This register already has schedules. Remove the schedule and output files first.",
          );
        const raw = isRawExtract(sheets);
        if (raw && shifts)
          throw Error(
            "Remove the separate schedule file first. RAWLOGS comparison uses schedules from ALL.",
          );
        setLogs({ name: file.name, sheets, sheet, raw });
      }
    } catch (err) {
      if (schedule) setShifts(null);
      else setLogs(null);
      fail(err.message);
    } finally {
      lock(false);
    }
  }
  async function selectTemplate(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    lock(true);
    fail("");
    note("");
    try {
      setTemplate(await loadTemplate(file));
      setRoster(true);
    } catch (err) {
      fail(err.message);
    } finally {
      lock(false);
    }
  }
  function sample(workbook) {
    const v = { ...defaults, name: "Demo Client" };
    const input = workbook
      ? { name: "Sample register.xlsx", sheet: sampleSheets()[0] }
      : example.logs;
    setLogs(input);
    setShifts(workbook ? null : example.shifts);
    reset(v);
    start(v, input, workbook ? null : example.shifts);
  }
  function clear() {
    setLogs(null);
    setShifts(null);
    setTemplate(null);
    setRoster(true);
    setRun(null);
    open("");
    reset(defaults);
    fail("");
    note("Session cleared. You can start a new import.");
    window.scrollTo(0, 0);
  }
  const step = dialog === "export" ? 3 : run ? 2 : 1;
  const onExport = () => open("export");
  function back() {
    setRun(null);
    open("");
    window.scrollTo(0, 0);
  }
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <img src={import.meta.env.BASE_URL + "logo.webp"} alt="Tipon" />
          </div>
          <ol aria-label="Processing steps" className="progress">
            {["Import files", "Review hours", "Export"].map((label, i) => (
              <li
                key={label}
                aria-current={step === i + 1 ? "step" : undefined}
              >
                <b aria-hidden="true">{step > i + 1 ? <Check /> : i + 1}</b>
                {label}
              </li>
            ))}
          </ol>
          <div className="tools">
            <button className="plain guide" onClick={() => open("help")}>
              <CircleHelp />
              File guide
            </button>
            {active ? (
              <button onClick={() => open("clear")} disabled={busy}>
                <RotateCcw />
                Clear session
              </button>
            ) : (
              <Menu.Root>
                <Menu.Trigger>
                  <Download />
                  Templates
                  <ChevronDown />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content align="end" sideOffset={8} className="menu">
                    <Menu.Item asChild>
                      <a
                        href={import.meta.env.BASE_URL + "Tipon-template.xlsx"}
                        download
                      >
                        <FileSpreadsheet />
                        Biometric logs (.xlsx)
                      </a>
                    </Menu.Item>
                    <Menu.Item asChild>
                      <a
                        href={
                          "data:text/csv;charset=utf-8," +
                          encodeURIComponent(
                            scheduleTemplate
                              .map((r) => r.join(","))
                              .join("\r\n"),
                          )
                        }
                        download="Tipon-schedules.csv"
                      >
                        <CalendarClock />
                        Schedules (.csv)
                      </a>
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        {!run ? (
          <>
            <section className="hero">
              <div className="eyebrow">
                <span />
                TIPON / TIMEKEEPING
              </div>
              <h1>Daily time records</h1>
              <p>
                Match biometric logs to shifts, review overtime and export to
                Excel.
              </p>
            </section>
            {notice && (
              <p role="status">
                <Check />
                {notice}
              </p>
            )}
            <form
              className="setup"
              onSubmit={handleSubmit(
                (v) => start(v),
                (errors) => {
                  if (!logs) fail("Choose a biometric file to start.");
                  if (errors.unpaid || errors.grace || errors.otStep)
                    fail("Check the minutes in Time rules.");
                },
              )}
              autoComplete="off"
            >
              <div className="setup-grid">
                <div className="files">
                  <h2>
                    <Files /> Attendance files
                  </h2>
                  <FileInput
                    item={logs}
                    busy={busy}
                    onFile={(f) => load(f, false)}
                    remove={() => {
                      setLogs(null);
                      fail("");
                    }}
                  />
                  {logs?.raw ? (
                    <p className="included">
                      {logs.sheets[0].rows.length - 1} scans · Use the original
                      ALL workbook to compare against its shifts and recorded
                      hours.
                    </p>
                  ) : logs?.sheet ? (
                    <p className="included">
                      <Check />
                      Using dated schedules and raw scans from ALL.
                    </p>
                  ) : (
                    <FileInput
                      isSchedule
                      item={shifts}
                      busy={busy}
                      onFile={(f) => load(f, true)}
                      remove={() => {
                        setShifts(null);
                        fail("");
                      }}
                    />
                  )}
                  {!logs?.sheet && (
                    <div className="output-template">
                      {template ? (
                        <>
                          <div className="line">
                            <b>
                              <FileSpreadsheet /> {template.file.name}
                            </b>
                            <button
                              type="button"
                              className="plain"
                              disabled={busy}
                              aria-label="Remove output workbook"
                              onClick={() => {
                                setTemplate(null);
                                fail("");
                              }}
                            >
                              <X />
                            </button>
                          </div>
                          <em>
                            {template.ids} IDs · {template.from} – {template.to}
                          </em>
                          {!shifts && !logs?.raw && (
                            <label className="source-check">
                              <input
                                type="checkbox"
                                checked={useRoster}
                                onChange={(e) => setRoster(e.target.checked)}
                              />
                              Use the workbook’s shifts and the break in Time
                              rules
                            </label>
                          )}
                          {shifts && (
                            <em>
                              The schedule file overrides workbook shifts.
                            </em>
                          )}
                        </>
                      ) : (
                        <>
                          <label className="template-picker">
                            <input
                              aria-label={
                                logs?.raw
                                  ? "Comparison workbook"
                                  : "Output workbook"
                              }
                              type="file"
                              accept=".xlsx"
                              disabled={busy}
                              onChange={selectTemplate}
                            />
                            <FileSpreadsheet />{" "}
                            {logs?.raw
                              ? "Choose comparison workbook"
                              : "Use existing workbook for output"}
                          </label>
                          {!logs?.raw && (
                            <em>Optional · Excel register with an ALL sheet</em>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {busy && <p role="status">Reading file on this device…</p>}
                  {error && <p role="alert">{error}</p>}
                </div>
                <div className="settings">
                  <h2>
                    <SlidersHorizontal /> Processing settings
                  </h2>
                  <label>
                    Client name
                    <input
                      placeholder="Enter client name"
                      maxLength={80}
                      {...register("name")}
                    />
                    {errors.name && (
                      <small role="alert">{errors.name.message}</small>
                    )}
                  </label>
                  <label>
                    Cutoff
                    <select aria-label="Cutoff" {...register("cutoff")}>
                      {cutoffOptions.map((value) => (
                        <option key={value} value={value}>
                          {value === "Full file"
                            ? "Entire file"
                            : value === "Custom"
                              ? "Custom dates"
                              : value}
                        </option>
                      ))}
                    </select>
                  </label>
                  {validCycle(cutoff) && (
                    <label>
                      First day of a cycle
                      <input type="date" {...register("anchor")} />
                      {errors.anchor && (
                        <small role="alert">{errors.anchor.message}</small>
                      )}
                    </label>
                  )}
                  {cutoff === "Custom" && (
                    <em>Choose the dates during review.</em>
                  )}
                  <details className="rules">
                    <summary>
                      <SlidersHorizontal />
                      Time rules{" "}
                      <span className="text-xs text-slate-500 font-normal">
                        {watch("otStep")} min OT ·{" "}
                        {Number.isFinite(watch("grace")) ? watch("grace") : "–"}{" "}
                        min grace
                      </span>
                      <ChevronDown />
                    </summary>
                    <div className="mapping">
                      <label>
                        OT increment
                        <select
                          {...register("otStep", { valueAsNumber: true })}
                        >
                          {[1, 15, 30, 60].map((v) => (
                            <option key={v} value={v}>
                              {v} min
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Grace (min)
                        <input
                          type="number"
                          min="0"
                          max="60"
                          required
                          {...register("grace", { valueAsNumber: true })}
                        />
                      </label>
                      {!shifts && (
                        <label>
                          Break (min)
                          <input
                            type="number"
                            min="0"
                            max="180"
                            required
                            {...register("unpaid", { valueAsNumber: true })}
                          />
                        </label>
                      )}
                    </div>
                    <em>
                      Grace affects late flags only. OT rounds down to complete
                      increments.{" "}
                      {shifts
                        ? "Breaks follow your schedule file."
                        : "Confirm unpaid breaks in review."}
                    </em>
                  </details>
                  <button className="primary next" disabled={busy}>
                    Continue to review
                    <ArrowRight />
                  </button>
                </div>
              </div>
              <div className="setup-bottom">
                <span>
                  <LockKeyhole />
                  Files stay on this device
                </span>
                {!logs && !shifts && !template ? (
                  <Menu.Root>
                    <Menu.Trigger
                      type="button"
                      className="plain link"
                      disabled={busy}
                    >
                      <Files />
                      Try sample data
                      <ChevronDown />
                    </Menu.Trigger>
                    <Menu.Portal>
                      <Menu.Content className="menu" sideOffset={6} align="end">
                        <Menu.Item onSelect={() => sample(false)}>
                          Scans and schedules
                        </Menu.Item>
                        <Menu.Item onSelect={() => sample(true)}>
                          Workbook comparison
                        </Menu.Item>
                      </Menu.Content>
                    </Menu.Portal>
                  </Menu.Root>
                ) : (
                  <span>One client per import</span>
                )}
              </div>
            </form>
          </>
        ) : (
          <>
            <div className="line review-header">
              <button className="plain link" onClick={() => open("back")}>
                <ArrowLeft />
                Import settings
              </button>
              <span>
                <FileSpreadsheet />
                {logs.name}
              </span>
            </div>
            {run.data ? (
              <RegisterReview
                data={run.data}
                clientConfig={run.config}
                onExport={onExport}
              />
            ) : (
              <FlatReview
                sheets={logs.sheets}
                config={run.config}
                schedules={run.schedules}
                onExport={onExport}
              />
            )}
          </>
        )}
        <footer>
          Tipon Federation <span>Philippine time (UTC+8)</span>
        </footer>
      </main>
      {dialog === "help" ? (
        <Popup title="File guide" close={() => open("")}>
          <Guide />
        </Popup>
      ) : (
        dialog && (
          <Popup
            close={() => open("")}
            title={
              dialog === "export"
                ? "Excel download started"
                : dialog === "back"
                  ? "Return to import settings?"
                  : "Clear this session?"
            }
          >
            {dialog === "back" ? (
              <p>
                Your selected files will stay in this tab. Returning to settings
                clears the current review, including any approved OT and
                manually entered shifts.
              </p>
            ) : (
              <p>
                {dialog === "export"
                  ? "Check your download before clearing this session. "
                  : ""}
                Clearing removes all client information, shifts, records and OT
                selections from this tab. Your source files and downloaded
                exports stay on your device.
              </p>
            )}
            <div className="dialog-actions">
              <button onClick={() => open("")}>
                {dialog === "export" ? "Keep reviewing" : "Cancel"}
              </button>
              <button
                className="primary"
                onClick={dialog === "back" ? back : clear}
              >
                {dialog === "back" ? "Return to settings" : "Clear session"}
              </button>
            </div>
          </Popup>
        )
      )}
    </>
  );
}
const root = createRoot(document.getElementById("root"));
root.render(<App />);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
