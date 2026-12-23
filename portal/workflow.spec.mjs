import { test, expect } from "@playwright/test";
import Excel from "exceljs";
import { database } from "./testDatabase.mjs";

// Exercise the real migrations and browser together without sending any
// credentials, employee data or test writes to Supabase.
test("Delegate correction rights, review a proposal and download both upload files", async ({
  page,
}) => {
  test.setTimeout(90000);
  let cleanup;
  const { sql, rows, login, id, db } = await database({
    after: (cb) => {
      cleanup = cb;
    },
  });
  const staff = "staff@example.test",
    admin = "admin@example.test";
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await sql(
      "insert into tipon_staff(email,is_admin) values ('admin@example.test',true),('staff@example.test',false);insert into tipon_assignments(client_id,email) select id,'staff@example.test' from tipon_clients",
    );
    let who = 1;
    await page.route("https://*.supabase.co/**", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname.split("/").at(-1);
      try {
        let data = [];
        if (path === "token") {
          who = req.postDataJSON().email === staff ? 2 : 1;
          await login(who);
          data = {
            user: { id: id(who), email: who === 1 ? admin : staff },
            access_token: "fictional",
            refresh_token: "fake",
            expires_in: 3600,
            token_type: "bearer",
          };
        }
        if (path === "tipon_shift_templates") {
          const t = req.postDataJSON();
          if (Array.isArray(t)) {
            data = (
              await db.query(
                "insert into tipon_shift_templates(client_id,name,starts,ends,schedule_id) select client_id,name,starts,ends,schedule_id from jsonb_populate_recordset(null::tipon_shift_templates,$1::jsonb) returning id,name,starts,ends,schedule_id",
                [JSON.stringify(t)],
              )
            ).rows;
          } else
            data = (
              await db.query(
                "insert into tipon_shift_templates(client_id,name,starts,ends,schedule_id) values($1,$2,$3,$4,$5) returning id,name,starts,ends,schedule_id",
                [t.client_id, t.name, t.starts, t.ends, t.schedule_id],
              )
            ).rows[0];
        }
        if (path === "tipon_assignments" && req.method() === "PATCH") {
          const v = req.postDataJSON();
          data = (
            await db.query(
              "update tipon_assignments set can_submit=$1,can_track=$2,can_apply=$3,can_review=$4,can_audit=$5 where email=$6 and client_id=$7 returning email",
              [
                v.can_submit,
                v.can_track,
                v.can_apply,
                v.can_review,
                v.can_audit,
                url.searchParams.get("email").slice(3),
                url.searchParams.get("client_id").slice(3),
              ],
            )
          ).rows[0];
        } else if (
          [
            "tipon_clients",
            "tipon_staff",
            "tipon_cutoffs",
            "tipon_assignments",
            "tipon_time_rules",
          ].includes(path)
        ) {
          data = await rows("select * from " + path);
          if (path === "tipon_staff" && url.searchParams.has("user_id"))
            data = data.find((r) => r.user_id === id(who));
        }
        if (path === "tipon_search_timekeepers") {
          data = (
            await db.query("select * from tipon_search_timekeepers($1)", [
              req.postDataJSON().p_search,
            ])
          ).rows;
        }
        const calls = {
          tipon_add_timekeeper: ["p_user_id", "p_email"],
          tipon_fill_ids: ["p_client", "p_id", "p_revision"],
          tipon_roster: ["p_client"],
          tipon_write_roster: ["p_client", "p_changes"],
          tipon_period: ["p_client", "p_id"],
          tipon_process: [
            "p_client",
            "p_start",
            "p_end",
            "p_id",
            "p_revision",
            "p_attendance",
            "p_expected_rates",
          ],
          tipon_correct: ["p_client", "p_id", "p_revision", "p_change"],
        };
        if (Object.hasOwn(calls, path)) {
          const params = req.postDataJSON(),
            args = calls[path];
          const q =
            "select " +
            path +
            "(" +
            args.map((_, i) => "$" + (i + 1)).join(",") +
            ") as result";
          data = (
            await db.query(
              q,
              args.map((k) =>
                typeof params[k] === "object" && params[k] !== null
                  ? JSON.stringify(params[k])
                  : params[k],
              ),
            )
          ).rows[0].result;
        }
        await route.fulfill({ json: data });
      } catch (e) {
        errors.push(path + " " + e.message);
        await route.fulfill({ status: 409, json: { code: e.code } });
      }
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const field = (name) => page.getByLabel(name, { exact: true });
    const nav = (name) =>
      page
        .getByRole("navigation", { name: "Management" })
        .getByRole("button", { name })
        .click();
    await page.goto("./");
    async function signIn(email) {
      if (process.env.VITE_TIPON_EMAIL_OTP === "true")
        await btn("Use a password instead").click();
      await field("Work email").fill(email);
      await page.locator("input[name=password]").fill("fictional-test");
      await btn("Sign in").click();
      await expect(btn("Import biometric logs")).toBeVisible();
    }
    async function signOut() {
      await btn("Back to clients").click();
      await btn("Sign out").click();
      const prompt = page.getByRole("alertdialog", {
        name: "Sign out of Tipon?",
      });
      await expect(
        prompt.getByRole("button", { name: "Stay signed in" }),
      ).toBeFocused();
      const reloaded = page.waitForEvent(
        "framenavigated",
        (frame) => frame === page.mainFrame(),
      );
      await prompt
        .getByRole("button", { name: "Sign out", exact: true })
        .click();
      await reloaded;
      await expect(field("Work email")).toBeVisible();
    }
    const day = "2026-12-01";
    await signIn(admin);
    await btn("Access").click();
    await btn("Add timekeeper").click();
    const accountPicker = page.getByRole("dialog", { name: "Add timekeeper" });
    const email = accountPicker.getByRole("combobox");
    const enroll = accountPicker.getByRole("button", {
      name: "Add timekeeper",
    });
    await expect(email).toBeFocused();
    await email.fill("pending");
    await expect(accountPicker.getByText(/No matches/)).toBeVisible();
    await email.fill("EXAMPLE");
    await expect(accountPicker.getByRole("option")).toHaveCount(1);
    await expect(enroll).toBeDisabled();
    await accountPicker
      .getByRole("option", { name: "other@example.test" })
      .click();
    await expect(enroll).toBeEnabled();
    await email.fill("oth");
    await expect(enroll).toBeDisabled();
    await expect(accountPicker.getByRole("option")).toHaveCount(1);
    await email.press("Enter");
    await expect(email).toHaveValue("other@example.test");
    await enroll.click();
    await expect(accountPicker).toHaveCount(0);
    await expect(btn("Assign other@example.test")).toBeVisible();
    await btn("Permissions for " + staff).click();
    await expect(field("Submit corrections")).toBeChecked();
    await expect(field("Track own requests")).toBeChecked();
    await expect(field("Apply and undo directly")).not.toBeChecked();
    await field("Approve or reject").check();
    await btn("Save permissions").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await btn("Cutoffs").click();
    await btn("Employees").click();
    await btn("Add employee").click();
    await field("Biometric No.").fill("01");
    await field("Member ID").fill("123");
    await field("Member Name").fill("Alex Sample");
    await field("Work date").fill(day);
    await field("Start").fill("08:00");
    await field("End").fill("17:00");
    await btn("Save employee").click();
    await expect(btn("Edit employee 01")).toBeVisible();
    await signOut();
    await signIn(staff);
    await expect(btn("Access")).toHaveCount(0);
    await btn("Import biometric logs").click();
    await field("Biometric file").setInputFiles({
      name: "file.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Employee ID,Timestamp\n01,2026-12-01 08:00:23"),
    });
    await btn("Review daily shifts").click();
    await btn("Process DTR").click();
    await btn("Request correction for 01 on " + day).click();
    await field("Time out").fill("18:00");
    const comparison = page.getByRole("group", { name: "Punch comparison" });
    await expect(comparison).toContainText("Out · Missing");
    await expect(comparison).toContainText("Out · 18:00");
    await field("Reason").fill("Signed log verified");
    await btn("Submit request").click();
    await expect(
      page.getByText("Correction pending", { exact: true }),
    ).toBeVisible();
    await nav("Reports");
    await expect(btn("Review daily shifts")).toHaveCount(0);
    await btn("Review held shifts").click();
    await expect(field("Show")).toHaveValue("Held shifts");
    await nav("Reports");
    await btn("Review corrections").click();
    await expect(comparison).toContainText("Out · Missing");
    await expect(page.getByText("Pending", { exact: true })).toBeVisible();
    await expect(btn("Approve request for 01 on " + day)).toHaveCount(0);
    await signOut();
    await signIn(admin);
    await btn("Employees").click();
    await nav("Schedules");
    await page.getByRole("tab", { name: "Shifts" }).click();
    await expect(field("Shift name")).toHaveCount(0);
    await btn("New shift").click();
    await expect(field("Shift name")).toBeFocused();
    await field("Shift name").fill("Day shift");
    await field("Shift code").fill("7");
    await btn("Add shift").click();
    await expect(btn("Edit Day shift (7)")).toBeVisible();
    await expect(field("Shift name")).toHaveCount(0);
    await btn("New shift").click();
    await expect(field("Shift name")).toBeFocused();
    await field("Shift name").fill("Day shift");
    await field("Shift code").fill("7");
    await btn("Add shift").click();
    await expect(page.getByRole("alert")).toContainText(
      "Shift code 7 is already in use",
    );
    expect(errors.pop()).toContain("tipon_schedule_id_per_client");
    await field("Shift code").fill("8");
    await field("Shift start").fill("12:00");
    await field("Shift end").fill("21:00");
    await btn("Add shift").click();
    await expect(btn("Edit Day shift (8)")).toBeVisible();
    const shiftsTable = page.getByRole("table", {
      name: "Shifts",
      exact: true,
    });
    await expect(
      shiftsTable.locator("tbody tr").first().locator("td"),
    ).toHaveText(["Day shift", "7", /08:00$/, /17:00$/, /Edit.*Remove/]);
    await btn("Sort Shift code").click();
    await btn("Sort Shift code").click();
    await expect(
      shiftsTable.locator("tbody tr").first().locator("td").nth(1),
    ).toHaveText("8");
    await btn("Sort Shift code").click();
    await btn("Filter Shift code").click();
    await page.getByRole("checkbox", { name: "7", exact: true }).uncheck();
    await btn("Apply").click();
    await expect(shiftsTable.locator("tbody tr")).toHaveCount(1);
    await expect(btn("Edit Day shift (8)")).toBeVisible();
    await btn("Remove Shift code filter").click();
    await btn("Edit Day shift (8)").click();
    await expect(
      page.getByRole("dialog", { name: "Edit shift" }),
    ).toBeVisible();
    await expect(field("Shift code")).toHaveValue("8");
    await btn("Cancel").click();
    await expect(btn("Edit Day shift (8)")).toBeFocused();
    await btn("Edit Day shift (8)").click();
    await field("Shift name").fill("Evening");
    await page.keyboard.press("Escape");
    await btn("Keep editing").click();
    await expect(field("Shift name")).toHaveValue("Evening");
    await btn("Cancel").click();
    await btn("Discard changes").click();
    await expect(btn("Edit Day shift (8)")).toBeFocused();
    const removeShift = btn("Remove Day shift (7)");
    await expect(removeShift).toHaveCSS("color", "rgb(180, 35, 52)");
    await expect(removeShift).toHaveCSS(
      "background-color",
      "rgb(255, 240, 241)",
    );
    await removeShift.hover();
    await expect(removeShift).toHaveCSS(
      "background-color",
      "rgb(255, 225, 228)",
    );
    await removeShift.click();
    await expect(
      page.getByRole("alertdialog", { name: "Remove Day shift (7)?" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("tab", { name: "Assignments" }).click();
    await btn("Assign shift").click();
    const choices = page.getByRole("combobox", { name: "Shift", exact: true });
    await expect(choices.locator("option")).toHaveText([
      "Day shift (7) · 08:00–17:00",
      "Day shift (8) · 12:00–21:00",
    ]);
    await btn("Cancel").click();
    await expect(choices).toHaveCount(0);
    await btn("Back to clients").click();
    const savedCutoff = page.getByRole("button", {
      name: /2026-12-01.*Revision/,
    });
    await expect(savedCutoff).toBeEnabled();
    const reads = new Set();
    let release;
    const waiting = new Promise((resolve) => {
      release = resolve;
    });
    const loading = /\/(tipon_roster|tipon_time_rules|tipon_period)(\?|$)/;
    await page.route(loading, async (route) => {
      reads.add(new URL(route.request().url()).pathname.split("/").at(-1));
      await waiting;
      await route.fallback();
    });
    const initialBox = await savedCutoff.boundingBox();
    await savedCutoff.click();
    try {
      await expect.poll(() => reads.size).toBe(3);
      await expect(savedCutoff).toHaveAttribute("aria-busy", "true");
      expect(await savedCutoff.boundingBox()).toEqual(initialBox);
    } finally {
      release();
    }
    await expect(btn("Back to clients")).toBeVisible();
    await page.unroute(loading);
    await nav("Schedules");
    await page.getByRole("tab", { name: "Shifts" }).click();
    for (const code of [7, 8])
      await expect(btn("Edit Day shift (" + code + ")")).toBeVisible();
    const [template] = await Promise.all([
      page.waitForEvent("download"),
      btn("Download template").click(),
    ]);
    const wb = await new Excel.Workbook().xlsx.readFile(await template.path());
    expect(wb.worksheets[0].getRow(1).values.slice(1)).toEqual([
      "Code",
      "Time In",
      "Time Out",
      "Shift name",
    ]);
    const loadShifts = async () =>
      field("Shift workbook").setInputFiles({
        name: "Sample.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: await wb.xlsx.writeBuffer(),
      });
    wb.worksheets[0].addRows([
      [7, "0800", "1700", "Day shift"],
      [8, "2200", "0600", "Night shift"],
      [10, "2300", "0700", "Night shift"],
    ]);
    await btn("Import shifts").click();
    await loadShifts();
    await expect(btn("Import 1 shift")).toBeDisabled();
    await expect(page.getByText(/Already saved as Day shift/)).toBeVisible();
    await btn("Change file").click();
    wb.worksheets[0].getCell("A3").value = 9;
    await loadShifts();
    await expect(btn("Import 2 shifts")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(btn("Edit Night shift (9)")).toHaveCount(0);
    await btn("Import shifts").click();
    await loadShifts();
    await btn("Import 2 shifts").click();
    await expect(btn("Edit Night shift (9)")).toBeVisible();
    await expect(btn("Edit Night shift (10)")).toBeVisible();
    await expect(page.getByText("2 shifts imported.")).toBeVisible();
    await expect(page.getByText(/Work dates ·/)).not.toBeVisible();
    await nav("Corrections");
    await btn("Approve request for 01 on " + day).click();
    const decision = page.getByRole("dialog");
    await expect(decision).toContainText("Out · Missing");
    await expect(decision).toContainText("Out · 18:00");
    await expect(decision).toContainText("Signed log verified");
    await btn("Approve request").click();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await nav("Reports");
    await expect(btn("Schedule (.xlsx)")).toBeDisabled();
    await expect(page.getByText("Export blocked")).toBeVisible();
    await btn("Fill missing IDs").click();
    await btn("Fill IDs").click();
    await expect(btn("Timekeeping (.xlsx)")).toBeEnabled();
    await expect(page.getByText("Ready to export")).toBeVisible();
    await nav("Corrections");
    await page.reload();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await signOut();
    await signIn(staff);
    await page.getByRole("button", { name: /2026-12-01.*Revision/ }).click();
    await nav("Corrections");
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await expect(btn("Correction history")).toHaveCount(0);
    await nav("Reports");
    await expect(field("Include gross pay estimate")).toHaveCount(0);
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [kind, sheet] of [
      ["Schedule", "Sheet2"],
      ["Timekeeping", "DAILIES"],
    ]) {
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        btn(kind + " (.xlsx)").click(),
      ]);
      const book = await new Excel.Workbook().xlsx.readFile(await dl.path());
      expect(book.worksheets.map((s) => s.name)).toEqual([sheet]);
      const row = book.worksheets[0].getRow(2);
      expect(row.getCell(1).value).toBe(123);
      expect(row.getCell(4).value).toEqual(
        sheet === "Sheet2" ? 7 : new Date("1899-12-30T18:00:00Z"),
      );
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.setViewportSize({ width: 1280, height: 800 });
    await btn("Back to clients").click();
    await db.query(
      "select tipon_write_roster((select id from tipon_clients limit 1),$1)",
      [
        JSON.stringify({
          employees: [[null, ["002", "River Sample", "", "9876"]]],
        }),
      ],
    );
    await btn("Import biometric logs").click();
    await field("Biometric file").setInputFiles({
      name: "shift.DAT",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(
        "  01\t2026-12-04 07:59:22\t1\t0\t1\t0\r\n  01\t2026-12-04 17:00:12\t1\t1\t1\t0\r\n002\t2026-12-04 07:59:20\t1\t0\t1\t0\r\n002\t2026-12-04 17:04:00\t1\t1\t1\t0\r\n01\t2026-12-05 08:45:00\t1\t0\t1\t0",
      ),
    });
    await btn("Review daily shifts").click();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.getByText("Review 2 suggestions").click();
    const preview = page.getByRole("region", {
      name: "All suggested assignments",
    });
    await expect(preview).toContainText("River Sample");
    await expect(preview).toContainText("Alex Sample");
    await expect(btn("Apply 2 for 2 employees")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    const picker = page.getByRole("button", { name: /^Employee ·/ });
    await picker.click();
    const find = page.getByRole("combobox", { name: "Find employee" });
    await find.fill("absent");
    await expect(page.getByText("No matching employees.")).toBeVisible();
    await find.fill("9876");
    await expect(
      page.getByRole("option", { name: /River Sample/ }),
    ).toBeVisible();
    await find.fill("002");
    await find.press("Enter");
    await expect(picker).toContainText("River Sample");
    await picker.click();
    await find.fill("alex");
    await page.getByRole("option", { name: /Alex Sample/ }).click();
    await field("Workdays").selectOption("Punch issues");
    await expect(
      page.locator('select[aria-label^="Shift code for"]'),
    ).toHaveCount(1);
    await expect(page.locator(".scope-preview")).toHaveCount(0);
    await field("Workdays").selectOption("Suggested shifts");
    await btn("Apply 1 visible for this employee only").click();
    await expect(btn("Show all days")).toBeVisible();
    await btn("Show all days").click();
    await page.getByText("Review 1 suggestion", { exact: true }).click();
    await expect(preview).toContainText("River Sample");
    await expect(preview).not.toContainText("Alex Sample");
    await btn("Apply 1 for 1 employee").click();
    await expect(page.locator(".scope-preview")).toHaveCount(0);
    await btn("Process DTR").click();
    await expect(
      page
        .getByText("Missing shift code", { exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await nav("Reports");
    for (const name of [
      "Schedule (.xlsx)",
      "Timekeeping (.xlsx)",
      "Export Excel report",
    ])
      await expect(btn(name)).toBeDisabled();
    await expect(page.getByText("Export blocked")).toBeVisible();
    await btn("Review daily shifts").click();
    await expect(picker).toContainText("Alex Sample");
    await field("Shift code for 01 on 2026-12-05").selectOption({
      label: "Day shift (8) · 12:00–21:00",
    });
    await expect(page.getByText("Assignment saved.")).toBeVisible();
    await btn("Process DTR").click();
    await btn("Replace and review").click();
    await nav("Reports");
    await expect(page.getByText("Check held shifts")).toBeVisible();
    await expect(btn("Schedule (.xlsx)")).toBeEnabled();
    await page.reload();
    await expect(btn("Timekeeping (.xlsx)")).toBeEnabled();
    const combined = page.getByRole("region", {
      name: "Combined upload preview",
    });
    await combined.getByRole("button", { name: "Filter Member ID" }).click();
    await page.getByRole("checkbox", { name: "9876" }).uncheck();
    await btn("Apply").click();
    await expect(combined).not.toContainText("River Sample");
    for (const name of ["Schedule (.xlsx)", "Timekeeping (.xlsx)"]) {
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        btn(name).click(),
      ]);
      const book = await new Excel.Workbook().xlsx.readFile(await dl.path());
      if (name === "Schedule (.xlsx)")
        expect(book.worksheets[0].getColumn(4).values.slice(-2)).toEqual([
          7, 8,
        ]);
      expect(book.worksheets[0].getColumn(1).values.slice(2)).toEqual([
        9876, 9876, 123, 123,
      ]);
    }
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});
