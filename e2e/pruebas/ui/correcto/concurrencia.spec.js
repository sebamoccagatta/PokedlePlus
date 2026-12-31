// Operaciones realmente simultáneas: los pedidos quedan retenidos hasta que todos están en vuelo.
// `listo()`, `intentar()` y `volverAlHome()` serializan; por eso acá se usa `elegir()` + `retener()`.
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { Juego, clavePartida } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";

test("dos pestañas con la victoria en vuelo a la vez la cuentan una sola vez", async ({ juego, api, context }) => {
  const otra = new Juego(await context.newPage(), api);
  await Promise.all([juego.entrar("gen1"), otra.entrar("gen1")]);
  const p = await objetivo("gen1");
  await Promise.all([juego.buscar(p), otra.buscar(p)]);
  const soltar = api.retener("guess");
  await Promise.all([juego.opcion(p).click(), otra.opcion(p).click()]);
  await expect.poll(() => api.de("guess").length).toBe(2);
  // Ninguna respondió todavía: las dos operaciones están realmente superpuestas.
  await expect(juego.filas).toHaveCount(0);
  await expect(otra.filas).toHaveCount(0);
  soltar();
  for (const j of [juego, otra]) {
    await expect(j.filas).toHaveCount(1);
    await j.cambiarModo();
    await j.volverAlHome();
  }
  expect(await juego.stats("gen1")).toMatchObject({ totalGames: 1, wins: 1, currentStreak: 1, lastPlayedDay: DIA });
  expect((await juego.partida("gen1")).attempts.map((a) => a.id)).toEqual([p.id]);
});

test("con un intento en vuelo no se puede enviar otro", async ({ juego, api, page }) => {
  const [a, b] = await erroneos("gen1", 2);
  await juego.entrar("gen1");
  const soltar = api.retener("guess");
  await juego.elegir(a);
  await expect.poll(() => api.de("guess").length).toBe(1);
  await juego.buscar(b);
  await expect(juego.opcion(b)).toBeDisabled();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  soltar();
  await expect(juego.filas).toHaveCount(1);
  await expect(juego.opcion(b)).toBeEnabled();
  expect(api.de("guess").map((g) => g.cuerpo.guessId)).toEqual([a.id]);
});

test("las pestañas de un contexto comparten almacenamiento; otro contexto no lo ve", async ({ juego, context, browser, baseURL }) => {
  await juego.abrir();
  await juego.page.evaluate(() => localStorage.setItem("prueba", "compartida"));
  const leer = async (ctx) => {
    const p = await ctx.newPage();
    await p.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: "<p>vacío</p>" }));
    await p.goto(baseURL);
    return p.evaluate(() => localStorage.getItem("prueba"));
  };
  expect(await leer(context)).toBe("compartida");
  const ajeno = await browser.newContext();
  try { expect(await leer(ajeno)).toBeNull(); } finally { await ajeno.close(); }
});

test("recargar y reabrir varias veces una partida ganada no cambia la estadística", async ({ juego, page }) => {
  await juego.entrar("gen1");
  await juego.intentar(await objetivo("gen1"));
  await expect.poll(async () => (await juego.stats("gen1"))?.totalGames).toBe(1);
  const primera = await juego.stats("gen1");
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await juego.reanudar("gen1");
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await juego.cambiarModo();
    await juego.volverAlHome();
  }
  expect(await juego.stats("gen1")).toEqual(primera);
});

test("Infinito cuenta cada partida una vez al empezar otra", async ({ juego, page }) => {
  await juego.entrar("infinite");
  for (let n = 1; n <= 3; n++) {
    await juego.elegir(objetivoInfinito(await juego.leer("pokedleplus:infiniteKey")));
    await expect.poll(() => juego.stats("infinite")).toMatchObject({ totalGames: n, wins: n, currentStreak: n });
    await page.getByRole("button", { name: juego.t.game.new_game }).click();
    await expect(juego.filas).toHaveCount(0);
  }
  expect((await juego.estadistica("infinite")).distribution).toEqual({ 1: 3 });
});

test("cambios rápidos de variante sin jugar no crean estadísticas ni mezclan partidas", async ({ juego }) => {
  const [a] = await erroneos("gen1", 1);
  await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
  await juego.abrir();
  await juego.abrirVariantes();
  // Sin esperar la carga de cada variante.
  for (const modo of ["gen1", "gen2", "classic", "gen1", "gen3"]) {
    await juego.tarjeta(modo).click();
    await juego.cambiarModo();
  }
  await juego.elegirModo("gen1");
  await expect(juego.filas.first()).toContainText(a.name);
  for (const modo of ["gen2", "classic", "gen3"]) expect((await juego.partida(modo))?.attempts ?? [], modo).toEqual([]);
  for (const modo of ["gen1", "gen2", "classic", "gen3"]) expect(await juego.stats(modo), modo).toBeNull();
});

test("la partida que guarda la app coincide con la que siembran las pruebas", async ({ juego }) => {
  const lista = await erroneos("gen1", 2);
  await juego.entrar("gen1");
  for (const p of lista) await juego.intentar(p);
  expect(await juego.partida("gen1")).toEqual(await partidaGuardada("gen1", lista));
});
