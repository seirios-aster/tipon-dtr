import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "portal",
  testMatch: "*.spec.mjs",
  use: {
    baseURL: "http://127.0.0.1:3219",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: "python3 -m http.server 3219 --bind 127.0.0.1 --directory staff",
    port: 3219,
  },
});
