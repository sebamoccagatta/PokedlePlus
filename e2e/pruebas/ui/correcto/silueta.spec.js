import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, objetivo, partidaGuardada } from "../../../apoyo/backend.js";
import { DIA } from "../../../apoyo/entorno.js";

test("un acierto en Silueta muestra el estado ganado", async ({ juego, api, page }) => {
  const p = await objetivo("classic");
  await juego.abrirSilueta();
  await juego.intentarSilueta(p);
  await expect(page.getByText(juego.t.silhouette.result_won)).toBeVisible();
  expect(api.de("guess").at(-1).cuerpo).toEqual({ guessId: p.id, dayKey: DIA, mode: "classic" });
});

test("un fallo avanza a la etapa siguiente", async ({ juego, page }) => {
  const [p] = await erroneos("classic", 1);
  await juego.abrirSilueta();
  await juego.intentarSilueta(p);
  await expect(page.getByText(`${juego.t.silhouette.stage_label} 2/5`)).toBeVisible();
});

test("cinco fallos terminan en derrota y revelan el Pokémon del día", async ({ juego, page }) => {
  const objetivoDelDia = await objetivo("classic");
  const fallos = await erroneos("classic", 5);
  await juego.abrirSilueta();
  for (const p of fallos) await juego.intentarSilueta(p);
  await expect(page.getByText(juego.t.silhouette.result_lost)).toBeVisible();
  await expect(page.getByText(objetivoDelDia.name, { exact: true })).toBeVisible();
});

test("la etapa y los intentos sobreviven a una recarga", async ({ juego, page }) => {
  const [p] = await erroneos("classic", 1);
  await juego.abrirSilueta();
  await juego.intentarSilueta(p);
  await page.reload();
  await juego.abrirSilueta();
  await expect(page.getByText(`${juego.t.silhouette.stage_label} 2/5`)).toBeVisible();
  await expect(juego.intentosSilueta()).toHaveCount(1);
});

test("repetir un Pokémon en Silueta no envía otro pedido", async ({ juego, api }) => {
  const [p] = await erroneos("classic", 1);
  await juego.abrirSilueta();
  await juego.intentarSilueta(p);
  await juego.elegirEnSilueta(p);
  await juego.probarSilueta();
  expect(api.de("guess")).toHaveLength(1);
});
