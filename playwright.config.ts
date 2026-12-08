import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: "*.e2e.ts",
  use: { baseURL: "http://localhost:5179" },
  webServer: { command: "npx vite build && npx vite preview --port 5179 --strictPort", url: "http://localhost:5179", reuseExistingServer: false },
});
