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
  await page.goto("demo/#admin");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Add employee" }),
  ).toBeVisible();
  expect(external).toEqual([]);
});
