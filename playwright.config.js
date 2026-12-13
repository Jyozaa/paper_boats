import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./test",
  testMatch: "*.spec.js",
  timeout: 45000,
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    launchOptions: { args: ["--enable-webgl"] },
    trace: "retain-on-failure",
  },
});
