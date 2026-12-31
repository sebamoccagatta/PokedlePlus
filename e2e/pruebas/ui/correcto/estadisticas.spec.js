import { test, expect } from "../../../apoyo/fixtures.js";
import { objetivo, partidaGuardada, erroneos } from "../../../apoyo/backend.js";
import { claveStats, clavePartida } from "../../../apoyo/juego.js";

test("una victoria en Generación II no toca las estadísticas de Clásico", async ({ juego }) => {
  const p = await objetivo("gen2");
  await juego.entrar("gen2");
  await juego.intentar(p);
  await expect(juego.page.getByText(juego.t.game.progress_status_won, { exact: true }).first()).toBeVisible();
  await expect.poll(() => juego.stats("gen2")).toMatchObject({ totalGames: 1, wins: 1 });
  expect(await juego.stats("classic")).toBeNull();
});

test("la racha continúa desde el día anterior", async ({ juego }) => {
  await juego.sembrar({
    [claveStats("gen1")]: {
      totalGames: 2, wins: 2, currentStreak: 2, maxStreak: 2, distribution: {}, lastPlayedDay: "2026-03-09",
    },
  });
  const p = await objetivo("gen1");
  await juego.entrar("gen1");
  await juego.intentar(p);
  await expect.poll(() => juego.stats("gen1")).toMatchObject({ totalGames: 3, wins: 3, currentStreak: 3, maxStreak: 3 });
});

test("la misión diaria cuenta una variante ganada", async ({ juego, page }) => {
  const p = await objetivo("classic");
  await juego.entrar("classic");
  await juego.intentar(p);
  await expect(page.locator("header")).toContainText("1/10");
});

test("la actividad local registra inicio y fin de partida", async ({ juego }) => {
  const p = await objetivo("classic");
  await juego.entrar("classic");
  await juego.intentar(p);
  const eventos = (await juego.leer("pokedleplus:metrics:v1")).events.map((e) => e.type);
  expect(eventos).toEqual(expect.arrayContaining(["game_started", "game_finished"]));
});

test("recargar después de ganar no duplica la estadística", async ({ juego, page }) => {
  const p = await objetivo("gen3");
  await juego.entrar("gen3");
  await juego.intentar(p);
  await page.reload();
  await juego.reanudar("gen3");
  await expect(page.getByText(juego.t.game.progress_status_won, { exact: true }).first()).toBeVisible();
  // Otra interacción asegura que cualquier escritura duplicada ya habría ocurrido.
  await juego.cambiarModo();
  await juego.volverAlHome();
  await expect.poll(() => juego.stats("gen3")).toMatchObject({ totalGames: 1, wins: 1 });
});

test("la estadística guardada en el formato actual se muestra en el modal", async ({ juego, page }) => {
  await juego.sembrar({
    [claveStats("gen4")]: { totalGames: 4, wins: 3, currentStreak: 1, maxStreak: 2, distribution: { 2: 3 }, lastPlayedDay: "2026-03-08" },
  });
  await juego.entrar("gen4");
  await juego.abrirEstadisticas();
  await expect(page.getByText("75%", { exact: true }).first()).toBeVisible();
});
