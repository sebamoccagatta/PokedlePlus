// Errores B1–B10 de la auditoría. Cada prueba documenta la firma exacta del defecto y el
// comportamiento correcto. Ver apoyo/defecto.js.
import { test, expect } from "../../../apoyo/fixtures.js";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { clavePartida } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";

const ganadaEnUno = (dia) => ({
  totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { 1: 1 }, lastPlayedDay: dia,
});

test("B1 · ganar en Generación I y cambiar de modo no cuenta una victoria en Clásico", async ({ juego, page }) => {
  await juego.entrar("gen1");
  await juego.intentar(await objetivo("gen1"));
  await expect(page.getByText(juego.t.game.progress_status_won, { exact: true }).first()).toBeVisible();
  await juego.cambiarModo();
  // La estadística se escribe en un render posterior: otra interacción real garantiza que ya ocurrió.
  await juego.volverAlHome();
  expect(await juego.estadistica("gen1")).toEqual(ganadaEnUno(DIA));
  await defectoConocido("B1", {
    motivo: "recordGame se dispara con mode nuevo y state anterior (App.jsx:71-75)",
    observar: () => juego.estadistica("classic"),
    correcto: null,
    defectuoso: ganadaEnUno(DIA),
  });
});

test("B2 · ganar en Infinito no suma en las estadísticas de Clásico", async ({ juego, page }) => {
  await juego.entrar("infinite");
  const clave = await juego.leer("pokedleplus:infiniteKey");
  await juego.elegir(objetivoInfinito(clave));
  await expect(page.getByText(juego.t.game.win_title_infinite, { exact: true }).first()).toBeVisible();
  await juego.cambiarModo();
  await juego.volverAlHome();
  await defectoConocido("B2", {
    motivo: "la victoria de Infinito se registra en la clave de Clásico al salir",
    observar: () => juego.estadistica("classic"),
    correcto: null,
    defectuoso: ganadaEnUno(clave),
  });
});

test("B3 · perder no muestra el título de victoria", async ({ juego, page }) => {
  const lista = await erroneos("gen1", 20);
  await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, 19)) });
  await juego.entrar("gen1");
  await juego.intentar(lista[19]);
  await expect(page.getByText(juego.t.game.progress_status_lost, { exact: true }).first()).toBeVisible();
  await defectoConocido("B3", {
    motivo: "SearchPanel muestra game.win_title cuando finished, también al perder",
    observar: async () => ({
      guardadaComoGanada: (await juego.partida("gen1")).won,
      titulosDeVictoria: await page.getByText(juego.t.game.win_title, { exact: true }).count(),
    }),
    correcto: { guardadaComoGanada: false, titulosDeVictoria: 0 },
    defectuoso: { guardadaComoGanada: false, titulosDeVictoria: 1 },
  });
});

test.fixme("B4 · al perder, mostrar la respuesta (decisión funcional pendiente)", async () => {
  // No es una regresión confirmada: el producto debe decidir si revela el objetivo al perder en Adivinar.
});

test("B5 · cambiar de tema en partida recolorea las casillas", async ({ juego, page }) => {
  await juego.entrar("classic");
  await juego.intentar(await objetivo("classic"));
  await juego.revelado();
  const tonos = async () => [...new Set(await juego.filas.first().locator(":scope > div > :first-child")
    .evaluateAll((els) => els.flatMap((e) => String(e.className).match(/(?<=^|\s)bg-emerald-\d+/g) ?? [])))];
  expect(await tonos()).toEqual(["bg-emerald-500"]);
  await page.getByRole("button", { name: "Cambiar a modo oscuro" }).first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await defectoConocido("B5", {
    motivo: "AttemptsTable recibe isDark de otra instancia de useTheme",
    observar: tonos,
    correcto: ["bg-emerald-400"],
    defectuoso: ["bg-emerald-500"],
  });
});

test("B6 · Silueta muestra los avisos (toasts)", async ({ juego, page }) => {
  const [p] = await erroneos("classic", 1);
  await juego.abrirSilueta();
  await juego.intentarSilueta(p);
  await defectoConocido("B6", {
    motivo: "SilhouetteGame no renderiza ToastContainer",
    observar: async () => ({
      etapa: (await juego.partida("silhouette")).stage,
      avisos: await page.getByText(juego.t.silhouette.next_stage_title, { exact: true }).count(),
    }),
    correcto: { etapa: 2, avisos: 1 },
    defectuoso: { etapa: 2, avisos: 0 },
  });
});

test.describe("móvil", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test("B7 · a 375 px, las cabeceras y las filas de Clásico están alineadas", async ({ juego, page }) => {
    const [p] = await erroneos("classic", 1);
    await juego.sembrar({ [clavePartida("classic")]: await partidaGuardada("classic", [p]) });
    await juego.entrar("classic");
    await expect(juego.filas).toHaveCount(1);
    const bordes = (l) => l.locator(":scope > div").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
    await defectoConocido("B7", {
      motivo: "la cabecera usa 2fr y las filas 1.6fr en el primer track: columnas desfasadas",
      // Desfase en px, redondeado, de cada columna: cabecera menos fila.
      observar: async () => {
        const cabecera = await bordes(page.locator("div.whitespace-nowrap").first());
        const fila = await bordes(juego.filas.first());
        return { columnas: [cabecera.length, fila.length], desfase: cabecera.map((x, i) => Math.round(x - fila[i])) };
      },
      correcto: { columnas: [9, 9], desfase: Array(9).fill(0) },
      defectuoso: { columnas: [9, 9], desfase: [0, 0, -12, -25, -35, -49, -61, -71, -82] },
    });
  });
});

test("B8 · compartir desde Estadísticas con partida en curso no dice Perdido", async ({ juego, page }) => {
  const [p] = await erroneos("classic", 1);
  await juego.entrar("classic");
  await juego.intentar(p);
  await juego.abrirEstadisticas();
  await page.getByRole("button", { name: juego.t.game.share }).click();
  await expect.poll(() => juego.copiado()).toBeTruthy();
  const etiqueta = juego.t.game.share_meta.result;
  await defectoConocido("B8", {
    motivo: "onShare usa state.won === false como Perdido aunque la partida siga en curso",
    observar: async () => ({
      terminada: (await juego.partida("classic")).finished,
      linea: (await juego.copiado()).split("\n").find((l) => l.startsWith(etiqueta)) ?? "",
    }),
    correcto: { terminada: false, linea: expect.not.stringContaining(juego.t.game.progress_status_lost) },
    defectuoso: { terminada: false, linea: `${etiqueta}: ${juego.t.game.progress_status_lost} (X/30)` },
  });
});

test("B10 · la racha global se actualiza en el encabezado al ganar", async ({ juego }) => {
  await juego.entrar("gen1");
  await juego.intentar(await objetivo("gen1"));
  await expect.poll(async () => (await juego.stats("gen1"))?.currentStreak).toBe(1);
  await defectoConocido("B10", {
    motivo: "globalStreak se memoriza antes de que el efecto de recordGame escriba las estadísticas",
    observar: () => juego.rachaEncabezado(),
    correcto: 1,
    defectuoso: 0,
  });
});
