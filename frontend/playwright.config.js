import { defineConfig } from "@playwright/test";

// Run:  npm run test:e2e
// Uses Playwright's own Chromium. To use a Chrome you already have, set CHROMIUM_PATH=/path/to/chrome.
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: "http://localhost:4173",
    serviceWorkers: "block", // the app's service worker is only tested in e2e/pwa.spec.js, so it cannot interfere with other tests
    browserName: process.env.BROWSER || "chromium", // BROWSER=firefox | webkit to run the suite there
    launchOptions: process.env.CHROMIUM_PATH && !process.env.BROWSER ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "VITE_STYLEGUIDE=1 npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
