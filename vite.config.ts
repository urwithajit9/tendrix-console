/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // `npm run dev` proxies to a local Canopy (infra/canopy: CANOPY_API_ADDR 8080), so no CORS.
  server: { proxy: { "/v1": process.env.CANOPY_URL ?? "http://localhost:8080" } },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
  },
});
