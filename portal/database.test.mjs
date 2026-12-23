import { test } from "node:test";
import assert from "node:assert/strict";
import { planRemarks } from "./assign.mjs";
import { database } from "./testDatabase.mjs";

test("Existing cutoffs backfill employee records without changing the original review", async (t) => {
  const { rows } = await database(t, (sql) =>
    sql(`
   select tipon_save(id,'2025-02-01','2025-02-01',null,0,
      '{"employees":[["01","Alex","Froneri","Packing"]],"schedules":[["01","2025-02-01","08:00","17:00","",""]],"punches":[["01","2025-02-01 08:00:00",2,null]],"settings":{}}',
      '[["01","2025-02-01",true,30]]','{"rates":[["01","Alex",800,""]],"rules":null}') from tipon_clients;
 `),
  );
  const [r] = await rows(
    "select revision,tipon_roster(client_id) roster, tipon_period(client_id,id) period from tipon_cutoffs",
  );
  assert.equal(r.revision, 1);
  assert.deepEqual(r.roster.employees, [["01", "Alex", "Packing"]]);
  assert.deepEqual(r.roster.shifts, r.period.attendance.schedules);
  assert.deepEqual(r.roster.rates, [["01", "800", ""]]);
  assert.deepEqual(r.period.decisions, [["01", "2025-02-01", true, 30]]);
  assert.equal(r.period.attendance.punches.length, 1);
});

test("PostgreSQL enforces staff, assignment, compensation, approval and revision boundaries", async (t) => {
  const { db, sql, rows, id, login } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true); set role anon",
  );
  await assert.rejects(sql("select * from tipon_clients"), /permission denied/);
  await assert.rejects(sql("delete from tipon_clients"), /permission denied/);
  await login(1);
  await sql(
    "insert into tipon_clients(name) values ('Second'); insert into tipon_staff(email) values ('staff@example.test')",
  );
  const [a, b] = await rows("select id from tipon_clients order by name");
  await sql(
    `insert into tipon_assignments values ('${a.id}','staff@example.test')`,
  );
  await assert.rejects(
    sql("insert into tipon_staff(email) values('pending@example.test')"),
    /Verified/,
  );
  const remove = (client) =>
    rows(`delete from tipon_clients where id='${client.id}' returning id`);
  await assert.rejects(remove(a), /tipon_assignments/);
  await login(4);
  assert.equal((await rows("select * from tipon_clients")).length, 0);
  await login(3);
  assert.equal((await rows("select * from tipon_staff")).length, 0);
  await assert.rejects(
    sql("insert into tipon_staff(email) values('other@example.test')"),
    /row-level|requires admin/,
  );
  await login(2);
  assert.deepEqual(await rows("select id from tipon_clients"), [a]);
  assert.deepEqual(await remove(a), []);
  assert.deepEqual(await remove(b), []);
  await assert.rejects(
    sql("update tipon_staff set is_admin=true"),
    /permission denied/,
  );
  await assert.rejects(
    sql(
      `insert into tipon_assignments values ('${b.id}','staff@example.test')`,
    ),
    /row-level/,
  );
  const rpc = async (name, ...params) =>
    (
      await db.query(
        "select " +
          name +
          "(" +
          params.map((_, i) => "$" + (i + 1)).join(",") +
          ") value",
        params.map((p) => (p && typeof p === "object" ? JSON.stringify(p) : p)),
      )
    ).rows[0].value;
  await assert.rejects(
    rpc("tipon_set_time", b.id, 0, 30, null),
    /Access denied/,
  );
  await rpc("tipon_set_time", a.id, 0, 30, null);
  await rpc("tipon_set_time", a.id, 2, 15, [0, 30]);
  await assert.rejects(
    rpc("tipon_set_time", a.id, 0, 30, [0, 30]),
    /Time rules changed/,
  );
  const day = "2025-02-01";
  const person = ["001", "Test", "Employee"];
  const shift = ["001", day, "08:00", "17:00", "", ""];
  const rate = ["001", "600", ""];
  const write = (client, changes) =>
    rpc("tipon_write_roster", client.id, changes);
  const roster = (client) => rpc("tipon_roster", client.id);
  const add = { employees: [[null, person]], shifts: [[null, shift]] };
  await assert.rejects(write(b, add), /Access denied/);
  await assert.rejects(
    write(a, { ...add, rates: [[null, rate]] }),
    /Admin only/,
  );
  await write(a, add);
  await assert.rejects(write(a, add), /Employee changed/);
  assert.deepEqual(await roster(a), {
    templates: [],
    employees: [person],
    shifts: [shift],
    rates: [],
  });
  const insertTemplate = (client) =>
    rows(
      "insert into tipon_shift_templates(client_id,name,starts,ends) values ('" +
        client.id +
        "','Day','08:00','17:00') returning id,name,starts,ends",
    );
  await assert.rejects(insertTemplate(a), /row-level/);
  await login(1);
  const [template] = await insertTemplate(a);
  await assert.rejects(insertTemplate(a), /unique/);
  await login(2);
  assert.deepEqual((await roster(a)).templates, [template]);
  assert.equal(
    (await rows("delete from tipon_shift_templates returning id")).length,
    0,
  );
  await assert.rejects(
    write(a, { template: { ...template, ends: "16:00" }, shifts: [] }),
    /template changed/,
  );
  assert.equal(await roster(b), null);
  assert.equal((await rows("select * from tipon_cutoffs")).length, 0);
  await login(1);
  await write(a, { rates: [[null, rate]] });
  await write(b, add);
  assert.deepEqual((await roster(a)).rates, [rate]);
  await assert.rejects(remove(b), /tipon_employees/);
  await login(2);
  assert.deepEqual((await roster(a)).rates, []);
  const attendance = {
    employees: [["001", "Test", "Froneri", "Employee"]],
    schedules: [shift],
    punches: [["001", day + " 08:00:00", 2, null]],
    settings: {
      cutoff: "Full file",
      anchor: "",
      through: "",
      grace: 0,
      otStep: 30,
    },
  };
  const process = (client, key = null, rev = 0) =>
    rpc("tipon_process", client.id, day, day, key, rev, attendance);
  const read = (key) => rpc("tipon_period", a.id, key);
  await assert.rejects(process(b), /Access denied/);
  const key = await process(a);
  assert.equal((await read(key)).pay, null);
  const review = (rev, change) => rpc("tipon_review", a.id, key, rev, change);
  const approve = { employee: "001", date: day, approved: true, minutes: 30 };
  await assert.rejects(review(1, approve), /Admin only/);
  await assert.rejects(review(1, { rules: { hours: 8 } }), /Admin only/);
  await assert.rejects(
    sql("update tipon_cutoffs set revision=2"),
    /permission denied/,
  );
  await assert.rejects(
    sql("update tipon_rates set daily_rate='1'"),
    /permission denied/,
  );
  await process(a, key, 1);
  await assert.rejects(process(a, key, 1), /Revision/);
  await login(1);
  await assert.rejects(
    rpc("tipon_process", a.id, day, day, key, 2, attendance, []),
    /Rate changed/,
  );
  assert.equal(await review(2, approve), 3);
  await assert.rejects(review(2, { rules: { hours: 8 } }), /Revision/);
  assert.equal(await review(3, { rules: { hours: 8 } }), 4);
  const current = await read(key);
  assert.equal(current.pay.rules.hours, 8);
  assert.deepEqual(current.decisions, [["001", day, true, 30]]);
  assert.deepEqual(current.attendance, attendance);
  await write(a, { rates: [[rate, ["001", "900", ""]]] });
  assert.equal((await read(key)).pay.rates[0][2], "600");
  await login(2);
  assert.equal((await rows("select * from tipon_pay")).length, 0);
  assert.equal((await rows("select * from tipon_history")).length, 0);
  await assert.rejects(process(a, key, 4), /Admin review/);
  await login(1);
  assert.equal(await review(4, { ...approve, approved: null }), 5);
  await login(2);
  assert.equal((await read(key)).reviewed, true);
  await assert.rejects(process(a, key, 5), /Admin review/);
  await write(a, { employees: [[person, ["001", "New name", "Employee"]]] });
  await login(1);
  assert.equal((await roster(a)).rates[0][2], "Verify rate after name change");
  assert.equal((await read(key)).pay.rates[0][1], "Test");
  attendance.employees[0][1] = "New name";
  await write(a, { employees: [[null, ["002", "Missing", ""]]] });
  await assert.rejects(process(a, key, 5), /directory changed/);
  await login(2);
  await assert.rejects(sql("delete from tipon_history"), /permission denied/);
  await login(1);
  await sql(
    "reset role; delete from auth.sessions where user_id='" + id(2) + "'",
  );
  await login(2);
  assert.equal((await rows("select * from tipon_cutoffs")).length, 0);
  await sql(
    "reset role; insert into auth.sessions values ('" +
      id(2) +
      "','" +
      id(2) +
      "')",
  );
  await sql(
    "reset role; update tipon_staff set expires_at=now()-interval '1 minute' where not is_admin",
  );
  await login(2);
  assert.equal((await rows("select * from tipon_clients")).length, 0);
  await sql("reset role; update tipon_staff set expires_at=null");
  await login(1);
  await sql("delete from tipon_staff where email='staff@example.test'");
  await assert.rejects(remove(a), /tipon_cutoffs|tipon_employees/);
  await sql(
    "reset role; delete from tipon_shifts where client_id='" +
      b.id +
      "';delete from tipon_employees where client_id='" +
      b.id +
      "'",
  );
  await login(1);
  assert.deepEqual(await remove(b), [b]);
  assert.deepEqual(await rows("select id from tipon_clients"), [a]);
  assert.deepEqual(
    await rows(
      "select previous->>'id' as id, actor from tipon_history where resource='tipon_clients' and action='DELETE'",
    ),
    [{ id: b.id, actor: id(1) }],
  );
  await login(2);
  assert.equal((await rows("select * from tipon_cutoffs")).length, 0);
  assert.equal(await roster(a), null);
  await assert.rejects(write(a, add), /Access denied/);
  await assert.rejects(review(4, approve), /Admin only/);
});

test("Member links are unique per client and stale imports cannot reassign a device", async (t) => {
  const { db, sql, rows, login } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test', true),('staff@example.test',false); insert into tipon_clients(name) values('Second')",
  );
  const [a, b] = await rows("select id from tipon_clients order by name");
  await sql(
    "insert into tipon_assignments values ('" +
      a.id +
      "','staff@example.test')",
  );
  const write = (client, ...pairs) =>
    db.query("select tipon_write_roster($1,$2)", [
      client.id,
      JSON.stringify({ employees: pairs }),
    ]);
  const old = ["01", "Alex", ""],
    linked = [...old, "009"];
  await login(1);
  await write(a, [null, old]);
  await write(a, [old, linked]);
  await write(b, [null, linked]);
  await assert.rejects(
    write(
      a,
      [null, ["02", "Sam", "", "008"]],
      [null, ["03", "Taylor", "", "009"]],
    ),
    /already linked/,
  );
  assert.equal(
    (await rows("select count(*)::int n from tipon_employees"))[0].n,
    2,
  );
  await login(2);
  await assert.rejects(
    write(a, [old, ["01", "Alex", "Lead"]]),
    /Employee changed/,
  );
  await assert.rejects(write(a, [linked, [...old, "002"]]), /requires admin/);
  assert.deepEqual(
    await rows("select tipon_roster(id)->'employees' as e from tipon_clients"),
    [{ e: [linked] }],
  );
  const data = {
    employees: [["01", "Alex", "Froneri", "", "009"]],
    schedules: [["01", "2025-02-03", "", "", "", ""]],
    settings: {},
    punches: [["01", "2025-02-03 08:00:00", 2, null]],
  };
  const process = () =>
    db.query("select tipon_process($1,'2025-02-03','2025-02-03',null,0,$2)", [
      a.id,
      JSON.stringify(data),
    ]);
  data.employees[0][4] = "099";
  await assert.rejects(process(), /directory changed/);
  data.employees[0][4] = "009";
  await process();
  await login(1);
  await write(a, [linked, [...old, "010"]]);
  const changeRate = (person) =>
    db.query("select tipon_write_roster($1,$2)", [
      a.id,
      JSON.stringify({ people: [person], rates: [[null, ["01", "750", ""]]] }),
    ]);
  await assert.rejects(changeRate(linked), /Employee changed/);
  await changeRate([...old, "010"]);
  assert.equal(
    (
      await rows(
        "select attendance->'employees'->0->>4 as prior from tipon_cutoffs",
      )
    )[0].prior,
    "009",
  );
});

test("Only direct editors can apply attendance changes, including an outage without scans", async (t) => {
  const { db, sql, rows, login } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test', true),('staff@example.test',false);insert into tipon_assignments select id,'staff@example.test' from tipon_clients",
  );
  const [{ id }] = await rows("select id from tipon_clients");
  const rpc = async (name, ...args) =>
    (
      await db.query(
        "select " +
          name +
          "(" +
          args.map((_, i) => "$" + (i + 1)).join(",") +
          ") v",
        args.map((x) => (x && typeof x === "object" ? JSON.stringify(x) : x)),
      )
    ).rows[0].v;
  const day = "2026-12-01",
    next = "2026-12-02";
  const schedules = [
    ["01", day, "22:00", "06:00", "", ""],
    ["01", next, "10:00", "18:00", "", ""],
  ];
  const attendance = {
    employees: [["01", "Alex", "Froneri", ""]],
    schedules,
    punches: [
      ["01", day + " 22:03:21", 2, null],
      ["01", next + " 18:31:00", 3, null],
    ],
    settings: {},
  };
  const outage = { ...attendance, punches: [], outage: true };
  const rates = [["01", "Alex", "", ""]];
  await login(1);
  await rpc("tipon_write_roster", id, {
    employees: [[null, ["01", "Alex", ""]]],
    shifts: schedules.map((s) => [null, s]),
  });
  await login(2);
  await assert.rejects(
    rpc("tipon_process", id, day, next, null, 0, { ...outage, outage: false }),
    /Missing punches/,
  );
  const key = await rpc("tipon_process", id, day, next, null, 0, attendance);
  const period = () => rpc("tipon_period", id, key);
  const request = {
    employee: "01",
    date: day,
    kind: "Missed time out",
    in_min: 1323,
    out_min: 1860,
    reason: "Supervisor verified",
  };
  const correct = (rev, changes = {}) =>
    rpc("tipon_correct", id, key, rev, { ...request, ...changes });
  await assert.rejects(correct(1), /Admin only/);
  await login(1);
  for (const bad of [
    { reason: " \n " },
    { reason: null },
    { date: "2026-12-03" },
    { employee: "02" },
    { in_min: 1320 },
    { out_min: 1220 },
    { out_min: 2060 },
    { kind: "Missed time in" },
    { kind: "Undo" },
  ])
    await assert.rejects(correct(1, bad), /Reason|shift|times|undo/);
  const event = await correct(1);
  assert.equal(event.actor, "admin@example.test");
  assert.equal(event.before_in, 1323);
  assert.equal(event.before_out, null);
  await assert.rejects(correct(1), /Revision/);
  await assert.rejects(correct(2), /Already/);
  await assert.rejects(
    sql("delete from tipon_corrections"),
    /permission denied/,
  );
  assert.deepEqual((await period()).attendance, attendance);
  await login(2);
  const projection = await period();
  assert.equal(projection.reviewed, true);
  assert.deepEqual(projection.corrections, [
    { employee_id: "01", work_date: day, in_min: 1323, out_min: 1860 },
  ]);
  assert.deepEqual(await rows("select * from tipon_corrections"), []);
  await assert.rejects(
    rpc("tipon_process", id, day, next, key, 2, attendance),
    /Admin review/,
  );
  await login(3);
  assert.equal(await period(), null);
  assert.equal(await rpc("tipon_private.corrections", key), null);
  await login(1);
  await correct(2, {
    date: next,
    kind: "Missed time in",
    in_min: 600,
    out_min: 1111,
  });
  for (const [rev, date, minutes] of [
    [3, day, 60],
    [4, next, 30],
  ])
    await rpc("tipon_review", id, key, rev, {
      employee: "01",
      date,
      approved: true,
      minutes,
    });
  const undone = await correct(5, {
    kind: "Undo",
    reason: "Verified the wrong exit",
  });
  assert.equal(undone.before_out, 1860);
  assert.equal(undone.out_min, null);
  assert.deepEqual((await period()).decisions, [["01", next, true, 30]]);
  await rpc("tipon_process", id, day, next, key, 6, attendance, rates);
  const history = (await period()).corrections;
  assert.equal(history.length, 3);
  assert.ok(history.every((e) => e.archived));
  await login(2);
  assert.deepEqual((await period()).corrections, []);
  await login(1);
  const blank = await rpc(
    "tipon_process",
    id,
    day,
    day,
    null,
    0,
    outage,
    rates,
  );
  const verified = await rpc("tipon_correct", id, blank, 1, {
    ...request,
    kind: "Power outage",
  });
  assert.equal(verified.before_in, null);
  assert.equal(verified.before_out, null);
  assert.deepEqual(
    (await rpc("tipon_period", id, blank)).attendance.punches,
    [],
  );
  const boundary = {
    ...attendance,
    punches: [...attendance.punches, ["01", next + " 09:00:00", 4, null]],
  };
  await rpc("tipon_process", id, day, day, blank, 2, boundary, rates);
  await assert.rejects(
    rpc("tipon_correct", id, blank, 3, { ...request, out_min: 2010 }),
    /Ineligible/,
  );
  await rpc("tipon_correct", id, blank, 3, { ...request, out_min: 1980 });
  await sql("reset role; set role anon");
  await assert.rejects(correct(7), /permission denied/);
});

test("Correction permissions belong to a single assignment, with immutable proposals and separate review", async (t) => {
  const { sql, rows, login, db } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true),('staff@example.test',false),('other@example.test',false);insert into tipon_clients(name) values ('Second')",
  );
  const [one, two] = await rows("select id from tipon_clients order by name");
  await login(1);
  await sql(
    "insert into tipon_assignments(client_id,email) select id,'staff@example.test' from tipon_clients",
  );
  const grants = async (patch) =>
    rows(
      "update tipon_assignments set " +
        patch +
        " where client_id='" +
        one.id +
        "' and email='staff@example.test' returning can_apply",
    );
  const perms = await rows(
    "select can_submit,can_track,can_review,can_audit,can_apply from tipon_assignments",
  );
  assert.deepEqual(perms[0], {
    can_submit: true,
    can_track: true,
    can_review: false,
    can_audit: false,
    can_apply: false,
  });
  const date = "2026-12-01";
  const rpc = async (name, ...args) =>
    (
      await db.query(
        "select " +
          name +
          "(" +
          args.map((_, i) => "$" + (i + 1)).join(",") +
          ") v",
        args.map((x) => (x && typeof x === "object" ? JSON.stringify(x) : x)),
      )
    ).rows[0].v;
  const shift = ["12", date, "08:00", "17:00", "", "RD"];
  for (const c of [one, two]) {
    const [template] = await rows(
      "insert into tipon_shift_templates(client_id,name,starts,ends,schedule_id) values ('" +
        c.id +
        "','Day','08:00','17:00','7') returning id,name,starts,ends,schedule_id",
    );
    await rpc("tipon_write_roster", c.id, {
      template,
      employees: [[null, ["12", "Alex", "", "101"]]],
      shifts: [[null, [...shift, template.id]]],
    });
    const roster = await rpc("tipon_roster", c.id);
    assert.equal(roster.shifts[0][6], template.id);
    assert.equal(roster.templates[0].schedule_id, "7");
    const snapshot = {
      employees: [["12", "Alex", "Test", "", "101"]],
      schedules: [[...shift, "7"]],
      punches: [],
      settings: {},
      outage: true,
    };
    await login(2);
    await assert.rejects(
      rpc("tipon_process", c.id, date, date, null, 0, {
        ...snapshot,
        schedules: [[...shift, "8"]],
      }),
      /directory changed/,
    );
    c.cutoff = await rpc("tipon_process", c.id, date, date, null, 0, snapshot);
    await login(1);
  }
  const read = (c = one) => rpc("tipon_period", c.id, c.cutoff);
  const change = (rev, action, c = one) =>
    rpc("tipon_correct", c.id, c.cutoff, rev, action);
  const proposal = {
    employee: "12",
    date,
    kind: "Power outage",
    in_min: 480,
    out_min: 1080,
    reason: "Signed sheet",
  };
  const submit = { ...proposal, operation: "submit" };
  await login(2);
  assert.deepEqual(await grants("can_apply=true"), []);
  await assert.rejects(
    sql("select * from tipon_correction_requests"),
    /permission denied/,
  );
  const pending = await change(1, submit);
  assert.equal(pending.requests[0].status, "Pending");
  assert.equal(pending.requests[0].mine, true);
  assert.deepEqual(pending.corrections, []);
  assert.equal((await read()).attendance.punches.length, 0);
  const id = pending.requests[0].id;
  await assert.rejects(change(2, submit), /Pending request/);
  await assert.rejects(change(2, { operation: "approve", id }), /Admin only/);
  await login(3);
  assert.equal(await read(), null);
  assert.deepEqual(await rpc("tipon_private.requests", one.cutoff), []);
  await login(1);
  assert.equal((await read()).requests[0].requester, "staff@example.test");
  await assert.rejects(change(2, proposal), /Pending request/);
  await assert.rejects(
    change(2, { id, operation: "reject", reason: " " }),
    /reason/,
  );
  await grants("can_review=true,can_apply=true,can_track=false");
  await login(2);
  assert.deepEqual((await read()).requests, []);
  await assert.rejects(
    change(2, { operation: "approve", id }),
    /Separate reviewer/,
  );
  await assert.rejects(change(1, proposal, two), /Admin only/);
  await login(1);
  await change(2, { id, operation: "reject", reason: "Verify gate log" });
  await grants("can_track=true,can_submit=false");
  await login(2);
  assert.equal((await read()).requests[0].rejection, "Verify gate log");
  await assert.rejects(change(3, submit), /Admin only/);
  await login(1);
  const request = (await change(3, submit)).requests[0];
  await login(2);
  const accepted = await change(4, {
    id: request.id,
    operation: "approve",
    out_min: 1200,
  });
  assert.equal(accepted.corrections[0].out_min, 1080);
  assert.equal(accepted.corrections[0].reason, undefined);
  await assert.rejects(
    change(4, { id: request.id, operation: "approve" }),
    /Revision/,
  );
  await assert.rejects(
    change(5, { id: request.id, operation: "approve" }),
    /Request changed/,
  );
  await change(5, { ...proposal, kind: "Undo" });
  await change(6, proposal);
  await assert.rejects(
    rpc("tipon_review", one.id, one.cutoff, 7, { rules: {} }),
    /Admin only/,
  );
  assert.equal((await read()).pay, null);
  await login(1);
  await grants("can_audit=true,can_apply=false");
  await sql(
    "update tipon_shift_templates set schedule_id='42' where client_id='" +
      one.id +
      "'",
  );
  await login(2);
  const audit = await read();
  assert.equal(audit.attendance.schedules[0][6], "7");
  assert.equal(audit.corrections[0].reason, "Signed sheet");
  assert.equal(audit.requests[0].reviewer, "staff@example.test");
  await assert.rejects(change(7, { ...proposal, kind: "Undo" }), /Admin only/);
  await login(1);
  await sql("delete from tipon_assignments where client_id='" + one.id + "'");
  await login(2);
  assert.equal(await read(), null);
  assert.deepEqual((await read(two)).requests, []);
  const other = (await change(1, submit, two)).requests[0];
  const withdrawn = await change(
    2,
    { id: other.id, operation: "withdraw" },
    two,
  );
  assert.equal(withdrawn.requests[0].status, "Withdrawn");
  assert.deepEqual(withdrawn.corrections, []);
});

test("Fill only missing IDs on a saved outage while preserving corrected hours and OT", async (t) => {
  const { db, sql, rows, login } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true),('staff@example.test',false); insert into tipon_assignments(client_id,email) select id,'staff@example.test' from tipon_clients",
  );
  const [{ id }] = await rows("select id from tipon_clients");
  const day = "2026-12-01";
  await login(1);
  const [template] = await rows(
    "insert into tipon_shift_templates(client_id,name,starts,ends) values ('" +
      id +
      "','Day','08:00','17:00') returning id,name,starts,ends",
  );
  const emp = ["12", "Test", ""],
    shift = ["12", day, "08:00", "17:00", "", ""];
  const write = (changes) =>
    db.query("select tipon_write_roster($1,$2)", [id, JSON.stringify(changes)]);
  await write({
    employees: [[null, emp]],
    template,
    shifts: [[null, [...shift, template.id]]],
  });
  await assert.rejects(sql("delete from tipon_shift_templates"), /foreign key/);
  const snapshot = {
    employees: [["12", "Test", "Example", ""]],
    schedules: [shift],
    punches: [],
    settings: {},
    outage: true,
  };
  const [{ key }] = (
    await db.query("select tipon_process($1,$2,$2,null,0,$3,$4) as key", [
      id,
      day,
      JSON.stringify(snapshot),
      JSON.stringify([["12", "Test", "", ""]]),
    ])
  ).rows;
  const fill = (rev) =>
    db.query("select tipon_fill_ids($1,$2,$3)", [id, key, rev]);
  await db.query("select tipon_correct($1,$2,1,$3)", [
    id,
    key,
    JSON.stringify({
      employee: "12",
      date: day,
      kind: "Power outage",
      in_min: 480,
      out_min: 1080,
      reason: "signed",
    }),
  ]);
  await db.query("select tipon_review($1,$2,2,$3)", [
    id,
    key,
    JSON.stringify({ employee: "12", date: day, minutes: 60, approved: true }),
  ]);
  await assert.rejects(fill(3), /No matching/);
  await write({ employees: [[emp, [...emp, "999"]]] });
  await sql("update tipon_shift_templates set schedule_id='7'");
  await login(2);
  await assert.rejects(fill(3), /Admin only/);
  await login(1);
  await assert.rejects(fill(2), /Revision/);
  await fill(3);
  const saved = (await db.query("select tipon_period($1,$2) as p", [id, key]))
    .rows[0].p;
  assert.equal(saved.attendance.employees[0][4], "999");
  assert.equal(saved.attendance.schedules[0][6], "7");
  assert.equal(saved.revision, 4);
  assert.equal(saved.corrections[0].archived, false);
  assert.equal(saved.corrections[0].out_min, 1080);
  assert.deepEqual(saved.decisions, [["12", day, true, 60]]);
  await sql("update tipon_shift_templates set schedule_id='8'");
  await assert.rejects(fill(4), /No matching/);
});

test("Client names are admin-only, unique and retain assigned access and identity", async (t) => {
  const { sql, rows, login } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true),('staff@example.test',false); insert into tipon_assignments(client_id,email) select id,'staff@example.test' from tipon_clients",
  );
  await login(2);
  const [original] = await rows("select id,name from tipon_clients");
  assert.deepEqual(
    await rows("update tipon_clients set name='Blocked' returning id"),
    [],
  );
  await login(1);
  await sql("insert into tipon_clients(name) values ('Other client')");
  await assert.rejects(
    sql("update tipon_clients set name='other CLIENT' where name='Froneri'"),
    /unique/,
  );
  await assert.rejects(
    sql("update tipon_clients set id=gen_random_uuid()"),
    /permission denied/,
  );
  assert.deepEqual(
    await rows(
      "update tipon_clients set name='New name' where name='Froneri' returning id",
    ),
    [{ id: original.id }],
  );
  assert.deepEqual(
    await rows(
      "update tipon_clients set name='Stale' where name='Froneri' returning id",
    ),
    [],
  );
  await login(2);
  assert.deepEqual(await rows("select id,name from tipon_clients"), [
    { id: original.id, name: "New name" },
  ]);
});

test("Only active admins can search verified non-staff accounts and enroll the selected identity", async (t) => {
  const { sql, rows, login, id } = await database(t);
  const search = "select * from tipon_search_timekeepers('EXAMPLE')";
  const add = `select tipon_add_timekeeper('${id(3)}','other@example.test')`;
  await sql(`
    insert into tipon_staff(email,is_admin) values ('admin@example.test',true),('staff@example.test',false);
    insert into auth.users values
      ('${id(5)}','removed@example.test',now(),now(),null),
      ('${id(6)}','blocked@example.test',now(),null,now()+interval '1 day');
    set role anon;
  `);
  await assert.rejects(rows(search), /permission denied/);
  await assert.rejects(rows(add), /permission denied/);
  for (const n of [2, 3]) {
    await login(n);
    await assert.rejects(rows(search), /Admin access/);
    await assert.rejects(rows(add), /Admin access/);
  }
  await login(1);
  assert.deepEqual(await rows(search), [
    { user_id: id(3), email: "other@example.test" },
  ]);
  for (const term of ["  ", "e", "%%", "__"]) {
    assert.deepEqual(
      await rows(`select * from tipon_search_timekeepers('${term}')`),
      [],
    );
  }
  await assert.rejects(
    rows(`select tipon_add_timekeeper('${id(4)}','other@example.test')`),
    /eligible/,
  );
  await assert.rejects(
    rows(`select tipon_add_timekeeper('${id(6)}','blocked@example.test')`),
    /eligible/,
  );
  await sql(
    "reset role; update auth.users set email='changed@example.test' where email='other@example.test'",
  );
  await login(1);
  await assert.rejects(rows(add), /eligible/);
  await rows(`select tipon_add_timekeeper('${id(3)}','changed@example.test')`);
  assert.deepEqual(await rows(search), []);
  assert.deepEqual(
    await rows(`select is_admin from tipon_staff where user_id='${id(3)}'`),
    [{ is_admin: false }],
  );
  assert.deepEqual(await rows("select * from tipon_assignments"), []);
  await sql("reset role; delete from auth.sessions");
  await login(1);
  await assert.rejects(rows(search), /Admin access/);
});

test("Shift names can repeat across codes while each client keeps distinct coded and uncoded choices", async (t) => {
  const { db, rows, login, sql } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true)",
  );
  await login(1);
  await sql("insert into tipon_clients(name) values ('Second')");
  const [a, b] = await rows("select id from tipon_clients order by name");
  const insert = (client, name, code) =>
    db.query(
      "insert into tipon_shift_templates(client_id,name,starts,ends,schedule_id) values ($1,$2,'08:00','17:00',$3)",
      [client.id, name, code],
    );
  await insert(a, "Day shift", "35");
  await insert(a, "Day shift", "36");
  await insert(a, "Day shift", null);
  await insert(b, "Day shift", "35");
  await insert(b, "Day shift", null);
  await assert.rejects(insert(a, "Day shift", "35"), { code: "23505" });
  await assert.rejects(insert(a, "Another name", "35"), { code: "23505" });
  await assert.rejects(insert(a, "DAY SHIFT", null), { code: "23505" });
  await assert.rejects(
    sql(
      "update tipon_shift_templates set schedule_id=null where schedule_id='36'",
    ),
    { code: "23505" },
  );
  await sql(
    "update tipon_shift_templates set schedule_id='37' where schedule_id='36'",
  );
  const [{ roster }] = await rows("select tipon_roster('" + a.id + "') roster");
  assert.deepEqual(roster.templates.map((s) => s.schedule_id || "").sort(), [
    "",
    "35",
    "37",
  ]);
});

test("Timekeepers persist bulk remarks atomically and cannot overwrite a stale schedule", async (t) => {
  const { db, sql, login, rows } = await database(t);
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true),('staff@example.test',false)",
  );
  await login(1);
  const [{ id }] = await rows("select id from tipon_clients limit 1");
  await sql(
    `insert into tipon_assignments values ('${id}','staff@example.test')`,
  );
  const [template] = await rows(
    `insert into tipon_shift_templates(client_id,name,starts,ends,schedule_id) values ('${id}','Late','22:00','06:00','36') returning id`,
  );
  const write = (changes) =>
    db.query("select tipon_write_roster($1,$2)", [id, JSON.stringify(changes)]);
  const read = async () =>
    (await rows(`select tipon_roster('${id}') as roster`))[0].roster;
  const late = [
    "001",
    "2025-02-04",
    "22:00",
    "06:00",
    "Packing",
    "",
    template.id,
  ];
  await write({
    employees: [[null, ["001", "Alex", ""]]],
    shifts: [[null, late]],
  });
  await login(2);
  const source = await read();
  const args = [
    new Set(["001"]),
    { from: "2025-02-03", to: "2025-02-04" },
    [1, 2],
  ];
  const plan = planRemarks(source, "SH", ...args);
  const changed = [...late];
  changed[5] = "RD";
  await write({ shifts: [[late, changed]] });
  await assert.rejects(write(plan.changes), /Shift changed/);
  assert.deepEqual((await read()).shifts, [changed]);
  const refreshed = planRemarks(await read(), "SH", ...args);
  await write(refreshed.changes);
  assert.deepEqual((await read()).shifts, [
    ["001", "2025-02-03", "", "", "", "SH"],
    changed,
  ]);
  await write(planRemarks(await read(), "SH", ...args, true).changes);
  assert.deepEqual((await read()).shifts[1], [
    ...late.slice(0, 5),
    "SH",
    template.id,
  ]);
});
