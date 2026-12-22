import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 2,
  timeout: 45_000,
  // Uses the Chrome already on this computer, so no browser download is needed.
  use: { channel: "chrome", baseURL: "http://localhost:3100", screenshot: "only-on-failure" },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: "light" } },
    { name: "laptop-dark", use: { viewport: { width: 1440, height: 900 }, colorScheme: "dark" } },
    // The other theme at each size. The small phone also asks for reduced motion.
    { name: "small-phone-dark", grep: /upload a PDF|exam mode/, use: { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: "dark", contextOptions: { reducedMotion: "reduce" } } },
    { name: "laptop-light", grep: /upload a PDF|exam mode/, use: { viewport: { width: 1440, height: 900 }, colorScheme: "light" } },
  ],
  // Run "npm run build" first.
  webServer: { command: "npx next start -p 3100", url: "http://localhost:3100", reuseExistingServer: true },
});
