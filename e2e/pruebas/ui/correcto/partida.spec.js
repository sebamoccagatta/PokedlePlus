import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, objetivoInfinito, partidaGuardada } from "../../../apoyo/backend.js";
import { clavePartida } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";

test.describe("partida en Clásico", () => {
  test("elegir un Pokémon envía exactamente un intento con el formato esperado", async ({ juego, api }) => {
    const [p] = await erroneos("classic", 1);
    await juego.entrar("classic");
    await juego.intentar(p);
    expect(api.de("guess")).toHaveLength(1);
    expect(api.de("guess")[0].cuerpo).toEqual({ guessId: p.id, dayKey: DIA, mode: "classic" });
    await expect(juego.filas.first()).toContainText(p.name);
  });

  test("acertar muestra la victoria y registra la estadística", async ({ juego, page }) => {
    const p = await objetivo("classic");
    await juego.entrar("classic");
    await juego.intentar(p);
    await expect(page.getByText("¡Ganaste!", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(juego.t.game.progress_status_won, { exact: true }).first()).toBeVisible();
    await expect.poll(() => juego.stats("classic")).toMatchObject({
      totalGames: 1, wins: 1, currentStreak: 1, maxStreak: 1, distribution: { 1: 1 },
    });
  });

  test("elegir de nuevo un Pokémon ya probado avisa y no envía pedido", async ({ juego, api, page }) => {
    const [p] = await erroneos("classic", 1);
    await juego.entrar("classic");
    await juego.intentar(p);
    await juego.buscar(p);
    await juego.opcion(p).click();
    await expect(page.getByText(juego.t.game.already_tried_title).first()).toBeVisible();
    expect(api.de("guess")).toHaveLength(1);
  });

  test("una partida ganada sigue terminada al recargar", async ({ juego, page }) => {
    const p = await objetivo("classic");
    await juego.entrar("classic");
    await juego.intentar(p);
    await page.reload();
    await juego.reanudar("classic");
    await expect(juego.buscador).toBeDisabled();
    await expect(page.getByText(juego.t.game.progress_status_won, { exact: true }).first()).toBeVisible();
  });

  test("recargar a mitad de partida conserva los intentos", async ({ juego, page }) => {
    const previos = await erroneos("classic", 2);
    await juego.sembrar({ [clavePartida("classic")]: await partidaGuardada("classic", previos) });
    await juego.entrar("classic");
    await expect(juego.filas).toHaveCount(2);
    await page.reload();
    await juego.reanudar("classic");
    await expect(juego.filas).toHaveCount(2);
  });

  test("cada variante guarda su propia partida", async ({ juego }) => {
    const [a] = await erroneos("classic", 1);
    const [b] = await erroneos("gen1", 1);
    await juego.entrar("classic");
    await juego.intentar(a);
    await juego.cambiarModo();
    await juego.elegirModo("gen1");
    await juego.intentar(b);
    await juego.cambiarModo();
    await juego.elegirModo("classic");
    await expect(juego.filas).toHaveCount(1);
    await expect(juego.filas.first()).toContainText(a.name);
  });
});

test.describe("derrota", () => {
  test("agotar los intentos de Generación I termina la partida como perdida", async ({ juego, page }) => {
    const lista = await erroneos("gen1", 20);
    await juego.sembrar({ [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, 19)) });
    await juego.entrar("gen1");
    await juego.intentar(lista[19]);
    await expect(page.getByText(juego.t.game.progress_status_lost, { exact: true }).first()).toBeVisible();
    await expect.poll(() => juego.stats("gen1")).toMatchObject({ totalGames: 1, wins: 0, currentStreak: 0 });
    expect((await juego.partida("gen1")).finished).toBe(true);
  });
});

test.describe("errores de red", () => {
  test("un corte de red muestra error y permite reintentar", async ({ juego, api, page }) => {
    const [p] = await erroneos("classic", 1);
    await juego.entrar("classic");
    api.cortarRed("guess", 1);
    await juego.elegir(p);
    await expect(page.getByText(juego.t.game.try_failed_title).first()).toBeVisible();
    await expect(juego.filas).toHaveCount(0);
    await juego.intentar(p);
    await expect(juego.filas).toHaveCount(1);
  });

  test("un 429 se informa al jugador y se puede reintentar", async ({ juego, api, page }) => {
    const [p] = await erroneos("classic", 1);
    await juego.entrar("classic");
    api.responder("guess", 429, { error: "RATE_LIMIT_EXCEEDED", message: "Too many requests" }, 1);
    await juego.elegir(p);
    await expect(page.getByText(/RATE_LIMIT_EXCEEDED/).first()).toBeVisible();
    await juego.intentar(p);
    await expect(juego.filas).toHaveCount(1);
  });
});

test.describe("teclado e Infinito", () => {
  test("'/' enfoca el buscador y Enter elige la opción resaltada", async ({ juego, page, api }) => {
    const [p] = await erroneos("classic", 1);
    await juego.entrar("classic");
    await page.keyboard.press("/");
    await expect(juego.buscador).toBeFocused();
    await juego.buscador.fill(p.name);
    await expect(juego.opcion(p)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(juego.filas).toHaveCount(1);
    expect(api.de("guess")[0].cuerpo.guessId).toBe(p.id);
  });

  test("Infinito: NUEVO JUEGO cambia el desafío y limpia los intentos", async ({ juego, page }) => {
    await juego.entrar("infinite");
    const clave1 = await juego.leer("pokedleplus:infiniteKey");
    await juego.elegir(objetivoInfinito(clave1));
    await expect(page.getByText(juego.t.game.win_title_infinite, { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: juego.t.game.new_game }).click();
    expect(await juego.leer("pokedleplus:infiniteKey")).not.toBe(clave1);
    await expect(juego.filas).toHaveCount(0);
  });
});
