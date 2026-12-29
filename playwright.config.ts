import { defineConfig, devices } from "@playwright/test";

process.loadEnvFile(".env.local");
const state = "tests/.auth/owner.json";

export default defineConfig({
  globalSetup: "./tests/e2e/reset.ts",
  globalTeardown: "./tests/e2e/reset.ts",
  testDir: "tests/e2e",
  workers: 4,
  fullyParallel: true,
  timeout: 45_000,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3100", channel: "chrome", trace: "off" },
  projects: [
    { name: "setup", testMatch: "sign-in.setup.ts" },
    { name: "desktop", dependencies: ["setup"], testIgnore: ["phone.spec.ts", "upload.spec.ts", "review.spec.ts", "guest.spec.ts", "quality.spec.ts", "stopwatch.spec.ts", "old-database.spec.ts"], use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 }, storageState: state } },
    { name: "upload", dependencies: ["setup"], testMatch: "upload.spec.ts", use: { viewport: { width: 1440, height: 900 }, storageState: state } },
    // Works in the same scope "test" as the uploads, so it waits for them.
    { name: "review", dependencies: ["upload"], testMatch: "review.spec.ts", use: { viewport: { width: 1440, height: 900 }, storageState: state } },
    { name: "quality", dependencies: ["review"], testMatch: "quality.spec.ts", use: { viewport: { width: 1440, height: 900 }, storageState: state } },
    { name: "stopwatch", testMatch: "stopwatch.spec.ts", use: { viewport: { width: 1440, height: 900 } } },
    { name: "guest", testMatch: "guest.spec.ts", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", dependencies: ["setup"], testMatch: ["phone.spec.ts", "states.spec.ts", "a11y.spec.ts", "layout.spec.ts"], use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, storageState: state } },
    // Takes the last migration away for a moment, so nothing else may be running.
    { name: "old-database", dependencies: ["desktop", "quality", "stopwatch", "guest", "phone"], testMatch: "old-database.spec.ts", use: { viewport: { width: 1440, height: 900 }, storageState: state } },
  ],
  webServer: [
    { command: "node tests/fake-ai.ts", url: "http://127.0.0.1:3199/calls", reuseExistingServer: false, timeout: 10_000 },
    {
      command: "npx next start -p 3100 -H 127.0.0.1",
      url: "http://127.0.0.1:3100/login",
      // Uploads go to the scope "test" and to the stand-in AI: never to My uploads or to Google.
      env: { DOCDESK_TEST: "1", DOCDESK_TEST_AI: "http://127.0.0.1:3199", DOCDESK_TEST_AI_TIMEOUT: "4000", DOCDESK_TEST_TODAY: "2026-12-28", DOCDESK_TEST_MINUTE_LIMIT: "1000", DOCDESK_TEST_DAILY_LIMIT: "1000", DOCDESK_TEST_GUEST_LIMIT: "1000" },
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
