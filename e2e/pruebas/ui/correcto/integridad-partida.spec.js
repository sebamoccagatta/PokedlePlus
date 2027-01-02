// N2, N3 y N4: cada carga y cada intento pertenecen a la partida (variante + desafío) que los originó.
// Nada se serializa: los pedidos quedan retenidos y se sueltan en el orden que cada caso necesita.
import { enEspera, tomarCandado } from "../../../apoyo/almacen.js";
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { clavePartida } from "../../../apoyo/juego.js";
import { DIA, DIA_SIGUIENTE } from "../../../apoyo/entorno.js";
import { CLAVE_SIN_ESCRITOR, claveSinModo } from "../../../apoyo/historico.js";

const ids = (partida) => partida?.attempts.map((x) => x.id) ?? null;
const ganada = (intentos) => ({
  totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { [intentos]: 1 }, lastPlayedDay: DIA,
});
const deModo = (modo) => (p) => (p.query.mode ?? p.cuerpo?.mode) === modo;
const enviados = (api) => api.de("guess").map((g) => [g.cuerpo.mode, g.cuerpo.guessId]);

/** Deja que React aplique lo que acaba de llegar: sirve para afirmar que algo NO cambió. */
const asentar = (page) => page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r())); }));
/** Suelta los pedidos retenidos y espera a que `cantidad` respuestas lleguen al navegador y se apliquen. */
async function soltarYEsperar(page, soltar, parte, falla) {
  const respuesta = page.waitForResponse((r) => r.url().includes(parte));
  soltar(falla);
  await (await respuesta).finished();
  await asentar(page);
  await asentar(page);
}
/** Elige sin esperar la fila: deja el intento en vuelo. */
async function dejarEnVuelo(juego, api, p, total) {
  await juego.elegir(p);
  await expect.poll(() => api.de("guess").length).toBe(total);
}
async function irAVariantes(juego) {
  await juego.abrir();
  await juego.abrirVariantes();
}
/** Entra sin esperar la carga, con su /meta retenido. */
async function entrarRetenido(juego, api, modo) {
  const antes = api.de("meta").filter(deModo(modo)).length;
  let activo = true;
  const soltar = api.retener("meta", (p) => activo && deModo(modo)(p));
  await juego.tarjeta(modo).click();
  await expect.poll(() => api.de("meta").filter(deModo(modo)).length).toBeGreaterThan(antes);
  // Los pedidos nuevos de la misma variante ya no se retienen: solo los de este ciclo.
  return { soltar, dejarDeRetener: () => { activo = false; } };
}

test.describe("N2 · no se juega antes de cargar la partida", () => {
  test("elegir antes de que cargue la partida no borra los intentos guardados", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await irAVariantes(juego);
    const { soltar } = await entrarRetenido(juego, api, "gen1");
    await juego.buscar(b);
    await expect(juego.opcion(b)).toBeDisabled();
    await juego.opcion(b).dispatchEvent("click");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await asentar(page);
    expect(api.de("guess")).toEqual([]);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
    soltar();
    // La búsqueda ya escrita sigue disponible y el envío inmediato funciona al terminar la carga.
    await expect(juego.opcion(b)).toBeEnabled();
    await juego.opcion(b).click();
    await expect(juego.filas).toHaveCount(2);
    expect(ids(await juego.partida("gen1"))).toEqual(expect.arrayContaining([a.id]));
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
    expect(enviados(api)).toEqual([["gen1", b.id]]);
  });

  test("si la carga falla no se puede jugar, y reintentar recupera la partida guardada", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await irAVariantes(juego);
    api.responder("meta", 500);
    await juego.tarjeta("gen1").click();
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await juego.buscar(b);
    await expect(juego.opcion(b)).toBeDisabled();
    // El aviso no vence: es la única salida sin abandonar la variante.
    await page.clock.fastForward(20_000);
    const reintentar = page.getByRole("button", { name: juego.t.game.retry, exact: true });
    await reintentar.click();
    await asentar(page);
    await expect(reintentar).toBeVisible();
    api.reglas = [];
    await reintentar.click();
    await expect(juego.filas).toHaveCount(1);
    await expect(page.getByText(juego.t.game.meta_error)).toHaveCount(0);
    await juego.intentar(b);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
    expect(enviados(api)).toEqual([["gen1", b.id]]);
  });

  test("una respuesta de /meta sin día no habilita la partida", async ({ juego, api, page }) => {
    const [b] = await erroneos("gen1", 1);
    await irAVariantes(juego);
    api.responder("meta", 200, { mode: "gen1" });
    await juego.tarjeta("gen1").click();
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await juego.buscar(b);
    await expect(juego.opcion(b)).toBeDisabled();
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("undefined")))).toEqual([]);
  });

  test("salir y volver a entrar también recupera de una carga fallida", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await irAVariantes(juego);
    api.responder("meta", 500);
    await juego.tarjeta("gen1").click();
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await juego.cambiarModo();
    api.reglas = [];
    await juego.elegirModo("gen1");
    await expect(juego.filas).toHaveCount(1);
  });

  test("pasar directo a la variante sugerida no muestra la partida anterior si la nueva no carga", async ({ juego, api, page }) => {
    await juego.entrar("classic");
    await juego.intentar(await objetivo("classic"));
    await juego.vencerAvisos();
    api.responder("meta", 500);
    await page.getByRole("button", { name: /Jugar Generacion I ahora/ }).click();
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await expect(juego.filas).toHaveCount(0);
    await expect(juego.resumen()).toHaveCount(0);
    expect(await juego.partida("gen1")).toBeNull();
  });
});

test.describe("N3 · una respuesta tardía solo afecta a su partida", () => {
  test("una victoria que llega tarde no se le acredita a la variante nueva", async ({ juego, api, page }) => {
    await juego.entrar("classic");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, await objetivo("classic"), 1);
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect.poll(async () => (await juego.partida("classic"))?.won).toBe(true);
    expect({ filasEnGen1: await juego.filas.count(), estadisticaGen1: await juego.estadistica("gen1") })
      .toEqual({ filasEnGen1: 0, estadisticaGen1: null });
    expect(await juego.partida("gen1")).toBeNull();
    // Tampoco los efectos: ni aviso de victoria ni festejo sobre la partida nueva.
    await expect(juego.avisos).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);
    // La victoria no se pierde: al volver está y se cuenta una vez, en su variante.
    await juego.cambiarModo();
    await juego.elegirModo("classic");
    await expect(juego.resumen()).toBeVisible();
    await expect.poll(() => juego.estadistica("classic")).toEqual(ganada(1));
  });

  test("volver al Home: se guarda en su variante y el Home lo refleja", async ({ juego, api, page }) => {
    await juego.entrar("classic");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, await objetivo("classic"), 1);
    await juego.cambiarModo();
    await expect(juego.tarjeta("classic")).toContainText(juego.t.home.status_pending);
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(juego.tarjeta("classic")).toContainText(juego.t.home.status_won);
    await juego.volverAlHome();
    await expect(page.getByRole("button", { name: juego.t.home.daily_games.active_title })).toContainText(juego.t.home.status_won);
    expect((await juego.partida("classic")).won).toBe(true);
    await expect(juego.avisos).toHaveCount(0);
  });

  test("llega con el Home ya abierto: la tarjeta se actualiza", async ({ juego, api, page }) => {
    await juego.entrar("classic");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, await objetivo("classic"), 1);
    await juego.cambiarModo();
    await juego.volverAlHome();
    const tarjeta = page.getByRole("button", { name: juego.t.home.daily_games.active_title });
    await expect(tarjeta).toContainText(juego.t.home.status_pending);
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(tarjeta).toContainText(juego.t.home.status_won);
  });

  test("de una variante diaria a Infinito, incluso reiniciándolo", async ({ juego, api, page }) => {
    const [a] = await erroneos("classic", 1);
    await juego.entrar("classic");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, a, 1);
    await juego.cambiarModo();
    await juego.elegirModo("infinite");
    const primera = await juego.leer("pokedleplus:infiniteKey");
    await juego.intentar(objetivoInfinito(primera));
    await page.getByRole("button", { name: juego.t.game.new_game }).click();
    await expect(juego.filas).toHaveCount(0);
    const segunda = await juego.leer("pokedleplus:infiniteKey");
    expect(segunda).not.toBe(primera);
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(juego.filas).toHaveCount(0);
    expect(await juego.partida("infinite", segunda)).toBeNull();
    expect((await juego.partida("infinite", primera)).attempts).toHaveLength(1);
    await expect.poll(async () => ids(await juego.partida("classic"))).toEqual([a.id]);
  });

  test("A → B → A: el intento en vuelo aparece en A y el siguiente no lo pisa", async ({ juego, api, page }) => {
    const [a, b, c] = await erroneos("gen1", 3);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await juego.entrar("gen1");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, b, 1);
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    // La regla "un intento por vez" es de la partida, no de la pantalla: sigue valiendo al volver.
    await juego.buscar(c);
    await expect(juego.opcion(c)).toBeDisabled();
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(juego.filas).toHaveCount(2);
    await juego.opcion(c).click();
    await expect(juego.filas).toHaveCount(3);
    expect(ids(await juego.partida("gen1"))).toEqual([c.id, b.id, a.id]);
    expect(await juego.partida("gen2")).toBeNull();
  });

  test("A → B → A con A todavía cargando: la respuesta se guarda y la carga la incluye", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await juego.entrar("gen1");
    const soltarIntento = api.retener("guess");
    await dejarEnVuelo(juego, api, b, 1);
    await juego.cambiarModo();
    const { soltar: soltarCarga } = await entrarRetenido(juego, api, "gen1");
    await soltarYEsperar(page, soltarIntento, "/api/guess");
    await expect.poll(async () => ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
    await expect(juego.filas).toHaveCount(0);
    soltarCarga();
    await expect(juego.filas).toHaveCount(2);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("cambios repetidos: la respuesta encuentra su partida", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, a, 1);
    for (const modo of ["gen2", "gen1", "classic", "gen1", "gen3"]) {
      await juego.cambiarModo();
      await juego.elegirModo(modo);
    }
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(juego.filas).toHaveCount(0);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
    for (const modo of ["gen2", "classic", "gen3"]) expect(await juego.partida(modo), modo).toBeNull();
    for (const modo of ["gen1", "gen2", "classic", "gen3"]) expect(await juego.stats(modo), modo).toBeNull();
  });

  for (const primero of ["gen1", "gen2"]) {
    test(`dos variantes con intentos superpuestos, responde primero ${primero}`, async ({ juego, api, page }) => {
      const [a] = await erroneos("gen1", 1);
      const [, b, c] = await erroneos("gen2", 3);
      await juego.entrar("gen1");
      const soltar = { gen1: api.retener("guess", deModo("gen1")), gen2: api.retener("guess", deModo("gen2")) };
      await dejarEnVuelo(juego, api, a, 1);
      await juego.cambiarModo();
      await juego.elegirModo("gen2");
      // El intento pendiente de gen1 no bloquea gen2.
      await dejarEnVuelo(juego, api, b, 2);
      await soltarYEsperar(page, soltar[primero], "/api/guess");
      if (primero === "gen1") {
        // Terminar el intento de gen1 no libera el de gen2, que sigue en vuelo.
        await expect(juego.filas).toHaveCount(0);
        await juego.buscar(c);
        await expect(juego.opcion(c)).toBeDisabled();
      }
      await soltarYEsperar(page, soltar[primero === "gen1" ? "gen2" : "gen1"], "/api/guess");
      await expect(juego.filas).toHaveCount(1);
      await expect(juego.filas.first()).toContainText(b.name);
      expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
      expect(ids(await juego.partida("gen2"))).toEqual([b.id]);
    });
  }

  test("un intento que falla tarde no muestra su error ni libera la otra partida", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen1", 1);
    const [, b] = await erroneos("gen2", 2);
    await juego.entrar("gen1");
    const soltar1 = api.retener("guess", deModo("gen1"));
    const soltar2 = api.retener("guess", deModo("gen2"));
    await dejarEnVuelo(juego, api, a, 1);
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await dejarEnVuelo(juego, api, b, 2);
    await soltarYEsperar(page, soltar1, "/api/guess", { estado: 500 });
    await expect(page.getByText(juego.t.game.try_failed_title)).toHaveCount(0);
    await expect(page.getByText(juego.t.game.try_error)).toHaveCount(0);
    await expect(page.getByText(juego.t.game.try_busy).first()).toBeVisible();
    soltar2();
    await expect(juego.filas).toHaveCount(1);
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await juego.intentar(a);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });

  test("la derrota que llega tarde cierra su partida, no la actual", async ({ juego, api, page }) => {
    const lista = await erroneos("gen1", 20);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, 19)) });
    await juego.entrar("gen1");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, lista[19], 1);
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(juego.buscador).toBeEnabled();
    await expect.poll(async () => (await juego.partida("gen1")).finished).toBe(true);
    expect((await juego.partida("gen1")).attempts).toHaveLength(20);
    expect(await juego.stats("gen2")).toBeNull();
  });

  test("si otra pestaña ya terminó la partida, un intento tardío no la reabre", async ({ juego, api, page, context }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, a, 1);
    await juego.cambiarModo();
    const terminada = { ...(await partidaGuardada("gen1", [await objetivo("gen1")])), finished: true, won: true };
    const otra = await context.newPage();
    await otra.goto("/");
    await otra.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [clavePartida("gen1"), terminada]);
    await soltarYEsperar(page, soltar, "/api/guess");
    expect(await juego.partida("gen1")).toEqual(terminada);
  });
});

test("N3 · un intento de ayer que responde después de medianoche queda en ayer", async ({ juego, api, page }) => {
  const [a] = await erroneos("classic", 1);
  api.ahora = "2026-03-11T02:59:00.000Z";
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await dejarEnVuelo(juego, api, a, 1);
  await juego.cambiarModo();
  api.ahora = "2026-03-11T03:00:00.000Z";
  await juego.elegirModo("classic");
  await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
  await expect(juego.buscador).toBeEnabled();
  await soltarYEsperar(page, soltar, "/api/guess");
  await expect(juego.filas).toHaveCount(0);
  await expect.poll(async () => ids(await juego.partida("classic", DIA))).toEqual([a.id]);
  expect(await juego.partida("classic", DIA_SIGUIENTE)).toBeNull();
});

test.describe("N4 · una carga tardía no toca la partida actual", () => {
  test("la carga tardía de otra variante no se mezcla con la partida actual", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen2")]: await partidaGuardada("gen2", [a]) });
    await irAVariantes(juego);
    const { soltar } = await entrarRetenido(juego, api, "gen2");
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await soltarYEsperar(page, soltar, "/api/meta?mode=gen2");
    await juego.elegir(b);
    await expect.poll(async () => ids(await juego.partida("gen1") ?? { attempts: [] })).toContain(b.id);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id]);
    expect(ids(await juego.partida("gen2"))).toEqual([a.id]);
  });

  test("las dos tienen intentos y responden fuera de orden", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen2", 1);
    const [, b, c] = await erroneos("gen1", 3);
    const guardadas = { gen2: await partidaGuardada("gen2", [a]), gen1: await partidaGuardada("gen1", [b, c]) };
    await juego.sembrar({ [clavePartida("gen2")]: guardadas.gen2, [clavePartida("gen1")]: guardadas.gen1 });
    await irAVariantes(juego);
    const gen2 = await entrarRetenido(juego, api, "gen2");
    await juego.cambiarModo();
    const gen1 = await entrarRetenido(juego, api, "gen1");
    await soltarYEsperar(page, gen1.soltar, "/api/meta?mode=gen1");
    await expect(juego.filas).toHaveCount(2);
    await soltarYEsperar(page, gen2.soltar, "/api/meta?mode=gen2");
    await expect(juego.filas).toHaveCount(2);
    await expect(juego.filas.first()).toContainText(c.name);
    for (const modo of ["gen1", "gen2"]) expect(await juego.partida(modo), modo).toEqual(guardadas[modo]);
    // Una carga abandonada no registra actividad: esa partida nunca llegó a abrirse.
    const { events } = await juego.leer("pokedleplus:metrics:v1");
    expect(events.filter((e) => e.type === "game_started").map((e) => e.mode)).toEqual(["gen1"]);
  });

  test("la carga tardía de una partida ganada no festeja ni suma en la actual", async ({ juego, api, page }) => {
    const ganadora = { ...(await partidaGuardada("gen2", [await objetivo("gen2")])), finished: true, won: true };
    await juego.sembrar({ [clavePartida("gen2")]: ganadora });
    await irAVariantes(juego);
    const { soltar } = await entrarRetenido(juego, api, "gen2");
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await soltarYEsperar(page, soltar, "/api/meta?mode=gen2");
    await expect(juego.buscador).toBeEnabled();
    await expect(juego.filas).toHaveCount(0);
    await expect(juego.avisos).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);
    expect(await juego.stats("gen1")).toBeNull();
  });

  test("A → B → A: la primera carga de A no revierte lo jugado en la segunda", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await irAVariantes(juego);
    const primera = await entrarRetenido(juego, api, "gen1");
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await juego.cambiarModo();
    primera.dejarDeRetener();
    await juego.elegirModo("gen1");
    await juego.intentar(b);
    await juego.revelado();
    await soltarYEsperar(page, primera.soltar, "/api/meta?mode=gen1");
    await expect(juego.filas).toHaveCount(2);
    // La carga abandonada no debe tocar ni el contenido ni el revelado ya completo.
    expect((await juego.leerFila()).weight.resultado).not.toBeNull();
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("A → B → A: la primera carga no reemplaza un intento en vuelo de la segunda", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await irAVariantes(juego);
    const primera = await entrarRetenido(juego, api, "gen1");
    await juego.cambiarModo();
    primera.dejarDeRetener();
    await juego.elegirModo("gen1");
    const soltarIntento = api.retener("guess");
    await dejarEnVuelo(juego, api, b, 1);
    await soltarYEsperar(page, primera.soltar, "/api/meta?mode=gen1");
    await expect(page.getByText(juego.t.game.try_busy).first()).toBeVisible();
    soltarIntento();
    await expect(juego.filas).toHaveCount(2);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id, a.id]);
  });

  test("una carga que falla tarde no muestra error ni bloquea la partida actual", async ({ juego, api, page }) => {
    const [b] = await erroneos("gen1", 1);
    await irAVariantes(juego);
    const { soltar } = await entrarRetenido(juego, api, "gen2");
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await soltarYEsperar(page, soltar, "/api/meta?mode=gen2", { estado: 500 });
    await expect(page.getByText(juego.t.game.meta_error)).toHaveCount(0);
    await juego.intentar(b);
    expect(ids(await juego.partida("gen1"))).toEqual([b.id]);
  });

  test("si la actual falla, la carga tardía de otra no la habilita", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    const guardada = await partidaGuardada("gen1", [a]);
    await juego.sembrar({ [clavePartida("gen1")]: guardada, [clavePartida("gen2")]: await partidaGuardada("gen2", [b]) });
    await irAVariantes(juego);
    const gen2 = await entrarRetenido(juego, api, "gen2");
    await juego.cambiarModo();
    const gen1 = await entrarRetenido(juego, api, "gen1");
    await soltarYEsperar(page, gen1.soltar, "/api/meta?mode=gen1", { estado: 500 });
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await soltarYEsperar(page, gen2.soltar, "/api/meta?mode=gen2");
    await expect(juego.filas).toHaveCount(0);
    await expect(page.getByText(juego.t.game.meta_error)).toBeVisible();
    await juego.buscar(b);
    await expect(juego.opcion(b)).toBeDisabled();
    expect(await juego.partida("gen1")).toEqual(guardada);
  });

  test("el día del Home que llega tarde no reemplaza la clave de Infinito", async ({ juego, api, page }) => {
    const clave = "inf-abierta";
    const meta = objetivoInfinito(clave);
    await juego.sembrar({ "pokedleplus:infiniteKey": clave });
    const soltar = api.retener("meta");
    await irAVariantes(juego);
    await juego.elegirModo("infinite");
    await soltarYEsperar(page, soltar, "/api/meta?mode=classic");
    await expect(page.locator("header")).toContainText(clave);
    await juego.elegir(meta);
    await expect(juego.resumen()).toBeVisible();
    expect(ids(await juego.partida("infinite", clave))).toEqual([meta.id]);
    expect(await juego.partida("infinite", DIA)).toBeNull();
    await expect.poll(async () => (await juego.stats("infinite"))?.lastPlayedDay).toBe(clave);
  });
});

/** Cuenta los avisos de guardado fuera de pantalla emitidos desde ahora. */
const contarGuardados = (page) => page.evaluate(() => {
  window.__guardados = 0;
  window.addEventListener("pokedleplus:game-saved", () => { window.__guardados += 1; });
});
const guardados = (page) => page.evaluate(() => window.__guardados);

test.describe("Operaciones tardías: bloqueo, persistencia y fecha", () => {
  test("dos desafíos de la misma variante: el intento de ayer no libera el de hoy", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen1", 1);
    const [b, c] = (await erroneos("gen1", 4, DIA_SIGUIENTE)).filter((p) => p.id !== a.id);
    const delDia = (dia) => (p) => p.cuerpo.dayKey === dia;
    await juego.entrar("gen1");
    const soltarAyer = api.retener("guess", delDia(DIA));
    const soltarHoy = api.retener("guess", delDia(DIA_SIGUIENTE));
    await dejarEnVuelo(juego, api, a, 1);
    await juego.cambiarModo();
    api.ahora = "2026-03-11T15:00:00.000Z";
    await juego.elegirModo("gen1");
    await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
    await dejarEnVuelo(juego, api, b, 2);
    await soltarYEsperar(page, soltarAyer, "/api/guess");
    expect(ids(await juego.partida("gen1", DIA))).toEqual([a.id]);
    // Hoy sigue con su propio intento en vuelo.
    await expect(juego.filas).toHaveCount(0);
    await juego.buscar(c);
    await expect(juego.opcion(c)).toBeDisabled();
    await soltarYEsperar(page, soltarHoy, "/api/guess");
    await expect(juego.opcion(c)).toBeEnabled();
    expect(ids(await juego.partida("gen1", DIA_SIGUIENTE))).toEqual([b.id]);
    expect(ids(await juego.partida("gen1", DIA))).toEqual([a.id]);
  });

  test("la carga de ayer que llega tarde no reemplaza la partida de hoy", async ({ juego, api, page }) => {
    const [a, b] = await erroneos("gen1", 2);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
    await irAVariantes(juego);
    const ayer = await entrarRetenido(juego, api, "gen1");
    await juego.cambiarModo();
    ayer.dejarDeRetener();
    api.ahora = "2026-03-11T15:00:00.000Z";
    // No sirve elegirModo: mientras carga, el encabezado todavía muestra el día del Home (ayer).
    await juego.tarjeta("gen1").click();
    await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
    // Respuesta correcta, pero calculada ayer.
    await soltarYEsperar(page, ayer.soltar, "/api/meta?mode=gen1", { estado: 200, cuerpo: { dayKey: DIA } });
    await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
    await juego.intentar(b);
    expect(ids(await juego.partida("gen1", DIA_SIGUIENTE))).toEqual([b.id]);
    expect(ids(await juego.partida("gen1", DIA))).toEqual([a.id]);
  });

  test("después de medianoche no se muestra el día de ayer mientras se confirma el nuevo", async ({ juego, api, page }) => {
    await juego.entrar("gen1");
    api.ahora = "2026-03-11T15:00:00.000Z";
    const soltar = api.retener("meta");
    await juego.cambiarModo();
    await juego.volverAlHome();
    await expect(page.getByText(DIA)).toHaveCount(0);
    await juego.abrirVariantes();
    await juego.tarjeta("gen1").click();
    await expect(page.locator("header")).toContainText("gen1");
    await expect(page.locator("header")).not.toContainText(DIA);
    soltar();
    await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
  });

  test("el intento falla con A ya reabierta: se informa, se libera y se puede repetir", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, a, 1);
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await soltarYEsperar(page, soltar, "/api/guess", { estado: 500 });
    await expect(page.getByText(juego.t.game.try_failed_title).first()).toBeVisible();
    await juego.intentar(a);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });

  test("el intento falla mientras A se reabre: la carga termina y A no queda bloqueada", async ({ juego, api, page }) => {
    const [a] = await erroneos("gen1", 1);
    await juego.entrar("gen1");
    const soltarIntento = api.retener("guess");
    await dejarEnVuelo(juego, api, a, 1);
    await juego.cambiarModo();
    const { soltar: soltarCarga } = await entrarRetenido(juego, api, "gen1");
    await soltarYEsperar(page, soltarIntento, "/api/guess", { estado: 500 });
    soltarCarga();
    await juego.intentar(a);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
  });

  test("el último intento llega con A reabierta: cierra en el límite y cuenta una derrota", async ({ juego, api, page }) => {
    const lista = await erroneos("gen1", 20);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, 19)) });
    await juego.entrar("gen1");
    const soltar = api.retener("guess");
    await dejarEnVuelo(juego, api, lista[19], 1);
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await expect(juego.filas).toHaveCount(19);
    await soltarYEsperar(page, soltar, "/api/guess");
    await expect(juego.filas).toHaveCount(20);
    await expect(juego.buscador).toBeDisabled();
    const guardada = await juego.partida("gen1");
    expect(new Set(ids(guardada)).size).toBe(20);
    expect(guardada).toMatchObject({ finished: true, won: false });
    await expect.poll(() => juego.stats("gen1")).toMatchObject({ totalGames: 1, wins: 0 });
  });

  test("game-saved se emite una vez por guardado fuera de pantalla, y en ningún otro caso", async ({ juego, api, page }) => {
    const [a, b, c] = await erroneos("gen1", 3);
    const historicas = { [claveSinModo()]: '{"dayKey":"2026-03-10","attempts":[{"id":7}]}', [CLAVE_SIN_ESCRITOR]: '{"attempts":[{"id":8}]}' };
    await juego.sembrar(historicas);
    await juego.entrar("gen1");
    await contarGuardados(page);
    await juego.intentar(a);
    expect(await guardados(page), "en pantalla").toBe(0);
    const intentarYSalir = async (p, total, falla) => {
      const soltar = api.retener("guess");
      await dejarEnVuelo(juego, api, p, total);
      await juego.cambiarModo();
      await soltarYEsperar(page, soltar, "/api/guess", falla);
    };
    await intentarYSalir(b, 2, { estado: 500 });
    expect(await guardados(page), "fallo fuera de pantalla").toBe(0);
    await juego.elegirModo("gen1");
    await intentarYSalir(c, 3);
    expect(await guardados(page), "guardado fuera de pantalla").toBe(1);
    expect(ids(await juego.partida("gen1"))).toEqual([c.id, a.id]);
    for (const [k, v] of Object.entries(historicas)) expect(await page.evaluate((x) => localStorage.getItem(x), k), k).toBe(v);
  });

  test("Infinito: salir mientras espera para guardar no pierde la victoria ni su conteo", async ({ juego, page }) => {
    await juego.entrar("infinite");
    const clave = await juego.leer("pokedleplus:infiniteKey");
    const meta = objetivoInfinito(clave);
    const soltar = await tomarCandado(page, "infinite", clave);
    await juego.elegir(meta);
    await expect.poll(() => enEspera(page, "infinite", clave)).toBe(1);
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await soltar();
    await expect.poll(async () => ids(await juego.partida("infinite", clave))).toEqual([meta.id]);
    await expect.poll(() => juego.estadistica("infinite")).toMatchObject({ totalGames: 1, wins: 1 });
    await expect(juego.filas).toHaveCount(0);
  });

  test("los suscriptores de game-saved no se acumulan al navegar", async ({ juego, page }) => {
    await page.addInitScript(() => {
      window.__activos = 0;
      for (const [metodo, n] of [["addEventListener", 1], ["removeEventListener", -1]]) {
        const original = window[metodo];
        window[metodo] = function (tipo, ...resto) {
          if (tipo === "pokedleplus:game-saved") window.__activos += n;
          return original.call(this, tipo, ...resto);
        };
      }
    });
    const activos = () => page.evaluate(() => window.__activos);
    await juego.entrar("gen1");
    for (const modo of ["gen2", "gen1", "gen3"]) {
      expect(await activos(), "en partida").toBe(0);
      await juego.cambiarModo();
      expect(await activos(), "en el selector").toBe(1);
      await juego.elegirModo(modo);
    }
  });

  for (const idioma of ["es", "en"]) {
    test(`carga fallida y reintento en ${idioma}`, async ({ juego, api, page }) => {
      const [a] = await erroneos("gen1", 1);
      juego.usarIdioma(idioma);
      await juego.sembrar({ "pokedleplus:locale": idioma, [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
      await irAVariantes(juego);
      api.responder("meta", 500);
      await juego.tarjeta("gen1").click();
      await expect(page.getByText({ es: "No se pudo cargar la meta del juego.", en: "Could not load game metadata." }[idioma])).toBeVisible();
      api.reglas = [];
      await page.getByRole("button", { name: { es: "Reintentar", en: "Retry" }[idioma], exact: true }).click();
      await expect(juego.filas).toHaveCount(1);
    });
  }
});
