import { useTabUnderline } from "./useTabUnderline.mjs";
import { TimekeeperDialog } from "./TimekeeperDialog.jsx";
import { RecordDialog } from "../RecordDialog.jsx";
import { useGrid } from "../Grid.jsx";
import { DailyShifts } from "./DailyShifts.jsx";
import { Uploads } from "./Uploads.jsx";
import {
  revealDialogError,
  DialogHeading,
  useConfirmation,
} from "../Confirmation.jsx";
import React, { useState, useEffect } from "react";
import { z } from "zod";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  Building2,
  Search,
  CalendarDays,
  Check,
  ClipboardList,
  History,
  LogOut,
  LockKeyhole,
  Fingerprint,
  LoaderCircle,
  Users,
  UserRoundCog,
  Trash2,
  TriangleAlert,
  Eye,
  EyeOff,
} from "lucide-react";
import { LoginFeedback } from "./LoginFeedback.jsx";
import {
  db,
  deadline,
  extendSession,
  expireSession,
  clearSession,
} from "./connection.mjs";
import { EmailCode } from "./EmailCode.jsx";
import { EmployeeImport } from "./EmployeeImport.jsx";
import {
  Permissions,
  adminPermissions,
  permissionFields,
} from "./Permissions.jsx";
import { Correction, CorrectionHistory, Requests } from "./Corrections.jsx";
import { applyCorrections } from "./corrections.mjs";
import { AssignShift, ScheduleTabs } from "./ShiftTemplates.jsx";
import { rosterEdit } from "./roster.mjs";
import { archive, restore } from "./archive.mjs";
import "./staff.css";

const logo = import.meta.env.BASE_URL + "logo.webp";
const emailCodes = import.meta.env.VITE_TIPON_EMAIL_OTP === "true";
const credentials = z.object({
  email: z.string().trim().email("Enter your work email.").toLowerCase(),
  password: z.string().min(1, "Enter your password."),
});
const when = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Manila",
});

function Login({ notice, onLogin, clearNotice }) {
  const [passwordMode, setPasswordMode] = useState(!emailCodes);
  const [show, reveal] = useState(false),
    [error, fail] = useState("");
  const {
    register,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(credentials) });
  async function submit(values) {
    clearNotice();
    fail("");
    try {
      const { data, error } = await db.auth.signInWithPassword(values);
      if (error?.code === "invalid_credentials") {
        fail("Check your email and password.");
        return;
      }
      if (error || !data.user) throw Error();
      await onLogin(data.user);
    } catch {
      fail(
        "Sign-in failed. Check your credentials and connection, or ask your Tipon admin for access.",
      );
    }
  }
  return (
    <main className="staff-entry">
      <div className="staff-panel">
        <div className="staff-illustration">
          <div className="mg-kicker">Tipon · Timekeeping</div>
          <h1>Daily time records</h1>
          <p>
            Manage schedules, review biometric punches and prepare each client’s
            cutoff.
          </p>
        </div>
        {emailCodes && !passwordMode ? (
          <EmailCode
            notice={notice}
            onLogin={onLogin}
            clearNotice={clearNotice}
            usePassword={() => {
              clearNotice();
              setPasswordMode(true);
            }}
          />
        ) : (
          <form
            onSubmit={handleSubmit(submit)}
            onChange={() => {
              if (error) fail("");
              if (notice) clearNotice();
            }}
            noValidate
          >
            <img alt="Tipon" src={logo} />
            <h2>Staff sign in</h2>
            <p>Use your assigned Tipon account.</p>
            <label>
              Work email
              <input
                type="email"
                autoComplete="username"
                aria-invalid={!!errors.email}
                aria-describedby="staff-email-feedback"
                {...register("email")}
              />
            </label>
            <LoginFeedback
              id="staff-email-feedback"
              message={errors.email?.message}
            />
            <label htmlFor="staff-password">Password</label>
            <span className="staff-password">
              <input
                id="staff-password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                aria-invalid={!!errors.password}
                aria-describedby="staff-password-feedback"
                {...register("password")}
              />
              <button
                type="button"
                className="plain"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => reveal(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </span>
            <LoginFeedback
              id="staff-password-feedback"
              message={errors.password?.message || error || notice}
            />
            <button className="primary w-full" disabled={isSubmitting}>
              {isSubmitting ? "Signing in…" : "Sign in"}
              <ArrowRight />
            </button>
            {emailCodes && (
              <button
                className="plain link w-full mt-3"
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  reveal(false);
                  fail("");
                  reset();
                  clearNotice();
                  setPasswordMode(false);
                }}
              >
                Use an email code instead
              </button>
            )}
            <p className="staff-tip">
              <LockKeyhole />
              Staff only · Sessions end after 30 minutes of inactivity.
            </p>
          </form>
        )}
      </div>
    </main>
  );
}

async function checked(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}
async function allRows(query) {
  const rows = [];
  for (;;) {
    const page = await checked(query().range(rows.length, rows.length + 499));
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}
async function directory(user) {
  const role = await checked(
    db
      .from("tipon_staff")
      .select("email,is_admin")
      .eq("user_id", user.id)
      .maybeSingle(),
  );
  if (!role) return null;
  const [clients, periods, staff, assignments, changes] = await Promise.all([
    allRows(() => db.from("tipon_clients").select("id,name").order("name")),
    allRows(() =>
      db
        .from("tipon_cutoffs")
        .select("id,client_id,starts,ends,revision,updated_at")
        .order("starts", { ascending: false })
        .order("id"),
    ),
    role.is_admin
      ? allRows(() =>
          db.from("tipon_staff").select("email,is_admin").order("email"),
        )
      : [],
    allRows(() =>
      db
        .from("tipon_assignments")
        .select("email,client_id," + permissionFields)
        .order("client_id")
        .order("email"),
    ),
    role.is_admin
      ? checked(
          db
            .from("tipon_history")
            .select("id,happened_at,actor,action,resource")
            .order("id", { ascending: false })
            .limit(50),
        )
      : [],
  ]);
  return { user, role, clients, periods, staff, assignments, changes };
}

function SignOutButton({ logout, disabled, className }) {
  const [ask, confirmation] = useConfirmation();
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() =>
          ask({
            title: "Sign out of Tipon?",
            description: (
              <>
                You’ll return to the sign-in page.{" "}
                <strong>Your saved work won’t change.</strong>
              </>
            ),
            cancel: "Stay signed in",
            action: "Sign out",
            icon: LogOut,
            actionIcon: LogOut,
            destructive: false,
            onConfirm: () => logout(),
          })
        }
      >
        <LogOut aria-hidden="true" /> Sign out
      </button>
      {confirmation}
    </>
  );
}

function DeleteClient({ client, assignments, periods, busy, remove }) {
  const hasCutoffs = periods.some((p) => p.client_id === client.id);
  const assigned = assignments.some((a) => a.client_id === client.id);
  const [typed, typeName] = useState("");
  const [error, fail] = useState("");
  const [open, show] = useState(false);
  const blocked = hasCutoffs
    ? "Clients with saved cutoffs cannot be deleted."
    : assigned
      ? "Unassign this client’s timekeepers under Access before deleting it."
      : "";
  const hintId = React.useId();
  const matches = typed === client.name;
  const mismatch = !client.name.startsWith(typed);
  const confirmed = !blocked && !busy && matches;
  function change(next) {
    if (busy) return;
    typeName("");
    fail("");
    show(next);
  }
  return (
    <div className="staff-delete">
      <Dialog.Root open={open} onOpenChange={change}>
        <Dialog.Trigger asChild>
          <button
            type="button"
            className="plain danger-action"
            disabled={busy || !!blocked}
            aria-describedby={blocked ? "client-delete-reason" : undefined}
          >
            <Trash2 aria-hidden="true" /> Delete client
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="shade staff-delete-shade" />
          <Dialog.Content className="modal confirmation-dialog staff-delete-dialog">
            <DialogHeading icon={TriangleAlert} danger>
              Delete {client.name}?
            </DialogHeading>
            <div className="modal-body">
              <Dialog.Description>
                <strong>This can’t be undone.</strong> The deletion will remain
                in the activity log.
              </Dialog.Description>
              <label>
                Type <strong>{client.name}</strong> to confirm
                <input
                  value={typed}
                  placeholder="Enter client name"
                  aria-describedby={hintId}
                  aria-invalid={mismatch}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  readOnly={busy}
                  onChange={(event) => typeName(event.target.value)}
                />
              </label>
              <div id={hintId} className="delete-hint" aria-live="polite">
                {matches ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700">
                    <Check aria-hidden="true" /> Name matches
                  </span>
                ) : mismatch ? (
                  <span className="text-red-700">The name doesn’t match.</span>
                ) : (
                  "Match capitalization and spaces."
                )}
              </div>
              {error && (
                <p role="alert" ref={revealDialogError}>
                  {error}
                </p>
              )}
            </div>
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button disabled={busy}>Cancel</button>
              </Dialog.Close>
              <button
                type="button"
                className="primary danger"
                disabled={!confirmed}
                onClick={() => {
                  if (confirmed)
                    remove((message) => {
                      typeName("");
                      fail(message);
                    });
                }}
              >
                <Trash2 aria-hidden="true" />
                {busy ? "Deleting…" : "Delete client"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {blocked && <p id="client-delete-reason">{blocked}</p>}
    </div>
  );
}

const philippineDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Manila",
});
const dayLabel = (day) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
function PendingIcon() {
  return (
    <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
  );
}

function SavedCutoffs({ records, open, pending }) {
  const [term, search] = useState("");
  const grid = useGrid(
    records.filter((p) =>
      [p.starts, p.ends, dayLabel(p.starts), dayLabel(p.ends)]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
    ),
    [
      ["From", (p) => p.starts, "date"],
      ["Through", (p) => p.ends, "date"],
      [
        "Updated",
        (p) => philippineDate.format(new Date(p.updated_at)),
        "date",
        null,
        (p) => Date.parse(p.updated_at),
      ],
      ["Revision", (p) => p.revision, "number"],
      ["", null],
    ],
  );
  return (
    <section className="staff-saved">
      <div className="line">
        <h3>
          Saved cutoffs <span>{records.length}</span>
        </h3>
        {records.length > 0 && (
          <label className="mg-search">
            <Search />
            <input
              type="search"
              aria-label="Search cutoffs"
              placeholder="Search dates"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        )}
      </div>
      {!records.length ? (
        <div className="staff-empty">
          <CalendarDays />
          <div>
            <strong>No saved cutoffs yet</strong>
            <p>
              Check the employee list, then import biometric logs. Processed
              cutoffs will appear here.
            </p>
          </div>
        </div>
      ) : (
        <>
          {grid.chips}
          <div className="cutoff-mobile-controls">{grid.toolbar}</div>
          <div
            className="scroll"
            role="region"
            aria-label="Saved cutoffs"
            tabIndex={0}
          >
            <table>
              {grid.header}
              <tbody>
                {grid.rows.map((p) => (
                  <tr key={p.id}>
                    <td>{dayLabel(p.starts)}</td>
                    <td>
                      <span className="cutoff-mobile-controls"> – </span>
                      {dayLabel(p.ends)}
                    </td>
                    <td>{when.format(new Date(p.updated_at))}</td>
                    <td>
                      <span className="cutoff-mobile-controls">Revision </span>
                      {p.revision}
                    </td>
                    <td>
                      <button
                        className="quiet"
                        aria-label={
                          "Open " +
                          p.starts +
                          " – " +
                          p.ends +
                          " Revision " +
                          p.revision
                        }
                        disabled={!!pending}
                        aria-busy={pending?.periodId === p.id}
                        onClick={() => open(p)}
                      >
                        Open{" "}
                        {pending?.periodId === p.id ? (
                          <PendingIcon />
                        ) : (
                          <ArrowRight />
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!grid.rows.length && !grid.active && <p>No matching cutoffs.</p>}
        </>
      )}
    </section>
  );
}

function Directory({
  account,
  perform,
  pending,
  open,
  logout,
  error,
  selected,
  pick,
}) {
  const busy = !!pending;
  const importing = pending?.target === "import";
  const { user, role, clients, periods, staff, assignments, changes } = account;
  const [tab, select] = useState(() =>
    role.is_admin && ["Activity", "Access"].includes(history.state?.tab)
      ? history.state.tab
      : "Cutoffs",
  );
  useEffect(() => {
    history.replaceState({ tab, client: selected }, "");
  }, [tab, selected]);
  const [ask, confirmation] = useConfirmation();
  const [removed, setRemoved] = useState("");
  const client = clients.find((c) => c.id === selected) || clients[0];
  const records = periods.filter((p) => p.client_id === client?.id);
  const tools = useTabUnderline(tab);
  const tabs = [
    ["Cutoffs", ClipboardList],
    ...(role.is_admin
      ? [
          ["Access", UserRoundCog],
          ["Activity", History],
        ]
      : []),
  ];
  const activity = useGrid(changes, [
    [
      "Time",
      (r) => philippineDate.format(new Date(r.happened_at)),
      "date",
      null,
      (r) => Date.parse(r.happened_at),
    ],
    ["Action", (r) => r.action],
    ["Record", (r) => r.resource.replace("tipon_", "")],
    [
      "Account ID",
      (r) => (r.actor === user.id ? "You" : r.actor || "Database setup"),
    ],
  ]);
  const access = useGrid(
    staff.filter((s) => !s.is_admin),
    [
      ["Timekeeper", (r) => r.email],
      [
        "Access",
        (r) =>
          assignments.some(
            (a) => a.email === r.email && a.client_id === client?.id,
          )
            ? "Assigned"
            : "Unassigned",
      ],
    ],
    { scope: client?.id },
  );
  const [query, search] = useState("");
  const list = React.useRef(null);
  const searchable = clients.length > 1;
  const visible = searchable
    ? clients.filter((c) =>
        c.name.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : clients;
  useEffect(() => {
    const container = list.current;
    const active = container?.querySelector(
      '[aria-pressed="true"]',
    )?.parentElement;
    if (active)
      container.scrollTop =
        active.offsetTop - (container.clientHeight - active.offsetHeight) / 2;
  }, [client?.id, tab, searchable, query]);
  const update = (request, onError) => {
    setRemoved("");
    return perform(async () => {
      await checked(request);
    }, onError);
  };
  async function removeClient(target, onError) {
    const ok = await update(
      db
        .from("tipon_clients")
        .delete()
        .eq("id", target.id)
        .eq("name", target.name)
        .select("id")
        .single(),
      onError,
    );
    if (ok) {
      setRemoved(target.name);
      pick(client.id === target.id ? "" : client.id);
      search("");
    }
  }
  return (
    <div className="staff-home">
      {confirmation}
      <header>
        <div className="wrap bar">
          <img src={logo} alt="Tipon" />
          <span className="mg-tag">
            {role.is_admin ? "Administrator" : "Timekeeper"}
          </span>
          <SignOutButton className="ml-auto" logout={logout} disabled={busy} />
        </div>
      </header>
      <main className="wrap">
        <div className="mg-welcome">
          <div className="mg-kicker">Staff workspace</div>
          <h1>Timekeeping</h1>
        </div>
        <nav ref={tools} className="sliding-tabs" aria-label="Staff tools">
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={tab === name}
              disabled={busy}
              onClick={() => select(name)}
            >
              {(pending?.target === "refresh" ||
                pending?.target === "update") &&
              tab === name ? (
                <PendingIcon />
              ) : (
                <Icon />
              )}
              {name}
            </button>
          ))}
        </nav>
        {error && <p role="alert">{error}</p>}
        {pending && (
          <span className="sr-only" role="status">
            {pending.message}
          </span>
        )}
        {removed && !error && !busy && <p role="status">Deleted {removed}.</p>}
        {tab === "Activity" ? (
          <section className="card">
            <h2>Latest 50 changes</h2>
            <p>Philippine time · Admin access only</p>
            {activity.chips}
            <div className="scroll" tabIndex={0}>
              <table>
                {activity.header}
                <tbody>
                  {activity.rows.map((c) => (
                    <tr key={c.id}>
                      <td>{when.format(new Date(c.happened_at))}</td>
                      <td>{c.action}</td>
                      <td>{c.resource.replace("tipon_", "")}</td>
                      <td>
                        {c.actor === user.id
                          ? "You"
                          : c.actor || "Database setup"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="staff-grid">
            <section className="card staff-clients">
              <div className="line">
                <h2>
                  <Building2 aria-hidden="true" /> Clients
                </h2>
                {role.is_admin && (
                  <RecordDialog
                    busy={busy}
                    add={async (name, onError) => {
                      let added;
                      const ok = await update(
                        db
                          .from("tipon_clients")
                          .insert({ name })
                          .select("id")
                          .single()
                          .then((res) => {
                            added = res.data;
                            return res;
                          }),
                        onError,
                      );
                      if (ok) {
                        search("");
                        pick(added.id);
                      }
                      return ok;
                    }}
                  />
                )}
              </div>
              {searchable && (
                <label className="mg-search">
                  <Search />
                  <input
                    type="search"
                    aria-label="Search clients"
                    placeholder="Search clients"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
              )}
              <div ref={list} className="staff-list">
                {visible.map((c) => (
                  <div className="staff-client-row" key={c.id}>
                    <button
                      className="staff-client"
                      disabled={busy}
                      aria-pressed={client === c}
                      onClick={() => pick(c.id)}
                    >
                      <Building2 />
                      <span>{c.name}</span>
                      {client === c && <Check />}
                    </button>
                    {role.is_admin && (
                      <RecordDialog
                        original={c.name}
                        busy={busy}
                        add={async (name, onError) => {
                          const ok = await update(
                            db
                              .from("tipon_clients")
                              .update({ name })
                              .eq("id", c.id)
                              .eq("name", c.name)
                              .select("id")
                              .single(),
                            onError,
                          );
                          if (ok) {
                            // Keep the current workspace even if renaming changes the sort order.
                            pick(client.id);
                            if (
                              !name
                                .toLowerCase()
                                .includes(query.trim().toLowerCase())
                            )
                              search("");
                          }
                          return ok;
                        }}
                      >
                        <DeleteClient
                          client={c}
                          periods={periods}
                          assignments={assignments}
                          busy={busy}
                          remove={(onError) => removeClient(c, onError)}
                        />
                      </RecordDialog>
                    )}
                  </div>
                ))}
              </div>
              {searchable && !visible.length && (
                <p>
                  No matching clients.{" "}
                  <button className="plain link" onClick={() => search("")}>
                    Clear search
                  </button>
                </p>
              )}
            </section>
            <section className="card">
              {!client ? (
                <p>
                  {role.is_admin
                    ? "Add a client to set up employees and import biometric logs."
                    : "Ask your administrator for a client assignment."}
                </p>
              ) : tab === "Cutoffs" ? (
                <>
                  <div className="staff-client-head line">
                    <h2>{client.name}</h2>
                    <button
                      disabled={busy}
                      aria-busy={importing}
                      className="primary relative"
                      onClick={() => open(client, null, true)}
                    >
                      <span
                        className={`inline-flex items-center gap-2 ${importing ? "invisible" : ""}`}
                      >
                        <Fingerprint />
                        Import biometric logs
                      </span>
                      {importing && (
                        <span className="absolute inset-0 inline-flex items-center justify-center gap-2">
                          <PendingIcon />
                          Opening import…
                        </span>
                      )}
                    </button>
                  </div>
                  <div className="staff-shortcuts">
                    {[
                      ["Employees", Users, "Manage the employee list"],
                      [
                        "Schedules",
                        CalendarDays,
                        "Set up shifts and assignments",
                      ],
                    ].map(([name, Icon, description]) => {
                      const opening = pending?.target === name;
                      return (
                        <button
                          key={name}
                          disabled={busy}
                          aria-busy={opening}
                          onClick={() => open(client, null, false, name)}
                          aria-label={name}
                        >
                          <Icon />
                          <span>
                            {name}
                            <em className="relative">
                              <span
                                className={opening ? "invisible" : undefined}
                              >
                                {description}
                              </span>
                              {opening && (
                                <span className="absolute inset-0">
                                  Opening…
                                </span>
                              )}
                            </em>
                          </span>
                          {opening ? <PendingIcon /> : <ArrowRight />}
                        </button>
                      );
                    })}
                  </div>
                  <SavedCutoffs
                    key={"cutoffs-" + client.id}
                    records={records}
                    open={(p) => open(client, p)}
                    pending={pending}
                  />
                </>
              ) : (
                <>
                  <div className="line">
                    <h2>Access to {client.name}</h2>
                    <TimekeeperDialog
                      busy={busy}
                      add={({ user_id, email }, onError) =>
                        update(
                          db.rpc("tipon_add_timekeeper", {
                            p_user_id: user_id,
                            p_email: email,
                          }),
                          onError,
                        )
                      }
                    />
                  </div>
                  <p>
                    Admins have access to all clients. Assigned timekeepers can
                    prepare attendance, submit corrections and track their
                    requests by default. Adjust permissions for this client
                    only.
                  </p>
                  {staff.some((s) => !s.is_admin) && access.toolbar}
                  {access.chips}
                  {access.rows.map(({ email }) => {
                    const assigned = assignments.find(
                      (a) => a.email === email && a.client_id === client.id,
                    );
                    const table = db.from("tipon_assignments");
                    const pair = { email, client_id: client.id };
                    return (
                      <div className="staff-person" key={email}>
                        <span>{email}</span>
                        <button
                          disabled={busy}
                          aria-label={
                            (assigned ? "Unassign " : "Assign ") + email
                          }
                          className={
                            assigned ? "quiet danger-action" : undefined
                          }
                          aria-pressed={!!assigned}
                          onClick={() =>
                            update(
                              assigned
                                ? table.delete().match(pair)
                                : table.insert(pair),
                            )
                          }
                        >
                          {assigned ? "Unassign" : "Assign"}
                        </button>
                        {assigned && (
                          <Permissions
                            key={client.id + email}
                            assignment={assigned}
                            client={client}
                            busy={busy}
                            save={(current, values) =>
                              update(
                                table
                                  .update(values)
                                  .match({ ...pair, ...current })
                                  .select("email")
                                  .single(),
                              )
                            }
                          />
                        )}
                        <button
                          disabled={busy}
                          className="quiet danger-action"
                          aria-label={"Remove staff " + email}
                          onClick={() =>
                            ask({
                              title: "Remove timekeeper?",
                              description: (
                                <>
                                  <strong>{email}</strong> will lose staff
                                  access to <strong>all clients</strong>.
                                </>
                              ),
                              action: "Remove staff",
                              onConfirm: () =>
                                update(
                                  db
                                    .from("tipon_staff")
                                    .delete()
                                    .eq("email", email),
                                ),
                            })
                          }
                        >
                          Remove staff
                        </button>
                      </div>
                    );
                  })}
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export function Staff({ App }) {
  const [checking, checkSession] = useState(true);
  const [retry, setRetry] = useState(false);
  useEffect(() => {
    if (!checking) return;
    async function resume() {
      try {
        const {
          data: { session },
        } = await db.auth.getSession();
        if (session && Date.now() < deadline()) {
          const next = await login(session.user);
          const route = history.state;
          const client = next?.clients.find((c) => c.id === route?.client);
          if (client) {
            pick(client.id);
            const period = next.periods.find(
              (p) => p.id === route.period && p.client_id === client.id,
            );
            if (route.page && (!route.period || period))
              await open(client, period, false, route.page);
          }
        } else clearSession();
      } catch {
        // A transient directory failure should not discard a valid session.
        setRetry(true);
      } finally {
        checkSession(false);
      }
    }
    resume();
  }, [checking]);
  const [account, setAccount] = useState(null),
    [work, setWork] = useState(null),
    [selected, pick] = useState(""),
    [pending, lock] = useState(null),
    [error, fail] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  async function logout(reason = "") {
    // Block resume on reload while Supabase still needs the token for sign-out.
    expireSession();
    setSigningOut(true);
    setAccount(null);
    setWork(null);
    fail(reason);
    await db.auth.signOut({ scope: "local" }).catch(() => {});
    clearSession();
    window.location.reload();
  }
  useEffect(() => {
    if (!account) return;
    let timer;
    const expire = () => logout("Session ended.");
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(expire, Math.max(0, deadline() - Date.now()));
    };
    const check = () => {
      if (Date.now() >= deadline()) expire();
    };
    const events = ["pointerdown", "keydown", "wheel"];
    const activity = () => {
      if (Date.now() >= deadline()) return expire();
      extendSession();
      reset();
    };
    reset();
    events.forEach((name) => window.addEventListener(name, activity));
    document.addEventListener("visibilitychange", check);
    const { data } = db.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearSession();
        setAccount(null);
        setWork(null);
        pick("");
      }
    });
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, activity));
      document.removeEventListener("visibilitychange", check);
      data.subscription.unsubscribe();
    };
  }, [account]);
  async function login(user) {
    const next = await directory(user);
    if (!next) {
      expireSession();
      try {
        await db.auth.signOut({ scope: "local" });
      } finally {
        clearSession();
        setAccount(null);
        setWork(null);
      }
      fail("This account doesn’t have Tipon staff access.");
      return;
    }
    fail("");
    if (!deadline()) extendSession();
    setAccount(next);
    return next;
  }
  async function perform(task, onError = fail) {
    lock(
      task
        ? { target: "update", message: "Updating workspace…" }
        : { target: "refresh", message: "Refreshing clients…" },
    );
    fail("");
    try {
      await task?.();
      await login(account.user);
      return true;
    } catch (e) {
      onError(
        e.code === "23503"
          ? "A linked record prevents deletion. Check employees, attendance rules, cutoffs and assignments."
          : e.code === "PGRST116"
            ? "The record is no longer available. Refresh the page to see the latest changes."
            : e.code === "PT409"
              ? "That account is no longer available. Search again and choose a verified account."
              : e.code === "PT422"
                ? "Create and verify this account in Supabase Auth before assigning access."
                : e.code === "23505"
                  ? "This entry already exists."
                  : "Could not update the workspace. Check access and connection, then refresh.",
      );
      return false;
    } finally {
      lock(null);
    }
  }
  async function open(client, period, processing = false, page = null) {
    const target = period ? "cutoff" : processing ? "import" : page;
    lock({
      target,
      periodId: period?.id,
      message: processing
        ? "Opening biometric import…"
        : period
          ? "Opening saved cutoff…"
          : `Opening ${page}…`,
    });
    fail("");
    try {
      const [roster, rules, record] = await Promise.all([
        checked(db.rpc("tipon_roster", { p_client: client.id })),
        checked(
          db
            .from("tipon_time_rules")
            .select("grace,ot_step")
            .eq("client_id", client.id)
            .maybeSingle(),
        ),
        period
          ? checked(
              db.rpc("tipon_period", { p_client: client.id, p_id: period.id }),
            )
          : null,
      ]);
      if (!roster?.employees) throw Error();
      let saved;
      if (period) {
        saved = restore(client, record, record.pay);
        period = record;
      }
      setWork({
        client,
        period,
        saved,
        roster,
        processing,
        page,
        ruleVersion: rules ? [rules.grace, rules.ot_step] : null,
        defaults: rules ? { grace: rules.grace, otStep: rules.ot_step } : {},
      });
      window.scrollTo(0, 0);
    } catch {
      fail(
        processing
          ? "Couldn’t open biometric import. Check your connection and client access, then try again."
          : !period && page
            ? `Couldn’t open ${page}. Check your connection and client access, then try again.`
            : "Cannot open this cutoff. Check access or contact your admin to review the saved data.",
      );
    } finally {
      lock(null);
    }
  }
  if (signingOut)
    return (
      <main className="staff-entry" role="status">
        Signing out…
      </main>
    );
  if (checking)
    return (
      <main className="staff-entry" role="status">
        Checking staff access…
      </main>
    );
  if (retry)
    return (
      <main className="staff-entry">
        <section className="card">
          <p role="alert">
            Couldn’t verify staff access. Check your connection and retry.
          </p>
          <div className="flex gap-2">
            <button
              className="primary"
              onClick={() => {
                setRetry(false);
                checkSession(true);
              }}
            >
              Retry
            </button>
            <SignOutButton logout={logout} />
          </div>
        </section>
      </main>
    );
  if (!account)
    return (
      <Login notice={error} onLogin={login} clearNotice={() => fail("")} />
    );
  if (work) {
    const isAdmin = account.role.is_admin;
    const workspace = {
      ...work,
      isAdmin,
      locked:
        !isAdmin && !!(work.period?.reviewed || work.saved?.decisions.size),
      exported: () => {},
      close: async () => {
        pick(work.client.id);
        setWork(null);
        window.scrollTo(0, 0);
        await perform();
      },
      permissions: isAdmin
        ? adminPermissions
        : account.assignments.find(
            (a) =>
              a.client_id === work.client.id && a.email === account.role.email,
          ) || {},
      Requests,
      Uploads,
      Correction,
      CorrectionHistory,
      applyCorrections,
      AssignShift,
      EmployeeImport,
      ScheduleTabs,
      DailyShifts,
      importShifts: async (values) => {
        const rows = await checked(
          db
            .from("tipon_shift_templates")
            .insert(
              values.map((shift) => ({ ...shift, client_id: work.client.id })),
            )
            .select("id,name,starts,ends,schedule_id"),
        );
        setWork((w) =>
          w && w.client.id === work.client.id
            ? {
                ...w,
                roster: {
                  ...w.roster,
                  templates: [...(w.roster.templates || []), ...rows],
                },
              }
            : w,
        );
      },
      template: async (old, values) => {
        const table = db.from("tipon_shift_templates");
        let query = old
          ? (values ? table.update(values) : table.delete())
              .eq("client_id", work.client.id)
              .eq("id", old.id)
              .eq("name", old.name)
              .eq("starts", old.starts)
              .eq("ends", old.ends)
          : table.insert({ ...values, client_id: work.client.id });
        if (old)
          query = old.schedule_id
            ? query.eq("schedule_id", old.schedule_id)
            : query.is("schedule_id", null);
        const row = await checked(
          query.select("id,name,starts,ends,schedule_id").single(),
        );
        setWork((w) => {
          if (!w) return w;
          const current = w.roster.templates || [];
          const templates = !values
            ? current.filter((t) => t.id !== row.id)
            : old
              ? current.map((t) => (t.id === row.id ? row : t))
              : [...current, row];
          return { ...w, roster: { ...w.roster, templates } };
        });
      },
      assign: async ({ changes, next }) => {
        await checked(
          db.rpc("tipon_write_roster", {
            p_client: work.client.id,
            p_changes: changes,
          }),
        );
        setWork((w) => w && { ...w, roster: next });
      },
      updateRoster: async (master, id, importing = false) => {
        const { changes, next } = rosterEdit(
          work.roster,
          master,
          isAdmin,
          id,
          importing,
        );
        if (Object.values(changes).some((rows) => rows.length)) {
          await checked(
            db.rpc("tipon_write_roster", {
              p_client: work.client.id,
              p_changes: changes,
            }),
          );
          setWork((w) => w && { ...w, roster: next });
        }
      },
      timeRules: async (grace, otStep) => {
        await checked(
          db.rpc("tipon_set_time", {
            p_client: work.client.id,
            p_grace: grace,
            p_step: otStep,
            p_previous: work.ruleVersion,
          }),
        );
        setWork((w) => w && { ...w, ruleVersion: [grace, otStep] });
      },
      process: async (values) => {
        const { p_client, p_start, p_end, p_id, p_revision, p_attendance } =
          archive({ ...work, ...values, isAdmin });
        const id = await checked(
          db.rpc("tipon_process", {
            p_client,
            p_start,
            p_end,
            p_id,
            p_revision,
            p_attendance,
            p_expected_rates: isAdmin
              ? [...values.master.people].map(([id, p]) => [
                  id,
                  p.name,
                  String(p.rate ?? ""),
                  p.check || "",
                ])
              : null,
          }),
        );
        setWork(
          (w) =>
            w && {
              ...w,
              period: {
                id,
                revision: p_revision + 1,
                reviewed: !!p_attendance.outage,
                requests:
                  w.period?.requests?.map((q) => ({ ...q, archived: true })) ||
                  [],
                corrections:
                  w.period?.corrections?.map((event) => ({
                    ...event,
                    archived: true,
                  })) || [],
                starts: p_start,
                ends: p_end,
              },
            },
        );
      },
      fillIds: isAdmin
        ? async () => {
            const keys = { p_client: work.client.id, p_id: work.period.id };
            await checked(
              db.rpc("tipon_fill_ids", {
                ...keys,
                p_revision: work.period.revision,
              }),
            );
            const period = await checked(db.rpc("tipon_period", keys));
            const saved = restore(work.client, period, period.pay);
            setWork(
              (w) =>
                w && {
                  ...w,
                  period,
                  saved,
                  page: "Reports",
                  idRefresh: period.revision,
                },
            );
          }
        : undefined,
      correct: async (change) => {
        const event = await checked(
          db.rpc("tipon_correct", {
            p_client: work.client.id,
            p_id: work.period.id,
            p_revision: work.period.revision,
            p_change: change,
          }),
        );
        setWork(
          (w) =>
            w && {
              ...w,
              period: {
                ...w.period,
                ...(event.requests
                  ? event
                  : {
                      reviewed: true,
                      revision: event.revision,
                      corrections: [...(w.period.corrections || []), event],
                    }),
              },
            },
        );
      },
      review: async (change) => {
        const revision = await checked(
          db.rpc("tipon_review", {
            p_client: work.client.id,
            p_id: work.period.id,
            p_revision: work.period.revision,
            p_change: change,
          }),
        );
        setWork((w) => w && { ...w, period: { ...w.period, revision } });
      },
    };
    return <App key={work.idRefresh || 0} workspace={workspace} />;
  }
  return (
    <Directory
      {...{ account, perform, pending, open, logout, error, selected, pick }}
    />
  );
}
