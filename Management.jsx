import { useConfirmation } from "./Confirmation.jsx";
import React, { useRef, useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  ArrowLeft,
  Building2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Download,
  FileChartColumn,
  FileSpreadsheet,
  Fingerprint,
  LayoutDashboard,
  LockKeyhole,
  Menu as MenuIcon,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { EmployeeEditor } from "./Admin.jsx";
import { MasterReview } from "./MasterReview.jsx";
import { newDates, masterSheets } from "./admin.mjs";
import { saveBook } from "./excel.mjs";
import { validDailyRate } from "./pay.mjs";
import { needsAttention } from "./master.mjs";

const nav = [
  ["Overview", LayoutDashboard],
  ["Employees", Users],
  ["Schedules", CalendarDays],
  ["DTR processing", Fingerprint],
  ["Overtime", Clock3],
  ["Reports", FileChartColumn],
  ["Clients", Building2],
  ["Settings", Settings2],
];
const sections = { 0: "Workspace", 3: "Timekeeping", 6: "Configuration" };
const dayLabel = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const weekLabel = new Intl.DateTimeFormat("en-PH", {
  weekday: "short",
  timeZone: "UTC",
});
const issue = (p) => p.check || !validDailyRate(p.rate);
const clientSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a client name.")
    .max(60, "Use up to 60 characters."),
});
function Clients({ client, clients, switchClient, locked, period }) {
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(clientSchema) });
  function add({ name }) {
    if (clients.some((c) => c.toLowerCase() === name.toLowerCase()))
      return setError("name", { message: "That client already exists." });
    switchClient(name);
    reset();
  }
  return (
    <div className="manage-pair">
      <div className="card">
        <h2>Client directory</h2>
        <p>
          Switch clients before loading records. Clear the session to remove all
          clients and files you added.
        </p>
        {clients.map((c) => (
          <div className="mg-client" key={c}>
            <Building2 />
            <strong>{c}</strong>
            {c === client ? (
              <span className="mg-tag">Active</span>
            ) : (
              <button disabled={locked} onClick={() => switchClient(c)}>
                Select
              </button>
            )}
          </div>
        ))}
        {locked ? (
          <p>Client selection is locked while files or employees are loaded.</p>
        ) : (
          <form
            className="mt-6"
            autoComplete="off"
            onSubmit={handleSubmit(add)}
          >
            <label>
              New client
              <input placeholder="Client name" {...register("name")} />
            </label>
            {errors.name && <p role="alert">{errors.name.message}</p>}
            <button className="quiet mt-3">
              <Plus />
              Add client
            </button>
          </form>
        )}
      </div>
      <div className="card">
        <h2>{client}</h2>
        <p>
          Choose the cutoff for DTR processing. Existing master dates stay
          unchanged.
        </p>
        {period}
      </div>
    </div>
  );
}

function Roster({ master, calendar, edit, locked, canPay }) {
  const [query, search] = useState(""),
    [filter, choose] = useState("all"),
    [offset, move] = useState(0);
  const days = master.days.slice(offset, offset + 7);
  const byId = new Map([...master.people].map(([id]) => [id, new Map()]));
  for (const row of master.entries) byId.get(row.id).set(row.date, row);
  const employees = [...master.people]
    .map(([id, p]) => {
      const shifts = byId.get(id);
      const count = [...shifts.values()].filter((r) => r.scheduled).length;
      return { id, p, shifts, count };
    })
    .filter(
      ({ id, p, count }) =>
        (id + " " + p.name + " " + p.position)
          .toLowerCase()
          .includes(query.trim().toLowerCase()) &&
        (filter === "all" || (filter === "rate" ? issue(p) : !count)),
    );
  return (
    <div className="mg-panel">
      <div className="mg-toolbar">
        <label className="mg-search">
          <Search />
          <input
            aria-label="Find employee"
            type="search"
            placeholder="Search name, ID or position"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select
          aria-label="Employee filter"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="all">All employees</option>
          {canPay && <option value="rate">Check daily rate</option>}
          <option value="empty">No shifts assigned</option>
        </select>
        {calendar ? (
          <div className="flex items-center gap-2">
            <button
              className="plain"
              aria-label="Previous dates"
              disabled={!offset}
              onClick={() => move(offset - 7)}
            >
              <ChevronLeft />
            </button>
            <b>
              {dayLabel.format(new Date(days[0]))} –{" "}
              {dayLabel.format(new Date(days.at(-1)))}
            </b>
            <button
              className="plain"
              aria-label="Next dates"
              disabled={offset + 7 >= master.days.length}
              onClick={() => move(offset + 7)}
            >
              <ChevronRight />
            </button>
          </div>
        ) : (
          <em>
            {employees.length} of {master.people.size} shown
          </em>
        )}
      </div>
      <div
        className="mg-table"
        role="region"
        aria-label={calendar ? "Shift calendar" : "Employee directory"}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              {calendar
                ? days.map((d) => (
                    <th key={d}>
                      {weekLabel.format(new Date(d))}
                      <em>{dayLabel.format(new Date(d))}</em>
                    </th>
                  ))
                : [
                    "Position",
                    "Scheduled days",
                    ...(canPay ? ["Daily rate", "Rate status"] : []),
                  ].map((h) => <th key={h}>{h}</th>)}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {employees.map(({ id, p, count, shifts }) => (
              <tr key={id}>
                <td>
                  <button
                    className="plain mg-person"
                    disabled={locked}
                    onClick={() => edit(id)}
                  >
                    <span aria-hidden="true">
                      {p.name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w[0])
                        .join("")
                        .toUpperCase()}
                    </span>
                    <span>
                      {p.name}
                      <em>{id}</em>
                    </span>
                  </button>
                </td>
                {calendar ? (
                  days.map((d) => {
                    const r = shifts.get(d);
                    return (
                      <td key={d}>
                        <button
                          className={r.scheduled ? "mg-shift" : "plain"}
                          aria-label={"Edit schedule " + id + " " + d}
                          disabled={locked}
                          onClick={() => edit(id, d)}
                        >
                          {r.scheduled ? r.schedule : r.remark || "Assign"}
                        </button>
                        {r.scheduled && r.remark && <em>{r.remark}</em>}
                      </td>
                    );
                  })
                ) : (
                  <>
                    <td>{p.position || "—"}</td>
                    <td>
                      {count} / {master.days.length}
                    </td>
                    {canPay && (
                      <>
                        <td>
                          {validDailyRate(p.rate)
                            ? Number(p.rate).toLocaleString("en-PH", {
                                style: "currency",
                                currency: "PHP",
                              })
                            : "—"}
                        </td>
                        <td>
                          <span
                            className={
                              "mg-tag " + (issue(p) ? "attention" : "")
                            }
                          >
                            {issue(p)
                              ? p.check || "Check rate"
                              : "Rate entered"}
                          </span>
                        </td>
                      </>
                    )}
                  </>
                )}
                <td>
                  <button
                    className="plain link"
                    aria-label={"Edit employee " + id}
                    disabled={locked}
                    onClick={() => edit(id)}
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
      {!employees.length && (
        <p className="text-center p-3">No employees match these filters.</p>
      )}
      <div className="mg-caption">
        {calendar
          ? "Choose a day to edit that shift. +1 means the shift ends the next day."
          : "Select an employee to edit their profile, rate and shifts."}
      </div>
    </div>
  );
}

function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="mg-panel mg-empty">
      <div className="mg-mark">
        <Icon />
      </div>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

// Compare editable content only. Navigation, filters and file names aren't edits.
function cutoffSnapshot({ master, settings, result, decisions, payRules }) {
  const { cutoff, anchor, through, grace, otStep } = settings;
  const { Employees, Schedules } = masterSheets(master, "");
  return JSON.stringify([
    cutoff,
    anchor,
    through,
    grace,
    otStep,
    Employees,
    Schedules,
    result?.punches,
    result?.deviceSheet,
    // Employee edits can renumber source lines. Compare decisions by shift.
    result?.rows
      .filter((r) => decisions.has(r.line))
      .map((r) => [r.id, r.date, decisions.get(r.line)]),
    payRules && [
      payRules.hours,
      payRules.multiplier,
      payRules.shortBreak,
      payRules.longBreak,
    ],
  ]);
}

export function Management(props) {
  const {
    workspace,
    settings,
    logo,
    client,
    clients,
    switchClient,
    shifts,
    logs,
    run,
    busy,
    lock,
    error,
    blocked,
    goBack,
    clear,
    help,
    resetReview,
    onExport,
    upload,
    saveMaster,
    range,
    cutoff,
    period,
    rules,
    process,
    fileInput,
    mapper,
    templates,
    dismissError,
  } = props;
  const canPay = !workspace || workspace.isAdmin;
  const links = workspace ? nav.filter(([name]) => name !== "Clients") : nav;
  const payRef = useRef(null);
  const [page, change] = useState(
      workspace?.saved?.run ? "DTR processing" : "Employees",
    ),
    [editing, edit] = useState(null),
    [message, notify] = useState(""),
    [downloadError, fail] = useState("");
  const [decisions, decide] = useState(
    () => workspace?.saved?.decisions || new Map(),
  );
  const input = useRef();
  const master = shifts?.master;
  const data = run?.result;
  const records = !!(logs || shifts || blocked);
  const ot = data?.rows.filter((r) => r.rawOT > 0) || [];
  const pending = ot.filter((r) => !decisions.has(r.line)).length;
  const scheduled = master?.entries.filter((r) => r.scheduled).length || 0;
  const dates = master ? master.days[0] + " – " + master.days.at(-1) : "";
  const canCreate = !!(
    master ||
    (range && (!range.from || newDates(range).length))
  );
  const calendar = page === "Schedules",
    directory = page === "Employees" || calendar;
  const reviewPage = ["DTR processing", "Overtime", "Reports"].includes(page);
  function go(next) {
    if (busy) return;
    change(next);
    dismissError();
    notify("");
    fail("");
    window.scrollTo(0, 0);
  }
  const [ask, confirmation] = useConfirmation();
  function cutoffValues() {
    return {
      master,
      settings: settings(),
      result: data,
      decisions,
      payRules: data ? payRef.current?.pay?.rules : null,
    };
  }
  const [baseline, markSaved] = useState(
    () =>
      workspace &&
      cutoffSnapshot({
        master,
        settings: settings(),
        result: data,
        decisions,
        payRules: workspace.saved?.payRules,
      }),
  );
  function returnToCutoffs() {
    if (busy) return;
    const pendingImport = logs && !data;
    const invalidPay = data && payRef.current?.enabled && !payRef.current.pay;
    if (
      !pendingImport &&
      !invalidPay &&
      baseline === cutoffSnapshot(cutoffValues())
    )
      return workspace.close();
    ask({
      title: "Discard unsaved changes?",
      description:
        "Returning to cutoffs will discard your unsaved changes for " +
        client +
        ".",
      cancel: "Keep editing",
      action: "Discard changes",
      onConfirm: workspace.close,
    });
  }
  function restart() {
    if (busy || workspace?.locked) return;
    function reset() {
      decide(new Map());
      resetReview();
    }
    if (!data) return reset();
    ask({
      title: "Return to inputs?",
      description:
        "This clears the current review, OT decisions and pay options. Employees and files stay in this tab.",
      action: "Return to inputs",
      onConfirm: reset,
    });
  }
  async function saveCutoff() {
    if (!workspace || busy || !master) return;
    notify("");
    fail("");
    if (logs && !data)
      return fail(
        "Process the selected punches or remove the file before saving.",
      );
    if (data && payRef.current?.enabled && !payRef.current?.pay)
      return fail("Check the pay settings in Reports before saving.");
    const outside =
      range?.from &&
      (master.days[0] < range.from || master.days.at(-1) > range.to);
    if (outside || data?.imported > data?.scans.length)
      return ask({
        title: "Save dates outside this cutoff?",
        description:
          "This saves all employee schedules and processed punches, including dates outside the report. Use a smaller import to exclude them.",
        action: "Save all dates",
        destructive: false,
        onConfirm: persist,
      });
    await persist();
  }
  async function persist() {
    lock(true);
    try {
      const values = cutoffValues();
      const snapshot = cutoffSnapshot(values);
      await workspace.save(values);
      markSaved(snapshot);
      notify("Cutoff saved. Later edits need another save.");
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  async function download() {
    lock(true);
    fail("");
    try {
      await saveBook(
        "Employee-Master-" + master.days[0] + "-" + master.days.at(-1),
        masterSheets(master, client),
      );
      notify("Download started. Keep the master private.");
    } catch {
      fail("Unable to download the master. Try again.");
    } finally {
      lock(false);
    }
  }
  const startEdit = (id, date) => {
    notify("");
    edit({ id, date });
  };
  const link = (label, target, primary = true) => (
    <button
      className={primary ? "primary" : "quiet"}
      disabled={busy}
      onClick={() => go(target)}
    >
      {label}
      <ArrowRight />
    </button>
  );
  const add = (
    <button
      className="primary"
      disabled={busy || !!run || !canCreate}
      onClick={() => startEdit("")}
    >
      <UserPlus />
      Add employee
    </button>
  );
  const importButton = (
    <button disabled={busy || !range} onClick={() => input.current.click()}>
      <Upload />
      Import master
    </button>
  );
  const saveButton = (
    <button disabled={busy} onClick={download}>
      <Download />
      Download master
    </button>
  );
  const clientPicker = workspace ? (
    <strong className="truncate max-w-40">{client}</strong>
  ) : (
    <select
      aria-label="Client"
      disabled={records || busy}
      value={client}
      onChange={(e) => switchClient(e.target.value)}
    >
      {clients.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
  const navEntry = ([name, Icon]) => (
    <>
      <Icon />
      {name}
      {name === "Overtime" && pending > 0 && (
        <span className="mg-count">{pending}</span>
      )}
    </>
  );
  const readonly =
    !!run && (directory || page === "Clients" || page === "Settings");
  const periodBox = (
    <fieldset disabled={!!run || busy} className="mg-range">
      {period}
    </fieldset>
  );
  const count = master?.people.size || 0;
  return (
    <div className="management">
      {confirmation}
      <aside className="mg-side">
        <div className="mg-brand">
          <img alt="Tipon" src={logo} />
          <span>{workspace && !canPay ? "Timekeeper" : "Admin"}</span>
        </div>
        <nav aria-label="Management">
          {links.map((item, i) => (
            <React.Fragment key={item[0]}>
              {sections[i] && <div className="mg-section">{sections[i]}</div>}
              <button
                disabled={busy}
                onClick={() => go(item[0])}
                aria-current={page === item[0] ? "page" : undefined}
              >
                {navEntry(item)}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div className="mg-side-foot">
          <LockKeyhole />{" "}
          <strong>{workspace ? "Staff access" : "Session only"}</strong>
          <em>
            {workspace
              ? "Save your cutoff before leaving."
              : "Download your changes before closing this tab."}
          </em>
        </div>
      </aside>
      <div className="min-w-0">
        <div className="mg-top">
          <Menu.Root>
            <Menu.Trigger
              className="plain mg-mobile"
              aria-label="Open navigation"
            >
              <MenuIcon />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="menu" align="start" sideOffset={6}>
                {links.map((item) => (
                  <Menu.Item
                    disabled={busy}
                    key={item[0]}
                    onSelect={() => go(item[0])}
                  >
                    {navEntry(item)}
                  </Menu.Item>
                ))}
                {!workspace && (
                  <Menu.Item disabled={busy || !!run} onSelect={goBack}>
                    <ArrowLeft /> Quick import
                  </Menu.Item>
                )}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
          {workspace && (
            <button
              className="plain link shrink-0 text-sm"
              aria-label="Back to cutoffs"
              disabled={busy}
              onClick={returnToCutoffs}
            >
              <ArrowLeft aria-hidden="true" />
              <span className="mg-desktop">Back to cutoffs</span>
              <span className="mg-mobile">Cutoffs</span>
            </button>
          )}
          <div
            className={
              workspace
                ? "mg-client-picker mr-auto ml-1 border-l border-slate-200 pl-3 text-slate-700!"
                : "mg-client-picker"
            }
          >
            <Building2
              className={workspace ? "max-[400px]:hidden" : undefined}
            />
            {clientPicker}
          </div>
          <div className="mg-tools">
            {!workspace && (
              <button
                className="plain mg-desktop"
                disabled={busy || !!run}
                onClick={goBack}
              >
                <ArrowLeft /> Quick import
              </button>
            )}
            <button className="plain" aria-label="File guide" onClick={help}>
              <CircleHelp />
            </button>
            {workspace ? (
              <button
                aria-label="Save cutoff"
                className="primary"
                disabled={
                  busy || !master || !!run?.deviceMaster || workspace.locked
                }
                onClick={saveCutoff}
              >
                <Save />
                <span>Save cutoff</span>
              </button>
            ) : (
              <button
                aria-label="Clear session"
                disabled={busy}
                onClick={clear}
              >
                <RotateCcw />
                <span>Clear session</span>
              </button>
            )}
          </div>
        </div>
        <main className="mg-main">
          <div className="mg-heading">
            <div>
              <div className="mg-kicker">
                {client} <span>/</span>{" "}
                {workspace && !canPay ? "Timekeeping" : "Administration"}
              </div>
              <h1>
                {page}
                {directory && master && (
                  <span className="mg-pill">{count}</span>
                )}
              </h1>
              {dates && <em>Master dates · {dates}</em>}
            </div>
            {directory && !blocked && (
              <div className="mg-actions">
                {master ? saveButton : importButton}
                {add}
              </div>
            )}
          </div>
          {blocked ? (
            <Empty
              title="Finish your current import"
              icon={FileSpreadsheet}
              action={
                <button className="primary" onClick={goBack}>
                  Return to quick import
                </button>
              }
            >
              Remove the schedule-only file, register or output template before
              managing employee records.
            </Empty>
          ) : (
            <>
              {workspace && master && !workspace.locked && (
                <p>
                  Saving stores the entire employee master
                  {canPay ? ", including rates," : ""} and all processed punches
                  for {client}. Cutoff dates only filter the report.
                </p>
              )}
              {workspace?.locked && (
                <p role="status">
                  An admin has reviewed this cutoff. Only admins can make
                  further changes.
                </p>
              )}
              {readonly && !workspace?.locked && (
                <div className="mg-banner">
                  <span>
                    Inputs are locked during review. Return to inputs to make
                    changes.
                  </span>
                  <button disabled={busy} onClick={restart}>
                    Return to inputs
                  </button>
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              {downloadError && <p role="alert">{downloadError}</p>}
              {message && (
                <p role="status">
                  <Check />
                  {message}
                </p>
              )}
              {directory && (
                <>
                  {!master && (
                    <input
                      hidden
                      ref={input}
                      type="file"
                      accept=".xlsx"
                      disabled={busy || !range}
                      aria-label="Employee master file"
                      onChange={(e) => {
                        if (e.target.files.length) upload(e.target.files, true);
                        e.target.value = "";
                      }}
                    />
                  )}
                  {master ? (
                    <>
                      <Roster
                        key={page}
                        master={master}
                        calendar={calendar}
                        edit={startEdit}
                        canPay={canPay}
                        locked={busy || !!run}
                      />
                      <div className="line mt-5">
                        <em>
                          {workspace
                            ? "Save cutoff to keep employee and schedule changes."
                            : shifts.changed
                              ? "Unsaved changes in this tab. Download the master to keep them."
                              : "This directory includes every date in the master."}
                        </em>
                        {link("Process DTR", "DTR processing")}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mg-welcome">
                        <div className="mg-kicker">
                          {calendar ? "Shift calendar" : "Employee directory"}
                        </div>
                        <h2>
                          {calendar
                            ? "Set up your shifts"
                            : "Start with one employee"}
                        </h2>
                        <p>
                          {workspace
                            ? "Enter an employee’s biometric ID and scheduled shift, or import the team’s Excel master."
                            : "Add your own biometric ID, daily rate and shift to try a single workday. Or import an Excel master with your whole team."}
                        </p>
                      </div>
                      <div className="manage-pair">
                        <div className="card">
                          <h2>
                            <CalendarDays /> Schedule dates
                          </h2>
                          {periodBox}
                          <p>
                            {cutoff === "Full file"
                              ? "Choose a work date when adding the first employee. Imported masters keep all their dates."
                              : "A new master will use these dates. For an imported master, this cutoff filters the DTR."}
                          </p>
                          {!canCreate && (
                            <p role="alert">
                              Choose a valid cutoff of up to 10,049 dates.
                            </p>
                          )}
                        </div>
                        <div className="card">
                          <h2>
                            <FileSpreadsheet /> Import from Excel
                          </h2>
                          <p>
                            Use a workbook with Employees and Schedules sheets.
                            Keep employee IDs identical to the biometric logs.
                          </p>
                          {templates}
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
              {page === "Overview" && (
                <>
                  <div className="mg-welcome">
                    <div className="mg-kicker">Current session</div>
                    <h2>{client} timekeeping</h2>
                    <p>
                      {count} {count === 1 ? "employee" : "employees"} ·{" "}
                      {scheduled} scheduled shifts
                      {data
                        ? " · " + data.scans.length + " scans in this cutoff"
                        : ""}
                    </p>
                  </div>
                  <div className="manage-pair">
                    <div className="card">
                      <h2>Attendance review</h2>
                      <p>
                        {data
                          ? data.rows.filter((r) => r.hold).length +
                            " held shifts · " +
                            data.rows.filter((r) =>
                              needsAttention(r, run.config.grace),
                            ).length +
                            " records with exceptions or OT."
                          : master
                            ? "Import punches to check attendance against your schedules."
                            : "Add employees and shifts to start reviewing attendance."}
                      </p>
                      {master
                        ? link(
                            data ? "Review attendance" : "Process DTR",
                            "DTR processing",
                          )
                        : link("Manage employees", "Employees")}
                    </div>
                    <div className="card">
                      <h2>Overtime</h2>
                      <p>
                        {data
                          ? pending +
                            " pending · " +
                            [...decisions.values()].filter(Boolean).length +
                            " approved · " +
                            [...decisions.values()].filter((v) => !v).length +
                            " rejected"
                          : "Overtime requests appear after processing punches."}
                      </p>
                      {link("Review overtime", "Overtime", false)}
                    </div>
                  </div>
                </>
              )}
              {page === "Clients" && (
                <Clients
                  client={client}
                  clients={clients}
                  switchClient={switchClient}
                  locked={records || busy}
                  period={periodBox}
                />
              )}
              {page === "Settings" && (
                <div className="card">
                  <h2>Attendance rules</h2>
                  <p>
                    These settings apply to {client} for this cutoff.{" "}
                    {canPay &&
                      "Configure gross pay and unpaid breaks in Reports after processing punches."}
                  </p>
                  <fieldset className="mg-range" disabled={busy || !!run}>
                    {rules}
                  </fieldset>
                </div>
              )}
              {reviewPage &&
                !data &&
                (page !== "DTR processing" ? (
                  <Empty
                    title="No processed cutoff yet"
                    icon={page === "Reports" ? FileChartColumn : Clock3}
                    action={link("Process DTR", "DTR processing")}
                  >
                    {page === "Reports"
                      ? "Review attendance to export the DTR and optional gross pay estimate."
                      : "Process attendance to see eligible overtime and approve or reject each shift."}
                  </Empty>
                ) : mapper ? (
                  <>
                    <button
                      className="plain link mb-3"
                      disabled={busy}
                      onClick={restart}
                    >
                      <ArrowLeft />
                      Return to inputs
                    </button>
                    {mapper}
                  </>
                ) : !master ? (
                  <Empty
                    title="Add employee records first"
                    icon={Users}
                    action={link("Manage employees", "Employees")}
                  >
                    Supply the employee ID and dated shift before matching
                    punches.
                  </Empty>
                ) : (
                  <form className="manage-pair" noValidate onSubmit={process}>
                    <div className="card">
                      <h2>Work dates</h2>
                      <p>
                        {count} {count === 1 ? "employee" : "employees"} ·{" "}
                        {scheduled} scheduled shifts
                      </p>
                      {periodBox}
                      {rules}
                    </div>
                    <div className="card files">
                      <h2>Biometric punches</h2>
                      <p>
                        {count === 1
                          ? "Import just this employee’s punches. A file with Employee ID and Timestamp columns works."
                          : "Import the device export with matching employee IDs."}{" "}
                        Include next-day exits for overnight shifts.
                      </p>
                      {fileInput}
                      <button
                        className="primary next"
                        disabled={busy || !logs || !range}
                      >
                        {logs && !logs.clockLog
                          ? "Match device columns"
                          : "Continue to review"}
                        <ArrowRight />
                      </button>
                    </div>
                  </form>
                ))}
              {data && (
                <div hidden={!reviewPage}>
                  <div className="line mb-4">
                    <button
                      className="plain link"
                      disabled={busy || workspace?.locked}
                      onClick={restart}
                    >
                      <ArrowLeft />
                      Return to inputs
                    </button>
                    {page !== "Reports" &&
                      link("View reports", "Reports", false)}
                  </div>
                  <MasterReview
                    canPay={canPay}
                    saving={busy}
                    payRef={payRef}
                    initialRules={
                      data === workspace?.saved?.run?.result
                        ? workspace.saved.payRules
                        : undefined
                    }
                    data={data}
                    config={run.config}
                    onExport={onExport}
                    section={page}
                    decisions={decisions}
                    decide={decide}
                    onBusy={lock}
                  />
                </div>
              )}
              <div className="mg-note">
                <LockKeyhole />
                {workspace
                  ? "Staff access · Save cutoff before leaving. Excel downloads stay on this device."
                  : "Session only · Download changes before closing this tab."}
              </div>
            </>
          )}
        </main>
      </div>
      {editing && (
        <EmployeeEditor
          canPay={canPay}
          id={editing.id}
          focusDate={editing.date}
          client={client}
          range={range}
          master={master}
          save={saveMaster}
          close={() => edit(null)}
        />
      )}
    </div>
  );
}
