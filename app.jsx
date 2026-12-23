import { FormDate } from "./DateField.jsx";
import { parseDat } from "./dat.mjs";
import {
  ConfirmationDialog,
  DialogHeading,
  useConfirmation,
} from "./Confirmation.jsx";
import "./portal/validation.mjs";
import { rosterView } from "./portal/roster.mjs";
import { saveError } from "./portal/saveError.mjs";
import { Management } from "./Management.jsx";
import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Users,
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
import { saveBook, readBook, readRegister, registerSheet } from "./excel.mjs";
import { readSchedules } from "./schedule.mjs";
import { cutoffOptions, importRange } from "./cutoff.mjs";
import { FlatReview } from "./flat.jsx";
import { RegisterReview } from "./register.jsx";
import { loadTemplate, templateSchedules } from "./template.mjs";
import { isRawExtract, replayScans, readBiometricReport } from "./rawlogs.mjs";
import { DeviceImport } from "./DeviceImport.jsx";
import { looksUnlabeled, standardLog } from "./device.mjs";
import { MasterReview } from "./MasterReview.jsx";
import { isMaster, readMaster, processMaster } from "./master.mjs";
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
const deviceExample = {
  logs: {
    name: "Sample device.csv",
    sheets: [
      {
        name: "Scans",
        rows: [
          ["Terminal", "Badge No", "Scan date", "Scan time"],
          ["Gate A", "001", "2025-02-03", "07:54:32"],
          ["Gate A", "001", "2025-02-03", "17:45:07"],
          ["Gate B", "002", "2025-02-03", "21:58:10"],
          ["Gate B", "002", "2025-02-04", "06:02:11"],
          ["Gate A", "001", "2025-02-04", "08:02:49"],
        ],
      },
    ],
  },
  master: [
    {
      name: "Employees",
      rows: [
        ["Employee ID", "Name", "Client", "Daily rate (PHP)"],
        ["001", "Sample A", "Froneri", 700],
        ["002", "Sample B", "Froneri", 800],
      ],
    },
    {
      name: "Schedules",
      rows: [
        ["Employee ID", "Date", "Shift start", "Shift end"],
        ["001", "2025-02-03", "08:00", "17:00"],
        ["001", "2025-02-04", "08:00", "17:00"],
        ["002", "2025-02-03", "22:00", "06:00"],
        ["002", "2025-02-04", "", ""],
      ],
    },
  ],
};
const baseClients = ["Froneri"];
const breakMinutes = z.number().int().min(0).max(180);
const schema = z
  .object({
    name: z.string().trim().min(1),
    cutoff: z.enum(cutoffOptions),
    anchor: z.string(),
    through: z.string(),
    grace: z.number().int().min(0).max(60),
    unpaid: breakMinutes,
    otStep: z.number().refine((n) => [1, 15, 30, 60].includes(n)),
  })
  .refine((values) => !!importRange(values), {
    path: ["anchor"],
    message: "Choose a valid cutoff period.",
  });
const defaults = {
  name: "",
  cutoff: "",
  anchor: "",
  through: "",
  grace: 0,
  unpaid: 60,
  otStep: 30,
};
function FileInput({
  isSchedule = false,
  item,
  busy,
  locked,
  onFile,
  remove,
  needsMaster,
}) {
  const disabled = busy || locked;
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
        if (!disabled && !item) setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!disabled && !item) onFile(e.dataTransfer.files);
      }}
    >
      <input
        type="file"
        ref={ref}
        hidden
        aria-label={label}
        accept={isSchedule ? ".csv,.xlsx" : ".dat,.csv,.xlsx"}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.files.length) onFile(e.target.files);
          e.target.value = "";
        }}
      />
      {item ? (
        <>
          <span className="icon">
            <Check aria-hidden="true" />
          </span>
          <div className="file-info">
            <b>{item.name}</b>
            <em>
              {item.master
                ? item.master.people.size +
                  (item.master.people.size === 1
                    ? " employee · "
                    : " employees · ") +
                  item.master.days.length +
                  (item.master.days.length === 1 ? " date" : " dates")
                : item.clockLog
                  ? item.clockLog.length -
                    1 +
                    (item.fromReport
                      ? " scans · RAWLOGS from column G"
                      : " scans · Employee ID and timestamp")
                  : isSchedule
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
            className="plain danger-action"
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
            <b>Employee master &amp; schedules</b>
            <em>
              {needsMaster
                ? "Required · Upload the Excel master with both sheets"
                : "Upload one Excel master or a schedule-only file"}
            </em>
          </div>
          <button
            type="button"
            className="quiet"
            disabled={disabled}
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
          disabled={disabled}
          onClick={() => ref.current.click()}
        >
          <span className="icon">
            {locked ? <LockKeyhole /> : <CloudUpload />}
          </span>
          <b>{locked ? "File import locked" : "Drop biometric logs here"}</b>
          <span>
            {locked
              ? "Select a client and complete the cutoff first."
              : "DAT, Excel (.xlsx) or CSV · Up to 10 MB"}
          </span>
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
            <DialogHeading icon={CircleHelp}>{title}</DialogHeading>
            <Dialog.Close className="plain" aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          <div
            className="modal-body"
            role="region"
            aria-label={title}
            tabIndex={0}
          >
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Guide() {
  return (
    <>
      <h3>Employee records</h3>
      <p>
        Open Admin to add one employee and a work date, or load an Excel master.
        Save each employee, then download the master before closing or clearing
        this tab. Process DTR uses the same records.
      </p>
      <h3>1. Start with one client</h3>
      <p>
        Select a client and choose the cutoff to unlock file import. Select
        Entire file to include all available work dates. Export Excel or CSV
        from the biometric system. Keep employee IDs as text so leading zeros
        survive. All times use Philippine time. Include the next day’s exit for
        overnight shifts.
      </p>
      <h3>2. Match the file format</h3>
      <p>
        <b>DAT files</b> use six tab-separated fields without a header. Verify
        the direction codes in column four before processing.{" "}
        <b>Direct device import</b> uses one row per scan and the employee
        master from Admin. Match the ID and timestamp or separate date and time
        fields. Set the device’s IN and OUT codes if present. Choose Entire file
        and try the device sample to test an overnight shift and a missing
        punch.
      </p>
      <p>
        <b>Froneri two-file import</b> accepts two columns (Employee ID and
        Timestamp) or a standalone A–G report with dated RAWLOGS in column G.
        Use the repeated employee headers from the Froneri example. Upload the
        Excel master under Employee master &amp; schedules. It includes
        Employees and Schedules sheets. No separate schedule or original
        register is needed.
      </p>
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
function Templates({ client }) {
  const [error, fail] = useState("");
  async function download(name, sheets) {
    fail("");
    try {
      await saveBook(name, sheets);
    } catch {
      fail("Could not download the template. Try again.");
    }
  }
  return (
    <>
      {" "}
      {error && <small role="alert">{error}</small>}
      <Menu.Root>
        <Menu.Trigger type="button">
          <Download />
          Templates
          <ChevronDown />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={8} className="menu">
            <Menu.Label className="px-4 py-2 text-xs font-semibold text-slate-600">
              Download · {client || "Froneri"} two-file test
            </Menu.Label>
            <Menu.Item
              onSelect={() =>
                download("Tipon-RAWLOGS", {
                  RAWLOGS: [
                    ["Employee ID", "Timestamp"],
                    ["001", "2025-02-03 08:00:00"],
                    ["001", "2025-02-03 17:45:00"],
                  ],
                })
              }
            >
              <FileSpreadsheet />
              RAWLOGS (.xlsx)
            </Menu.Item>
            <Menu.Item
              onSelect={() =>
                download("Tipon-Employee-Master", {
                  Employees: [
                    [
                      "Employee ID",
                      "Name",
                      "Client",
                      "Position",
                      "Daily rate (PHP)",
                      "Rate check",
                    ],
                    [
                      "001",
                      "Sample Employee",
                      client || "Froneri",
                      "Operator",
                      700,
                      null,
                    ],
                  ],
                  Schedules: [
                    [
                      "Employee ID",
                      "Date",
                      "Shift start",
                      "Shift end",
                      "Department",
                      "Remark",
                    ],
                    ["001", "2025-02-03", "08:00", "17:00", "Production", ""],
                  ],
                })
              }
            >
              <CalendarClock />
              Employee master (.xlsx)
            </Menu.Item>
            <Menu.Separator className="h-px my-1 bg-slate-200" />
            <Menu.Label className="px-4 py-2 text-xs font-semibold text-slate-600">
              Download · Other formats
            </Menu.Label>
            <Menu.Item asChild>
              <a
                href={import.meta.env.BASE_URL + "Tipon-template.xlsx"}
                download
              >
                <FileSpreadsheet />
                Biometric logs (.xlsx)
              </a>
            </Menu.Item>
            <Menu.Item
              onSelect={() =>
                download("Tipon-schedules", { Schedules: scheduleTemplate })
              }
            >
              <CalendarClock />
              Schedules (.xlsx)
            </Menu.Item>
            <Menu.Item asChild>
              <a
                href={
                  "data:text/csv;charset=utf-8," +
                  encodeURIComponent(
                    scheduleTemplate.map((r) => r.join(",")).join("\r\n"),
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
    </>
  );
}
function App({ workspace }) {
  const saved = workspace?.saved;
  const [admin, setAdmin] = useState(
      () => !!workspace || window.location.hash === "#admin",
    ),
    [clients, setClients] = useState(baseClients);
  const preferences = useRef(new Map());
  const [logs, setLogs] = useState(saved?.logs ?? null),
    [sessionShifts, setShifts] = useState(null),
    [template, setTemplate] = useState(null),
    [useRoster, setRoster] = useState(true),
    [run, setRun] = useState(() =>
      saved?.run ? { ...saved.run, snapshot: saved.shifts } : null,
    ),
    [dialog, open] = useState(""),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [notice, note] = useState("");
  const {
    register,
    control,
    setValue,
    watch,
    getValues,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm({
    defaultValues: workspace
      ? {
          ...defaults,
          cutoff: "Full file",
          name: workspace.client.name,
          ...workspace.defaults,
          ...saved?.config,
          ...(workspace.period
            ? {
                cutoff: "Custom",
                anchor: workspace.period.starts,
                through: workspace.period.ends,
              }
            : {}),
        }
      : admin
        ? { ...defaults, name: baseClients[0], cutoff: "Full file" }
        : defaults,
    resolver: zodResolver(schema),
  });
  const [client, cutoff, anchor, through] = watch([
    "name",
    "cutoff",
    "anchor",
    "through",
  ]);
  const selectedRange = importRange({ cutoff, anchor, through });
  const range = workspace?.period
    ? { from: workspace.period.starts, to: workspace.period.ends }
    : selectedRange;
  const directory = React.useMemo(
    () => (workspace ? rosterView(workspace.roster, client, range) : null),
    [workspace?.roster, client, range?.from, range?.to],
  );
  const shifts = workspace
    ? run?.snapshot ||
      (directory.master
        ? { master: directory.master, name: "Client directory" }
        : null)
    : sessionShifts;
  const ready =
    (workspace ? workspace.client.name === client : clients.includes(client)) &&
    !!range;
  const needsDate = !!cutoff && cutoff !== "Full file";
  const active = !!(
    logs ||
    shifts ||
    template ||
    run ||
    isDirty ||
    clients.length > 1
  );
  const needsMaster = !!(logs?.clockLog || logs?.unlabeled);
  const mapDevice = !!(shifts?.master && logs && !logs.clockLog);
  function switchClient(name) {
    if (logs || shifts || template || run || busy) return;
    if (client) preferences.current.set(client, getValues());
    if (!clients.includes(name)) setClients([...clients, name]);
    reset(
      preferences.current.get(name) || {
        ...defaults,
        name,
        cutoff: "Full file",
      },
    );
    fail("");
  }
  function navigate(toAdmin) {
    if (toAdmin) {
      if (!client) setValue("name", clients[0], { shouldDirty: true });
      if (!cutoff) setValue("cutoff", "Full file", { shouldDirty: true });
    }
    setAdmin(toAdmin);
    fail("");
    note("");
    window.scrollTo(0, 0);
  }
  function saveMaster(master) {
    setShifts({
      name: client + " employee master · edited",
      master,
      changed: true,
    });
    if (!breakMinutes.safeParse(getValues("unpaid")).success)
      setValue("unpaid", defaults.unpaid);
    fail("");
    note("");
  }
  const [ask, confirmation] = useConfirmation();
  function removeShifts() {
    function remove() {
      setShifts(null);
      fail("");
    }
    if (!shifts?.changed) return remove();
    ask({
      title: "Remove the edited master?",
      description: "Any changes you haven’t downloaded will be lost.",
      action: "Remove master",
      onConfirm: remove,
    });
  }
  async function startReview(config, result, processingMaster) {
    if (!workspace) {
      setRun({ config, result });
      return;
    }
    async function commit() {
      lock(true);
      fail("");
      try {
        await workspace.process({
          master: processingMaster,
          settings:
            config.range.from && config.cutoff === "Full file"
              ? {
                  ...getValues(),
                  cutoff: "Custom",
                  anchor: config.range.from,
                  through: config.range.to,
                }
              : getValues(),
          result,
        });
        replaced.current = true;
        setRun({
          config,
          result,
          source: run?.daily,
          snapshot: { ...shifts, master: processingMaster },
        });
        window.scrollTo(0, 0);
      } catch (e) {
        fail(saveError(e));
      } finally {
        lock(false);
      }
    }
    const outside = result.imported > result.scans.length;
    const replace = workspace.saved?.run || replaced.current;
    if (replace || outside)
      return ask({
        title: replace
          ? "Replace processed punches?"
          : "Include scans outside this cutoff?",
        description:
          (replace
            ? "This archives any corrections and requests and clears OT decisions and pay options. Verify missing punches and review overtime again after processing. "
            : "") +
          (outside
            ? "All normalized scans in this file will be stored, including those outside the report."
            : ""),
        action: replace ? "Replace and review" : "Include scans",
        destructive: !!replace,
        onConfirm: commit,
      });
    await commit();
  }
  const replaced = useRef(false);
  function start(values, input = logs, assigned = shifts) {
    if (!ready || busy) return;
    if (!input || (input.raw && !template)) {
      fail(
        input?.raw
          ? "Choose the comparison workbook."
          : "Choose a biometric file to start.",
      );
      return;
    }
    const config = {
      ...values,
      code:
        values.name
          .replace(/[^a-z0-9_-]+/gi, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40) || "DTR",
      anchor: ["Weekly", "Biweekly"].includes(values.cutoff)
        ? values.anchor
        : "",
      range: importRange(values),
    };
    try {
      if (workspace && assigned?.master && input.clockLog && !input.outage) {
        setRun({ config, daily: input });
        fail("");
        note("");
        window.scrollTo(0, 0);
        return;
      }
      if (workspace && assigned?.master) {
        const context = rosterView(
          workspace.roster,
          client,
          config.range,
          true,
        );
        if (!context.master)
          throw Error(context.problem || "Check the employee directory.");
        assigned = { ...assigned, master: context.master };
      }
      if (input.unlabeled && !assigned?.master)
        throw Error("Add the employee master to pair device punches.");
      if (assigned?.master && !input.clockLog) {
        setRun({ config, deviceMaster: assigned.master });
        fail("");
        note("");
        window.scrollTo(0, 0);
        return;
      }
      if (input.clockLog) {
        if (!assigned?.master) throw Error("Add the employee master workbook.");
        const result = processMaster(
          input.clockLog,
          assigned.master,
          config,
          input.sourceLines,
          input.directions,
          input.outage,
        );
        if (input.deviceSheet) {
          result.deviceSheet = input.deviceSheet;
          result.labeled = !!input.directions?.some(Boolean);
        }
        startReview(config, result, assigned.master);
        fail("");
        note("");
        window.scrollTo(0, 0);
        return;
      }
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
    if (!ready || busy || (schedule && shifts?.changed)) return;
    fail("");
    note("");
    if (files.length !== 1) {
      fail("Choose one file at a time.");
      return;
    }
    const file = files[0];
    lock(true);
    try {
      if (!schedule && /\.dat$/i.test(file.name)) {
        if (file.size > 10000000) throw Error("Select a DAT file under 10 MB.");
        if (template || shifts?.schedules)
          throw Error(
            "Remove the register and schedule-only files before importing device punches.",
          );
        const parsed = parseDat(await file.text());
        setLogs({
          ...parsed,
          name: file.name,
          originalDirections: parsed.directions,
        });
        return;
      }
      const sheets = await readBook(file);
      if (schedule) {
        if (isMaster(sheets)) {
          if (template || logs?.sheet || logs?.raw)
            throw Error(
              "Use the employee master with device punches. Remove the register or comparison files first.",
            );
          const master = readMaster(sheets, client);
          setShifts({ name: file.name, master });
        } else {
          if (admin || needsMaster)
            throw Error(
              "These scans require a master with Employees and Schedules sheets.",
            );
          setShifts({ name: file.name, schedules: readSchedules(sheets) });
        }
        if (!breakMinutes.safeParse(getValues("unpaid")).success)
          setValue("unpaid", defaults.unpaid);
      } else {
        if (
          workspace &&
          sheets.length === 1 &&
          sheets[0].name.trim().toLowerCase() === "pay group members" &&
          sheets[0].rows[0]?.some(
            (h) => String(h).trim().toLowerCase() === "member name",
          )
        )
          throw Error(
            "Choose the biometric logs here. Masterlists belong under Employees.",
          );
        if (
          workspace &&
          sheets.length === 1 &&
          sheets[0].name.trim().toLowerCase() === "employees"
        ) {
          const headers = (sheets[0].rows[0] || []).map((h) =>
            String(h).trim().toLowerCase(),
          );
          if (
            headers.includes("employee id") &&
            headers.includes("name") &&
            headers.every((h) =>
              [
                "employee id",
                "name",
                "position",
                "daily rate (php)",
                "rate check",
                "client",
              ].includes(h),
            )
          )
            throw Error(
              "Choose the biometric logs here. Employee lists belong under Employees.",
            );
        }
        if (
          isMaster(sheets) &&
          !registerSheet(sheets) &&
          (!workspace || sheets.length === 2)
        )
          throw Error(
            workspace
              ? "Choose the biometric logs here. Employee lists belong under Employees."
              : "Upload the employee master below. This box is for biometric logs.",
          );
        const report = readBiometricReport(sheets) ?? standardLog(sheets);
        const clockLog = report?.scans;
        const sheet = clockLog ? null : registerSheet(sheets);
        const raw = isRawExtract(sheets);
        const unlabeled = !clockLog && !sheet && !raw && looksUnlabeled(sheets);
        if ((clockLog || unlabeled) && (template || (shifts && !shifts.master)))
          throw Error(
            "Remove the output template or schedule-only file. These scans require an employee master.",
          );
        if (workspace && (sheet || raw))
          throw Error(
            "Choose the device export with employee IDs and punch times.",
          );
        if (sheet && (shifts || template))
          throw Error(
            "This register already has schedules. Remove the schedule and output files first.",
          );
        if (raw && shifts)
          throw Error(
            "Remove the separate schedule file first. RAWLOGS comparison uses schedules from ALL.",
          );
        setLogs({
          name: file.name,
          sheets,
          sheet,
          raw,
          clockLog,
          sourceLines: report?.lines,
          fromReport: !!report && !report.standard,
          unlabeled,
        });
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
    if (!ready || busy) return;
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
  function invalidSettings(errors) {
    if (errors.unpaid || errors.grace || errors.otStep)
      fail("Check the minutes in Time rules.");
  }
  function sample(workbook, values) {
    const input = workbook
      ? { name: "Sample register.xlsx", sheet: sampleSheets()[0] }
      : example.logs;
    setLogs({ ...input, sample: true });
    start(
      { ...values, name: values.name + " (sample)" },
      input,
      workbook ? null : example.shifts,
    );
  }
  function clear() {
    setAdmin(false);
    preferences.current.clear();
    setClients(baseClients);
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
  function back(employee) {
    if (logs?.sample) setLogs(null);
    setRun(
      workspace && employee != null
        ? {
            config: run.config,
            daily: run.source ?? logs,
            initialEmployee: employee,
          }
        : null,
    );
    if (workspace?.period) {
      setValue("cutoff", "Custom");
      setValue("anchor", workspace.period.starts);
      setValue("through", workspace.period.ends);
    }
    open("");
    window.scrollTo(0, 0);
  }
  const datCodes = logs?.originalDirections && (
    <label className="dat-direction">
      DAT direction · column 4
      <select
        disabled={busy}
        value={logs.mapping || "default"}
        onChange={(e) => {
          const mapping = e.target.value;
          setLogs({
            ...logs,
            mapping,
            directions:
              mapping === "infer"
                ? undefined
                : mapping === "default"
                  ? logs.originalDirections
                  : logs.originalDirections.map((d) =>
                      !d ? null : d === "in" ? "out" : "in",
                    ),
          });
        }}
      >
        <option value="default">0 = IN · 1 = OUT</option>
        <option value="reverse">1 = IN · 0 = OUT</option>
        <option value="infer">Infer from shift times</option>
      </select>
    </label>
  );
  const periodControls = (
    <>
      {" "}
      <label>
        <span className="step-label">
          {!admin && <span className="step-number">2</span>}Cutoff
        </span>
        <select
          aria-label="Cutoff"
          disabled={!client || busy}
          {...register("cutoff", {
            onChange: () => {
              setValue("anchor", "");
              setValue("through", "");
            },
          })}
        >
          <option value="" disabled hidden>
            Select cutoff
          </option>
          {cutoffOptions.map((value) => (
            <option key={value} value={value}>
              {value === "Full file"
                ? workspace
                  ? "All dates in file"
                  : "Entire file"
                : value === "Custom"
                  ? "Custom dates"
                  : value}
            </option>
          ))}
        </select>
      </label>
      {needsDate && (
        <div className="period-inputs">
          <FormDate
            control={control}
            label={
              cutoff === "Semi-monthly"
                ? "Any date in the cutoff"
                : cutoff === "Custom"
                  ? "From"
                  : "First day of cutoff"
            }
            name="anchor"
            required
            disabled={busy}
          />
          {cutoff === "Custom" && (
            <FormDate
              control={control}
              label="Through"
              name="through"
              min={anchor}
              required
              disabled={busy}
            />
          )}
        </div>
      )}
      <div className="period-hint" aria-live="polite">
        {ready ? (
          <>
            <Check />{" "}
            {range.from
              ? range.from + " – " + range.to
              : "All work dates in the file"}
          </>
        ) : !client ? (
          "Select a client to choose a cutoff."
        ) : !cutoff ? (
          "Choose the period to process."
        ) : cutoff === "Custom" && anchor && through && through < anchor ? (
          <small role="alert">Through must be on or after From.</small>
        ) : cutoff === "Custom" ? (
          "Enter both dates to unlock file import."
        ) : (
          "Enter a valid date to unlock file import."
        )}
      </div>
    </>
  );
  const timeControls = (
    <details className="rules" open={admin || undefined}>
      <summary>
        <SlidersHorizontal />
        Time rules{" "}
        <span className="text-xs text-slate-500 font-normal">
          {watch("otStep")} min OT ·{" "}
          {Number.isFinite(watch("grace")) ? watch("grace") : "–"} min grace
        </span>
        <ChevronDown />
      </summary>
      <div className="mapping">
        <label>
          OT increment
          <select {...register("otStep", { valueAsNumber: true })}>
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
        {!admin && !shifts && !needsMaster && (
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
        {workspace
          ? "Grace affects shift suggestions and late flags. It does not add paid time."
          : "Grace affects late flags only."}{" "}
        OT rounds down to complete increments.{" "}
        {admin || shifts?.master || needsMaster
          ? "Review hours before break deductions."
          : shifts
            ? "Breaks follow your schedule file."
            : "Confirm unpaid breaks in review."}
      </em>
    </details>
  );
  return (
    <>
      {admin ? (
        <Management
          workspace={workspace}
          settings={getValues}
          showDates={({ from, to }) => {
            setValue("cutoff", "Custom");
            setValue("anchor", from);
            setValue("through", to);
          }}
          logo={import.meta.env.BASE_URL + "logo.webp"}
          client={client}
          clients={clients}
          switchClient={switchClient}
          renameClient={(name) => {
            if (workspace || logs || shifts || template || run || busy) return;
            preferences.current.delete(client);
            preferences.current.set(name, { ...getValues(), name });
            setClients(clients.map((c) => (c === client ? name : c)));
            setValue("name", name, { shouldDirty: true });
          }}
          shifts={shifts}
          logs={logs}
          run={run}
          busy={busy}
          lock={lock}
          error={error || (!run && directory?.problem)}
          rosterProblem={directory?.problem}
          notice={notice}
          blocked={
            !!(template || logs?.raw || logs?.sheet || shifts?.schedules)
          }
          goBack={() => navigate(false)}
          clear={() => open("clear")}
          help={() => open("help")}
          resetReview={back}
          onExport={workspace ? workspace.exported : onExport}
          upload={load}
          saveMaster={saveMaster}
          range={range}
          cutoff={cutoff}
          period={periodControls}
          rules={timeControls}
          process={handleSubmit((v) => start(v), invalidSettings)}
          outage={
            (workspace?.permissions.can_apply ||
              workspace?.permissions.can_submit) &&
            !workspace.period &&
            !logs
              ? handleSubmit(
                  (v) =>
                    ask({
                      title: "Start without biometric scans?",
                      description:
                        "This saves the selected cutoff with every scheduled shift held. Enter verified times and a reason for each affected employee. Leave absences on hold.",
                      action: "Start outage review",
                      destructive: false,
                      onConfirm: () =>
                        start(v, {
                          outage: true,
                          clockLog: [["Employee ID", "Timestamp"]],
                        }),
                    }),
                  invalidSettings,
                )
              : undefined
          }
          fileInput={
            <>
              <FileInput
                item={logs}
                busy={busy}
                locked={!ready}
                onFile={(f) => load(f, false)}
                remove={() => {
                  setLogs(null);
                  fail("");
                }}
              />
              {datCodes}
            </>
          }
          mapper={
            run?.daily ? (
              <workspace.DailyShifts
                workspace={workspace}
                initialEmployee={run.initialEmployee}
                input={run.daily}
                config={run.config}
                busy={busy}
                lock={lock}
                onReady={startReview}
              />
            ) : (
              run?.deviceMaster && (
                <DeviceImport
                  sheets={logs.sheets}
                  master={run.deviceMaster}
                  onInput={
                    workspace
                      ? (daily) => {
                          setRun({ config: run.config, daily });
                          window.scrollTo(0, 0);
                        }
                      : undefined
                  }
                  config={run.config}
                  onReady={(result) => {
                    startReview(run.config, result, run.deviceMaster);
                    window.scrollTo(0, 0);
                  }}
                />
              )
            )
          }
          dismissError={() => {
            fail("");
            note("");
          }}
        />
      ) : (
        <>
          <header>
            <div className="wrap bar">
              <div className="brand">
                <img src={import.meta.env.BASE_URL + "logo.webp"} alt="Tipon" />
              </div>
              {!run ? (
                <nav className="workspace-nav" aria-label="Workspace">
                  <button
                    aria-pressed={!admin}
                    disabled={busy}
                    onClick={() => navigate(false)}
                  >
                    <CalendarClock />
                    DTR processing
                  </button>
                  <button
                    aria-pressed={admin}
                    disabled={busy}
                    onClick={() => navigate(true)}
                  >
                    <Users />
                    Admin
                  </button>
                </nav>
              ) : (
                <ol aria-label="Processing steps" className="progress">
                  {["Import", "Review hours", "Export"].map((label, i) => (
                    <li
                      key={label}
                      aria-current={step === i + 1 ? "step" : undefined}
                    >
                      <b aria-hidden="true">
                        {step > i + 1 ? <Check /> : i + 1}
                      </b>
                      {label}
                    </li>
                  ))}
                </ol>
              )}
              <div className="tools">
                <button className="plain guide" onClick={() => open("help")}>
                  <CircleHelp />
                  File guide
                </button>
                {active ? (
                  <button
                    className="danger-action"
                    onClick={() => open("clear")}
                    disabled={busy}
                  >
                    <RotateCcw />
                    Clear session
                  </button>
                ) : (
                  <Templates client={client} />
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
                    Select a client and cutoff, then import the biometric logs.
                  </p>
                </section>
                {!active && notice && (
                  <p role="status">
                    <Check />
                    {notice}
                  </p>
                )}
                <form
                  className="setup"
                  noValidate
                  onSubmit={handleSubmit((v) => start(v), invalidSettings)}
                  autoComplete="off"
                >
                  <div className="setup-grid">
                    <div className="settings">
                      <label>
                        <span className="step-label">
                          <span className="step-number">1</span>Client
                        </span>
                        <select
                          aria-label="Client"
                          disabled={busy || !!(logs || shifts || template)}
                          {...register("name", {
                            onChange: (e) => {
                              if (clients.length > 1) {
                                if (client)
                                  preferences.current.set(client, {
                                    ...getValues(),
                                    name: client,
                                  });
                                reset(
                                  preferences.current.get(e.target.value) || {
                                    ...defaults,
                                    name: e.target.value,
                                  },
                                );
                              }
                            },
                          })}
                        >
                          <option value="" disabled hidden>
                            Select client
                          </option>
                          {clients.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {periodControls}
                      {timeControls}
                      {active && (
                        <div>
                          <Templates client={client} />
                        </div>
                      )}
                    </div>
                    <div className="files" data-locked={!ready}>
                      <h2>
                        <span className="step-number">3</span> Import files
                      </h2>
                      <FileInput
                        item={logs}
                        busy={busy}
                        locked={!ready}
                        onFile={(f) => load(f, false)}
                        remove={() => {
                          setLogs(null);
                          fail("");
                        }}
                      />
                      {datCodes}
                      {logs &&
                        !logs.raw &&
                        !logs.sheet &&
                        !logs.clockLog &&
                        !template &&
                        !shifts?.schedules && (
                          <p className="included">
                            {mapDevice
                              ? "Match the device columns next. One row per punch."
                              : "For direct device punches, add your employee master below to match scans to shifts."}
                          </p>
                        )}
                      {logs?.raw ? (
                        <p className="included">
                          {logs.sheets[0].rows.length - 1} scans · Use the
                          original ALL workbook to compare against its shifts
                          and recorded hours.
                        </p>
                      ) : logs?.sheet ? (
                        <p className="included">
                          <Check />
                          Using dated schedules and raw scans from ALL.
                        </p>
                      ) : (
                        <FileInput
                          isSchedule
                          needsMaster={needsMaster}
                          item={shifts}
                          busy={busy}
                          locked={!ready}
                          onFile={(f) => load(f, true)}
                          remove={removeShifts}
                        />
                      )}
                      {!logs?.sheet && !needsMaster && !shifts?.master && (
                        <div className="output-template">
                          {template ? (
                            <>
                              <div className="line">
                                <b>
                                  <FileSpreadsheet /> {template.file.name}
                                </b>
                                <button
                                  type="button"
                                  className="plain danger-action"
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
                                {template.ids} IDs · {template.from} –{" "}
                                {template.to}
                              </em>
                              {!shifts && !logs?.raw && (
                                <label className="source-check">
                                  <input
                                    type="checkbox"
                                    checked={useRoster}
                                    onChange={(e) =>
                                      setRoster(e.target.checked)
                                    }
                                  />
                                  Use the workbook’s shifts and the break in
                                  Time rules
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
                                  disabled={busy || !ready}
                                  onChange={selectTemplate}
                                />
                                <FileSpreadsheet />{" "}
                                {logs?.raw
                                  ? "Choose comparison workbook"
                                  : "Use existing workbook for output"}
                              </label>
                              {!logs?.raw && (
                                <em>
                                  Optional · Excel register with an ALL sheet
                                </em>
                              )}
                            </>
                          )}
                        </div>
                      )}
                      {busy && (
                        <p role="status">Reading file on this device…</p>
                      )}
                      {error && <p role="alert">{error}</p>}
                      <button
                        className="primary next"
                        disabled={
                          !ready ||
                          !logs ||
                          (needsMaster && !shifts?.master) ||
                          (logs.raw && !template) ||
                          busy
                        }
                      >
                        {mapDevice
                          ? "Match device columns"
                          : "Continue to review"}{" "}
                        <ArrowRight />
                      </button>
                    </div>
                  </div>
                  <div className="setup-bottom">
                    <span>
                      <LockKeyhole />
                      Files stay on this device
                    </span>
                    {!logs &&
                    !shifts &&
                    !template &&
                    (!client || client === "Froneri") ? (
                      <Menu.Root>
                        <Menu.Trigger
                          type="button"
                          className="plain link"
                          disabled={!ready || busy}
                        >
                          <Files />
                          Try sample data
                          <ChevronDown />
                        </Menu.Trigger>
                        <Menu.Portal>
                          <Menu.Content
                            className="menu"
                            sideOffset={6}
                            align="end"
                          >
                            <Menu.Item
                              onSelect={() =>
                                handleSubmit((v) => {
                                  const input = {
                                    ...deviceExample.logs,
                                    sample: true,
                                  };
                                  setLogs(input);
                                  start(
                                    { ...v, name: v.name + " (sample)" },
                                    input,
                                    {
                                      master: readMaster(
                                        deviceExample.master,
                                        v.name,
                                      ),
                                    },
                                  );
                                }, invalidSettings)()
                              }
                            >
                              Device punches and pay · Feb 3–4, 2025
                            </Menu.Item>
                            <Menu.Item
                              onSelect={() =>
                                handleSubmit(
                                  (v) => sample(false, v),
                                  invalidSettings,
                                )()
                              }
                            >
                              Scans and schedules · Feb 3–4, 2025
                            </Menu.Item>
                            <Menu.Item
                              onSelect={() =>
                                handleSubmit(
                                  (v) => sample(true, v),
                                  invalidSettings,
                                )()
                              }
                            >
                              Workbook comparison · Oct 5–18, 2026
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
                {run.deviceMaster ? (
                  <DeviceImport
                    sheets={logs.sheets}
                    master={run.deviceMaster}
                    config={run.config}
                    onReady={(result) => {
                      setRun({ config: run.config, result });
                      window.scrollTo(0, 0);
                    }}
                  />
                ) : run.result ? (
                  <MasterReview
                    data={run.result}
                    config={run.config}
                    onExport={onExport}
                  />
                ) : run.data ? (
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
        </>
      )}
      {confirmation}
      {dialog === "help" ? (
        <Popup title="File guide" close={() => open("")}>
          {workspace ? (
            <p>
              Add employees individually or use Import employees in Employees.
              Assign their shifts in Schedules. For each cutoff, upload just the
              biometric logs in DTR processing. Match punches using Biometric
              No. Member ID identifies the employee in the receiving system.
              Only admins can save rates or decide overtime.
            </p>
          ) : (
            <Guide />
          )}
        </Popup>
      ) : (
        dialog && (
          <ConfirmationDialog
            role="dialog"
            onCancel={() => open("")}
            title={
              dialog === "export"
                ? "Excel download started"
                : dialog === "back"
                  ? "Return to import settings?"
                  : "Clear this session?"
            }
            icon={dialog === "export" ? Download : undefined}
            description={
              dialog === "back" ? (
                <>
                  <strong>Returning clears the current review</strong>,
                  including approved OT and manually entered shifts.{" "}
                  {logs?.sample
                    ? "The sample data will be removed."
                    : "Your selected files will stay in this tab."}
                </>
              ) : (
                <>
                  {dialog === "export" && (
                    <>
                      <strong>Check your download first.</strong>{" "}
                    </>
                  )}
                  {shifts?.changed &&
                    "Download your edited employee master in Admin first if you need to keep it. "}
                  Clearing removes all client information, shifts, records and
                  OT selections from this tab. Your source files and downloads
                  stay on your device.
                </>
              )
            }
            cancel={dialog === "export" ? "Keep reviewing" : "Cancel"}
            action={dialog === "back" ? "Return to settings" : "Clear session"}
            onConfirm={dialog === "back" ? () => back() : clear}
          />
        )
      )}
    </>
  );
}
const root = createRoot(document.getElementById("root"));
if (import.meta.env.MODE === "staff") {
  import("./portal/Staff.jsx")
    .then(({ Staff }) => root.render(<Staff App={App} />))
    .catch(() => {
      document.getElementById("root").textContent =
        "Staff app unavailable. Refresh and try again.";
    });
} else root.render(<App />);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
