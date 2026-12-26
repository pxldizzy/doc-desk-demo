import { defineConfig, devices } from "@playwright/test";

process.loadEnvFile(".env.local");
const state = "tests/.auth/owner.json";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 4,
  fullyParallel: true,
  timeout: 45_000,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3100", channel: "chrome", trace: "off" },
  projects: [
    { name: "setup", testMatch: "sign-in.setup.ts" },
    { name: "desktop", dependencies: ["setup"], testIgnore: "phone.spec.ts", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 }, storageState: state } },
    { name: "phone", dependencies: ["setup"], testMatch: ["phone.spec.ts", "states.spec.ts", "a11y.spec.ts", "layout.spec.ts"], use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, storageState: state } },
  ],
  webServer: {
    command: "npx next start -p 3100 -H 127.0.0.1",
    url: "http://127.0.0.1:3100/login",
    env: { DOCDESK_TEST: "1" },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
