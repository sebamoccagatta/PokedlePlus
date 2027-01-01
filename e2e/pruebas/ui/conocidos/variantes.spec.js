// Consecuencias adicionales de B1/B2 y hallazgos nuevos de la Fase 0.
import { test, expect } from "../../../apoyo/fixtures.js";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { erroneos, objetivo, objetivoInfinito, POKEMON, intentoGuardado, partidaGuardada } from "../../../apoyo/backend.js";
import { Juego, clavePartida, claveStats } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";

const previa = { totalGames: 5, wins: 5, currentStreak: 5, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: "2026-03-09" };
const ganada = (intentos) => ({
  totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { [intentos]: 1 }, lastPlayedDay: DIA,
});
const ids = (partida) => partida.attempts.map((x) => x.id);

test("B1b · seguir con la variante sugerida no le regala una victoria", async ({ juego, page }) => {
  await juego.entrar("classic");
  await juego.intentar(await objetivo("classic"));
  await page.getByRole("button", { name: /Jugar Generacion I ahora/ }).click();
  await juego.listo("gen1");
  await expect(juego.filas).toHaveCount(0);
  await juego.cambiarModo();
  await juego.volverAlHome();
  await defectoConocido("B1b", {
    motivo: "recordGame corre con mode=gen1 y el state ganado de classic",
    observar: () => juego.estadistica("gen1"),
    correcto: null,
    defectuoso: ganada(1),
  });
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
  await defectoConocido("B1c", {
    motivo: "la victoria fantasma ya ocupó lastPlayedDay: se registra 1 intento en vez de 2",
    observar: () => juego.estadistica("classic"),
    correcto: ganada(2),
    defectuoso: ganada(1),
  });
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
  await defectoConocido("B2b", {
    motivo: "la derrota de Infinito se registra en stats:classic",
    observar: () => juego.estadistica("classic"),
    correcto: previa,
    defectuoso: { ...previa, totalGames: 6, currentStreak: 0, lastPlayedDay: clave },
  });
});

test("N1 · una pestaña desactualizada no pisa la victoria de otra", async ({ juego, api, context }) => {
  const otra = new Juego(await context.newPage(), api);
  await juego.entrar("gen1");
  await otra.entrar("gen1");
  const meta = await objetivo("gen1");
  const [fallo] = await erroneos("gen1", 1);
  await juego.intentar(meta);
  expect((await juego.partida("gen1")).won).toBe(true);
  await otra.intentar(fallo);
  await defectoConocido("N1", {
    motivo: "cada pestaña guarda su state completo sin releer localStorage",
    observar: async () => {
      const p = await juego.partida("gen1");
      return { won: p.won, ids: ids(p) };
    },
    correcto: { won: true, ids: expect.arrayContaining([meta.id]) },
    defectuoso: { won: false, ids: [fallo.id] },
  });
});

test("I6 · Silueta no expone el nombre en el alt ni en localStorage antes de terminar", async ({ juego }) => {
  const p = await objetivo("classic");
  await juego.abrirSilueta();
  await defectoConocido("I6", {
    motivo: "alt={target.name} desde la etapa 1 y target completo persistido",
    observar: async () => {
      const guardada = await juego.partida("silhouette");
      return {
        terminada: guardada.finished,
        nombreEnAlt: (await juego.imagenSilueta().getAttribute("alt")) === p.name,
        nombreGuardado: JSON.stringify(guardada).includes(p.name),
      };
    },
    correcto: { terminada: false, nombreEnAlt: false, nombreGuardado: false },
    defectuoso: { terminada: false, nombreEnAlt: true, nombreGuardado: true },
  });
});

test("N2 · elegir antes de que cargue la partida no borra los intentos guardados", async ({ juego, api }) => {
  const [a, b] = await erroneos("gen1", 2);
  await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", [a]) });
  await juego.abrir();
  await juego.abrirVariantes();
  const soltar = api.retener("meta");
  await juego.tarjeta("gen1").click();
  await juego.elegir(b);
  await expect(juego.filas).toHaveCount(1);
  expect(api.de("guess").map((g) => g.cuerpo)).toEqual([{ guessId: b.id, dayKey: DIA, mode: "gen1" }]);
  soltar();
  await defectoConocido("N2", {
    motivo: "se puede jugar con el state vacío antes de cargar; el guardado pisa la partida",
    observar: async () => ids(await juego.partida("gen1")),
    correcto: expect.arrayContaining([a.id]),
    defectuoso: [b.id],
  });
});

test("N3 · una victoria que llega tarde no se le acredita a la variante nueva", async ({ juego, api }) => {
  await juego.entrar("classic");
  const soltar = api.retener("guess");
  await juego.elegir(await objetivo("classic"));
  await expect.poll(() => api.de("guess").length).toBe(1);
  await juego.cambiarModo();
  await juego.elegirModo("gen1");
  soltar();
  await expect.poll(async () => (await juego.partida("classic"))?.won).toBe(true);
  await defectoConocido("N3", {
    motivo: "handleTryWithItem aplica setState aunque la variante ya haya cambiado",
    observar: async () => ({ filasEnGen1: await juego.filas.count(), estadisticaGen1: await juego.estadistica("gen1") }),
    correcto: { filasEnGen1: 0, estadisticaGen1: null },
    defectuoso: { filasEnGen1: 1, estadisticaGen1: ganada(1) },
  });
});

test("N4 · la carga tardía de otra variante no se mezcla con la partida actual", async ({ juego, api }) => {
  const [a, b] = await erroneos("gen1", 2);
  await juego.sembrar({ [clavePartida("gen2")]: await partidaGuardada("gen2", [a]) });
  await juego.abrir();
  await juego.abrirVariantes();
  const soltar = api.retener("meta", (p) => p.query.mode === "gen2");
  await juego.tarjeta("gen2").click();
  await expect.poll(() => api.de("meta").filter((p) => p.query.mode === "gen2").length).toBeGreaterThan(0);
  await juego.cambiarModo();
  await juego.elegirModo("gen1");
  const respuesta = juego.page.waitForResponse((r) => r.url().includes("/api/meta?mode=gen2"));
  soltar();
  await (await respuesta).finished();
  // Deja que React aplique la carga tardía antes de jugar.
  await juego.page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
  await juego.elegir(b);
  await expect.poll(async () => ids(await juego.partida("gen1") ?? { attempts: [] })).toContain(b.id);
  await defectoConocido("N4", {
    motivo: "el efecto de carga de useGameState no se cancela al cambiar de variante",
    observar: async () => ids(await juego.partida("gen1")),
    correcto: [b.id],
    defectuoso: [b.id, a.id],
  });
});
