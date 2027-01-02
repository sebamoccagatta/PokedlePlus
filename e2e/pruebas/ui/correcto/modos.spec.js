import { test, expect } from "../../../apoyo/fixtures.js";
import { POKEMON, adivinar, erroneos, intentoGuardado, objetivo, objetivoInfinito, partidaGuardada, porNombre } from "../../../apoyo/backend.js";
import { Juego, clavePartida } from "../../../apoyo/juego.js";
import { DIA, DIA_SIGUIENTE, LIMITES, MODOS_DIARIOS } from "../../../apoyo/entorno.js";

for (const [modo, limite] of Object.entries(LIMITES)) {
  test(`${modo}: se juega, muestra su límite (${limite}) y la columna Gen solo si corresponde`, async ({ juego, api, page }) => {
    await juego.sembrar({ "pokedleplus:infiniteKey": "inf-prueba" });
    const evitar = modo === "infinite" ? objetivoInfinito("inf-prueba").id : 0;
    const p = (await erroneos(modo, 2)).find((x) => x.id !== evitar);
    await juego.entrar(modo);
    await juego.intentar(p);
    await expect(page.getByText(`1 / ${limite}`, { exact: true })).toBeVisible();
    expect("gen" in (await juego.leerFila())).toBe(["classic", "infinite"].includes(modo));
    // Infinito se resuelve en el cliente; el resto manda su propio modo.
    expect(api.de("guess").map((g) => g.cuerpo.mode)).toEqual(modo === "infinite" ? [] : [modo]);
  });
}

test.describe("la UI muestra la respuesta histórica del backend", () => {
  for (const [nombre, modo, columna, texto] of [
    ["pikachu", "gen1", "evolution", /^1/], ["pikachu", "gen2", "evolution", /^2/],
    ["magnemite", "gen1", "type2", /^ninguno$/], ["magnemite", "gen2", "type2", /^acero$/],
    ["clefairy", "gen5", "type1", /^normal$/], ["clefairy", "gen6", "type1", /^hada$/],
  ]) {
    test(`${nombre} en ${modo}`, async ({ juego }) => {
      const p = porNombre(nombre);
      const { columns } = (await adivinar(p.id, modo)).json.comparison;
      await juego.entrar(modo);
      await juego.intentar(p);
      await juego.revelado();
      const fila = await juego.leerFila();
      expect(fila[columna].texto).toMatch(texto);
      for (const [col, { texto: visible, resultado }] of Object.entries(fila)) {
        const esperado = columns[col];
        const numerico = ["higher", "lower"].includes(esperado);
        expect(resultado, col).toBe(numerico ? "numerico" : esperado);
        if (numerico) expect(visible, col).toContain(esperado === "higher" ? "↓" : "↑");
      }
    });
  }
});

test("el resultado se revela columna por columna", async ({ juego, page }) => {
  const [p] = await erroneos("classic", 1);
  await juego.entrar("classic");
  await juego.buscar(p);
  await page.clock.pauseAt("2026-03-10T16:00:00.000Z");
  await juego.opcion(p).click();
  await expect(juego.filas).toHaveCount(1);
  const reveladas = async () => Object.values(await juego.leerFila()).filter((c) => c.resultado).length;
  await expect.poll(reveladas).toBe(1);
  await page.clock.runFor(350);
  await expect.poll(reveladas).toBe(4);
  await page.clock.runFor(500);
  await expect.poll(reveladas).toBe(8);
});

for (const modo of ["classic", "gen6"]) {
  test(`${modo}: el intento 30 termina la partida y sigue perdida al recargar`, async ({ juego, page }) => {
    const lista = await erroneos(modo, 30);
    await juego.sembrar({ [clavePartida(modo)]: await partidaGuardada(modo, lista.slice(0, 29)) });
    await juego.entrar(modo);
    await expect(juego.buscador).toBeEnabled();
    await juego.intentar(lista[29]);
    await expect(juego.buscador).toBeDisabled();
    await page.reload();
    await juego.reanudar(modo);
    await expect(juego.buscador).toBeDisabled();
    await expect(juego.filas).toHaveCount(30);
    expect(await juego.partida(modo)).toMatchObject({ finished: true, won: false });
    await expect.poll(() => juego.stats(modo)).toMatchObject({ totalGames: 1, wins: 0, currentStreak: 0 });
  });
}

test("Infinito: perder permite empezar otra partida", async ({ juego, page }) => {
  const clave = "inf-derrota";
  const lista = POKEMON.filter((p) => p.id !== objetivoInfinito(clave).id).slice(0, 30);
  const attempts = await Promise.all(lista.slice(0, 29).map((p) => intentoGuardado(p, "classic")));
  await juego.sembrar({
    "pokedleplus:infiniteKey": clave,
    [clavePartida("infinite", clave)]: { dayKey: clave, attempts, finished: false, won: false },
  });
  await juego.entrar("infinite");
  await juego.intentar(lista[29]);
  await expect(juego.buscador).toBeDisabled();
  await page.getByRole("button", { name: juego.t.game.new_game }).click();
  await expect(juego.filas).toHaveCount(0);
  await expect(juego.buscador).toBeEnabled();
});

test.describe("cambio de día", () => {
  // El navegador está en otro huso: manda la fecha argentina del servidor.
  test.use({ timezoneId: "Asia/Tokyo" });
  test("a las 00:00 de Argentina empieza otro desafío y la racha continúa", async ({ juego, api, page }) => {
    api.ahora = "2026-03-11T02:59:00.000Z";
    await juego.entrar("classic");
    await juego.intentar(await objetivo("classic", DIA));
    await expect.poll(async () => (await juego.stats("classic"))?.totalGames).toBe(1);
    api.ahora = "2026-03-11T03:00:00.000Z";
    await page.reload();
    await juego.reanudar("classic");
    await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
    await expect(juego.filas).toHaveCount(0);
    expect((await juego.partida("classic", DIA)).won).toBe(true);
    await juego.intentar(await objetivo("classic", DIA_SIGUIENTE));
    await expect.poll(async () => (await juego.stats("classic")).currentStreak).toBe(2);
    await expect.poll(() => juego.stats("classic")).toMatchObject({ totalGames: 2, wins: 2 });
  });
});

test("dos pestañas que ganan el mismo desafío lo cuentan una sola vez", async ({ juego, api, context }) => {
  const otra = new Juego(await context.newPage(), api);
  await juego.entrar("gen1");
  await otra.entrar("gen1");
  const p = await objetivo("gen1");
  await juego.intentar(p);
  // Fase 1B: la otra pestaña se entera de la victoria y ya no puede jugarla de nuevo.
  await expect(otra.resumen()).toBeVisible();
  await expect(otra.buscador).toBeDisabled();
  await otra.cambiarModo();
  await otra.volverAlHome();
  expect(await otra.stats("gen1")).toMatchObject({ totalGames: 1, wins: 1 });
});

test("un guardado corrupto no rompe la app", async ({ juego }) => {
  await juego.sembrar(Object.fromEntries(MODOS_DIARIOS.map((m) => [clavePartida(m), "{roto"])));
  await juego.entrar("classic");
  await expect(juego.filas).toHaveCount(0);
  await expect(juego.buscador).toBeEnabled();
});

test("si falla /meta o /search se informa el error", async ({ juego, api, page }) => {
  await juego.entrar("classic");
  api.responder("search", 500, undefined, 1);
  await juego.buscador.fill("pikachu");
  await expect(page.getByText(juego.t.game.search_error)).toBeVisible();
  await juego.cambiarModo();
  api.responder("meta", 500);
  await juego.tarjeta("gen1").click();
  await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
});

test("la guardia de red detecta un pedido externo", async ({ juego, page, inesperados }) => {
  await juego.abrir();
  await page.evaluate(() => fetch("https://externo.invalid/x").catch(() => {}));
  expect(inesperados).toEqual(["GET https://externo.invalid/x"]);
  inesperados.length = 0;
});
