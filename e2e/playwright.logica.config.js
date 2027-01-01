import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./pruebas/logica",
  outputDir: "./test-results/logica",
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
});
