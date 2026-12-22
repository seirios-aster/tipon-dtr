import { DailyShifts } from "./DailyShifts.jsx";
import { Uploads } from "./Uploads.jsx";
import { useConfirmation } from "../Confirmation.jsx";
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
  X,
  Check,
  ClipboardList,
  History,
  LogOut,
  LockKeyhole,
  Plus,
  UserRoundCog,
  Trash2,
  Eye,
  EyeOff,
} from "lucide-react";
import { LoginFeedback } from "./LoginFeedback.jsx";
import { db, deadline, extendSession, clearSession } from "./connection.mjs";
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

function AddRecord({ kind, add, busy }) {
  const people = kind === "Timekeeper email";
  const [open, show] = useState(false);
  const title = people ? "Add timekeeper" : "Add client";
  const Icon = people ? UserRoundCog : Building2;
  const errorId = React.useId();
  const {
    register,
    setError,
    setFocus,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    defaultValues: { value: "" },
    resolver: zodResolver(
      z.object({
        value: people
          ? credentials.shape.email
          : z
              .string()
              .trim()
              .min(1, "Enter a client name.")
              .max(60, "Use up to 60 characters.")
              .transform((s) => s.replace(/\s+/g, " ")),
      }),
    ),
  });
  const saving = busy || isSubmitting;
  function change(next) {
    if (saving) return;
    reset();
    show(next);
  }
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        <button className="quiet" disabled={busy}>
          <Plus />
          {title}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal staff-add"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            setFocus("value");
          }}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="line">
            <Dialog.Title className="flex items-center gap-3">
              <Icon />
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button className="plain" aria-label="Close" disabled={saving}>
                <X />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {people
              ? "Use an existing verified account. Assign clients separately after adding the timekeeper. No invitation is sent."
              : "This client will have its own employees, shifts and cutoffs."}
          </Dialog.Description>
          <form
            noValidate
            onSubmit={handleSubmit(async ({ value }) => {
              const ok = await add(value, (message) =>
                setError("value", { message }, { shouldFocus: true }),
              );
              if (ok) show(false);
            })}
          >
            <label>
              {kind}
              <input
                autoComplete="off"
                readOnly={saving}
                type={people ? "email" : "text"}
                placeholder={
                  people ? "name@company.com" : "Enter the company name"
                }
                aria-invalid={!!errors.value}
                aria-describedby={errors.value ? errorId : undefined}
                {...register("value")}
              />
            </label>
            {errors.value && (
              <small className="block mt-2" id={errorId} role="alert">
                {errors.value.message}
              </small>
            )}
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button type="button" disabled={saving}>
                  Cancel
                </button>
              </Dialog.Close>
              <button className="primary" disabled={saving}>
                {saving
                  ? "Adding…"
                  : people
                    ? "Add timekeeper"
                    : "Create client"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DeleteClient({ client, assigned, hasCutoffs, busy, remove }) {
  const blocked = hasCutoffs
    ? "Clients with saved cutoffs cannot be deleted."
    : assigned
      ? "Unassign this client’s timekeepers under Access before deleting it."
      : "";
  return (
    <div className="staff-delete">
      {blocked && <p id="client-delete-reason">{blocked}</p>}
      <Dialog.Root>
        <Dialog.Trigger asChild>
          <button
            className="plain"
            disabled={busy || !!blocked}
            aria-describedby={blocked ? "client-delete-reason" : undefined}
          >
            <Trash2 aria-hidden="true" /> Delete client
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="shade" />
          <Dialog.Content className="modal staff-delete-dialog">
            <Dialog.Title>Delete {client.name}?</Dialog.Title>
            <Dialog.Description>
              This permanently removes the client from the directory. The
              activity log keeps a record of the deletion.
            </Dialog.Description>
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button>Cancel</button>
              </Dialog.Close>
              <Dialog.Close asChild>
                <button
                  className="primary"
                  disabled={busy || !!blocked}
                  onClick={remove}
                >
                  Delete client
                </button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function Directory({
  account,
  perform,
  busy,
  open,
  logout,
  error,
  selected,
  pick,
}) {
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
  const tabs = [
    ["Cutoffs", ClipboardList],
    ...(role.is_admin
      ? [
          ["Access", UserRoundCog],
          ["Activity", History],
        ]
      : []),
  ];
  const [query, search] = useState("");
  const list = React.useRef(null);
  const searchable = clients.length > 5;
  const visible = searchable
    ? clients.filter((c) =>
        c.name.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : clients;
  useEffect(() => {
    const container = list.current;
    const active = container?.querySelector('[aria-pressed="true"]');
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
  async function removeClient() {
    const ok = await update(
      db
        .from("tipon_clients")
        .delete()
        .eq("id", client.id)
        .select("id")
        .single(),
    );
    if (ok) {
      setRemoved(client.name);
      pick("");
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
          <button className="ml-auto" onClick={() => logout()} disabled={busy}>
            <LogOut />
            Sign out
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="mg-welcome">
          <div className="mg-kicker">Staff workspace</div>
          <h1>Client timekeeping</h1>
          <p>
            {role.is_admin
              ? "Manage access and review attendance for each cutoff."
              : "Prepare employee schedules and biometric records for your assigned clients."}
          </p>
        </div>
        <nav aria-label="Staff tools">
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => select(name)}
            >
              <Icon />
              {name}
            </button>
          ))}
        </nav>
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Updating workspace…</p>}
        {removed && !error && !busy && <p role="status">Deleted {removed}.</p>}
        {tab === "Activity" ? (
          <section className="card">
            <h2>Latest 50 changes</h2>
            <p>Philippine time · Admin access only</p>
            <div className="scroll" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Record</th>
                    <th>Account ID</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((c) => (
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
                <h2>Clients</h2>
                {role.is_admin && (
                  <AddRecord
                    kind="Client name"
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
                  <button
                    key={c.id}
                    className="staff-client"
                    disabled={busy}
                    aria-pressed={client === c}
                    onClick={() => pick(c.id)}
                  >
                    <Building2 />
                    <span>{c.name}</span>
                    {client === c && <Check />}
                  </button>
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
                    ? "No clients yet. Add a client to start a cutoff."
                    : "Ask your administrator for a client assignment."}
                </p>
              ) : tab === "Cutoffs" ? (
                <>
                  <div className="line">
                    <h2>{client.name}</h2>
                    <button
                      disabled={busy}
                      className="primary"
                      onClick={() => open(client, null, true)}
                    >
                      <Plus />
                      New cutoff
                    </button>
                  </div>
                  <button
                    className="quiet mt-3"
                    disabled={busy}
                    onClick={() => open(client)}
                  >
                    <UserRoundCog /> Employees &amp; schedules
                  </button>
                  {!records.length ? (
                    <div className="staff-empty">
                      <CalendarDays />
                      <div>
                        <strong>No cutoffs yet</strong>
                        <p>
                          Set up employees and shifts, then start a new cutoff
                          to import biometric logs.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <h3 className="staff-subhead">Saved cutoffs</h3>
                  )}
                  {records.map((p) => (
                    <button
                      className="staff-period"
                      disabled={busy}
                      key={p.id}
                      onClick={() => open(client, p)}
                    >
                      <CalendarDays />
                      <span>
                        {p.starts} – {p.ends}
                        <em>
                          Revision {p.revision} ·{" "}
                          {when.format(new Date(p.updated_at))}
                        </em>
                      </span>
                      <ArrowRight />
                    </button>
                  ))}
                  {role.is_admin && (
                    <DeleteClient
                      key={client.id}
                      client={client}
                      hasCutoffs={records.length > 0}
                      assigned={assignments.some(
                        (a) => a.client_id === client.id,
                      )}
                      busy={busy}
                      remove={removeClient}
                    />
                  )}
                </>
              ) : (
                <>
                  <div className="line">
                    <h2>Access to {client.name}</h2>
                    <AddRecord
                      kind="Timekeeper email"
                      busy={busy}
                      add={(email, onError) =>
                        update(
                          db.from("tipon_staff").insert({ email }),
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
                  {staff
                    .filter((r) => !r.is_admin)
                    .map(({ email }) => {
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
                            aria-label={"Remove staff " + email}
                            onClick={() =>
                              ask({
                                title: "Remove timekeeper?",
                                description:
                                  email +
                                  " will lose staff access to all clients.",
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
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  async function logout(reason = "") {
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
    lock(true);
    fail("");
    try {
      await task();
      await login(account.user);
      return true;
    } catch (e) {
      onError(
        e.code === "23503"
          ? "A linked record prevents deletion. Check employees, attendance rules, cutoffs and assignments."
          : e.code === "PGRST116"
            ? "The record is no longer available. Refresh the page to see the latest changes."
            : e.code === "PT422"
              ? "Create and verify this account in Supabase Auth before assigning access."
              : e.code === "23505"
                ? "This entry already exists."
                : "Could not update the workspace. Check access and connection, then refresh.",
      );
      return false;
    } finally {
      lock(false);
    }
  }
  async function open(client, period, processing = false, page = null) {
    lock(true);
    fail("");
    try {
      const roster = await checked(
        db.rpc("tipon_roster", { p_client: client.id }),
      );
      if (!roster?.employees) throw Error();
      const rules = await checked(
        db
          .from("tipon_time_rules")
          .select("grace,ot_step")
          .eq("client_id", client.id)
          .maybeSingle(),
      );
      let saved;
      if (period) {
        const record = await checked(
          db.rpc("tipon_period", { p_client: client.id, p_id: period.id }),
        );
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
        "Cannot open this cutoff. Check access or contact your admin to review the saved data.",
      );
    } finally {
      lock(false);
    }
  }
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
            <button onClick={() => logout()}>Sign out</button>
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
        await perform(async () => {});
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
          const templates = (w.roster.templates || []).filter(
            (t) => t.id !== row.id,
          );
          if (values) templates.push(row);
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
      {...{ account, perform, busy, open, logout, error, selected, pick }}
    />
  );
}
