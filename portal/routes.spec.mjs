import { expect, test } from "@playwright/test";

test("Staff sign-in loads at the main URL and the original staff URL", async ({
  page,
}) => {
  for (const path of ["./", "staff/"]) {
    await page.goto(path);
    await expect(
      page.getByRole("button", {
        name:
          process.env.VITE_TIPON_EMAIL_OTP === "true" ? "Send code" : "Sign in",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByAltText("Tipon")).toHaveJSProperty("complete", true);
    expect(
      await page.getByAltText("Tipon").evaluate((img) => img.naturalWidth),
    ).toBeGreaterThan(0);
    expect(new URL(page.url()).pathname).toBe(
      path === "./" ? "/tipon-dtr/" : "/tipon-dtr/staff/",
    );
  }
});

test("Demo and its admin shortcut work without a staff session or Supabase", async ({
  page,
}) => {
  const external = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1") return route.continue();
    external.push(url.hostname);
    return route.abort();
  });
  await page.goto("demo");
  await expect(
    page.getByRole("heading", { name: "Daily time records" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Admin", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Client", { exact: true }).selectOption("Froneri");
  const cutoff = page.getByLabel("Cutoff", { exact: true });
  await cutoff.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(cutoff).toHaveValue("Weekly");
  await expect(
    page.getByLabel("First day of cutoff", { exact: true }),
  ).toBeVisible();
  await page.goto("demo/#admin");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Add employee" }),
  ).toBeVisible();
  const clear = page.getByRole("button", { name: "Clear session" });
  await expect(clear).toHaveCSS("color", "rgb(180, 35, 52)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await clear.click();
  const prompt = page.getByRole("dialog", { name: "Clear this session?" });
  await expect(prompt.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(prompt).toHaveCSS("animation-name", "none");
  await page.keyboard.press("Escape");
  await expect(clear).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Add employee", exact: true }),
  ).toBeVisible();
  expect(external).toEqual([]);
});

for (const [width, height] of [
  [1280, 850],
  [320, 568],
]) {
  test(`Sign-in validation keeps controls in place at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.route("https://*.supabase.co/**", (route) =>
      route.fulfill({
        status: 400,
        json: {
          error_code: "invalid_credentials",
          code: "invalid_credentials",
          msg: "Invalid login credentials",
        },
      }),
    );
    await page.goto("./");
    if (process.env.VITE_TIPON_EMAIL_OTP === "true")
      await page
        .getByRole("button", { name: "Use a password instead" })
        .click();
    const email = page.getByLabel("Work email");
    const password = page.getByLabel("Password", { exact: true });
    const submit = page.getByRole("button", { name: "Sign in", exact: true });
    await expect(submit).toBeVisible();
    await page.getByAltText("Tipon").evaluate((img) => img.decode());
    await page.evaluate(() => document.fonts.ready);
    const layout = () =>
      page
        .locator(
          ".staff-panel, .staff-panel input, .staff-panel button.primary",
        )
        .evaluateAll((nodes) =>
          nodes.map((el) => {
            const r = el.getBoundingClientRect();
            return [r.top + scrollY, r.height];
          }),
        );
    const start = await layout();
    await submit.click();
    await expect(email).toHaveAccessibleDescription("Enter your work email.");
    await expect(password).toHaveAccessibleDescription("Enter your password.");
    await expect(page.getByRole("alert")).toHaveCount(2);
    expect(await layout()).toEqual(start);
    await email.fill("person@example.test");
    await password.fill("fictional");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await layout()).toEqual(start);
    await submit.click();
    await expect(page.getByRole("alert")).toHaveText(
      "Check your email and password.",
    );
    expect(await layout()).toEqual(start);
    await password.fill("updated");
    await expect(page.getByRole("alert")).toHaveCount(0);

    await page.route("https://*.supabase.co/**", (route) =>
      route.fulfill({ status: 403, json: { msg: "Access denied" } }),
    );
    await submit.click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Sign-in failed.");
    const expanded = await layout();
    expect(expanded[0][1]).toBeGreaterThan(start[0][1]);
    expect(
      await alert.evaluate((el) => {
        const button = el.closest("form").querySelector("button.primary");
        return (
          el.scrollWidth <= el.clientWidth &&
          el.getBoundingClientRect().bottom <=
            button.getBoundingClientRect().top
        );
      }),
    ).toBe(true);
  });
}

test("Return to settings keeps the demo cutoff and leaves the review", async ({
  page,
}) => {
  await page.goto("demo/");
  await page.getByLabel("Client", { exact: true }).selectOption("Froneri");
  await page.getByLabel("Cutoff", { exact: true }).selectOption("Weekly");
  const firstDay = page.getByLabel("First day of cutoff", { exact: true });
  await firstDay.fill("2025-02-03");
  await firstDay.click();
  const calendar = page.getByRole("dialog", {
    name: "First day of cutoff calendar",
  });
  await calendar.locator('[data-day="2025-02-04"] button').click();
  await expect(firstDay).toHaveValue("2025-02-04");
  await firstDay.fill("2025-02-03");
  await page.getByRole("button", { name: "Try sample data" }).click();
  await page.getByRole("menuitem", { name: /Scans and schedules/ }).click();
  await page.getByRole("button", { name: "Import settings" }).click();
  await page.getByRole("button", { name: "Return to settings" }).click();
  await expect(firstDay).toHaveValue("2025-02-03");
  await expect(
    page.getByRole("button", { name: "Continue to review" }),
  ).toBeDisabled();
});

test("Calendar stays usable with a five-digit year in a custom cutoff", async ({
  page,
}) => {
  await page.goto("demo/");
  await page.getByLabel("Client", { exact: true }).selectOption("Froneri");
  await page.getByLabel("Cutoff", { exact: true }).selectOption("Custom");
  const start = page.getByLabel("From", { exact: true });
  await start.fill("12025-02-01");
  for (const label of ["From", "Through"]) {
    await page
      .getByRole("button", { name: "Choose date for " + label })
      .click();
    const picker = page.getByRole("dialog", { name: label + " calendar" });
    await expect(picker.getByRole("grid")).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await expect(start).toHaveValue("12025-02-01");
});

test("Keyboard users can scroll the file guide with the close control in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await page.goto("demo/");
  const launch = page.getByRole("button", { name: "File guide" });
  await launch.click();
  const guide = page.getByRole("dialog", { name: "File guide" });
  const close = guide.getByRole("button", { name: "Close" });
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  const body = guide.getByRole("region", { name: "File guide" });
  await expect(body).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect
    .poll(() => body.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  await expect(close).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
});

test("Dropdown hover leaves the highlight on the selected option", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("demo/");
  await page.getByLabel("Client", { exact: true }).selectOption("Froneri");
  const picker = page.getByLabel("Cutoff", { exact: true });
  test.skip(
    await picker.evaluate(
      (el) => getComputedStyle(el).appearance !== "base-select",
    ),
    "Browser controls the native option menu",
  );
  await picker.selectOption("Weekly");
  await picker.click();
  const selected = picker.locator("option:checked");
  const other = picker.locator('option[value="Custom"]');
  const tint = await selected.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  const clear = "rgba(0, 0, 0, 0)";
  expect(tint).not.toBe(clear);
  const box = await other.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(picker.locator("option:hover")).toHaveAttribute(
    "value",
    "Custom",
  );
  await expect(other).toHaveCSS("background-color", clear);
  await expect(selected).toHaveCSS("background-color", tint);
  await expect(picker).toHaveValue("Weekly");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveValue("Weekly");
});
