// Línea base visual de la UI ACTUAL. No es un diseño aprobado: sirve para detectar cambios no
// intencionales durante la Fase 1. Se generan con `npm run test:visual:actualizar`.
import { fileURLToPath } from "node:url";
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, partidaGuardada } from "../../../apoyo/backend.js";
import { clavePartida } from "../../../apoyo/juego.js";

const CSS_CAPTURA = fileURLToPath(new URL("./captura.css", import.meta.url));
// Tolerancia mínima a propósito: 1 % de la página (el valor anterior) eran miles de píxeles y tapaba cambios reales.
async function captura(page, nombre) {
  // Sin hover ni desplazamiento heredados de la interacción previa.
  await page.mouse.move(0, 0);
  // Rehacer el pintado: una capa pintada durante un cambio de diseño puede quedar con el texto
  // corrido una fracción de píxel, y la misma pantalla daba dos imágenes distintas.
  await page.evaluate(() => {
    const raiz = document.documentElement;
    raiz.style.display = "none";
    void raiz.offsetHeight;
    raiz.style.display = "";
    window.scrollTo(0, 0);
  });
  await expect(page).toHaveScreenshot(`${nombre}.png`, {
    fullPage: true, animations: "disabled", caret: "hide", threshold: 0.02, maxDiffPixels: 20, stylePath: CSS_CAPTURA,
  });
}

const EN_OSCURO = { "pokedleplus:theme": "dark" };
const EN_CLARO = { "pokedleplus:theme": "light" };
const EN_INGLES = { "pokedleplus:locale": "en" };

test.describe("1280 px · oscuro · español", () => {
  test("inicio", async ({ juego, page }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.abrir();
    await expect(page.getByText("2026-03-10").first()).toBeVisible();
    await captura(page, "inicio-1280-oscuro-es");
  });

  test("selector de variantes", async ({ juego, page }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.abrir();
    await juego.abrirVariantes();
    await captura(page, "variantes-1280-oscuro-es");
  });

  test("clásico vacío", async ({ juego, page }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.entrar("classic");
    await captura(page, "clasico-vacio-1280-oscuro-es");
  });

  test("clásico con intentos", async ({ juego, page }) => {
    await juego.sembrar({ ...EN_OSCURO, [clavePartida("classic")]: await partidaGuardada("classic", await erroneos("classic", 3)) });
    await juego.entrar("classic");
    await expect(juego.filas).toHaveCount(3);
    await captura(page, "clasico-intentos-1280-oscuro-es");
  });

  test("victoria", async ({ juego, page }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.entrar("classic");
    await juego.intentar(await objetivo("classic"));
    await expect(page.getByText("¡Ganaste!", { exact: true }).first()).toBeVisible();
    // El aviso es temporal: se captura el estado estable (el confeti se oculta en captura.css).
    await juego.vencerAvisos();
    await expect(juego.avisos).toHaveCount(0, { timeout: 15_000 });
    await captura(page, "victoria-1280-oscuro-es");
  });

  test("derrota", async ({ juego, page }) => {
    const lista = await erroneos("gen1", 20);
    await juego.sembrar({ ...EN_OSCURO, [clavePartida("gen1")]: await partidaGuardada("gen1", lista.slice(0, 19)) });
    await juego.entrar("gen1");
    await juego.intentar(lista[19]);
    await expect(page.getByText(juego.t.game.progress_status_lost, { exact: true }).first()).toBeVisible();
    await juego.vencerAvisos();
    await expect(juego.avisos).toHaveCount(0, { timeout: 15_000 });
    await captura(page, "derrota-1280-oscuro-es");
  });

  test("infinito", async ({ juego, page }) => {
    await juego.sembrar({ ...EN_OSCURO, "pokedleplus:infiniteKey": "inf-linea-base" });
    await juego.entrar("infinite");
    await captura(page, "infinito-1280-oscuro-es");
  });

  test("silueta", async ({ juego, page }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.abrirSilueta();
    await captura(page, "silueta-1280-oscuro-es");
  });

  test("estadísticas", async ({ juego, page }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.entrar("classic");
    await juego.intentar(await objetivo("classic"));
    await juego.revelado();
    await juego.vencerAvisos();
    await expect(juego.avisos).toHaveCount(0, { timeout: 15_000 });
    await juego.abrirEstadisticas();
    await captura(page, "estadisticas-1280-oscuro-es");
  });

  test("carga: intento en curso", async ({ juego, page, api }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.entrar("classic");
    const soltar = api.retener("guess");
    const [p] = await erroneos("classic", 1);
    await juego.elegir(p);
    await expect(page.getByText(juego.t.game.try_busy).first()).toBeVisible();
    await captura(page, "carga-intento-1280-oscuro-es");
    soltar();
  });

  test("error de servidor", async ({ juego, page, api }) => {
    await juego.sembrar(EN_OSCURO);
    await juego.entrar("classic");
    api.responder("guess", 500, { error: "GUESS_FAILED" }, 1);
    const [p] = await erroneos("classic", 1);
    await juego.elegir(p);
    await expect(page.getByText(juego.t.game.try_failed_title).first()).toBeVisible();
    await captura(page, "error-1280-oscuro-es");
  });
});

test.describe("1280 px · claro · inglés", () => {
  test("inicio", async ({ juego, page }) => {
    juego.usarIdioma("en");
    await juego.sembrar({ ...EN_CLARO, ...EN_INGLES });
    await juego.abrir();
    await captura(page, "inicio-1280-claro-en");
  });
  test("clásico con intentos", async ({ juego, page }) => {
    juego.usarIdioma("en");
    await juego.sembrar({ ...EN_CLARO, ...EN_INGLES, [clavePartida("classic")]: await partidaGuardada("classic", await erroneos("classic", 3)) });
    await juego.entrar("classic");
    await expect(juego.filas).toHaveCount(3);
    await captura(page, "clasico-intentos-1280-claro-en");
  });
});

test.describe("375 px · claro · español", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test("inicio", async ({ juego, page }) => {
    await juego.sembrar(EN_CLARO);
    await juego.abrir();
    await captura(page, "inicio-375-claro-es");
  });
  test("clásico con intentos", async ({ juego, page }) => {
    await juego.sembrar({ ...EN_CLARO, [clavePartida("classic")]: await partidaGuardada("classic", await erroneos("classic", 3)) });
    await juego.entrar("classic");
    await expect(juego.filas).toHaveCount(3);
    await captura(page, "clasico-intentos-375-claro-es");
  });
  test("silueta", async ({ juego, page }) => {
    await juego.sembrar(EN_CLARO);
    await juego.abrirSilueta();
    await captura(page, "silueta-375-claro-es");
  });
});

test.describe("768 px · oscuro · español", () => {
  test.use({ viewport: { width: 768, height: 1024 } });
  test("clásico con intentos", async ({ juego, page }) => {
    await juego.sembrar({ ...EN_OSCURO, [clavePartida("classic")]: await partidaGuardada("classic", await erroneos("classic", 3)) });
    await juego.entrar("classic");
    await expect(juego.filas).toHaveCount(3);
    await captura(page, "clasico-intentos-768-oscuro-es");
  });
});
