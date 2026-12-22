import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "portal",
  testMatch: "*.spec.mjs",
  use: {
    baseURL: "http://127.0.0.1:3219/tipon-dtr/",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: "python3 portal/serve-pages.py",
    port: 3219,
  },
});
