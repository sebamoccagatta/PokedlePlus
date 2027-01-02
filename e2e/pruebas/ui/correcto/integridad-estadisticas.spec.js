// Fase 1C: la estadística que se ve y se guarda corresponde a las partidas terminadas, pase lo que pase en el medio.
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { Juego, clavePartida, claveStats } from "../../../apoyo/juego.js";
import { DIA, DIA_SIGUIENTE, LIMITES } from "../../../apoyo/entorno.js";
import { asentar, conFallos, despertar, estadoCandado, fallar, pausarAlEscribir, sinApp, tomarCandadoDe } from "../../../apoyo/almacen.js";

const AYER = "2026-03-09";
const manana = "2026-03-11T15:00:00.000Z";
const STATS = "pokedleplus:stats:";
const previa = { totalGames: 5, wins: 5, currentStreak: 5, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: AYER };
const conVictoria = { totalGames: 6, wins: 6, currentStreak: 6, maxStreak: 6, distribution: { 1: 1, 3: 5 }, lastPlayedDay: DIA };
const ganada = async (modo, dia = DIA) => ({ ...(await partidaGuardada(modo, [await objetivo(modo, dia)], dia)), finished: true, won: true });
const total = (j) => j.page.locator("#stats-panel-summary .grid > div").first();
const nueva = async (context, api) => new Juego(await context.newPage(), api);
const escribir = (page, k, v) => page.evaluate(([a, b]) => localStorage.setItem(a, b), [k, JSON.stringify(v)]);

test.describe("B10 · al terminar se actualiza todo lo que muestra la racha", () => {
  test("encabezado, resumen, estadísticas y texto compartido", async ({ juego, page }) => {
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    expect(await juego.rachaEncabezado()).toBe(5);
    await juego.intentar(await objetivo("gen1"));
    await expect.poll(() => juego.rachaEncabezado()).toBe(6);
    await expect(page.getByText("6 🔥", { exact: true })).toBeVisible();
    await juego.vencerAvisos();
    await juego.abrirEstadisticas();
    await expect(total(juego)).toContainText("6");
    await page.locator("#stats-panel-summary").locator("xpath=../..").getByRole("button", { name: juego.t.game.share }).click();
    await expect.poll(() => juego.copiado()).toContain(`${juego.t.game.share_meta.global_streak}: 6 🔥`);
  });
  test("una derrota también", async ({ juego }) => {
    const lista = await erroneos("gen1", LIMITES.gen1);
    await juego.sembrar({ [claveStats("gen1")]: previa, [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, -1)) });
    await juego.entrar("gen1");
    await juego.intentar(lista.at(-1));
    await expect.poll(() => juego.rachaEncabezado()).toBe(0);
  });
  test("lo que termina otra pestaña, con el modal abierto", async ({ juego, api, context }) => {
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    await juego.abrirEstadisticas();
    await expect(total(juego)).toContainText("5");
    const otra = await nueva(context, api);
    await otra.entrar("gen1");
    await otra.intentar(await objetivo("gen1"));
    await expect(total(juego)).toContainText("6");
    await expect.poll(() => juego.rachaEncabezado()).toBe(6);
  });
});

test.describe("N6 · orden cronológico", () => {
  /** La partida de ayer responde con la de hoy ya ganada. */
  async function ayerDespuesDeHoy(juego, api, page, ganaAyer) {
    const lista = await erroneos("gen1", LIMITES.gen1);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, -1)), [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    const soltar = api.retener("guess", (p) => p.cuerpo.dayKey === DIA);
    await juego.elegir(ganaAyer ? await objetivo("gen1") : lista.at(-1));
    await expect.poll(() => api.de("guess").length).toBe(1);
    await juego.cambiarModo();
    api.ahora = manana;
    await juego.tarjeta("gen1").click();
    await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
    await juego.intentar(await objetivo("gen1", DIA_SIGUIENTE));
    await expect.poll(async () => (await juego.stats("gen1")).lastPlayedDay).toBe(DIA_SIGUIENTE);
    soltar();
    await expect.poll(async () => (await juego.stats("gen1")).totalGames).toBe(7);
  }
  test("la derrota de ayer que llega después de ganar hoy corta la racha", async ({ juego, api, page }) => {
    await ayerDespuesDeHoy(juego, api, page, false);
    expect(await juego.estadistica("gen1")).toEqual({ totalGames: 7, wins: 6, currentStreak: 1, maxStreak: 5, distribution: { 1: 1, 3: 5 }, lastPlayedDay: DIA_SIGUIENTE });
    await expect.poll(() => juego.rachaEncabezado()).toBe(1);
  });
  test("la victoria de ayer que llega después de ganar hoy la alarga", async ({ juego, api, page }) => {
    await ayerDespuesDeHoy(juego, api, page, true);
    expect(await juego.estadistica("gen1")).toMatchObject({ wins: 7, currentStreak: 7, maxStreak: 7, lastPlayedDay: DIA_SIGUIENTE });
    await expect.poll(() => juego.rachaEncabezado()).toBe(7);
  });
});

test.describe("la partida se guardó y la estadística no", () => {
  /** Gana con la escritura de estadísticas fallando: lo mismo que queda si el navegador se cierra en el medio. */
  async function interrumpida(juego, page) {
    await conFallos(page);
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    await fallar(page, { escritura: STATS });
    await juego.intentar(await objetivo("gen1"));
    await asentar(page);
    expect(await juego.partida("gen1")).toMatchObject({ finished: true, won: true });
    expect(await juego.stats("gen1")).toEqual(previa);
  }
  test("al abrir la app se cuenta una vez, sin volver a entrar a la variante", async ({ juego, page }) => {
    await interrumpida(juego, page);
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await juego.abrirVariantes();
      await expect.poll(() => juego.estadistica("gen1")).toEqual(conVictoria);
    }
  });
  test("aunque se vuelva otro día y se haya jugado antes", async ({ juego, api, page }) => {
    await interrumpida(juego, page);
    api.ahora = manana;
    await juego.entrar("gen1");
    await juego.intentar(await objetivo("gen1", DIA_SIGUIENTE));
    await expect.poll(() => juego.estadistica("gen1")).toEqual({
      totalGames: 7, wins: 7, currentStreak: 7, maxStreak: 7, distribution: { 1: 2, 3: 5 }, lastPlayedDay: DIA_SIGUIENTE,
    });
  });
  test("la primera partida de todas también se recupera otro día", async ({ juego, api, page }) => {
    await conFallos(page);
    await juego.entrar("gen1");
    await fallar(page, { escritura: STATS });
    await juego.intentar(await objetivo("gen1"));
    await asentar(page);
    expect(await juego.stats("gen1")).toBeNull();
    api.ahora = manana;
    await juego.abrir();
    await expect.poll(() => juego.estadistica("gen1")).toMatchObject({ totalGames: 1, wins: 1, lastPlayedDay: DIA });
  });
  test("la recupera otra pestaña que ya estaba abierta", async ({ juego, page, api, context }) => {
    await conFallos(page);
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    const otra = await nueva(context, api);
    await otra.entrar("gen2");
    await fallar(page, { escritura: STATS });
    await juego.intentar(await objetivo("gen1"));
    await expect.poll(() => juego.estadistica("gen1")).toEqual(conVictoria);
    await expect.poll(() => otra.rachaEncabezado()).toBe(6);
  });
  test("se reintenta al volver a primer plano", async ({ juego, page }) => {
    await interrumpida(juego, page);
    await fallar(page, {});
    await despertar(page);
    await expect.poll(() => juego.estadistica("gen1")).toEqual(conVictoria);
    await expect.poll(() => juego.rachaEncabezado()).toBe(6);
  });
  test("Infinito: también, sin tocar Clásico", async ({ juego, page }) => {
    await conFallos(page);
    await juego.sembrar({ [claveStats("classic")]: previa });
    await juego.entrar("infinite");
    await fallar(page, { escritura: STATS });
    await juego.elegir(objetivoInfinito(await juego.leer("pokedleplus:infiniteKey")));
    await expect(juego.resumen()).toBeVisible();
    await asentar(page);
    await juego.abrir();
    await expect.poll(() => juego.estadistica("infinite")).toMatchObject({ totalGames: 1, wins: 1, currentStreak: 1 });
    expect(await juego.stats("classic")).toEqual(previa);
  });
});

test.describe("historia anterior al registro", () => {
  test("abrir la app no la modifica ni recuenta las partidas viejas; dos pestañas a la vez tampoco", async ({ juego, api, context }) => {
    const viejas = {};
    for (const d of ["2026-03-05", "2026-03-07", AYER]) viejas[clavePartida("gen1", d)] = await ganada("gen1", d);
    await juego.sembrar({ ...viejas, [claveStats("gen1")]: previa, [clavePartida("gen2", "2026-01-10")]: await ganada("gen2", "2026-01-10") });
    await juego.abrir();
    const otra = await nueva(context, api);
    await Promise.all([juego.page.reload(), otra.page.goto("/")]);
    for (const j of [juego, otra]) { await j.abrirVariantes(); await asentar(j.page); }
    expect(await juego.stats("gen1")).toEqual(previa);
    expect(await juego.stats("gen2")).toBeNull();
    for (const [k, v] of Object.entries(viejas)) expect(await juego.leer(k)).toEqual(v);
    await otra.elegirModo("gen1");
    await otra.intentar(await objetivo("gen1"));
    await expect.poll(() => juego.estadistica("gen1")).toEqual(conVictoria);
  });
  test("una interrupción durante la transición se completa en la próxima apertura", async ({ juego, page }) => {
    await conFallos(page);
    await juego.sembrar({ [claveStats("gen1")]: previa, [clavePartida("gen1", AYER)]: await ganada("gen1", AYER) });
    await page.addInitScript((p) => { if (!sessionStorage.getItem("__una")) { sessionStorage.setItem("__una", "1"); window.__fallos = { escritura: p }; } }, STATS);
    await juego.entrar("gen1");
    expect(await juego.rachaEncabezado()).toBe(5);
    expect(await juego.stats("gen1")).toEqual(previa);
    await page.reload();
    await juego.reanudar("gen1");
    await juego.intentar(await objetivo("gen1"));
    await expect.poll(() => juego.estadistica("gen1")).toEqual(conVictoria);
  });
});

test("una pestaña con la versión anterior termina una partida: se cuenta una vez y nada se pierde", async ({ juego, context, page }) => {
  await juego.sembrar({ [claveStats("gen1")]: previa });
  await juego.entrar("gen2");
  await juego.intentar(await objetivo("gen2"));
  await expect.poll(() => juego.estadistica("gen2")).toMatchObject({ totalGames: 1 });
  const vieja = await sinApp(context);
  await escribir(vieja, clavePartida("gen1"), await ganada("gen1"));
  await escribir(vieja, claveStats("gen1"), conVictoria);
  await expect.poll(() => juego.rachaEncabezado()).toBe(6);
  await page.reload();
  await juego.reanudar("gen1");
  await expect(juego.resumen()).toBeVisible();
  await asentar(page);
  expect(await juego.estadistica("gen1")).toEqual(conVictoria);
});

for (const modo of ["gen1", "infinite"]) {
  test(`${modo}: dos partidas terminadas por la versión anterior se cuentan una vez cada una al abrir`, async ({ juego, page }) => {
    const ids = modo === "gen1" ? ["2026-03-08", AYER, DIA] : ["inf-a", "inf-b", "inf-c"];
    // Infinito no se compara en el servidor: se reutiliza una partida real con su clave.
    const guardada = async (id) => (modo === "gen1" ? ganada(modo, id) : { ...(await ganada("classic")), dayKey: id });
    const base = { ...previa, lastPlayedDay: modo === "gen1" ? "2026-03-07" : "inf-0" };
    const final = { totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8, distribution: { 1: 3, 3: 5 }, lastPlayedDay: ids[2] };
    const registro = `${claveStats(modo)}:results`;
    await juego.sembrar({
      [registro]: { base, before: [], results: [{ id: ids[0], won: true, attempts: 1 }] },
      [claveStats(modo)]: final,
      ...Object.fromEntries(await Promise.all(ids.map(async (id) => [clavePartida(modo, id), await guardada(id)]))),
    });
    for (let i = 0; i < 2; i++) {
      await juego.abrir();
      await expect.poll(async () => (await juego.leer(registro)).results.map((r) => r.id)).toEqual(ids);
      await asentar(page);
      expect(await juego.estadistica(modo)).toEqual(final);
    }
    if (modo !== "gen1") return;
    // La racha del encabezado es la de las variantes diarias, y solo se ve dentro de una.
    await juego.entrar(modo);
    await expect.poll(() => juego.rachaEncabezado()).toBe(8);
    expect(await juego.estadistica(modo)).toEqual(final);
  });
}

test("sin registro ni estadística, una partida terminada se recupera al abrir", async ({ juego }) => {
  await juego.sembrar({ [clavePartida("gen1", AYER)]: await ganada("gen1", AYER) });
  await juego.abrir();
  await expect.poll(() => juego.estadistica("gen1")).toEqual({
    totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { 1: 1 }, lastPlayedDay: AYER,
  });
});

test.describe("dos pestañas contabilizan a la vez", () => {
  // Ninguna recibe avisos: la recuperación repondría lo perdido y taparía el defecto.
  const registro = (modo) => `${claveStats(modo)}:results`;
  const registrados = async (j, modo) => ((await j.leer(registro(modo)))?.results ?? []).map((r) => r.id);
  async function sordas(...js) {
    for (const j of js) { await fallar(j.page, { sorda: true }); await asentar(j.page); }
  }
  /** `a` leyó todo y está por escribir; en ese momento `b` contabiliza `id`. Termina cuando las dos ven lo mismo. */
  async function intercalar(modo, a, jugarA, b, jugarB, id) {
    const clave = claveStats(modo);
    const { detenida, soltar } = await pausarAlEscribir(a.page, registro(modo));
    const jugadaA = jugarA();
    await detenida;
    await jugarB();
    // `b` ya escribió, o espera a que `a` termine: no queda otra cosa que pueda pasar antes de soltarla.
    await expect.poll(async () => (await estadoCandado(b.page, clave)).pending > 0 || (await registrados(b, modo)).includes(id)).toBe(true);
    soltar();
    await jugadaA;
    await expect.poll(() => estadoCandado(b.page, clave)).toEqual({ held: 0, pending: 0 });
    for (const j of [a, b]) await asentar(j.page);
    await expect.poll(async () => JSON.stringify(await a.leer(registro(modo))) === JSON.stringify(await b.leer(registro(modo)))).toBe(true);
  }

  test("dos días de la misma variante: quedan los dos", async ({ juego, api, context }) => {
    await conFallos(juego.page);
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    api.ahora = manana;
    const otra = await nueva(context, api);
    await conFallos(otra.page);
    await otra.entrar("gen1");
    const [fallo] = await erroneos("gen1", 1, DIA_SIGUIENTE);
    await otra.intentar(fallo);
    await sordas(juego, otra);
    const [hoy, siguiente] = [await objetivo("gen1"), await objetivo("gen1", DIA_SIGUIENTE)];
    await intercalar("gen1", juego, () => juego.elegir(hoy), otra, () => otra.elegir(siguiente), DIA_SIGUIENTE);
    expect(await juego.estadistica("gen1")).toEqual({
      totalGames: 7, wins: 7, currentStreak: 7, maxStreak: 7, distribution: { 1: 1, 2: 1, 3: 5 }, lastPlayedDay: DIA_SIGUIENTE,
    });
    expect(await registrados(juego, "gen1")).toEqual([DIA, DIA_SIGUIENTE]);
  });
  test("dos partidas de Infinito: quedan las dos", async ({ juego, api, context }) => {
    await conFallos(juego.page);
    await juego.entrar("infinite");
    const primera = await juego.leer("pokedleplus:infiniteKey");
    await juego.page.evaluate(() => localStorage.setItem("pokedleplus:infiniteKey", "inf-otra"));
    const otra = await nueva(context, api);
    await conFallos(otra.page);
    await otra.entrar("infinite");
    await sordas(juego, otra);
    await intercalar("infinite", juego, () => juego.elegir(objetivoInfinito(primera)), otra, () => otra.elegir(objetivoInfinito("inf-otra")), "inf-otra");
    expect(await juego.estadistica("infinite")).toEqual({
      totalGames: 2, wins: 2, currentStreak: 2, maxStreak: 2, distribution: { 1: 2 }, lastPlayedDay: "inf-otra",
    });
    expect(await registrados(juego, "infinite")).toEqual([primera, "inf-otra"]);
  });
  test("la misma partida: queda una", async ({ juego, api, context }) => {
    await conFallos(juego.page);
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    const otra = await nueva(context, api);
    await conFallos(otra.page);
    await otra.abrir();
    await otra.abrirVariantes();
    await sordas(juego, otra);
    const meta = await objetivo("gen1");
    // Al abrirla ya terminada, la otra pestaña también la contabiliza.
    await intercalar("gen1", juego, () => juego.elegir(meta), otra, () => otra.elegirModo("gen1"), DIA);
    expect(await juego.estadistica("gen1")).toEqual(conVictoria);
    expect(await registrados(juego, "gen1")).toEqual([DIA]);
  });
  test("no lee hasta tener el candado: ve lo que escribió quien lo tenía", async ({ juego, context }) => {
    await conFallos(juego.page);
    await juego.sembrar({ [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    await sordas(juego);
    const ajena = await sinApp(context);
    const soltar = await tomarCandadoDe(ajena, claveStats("gen1"));
    await juego.intentar(await objetivo("gen1"));
    await asentar(juego.page);
    expect(await juego.estadistica("gen1"), "con el candado tomado no escribe").toEqual(previa);
    expect(await estadoCandado(ajena, claveStats("gen1"))).toEqual({ held: 1, pending: 1 });
    await escribir(ajena, registro("gen1"), { base: previa, before: [], results: [{ id: DIA_SIGUIENTE, won: false, attempts: LIMITES.gen1 }] });
    await expect.poll(() => registrados(juego, "gen1")).toEqual([DIA_SIGUIENTE]);
    await soltar();
    await expect.poll(() => estadoCandado(ajena, claveStats("gen1"))).toEqual({ held: 0, pending: 0 });
    await asentar(juego.page);
    expect(await juego.estadistica("gen1")).toEqual({
      totalGames: 7, wins: 6, currentStreak: 0, maxStreak: 6, distribution: { 1: 1, 3: 5 }, lastPlayedDay: DIA_SIGUIENTE,
    });
  });
});

test("al abrir las estadísticas se ve lo que guardó otra pestaña, aunque no haya llegado el aviso", async ({ juego, api, context }) => {
  const resumenModal = () => juego.page.locator("#stats-panel-summary").evaluate((panel) => ({
    tarjetas: [...panel.querySelectorAll(".grid > div")].map((d) => d.children[1].textContent),
    distribucion: [...panel.querySelectorAll('[class~="space-y-1.5"] > div')].map((d) => [...d.children].map((c) => c.textContent)),
  }));
  await conFallos(juego.page);
  await juego.sembrar({ [claveStats("gen1")]: { totalGames: 5, wins: 4, currentStreak: 2, maxStreak: 2, distribution: { 3: 4 }, lastPlayedDay: AYER } });
  await juego.entrar("gen1");
  await juego.abrirEstadisticas();
  expect(await resumenModal()).toEqual({ tarjetas: ["5", "80%", "2", "2"], distribucion: [["3", "4"]] });
  await juego.page.locator("h2", { hasText: juego.t.stats.title }).locator("xpath=../..").getByRole("button").first().click();
  await fallar(juego.page, { sorda: true });
  const otra = await nueva(context, api);
  await otra.entrar("gen1");
  await otra.intentar(await objetivo("gen1"));
  await expect.poll(async () => (await juego.stats("gen1")).totalGames).toBe(6);
  await asentar(juego.page);
  expect(await juego.rachaEncabezado(), "todavía no se enteró").toBe(2);
  await juego.abrirEstadisticas();
  await asentar(juego.page);
  expect(await resumenModal()).toEqual({ tarjetas: ["6", "83%", "3", "3"], distribucion: [["1", "1"], ["3", "4"]] });
});

test("dos pestañas que abren la misma partida terminada sin contar la cuentan una vez", async ({ juego, api, context }) => {
  await juego.sembrar({ [claveStats("gen1")]: previa, [clavePartida("gen1")]: await ganada("gen1") });
  await juego.abrir();
  const otra = await nueva(context, api);
  await otra.abrir();
  for (const j of [juego, otra]) await j.abrirVariantes();
  await Promise.all([juego.tarjeta("gen1").click(), otra.tarjeta("gen1").click()]);
  for (const j of [juego, otra]) { await expect(j.resumen()).toBeVisible(); await asentar(j.page); }
  expect(await juego.estadistica("gen1")).toEqual(conVictoria);
  await expect.poll(() => otra.rachaEncabezado()).toBe(6);
});
