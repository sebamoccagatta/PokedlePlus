// Fase 1B: varias pestañas sobre la misma partida, y fallos de almacenamiento.
// Lo guardado manda: cada intento se aplica a lo que haya en ese momento, en el orden en que se persiste.
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { Juego, clavePartida, claveStats } from "../../../apoyo/juego.js";
import { AHORA, DIA, DIA_SIGUIENTE, LIMITES } from "../../../apoyo/entorno.js";
import { asentar, conEntregas, conFallos, despertar, enEspera, fallar, retenerEntrega, retenidas, sinApp, sinCandados, tomarCandado } from "../../../apoyo/almacen.js";

const ids = (partida) => (partida?.attempts ?? []).map((a) => a.id);
const deId = (p) => (r) => r.cuerpo?.guessId === p.id;
const manana = "2026-03-11T15:00:00.000Z";
const V1 = "pokedleplus:v1:";

async function dosPestanas(juego, api, context, modo = "gen1", preparar = async () => {}) {
  const page = await context.newPage();
  const otra = new Juego(page, api);
  for (const p of [juego.page, page]) { await conFallos(p); await preparar(p); }
  await juego.entrar(modo);
  await otra.entrar(modo);
  return otra;
}
/** Envía un intento por pestaña y espera a que todos estén en vuelo. */
async function enVuelo(api, ...pares) {
  const antes = api.de("guess").length;
  for (const [j, p] of pares) await j.elegir(p);
  await expect.poll(() => api.de("guess").length).toBe(antes + pares.length);
}
const avisoGuardado = (j) => j.page.getByText(j.t.game.save_error);

test.describe("N1 · dos pestañas con la misma partida", () => {
  test("una pestaña desactualizada no pisa la victoria de otra", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const meta = await objetivo("gen1");
    const [fallo] = await erroneos("gen1", 1);
    await fallar(otra.page, { sorda: true });
    const soltar = api.retener("guess", deId(fallo));
    await enVuelo(api, [otra, fallo]);
    await juego.intentar(meta);
    const ganada = await juego.partida("gen1");
    soltar();
    await expect(otra.resumen()).toBeVisible();
    await expect(otra.filas).toHaveCount(1);
    await expect(otra.filas.first()).toContainText(meta.name);
    expect(await juego.partida("gen1")).toEqual(ganada);
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: 1 });
  });

  test("lo jugado en una pestaña aparece en la otra sin tocarla", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a] = await erroneos("gen1", 1);
    await juego.intentar(a);
    await expect(otra.filas).toHaveCount(1);
    await expect(otra.filas.first()).toContainText(a.name);
    await juego.intentar(await objetivo("gen1"));
    await expect(otra.resumen()).toBeVisible();
    await expect(otra.buscador).toBeDisabled();
    await expect.poll(() => otra.rachaEncabezado()).toBe(1);
    expect(await juego.estadistica("gen1")).toMatchObject({ totalGames: 1, distribution: { 2: 1 } });
  });

  test("el selector de variantes refleja lo ganado en otra pestaña", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "gen2");
    await otra.cambiarModo();
    await juego.intentar(await objetivo("gen2"));
    await expect(otra.tarjeta("gen2")).toContainText(otra.t.home.status_won);
  });

  test("antes de enviar se consulta lo guardado, aunque no haya llegado el aviso", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a] = await erroneos("gen1", 1);
    await fallar(otra.page, { sorda: true });
    await juego.intentar(a);
    await expect(otra.filas).toHaveCount(0);
    await otra.elegir(a);
    await expect(otra.filas).toHaveCount(1);
    await expect(otra.avisos).toContainText(otra.t.game.already_tried_title);
    expect(api.de("guess")).toHaveLength(1);
  });

  test("una pestaña que vuelve a primer plano se pone al día", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a] = await erroneos("gen1", 1);
    await fallar(otra.page, { sorda: true });
    await juego.intentar(a);
    await expect(otra.filas).toHaveCount(0);
    await despertar(otra.page);
    await expect(otra.filas).toHaveCount(1);
  });
});

test.describe("intentos simultáneos", () => {
  test("dos intentos distintos se conservan los dos", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a, b] = await erroneos("gen1", 2);
    const soltar = api.retener("guess");
    await enVuelo(api, [juego, a], [otra, b]);
    soltar();
    await expect.poll(async () => ids(await juego.partida("gen1")).sort()).toEqual([a.id, b.id].sort());
    const orden = ids(await juego.partida("gen1"));
    const nombre = { [a.id]: a.name, [b.id]: b.name };
    for (const j of [juego, otra]) {
      await expect(j.filas).toHaveCount(2);
      for (const i of [0, 1]) await expect(j.filas.nth(i)).toContainText(nombre[orden[i]]);
    }
  });

  test("leer, aplicar y escribir ocurre con el candado de la partida", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const tercera = await context.newPage();
    await tercera.goto("/");
    const [previo, a, b] = await erroneos("gen1", 3);
    const soltar = await tomarCandado(tercera, "gen1");
    await juego.elegir(a);
    await expect.poll(() => enEspera(tercera, "gen1")).toBe(1);
    await otra.elegir(b);
    await expect.poll(() => enEspera(tercera, "gen1")).toBe(2);
    // Con el candado tomado nadie escribió ni mostró el intento como guardado.
    expect(await juego.partida("gen1")).toBeNull();
    await expect(juego.filas).toHaveCount(0);
    // Quien lo tiene escribe: los que esperan deben leer DESPUÉS de conseguirlo.
    const guardada = await partidaGuardada("gen1", [previo]);
    await tercera.evaluate(([k, v]) => localStorage.setItem(k, v), [clavePartida("gen1"), JSON.stringify(guardada)]);
    await soltar();
    // El orden es el de llegada al candado.
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([b.id, a.id, previo.id]);
  });

  test("el mismo Pokémon en las dos pestañas ocupa un solo intento", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a] = await erroneos("gen1", 1);
    const soltar = api.retener("guess");
    await enVuelo(api, [juego, a], [otra, a]);
    soltar();
    for (const j of [juego, otra]) { await expect(j.filas).toHaveCount(1); await expect(j.buscador).toBeEnabled(); }
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });

  test("respuestas fuera de orden: queda el orden en que se guardaron", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a, b, c] = await erroneos("gen1", 3);
    const soltar = api.retener("guess", deId(a));
    await enVuelo(api, [juego, a]);
    await otra.intentar(b);
    await otra.intentar(c);
    soltar();
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([a.id, c.id, b.id]);
    await expect(juego.filas).toHaveCount(3);
    await expect(otra.filas).toHaveCount(3);
  });
});

test.describe("otra pestaña guarda apenas se suelta el candado", () => {
  /** `juego` ya guardó `p`, pero todavía no siguió. */
  async function guardadoSinEntregar(juego, p) {
    const entregar = await retenerEntrega(juego.page, V1);
    await juego.elegir(p);
    await expect.poll(() => retenidas(juego.page)).toBe(1);
    expect(ids(await juego.partida("gen1"))).toEqual([p.id]);
    return entregar;
  }

  test("el intento más nuevo no desaparece de la pantalla", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "gen1", conEntregas);
    const [a, b] = await erroneos("gen1", 2);
    const entregar = await guardadoSinEntregar(juego, a);
    await expect(otra.filas).toHaveCount(1);
    await otra.intentar(b);
    await expect(juego.filas).toHaveCount(2);
    await entregar();
    expect(await juego.filas.count()).toBe(2);
    await expect(juego.filas.first()).toContainText(b.name);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("una victoria ajena no vuelve a verse abierta", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "gen1", conEntregas);
    const [a] = await erroneos("gen1", 1);
    const entregar = await guardadoSinEntregar(juego, a);
    await expect(otra.filas).toHaveCount(1);
    await otra.intentar(await objetivo("gen1"));
    await expect(juego.resumen()).toBeVisible();
    await entregar();
    expect(await juego.resumen().count()).toBe(1);
    expect(await juego.filas.count()).toBe(2);
    await expect(juego.buscador).toBeDisabled();
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: 1 });
  });

  test("si lo que guardó es una versión vieja, se repone el intento", async ({ juego, context }) => {
    const [a, b] = await erroneos("gen1", 2);
    await conEntregas(juego.page);
    await juego.entrar("gen1");
    const ajena = await sinApp(context);
    const entregar = await guardadoSinEntregar(juego, a);
    const vieja = JSON.stringify(await partidaGuardada("gen1", [b]));
    await ajena.evaluate(([k, v]) => localStorage.setItem(k, v), [clavePartida("gen1"), vieja]);
    await expect(juego.filas.first()).toContainText(b.name);
    await entregar();
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
    await expect(juego.filas).toHaveCount(2);
  });

  test("la estadística más nueva no retrocede en pantalla", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "infinite", conEntregas);
    const primera = await juego.leer("pokedleplus:infiniteKey");
    // Sin avisos hasta retener la victoria: si la otra pestaña la recupera antes, su aviso sumaría más esperas.
    await fallar(juego.page, { sorda: true });
    await asentar(juego.page);
    const entregar = await retenerEntrega(juego.page, "pokedleplus:stats:");
    await juego.elegir(objetivoInfinito(primera));
    await expect.poll(() => retenidas(juego.page)).toBe(1);
    await asentar(otra.page);
    expect(await juego.estadistica("infinite")).toEqual({ totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { 1: 1 }, lastPlayedDay: primera });
    await fallar(juego.page, {});
    await otra.page.getByRole("button", { name: otra.t.game.new_game }).click();
    await expect(otra.filas).toHaveCount(0);
    const segunda = await otra.leer("pokedleplus:infiniteKey");
    await otra.elegir(objetivoInfinito(segunda));
    await expect.poll(() => juego.estadistica("infinite")).toEqual({ totalGames: 2, wins: 2, currentStreak: 2, maxStreak: 2, distribution: { 1: 2 }, lastPlayedDay: segunda });
    expect((await juego.leer("pokedleplus:stats:infinite:results")).results.map((r) => r.id)).toEqual([primera, segunda]);
    await juego.vencerAvisos();
    await juego.abrirEstadisticas();
    const total = juego.page.locator("#stats-panel-summary .grid > div").first();
    await expect(total).toContainText("2");
    await entregar();
    expect(await total.textContent()).toContain("2");
  });
});

test.describe("último intento", () => {
  /** Gen I a un intento del límite, con dos intentos en vuelo. */
  async function alLimite(juego, api, context, a, b) {
    const limite = LIMITES.gen1;
    const lista = await erroneos("gen1", limite - 1);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista) });
    const otra = await dosPestanas(juego, api, context);
    await fallar(otra.page, { sorda: true });
    await fallar(juego.page, { sorda: true });
    const soltarA = api.retener("guess", deId(a));
    const soltarB = api.retener("guess", deId(b));
    await enVuelo(api, [juego, a], [otra, b]);
    return { otra, soltarA, soltarB, limite };
  }

  test("dos fallos a la vez no exceden el límite y la derrota se cuenta una vez", async ({ juego, api, context }) => {
    const [a, b] = (await erroneos("gen1", LIMITES.gen1 + 1)).slice(-2);
    const { otra, soltarA, soltarB, limite } = await alLimite(juego, api, context, a, b);
    soltarA(); soltarB();
    for (const j of [juego, otra]) { await expect(j.resumen()).toBeVisible(); await expect(j.filas).toHaveCount(limite); }
    expect(await juego.partida("gen1")).toMatchObject({ finished: true, won: false });
    expect((await juego.partida("gen1")).attempts).toHaveLength(limite);
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: 0 });
  });

  for (const primero of ["derrota", "victoria"]) {
    test(`si se guarda primero la ${primero}, el otro intento se rechaza`, async ({ juego, api, context }) => {
      const a = (await erroneos("gen1", LIMITES.gen1)).at(-1);
      const meta = await objetivo("gen1");
      const { otra, soltarA, soltarB, limite } = await alLimite(juego, api, context, a, meta);
      const gana = primero === "victoria";
      (gana ? soltarB : soltarA)();
      await expect((gana ? otra : juego).resumen()).toBeVisible();
      const final = await juego.partida("gen1");
      expect(final).toMatchObject({ finished: true, won: gana });
      (gana ? soltarA : soltarB)();
      for (const j of [juego, otra]) {
        await expect(j.resumen()).toBeVisible();
        await expect(j.filas.first()).toContainText(gana ? meta.name : a.name);
      }
      expect(await juego.partida("gen1")).toEqual(final);
      expect(final.attempts).toHaveLength(limite);
      await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: gana ? 1 : 0 });
    });
  }
});

test.describe("aislamiento", () => {
  test("variantes y fechas distintas en dos pestañas no se mezclan", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a] = await erroneos("gen1", 1);
    const [b] = await erroneos("gen1", 1, DIA_SIGUIENTE);
    const [c] = (await erroneos("gen2", 3)).slice(-1);
    const soltar = api.retener("guess", (p) => p.cuerpo.dayKey === DIA && p.cuerpo.mode === "gen1");
    await enVuelo(api, [juego, a]);
    await otra.cambiarModo();
    await otra.elegirModo("gen2");
    await otra.intentar(c);
    api.ahora = manana;
    await otra.cambiarModo();
    await otra.volverAlHome();
    await otra.abrirVariantes();
    await otra.elegirModo("gen1");
    await otra.intentar(b);
    soltar();
    await expect(juego.filas).toHaveCount(1);
    expect(ids(await juego.partida("gen1", DIA))).toEqual([a.id]);
    expect(ids(await juego.partida("gen1", DIA_SIGUIENTE))).toEqual([b.id]);
    expect(ids(await juego.partida("gen2", DIA))).toEqual([c.id]);
    await expect(otra.filas).toHaveCount(1);
  });

  test("otro contexto del navegador no comparte ni partida ni candado", async ({ juego, api, browser, baseURL }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const ajeno = await browser.newContext();
    try {
      const p = await ajeno.newPage();
      await p.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: "<p>vacío</p>" }));
      await p.goto(baseURL);
      await tomarCandado(p, "gen1");
      await juego.intentar(a);
      expect(await p.evaluate(() => localStorage.length)).toBe(0);
    } finally { await ajeno.close(); }
  });

  test("un resultado de ayer conocido tarde por otra pestaña no se vuelve a contar", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    await fallar(otra.page, { sorda: true });
    await juego.intentar(await objetivo("gen1"));
    await expect.poll(async () => (await juego.stats("gen1"))?.totalGames).toBe(1);
    api.ahora = manana;
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await expect(juego.filas).toHaveCount(0);
    await juego.intentar(await objetivo("gen1", DIA_SIGUIENTE));
    await expect.poll(async () => (await juego.stats("gen1"))?.totalGames).toBe(2);
    const contado = await juego.stats("gen1");
    await despertar(otra.page);
    await expect(otra.resumen()).toBeVisible();
    await otra.cambiarModo();
    expect(await juego.stats("gen1")).toEqual(contado);
  });

  test("Infinito en dos pestañas: cada una su partida, y se cuentan las dos", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "infinite");
    const k1 = await juego.leer("pokedleplus:infiniteKey");
    await juego.elegir(objetivoInfinito(k1));
    await juego.page.getByRole("button", { name: juego.t.game.new_game }).click();
    await expect(juego.filas).toHaveCount(0);
    const k2 = await juego.leer("pokedleplus:infiniteKey");
    expect(k2).not.toBe(k1);
    await expect(otra.resumen()).toBeVisible();
    await otra.page.getByRole("button", { name: otra.t.game.new_game }).click();
    await expect(otra.filas).toHaveCount(0);
    const k3 = await juego.leer("pokedleplus:infiniteKey");
    await Promise.all([juego.buscar(objetivoInfinito(k2)), otra.buscar(objetivoInfinito(k3))]);
    await Promise.all([juego.opcion(objetivoInfinito(k2)).click(), otra.opcion(objetivoInfinito(k3)).click()]);
    await expect.poll(async () => (await juego.stats("infinite"))?.totalGames).toBe(3);
  });
});

test.describe("pestañas que se cierran o se bloquean", () => {
  test("cerrar la pestaña que tiene el candado no bloquea a las demás", async ({ juego, context }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const otra = await context.newPage();
    await otra.goto("/");
    await tomarCandado(otra, "gen1");
    await juego.elegir(a);
    await expect.poll(() => enEspera(juego.page, "gen1")).toBe(1);
    await otra.close();
    await expect(juego.filas).toHaveCount(1);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });

  test("cerrar una pestaña que espera para guardar no deja la partida a medias", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a, b] = await erroneos("gen1", 2);
    await juego.intentar(a);
    const antes = await juego.partida("gen1");
    await expect(otra.filas).toHaveCount(1);
    const soltar = await tomarCandado(juego.page, "gen1");
    await otra.elegir(b);
    await expect.poll(() => enEspera(juego.page, "gen1")).toBe(1);
    await otra.page.close();
    await soltar();
    await expect.poll(() => enEspera(juego.page, "gen1")).toBe(0);
    expect(await juego.partida("gen1")).toEqual(antes);
    await juego.intentar(b);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("si el candado no llega, el intento queda sin guardar y se puede reintentar", async ({ juego, context }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const otra = await context.newPage();
    await otra.goto("/");
    const soltar = await tomarCandado(otra, "gen1");
    await juego.elegir(a);
    await expect.poll(() => enEspera(otra, "gen1")).toBe(1);
    await juego.page.clock.fastForward(6_000);
    await expect(avisoGuardado(juego)).toBeVisible();
    expect(await juego.partida("gen1")).toBeNull();
    await soltar();
    await juego.page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect(avisoGuardado(juego)).toBeHidden();
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });
});

test.describe("fallos de almacenamiento", () => {
  test("dos guardados superpuestos que fallan no pierden ningún intento", async ({ juego, context, page }) => {
    const [z, a, c] = await erroneos("gen1", 3);
    await conFallos(page);
    await juego.entrar("gen1");
    await juego.intentar(z);
    await fallar(page, { escritura: V1 });
    await juego.intentar(a);
    await fallar(page, {});
    const otra = await context.newPage();
    await otra.goto("/");
    const soltar = await tomarCandado(otra, "gen1");
    await juego.buscar(c);
    await despertar(page); // reintenta guardar `a`
    await expect.poll(() => enEspera(otra, "gen1")).toBe(1);
    await juego.opcion(c).click(); // vuelve a reintentar `a` y después envía `c`
    await expect.poll(() => enEspera(otra, "gen1")).toBe(3);
    await despertar(page); // y otro reintento de `a` queda detrás de `c`
    await expect.poll(() => enEspera(otra, "gen1")).toBe(4);
    await page.clock.fastForward(6_000);
    await expect.poll(() => enEspera(otra, "gen1")).toBe(0);
    await soltar();
    await expect(juego.filas).toHaveCount(3);
    await page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([c.id, a.id, z.id]);
    await expect(avisoGuardado(juego)).toBeHidden();
  });

  test("victoria sin espacio: se avisa, no se cuenta, y al reintentar queda guardada y contada", async ({ juego, page }) => {
    const [a] = await erroneos("gen1", 1);
    await conFallos(page);
    await juego.entrar("gen1");
    await juego.intentar(a);
    const antes = await juego.partida("gen1");
    await fallar(page, { escritura: V1 });
    await juego.intentar(await objetivo("gen1"));
    await expect(avisoGuardado(juego)).toBeVisible();
    await expect(juego.resumen()).toBeVisible();
    expect(await juego.partida("gen1")).toEqual(antes);
    expect(await juego.stats("gen1")).toBeNull();
    await fallar(page, {});
    await juego.page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect(avisoGuardado(juego)).toBeHidden();
    expect(await juego.partida("gen1")).toMatchObject({ finished: true, won: true });
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: 1, distribution: { 2: 1 } });
  });

  test("lo que no se pudo guardar sobrevive a cambiar de variante y se guarda al volver", async ({ juego, page }) => {
    const [a] = await erroneos("gen1", 1);
    await conFallos(page);
    await juego.entrar("gen1");
    await fallar(page, { escritura: V1 });
    await juego.intentar(a);
    await expect(avisoGuardado(juego)).toBeVisible();
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await expect(avisoGuardado(juego)).toBeHidden();
    await fallar(page, {});
    await juego.cambiarModo();
    await juego.tarjeta("gen1").click();
    await expect(juego.filas).toHaveCount(1);
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([a.id]);
    await expect(avisoGuardado(juego)).toBeHidden();
  });

  test("un intento sin guardar se agrega después de lo que guardó otra pestaña", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context);
    const [a, b, c] = await erroneos("gen1", 3);
    await fallar(juego.page, { escritura: V1, sorda: true });
    await juego.intentar(a);
    await otra.intentar(b);
    await fallar(juego.page, { sorda: true });
    await juego.elegir(c);
    await expect(juego.filas).toHaveCount(3);
    expect(ids(await juego.partida("gen1"))).toEqual([c.id, a.id, b.id]);
    await expect(avisoGuardado(juego)).toBeHidden();
  });

  test("una victoria sin guardar no reemplaza la partida que otra pestaña terminó", async ({ juego, api, context }) => {
    const limite = LIMITES.gen1;
    const lista = await erroneos("gen1", limite);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, -1)) });
    const otra = await dosPestanas(juego, api, context);
    await fallar(juego.page, { escritura: V1, sorda: true });
    await juego.elegir(await objetivo("gen1"));
    await expect(avisoGuardado(juego)).toBeVisible();
    await otra.elegir(lista.at(-1));
    await expect(otra.resumen()).toBeVisible();
    const perdida = await juego.partida("gen1");
    await fallar(juego.page, {});
    await juego.page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect(juego.filas.first()).toContainText(lista.at(-1).name);
    expect(await juego.partida("gen1")).toEqual(perdida);
    expect(await juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: 0 });
  });

  test("un error temporal al leer no se confunde con una partida vacía", async ({ juego, page }) => {
    const [a] = await erroneos("gen1", 1);
    await conFallos(page);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await juego.abrir();
    await juego.abrirVariantes();
    await fallar(page, { lectura: clavePartida("gen1") });
    await juego.tarjeta("gen1").click();
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await juego.buscar(a);
    await expect(juego.opcion(a)).toBeDisabled();
    await fallar(page, {});
    await page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect(juego.filas).toHaveCount(1);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });

  test("si no se puede leer al guardar, no se escribe encima", async ({ juego, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await conFallos(page);
    await juego.entrar("gen1");
    await juego.intentar(a);
    await fallar(page, { lectura: V1 });
    await juego.intentar(b);
    await expect(avisoGuardado(juego)).toBeVisible();
    await fallar(page, {});
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
    await page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("si la estadística no se pudo escribir, no se muestra como confirmada", async ({ juego, page }) => {
    const previa = { totalGames: 4, wins: 4, currentStreak: 4, maxStreak: 4, distribution: { 1: 4 }, lastPlayedDay: "2026-03-09" };
    await conFallos(page);
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    await fallar(page, { escritura: "pokedleplus:stats:" });
    await juego.intentar(await objetivo("gen1"));
    await juego.vencerAvisos();
    await juego.abrirEstadisticas();
    await expect(page.locator("#stats-panel-summary .grid > div").first()).toContainText("4");
    expect(await juego.stats("gen1")).toEqual(previa);
    // La partida sí se guardó: al recargar se recupera el conteo.
    await page.reload();
    await juego.reanudar("gen1");
    await expect.poll(async () => (await juego.stats("gen1")).totalGames).toBe(5);
  });

  test("con el almacenamiento deshabilitado se puede jugar y se avisa que no se guarda", async ({ juego, page, api }) => {
    const [a, b] = await erroneos("gen1", 2);
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("bloqueado", "SecurityError"); } });
    });
    await juego.abrir();
    await juego.abrirVariantes();
    await juego.tarjeta("gen1").click();
    await expect(juego.buscador).toBeEnabled();
    for (const [i, p] of [a, b].entries()) {
      await juego.elegir(p);
      await expect(juego.filas).toHaveCount(i + 1);
      await expect(avisoGuardado(juego)).toBeVisible();
    }
    expect(api.de("guess")).toHaveLength(2);
  });
});

test.describe("reparación de una escritura obsoleta", () => {
  test("si algo pisa la partida con una versión vieja, la pestaña abierta la repone", async ({ juego, context }) => {
    const [a, b, c] = await erroneos("gen1", 3);
    await juego.entrar("gen1");
    await juego.intentar(a);
    await juego.intentar(b);
    const ajena = await sinApp(context);
    // Como una pestaña con la versión anterior de la app: conocía solo `a` y agrega `c`.
    const vieja = JSON.stringify(await partidaGuardada("gen1", [a, c]));
    await ajena.evaluate(([k, v]) => localStorage.setItem(k, v), [clavePartida("gen1"), vieja]);
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([c.id, b.id, a.id]);
    await expect(juego.filas).toHaveCount(3);
  });

  test("una partida terminada no vuelve a quedar abierta", async ({ juego, context }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    await juego.intentar(await objetivo("gen1"));
    const ganada = await juego.partida("gen1");
    await expect.poll(async () => (await juego.stats("gen1"))?.totalGames).toBe(1);
    const ajena = await sinApp(context);
    await ajena.evaluate(([k, v]) => localStorage.setItem(k, v), [clavePartida("gen1"), JSON.stringify(await partidaGuardada("gen1", [a]))]);
    await expect.poll(() => juego.partida("gen1")).toEqual(ganada);
    await expect(juego.resumen()).toBeVisible();
    expect((await juego.stats("gen1")).totalGames).toBe(1);
  });
});

test.describe("la partida termina al reponer lo pisado", () => {
  /** `juego` guardó `a` y queda a un intento del límite; otra escritura lo reemplaza por `b`: entre los dos la terminan. */
  async function aPuntoDeTerminar(juego, context) {
    const lista = await erroneos("gen1", LIMITES.gen1);
    const [previos, a, b] = [lista.slice(0, -2), lista.at(-2), lista.at(-1)];
    await conFallos(juego.page);
    await conEntregas(juego.page);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", previos) });
    await juego.entrar("gen1");
    const ajena = await sinApp(context);
    const escribir = (k, v) => ajena.evaluate(([clave, valor]) => localStorage.setItem(clave, valor), [k, JSON.stringify(v)]);
    const pisada = await partidaGuardada("gen1", [...previos, b]);
    return { a, escribir, pisar: () => escribir(clavePartida("gen1"), pisada) };
  }
  const derrota = { totalGames: 1, wins: 0, lastPlayedDay: DIA };

  test("la derrota se guarda y se cuenta una vez", async ({ juego, context }) => {
    const { a, pisar } = await aPuntoDeTerminar(juego, context);
    await juego.intentar(a);
    await pisar();
    await expect(juego.resumen()).toBeVisible();
    await expect.poll(() => juego.partida("gen1")).toMatchObject({ finished: true, won: false });
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject(derrota);
    await despertar(juego.page);
    await asentar(juego.page);
    expect(await juego.estadistica("gen1")).toMatchObject(derrota);
  });

  test("también si pasa apenas se suelta el candado del propio intento", async ({ juego, context }) => {
    const { a, pisar } = await aPuntoDeTerminar(juego, context);
    const entregar = await retenerEntrega(juego.page, V1);
    await juego.elegir(a);
    await expect.poll(() => retenidas(juego.page)).toBe(1);
    await pisar();
    await entregar();
    await expect(juego.resumen()).toBeVisible();
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject(derrota);
  });

  test("si no se puede guardar se avisa y no se cuenta; al reintentar, se cuenta", async ({ juego, context }) => {
    const { a, pisar } = await aPuntoDeTerminar(juego, context);
    await juego.intentar(a);
    await fallar(juego.page, { escritura: V1 });
    await pisar();
    await expect(juego.resumen()).toBeVisible();
    await expect(avisoGuardado(juego)).toBeVisible();
    expect(await juego.stats("gen1")).toBeNull();
    expect(await juego.partida("gen1")).toMatchObject({ finished: false });
    await fallar(juego.page, {});
    await juego.page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect(avisoGuardado(juego)).toBeHidden();
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject(derrota);
  });

  test("reponer una partida que ya se contó no la cuenta de nuevo, aunque después se haya contado otro día", async ({ juego, context }) => {
    const { a, pisar, escribir } = await aPuntoDeTerminar(juego, context);
    await juego.intentar(a);
    await pisar();
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject(derrota);
    // Con otro último día contado, la deduplicación por día no protege.
    const posterior = { ...(await juego.stats("gen1")), totalGames: 2, lastPlayedDay: DIA_SIGUIENTE };
    await escribir(claveStats("gen1"), posterior);
    const terminada = await juego.partida("gen1");
    await pisar();
    await expect.poll(() => juego.partida("gen1")).toEqual(terminada);
    await asentar(juego.page);
    expect(await juego.stats("gen1")).toEqual(posterior);
  });
});

test.describe("dos finales incompatibles por un escritor sin coordinar", () => {
  for (const [primero, segundo] of [["victoria", "derrota"], ["derrota", "victoria"]]) {
    test(`${segundo} sobre ${primero}: todas las pestañas muestran lo guardado, y la estadística lo sigue sin volver a contar`, async ({ juego, api, context }) => {
      const lista = await erroneos("gen1", LIMITES.gen1);
      const meta = await objetivo("gen1");
      const previos = lista.slice(0, -1);
      const final = { victoria: meta, derrota: lista.at(-1) };
      await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", previos) });
      const otra = await dosPestanas(juego, api, context);
      await juego.intentar(final[primero]);
      await expect(otra.resumen()).toBeVisible();
      await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: primero === "victoria" ? 1 : 0 });
      const ajena = await sinApp(context);
      const pisada = { ...(await partidaGuardada("gen1", [...previos, final[segundo]])), finished: true, won: segundo === "victoria" };
      await ajena.evaluate(([k, v]) => localStorage.setItem(k, v), [clavePartida("gen1"), JSON.stringify(pisada)]);
      for (const j of [juego, otra]) { await expect(j.filas.first()).toContainText(final[segundo].name); await asentar(j.page); }
      expect(await juego.partida("gen1")).toEqual(pisada);
      // Hasta la Fase 1B quedaba el que se contó primero, distinto de la partida guardada.
      const gana = segundo === "victoria";
      await expect.poll(() => juego.estadistica("gen1")).toEqual({
        totalGames: 1, wins: gana ? 1 : 0, currentStreak: gana ? 1 : 0, maxStreak: gana ? 1 : 0,
        distribution: gana ? { [LIMITES.gen1]: 1 } : {}, lastPlayedDay: DIA,
      });
    });
  }
});

test.describe("clave eliminada con la partida abierta", () => {
  const borrar = async (context, clave) => {
    const ajena = await sinApp(context);
    await ajena.evaluate((k) => localStorage.removeItem(k), clave);
  };

  test("no se restaura sola; seguir jugando guarda todo lo que está en pantalla", async ({ juego, context }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.entrar("gen1");
    await juego.intentar(a);
    await borrar(context, clavePartida("gen1"));
    await despertar(juego.page);
    await asentar(juego.page);
    expect(await juego.partida("gen1")).toBeNull();
    await expect(juego.filas).toHaveCount(1);
    await juego.intentar(b);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("Silueta: tampoco, aunque haya un intento sin guardar", async ({ juego, context, page }) => {
    const [a] = await erroneos("classic", 1);
    await conFallos(page);
    await juego.abrirSilueta();
    await expect.poll(async () => Boolean((await juego.partida("silhouette"))?.target)).toBe(true);
    await fallar(page, { escritura: V1 });
    await juego.intentarSilueta(a);
    await expect(avisoGuardado(juego)).toBeVisible();
    await fallar(page, {});
    await borrar(context, clavePartida("silhouette"));
    await despertar(page);
    await asentar(page);
    expect(await juego.partida("silhouette")).toBeNull();
    await expect(juego.intentosSilueta()).toHaveCount(1);
    await expect(avisoGuardado(juego)).toBeVisible();
  });
});

test.describe("sin Web Locks", () => {
  test("una pestaña desactualizada tampoco pisa la victoria de otra", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "gen1", sinCandados);
    const [fallo] = await erroneos("gen1", 1);
    await fallar(otra.page, { sorda: true });
    const soltar = api.retener("guess", deId(fallo));
    await enVuelo(api, [otra, fallo]);
    await juego.intentar(await objetivo("gen1"));
    const ganada = await juego.partida("gen1");
    soltar();
    await expect(otra.resumen()).toBeVisible();
    expect(await juego.partida("gen1")).toEqual(ganada);
  });

  test("dos intentos simultáneos terminan los dos guardados", async ({ juego, api, context }) => {
    const otra = await dosPestanas(juego, api, context, "gen1", sinCandados);
    const [a, b] = await erroneos("gen1", 2);
    const soltar = api.retener("guess");
    await enVuelo(api, [juego, a], [otra, b]);
    soltar();
    await expect.poll(async () => ids(await juego.partida("gen1")).sort()).toEqual([a.id, b.id].sort());
    for (const j of [juego, otra]) await expect(j.filas).toHaveCount(2);
  });
});

test.describe("Silueta", () => {
  async function dosSiluetas(juego, api, context, preparar = async () => {}) {
    const page = await context.newPage();
    const otra = new Juego(page, api);
    for (const p of [juego.page, page]) { await conFallos(p); await preparar(p); }
    await juego.abrirSilueta();
    await otra.abrirSilueta();
    return otra;
  }
  test("dos intentos simultáneos se conservan y avanzan dos etapas", async ({ juego, api, context }) => {
    const otra = await dosSiluetas(juego, api, context);
    const [a, b] = await erroneos("classic", 2);
    await juego.elegirEnSilueta(a);
    await otra.elegirEnSilueta(b);
    const soltar = api.retener("guess");
    await juego.probarSilueta();
    await otra.probarSilueta();
    await expect.poll(() => api.de("guess").length).toBe(2);
    soltar();
    await expect.poll(async () => ids(await juego.partida("silhouette")).sort()).toEqual([a.id, b.id].sort());
    for (const j of [juego, otra]) {
      await expect(j.intentosSilueta()).toHaveCount(2);
      await expect(j.page.getByText(`${j.t.silhouette.stage_label} 3/5`)).toBeVisible();
    }
  });

  test("lo que guarda otra pestaña apenas se suelta el candado no desaparece de la pantalla", async ({ juego, api, context }) => {
    const otra = await dosSiluetas(juego, api, context, conEntregas);
    const [a, b] = await erroneos("classic", 2);
    await juego.elegirEnSilueta(a);
    const entregar = await retenerEntrega(juego.page, V1);
    await juego.probarSilueta();
    await expect.poll(() => retenidas(juego.page)).toBe(1);
    await expect(otra.intentosSilueta()).toHaveCount(1);
    await otra.intentarSilueta(b);
    await expect(juego.intentosSilueta()).toHaveCount(2);
    await entregar();
    expect(await juego.intentosSilueta().count()).toBe(2);
    await expect(juego.page.getByText(`${juego.t.silhouette.stage_label} 3/5`)).toBeVisible();
    expect(ids(await juego.partida("silhouette"))).toEqual([a.id, b.id]);
  });

  test("dos guardados superpuestos que fallan no pierden ningún intento", async ({ juego, context, page }) => {
    const [a, c] = await erroneos("classic", 2);
    await conFallos(page);
    await juego.abrirSilueta();
    await expect.poll(async () => Boolean((await juego.partida("silhouette"))?.target)).toBe(true);
    await fallar(page, { escritura: V1 });
    await juego.intentarSilueta(a);
    await fallar(page, {});
    const otra = await context.newPage();
    await otra.goto("/");
    const soltar = await tomarCandado(otra, "silhouette");
    await juego.elegirEnSilueta(c);
    await juego.probarSilueta(); // reintenta `a` y después envía `c`
    await expect.poll(() => enEspera(otra, "silhouette")).toBe(2);
    await despertar(page); // otro reintento de `a` queda detrás de `c`
    await expect.poll(() => enEspera(otra, "silhouette")).toBe(3);
    await page.clock.fastForward(6_000);
    await expect.poll(() => enEspera(otra, "silhouette")).toBe(0);
    await soltar();
    await expect(juego.intentosSilueta()).toHaveCount(2);
    await page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect.poll(async () => ids(await juego.partida("silhouette"))).toEqual([a.id, c.id]);
    await expect(avisoGuardado(juego)).toBeHidden();
  });

  test("si lo que se guardó encima es una versión vieja, se repone el intento", async ({ juego, context }) => {
    const [a, b] = await erroneos("classic", 2);
    await conEntregas(juego.page);
    await juego.abrirSilueta();
    await expect.poll(async () => Boolean((await juego.partida("silhouette"))?.target)).toBe(true);
    const ajena = await sinApp(context);
    const vacia = await juego.partida("silhouette");
    await juego.elegirEnSilueta(a);
    const entregar = await retenerEntrega(juego.page, V1);
    await juego.probarSilueta();
    await expect.poll(() => retenidas(juego.page)).toBe(1);
    const vieja = JSON.stringify({ ...vacia, attempts: [{ id: b.id, name: b.name, isCorrect: false, sprite: "" }], stage: 2 });
    await ajena.evaluate(([k, v]) => localStorage.setItem(k, v), [clavePartida("silhouette"), vieja]);
    await expect(juego.intentosSilueta().first()).toContainText(b.name);
    await entregar();
    await expect.poll(async () => ids(await juego.partida("silhouette"))).toEqual([a.id, b.id]);
    await expect(juego.intentosSilueta()).toHaveCount(2);
  });

  test("una pestaña desactualizada no reabre una Silueta ganada", async ({ juego, api, context, page }) => {
    const otra = await dosSiluetas(juego, api, context);
    const [a] = await erroneos("classic", 1);
    await fallar(otra.page, { sorda: true });
    await otra.elegirEnSilueta(a);
    const soltar = api.retener("guess", deId(a));
    await otra.probarSilueta();
    await juego.intentarSilueta(await objetivo("classic"));
    await expect(page.getByText(juego.t.silhouette.result_won)).toBeVisible();
    const ganada = await juego.partida("silhouette");
    soltar();
    await expect(otra.page.getByText(otra.t.silhouette.result_won)).toBeVisible();
    expect(await juego.partida("silhouette")).toEqual(ganada);
  });

  test("sin espacio: se avisa y el reintento guarda", async ({ juego, page }) => {
    const [a] = await erroneos("classic", 1);
    await conFallos(page);
    await juego.abrirSilueta();
    await expect.poll(async () => Boolean((await juego.partida("silhouette"))?.target)).toBe(true);
    await fallar(page, { escritura: V1 });
    await juego.intentarSilueta(a);
    await expect(avisoGuardado(juego)).toBeVisible();
    expect(ids(await juego.partida("silhouette"))).toEqual([]);
    await fallar(page, {});
    await page.getByRole("button", { name: juego.t.game.retry }).click();
    await expect(avisoGuardado(juego)).toBeHidden();
    expect(ids(await juego.partida("silhouette"))).toEqual([a.id]);
  });
});

test.describe("salir de Silueta con un intento sin guardar", () => {
  const reintentar = (juego) => juego.page.getByRole("button", { name: juego.t.game.retry }).click();
  async function siluetaGuardada(juego) {
    await conFallos(juego.page);
    await juego.abrirSilueta();
    await expect.poll(async () => Boolean((await juego.partida("silhouette"))?.target)).toBe(true);
  }

  test("al volver sigue en pantalla con su aviso, y se recupera", async ({ juego, page }) => {
    const [a] = await erroneos("classic", 1);
    await siluetaGuardada(juego);
    await fallar(page, { escritura: V1 });
    await juego.intentarSilueta(a);
    await expect(avisoGuardado(juego)).toBeVisible();
    await juego.salirDeSilueta();
    await juego.entrarSilueta();
    await expect(juego.intentosSilueta()).toHaveCount(1);
    await expect(avisoGuardado(juego)).toBeVisible();
    expect(ids(await juego.partida("silhouette"))).toEqual([]);
    await fallar(page, {});
    await reintentar(juego);
    await expect(avisoGuardado(juego)).toBeHidden();
    expect(ids(await juego.partida("silhouette"))).toEqual([a.id]);
  });

  test("si la escritura vuelve mientras se está en el Home, se guarda solo al volver", async ({ juego, page }) => {
    const [a] = await erroneos("classic", 1);
    await siluetaGuardada(juego);
    await fallar(page, { escritura: V1 });
    await juego.intentarSilueta(a);
    await juego.salirDeSilueta();
    await fallar(page, {});
    await juego.entrarSilueta();
    await expect(juego.intentosSilueta()).toHaveCount(1);
    await expect.poll(async () => ids(await juego.partida("silhouette"))).toEqual([a.id]);
    await expect(avisoGuardado(juego)).toBeHidden();
  });

  test("respuesta que llega en el Home y no se puede guardar: aparece al volver", async ({ juego, api, page }) => {
    const [a] = await erroneos("classic", 1);
    await siluetaGuardada(juego);
    await juego.elegirEnSilueta(a);
    const soltar = api.retener("guess");
    await juego.probarSilueta();
    await expect.poll(() => api.de("guess").length).toBe(1);
    await juego.salirDeSilueta();
    await fallar(page, { escritura: V1 });
    const llega = page.waitForResponse(/\/api\/guess/);
    soltar();
    await (await llega).finished();
    await asentar(page);
    await juego.entrarSilueta();
    await expect(juego.intentosSilueta()).toHaveCount(1);
    await expect(avisoGuardado(juego)).toBeVisible();
    await fallar(page, {});
    await reintentar(juego);
    await expect.poll(async () => ids(await juego.partida("silhouette"))).toEqual([a.id]);
  });

  for (const falla of [true, false]) {
    test(`respuesta que llega después de haber vuelto${falla ? ", con el almacenamiento fallando desde el principio" : ""}`, async ({ juego, api, page }) => {
      const [a] = await erroneos("classic", 1);
      await conFallos(page);
      if (falla) await page.addInitScript((p) => { window.__fallos = { escritura: p }; }, V1);
      await juego.abrirSilueta();
      await juego.elegirEnSilueta(a);
      const soltar = api.retener("guess");
      await juego.probarSilueta();
      await expect.poll(() => api.de("guess").length).toBe(1);
      await juego.salirDeSilueta();
      await juego.entrarSilueta();
      await expect(juego.intentosSilueta()).toHaveCount(0);
      soltar();
      await expect(juego.intentosSilueta()).toHaveCount(1);
      await expect(avisoGuardado(juego)).toBeVisible({ visible: falla });
      if (falla) { await fallar(page, {}); await reintentar(juego); }
      await expect.poll(async () => ids(await juego.partida("silhouette"))).toEqual([a.id]);
    });
  }

  test("lo pendiente no pasa al día siguiente, y cerrar la pestaña lo pierde", async ({ juego, api, page }) => {
    const [a] = await erroneos("classic", 1);
    await siluetaGuardada(juego);
    await fallar(page, { escritura: V1 });
    await juego.intentarSilueta(a);
    await juego.salirDeSilueta();
    await fallar(page, {});
    api.ahora = manana;
    await juego.entrarSilueta();
    await expect.poll(async () => Boolean((await juego.partida("silhouette", DIA_SIGUIENTE))?.target)).toBe(true);
    await expect(juego.intentosSilueta()).toHaveCount(0);
    await expect(avisoGuardado(juego)).toBeHidden();
    api.ahora = AHORA;
    await page.reload(); // como cerrarla: se va la memoria de la pestaña
    await juego.entrarSilueta();
    await expect(juego.intentosSilueta()).toHaveCount(0);
    expect(ids(await juego.partida("silhouette"))).toEqual([]);
  });
});

test("las claves anteriores no aparecen como progreso de ninguna variante", async ({ juego, page }) => {
  const ganada = { dayKey: DIA, attempts: [{ id: 1 }], finished: true, won: true };
  await juego.sembrar({ [`pokedleplus:v1:${DIA}`]: ganada, pokedle_state_v1: ganada });
  await juego.abrir();
  await juego.abrirVariantes();
  for (const modo of ["classic", "gen1", "gen9"]) await expect(juego.tarjeta(modo)).toContainText(juego.t.home.status_pending);
  await juego.elegirModo("gen1");
  await expect(page.locator("header")).toContainText(/0\s*\/\s*10/);
  expect(await juego.leer(`pokedleplus:v1:${DIA}`)).toEqual(ganada);
  expect(await juego.leer("pokedle_state_v1")).toEqual(ganada);
});
