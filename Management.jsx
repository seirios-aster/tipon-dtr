import {
  CalendarNavigation,
  useAssignmentCalendar,
} from "./portal/AssignmentCalendar.jsx";
import { RecordDialog } from "./RecordDialog.jsx";
import { useGrid } from "./Grid.jsx";
import { ShiftAssignment } from "./ShiftAssignment.jsx";
import { shiftChanges } from "./portal/daily.mjs";
import { saveError } from "./portal/saveError.mjs";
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
  ClipboardCheck,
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
  CloudCheck,
  CloudAlert,
  LoaderCircle,
  Search,
  Settings2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { EmployeeEditor } from "./Admin.jsx";
import { MasterReview } from "./MasterReview.jsx";
import { newDates, masterSheets, editShift } from "./admin.mjs";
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
function Clients({
  client,
  clients,
  switchClient,
  renameClient,
  locked,
  period,
}) {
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
        <h2>
          <Building2 aria-hidden="true" /> Client directory
        </h2>
        <p>
          Switch clients before loading records. Clear the session to remove all
          clients and files you added.
        </p>
        {locked ? (
          <p>Client selection is locked while files or employees are loaded.</p>
        ) : (
          <form
            className="client-create"
            autoComplete="off"
            onSubmit={handleSubmit(add)}
          >
            <label>
              New client
              <input
                aria-invalid={!!errors.name}
                placeholder="Client name"
                {...register("name")}
              />
            </label>
            <button className="quiet">
              <Plus />
              Add client
            </button>
            {errors.name && <small role="alert">{errors.name.message}</small>}
          </form>
        )}
        {clients.map((c) => (
          <div className="mg-client" key={c}>
            <Building2 />
            <strong>{c}</strong>
            {c === client ? (
              <>
                <span className="mg-tag">Active</span>
                <RecordDialog
                  original={c}
                  busy={locked}
                  demo
                  add={(name, fail) => {
                    if (
                      clients.some(
                        (other) =>
                          other !== c &&
                          other.toLowerCase() === name.toLowerCase(),
                      )
                    ) {
                      fail("That client already exists.");
                      return false;
                    }
                    renameClient(name);
                    return true;
                  }}
                />
              </>
            ) : (
              <button disabled={locked} onClick={() => switchClient(c)}>
                Select
              </button>
            )}
          </div>
        ))}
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

function AssignmentCell({ row, today, locked, edit }) {
  const { id, date, scheduled, schedule, scheduleId, remark } = row;
  const rest = remark?.trim().toUpperCase() === "RD";
  const kind =
    row.a + row.span >= 1440
      ? "Overnight"
      : row.a < 720
        ? "Morning"
        : "Afternoon";
  const note = rest ? "Rest day (RD)" : remark;
  const details =
    [
      scheduled && kind,
      scheduled && schedule,
      scheduled && scheduleId && "Shift code " + scheduleId,
      note,
    ]
      .filter(Boolean)
      .join(" · ") || "Unassigned";
  return (
    <td className={today ? "today-cell" : undefined}>
      <button
        type="button"
        className="assignment-cell"
        aria-label={"Edit schedule " + id + " " + date}
        aria-description={details}
        title={details}
        disabled={locked}
        onClick={(event) => edit(id, date, event.currentTarget)}
      >
        {scheduled ? (
          <>
            <span className="mg-shift" data-shift={kind}>
              {schedule}
            </span>
            {(scheduleId || remark) && (
              <span className="shift-details">
                {scheduleId && <span>Code {scheduleId}</span>}
                {remark && (
                  <span className={rest ? "rest-badge" : "shift-note"}>
                    {remark}
                  </span>
                )}
              </span>
            )}
          </>
        ) : remark ? (
          <span className={rest ? "rest-badge" : "shift-note"}>{remark}</span>
        ) : (
          <span className="shift-empty">
            <Plus aria-hidden="true" />
            Assign
          </span>
        )}
      </button>
    </td>
  );
}

function Roster({ master, calendar, edit, locked, canPay, staff, view }) {
  const [query, search] = useState(""),
    [filter, choose] = useState("all"),
    [offset, move] = useState(0);
  const Person = calendar ? "div" : "button";
  const days = master.days.slice(offset, offset + 7);
  const scroller = useRef(null);
  React.useLayoutEffect(() => {
    if (!view) return;
    const table = scroller.current;
    const today = table.querySelector("th[aria-current=date]");
    table.scrollLeft = 0;
    if (today)
      table.scrollLeft = Math.max(
        0,
        today.getBoundingClientRect().right -
          table.getBoundingClientRect().right +
          8,
      );
  }, [view?.from, view?.today, view?.jump]);
  const byId = new Map([...master.people].map(([id]) => [id, new Map()]));
  for (const row of master.entries) byId.get(row.id).set(row.date, row);
  const candidates = [...master.people]
    .map(([id, p]) => {
      const shifts = byId.get(id);
      const count = [...shifts.values()].filter((r) => r.scheduled).length;
      return { id, p, shifts, count };
    })
    .filter(
      ({ id, p, count }) =>
        [id, p.memberId, p.name, p.position]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()) &&
        (filter === "all" || (filter === "rate" ? issue(p) : !count)),
    );
  const grid = useGrid(
    candidates,
    [
      ["Employee", (r) => r.p.name + " · " + r.id],
      ...(calendar
        ? days.map((d) => [
            d,
            ({ shifts }) => {
              const r = shifts.get(d);
              return r.scheduled
                ? [r.schedule, r.scheduleId, r.remark]
                    .filter(Boolean)
                    .join(" · ")
                : r.remark || "Unassigned";
            },
            null,
            <>
              {view?.today === d ? (
                <span>Today · {weekLabel.format(new Date(d))}</span>
              ) : (
                weekLabel.format(new Date(d))
              )}
              <em>{dayLabel.format(new Date(d))}</em>
            </>,
          ])
        : [
            ...(staff ? [["Member ID", (r) => r.p.memberId]] : []),
            ["Position", (r) => r.p.position],
            ["Scheduled days", (r) => r.count, "number"],
            ...(canPay
              ? [
                  [
                    "Daily rate",
                    ({ p }) => (validDailyRate(p.rate) ? Number(p.rate) : null),
                    "number",
                  ],
                  [
                    "Rate status",
                    ({ p }) =>
                      issue(p) ? p.check || "Check rate" : "Rate entered",
                  ],
                ]
              : []),
            ["Actions", null],
          ]),
    ],
    { currentDate: view?.today },
  );
  const employees = grid.rows;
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
          {canPay && !calendar && (
            <option value="rate">Check daily rate</option>
          )}
          <option value="empty">No shifts assigned</option>
        </select>
        {calendar && !view ? (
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
      {grid.chips}
      <div
        ref={scroller}
        className={calendar ? "mg-table assignment-table" : "mg-table"}
        role="region"
        aria-label={calendar ? "Shift calendar" : "Employee directory"}
        tabIndex={0}
      >
        <table>
          {grid.header}
          <tbody>
            {employees.map(({ id, p, count, shifts }) => (
              <tr key={id}>
                <td>
                  <Person
                    className="plain mg-person items-center"
                    {...(calendar
                      ? {}
                      : { disabled: locked, onClick: () => edit(id) })}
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
                      <em>
                        {staff ? "Biometric No. " : ""}
                        {id}
                      </em>
                      {staff && calendar && p.memberId && (
                        <em>Member ID {p.memberId}</em>
                      )}
                    </span>
                  </Person>
                </td>
                {calendar ? (
                  days.map((d) => (
                    <AssignmentCell
                      key={d}
                      row={shifts.get(d)}
                      today={view?.today === d}
                      locked={locked}
                      edit={edit}
                    />
                  ))
                ) : (
                  <>
                    {staff && <td>{p.memberId || "—"}</td>}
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
                {!calendar && (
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
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!employees.length && (
        <p className="text-center p-3">No employees match these filters.</p>
      )}
      <div className="mg-caption">
        {calendar ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {["Morning", "Afternoon", "Overnight"].map((kind) => (
              <span key={kind} className="shift-key" data-shift={kind}>
                {kind}
                {kind === "Overnight" && " (+1)"}
              </span>
            ))}
            <span>
              <span className="rest-badge">RD</span> Rest day
            </span>
            <span className="sm:ml-auto">
              {locked
                ? "Shifts are locked during review."
                : "Choose a day to edit its shift."}
            </span>
          </div>
        ) : (
          "Select an employee to edit their profile, rate and shifts."
        )}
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

const payKey = (rules) =>
  JSON.stringify(rules || null, [
    "hours",
    "multiplier",
    "shortBreak",
    "longBreak",
  ]);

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
    dismissError,
  } = props;
  const canPay = !workspace || workspace.isAdmin;
  const sections = {
    Overview: "Workspace",
    "DTR processing": "Timekeeping",
    [workspace ? "Settings" : "Clients"]: "Configuration",
  };
  const links = workspace ? nav.filter(([name]) => name !== "Clients") : nav;
  const permissions = workspace?.permissions;
  const requests = workspace?.period?.requests || [];
  const openRequests = new Set(
    requests
      .filter((q) => !q.archived && q.status === "Pending")
      .map((q) => q.employee_id + "@" + q.work_date),
  );
  if (
    permissions &&
    (permissions.can_track || permissions.can_review || permissions.can_audit)
  )
    links.splice(4, 0, ["Corrections", ClipboardCheck]);

  const [page, change] = useState(
      links.some(([name]) => name === workspace?.page)
        ? workspace.page
        : workspace?.saved?.run || workspace?.processing
          ? "DTR processing"
          : "Employees",
    ),
    [editing, edit] = useState(null),
    [message, notify] = useState(""),
    [downloadError, fail] = useState("");
  const [decisions, decide] = useState(
    () => workspace?.saved?.decisions || new Map(),
  );
  // Keep only navigation handles on this history entry. Recheck staff access
  // and retrieve the actual records from the server on every refresh.
  React.useEffect(() => {
    if (workspace)
      history.replaceState(
        { client: workspace.client.id, period: workspace.period?.id, page },
        "",
      );
  }, [workspace?.client.id, workspace?.period?.id, page]);
  const input = useRef();
  const view = useAssignmentCalendar(
    page === "Schedules" && workspace && !run && !workspace.period
      ? workspace.roster
      : null,
    client,
  );
  const master = view ? view.master : shifts?.master;
  const events = workspace?.period?.corrections;
  const data = React.useMemo(
    () =>
      workspace
        ? workspace.applyCorrections(run?.result, events, run?.config?.otStep)
        : run?.result,
    [run, events, workspace?.applyCorrections],
  );
  const records = !!(logs || shifts || blocked);
  const ot = data?.rows.filter((r) => r.rawOT > 0) || [];
  const pending = ot.filter((r) => !decisions.has(r.line)).length;
  const scheduled = master?.entries.filter((r) => r.scheduled).length || 0;
  const dates = master ? master.days[0] + " – " + master.days.at(-1) : "";
  const canCreate = !!(
    master ||
    (range && (!range.from || newDates(range).length))
  );
  const ScheduleView =
    workspace && page === "Schedules" ? workspace.ScheduleTabs : React.Fragment;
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
  const [issueText, problem] = useState("");
  const initialPay = payKey(workspace?.saved?.payRules);
  const [pay, setPay] = useState(initialPay);
  const [savedPay, markPay] = useState(initialPay);
  const { grace, otStep } = settings();
  const timeKey = JSON.stringify([grace, otStep]);
  const [savedTime, markTime] = useState(timeKey);
  const timeChanged = workspace && timeKey !== savedTime;
  const payChanged = workspace && data && pay !== savedPay;
  const unsaved = !!(timeChanged || payChanged);
  const valid =
    (!timeChanged || (Number.isInteger(grace) && grace >= 0 && grace <= 60)) &&
    (!payChanged || pay !== undefined);
  const processedFile = useRef(workspace?.saved?.logs);
  React.useEffect(() => {
    if (data) processedFile.current = logs;
  }, [data, logs]);
  const pendingFile = logs && !data && logs !== processedFile.current;
  const [writing, write] = useState(false);
  const pendingRules = unsaved && valid && !issueText;
  const [pendingOT, setOT] = useState(null);
  const dirty = !!(
    unsaved ||
    writing ||
    pendingFile ||
    pendingOT ||
    editing ||
    busy
  );
  React.useEffect(() => {
    if (!workspace || !dirty) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [!!workspace, dirty]);

  // Only one write may advance a cutoff revision at a time. A failed
  // request keeps its edit visible until the user retries or leaves.
  React.useEffect(() => {
    if (!workspace || busy || issueText || (!pendingRules && !pendingOT))
      return;
    const timer = setTimeout(
      async () => {
        lock(true);
        write(true);
        try {
          if (pendingOT) {
            await workspace.review(pendingOT.change);
            decide(pendingOT.next);
            setOT(null);
          } else if (payChanged) {
            await workspace.review({ rules: JSON.parse(pay) });
            markPay(pay);
          } else {
            await workspace.timeRules(grace, otStep);
            markTime(timeKey);
          }
        } catch (e) {
          problem(saveError(e));
        } finally {
          write(false);
          lock(false);
        }
      },
      pendingOT ? 0 : 300,
    );
    return () => clearTimeout(timer);
  }, [
    busy,
    issueText,
    pendingOT,
    pendingRules,
    pay,
    timeKey,
    savedTime,
    savedPay,
  ]);
  function chooseOT(next) {
    if (!workspace) return decide(next);
    if (busy || pendingOT || issueText) return;
    const row = ot.find((r) => decisions.get(r.line) !== next.get(r.line));
    if (row)
      setOT({
        next,
        change: {
          employee: row.id,
          date: row.date,
          approved: next.get(row.line) ?? null,
          minutes: row.rawOT,
        },
      });
  }
  function returnToClients() {
    if (busy || pendingRules || (pendingOT && !issueText)) return;
    if (!dirty) return workspace.close();
    ask({
      title: "Discard unsaved changes?",
      description: pendingFile
        ? "The selected file hasn’t been processed. Saved records will stay in place."
        : "Some edits haven’t been saved. Returning will discard them.",
      cancel: "Keep editing",
      action: "Discard changes",
      onConfirm: workspace.close,
    });
  }
  function restart(employee) {
    if (busy || workspace?.locked) return;
    function reset() {
      notify("");
      decide(new Map());
      markPay("null");
      setPay("null");
      setOT(null);
      problem("");
      if (employee != null) {
        go("DTR processing");
        resetReview(employee);
      } else resetReview();
    }
    if (!data || (workspace && !dirty)) return reset();
    ask({
      title: "Return to inputs?",
      description: workspace
        ? "Unsaved review changes will be lost. Your last saved review stays available until you process a replacement."
        : "This clears the current review, OT decisions and pay options. Employees and files stay in this tab.",
      action: "Return to inputs",
      onConfirm: reset,
    });
  }
  async function persistEmployee(updated, id) {
    if (!workspace) return saveMaster(updated);
    try {
      write(true);
      await workspace.updateRoster(updated, id);
      notify("Employee saved.");
    } catch (e) {
      throw Error(saveError(e));
    } finally {
      write(false);
    }
  }
  const saving = writing || pendingRules || (pendingOT && !issueText) || busy;
  const status =
    issueText || !valid || (workspace && error)
      ? "Not saved"
      : saving
        ? "Saving…"
        : pendingFile
          ? "File pending"
          : "Saved";
  async function download() {
    lock(true);
    fail("");
    try {
      const sheets = masterSheets(master, client);
      if (!canPay)
        sheets.Employees = sheets.Employees.map((row) => [
          ...row.slice(0, 4),
          row[6] || "",
        ]);
      await saveBook(
        master
          ? "Employee-Master-" + master.days[0] + "-" + master.days.at(-1)
          : "Employee-Master-Template",
        sheets,
      );
      notify(
        master
          ? "Download started. Keep the master private."
          : "Blank template downloaded. Fill in both sheets, then upload the workbook.",
      );
    } catch {
      fail("Unable to download the master. Try again.");
    } finally {
      lock(false);
    }
  }
  const startEdit = (id, date, trigger) => {
    notify("");
    edit({
      id,
      date,
      trigger,
      row: date && master.entries.find((r) => r.id === id && r.date === date),
    });
  };
  const link = (label, target, primary = true) => (
    <button
      type="button"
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
      disabled={busy || !!run || !canCreate || !!props.rosterProblem || !range}
      onClick={() => startEdit("")}
    >
      <UserPlus />
      Add employee
    </button>
  );
  const importButton = (
    <button
      className={master ? undefined : "primary"}
      disabled={busy || !range}
      onClick={() => input.current.click()}
    >
      <Upload />
      {master ? "Import master" : "Upload workbook"}
    </button>
  );
  const saveButton = (
    <button disabled={busy} onClick={download}>
      <Download />
      {workspace ? "Export records" : "Download master"}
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
      {name === "Corrections" && openRequests.size > 0 && (
        <span className="mg-count">{openRequests.size}</span>
      )}
      {name === "Overtime" && pending > 0 && (
        <span className="mg-count">{pending}</span>
      )}
    </>
  );
  const correctionDisabled = !!saving || !!issueText || !valid;
  async function correct(row, change) {
    lock(true);
    try {
      await workspace.correct(change);
      if (["apply", "approve"].includes(change.operation))
        decide((previous) => {
          const next = new Map(previous);
          next.delete(row.line);
          return next;
        });
      const verb = {
        submit: "submitted",
        approve: "approved",
        reject: "rejected",
        withdraw: "withdrawn",
        apply: change.kind === "Undo" ? "undone" : "applied",
      }[change.operation];
      notify(
        "Correction " + verb + " for " + row.name + " · " + row.date + ".",
      );
    } finally {
      lock(false);
    }
  }
  const readonly =
    !!run && (directory || page === "Clients" || page === "Settings");
  const periodBox = (
    <fieldset
      disabled={!!run || busy || !!workspace?.period}
      className="mg-range"
    >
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
          {links.map((item) => (
            <React.Fragment key={item[0]}>
              {sections[item[0]] && (
                <div className="mg-section">{sections[item[0]]}</div>
              )}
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
              ? "Employees and dated shifts save to this client."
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
              aria-label="Back to clients"
              disabled={busy || !!saving}
              onClick={returnToClients}
            >
              <ArrowLeft aria-hidden="true" />
              <span className="mg-desktop">Back to clients</span>
              <span className="mg-mobile">Clients</span>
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
              <div
                role="status"
                className={
                  "save-status inline-flex items-center gap-1.5 text-xs font-medium " +
                  (status === "Saved"
                    ? "text-emerald-800!"
                    : saving
                      ? "text-blue-700!"
                      : "text-amber-900!")
                }
              >
                {status === "Saved" ? (
                  <CloudCheck />
                ) : saving ? (
                  <LoaderCircle className="motion-safe:animate-spin" />
                ) : (
                  <CloudAlert />
                )}
                {status}
              </div>
            ) : (
              <button
                className="danger-action"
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
              {dates && (!workspace || (!calendar && data)) && (
                <em>
                  {workspace ? "Work dates" : "Master dates"} · {dates}
                </em>
              )}
            </div>
            {directory && !blocked && (
              <div className="mg-actions">
                {master && (!workspace || !calendar) && saveButton}
                {workspace && !calendar && !run && !workspace.period && (
                  <workspace.EmployeeImport
                    {...{ workspace, busy, lock }}
                    done={(days) => {
                      dismissError();
                      if (days.length)
                        props.showDates({ from: days[0], to: days.at(-1) });
                      notify(
                        days.length
                          ? "Employees and shifts saved."
                          : "Employees saved. Assign shifts in Schedules.",
                      );
                    }}
                  />
                )}
                {!calendar && add}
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
              {workspace && data && (
                <p>
                  This report uses the schedules and rates at processing time.
                  Changes in the client directory won’t alter it.
                </p>
              )}
              {issueText && (
                <div className="mg-banner">
                  <span role="alert">{issueText}</span>
                  <button onClick={() => problem("")}>Retry save</button>
                </div>
              )}
              {props.notice && <p role="status">{props.notice}</p>}
              {workspace?.locked && (
                <p role="status">
                  This import is protected. Only an admin can replace the
                  biometric file.
                </p>
              )}
              {readonly && !workspace?.locked && (
                <div className="mg-banner">
                  <span>
                    {workspace && calendar
                      ? "This cutoff’s assignments are locked during review. Changes to client shifts won’t affect this cutoff."
                      : "Inputs are locked during review. Return to inputs to make changes."}
                  </span>
                  <button disabled={busy} onClick={() => restart()}>
                    Return to inputs
                  </button>
                </div>
              )}
              {error && (!view || error !== props.rosterProblem) && (
                <p role="alert">{error}</p>
              )}
              {downloadError && <p role="alert">{downloadError}</p>}
              {message && (
                <p role="status">
                  <Check />
                  {message}
                </p>
              )}
              <ScheduleView
                {...(workspace && calendar ? { workspace, busy, lock } : {})}
              >
                {workspace && calendar && !view && dates && (
                  <p className="mb-4">Work dates · {dates}</p>
                )}
                {view && workspace.roster.employees.length > 0 && (
                  <div className="assignment-bar mb-4 flex flex-wrap items-center justify-between gap-3">
                    <CalendarNavigation view={view} />
                    {master && (
                      <workspace.AssignShift
                        workspace={workspace}
                        range={view.range}
                        busy={busy}
                        lock={lock}
                        onApplied={(dates, n, limited, kind) => {
                          if (
                            dates.from !== view.range.from ||
                            dates.to !== view.range.to
                          )
                            view.go({ range: dates, custom: true });
                          notify(
                            n +
                              " " +
                              kind +
                              (n === 1 ? "" : "s") +
                              " saved." +
                              (limited
                                ? " Showing dates through " + dates.to + "."
                                : ""),
                          );
                        }}
                      />
                    )}
                  </div>
                )}
                {directory && (
                  <>
                    {!workspace && !master && (
                      <input
                        hidden
                        ref={input}
                        type="file"
                        accept=".xlsx"
                        disabled={busy || !range}
                        aria-label="Employee master file"
                        onChange={(e) => {
                          if (e.target.files.length)
                            upload(e.target.files, true);
                          e.target.value = "";
                        }}
                      />
                    )}
                    {master ? (
                      <>
                        <Roster
                          staff={!!workspace}
                          key={view ? page : page + dates}
                          view={view}
                          master={master}
                          calendar={calendar}
                          edit={startEdit}
                          canPay={canPay}
                          locked={busy || !!run}
                        />
                        <div className="line mt-5">
                          <em>
                            {workspace
                              ? "Employee and schedule edits save when you submit the form."
                              : shifts.changed
                                ? "Unsaved changes in this tab. Download the master to keep them."
                                : "This directory includes every date in the master."}
                          </em>
                          {workspace && !run && !calendar
                            ? link("Manage schedules", "Schedules")
                            : link("Process DTR", "DTR processing")}
                        </div>
                      </>
                    ) : workspace || calendar ? (
                      view?.problem ? (
                        <p role="alert">{view.problem}</p>
                      ) : !view && props.rosterProblem ? (
                        <div className="card">{periodBox}</div>
                      ) : calendar ? (
                        <Empty
                          title="Add your team first"
                          icon={Users}
                          action={link("Go to employees", "Employees")}
                        >
                          Once you have employees, you can assign shifts across
                          multiple dates.
                        </Empty>
                      ) : (
                        <div className="mg-welcome">
                          <div className="mg-kicker">Employee directory</div>
                          <h2>Set up your team</h2>
                          <p>
                            Add one employee or import a list from Excel. Use
                            the IDs from the biometric device, then assign
                            shifts in Schedules.
                          </p>
                        </div>
                      )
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
                            Add your own biometric ID, daily rate and shift to
                            try a single workday. Or import an Excel master with
                            your whole team.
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
                              Upload an .xlsx file with{" "}
                              <strong>Employees</strong> and{" "}
                              <strong>Schedules</strong> sheets. Enter{" "}
                              <strong className="wrap-anywhere">
                                {client}
                              </strong>{" "}
                              in the Client column and use the IDs from the
                              biometric logs.
                            </p>
                            <p>
                              In Schedules, add one row per employee for each
                              date. Leave shift times blank for days off.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {importButton}
                              <button
                                className="quiet"
                                disabled={busy}
                                onClick={download}
                              >
                                <Download /> Download blank template
                              </button>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </ScheduleView>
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
                  renameClient={props.renameClient}
                  locked={records || busy}
                  period={periodBox}
                />
              )}
              {page === "Settings" && (
                <div className="card">
                  <h2>Attendance rules</h2>
                  <p>
                    {workspace
                      ? "Changes update the default rules for " +
                        client +
                        ". Processed reports keep their original rules. "
                      : "These settings apply to " +
                        client +
                        " for this cutoff. "}
                    {canPay &&
                      "Configure gross pay and unpaid breaks in Reports after processing punches."}
                  </p>
                  <fieldset className="mg-range" disabled={busy || !!run}>
                    {rules}
                  </fieldset>
                </div>
              )}
              {page === "Corrections" &&
                (data ? (
                  <workspace.Requests
                    {...{ requests, data, permissions, events }}
                    disabled={correctionDisabled}
                    onApply={correct}
                    go={() => go("DTR processing")}
                  />
                ) : (
                  <Empty
                    icon={ClipboardCheck}
                    title="Open a processed cutoff"
                    action={link("Process DTR", "DTR processing")}
                  >
                    Choose an existing cutoff from Cutoffs to review requests,
                    or process attendance first.
                  </Empty>
                ))}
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
                      onClick={() => restart()}
                    >
                      <ArrowLeft />
                      Return to inputs
                    </button>
                    {mapper}
                  </>
                ) : props.rosterProblem ? (
                  <div className="card">{periodBox}</div>
                ) : !master ? (
                  <Empty
                    title="Add employee records first"
                    icon={Users}
                    action={link("Manage employees", "Employees")}
                  >
                    Add each employee’s Biometric No. before importing punches.
                    You can assign shifts after upload.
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
                        {workspace
                          ? "Upload punches by Biometric No. Review daily shifts after upload."
                          : count === 1
                            ? "Import just this employee’s punches. A file with Employee ID and Timestamp columns works."
                            : "Import the device export with matching employee IDs."}{" "}
                        Include next-day exits for overnight shifts.
                      </p>
                      {fileInput}
                      <button
                        className="primary next"
                        disabled={
                          busy ||
                          !logs ||
                          !range ||
                          !!saving ||
                          !!issueText ||
                          !valid
                        }
                      >
                        {logs && !logs.clockLog
                          ? "Match device columns"
                          : workspace
                            ? "Review daily shifts"
                            : "Continue to review"}
                        <ArrowRight />
                      </button>
                      {props.outage && scheduled > 0 && (
                        <button
                          type="button"
                          className="plain link mt-2"
                          disabled={
                            busy || !range || !!saving || !!issueText || !valid
                          }
                          onClick={props.outage}
                        >
                          Power outage without scans
                        </button>
                      )}
                    </div>
                  </form>
                ))}
              {data && (
                <div hidden={!reviewPage}>
                  <div className="line mb-4">
                    <button
                      className="plain link"
                      disabled={busy || !!saving || workspace?.locked}
                      onClick={() => restart()}
                    >
                      <ArrowLeft />
                      Return to inputs
                    </button>
                    {page !== "Reports" &&
                      link("View reports", "Reports", false)}
                  </div>
                  <MasterReview
                    canPay={canPay}
                    saving={busy || !!pendingOT || !!issueText}
                    onRules={workspace && canPay ? setPay : undefined}
                    initialRules={
                      run.result === workspace?.saved?.run?.result
                        ? workspace.saved.payRules
                        : undefined
                    }
                    data={data}
                    config={run.config}
                    onExport={onExport}
                    section={page}
                    decisions={decisions}
                    decide={chooseOT}
                    uploads={workspace?.Uploads}
                    reportActions={{
                      daily:
                        !workspace?.locked &&
                        !data.outage &&
                        (run.source || logs?.clockLog)
                          ? restart
                          : null,
                      held: () => go("DTR processing"),
                      requests:
                        openRequests.size &&
                        links.some(([name]) => name === "Corrections")
                          ? () => go("Corrections")
                          : null,
                    }}
                    fillIds={workspace?.fillIds}
                    blockFill={correctionDisabled}
                    corrections={
                      workspace && page === "DTR processing"
                        ? {
                            Action: workspace.Correction,
                            permissions,
                            openRequests,
                            history:
                              permissions.can_audit && events?.length ? (
                                <workspace.CorrectionHistory events={events} />
                              ) : null,
                            disabled: correctionDisabled,
                            onApply: correct,
                          }
                        : null
                    }
                    onBusy={lock}
                  />
                </div>
              )}
              <div className="mg-note">
                <LockKeyhole />
                {workspace
                  ? "Staff access · Excel downloads stay on this device."
                  : "Session only · Download changes before closing this tab."}
              </div>
            </>
          )}
        </main>
      </div>
      {editing?.date ? (
        <ShiftAssignment
          trigger={editing.trigger}
          row={editing.row}
          roster={workspace?.roster}
          close={() => edit(null)}
          save={async (fields, shift) => {
            const { id, date } = editing;
            if (!workspace)
              return saveMaster(editShift(master, client, id, date, fields));
            try {
              write(true);
              await workspace.assign(
                shiftChanges(workspace.roster, [{ id, date, shift, fields }]),
              );
              notify("Schedule saved.");
            } catch (e) {
              throw Error(saveError(e));
            } finally {
              write(false);
            }
          }}
        />
      ) : (
        editing && (
          <EmployeeEditor
            staff={!!workspace}
            canPay={canPay}
            id={editing.id}
            client={client}
            range={range}
            master={master}
            save={persistEmployee}
            close={() => edit(null)}
          />
        )
      )}
    </div>
  );
}
