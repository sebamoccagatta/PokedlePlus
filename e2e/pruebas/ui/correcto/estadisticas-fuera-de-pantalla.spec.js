// N5, N5b y N5c: una partida terminada se cuenta en SU variante y SU día, se esté viendo lo que se esté viendo,
// y una sola vez aunque después se la reabra o se recargue.
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { clavePartida, claveStats } from "../../../apoyo/juego.js";
import { DIA, DIA_SIGUIENTE, LIMITES } from "../../../apoyo/entorno.js";

const AYER = "2026-03-09";
const previa = { totalGames: 5, wins: 5, currentStreak: 5, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: AYER };
// Con un intento ya guardado, la victoria llega en el segundo.
const conVictoria = { totalGames: 6, wins: 6, currentStreak: 6, maxStreak: 6, distribution: { 2: 1, 3: 5 }, lastPlayedDay: DIA };
const conDerrota = { totalGames: 6, wins: 5, currentStreak: 0, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: DIA };

const deModo = (modo) => (p) => (p.query.mode ?? p.cuerpo?.mode) === modo;
const manana = "2026-03-11T15:00:00.000Z";

/** Siembra una partida a un intento de terminar y devuelve el que la termina. */
async function aUnPaso(modo, gana, dia = DIA) {
  const lista = await erroneos(modo, LIMITES[modo], dia);
  const jugados = gana ? 1 : LIMITES[modo] - 1;
  return {
    datos: { [clavePartida(modo, dia)]: await partidaGuardada(modo, lista.slice(0, jugados), dia), [claveStats(modo)]: previa },
    ultimo: gana ? await objetivo(modo, dia) : lista[jugados],
  };
}
async function dejarEnVuelo(juego, api, p, total = 1) {
  await juego.elegir(p);
  await expect.poll(() => api.de("guess").length).toBe(total);
}
const terminada = (juego, modo, dia = DIA) => expect.poll(async () => (await juego.partida(modo, dia))?.finished).toBe(true);
/** Reabre la variante desde el selector y vuelve a él: da lugar a un segundo registro. */
async function reabrir(juego, modo) {
  await juego.elegirModo(modo);
  await expect(juego.resumen()).toBeVisible();
  await juego.cambiarModo();
}

for (const origen of ["classic", "gen1"]) {
  for (const destino of ["el Home", "gen2"]) {
    for (const gana of [true, false]) {
      const nombre = `${gana ? "victoria" : "derrota"} en ${origen} que responde en ${destino}`;
      test(`${nombre}: se cuenta en ${origen}, una sola vez`, async ({ juego, api, page }) => {
        const { datos, ultimo } = await aUnPaso(origen, gana);
        const ajena = { ...previa, totalGames: 9, wins: 9 };
        await juego.sembrar({ ...datos, [claveStats("gen2")]: ajena });
        await juego.entrar(origen);
        const soltar = api.retener("guess");
        await dejarEnVuelo(juego, api, ultimo);
        await juego.cambiarModo();
        if (destino === "gen2") await juego.elegirModo("gen2");
        else await juego.volverAlHome();
        soltar();
        await terminada(juego, origen);
        const esperada = gana ? conVictoria : conDerrota;
        await expect.poll(() => juego.estadistica(origen)).toEqual(esperada);
        expect(await juego.estadistica("gen2")).toEqual(ajena);
        expect(await juego.stats(origen === "classic" ? "gen1" : "classic")).toBeNull();

        // Reabrir, y reabrir tras recargar, no vuelve a contar.
        if (destino === "gen2") await juego.cambiarModo();
        else await juego.abrirVariantes();
        await reabrir(juego, origen);
        await page.reload();
        await juego.abrirVariantes();
        await reabrir(juego, origen);
        expect(await juego.estadistica(origen)).toEqual(esperada);
      });
    }
  }
}

test("recargar sin reabrir conserva lo registrado y no lo duplica", async ({ juego, api, page }) => {
  const { datos, ultimo } = await aUnPaso("classic", true);
  await juego.sembrar(datos);
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await dejarEnVuelo(juego, api, ultimo);
  await juego.cambiarModo();
  await juego.volverAlHome();
  soltar();
  await expect.poll(() => juego.estadistica("classic")).toEqual(conVictoria);
  await page.reload();
  await juego.abrir();
  expect(await juego.estadistica("classic")).toEqual(conVictoria);
});

test("la respuesta llega mientras otra partida se está inicializando", async ({ juego, api }) => {
  const { datos, ultimo } = await aUnPaso("classic", true);
  await juego.sembrar(datos);
  await juego.entrar("classic");
  const soltarIntento = api.retener("guess");
  await dejarEnVuelo(juego, api, ultimo);
  await juego.cambiarModo();
  const soltarCarga = api.retener("meta", deModo("gen2"));
  await juego.tarjeta("gen2").click();
  soltarIntento();
  await expect.poll(() => juego.estadistica("classic")).toEqual(conVictoria);
  soltarCarga();
  await juego.listo("gen2");
  expect(await juego.stats("gen2")).toBeNull();
  expect(await juego.estadistica("classic")).toEqual(conVictoria);
});

for (const momento of ["con A todavía cargando", "con A ya reabierta"]) {
  test(`A → B → A ${momento}: una sola vez`, async ({ juego, api }) => {
    const { datos, ultimo } = await aUnPaso("gen1", true);
    await juego.sembrar(datos);
    await juego.entrar("gen1");
    const soltarIntento = api.retener("guess");
    await dejarEnVuelo(juego, api, ultimo);
    await juego.cambiarModo();
    await juego.elegirModo("gen2");
    await juego.cambiarModo();
    const cargando = momento === "con A todavía cargando";
    const soltarCarga = cargando ? api.retener("meta", deModo("gen1")) : null;
    if (cargando) await juego.tarjeta("gen1").click();
    else await juego.elegirModo("gen1");
    soltarIntento();
    await expect.poll(() => juego.estadistica("gen1")).toEqual(conVictoria);
    soltarCarga?.();
    await expect(juego.resumen()).toBeVisible();
    await juego.cambiarModo();
    await reabrir(juego, "gen1");
    expect(await juego.estadistica("gen1")).toEqual(conVictoria);
  });
}

test("dos variantes que terminan fuera de pantalla se cuentan cada una en la suya", async ({ juego, api }) => {
  const clasica = await aUnPaso("classic", true);
  const gen1 = await aUnPaso("gen1", false);
  await juego.sembrar({ ...clasica.datos, ...gen1.datos });
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await dejarEnVuelo(juego, api, clasica.ultimo, 1);
  await juego.cambiarModo();
  await juego.elegirModo("gen1");
  await dejarEnVuelo(juego, api, gen1.ultimo, 2);
  await juego.cambiarModo();
  await juego.volverAlHome();
  soltar();
  await expect.poll(() => juego.estadistica("classic")).toEqual(conVictoria);
  await expect.poll(() => juego.estadistica("gen1")).toEqual(conDerrota);
});

test("la racha del encabezado refleja lo registrado fuera de pantalla", async ({ juego, api }) => {
  const { datos, ultimo } = await aUnPaso("classic", true);
  await juego.sembrar(datos);
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await dejarEnVuelo(juego, api, ultimo);
  await juego.cambiarModo();
  await juego.elegirModo("gen2");
  expect(await juego.rachaEncabezado()).toBe(5);
  soltar();
  await expect.poll(() => juego.rachaEncabezado()).toBe(6);
});

test("Infinito no contamina a Clásico ni recibe su resultado", async ({ juego, api }) => {
  const { datos, ultimo } = await aUnPaso("classic", true);
  await juego.sembrar(datos);
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await dejarEnVuelo(juego, api, ultimo);
  await juego.cambiarModo();
  await juego.elegirModo("infinite");
  const clave = await juego.leer("pokedleplus:infiniteKey");
  await juego.elegir(objetivoInfinito(clave));
  await expect(juego.resumen()).toBeVisible();
  soltar();
  await expect.poll(() => juego.estadistica("classic")).toEqual(conVictoria);
  expect(await juego.estadistica("infinite")).toEqual({
    totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { 1: 1 }, lastPlayedDay: clave,
  });
});

test("después de medianoche se cuenta en su día, y la racha sigue con la partida de hoy", async ({ juego, api, page }) => {
  const { datos, ultimo } = await aUnPaso("classic", true);
  await juego.sembrar(datos);
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await dejarEnVuelo(juego, api, ultimo);
  await juego.cambiarModo();
  api.ahora = manana;
  await juego.tarjeta("classic").click();
  await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
  soltar();
  await expect.poll(() => juego.estadistica("classic")).toEqual(conVictoria);
  await expect(juego.filas).toHaveCount(0);
  // La variante en pantalla es la misma: las estadísticas que muestra tienen que incluir lo de ayer.
  await juego.abrirEstadisticas();
  await expect(page.locator("#stats-panel-summary .grid > div").first()).toContainText("6");
  await page.reload();
  await juego.reanudar("classic");
  await juego.intentar(await objetivo("classic", DIA_SIGUIENTE));
  await expect.poll(() => juego.estadistica("classic")).toEqual({
    totalGames: 7, wins: 7, currentStreak: 7, maxStreak: 7, distribution: { 1: 1, 2: 1, 3: 5 }, lastPlayedDay: DIA_SIGUIENTE,
  });
});

test("ayer que responde con hoy ya contado: entra en su orden, no retrocede el día y hoy no se recuenta", async ({ juego, api, page }) => {
  const { datos, ultimo } = await aUnPaso("classic", true);
  await juego.sembrar(datos);
  await juego.entrar("classic");
  const soltar = api.retener("guess", (p) => p.cuerpo.dayKey === DIA);
  await dejarEnVuelo(juego, api, ultimo);
  await juego.cambiarModo();
  api.ahora = manana;
  await juego.tarjeta("classic").click();
  await expect(page.locator("header")).toContainText(DIA_SIGUIENTE);
  await juego.intentar(await objetivo("classic", DIA_SIGUIENTE));
  await expect.poll(async () => (await juego.stats("classic")).lastPlayedDay).toBe(DIA_SIGUIENTE);
  await juego.cambiarModo();
  soltar();
  const esperada = { totalGames: 7, wins: 7, currentStreak: 7, maxStreak: 7, distribution: { 1: 1, 2: 1, 3: 5 }, lastPlayedDay: DIA_SIGUIENTE };
  await expect.poll(() => juego.estadistica("classic")).toEqual(esperada);
  await reabrir(juego, "classic");
  expect(await juego.estadistica("classic")).toEqual(esperada);
});
