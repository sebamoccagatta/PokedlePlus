import { defineConfig, devices } from "@playwright/test";
import { PUERTO_BUILD, PUERTO_STRICT, ZONA } from "./apoyo/entorno.js";

const build = `http://localhost:${PUERTO_BUILD}`;
const strict = `http://localhost:${PUERTO_STRICT}`;
// Solo se levantan los servidores que necesitan los proyectos pedidos.
const pedidos = [...process.argv.join(" ").matchAll(/--project[= ](\S+)/g)].map((m) => m[1]);
const usa = (nombre) => !pedidos.length || pedidos.some((p) => p.includes(nombre));

export default defineConfig({
  testDir: "./pruebas/ui",
  outputDir: "./test-results/ui",
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  // Nunca se escriben capturas solas: ni las faltantes ni las distintas. Ver `test:visual:actualizar`.
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/visual/linea-base/{platform}/{arg}{ext}",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    locale: "es-AR",
    timezoneId: ZONA,
    colorScheme: "dark",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "correcto-build", testMatch: "correcto/**", use: { baseURL: build } },
    { name: "correcto-strict", testMatch: "correcto/**", use: { baseURL: strict } },
    { name: "conocidos-build", testMatch: "conocidos/**", use: { baseURL: build } },
    { name: "conocidos-strict", testMatch: "conocidos/**", use: { baseURL: strict } },
    { name: "visual", testMatch: "visual/**", use: { baseURL: build } },
  ],
  webServer: [
    (usa("build") || usa("visual")) && {
      // Configuración de producción real; la salida va a e2e/.tmp y no toca frontend/dist.
      command: `npx vite build --outDir ../e2e/.tmp/build --emptyOutDir --logLevel warn && npx vite preview --outDir ../e2e/.tmp/build --port ${PUERTO_BUILD} --strictPort`,
      cwd: "../frontend", url: build, timeout: 120_000, reuseExistingServer: false,
    },
    usa("strict") && {
      command: `npx vite --config ../e2e/servidor/vite.strict.config.js --port ${PUERTO_STRICT} --strictPort`,
      cwd: "../frontend", url: strict, reuseExistingServer: false,
    },
  ].filter(Boolean),
});
