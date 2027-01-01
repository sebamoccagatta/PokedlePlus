// B1, B1b, B1c, B2 y B2b: la estadística solo la escribe la partida de la propia variante.
// Quedaron resueltos en la Fase 1A como consecuencia de no exponer nunca una partida bajo otra variante.
// La idempotencia y el resto de la integridad de estadísticas siguen siendo de la Fase 1C.
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, intentoGuardado, objetivo, objetivoInfinito, POKEMON } from "../../../apoyo/backend.js";
import { clavePartida, claveStats } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";

const previa = { totalGames: 5, wins: 5, currentStreak: 5, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: "2026-03-09" };
const ganada = (intentos, dia = DIA) => ({
  totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { [intentos]: 1 }, lastPlayedDay: dia,
});

test("B1 · ganar en Generación I y cambiar de modo no cuenta una victoria en Clásico", async ({ juego, page }) => {
  await juego.entrar("gen1");
  await juego.intentar(await objetivo("gen1"));
  await expect(page.getByText(juego.t.game.progress_status_won, { exact: true }).first()).toBeVisible();
  await juego.cambiarModo();
  // La estadística se escribe en un render posterior: otra interacción real garantiza que ya ocurrió.
  await juego.volverAlHome();
  expect(await juego.estadistica("gen1")).toEqual(ganada(1));
  expect(await juego.estadistica("classic")).toEqual(null);
});

test("B2 · ganar en Infinito no suma en las estadísticas de Clásico", async ({ juego, page }) => {
  await juego.entrar("infinite");
  const clave = await juego.leer("pokedleplus:infiniteKey");
  await juego.elegir(objetivoInfinito(clave));
  await expect(page.getByText(juego.t.game.win_title_infinite, { exact: true }).first()).toBeVisible();
  await juego.cambiarModo();
  await juego.volverAlHome();
  expect(await juego.estadistica("classic")).toEqual(null);
  expect(await juego.estadistica("infinite")).toEqual(ganada(1, clave));
});

test("B1b · seguir con la variante sugerida no le regala una victoria", async ({ juego, page }) => {
  await juego.entrar("classic");
  await juego.intentar(await objetivo("classic"));
  await page.getByRole("button", { name: /Jugar Generacion I ahora/ }).click();
  await juego.listo("gen1");
  await expect(juego.filas).toHaveCount(0);
  await juego.cambiarModo();
  await juego.volverAlHome();
  expect(await juego.estadistica("gen1")).toEqual(null);
});

test("B1c · la victoria real de Clásico se cuenta con sus propios intentos", async ({ juego }) => {
  await juego.entrar("gen1");
  await juego.intentar(await objetivo("gen1"));
  await juego.cambiarModo();
  await juego.elegirModo("classic");
  await juego.intentar((await erroneos("classic", 1))[0]);
  await juego.intentar(await objetivo("classic"));
  await juego.cambiarModo();
  await juego.volverAlHome();
  expect(await juego.estadistica("classic")).toEqual(ganada(2));
});

test("B2b · perder en Infinito no corta la racha de Clásico", async ({ juego }) => {
  const clave = "inf-derrota";
  const lista = POKEMON.filter((p) => p.id !== objetivoInfinito(clave).id).slice(0, 30);
  const attempts = await Promise.all(lista.slice(0, 29).map((p) => intentoGuardado(p, "classic")));
  await juego.sembrar({
    "pokedleplus:infiniteKey": clave,
    [clavePartida("infinite", clave)]: { dayKey: clave, attempts, finished: false, won: false },
    [claveStats("classic")]: previa,
  });
  await juego.entrar("infinite");
  await juego.intentar(lista[29]);
  await juego.cambiarModo();
  await juego.volverAlHome();
  expect(await juego.estadistica("classic")).toEqual(previa);
  expect(await juego.estadistica("infinite")).toMatchObject({ totalGames: 1, wins: 0, lastPlayedDay: clave });
});
