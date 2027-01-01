// Escenarios SINTÉTICOS para auditar la propia red de pruebas. No prueban Pokedle+: la mayoría debe
// salir en rojo. No se corren sueltos: `npm run test:autocontrol` compara cada resultado con el esperado.
import { test as ui, expect } from "../apoyo/fixtures.js";
import { defectoConocido } from "../apoyo/defecto.js";

ui.use({ baseURL: "http://localhost:4317" });
const firma = (observar) => defectoConocido("X", { motivo: "defecto documentado", observar, correcto: 1, defectuoso: 0 });

ui("ACEPTA defecto con su firma exacta", () => firma(() => 0));
ui("NO_REPRODUCIDO defecto corregido", () => firma(() => 1));
ui("NO_REPRODUCIDO valor defectuoso solo transitorio", () => { let n = 0; return firma(() => (n++ < 2 ? 0 : 1)); });
ui("DISTINTO otro valor incorrecto", () => firma(() => 7));
ui("DISTINTO respuesta inesperada de la API", () => firma(() => ({ estado: 500 })));
ui("ERROR selector roto al observar", ({ page }) => firma(() => page.locator("#no-existe").textContent({ timeout: 300 })));
ui("ERROR TypeError al observar", () => firma(() => null.x));
ui("ERROR falla antes de observar", async () => { expect(1, "previa").toBe(2); await firma(() => 0); });
ui("ERROR aserción blanda previa", async () => { expect.soft(1).toBe(2); await firma(() => 0); });
ui("ERROR firma que no distingue nada", () => defectoConocido("X", { motivo: "m", observar: () => 0, correcto: expect.any(Number), defectuoso: 0 }));
ui("ERROR red inesperada junto al defecto", async ({ page }) => {
  await page.evaluate(() => fetch("https://externo.invalid/").catch(() => {}));
  await firma(() => 0);
});
for (const [donde, lanzar] of [
  ["script", () => { const e = document.createElement("script"); e.textContent = "throw new Error('ajeno')"; document.head.append(e); }],
  ["promesa", () => { Promise.reject(new Error("ajeno")); }],
  ["setTimeout", () => { setTimeout(() => { throw new Error("ajeno"); }, 0); }],
  ["requestAnimationFrame", () => { requestAnimationFrame(() => { throw new Error("ajeno"); }); }],
]) {
  ui(`ERROR excepción de página en ${donde} junto al defecto`, async ({ context, page }) => {
    await page.goto("data:text/html,<p>vacío</p>");
    const visto = context.waitForEvent("weberror", { timeout: 5_000 });
    await page.evaluate(lanzar);
    await visto;
    await firma(() => 0);
  });
}
ui("TIEMPO límite de la prueba al observar", async ({ page }) => {
  ui.setTimeout(2_000);
  await firma(() => page.locator("#no-existe").textContent());
});
