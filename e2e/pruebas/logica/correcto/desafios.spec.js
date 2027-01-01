import { test, expect } from "@playwright/test";
import { POKEMON, adivinar, erroneos, invocar, modulo, nuevaIp, objetivo, objetivoInfinito } from "../../../apoyo/backend.js";
import { DIA, DIA_SIGUIENTE, MODOS_DIARIOS, SEMILLA_FICTICIA } from "../../../apoyo/entorno.js";

test("el mismo día y modo da siempre el mismo objetivo", async () => {
  for (const modo of MODOS_DIARIOS) {
    expect((await objetivo(modo)).id, modo).toBe((await objetivo(modo)).id);
  }
});

test("el objetivo sale de semilla + día + modo", async () => {
  const { fnv1a } = modulo("shared/gameLogic.cjs");
  // Los ids del pool completo son consecutivos desde 1.
  expect((await objetivo("classic")).id).toBe((fnv1a(`${SEMILLA_FICTICIA}:${DIA}|classic`) % 1025) + 1);
  expect((await objetivo("gen1")).id).toBe((fnv1a(`${SEMILLA_FICTICIA}:${DIA}|gen1`) % 151) + 1);
});

test("los objetivos varían entre días y entre modos de Adivinar", async () => {
  const dias = Array.from({ length: 28 }, (_, i) => `2026-02-${String(i + 1).padStart(2, "0")}`);
  const porDia = await Promise.all(dias.map((d) => objetivo("classic", d)));
  expect(new Set(porDia.map((p) => p.id)).size).toBeGreaterThan(20);
  // Clásico y Gen IX comparten pool pero no desafío.
  const gen9 = await Promise.all(dias.map((d) => objetivo("gen9", d)));
  expect(gen9.filter((p, i) => p.id === porDia[i].id).length).toBeLessThan(5);
});

test("guess y silhouette-target coinciden en el objetivo para el mismo día y modo", async () => {
  for (const modo of MODOS_DIARIOS) {
    const p = await objetivo(modo);
    const { json } = await adivinar(p.id, modo);
    expect(json.comparison.isCorrect, modo).toBe(true);
  }
});

test("un intento erróneo no se marca como acierto y trae las ocho columnas", async () => {
  const [p] = await erroneos("classic", 1);
  const { json } = await adivinar(p.id);
  expect(json.comparison.isCorrect).toBe(false);
  expect(Object.keys(json.comparison.columns).sort())
    .toEqual(["color", "evolution", "gen", "habitat", "height", "type1", "type2", "weight"]);
});

// Valores escritos a mano a partir de las fichas, sin usar compareGuess: si cambia la regla, fallan.
// Objetivo ficticio: rhydon (tierra/roca, terreno áspero, gris, etapa 2, 19 dm, 1200 hg).
test.describe("resultados literales contra rhydon", () => {
  const A = "absent", C = "correct", P = "present", H = "higher", L = "lower";
  for (const [id, nombre, type1, type2, gen, habitat, color, evolution, height, weight] of [
    [25, "pikachu", A, A, C, A, A, C, L, L],
    [74, "geodude", P, P, C, A, A, L, L, L],
    [76, "golem", P, P, C, A, A, H, L, H],
    [111, "rhyhorn", C, C, C, C, C, L, L, L],
    [112, "rhydon", C, C, C, C, C, C, C, C],
  ]) {
    test(nombre, async () => {
      expect((await objetivo("classic")).name).toBe("rhydon");
      const { json } = await adivinar(id);
      expect(json.comparison).toMatchObject({ id, name: nombre, isCorrect: id === 112 });
      expect(json.comparison.columns).toEqual({ type1, type2, gen, habitat, color, evolution, height, weight });
    });
  }
});

test("Infinito (cliente) y el resto de los modos (servidor) comparan igual", () => {
  // Son dos archivos: gameLogic.js llega al navegador y gameLogic.cjs a las funciones.
  const cliente = modulo("shared/gameLogic.js");
  const servidor = modulo("shared/gameLogic.cjs");
  const muestra = POKEMON.filter((p) => p.id % 7 === 0);
  for (const target of muestra) {
    expect(cliente.fnv1a(target.name)).toBe(servidor.fnv1a(target.name));
    expect(muestra.map((guess) => cliente.compareGuess({ target, guess })))
      .toEqual(muestra.map((guess) => servidor.compareGuess({ target, guess })));
  }
});

test.describe("fecha del desafío (Argentina)", () => {
  for (const [ahora, dia] of [
    ["2026-03-11T02:59:59.000Z", DIA],
    ["2026-03-11T03:00:00.000Z", DIA_SIGUIENTE],
    ["2026-01-01T02:30:00.000Z", "2025-12-31"],
  ]) {
    test(`${ahora} corresponde a ${dia}`, async () => {
      const { json } = await invocar("meta", { query: { mode: "classic" }, ahora });
      expect(json).toMatchObject({ dayKey: dia, tz: "America/Argentina/Buenos_Aires", mode: "classic" });
    });
  }
});

test.describe("validación de entradas", () => {
  const [ok] = [25];
  for (const dayKey of ["", "10-03-2026", "2026-02-30", "2026-13-01", "inf-abc"]) {
    test(`fecha inválida "${dayKey}" se rechaza en ambos endpoints`, async () => {
      expect((await adivinar(ok, "classic", dayKey)).estado).toBe(400);
      expect((await invocar("silhouette-target", { query: { dayKey, mode: "classic" } })).estado).toBe(400);
    });
  }
  test("modo o Pokémon inexistentes se rechazan", async () => {
    expect((await adivinar(ok, "gen10")).json.error).toBe("INVALID_MODE");
    expect((await adivinar(1026)).json.error).toBe("INVALID_GUESS_ID");
    expect((await invocar("pokemon", { ruta: "/api/pokemon/abc" })).estado).toBe(400);
  });
  test("guess solo acepta POST", async () => {
    expect((await invocar("guess")).estado).toBe(405);
  });
});

test.describe("límite de pedidos (respaldo en memoria)", () => {
  for (const [nombre, limite, pedir] of [
    ["guess", 30, (ip) => adivinar(25, "classic", DIA, { ip })],
    ["search", 120, (ip) => invocar("search", { query: { q: "pika" }, ip })],
  ]) {
    test(`${nombre} admite ${limite} por minuto y después responde 429`, async () => {
      const ip = nuevaIp();
      for (let i = 0; i < limite; i++) expect((await pedir(ip)).estado).toBe(200);
      const r = await pedir(ip);
      expect(r.estado).toBe(429);
      expect(r.json.error).toBe("RATE_LIMIT_EXCEEDED");
      expect(Number(r.cabeceras["retry-after"])).toBeGreaterThan(0);
      expect((await pedir(nuevaIp())).estado, "otra IP no se ve afectada").toBe(200);
    });
  }
});

test("las respuestas de guess y silhouette-target no se cachean", async () => {
  expect((await adivinar(25)).cabeceras["cache-control"]).toBe("no-store");
  const r = await invocar("silhouette-target", { query: { dayKey: DIA, mode: "classic" } });
  expect(r.cabeceras["cache-control"]).toBe("no-store");
});

test("la semilla nunca aparece en una respuesta", async () => {
  const respuestas = await Promise.all([
    adivinar(25), invocar("meta"), invocar("silhouette-target", { query: { dayKey: DIA } }), adivinar(25, "gen10"),
  ]);
  for (const r of respuestas) expect(r.texto).not.toContain(SEMILLA_FICTICIA);
});

test("Infinito no depende del día ni de la semilla del servidor: cambia con su propia clave", () => {
  expect(objetivoInfinito("inf-uno").id).toBe(objetivoInfinito("inf-uno").id);
  expect(new Set(["inf-a", "inf-b", "inf-c", "inf-d"].map((k) => objetivoInfinito(k).id)).size).toBeGreaterThan(1);
});
