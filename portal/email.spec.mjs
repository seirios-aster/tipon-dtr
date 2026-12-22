import { test, expect } from "@playwright/test";

test.describe("Staff email codes", () => {
  test.skip(
    process.env.VITE_TIPON_EMAIL_OTP !== "true",
    "Requires a staff build with email codes enabled",
  );
  for (const member of [true, false])
    test(
      member
        ? "Only existing accounts can request a code and verified staff can log in"
        : "No staff grant means no access after OTP",
      async ({ page }) => {
        const user = {
          id: "00000000-0000-4000-8000-000000000011",
          email: "person@example.test",
        };
        const requests = [];
        const checks = [];
        let signedOut = false;
        await page.setViewportSize({ width: 360, height: 800 });
        await page.clock.install();
        await page.route("https://*.supabase.co/**", async (route) => {
          const r = route.request(),
            path = new URL(r.url()).pathname.split("/").at(-1);
          let data = [],
            status = 200;
          if (path === "otp") {
            requests.push(r.postDataJSON());
            data = {};
          }
          if (path === "verify") {
            const v = r.postDataJSON();
            checks.push(v);
            if (v.token !== "01234567") {
              status = 403;
              data = { error_code: "otp_expired", msg: "expired" };
            } else
              data = {
                user,
                access_token: "fictional",
                refresh_token: "fictional",
                expires_in: 3600,
                token_type: "bearer",
              };
          }
          if (path === "tipon_staff" && member)
            data = [{ email: user.email, is_admin: false }];
          if (path === "tipon_clients")
            data = [{ id: "demo", name: "Froneri" }];
          if (path === "logout") signedOut = true;
          await route.fulfill({ json: data, status });
        });
        const btn = (name) => page.getByRole("button", { name, exact: true });
        await page.goto("./");
        await expect(page.locator("input[type=password]")).toHaveCount(0);
        await page.getByLabel("Work email").fill("Person@example.test");
        await btn("Send code").click();
        const code = page.getByLabel("Sign-in code");
        await expect(code).toBeFocused();
        expect(requests[0]).toMatchObject({
          email: user.email,
          create_user: false,
        });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBeTruthy();
        await expect(
          page.getByRole("button", { name: /Resend in/ }),
        ).toBeDisabled();
        if (member) {
          await code.fill("abc");
          await btn("Verify code").click();
          await expect(page.getByRole("alert")).toContainText("numeric");
          expect(checks).toHaveLength(0);
          await code.fill("123456");
          await btn("Verify code").click();
          await expect(page.getByRole("alert")).toContainText(
            "invalid or expired",
          );
          await page.clock.fastForward("01:01");
          await btn("Resend code").click();
          await expect(code).toHaveValue("");
          expect(requests).toHaveLength(2);
        }
        await code.fill("01234567");
        await btn("Verify code").click();
        if (member) await expect(btn("New cutoff")).toBeVisible();
        else {
          await expect(page.getByRole("alert")).toContainText(
            "doesn’t have Tipon staff access",
          );
          expect(signedOut).toBe(true);
          await btn("Change email").click();
          await expect(page.getByRole("alert")).toHaveCount(0);
          await expect(btn("New cutoff")).toHaveCount(0);
        }
        expect(checks.at(-1)).toMatchObject({
          email: user.email,
          token: "01234567",
          type: "email",
        });
        expect(
          await page.evaluate(
            () => localStorage.length + sessionStorage.length,
          ),
        ).toBe(0);
        expect(page.url()).not.toContain("01234567");
      },
    );
  test("Changing email clears the code and a rate limit keeps the password path available", async ({
    page,
  }) => {
    let attempts = 0;
    await page.route("https://*.supabase.co/**", async (route) => {
      attempts++;
      await route.fulfill(
        attempts === 1
          ? { json: {} }
          : {
              status: 429,
              json: {
                error_code: "over_email_send_rate_limit",
                msg: "rate limited",
              },
            },
      );
    });
    await page.goto("staff/");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const address = page.getByLabel("Work email");
    await address.fill("first@example.test");
    await button("Send code").click();
    await page.getByLabel("Sign-in code").fill("012345");
    await button("Change email").click();
    await expect(page.getByLabel("Sign-in code")).toHaveCount(0);
    await address.fill("second@example.test");
    await button("Send code").click();
    await expect(page.getByRole("alert")).toContainText("Too many requests");
    await expect(
      page.getByRole("button", { name: /Resend in/ }),
    ).toBeDisabled();
    await expect(page.getByLabel("Sign-in code")).toHaveValue("");
    await expect(button("Verify code")).toBeEnabled();
    await button("Use a password instead").click();
    await expect(page.locator("input[name=password]")).toHaveValue("");
    await button("Use an email code instead").click();
    await expect(button("Send code")).toBeVisible();
    expect(attempts).toBe(2);
  });
});
