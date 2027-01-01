import { test, expect } from "../../../apoyo/fixtures.js";
import { TEXTOS } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";

test("el Home muestra el día, los juegos activos y el próximo juego deshabilitado", async ({ juego, page }) => {
  await juego.abrir();
  await expect(page.getByText(DIA).first()).toBeVisible();
  await expect(page.getByRole("button", { name: `${juego.t.home.daily_games.active_title} · ${juego.t.home.daily_games.play_now}` })).toBeVisible();
  await expect(page.getByRole("button", { name: `${juego.t.home.daily_games.silhouette_title} · ${juego.t.home.daily_games.play_now}` })).toBeVisible();
  await expect(page.getByText(juego.t.home.daily_games.soon)).toBeVisible();
});

test("el selector de variantes ofrece Clásico, nueve generaciones e Infinito", async ({ juego }) => {
  await juego.abrir();
  await juego.abrirVariantes();
  for (const modo of ["classic", "gen1", "gen2", "gen3", "gen4", "gen5", "gen6", "gen7", "gen8", "gen9", "infinite"]) {
    await expect(juego.tarjeta(modo), modo).toBeVisible();
  }
});

test("cambiar de variante conserva el encabezado y el modo elegido", async ({ juego, page }) => {
  await juego.entrar("gen1");
  await expect(page.locator("header")).toContainText("gen1");
  await juego.cambiarModo();
  await juego.elegirModo("gen2");
  await expect(page.locator("header")).toContainText("gen2");
});

test("el modo Silueta arranca en la etapa 1 sin intentos", async ({ juego, page }) => {
  await juego.abrir();
  await juego.abrirSilueta();
  await expect(page.getByText(`${juego.t.silhouette.stage_label} 1/5`)).toBeVisible();
  await expect(page.getByText(juego.t.silhouette.attempts_empty)).toBeVisible();
});

test("el tema oscuro se aplica y se recuerda al recargar", async ({ juego, page }) => {
  await juego.abrir();
  await page.getByRole("button", { name: "Cambiar a modo oscuro" }).first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("el idioma se cambia y se recuerda al recargar", async ({ juego, page }) => {
  await juego.abrir();
  await page.getByRole("combobox", { name: juego.t.language.select }).selectOption("en");
  await expect(page.getByText(TEXTOS.en.home.hero.title)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: TEXTOS.en.language.select })).toHaveValue("en");
});
