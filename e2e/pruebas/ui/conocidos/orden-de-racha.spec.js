// N6: la racha no se reconstruye cuando un resultado llega fuera de orden. El formato guardado solo tiene
// el último día contado; ordenar exige historial (Fase 1C). Totales y distribución sí quedan bien.
import { test, expect } from "../../../apoyo/fixtures.js";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { erroneos, objetivo, partidaGuardada } from "../../../apoyo/backend.js";
import { clavePartida, claveStats } from "../../../apoyo/juego.js";
import { DIA, DIA_SIGUIENTE } from "../../../apoyo/entorno.js";

const previa = { totalGames: 5, wins: 5, currentStreak: 5, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: "2026-03-09" };

test("N6 · la derrota de ayer que llega después de ganar hoy corta la racha", async ({ juego, api, page }) => {
  const lista = await erroneos("gen1", 20);
  await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, 19)), [claveStats("gen1")]: previa });
  await juego.entrar("gen1");
  const soltar = api.retener("guess", (p) => p.cuerpo.dayKey === DIA);
  await juego.elegir(lista[19]);
  await expect.poll(() => api.de("guess").length).toBe(1);
  await juego.cambiarModo();
  api.ahora = "2026-03-11T15:00:00.000Z";
  await juego.tarjeta("gen1").click();
  await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
  await juego.intentar(await objetivo("gen1", DIA_SIGUIENTE));
  await expect.poll(async () => (await juego.stats("gen1")).lastPlayedDay).toBe(DIA_SIGUIENTE);
  await juego.cambiarModo();
  soltar();
  await expect.poll(async () => (await juego.stats("gen1")).totalGames).toBe(7);
  await defectoConocido("N6", {
    motivo: "un día anterior al último contado no reordena la racha",
    observar: async () => (await juego.stats("gen1")).currentStreak,
    correcto: 1,
    defectuoso: 6,
  });
});
