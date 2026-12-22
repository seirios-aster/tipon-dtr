import { test, expect } from "@playwright/test";
for (const admin of [true, false]) {
  test(
    (admin ? "admin" : "timekeeper") +
      " saves and reopens one employee without storing a browser session",
    async ({ page }) => {
      let saved;
      let refuseSave = false;
      let complete;
      const pendingSave = new Promise((resolve) => {
        complete = resolve;
      });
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
        if (path === "tipon_staff") data = [member];
        if (path === "tipon_clients") data = [client];
        if (path === "tipon_cutoffs") {
          if (request.headers().accept.includes("object")) data = saved;
          else data = saved ? [saved] : [];
        }
        if (path === "tipon_save") {
          if (refuseSave)
            return route.fulfill({
              status: 409,
              json: { code: "PT409", message: "Revision changed" },
            });
          const p = request.postDataJSON();
          saved = {
            id: "key",
            starts: p.p_start,
            ends: p.p_end,
            client_id: p.p_client,
            attendance: p.p_attendance,
            decisions: p.p_decisions,
            revision: 1,
            tipon_pay: p.p_pay ? { details: p.p_pay } : null,
            updated_at: new Date().toISOString(),
          };
          data = saved.id;
          await pendingSave;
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
      await page.goto("./");
      if (process.env.VITE_TIPON_EMAIL_OTP === "true")
        await button("Use a password instead").click();
      await field("Work email").fill(user.email);
      await page.locator("input[name=password]").fill("fictional-test");
      await button("Sign in").click();
      await expect(button("Access")).toHaveCount(admin ? 1 : 0);
      await expect(button("Delete client")).toHaveCount(admin ? 1 : 0);
      const back = button("Back to cutoffs");
      const discard = page.getByRole("alertdialog", {
        name: "Discard unsaved changes?",
      });
      await button("New cutoff").click();
      await goto("Settings");
      await field("Grace (min)").fill("5");
      await back.click();
      await expect(discard).toBeVisible();
      await expect(button("Keep editing")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(back).toBeFocused();
      await expect(field("Grace (min)")).toHaveValue("5");
      await field("Grace (min)").fill("0");
      await back.click();
      await button("New cutoff").click();
      await button("Add employee").click();
      await field("Employee ID").fill("007");
      await field("Name").fill("Alex");
      await button("Cancel").click();
      await expect(
        page.getByRole("alertdialog", { name: "Discard employee changes?" }),
      ).toBeVisible();
      await button("Keep editing").click();
      await expect(field("Name")).toHaveValue("Alex");
      await field("Work date").fill("2025-02-03");
      await field("Start").fill("08:00");
      await field("End").fill("17:00");
      if (admin) await field("Daily rate (PHP)").fill("700");
      else await expect(field("Daily rate (PHP)")).toHaveCount(0);
      await button("Save employee").click();
      await back.click();
      await expect(discard).toBeVisible();
      await button("Keep editing").click();
      await button("Process DTR").click();
      await field("Biometric file").setInputFiles({
        name: "test.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "Employee ID,Timestamp\n007,2025-02-03 08:00:00\n007,2025-02-03 17:45:00",
        ),
      });
      await button("Continue to review").click();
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
      await button("Save cutoff").click();
      if (admin) await expect(pay).toBeDisabled();
      await expect(button("Export Excel report")).toBeDisabled();
      await expect(button("Return to inputs")).toBeDisabled();
      complete();
      await expect(page.getByText(/Cutoff saved/)).toBeVisible();
      expect(saved.attendance.employees).toEqual([
        ["007", "Alex", "Froneri", ""],
      ]);
      expect(saved.decisions).toEqual(
        admin ? [["007", "2025-02-03", true, 30]] : [],
      );
      if (!admin) expect(saved.tipon_pay).toBeNull();
      await back.click();
      if (admin) {
        await expect(button("Delete client")).toBeDisabled();
        await expect(
          page.getByText("Clients with saved cutoffs cannot be deleted."),
        ).toBeVisible();
      }
      await page.getByText(/Revision 1/).click();
      if (admin) await expect(approval).toHaveAttribute("aria-pressed", "true");
      else await expect(approval).toHaveCount(0);
      await goto("Reports");
      if (admin)
        await expect(page.getByText("₱754.69", { exact: true })).toBeVisible();
      else await expect(pay).toHaveCount(0);
      await back.click();
      await page.getByText(/Revision 1/).click();
      if (admin) {
        await approval.click();
        await back.click();
        await expect(discard).toBeVisible();
        await button("Keep editing").click();
        await approval.click();
        await goto("Reports");
        await field("OT multiplier").fill("1.4");
        refuseSave = true;
        await button("Save cutoff").click();
        await expect(page.getByRole("alert")).toContainText(
          "The cutoff changed",
        );
        await back.click();
        await expect(discard).toBeVisible();
        await button("Keep editing").click();
        await field("OT multiplier").fill("1.25");
      }
      await page.setViewportSize({ width: 320, height: 780 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await back.click();
      await expect(button("New cutoff")).toBeVisible();
      await button("New cutoff").click();
      await back.click();
      await page.getByText(/Revision 1/).click();
      await button("Return to inputs").click();
      const reset = page.getByRole("alertdialog", {
        name: "Return to inputs?",
      });
      await reset.getByRole("button", { name: "Return to inputs" }).click();
      await back.click();
      await expect(discard).toBeVisible();
      await button("Discard changes").click();
      await button("New cutoff").click();
      await field("Cutoff").selectOption("Weekly");
      await back.click();
      await expect(discard).toBeVisible();
      expect(
        await discard.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await button("Discard changes").click();
      await expect(button("New cutoff")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      expect(
        await page.evaluate(() => localStorage.length + sessionStorage.length),
      ).toBe(0);
      await page.reload();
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
    if (path === "tipon_assignments")
      data = [{ client_id: "one", email: "assigned@example.test" }];
    if (path === "tipon_clients") {
      if (request.method() === "DELETE") {
        deletes.push(url.searchParams.get("id"));
        if (conflict)
          return route.fulfill({
            status: 409,
            json: { code: "23503", message: "Linked records" },
          });
        data = { id: clients.pop().id };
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
  await expect(button("Delete client")).toBeDisabled();
  await expect(page.getByText(/Unassign this client/)).toBeVisible();
  await button("Unused").click();
  await button("New cutoff").click();
  await button("Back to cutoffs").click();
  await expect(button("Unused")).toHaveAttribute("aria-pressed", "true");
  await button("Delete client").click();
  const dialog = page.getByRole("dialog", { name: "Delete Unused?" });
  await expect(dialog).toBeVisible();
  await expect(button("Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(deletes).toEqual([]);
  await button("Delete client").click();
  await dialog.getByRole("button", { name: "Delete client" }).click();
  await expect(page.getByRole("alert")).toContainText("linked record");
  await expect(button("Unused")).toBeVisible();
  conflict = false;
  await page.setViewportSize({ width: 360, height: 780 });
  await button("Delete client").click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await dialog.getByRole("button", { name: "Delete client" }).click();
  await expect(page.getByRole("status")).toHaveText("Deleted Unused.");
  await expect(button("Unused")).toHaveCount(0);
  await expect(button("Assigned")).toHaveAttribute("aria-pressed", "true");
  expect(deletes).toEqual(["eq.two", "eq.two"]);
});
