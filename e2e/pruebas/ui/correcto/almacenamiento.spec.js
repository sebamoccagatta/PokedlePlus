// Compatibilidad de la partida guardada: qué se recupera, qué se ignora y qué no se toca nunca.
import { test, expect } from "../../../apoyo/fixtures.js";
import { erroneos, intentoGuardado, objetivoInfinito, partidaGuardada, POKEMON } from "../../../apoyo/backend.js";
import { clavePartida, claveStats } from "../../../apoyo/juego.js";
import { DIA } from "../../../apoyo/entorno.js";
import { CLAVE_SIN_ESCRITOR, LIMITE_ORIGINAL, claveSinModo, perdidaConLimiteOriginal } from "../../../apoyo/historico.js";

const ids = (partida) => partida.attempts.map((x) => x.id);

test("las claves anteriores no se cargan en ninguna partida, y jugar no las modifica", async ({ juego, page }) => {
  const [a, b, c] = await erroneos("classic", 3);
  const sinModo = JSON.stringify(await partidaGuardada("classic", [a]));
  const sinEscritor = JSON.stringify(await partidaGuardada("classic", [b]));
  await juego.sembrar({ [claveSinModo()]: sinModo, [CLAVE_SIN_ESCRITOR]: sinEscritor });
  await juego.entrar("classic");
  await expect(juego.filas).toHaveCount(0);
  await juego.intentar(c);
  expect(ids(await juego.partida("classic"))).toEqual([c.id]);
  await juego.cambiarModo();
  await juego.elegirModo("gen1");
  await expect(juego.filas).toHaveCount(0);
  const crudo = (k) => page.evaluate((x) => localStorage.getItem(x), k);
  expect(await crudo(claveSinModo())).toBe(sinModo);
  expect(await crudo(CLAVE_SIN_ESCRITOR)).toBe(sinEscritor);
});

test("la app no crea las claves anteriores", async ({ juego, page }) => {
  const [a] = await erroneos("classic", 1);
  await juego.entrar("classic");
  await juego.intentar(a);
  const claves = await page.evaluate(() => Object.keys(localStorage));
  expect(claves).toContain(clavePartida("classic"));
  expect(claves).not.toContain(claveSinModo());
  expect(claves).not.toContain(CLAVE_SIN_ESCRITOR);
});

test("Infinito: una partida perdida con el límite anterior sigue terminada", async ({ juego }) => {
  // Infinito no vence por día: es la única variante donde una partida vieja puede seguir abierta.
  const clave = "inf-antigua";
  const lista = POKEMON.filter((p) => p.id !== objetivoInfinito(clave).id);
  const guardada = await perdidaConLimiteOriginal("classic", lista, DIA);
  guardada.dayKey = clave;
  await juego.sembrar({ "pokedleplus:infiniteKey": clave, [clavePartida("infinite", clave)]: guardada });
  await juego.entrar("infinite");
  await expect(juego.filas).toHaveCount(LIMITE_ORIGINAL);
  await expect(juego.buscador).toBeDisabled();
  expect(await juego.partida("infinite", clave)).toEqual(guardada);
});

test("una partida abierta que ya superó el límite vigente se cierra sin perder intentos", async ({ juego }) => {
  // 2343115 bajó Gen I–V de 30 a 20 intentos.
  const guardada = await partidaGuardada("gen1", await erroneos("gen1", 22));
  await juego.sembrar({ [clavePartida("gen1")]: guardada });
  await juego.entrar("gen1");
  await expect(juego.buscador).toBeDisabled();
  expect(await juego.partida("gen1")).toEqual({ ...guardada, finished: true });
});

test("un intento guardado sin campos opcionales se muestra y se conserva", async ({ juego }) => {
  const [a, b] = await erroneos("gen1", 2);
  const { id, name, columns } = await intentoGuardado(a, "gen1");
  await juego.sembrar({ [clavePartida("gen1")]: { attempts: [{ id, name, columns }] } });
  await juego.entrar("gen1");
  await expect(juego.filas).toHaveCount(1);
  await juego.intentar(b);
  expect(await juego.partida("gen1")).toMatchObject({ dayKey: DIA, finished: false, won: false, attempts: [{ id: b.id }, { id, name, columns }] });
});

for (const [nombre, valor] of Object.entries({
  "JSON roto": "{roto", nulo: "null", lista: "[]", texto: '"x"', "sin intentos": '{"dayKey":"2026-03-10"}', "intentos no lista": '{"attempts":{"0":1}}',
})) {
  test(`guardado inválido (${nombre}): partida vacía, no se reescribe al entrar y se puede jugar`, async ({ juego, page }) => {
    const [a] = await erroneos("gen1", 1);
    const previa = { totalGames: 4, wins: 3, currentStreak: 2, maxStreak: 3, distribution: { 2: 3 }, lastPlayedDay: "2026-03-09" };
    await juego.sembrar({ [clavePartida("gen1")]: valor, [claveStats("gen1")]: previa });
    await juego.entrar("gen1");
    await expect(juego.filas).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), clavePartida("gen1"))).toBe(valor);
    await juego.intentar(a);
    expect(ids(await juego.partida("gen1"))).toEqual([a.id]);
    expect(await juego.estadistica("gen1")).toEqual(previa);
  });
}
