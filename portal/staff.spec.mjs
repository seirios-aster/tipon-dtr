import { test, expect } from "@playwright/test";
import ExcelJS from "exceljs";
for (const admin of [true, false]) {
  test(
    (admin ? "admin" : "timekeeper") +
      " saves client records and DTR edits independently across refresh",
    async ({ page }) => {
      let saved;
      let refuseSave = false;
      let pendingCorrection;
      const roster = {
        employees: [],
        rates: [],
        shifts: [],
        templates: admin
          ? []
          : [{ id: "shift", name: "Early", starts: "08:00", ends: "17:00" }],
      };
      const writes = [];
      let timeRules = null;
      let active = true;
      const user = {
        id: "00000000-0000-4000-8000-000000000001",
        email: "sample@example.test",
      };
      const client = { id: "client", name: "Froneri" };
      const member = { email: user.email, is_admin: admin };
      const errors = [];
      page.on("dialog", async (dialog) => {
        errors.push("Unexpected browser dialog");
        await dialog.dismiss();
      });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("https://*.supabase.co/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.split("/").at(-1);
        let data = [];
        if (path === "token")
          data = {
            user,
            access_token: "fictional",
            refresh_token: "fictional",
            expires_in: 3600,
            token_type: "bearer",
          };
        if (path === "tipon_staff") data = active ? [member] : [];
        if (path === "tipon_clients") data = [client];
        if (path === "tipon_roster") data = roster;
        if (path === "tipon_set_time") {
          const { p_grace, p_step } = request.postDataJSON();
          timeRules = { grace: p_grace, ot_step: p_step };
          data = true;
        }
        if (path === "tipon_time_rules") {
          data = timeRules ? [timeRules] : [];
        }
        if (path === "tipon_shift_templates") {
          data = { id: "shift", ...request.postDataJSON() };
          roster.templates = [data];
        }
        if (path === "tipon_write_roster") {
          if (pendingCorrection) await pendingCorrection;
          const { p_changes } = request.postDataJSON();
          writes.push(p_changes);
          for (const [kind, pairs] of Object.entries(p_changes).filter(([k]) =>
            ["employees", "shifts", "rates"].includes(k),
          ))
            for (const [before, row] of pairs) {
              const i = roster[kind].findIndex(
                (r) => JSON.stringify(before) === JSON.stringify(r),
              );
              if (i < 0) roster[kind].push(row);
              else roster[kind][i] = row;
            }
          data = true;
        }
        if (path === "tipon_cutoffs") data = saved ? [saved] : [];
        if (path === "tipon_period") data = saved;
        if (path === "tipon_process") {
          const p = request.postDataJSON();
          saved = {
            id: "key",
            starts: p.p_start,
            ends: p.p_end,
            client_id: p.p_client,
            attendance: p.p_attendance,
            decisions: [],
            revision: p.p_revision + 1,
            pay: admin
              ? { rates: [["007", "Alex", 700, ""]], rules: null }
              : null,
            updated_at: new Date().toISOString(),
          };
          data = saved.id;
        }
        if (path === "tipon_correct") {
          const { p_change: c, p_revision } = request.postDataJSON();
          expect(admin).toBe(true);
          expect(p_revision).toBe(saved.revision);
          data = {
            ...c,
            employee_id: c.employee,
            work_date: c.date,
            actor: user.email,
            created_at: new Date().toISOString(),
            revision: ++saved.revision,
          };
          (saved.corrections ??= []).push(data);
        }
        if (path === "tipon_review") {
          const p = request.postDataJSON();
          if (refuseSave || p.p_revision !== saved.revision)
            return route.fulfill({ status: 409, json: { code: "PT409" } });
          const c = p.p_change;
          if ("rules" in c) saved.pay.rules = c.rules;
          else
            saved.decisions =
              c.approved == null
                ? []
                : [[c.employee, c.date, c.approved, c.minutes]];
          data = ++saved.revision;
        }
        await route.fulfill({ json: data });
      });
      const button = (name) =>
        page.getByRole("button", { name, exact: true }).first();
      const field = (name) => page.getByLabel(name, { exact: true });
      const goto = async (name) =>
        page
          .getByRole("navigation", { name: "Management" })
          .getByRole("button", { name })
          .click();
      // Start just before the Monday boundary in Manila.
      await page.clock.setFixedTime(new Date("2025-02-02T15:59:30Z"));
      await page.goto("./");
      if (process.env.VITE_TIPON_EMAIL_OTP === "true")
        await button("Use a password instead").click();
      await field("Work email").fill(user.email);
      await page.locator("input[name=password]").fill("fictional-test");
      await button("Sign in").click();
      await expect(button("Employees")).toBeVisible();
      await expect(
        page
          .getByRole("heading", { name: "Clients", exact: true })
          .locator(".lucide-building-2"),
      ).toHaveCount(1);
      await expect(button("Add client")).toHaveCount(admin ? 1 : 0);
      await expect(button("Access")).toHaveCount(admin ? 1 : 0);
      await expect(button("Client settings for Froneri")).toHaveCount(
        admin ? 1 : 0,
      );
      const exit = button("Sign out");
      const prompt = page.getByRole("alertdialog", {
        name: "Sign out of Tipon?",
      });
      await exit.click();
      await expect(
        prompt.getByRole("button", { name: "Stay signed in" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(exit).toBeFocused();
      await exit.click();
      await prompt.getByRole("button", { name: "Stay signed in" }).click();
      await expect(prompt).toHaveCount(0);
      await expect(exit).toBeFocused();
      const back = button("Back to clients");
      await button("Employees").click();
      await expect(button("Save cutoff")).toHaveCount(0);
      await expect(button("Finalize cutoff")).toHaveCount(0);
      await button("Import employees").click();
      const card = page.getByRole("dialog", { name: "Import employees" });
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        card.getByRole("button", { name: "Choose Excel file" }).click(),
      ]);
      expect(await chooser.element().getAttribute("accept")).toBe(".xlsx");
      await chooser.setFiles([]);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        card.getByRole("button", { name: "Download template" }).click(),
      ]);
      const book = new ExcelJS.Workbook();
      await book.xlsx.readFile(await download.path());
      expect(book.worksheets.map((s) => s.name)).toEqual(["Pay Group Members"]);
      expect(book.worksheets[0].getRow(1).values.slice(1)).toEqual([
        "Biometric No.",
        "Member ID",
        "Member Name",
        "Position",
        "Daily Rate",
      ]);
      for (const sheet of book.worksheets) {
        expect(sheet.rowCount).toBe(1);
        expect(sheet.getColumn(1).numFmt).toBe("@");
        expect(sheet.getColumn(2).numFmt).toBe("@");
      }
      expect(writes).toHaveLength(0);
      await button("Close").click();
      await button("Add employee").click();
      await field("Biometric No.").fill("007");
      await field("Member ID").fill("000201");
      await field("Member Name").fill("Alex");
      await button("Cancel").click();
      await expect(
        page.getByRole("alertdialog", { name: "Discard employee changes?" }),
      ).toBeVisible();
      await expect(button("Keep editing")).toBeFocused();
      await button("Keep editing").click();
      await expect(field("Member Name")).toHaveValue("Alex");
      await button("Choose date for Work date").click();
      const picker = page.getByRole("dialog", { name: "Work date calendar" });
      await expect(
        picker.locator('[data-day="2025-02-02"] button'),
      ).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await expect(field("Work date")).toHaveValue("2025-02-04");
      await field("Work date").fill("2025-02-03");
      await field("Start").fill("08:00");
      await field("End").fill("17:00");
      if (admin) await field("Daily rate (PHP)").fill("700");
      else await expect(field("Daily rate (PHP)")).toHaveCount(0);
      await button("Save employee").click();
      await expect(button("Edit employee 007")).toBeVisible();
      expect(writes.length).toBe(1);
      expect(saved).toBeUndefined();
      expect(writes[0].rates.length).toBe(admin ? 1 : 0);
      await page.reload();
      await expect(button("Edit employee 007")).toBeVisible();
      await expect(
        page.getByRole("cell", { name: "000201", exact: true }),
      ).toBeVisible();
      await goto("Schedules");
      await expect(button("Edit employee 007")).toHaveCount(0);
      await expect(button("Add employee")).toHaveCount(0);
      await expect(
        page
          .getByRole("region", { name: "Shift calendar" })
          .getByRole("button", { name: /Alex/ }),
      ).toHaveCount(0);
      const calendar = page.getByRole("region", { name: "Shift calendar" });
      const currentDay = calendar.locator('[aria-current="date"]');
      await expect(currentDay).toContainText("Today · Sun");
      await page.clock.setFixedTime(new Date("2025-02-02T16:00:05Z"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(currentDay).toContainText("Today · Mon");
      await expect(currentDay).toHaveAccessibleName(/2025-02-03, today/);
      await expect(calendar.getByRole("columnheader")).toHaveCount(8);
      await expect(button("Edit schedule 007 2025-02-09")).toHaveText("Assign");
      if (admin) {
        // No shift library required to mark a day.
        await button("Assign remark").click();
        await expect(
          page.getByRole("combobox", { name: "Remark", exact: true }),
        ).toHaveValue("RD");
        await button("Select all").click();
        await button("Preview remarks").click();
        await expect(button("Apply remarks")).toBeEnabled();
        await button("Close").click();
        expect(writes.length).toBe(1);
      }
      await button("Next week").click();
      await expect(currentDay).toHaveCount(0);
      await expect(button("Edit schedule 007 2025-02-10")).toBeVisible();
      await button("Previous week").click();
      await button("Custom range").click();
      const rangeDialog = page.getByRole("dialog", { name: "Custom range" });
      const pickDay = (day) =>
        rangeDialog.locator('[data-day="' + day + '"] button').click();
      await pickDay("2025-02-05");
      await pickDay("2025-02-12");
      await button("Apply range").click();
      await expect(button("Previous dates")).toBeDisabled();
      await button("Next dates").click();
      await expect(calendar.getByRole("columnheader")).toHaveCount(2);
      await expect(button("Edit schedule 007 2025-02-12")).toBeVisible();
      await expect(button("Next dates")).toBeDisabled();
      await button("Custom range").click();
      await pickDay("2025-02-14");
      await button("Cancel").click();
      await expect(button("Edit schedule 007 2025-02-12")).toBeVisible();
      await button("Today").click();
      await expect(currentDay).toHaveCount(1);
      expect(writes).toHaveLength(1);
      await button("Edit schedule 007 2025-02-03").click();
      const assignment = page.getByRole("dialog", { name: "Shift assignment" });
      await expect(assignment).toContainText("Alex");
      await expect(assignment).toContainText("2025-02-03");
      await expect(
        assignment.getByLabel(
          /Member Name|Member ID|Biometric No|Daily rate|Position/,
        ),
      ).toHaveCount(0);
      const singleRemark = assignment.getByRole("combobox", {
        name: "Remark",
        exact: true,
      });
      await expect(assignment.getByRole("checkbox")).toHaveCount(0);
      await expect(singleRemark).toHaveValue("");
      const remarkOptions = [
        "Rest day (RD)",
        "Special holiday (SH)",
        "Regular holiday (RH)",
        "Leave",
        "Custom remark",
      ];
      await expect(singleRemark.locator("option")).toHaveText([
        "No remark",
        ...remarkOptions,
      ]);
      if (
        await singleRemark.evaluate(
          (el) => getComputedStyle(el).appearance === "base-select",
        )
      ) {
        await singleRemark.click();
        await page.keyboard.press("Escape");
        await expect(assignment).toBeVisible();
        await expect(assignment.locator("select:open")).toHaveCount(0);
      }
      await singleRemark.selectOption("custom");
      await field("Custom remark").fill("Draft");
      await singleRemark.selectOption("RD");
      await expect(singleRemark).toHaveValue("RD");
      await singleRemark.selectOption("");
      await expect(button("Save schedule")).toBeDisabled();
      await field("Department").fill("Assembly");
      await button("Save schedule").click();
      await expect(page.getByText("Schedule saved.")).toBeVisible();
      expect(writes[1].employees).toBeUndefined();
      expect(writes[1].rates).toBeUndefined();
      expect(writes[1].shifts).toHaveLength(1);
      expect(writes[1].shifts[0][1]).toEqual([
        "007",
        "2025-02-03",
        "08:00",
        "17:00",
        "Assembly",
        "",
      ]);
      await goto("Settings");
      await field("Grace (min)").fill("3");
      await expect.poll(() => timeRules?.grace).toBe(3);
      await back.click();
      await button("Import biometric logs").click();
      await goto("DTR processing");
      await expect(field("Grace (min)")).toHaveValue("3");
      const outage = button("Power outage without scans");
      if (admin) {
        await outage.click();
        await button("Start outage review").click();
        await button("Correct attendance for 007 on 2025-02-03").click();
        await page.setViewportSize({ width: 360, height: 780 });
        await expect(
          page.getByRole("combobox", { name: "Correction type" }),
        ).toHaveValue("Power outage");
        await field("Time in").fill("08:00");
        await field("Time out").fill("17:00");
        await button("Apply correction").click();
        await expect(page.getByRole("alert")).toContainText("reason");
        await field("Reason").fill("Checked the signed sheet");
        await button("Apply correction").click();
        await expect(
          button("Undo correction for 007 on 2025-02-03"),
        ).toBeVisible();
        expect(saved.attendance.punches).toEqual([]);
        await page.reload();
        await button("Correction history").click();
        await expect(page.getByText("Checked the signed sheet")).toBeVisible();
        await button("Close").click();
        await page.setViewportSize({ width: 1280, height: 800 });
        await button("Return to inputs").click();
      } else {
        await expect(outage).toHaveCount(0);
        await field("Biometric file").setInputFiles({
          name: "missing.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("Employee ID,Timestamp\n007,2025-02-03 08:00:00"),
        });
        await button("Review daily shifts").click();
        await button("Process DTR").click();
        await expect(
          page.getByText("Missing out", { exact: true }),
        ).toBeVisible();
        await expect(
          button("Correct attendance for 007 on 2025-02-03"),
        ).toHaveCount(0);
        await button("Return to inputs").click();
        await page.reload();
        await button("Return to inputs").click();
        await button("Remove biometric file").click();
      }
      const scans = new ExcelJS.Workbook();
      scans.addWorksheet("Employees").addRows([
        ["Employee ID", "Timestamp"],
        ["007", "2025-02-03 08:00:00"],
        ["007", "2025-02-03 17:45:00"],
      ]);
      await field("Biometric file").setInputFiles(
        admin
          ? {
              name: "device.xlsx",
              mimeType:
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              buffer: await scans.xlsx.writeBuffer(),
            }
          : {
              name: "test.csv",
              mimeType: "text/csv",
              buffer: Buffer.from(
                "Employee ID,Timestamp\n007,2025-02-03 08:00:00\n007,2025-02-03 17:45:00",
              ),
            },
      );
      await button("Review daily shifts").click();
      await button("Process DTR").click();
      await button("Replace and review").click();
      const approval = button("Approve OT for 007 on 2025-02-03");
      if (admin) await approval.click();
      else
        await expect(
          page.getByText("Pending admin review", { exact: true }),
        ).toBeVisible();
      await goto("Reports");
      const pay = field("Include gross pay estimate");
      if (admin) await pay.check();
      else await expect(pay).toHaveCount(0);
      await expect(page.getByText("Saved", { exact: true })).toBeVisible();
      expect(saved.attendance.employees).toEqual([
        ["007", "Alex", "Froneri", "", "000201"],
      ]);
      expect(saved.attendance.punches).toHaveLength(2);
      expect(saved.decisions).toEqual(
        admin ? [["007", "2025-02-03", true, 30]] : [],
      );
      if (admin) {
        expect(saved.pay.rules.hours).toBe(8);
        await field("OT multiplier").fill("1.4");
        await expect.poll(() => saved.pay.rules.multiplier).toBe(1.4);
        // The mock updates before the browser receives its save response.
        await expect(page.getByText("Saved", { exact: true })).toBeVisible();
      }
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Reports", exact: true }).first(),
      ).toBeVisible();
      await goto("DTR processing");
      if (admin) await expect(approval).toHaveAttribute("aria-pressed", "true");
      else await expect(approval).toHaveCount(0);
      await goto("Reports");
      if (admin) {
        await expect(field("OT multiplier")).toHaveValue("1.4");
        refuseSave = true;
        await field("OT multiplier").fill("1.5");
        await expect(page.getByRole("alert")).toContainText("Another edit");
        await expect(
          page.getByText("Not saved", { exact: true }),
        ).toBeVisible();
        expect(saved.pay.rules.multiplier).toBe(1.4);
        refuseSave = false;
        await button("Retry save").click();
        await expect.poll(() => saved.pay.rules.multiplier).toBe(1.5);
      } else await expect(pay).toHaveCount(0);
      await page.setViewportSize({ width: 320, height: 780 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      await back.click();
      await expect(button("Import biometric logs")).toBeVisible();
      expect(await page.evaluate(() => localStorage.length)).toBe(0);
      expect(
        await page.evaluate(() => JSON.stringify(sessionStorage)),
      ).not.toMatch(/Alex|Assembly|2025-02-03|fictional-test/);
      await page.setViewportSize({ width: 1280, height: 800 });
      await button("Employees").click();
      await button("Import employees").click();
      const row = book.worksheets[0].addRow([
        "008",
        "000201",
        "Morgan",
        "Clerk",
        625,
      ]);
      const send = async () =>
        field("Employee list file").setInputFiles({
          name: "employees.xlsx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          buffer: await book.xlsx.writeBuffer(),
        });
      if (!admin) {
        await send();
        await expect(card.getByRole("alert")).toContainText("Only admins");
        row.getCell(5).value = null;
      }
      await send();
      await expect(card.getByRole("alert")).toContainText("already linked");
      expect(roster.employees).toHaveLength(1);
      row.getCell(2).value = "000202";
      await send();
      await expect(page.getByText("1 new · 0 matching IDs")).toBeVisible();
      expect(roster.employees.length).toBe(1);
      await button("Save employees").click();
      await expect(button("Edit employee 008")).toBeVisible();
      expect(writes.at(-1).shifts).toEqual([]);
      expect(writes.at(-1).employees).toEqual([
        [null, ["008", "Morgan", "Clerk", "000202"]],
      ]);
      expect(writes.at(-1).rates.length).toBe(admin ? 1 : 0);
      const table = page.getByRole("region", { name: "Employee directory" });
      const order = table.getByRole("button", {
        name: "Sort Employee",
        exact: true,
      });
      await order.click();
      await expect(table.locator("tbody tr").first()).toContainText("Alex");
      await order.click();
      await expect(table.locator("tbody tr").first()).toContainText("Morgan");
      await order.click();
      await expect(table.locator("th").first()).not.toHaveAttribute(
        "aria-sort",
        "descending",
      );
      await button("Filter Position").click();
      const panel = page.getByRole("dialog", { name: "Filter Position" });
      await expect(panel.getByRole("button", { name: /sort/i })).toHaveCount(0);
      await panel.getByLabel("Select all").uncheck();
      await panel.getByRole("checkbox", { name: /Clerk/ }).check();
      await panel.getByRole("button", { name: "Apply" }).click();
      await expect(button("Edit employee 007")).toHaveCount(0);
      await button("Filter Scheduled days").click();
      await page.getByLabel("Minimum").fill("1");
      await button("Apply").click();
      await expect(table.locator("tbody tr")).toHaveCount(0);
      await button("Remove Scheduled days filter").click();
      await expect(button("Edit employee 008")).toBeVisible();
      await button("Clear filters").click();
      await expect(table.locator("tbody tr")).toHaveCount(2);
      await field("Find employee").fill("000202");
      await expect(button("Edit employee 007")).toHaveCount(0);
      await expect(button("Edit employee 008")).toBeVisible();
      await button("Edit employee 008").click();
      if (admin) {
        let release;
        pendingCorrection = new Promise((resolve) => {
          release = resolve;
        });
        await field("Member ID").fill("000203");
        await button("Save employee").click();
        await button("Change Member ID").click();
        await expect(field("Member ID")).toBeDisabled();
        await page.keyboard.press("Escape");
        await expect(field("Member ID")).toBeVisible();
        release();
        await expect(field("Member ID")).toHaveCount(0);
        await field("Find employee").fill("000203");
        await expect(button("Edit employee 008")).toBeVisible();
      } else {
        await expect(field("Member ID")).toHaveAttribute("readonly", "");
        await button("Cancel").click();
      }
      await goto("Settings");
      await expect(page.getByRole("tab", { name: "Shifts" })).toHaveCount(0);
      await goto("Schedules");
      const assignments = page.getByRole("tab", { name: "Assignments" });
      await expect(assignments).toHaveAttribute("aria-selected", "true");
      const shiftTab = page.getByRole("tab", { name: "Shifts" });
      await page.emulateMedia({
        reducedMotion: admin ? "no-preference" : "reduce",
      });
      await assignments.press("ArrowRight");
      await expect(shiftTab).toBeFocused();
      await expect(shiftTab).toHaveCSS("outline-style", "none");
      await expect(shiftTab).toHaveCSS("text-decoration-line", "underline");
      await expect(shiftTab).toHaveCSS(
        "background-color",
        "rgb(239, 246, 255)",
      );
      await expect
        .poll(() =>
          shiftTab.evaluate((tab) => {
            const marker = getComputedStyle(tab.parentElement, "::after");
            return [
              parseFloat(marker.left) === tab.offsetLeft,
              parseFloat(marker.width) === tab.offsetWidth,
              marker.transitionDuration.split(",")[0],
            ];
          }),
        )
        .toEqual([true, true, admin ? "0.8s" : "0s"]);
      await shiftTab.press("ArrowLeft");
      await expect(assignments).toHaveAttribute("aria-selected", "true");
      await assignments.press("ArrowRight");
      await expect(page.getByRole("tab", { name: "Shifts" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      if (admin) {
        await button("New shift").click();
        await field("Shift name").fill("Early");
        await button("Add shift").click();
        await expect(page.getByText("Shift saved.")).toBeVisible();
      } else {
        await expect(button("New shift")).toHaveCount(0);
        await expect(button("Import shifts")).toHaveCount(0);
      }
      await expect(
        page.getByRole("row", { name: /Early No code/ }),
      ).toBeVisible();
      await assignments.click();
      await page.reload();
      await expect(button("Assign shift")).toBeVisible();
      await expect(button("Import employees")).toHaveCount(0);
      await page.setViewportSize({ width: 360, height: 780 });
      await button("Assign shift").click();
      const assignDialog = page.getByRole("dialog", {
        name: "Assign shift",
        exact: true,
      });
      await expect(field("Start date")).toHaveValue("2025-02-03");
      await expect(field("End date")).toHaveValue("2025-02-09");
      await button("Choose date for End date").click();
      await expect(
        page.locator('[data-day="2025-02-02"] button'),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(assignDialog).toHaveCSS("border-radius", "20px");
      await expect(assignDialog).toHaveCSS("overflow", "hidden");
      await assignDialog.evaluate((el) =>
        Promise.all(el.getAnimations().map((a) => a.finished)),
      );
      const header = assignDialog.getByRole("heading");
      const close = assignDialog.getByRole("button", { name: "Close" });
      const body = assignDialog.locator(".modal-body");
      const cancel = assignDialog.getByRole("button", { name: "Cancel" });
      const previewButton = button("Preview assignments");
      const controls = [header, close, cancel, previewButton];
      const positions = () =>
        Promise.all(controls.map((control) => control.boundingBox()));
      const before = await positions();
      for (const control of controls)
        await expect(control).toBeInViewport({ ratio: 1 });
      await body.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect
        .poll(() => body.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      expect(await positions()).toEqual(before);
      const options = assignDialog.getByRole("group", {
        name: "Assignment options",
      });
      await expect(options).toBeInViewport({ ratio: 1 });
      const replace = options.getByRole("checkbox", {
        name: "Replace existing shifts",
        exact: true,
      });
      const restDays = options.getByRole("checkbox", {
        name: "Include rest days marked RD",
        exact: true,
      });
      await expect(replace).toHaveAccessibleDescription(/Overwrite shifts/);
      await expect(restDays).toHaveAccessibleDescription(/Keep the RD marker/);
      await restDays.check();
      await expect(replace).not.toBeChecked();
      await expect(previewButton).toBeDisabled();
      await restDays.uncheck();
      await body.evaluate((el) => {
        el.scrollTop = 0;
      });
      await button("Select all").click();
      await expect(
        options.getByRole("checkbox", { checked: true }),
      ).toHaveCount(0);
      await expect(assignDialog).toContainText(
        "2 employees × 7 dates = 14 possible assignments",
      );
      await button("Weekdays").click();
      await expect(assignDialog).toContainText("Feb 3, 4, 5, 6, 7");
      await expect(assignDialog).toContainText(
        "9 to apply · 0 replacements · 1 skipped",
      );
      await replace.check();
      await expect(assignDialog).toContainText(
        "10 to apply · 1 replacement · 0 skipped",
      );
      await replace.uncheck();
      await field("End date").fill("2025-02-14");
      await assignDialog.getByText("3 more dates").click();
      await expect(assignDialog.getByText("Feb 12, 13, 14")).toBeVisible();
      await field("End date").fill("2025-01-31");
      await expect(previewButton).toBeDisabled();
      await expect(assignDialog.getByRole("alert")).toContainText("End date");
      await field("End date").fill("2025-02-04");
      await expect(assignDialog).toContainText(
        "3 to apply · 0 replacements · 1 skipped",
      );
      await expect(assignDialog).toContainText("Skipping 1 existing shift");
      await expect(previewButton).toBeInViewport({ ratio: 1 });
      await previewButton.click();
      await expect(
        page.getByText("3 to apply · 0 replacements · 1 skipped"),
      ).toBeVisible();
      expect(roster.shifts.length).toBe(1);
      const preview = page.getByRole("dialog", { name: "Review assignments" });
      expect(
        await preview.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await button("Apply shifts").click();
      await expect(page.getByText("3 shifts saved.")).toBeVisible();
      expect(roster.shifts.length).toBe(4);
      await button("Edit schedule 007 2025-02-04").click();
      await expect(field("Shift")).toHaveValue("shift");
      await expect(field("Shift").locator("option:checked")).toHaveText(
        "Early (No code) · 08:00–17:00",
      );
      await expect(field("Start")).toHaveAttribute("readonly", "");
      expect(
        await assignment.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBeTruthy();
      await field("Shift").selectOption("custom");
      await field("End").fill("08:00");
      await button("Save schedule").click();
      await expect(assignment.getByRole("alert")).toContainText("different");
      await field("End").fill("06:00");
      await expect(
        assignment.getByText("Ends the following day."),
      ).toBeVisible();
      await button("Save schedule").click();
      await expect(assignment).toHaveCount(0);
      await expect(button("Edit schedule 007 2025-02-04")).toBeFocused();
      expect(writes.at(-1).shifts[0][1]).toEqual([
        "007",
        "2025-02-04",
        "08:00",
        "06:00",
        "",
        "",
      ]);
      expect(writes.at(-1).employees).toBeUndefined();
      expect(saved.attendance.schedules.length).toBe(1);
      roster.templates.push({
        id: "late",
        name: "Late",
        schedule_id: "36",
        starts: "14:00",
        ends: "22:00",
      });
      roster.shifts.push(
        ["007", "2025-02-05", "14:00", "22:00", "", "SH", "late"],
        ["007", "2025-02-06", "", "", "", "RD"],
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.reload();
      const cell = (day) => button("Edit schedule 007 2025-02-0" + day);
      await expect(cell(5)).toHaveAccessibleDescription(
        /Afternoon.*Shift code 36.*SH/,
      );
      await expect(cell(5).locator(".shift-details")).toContainText("Code 36");
      await expect(cell(5).locator(".shift-note")).toHaveText("SH");
      await expect(cell(6).locator(".rest-badge")).toHaveText("RD");
      await expect(cell(7).locator(".shift-empty")).toHaveCSS(
        "border-top-style",
        "dashed",
      );
      const times = [3, 4, 5].map((day) => cell(day).locator(".mg-shift"));
      for (const [i, kind] of ["Morning", "Overnight", "Afternoon"].entries())
        await expect(times[i]).toHaveAttribute("data-shift", kind);
      const boxes = await Promise.all(times.map((time) => time.boundingBox()));
      expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
      const beforeRemarks = writes.length;
      if (admin) await page.setViewportSize({ width: 320, height: 720 });
      await button("Assign shift").click();
      await field("Start date").fill("2025-02-05");
      await field("End date").fill("2025-02-07");
      await button("Select all").click();
      await replace.check();
      await button("Assign remark").click();
      const remarkDialog = page.getByRole("dialog", {
        name: "Assign remark",
        exact: true,
      });
      await expect(
        remarkDialog
          .getByRole("combobox", { name: "Remark", exact: true })
          .locator("option"),
      ).toHaveText(remarkOptions);
      const replaceRemarks = remarkDialog.getByRole("checkbox", {
        name: "Replace existing remarks",
      });
      await expect(replaceRemarks).not.toBeChecked();
      await expect(remarkDialog).toContainText(
        "2 employees × 3 dates = 6 possible assignments",
      );
      await page
        .getByRole("combobox", { name: "Remark", exact: true })
        .selectOption("custom");
      await field("Custom remark").fill("   ");
      await expect(button("Preview remarks")).toBeDisabled();
      await field("Custom remark").fill("Training");
      await expect(button("Preview remarks")).toBeEnabled();
      await page
        .getByRole("combobox", { name: "Remark", exact: true })
        .selectOption("RH");
      await expect(remarkDialog).toContainText(
        "4 to apply · 0 replacements · 2 skipped",
      );
      await replaceRemarks.check();
      await expect(remarkDialog).toContainText(
        "6 to apply · 2 replacements · 0 skipped",
      );
      await button("Preview remarks").click();
      const reviewRemarks = page.getByRole("dialog", {
        name: "Review remarks",
      });
      await expect(reviewRemarks).toContainText(
        "6 to apply · 2 replacements · 0 skipped",
      );
      await expect(
        reviewRemarks.getByRole("row").filter({ hasText: /SH/ }),
      ).toContainText(/Replace\s*RH/);
      await expect(button("Apply remarks")).toBeInViewport({ ratio: 1 });
      expect(
        await reviewRemarks
          .locator(".modal-body")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await button("Back").click();
      await replaceRemarks.uncheck();
      await button("Preview remarks").click();
      await expect(reviewRemarks).toContainText(
        "4 to apply · 0 replacements · 2 skipped",
      );
      expect(writes.length).toBe(beforeRemarks);
      await button("Apply remarks").click();
      await expect(page.getByText("4 remarks saved.")).toBeVisible();
      expect(writes.length).toBe(beforeRemarks + 1);
      expect(writes.at(-1).shifts).toHaveLength(4);
      await page.reload();
      await expect(cell(5)).toHaveAccessibleDescription(/Shift code 36.*SH/);
      await expect(cell(6)).toHaveText("RD");
      await expect(cell(7)).toHaveText("RH");
      await cell(5).click();
      await expect(singleRemark).toHaveValue("SH");
      await singleRemark.selectOption("custom");
      await field("Custom remark").fill("   ");
      await button("Save schedule").click();
      await expect(assignment.getByRole("alert")).toContainText(
        "Enter a remark",
      );
      expect(writes).toHaveLength(beforeRemarks + 1);
      await field("Custom remark").fill("Training");
      await button("Save schedule").click();
      await expect(cell(5)).toHaveAccessibleDescription(
        /Shift code 36.*Training/,
      );
      await page.reload();
      await cell(5).click();
      await expect(singleRemark).toHaveValue("custom");
      await expect(field("Custom remark")).toHaveValue("Training");
      await field("Department").fill("Packing");
      await button("Save schedule").click();
      await expect(assignment).toHaveCount(0);
      expect(writes.at(-1).shifts[0][1]).toEqual([
        "007",
        "2025-02-05",
        "14:00",
        "22:00",
        "Packing",
        "Training",
        "late",
      ]);
      await cell(5).click();
      await singleRemark.selectOption("");
      await button("Save schedule").click();
      await expect(assignment).toHaveCount(0);
      expect(writes.at(-1).shifts[0][1]).toEqual([
        "007",
        "2025-02-05",
        "14:00",
        "22:00",
        "Packing",
        "",
        "late",
      ]);
      await cell(6).click();
      await expect(singleRemark).toHaveValue("RD");
      await singleRemark.selectOption("LEAVE");
      await button("Save schedule").click();
      await expect(cell(6)).toHaveText("LEAVE");
      await page.setViewportSize({ width: 1440, height: 900 });
      await back.click();
      await expect(button("Import biometric logs")).toBeVisible();
      if (admin) {
        active = false;
        await page.reload();
      } else {
        await exit.click();
        await expect(prompt).toBeVisible();
        await page.evaluate(() => {
          sessionStorage.setItem("tipon.staff.until", "1");
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await expect(prompt).toHaveCount(0);
      }
      await expect(
        button(
          process.env.VITE_TIPON_EMAIL_OTP === "true" ? "Send code" : "Sign in",
        ),
      ).toBeVisible();
      expect(errors).toEqual([]);
    },
  );
}

test("Admin confirms only the selected unused client and sees linked records protected", async ({
  page,
}) => {
  const user = { id: "admin", email: "admin@example.test" };
  const clients = [
    { id: "one", name: "Assigned" },
    ...Array.from({ length: 10 }, (_, i) => ({
      id: "group-" + i,
      name: "Office " + i,
    })),
    { id: "two", name: "Unused" },
  ];
  const deletes = [];
  let conflict = true;
  await page.route("https://*.supabase.co/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.split("/").at(-1);
    let data = [];
    if (path === "token")
      data = {
        user,
        access_token: "fictional",
        refresh_token: "fictional",
        expires_in: 3600,
        token_type: "bearer",
      };
    if (path === "tipon_staff") data = [{ email: user.email, is_admin: true }];
    if (path === "tipon_roster")
      data = { employees: [], rates: [], shifts: [] };
    if (path === "tipon_assignments")
      data = [{ client_id: "one", email: "assigned@example.test" }];
    if (path === "tipon_cutoffs")
      data = [2, 1].map((i) => ({
        id: "test-" + i,
        client_id: "group-0",
        starts: "2026-12-0" + i,
        ends: "2026-12-1" + i,
        revision: i,
        updated_at: "2026-12-15T0" + i + ":00:00Z",
      }));
    if (path === "tipon_clients") {
      if (request.method() === "DELETE") {
        expect(url.searchParams.get("name")).toBe("eq.Unused");
        deletes.push(url.searchParams.get("id"));
        if (conflict)
          return route.fulfill({
            status: 409,
            json: { code: "23503", message: "Linked records" },
          });
        data = { id: clients.pop().id };
      } else if (request.method() === "PATCH") {
        const { name } = request.postDataJSON();
        const id = name === "Updated Company" ? "created" : "group-0";
        const target = clients.find((c) => c.id === id);
        expect(url.searchParams.get("id")).toBe("eq." + id);
        expect(url.searchParams.get("name")).toBe("eq." + target.name);
        target.name = name;
        data = { id };
      } else if (request.method() === "POST") {
        const { name } = request.postDataJSON();
        if (clients.some((c) => c.name === name))
          return route.fulfill({ status: 409, json: { code: "23505" } });
        data = { id: "created", name };
        clients.push(data);
      } else data = clients;
    }
    await route.fulfill({ json: data });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("./");
  if (process.env.VITE_TIPON_EMAIL_OTP === "true")
    await button("Use a password instead").click();
  await page.getByLabel("Work email").fill(user.email);
  await page.locator("input[name=password]").fill("fictional-test");
  await button("Sign in").click();
  async function settings(client) {
    await button(client).hover();
    await button("Client settings for " + client).click();
  }
  await settings("Assigned");
  await expect(button("Delete client")).toBeDisabled();
  await expect(page.getByText(/Unassign this client/)).toBeVisible();
  await button("Close").click();
  await settings("Office 0");
  await expect(button("Delete client")).toBeDisabled();
  await expect(page.getByText(/with saved cutoffs cannot/)).toBeVisible();
  await button("Close").click();
  await page.mouse.move(0, 0);
  const editOffice = button("Client settings for Office 1");
  await expect(editOffice).toHaveCSS("opacity", "0");
  await button("Office 1").hover();
  await expect(editOffice).toHaveCSS("opacity", "1");
  await expect(button("Client settings for Assigned")).toHaveCSS(
    "opacity",
    "0",
  );
  await editOffice.click();
  await expect(page.getByLabel("Client name", { exact: true })).toHaveValue(
    "Office 1",
  );
  await page.keyboard.press("Escape");
  await expect(editOffice).toBeFocused();
  await expect(button("Assigned")).toHaveAttribute("aria-pressed", "true");
  await button("Office 0").click();
  await button("Sort Updated").click();
  await expect(
    page
      .getByRole("region", { name: "Saved cutoffs" })
      .locator("tbody tr")
      .first(),
  ).toContainText("Dec 1, 2026");
  await button("Filter From").click();
  await page.getByLabel("From", { exact: true }).fill("2026-12-02");
  await button("Apply").click();
  await expect(
    page.getByRole("region", { name: "Saved cutoffs" }).locator("tbody tr"),
  ).toHaveCount(1);
  await button("Unused").click();
  await expect(button("Filter From")).toHaveCount(0);
  await button("Office 0").click();
  await expect(
    page.getByRole("region", { name: "Saved cutoffs" }).locator("tbody tr"),
  ).toHaveCount(2);
  await button("Unused").click();
  await expect(
    page.getByRole("heading", { name: /Saved cutoffs/ }),
  ).toHaveCount(1);
  await page.route("**/rpc/tipon_roster", (route) => route.abort(), {
    times: 1,
  });
  await button("Import biometric logs").click();
  await expect(page.getByRole("alert")).toContainText(
    "Couldn’t open biometric import",
  );
  await expect(button("Import biometric logs")).toBeEnabled();
  // Clear the error to measure the normal loading layout.
  await page.reload();
  await expect(button("Unused")).toHaveAttribute("aria-pressed", "true");
  // Hold the requests open so the pending state and button position can be checked.
  await page.evaluate(() => document.fonts.ready);
  for (const name of ["Employees", "Schedules", "Import biometric logs"]) {
    const reads = new Set();
    let release;
    const waiting = new Promise((resolve) => {
      release = resolve;
    });
    const load = /\/(tipon_roster|tipon_time_rules)(\?|$)/;
    await page.route(load, async (route) => {
      reads.add(new URL(route.request().url()).pathname.split("/").at(-1));
      await waiting;
      await route.fallback();
    });
    const start = button(name);
    await expect(start).toBeEnabled();
    const position = await start.boundingBox();
    await start.click();
    try {
      await expect.poll(() => reads.size).toBe(2);
      const loading =
        name === "Import biometric logs" ? button("Opening import…") : start;
      await expect(loading).toBeDisabled();
      await expect(loading).toHaveAttribute("aria-busy", "true");
      expect(await loading.boundingBox()).toEqual(position);
      await expect(button("Office 0")).toBeDisabled();
    } finally {
      release();
    }
    const back = button("Back to clients");
    await expect(back).toBeVisible();
    await page.unroute(load);
    let refresh;
    const returning = new Promise((resolve) => {
      refresh = resolve;
    });
    await page.route(
      "**/tipon_clients?*",
      async (route) => {
        await returning;
        await route.fallback();
      },
      { times: 1 },
    );
    await back.click();
    let before;
    try {
      await expect(page.getByRole("status")).toHaveText("Refreshing clients…");
      await expect(button("Unused")).toHaveAttribute("aria-pressed", "true");
      before = await start.boundingBox();
    } finally {
      refresh();
    }
    await expect(start).toBeEnabled();
    expect(await start.boundingBox()).toEqual(before);
  }
  await button("Assigned").click();
  await settings("Unused");
  await button("Delete client").click();
  const dialog = page.getByRole("dialog", { name: "Delete Unused?" });
  await expect(dialog).toBeVisible();
  const confirmName = dialog.getByLabel("Type Unused to confirm");
  const confirmDelete = dialog.getByRole("button", { name: "Delete client" });
  await expect(page.locator(".staff-add")).toHaveCSS("opacity", "0");
  await expect(confirmName).toBeFocused();
  await expect(confirmDelete).toBeDisabled();
  await expect(dialog).toHaveAccessibleDescription(/can’t be undone/);
  await confirmName.fill("Un");
  await expect(confirmName).toHaveAttribute("aria-invalid", "false");
  await expect(confirmDelete).toBeDisabled();
  for (const wrong of ["Assigned", "unused", "Unused "]) {
    await confirmName.fill(wrong);
    await expect(confirmName).toHaveAccessibleDescription(
      "The name doesn’t match.",
    );
    await expect(confirmName).toHaveAttribute("aria-invalid", "true");
    await expect(confirmDelete).toBeDisabled();
  }
  await confirmName.fill("Unused");
  await expect(confirmDelete).toBeEnabled();
  await expect(confirmName).toHaveAccessibleDescription("Name matches");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".staff-add")).toHaveCSS("opacity", "1");
  expect(deletes).toEqual([]);
  await button("Delete client").click();
  await expect(confirmName).toHaveValue("");
  await confirmName.fill("Unused");
  await confirmDelete.click();
  await expect(dialog.getByRole("alert")).toContainText("linked record");
  await expect(confirmName).toHaveValue("");
  await expect(confirmDelete).toBeDisabled();
  conflict = false;
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await confirmName.fill("Unused");
  await confirmDelete.click();
  await expect(page.getByRole("status")).toHaveText("Deleted Unused.");
  await expect(button("Unused")).toHaveCount(0);
  await expect(button("Assigned")).toHaveAttribute("aria-pressed", "true");
  expect(deletes).toEqual(["eq.two", "eq.two"]);
  const trigger = button("Add client");
  const search = page.getByLabel("Search clients");
  await search.fill("office 9");
  await expect(button("Office 9")).toBeVisible();
  await expect(button("Assigned")).toHaveCount(0);
  await trigger.click();
  const name = page.getByLabel("Client name", { exact: true });
  await expect(name).toBeFocused();
  await name.fill("Discard");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(name).toHaveValue("");
  await button("Create client").click();
  await expect(page.getByRole("alert")).toHaveText("Enter a client name.");
  await name.fill("Assigned");
  await button("Create client").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "already exists",
  );
  await name.fill("  New   Company  ");
  await name.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(search).toHaveValue("");
  await expect(button("New Company")).toHaveAttribute("aria-pressed", "true");
  await expect(button("New Company")).toBeInViewport();
  const rename = button("Client settings for New Company");
  await button("New Company").focus();
  await page.keyboard.press("Tab");
  await expect(rename).toBeFocused();
  await expect(rename).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(name).toHaveValue("New Company");
  await name.fill("Updated Company");
  await button("Save name").click();
  await expect(button("Updated Company")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button("Office 0").hover();
  await button("Client settings for Office 0").click();
  await name.fill("Office West");
  await button("Save name").click();
  await expect(button("Office West")).toHaveAttribute("aria-pressed", "false");
  await expect(button("Updated Company")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button("Access").click();
  await button("Add timekeeper").click();
  const searchEmail = page.getByLabel("Timekeeper email");
  await expect(searchEmail).toBeFocused();
  const picker = page.getByRole("dialog", { name: "Add timekeeper" });
  await page.route("**/rpc/tipon_search_timekeepers", (route) =>
    route.fulfill({
      json: [{ email: "office@example.test", user_id: "user" }],
    }),
  );
  await page.route("**/rpc/tipon_add_timekeeper", (route) =>
    route.fulfill({ status: 409, json: { code: "PT409" } }),
  );
  await searchEmail.fill("off");
  await picker.getByRole("option", { name: "office@example.test" }).click();
  await picker.getByRole("button", { name: "Add timekeeper" }).click();
  await expect(picker.getByRole("alert")).toContainText("no longer available");
  await expect(searchEmail).toHaveValue("");
  await expect(
    picker.getByRole("button", { name: "Add timekeeper" }),
  ).toBeDisabled();
  expect(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await button("Cancel").click();
  await expect(button("Add timekeeper")).toBeFocused();
});

test("Refresh during sign-out from the retry screen cannot restore the session", async ({
  page,
}) => {
  let releaseLogout;
  const pendingLogout = new Promise((resolve) => {
    releaseLogout = resolve;
  });
  await page.route("https://*.supabase.co/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/auth/v1/logout") {
      await pendingLogout;
      return route.fulfill({ status: 204 }).catch(() => {});
    }
    return route.fulfill({ status: 403, json: { message: "Temporary error" } });
  });
  await page.goto("./");
  await expect(page.getByLabel("Work email")).toBeVisible();
  await page.evaluate(() => {
    sessionStorage.setItem("tipon.staff.until", String(Date.now() + 1800000));
    sessionStorage.setItem(
      "tipon.staff.session",
      JSON.stringify({
        user: {
          id: "00000000-0000-4000-8000-000000000001",
          email: "sample@example.test",
        },
        access_token: "fictional",
        refresh_token: "fictional",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "bearer",
      }),
    );
  });
  await page.reload();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await expect(button("Retry")).toBeVisible();
  await button("Sign out").click();
  const dialog = page.getByRole("alertdialog", { name: "Sign out of Tipon?" });
  await expect(button("Stay signed in")).toBeFocused();
  try {
    const logout = page.waitForRequest("**/auth/v1/logout*");
    await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
    await logout;
    await expect(page.getByText("Signing out…")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Work email")).toBeVisible();
    expect(
      await page.evaluate(() => sessionStorage.getItem("tipon.staff.session")),
    ).toBeNull();
  } finally {
    releaseLogout();
  }
});
