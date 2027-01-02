// Fase 1C: contabilización por identidad, orden cronológico y transición desde los contadores históricos.
import { test, expect } from "@playwright/test";
import { recordGameResult } from "../../../../frontend/src/hooks/useStats.js";
import { syncStats } from "../../../../frontend/src/utils/statistics.js";

const poner = (nombre, valor) => Object.defineProperty(globalThis, nombre, { configurable: true, writable: true, value: valor });
const navegador = Object.getOwnPropertyDescriptor(globalThis, "navigator");
test.afterEach(() => { delete globalThis.localStorage; Object.defineProperty(globalThis, "navigator", navegador); });

const S = (modo) => `pokedleplus:stats:${modo}`;
const R = (modo) => `${S(modo)}:results`;
const V = (modo, id) => `pokedleplus:v1:${id}:${modo}`;
const dia = (n) => `2026-03-${String(n).padStart(2, "0")}`;
const partida = (won, intentos = 2, mas = {}) => ({
  attempts: Array.from({ length: intentos }, (_, i) => ({ id: i + 1 })), finished: true, won, ...mas,
});

/** localStorage en memoria. `fallos.escritura` / `fallos.lectura`: prefijo de clave cuya operación lanza. */
function almacen(inicial = {}) {
  const mapa = new Map(Object.entries(inicial).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const fallos = {};
  const toca = (prefijo, k) => prefijo && k.startsWith(prefijo);
  poner("localStorage", {
    get length() { return mapa.size; },
    key: (i) => [...mapa.keys()][i] ?? null,
    getItem: (k) => { if (toca(fallos.lectura, k)) throw new Error("lectura"); return mapa.get(k) ?? null; },
    setItem: (k, v) => { if (toca(fallos.escritura, k)) throw new Error("cuota"); mapa.set(k, String(v)); },
  });
  return {
    fallos, mapa,
    leer: (k) => JSON.parse(mapa.get(k) ?? "null"),
    poner: (k, v) => mapa.set(k, typeof v === "string" ? v : JSON.stringify(v)),
  };
}
const registrar = async (modo, resultados) => {
  for (const [id, won, intentos = 1] of resultados) await recordGameResult(modo, id, won, intentos);
};
const previa = { totalGames: 5, wins: 5, currentStreak: 5, maxStreak: 5, distribution: { 3: 5 }, lastPlayedDay: dia(9) };

test.describe("identidad", () => {
  test("A, B, A, B cuenta dos partidas", async () => {
    const { leer } = almacen();
    await registrar("gen1", [[dia(9), true], [dia(10), true], [dia(9), true], [dia(10), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 2, wins: 2, currentStreak: 2, maxStreak: 2, lastPlayedDay: dia(10) });
  });
  test("también sobre una base histórica", async () => {
    const { leer } = almacen({ [S("gen1")]: previa });
    await registrar("gen1", [[dia(10), true], [dia(11), false], [dia(10), true], [dia(11), false]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 7, wins: 6, currentStreak: 0, maxStreak: 6 });
  });
  test("Infinito: volver a registrar una partida que no es la última no suma", async () => {
    const { leer } = almacen();
    await registrar("infinite", [["inf-b", true], ["inf-a", true], ["inf-b", true], ["inf-c", false], ["inf-a", true]]);
    expect(leer(S("infinite"))).toMatchObject({ totalGames: 3, wins: 2, currentStreak: 0, maxStreak: 2, lastPlayedDay: "inf-c" });
  });
  test("la misma fecha en dos variantes son dos partidas", async () => {
    const { leer } = almacen();
    await registrar("gen1", [[dia(10), true]]);
    await registrar("gen2", [[dia(10), false]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 1, wins: 1 });
    expect(leer(S("gen2"))).toMatchObject({ totalGames: 1, wins: 0 });
  });
});

test.describe("identidad de las partidas guardadas", () => {
  test("la misma fecha guardada en dos variantes cuenta solo en la suya", async () => {
    const { leer } = almacen({
      [S("gen1")]: previa, [S("gen2")]: previa, [V("gen1", dia(10))]: partida(true, 2),
      [V("gen2", dia(10))]: partida(false, 20), [V("gen2", dia(11))]: partida(true, 4),
    });
    expect(await syncStats(["gen1", "gen2"])).toBe(true);
    expect(leer(R("gen1")).results).toEqual([{ id: dia(10), won: true, attempts: 2 }]);
    expect(leer(R("gen2")).results).toEqual([{ id: dia(10), won: false, attempts: 20 }, { id: dia(11), won: true, attempts: 4 }]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 6, wins: 6, currentStreak: 6 });
    expect(leer(S("gen2"))).toMatchObject({ totalGames: 7, wins: 6, currentStreak: 1 });
  });
  test("dos partidas de Infinito con el mismo desenlace son dos, y recuperarlas otra vez no suma", async () => {
    const { leer, poner: guardar } = almacen();
    await syncStats(["infinite"]);
    for (const id of ["inf-a", "inf-b"]) {
      guardar(V("infinite", id), partida(true, 3));
      await registrar("infinite", [[id, true, 3]]);
    }
    for (let i = 0; i < 2; i++) {
      expect(leer(S("infinite"))).toMatchObject({ totalGames: 2, wins: 2, currentStreak: 2, lastPlayedDay: "inf-b" });
      expect(leer(S("infinite")).distribution[3]).toBe(2);
      expect(await syncStats(["infinite"])).toBe(false);
    }
  });
});

test.describe("orden cronológico", () => {
  const casos = {
    "victoria anterior después de otra posterior": [[[11, true], [10, true]], { currentStreak: 7, maxStreak: 7 }],
    "derrota anterior después de una victoria": [[[11, true], [10, false]], { currentStreak: 1, maxStreak: 5 }],
    "victoria anterior después de una derrota": [[[11, false], [10, true]], { currentStreak: 0, maxStreak: 6 }],
    "varias fuera de orden": [[[14, true], [11, true], [13, false], [10, true], [12, true]], { currentStreak: 1, maxStreak: 8 }],
    "los días sin jugar no la cortan": [[[28, true], [15, true]], { currentStreak: 7, maxStreak: 7 }],
  };
  for (const [nombre, [resultados, racha]] of Object.entries(casos)) {
    test(nombre, async () => {
      const { leer } = almacen({ [S("gen1")]: previa });
      await registrar("gen1", resultados.map(([n, won]) => [dia(n), won]));
      const ultimo = dia(Math.max(...resultados.map(([n]) => n)));
      expect(leer(S("gen1"))).toMatchObject({ totalGames: 5 + resultados.length, ...racha, lastPlayedDay: ultimo });
    });
  }
  test("el resultado no depende del orden de llegada", async () => {
    const resultados = [[dia(10), true], [dia(11), false], [dia(12), true], [dia(13), true]];
    const finales = [];
    for (const orden of [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]]) {
      const { leer } = almacen({ [S("gen1")]: previa });
      await registrar("gen1", orden.map((i) => resultados[i]));
      finales.push(leer(S("gen1")));
    }
    expect(finales[1]).toEqual(finales[0]);
    expect(finales[2]).toEqual(finales[0]);
    expect(finales[0]).toMatchObject({ currentStreak: 2, maxStreak: 6 });
  });
  for (const won of [true, false]) {
    test(`un día anterior a la base histórica (${won ? "victoria" : "derrota"}) suma sin mover la racha`, async () => {
      const { leer } = almacen({ [S("gen1")]: previa });
      await registrar("gen1", [[dia(5), won]]);
      expect(leer(S("gen1"))).toMatchObject({ totalGames: 6, wins: won ? 6 : 5, currentStreak: 5, maxStreak: 5, lastPlayedDay: dia(9) });
    });
  }
});

test.describe("transición", () => {
  test("no cambia nada de lo histórico, ni los intentos que superan el límite actual", async () => {
    const vieja = { ...previa, maxStreak: 9, distribution: { 3: 4, 25: 1 } };
    const { leer } = almacen({ [S("gen1")]: vieja });
    await registrar("gen1", [[dia(10), true, 3]]);
    const s = leer(S("gen1"));
    expect(s).toMatchObject({ totalGames: 6, wins: 6, currentStreak: 6, maxStreak: 9, lastPlayedDay: dia(10) });
    expect(Object.entries(s.distribution).filter(([, n]) => n)).toEqual([["3", 5], ["25", 1]]);
  });
  test("las partidas que ya estaban terminadas no se cuentan de nuevo", async () => {
    const { leer } = almacen({
      [S("gen1")]: previa,
      ...Object.fromEntries([3, 4, 5, 8, 9].map((n) => [V("gen1", dia(n)), partida(true)])),
    });
    await registrar("gen1", [[dia(10), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 6, wins: 6 });
  });
  test("abrir una partida vieja ya terminada tampoco la cuenta", async () => {
    const { leer } = almacen({ [S("gen1")]: previa, [V("gen1", dia(8))]: partida(true) });
    await registrar("gen1", [[dia(10), true], [dia(8), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 6, wins: 6 });
  });
  for (const [nombre, valor] of Object.entries({ "JSON roto": "{roto", nulo: "null", lista: "[1]" })) {
    test(`estadística ilegible (${nombre}): empieza de cero sin inventar resultados`, async () => {
      const { leer } = almacen({ [S("gen1")]: valor, [V("gen1", dia(8))]: partida(true) });
      await registrar("gen1", [[dia(10), true]]);
      expect(leer(S("gen1"))).toMatchObject({ totalGames: 1, wins: 1, currentStreak: 1 });
    });
  }
  test("campos ausentes o inválidos no contagian a los demás", async () => {
    const { leer } = almacen({ [S("gen1")]: { totalGames: 5, wins: "4", currentStreak: null, maxStreak: -3, distribution: { 2: "x", 3: 4, a: 1 } } });
    await registrar("gen1", [[dia(10), true, 2]]);
    const s = leer(S("gen1"));
    expect(s).toMatchObject({ totalGames: 6, wins: 5, currentStreak: 1, maxStreak: 1 });
    expect(Object.entries(s.distribution).filter(([, n]) => n)).toEqual([["2", 1], ["3", 4]]);
  });
});

test.describe("recuperación", () => {
  test("una partida posterior a lo último contado que quedó sin contar se recupera en su orden", async () => {
    const { leer } = almacen({ [S("gen1")]: previa, [V("gen1", dia(10))]: partida(false, 20) });
    await registrar("gen1", [[dia(11), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 7, wins: 6, currentStreak: 1, maxStreak: 5 });
  });
  test("si falló la escritura, el resultado se recupera con el siguiente", async () => {
    const { leer, fallos, poner: guardar } = almacen({ [S("gen1")]: previa });
    guardar(V("gen1", dia(10)), partida(true, 4));
    fallos.escritura = S("gen1");
    expect(await recordGameResult("gen1", dia(10), true, 4)).toBeNull();
    expect(leer(S("gen1"))).toEqual(previa);
    fallos.escritura = null;
    await registrar("gen1", [[dia(11), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 7, wins: 7, currentStreak: 7, distribution: { 1: 1, 3: 5, 4: 1 } });
  });
  test("una lectura que falla no escribe ni cuenta", async () => {
    for (const lectura of [S("gen1"), "pokedleplus:v1:"]) {
      const { mapa, fallos } = almacen({ [S("gen1")]: previa, [V("gen1", dia(10))]: partida(true) });
      const antes = [...mapa];
      fallos.lectura = lectura;
      expect(await recordGameResult("gen1", dia(10), true, 2)).toBeNull();
      expect([...mapa]).toEqual(antes);
    }
  });
  test("si cambió el final guardado, la estadística lo sigue sin sumar otra partida", async () => {
    const { leer, poner: guardar } = almacen({ [S("gen1")]: previa, [V("gen1", dia(10))]: partida(true, 4) });
    await registrar("gen1", [[dia(10), true, 4], [dia(11), true]]);
    guardar(V("gen1", dia(10)), partida(false, 20));
    await registrar("gen1", [[dia(10), false, 20]]);
    const s = leer(S("gen1"));
    expect(s).toMatchObject({ totalGames: 7, wins: 6, currentStreak: 1, maxStreak: 5 });
    expect(s.distribution[4]).toBe(0);
  });
});

test.describe("convivencia con una versión anterior", () => {
  const vieja = (s, mas) => ({ ...s, ...mas });
  test("lo que contó y guardó la otra versión suma una sola vez", async () => {
    const { leer, poner: guardar } = almacen({ [S("gen1")]: previa });
    await registrar("gen1", [[dia(10), true]]);
    // La versión anterior guarda la partida y reescribe solo sus seis campos.
    guardar(V("gen1", dia(11)), partida(true, 2));
    guardar(S("gen1"), vieja(leer(S("gen1")), { totalGames: 7, wins: 7, currentStreak: 7, maxStreak: 7, distribution: { 1: 1, 2: 1, 3: 5 }, lastPlayedDay: dia(11) }));
    await registrar("gen1", [[dia(12), true], [dia(10), true], [dia(11), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8, lastPlayedDay: dia(12) });
  });
  test("lo que contó sin dejar la partida no se pierde", async () => {
    const { leer, poner: guardar } = almacen({ [S("gen1")]: previa });
    await registrar("gen1", [[dia(10), true]]);
    guardar(S("gen1"), vieja(leer(S("gen1")), { totalGames: 7, wins: 7, currentStreak: 7, maxStreak: 7, distribution: { 1: 1, 2: 1, 3: 5 }, lastPlayedDay: dia(11) }));
    await registrar("gen1", [[dia(12), true], [dia(11), true], [dia(10), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8 });
    expect(leer(S("gen1")).distribution).toMatchObject({ 1: 2, 2: 1, 3: 5 });
  });
  test("una escritura atrasada con menos partidas no borra lo contado", async () => {
    const { leer, poner: guardar } = almacen({ [S("gen1")]: previa });
    await registrar("gen1", [[dia(10), true], [dia(11), true]]);
    guardar(S("gen1"), vieja(previa, { totalGames: 6, wins: 6, currentStreak: 6, maxStreak: 6, lastPlayedDay: dia(10) }));
    await registrar("gen1", [[dia(12), true]]);
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 8, wins: 8, currentStreak: 8 });
  });
});

test.describe("la versión anterior terminó varias partidas antes de una sola sincronización", () => {
  const sinCeros = (s) => ({ ...s, distribution: Object.fromEntries(Object.entries(s.distribution).filter(([, n]) => n)) });
  const seis = (modo, ultimo) => ({ [S(modo)]: { ...previa, lastPlayedDay: ultimo } });
  const casos = {
    "dos victorias": ["gen1", [[dia(11), true, 2], [dia(12), true, 4]], { totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8, distribution: { 1: 1, 2: 1, 3: 5, 4: 1 } }],
    "derrota y victoria": ["gen1", [[dia(11), false, 20], [dia(12), true, 4]], { totalGames: 8, wins: 7, currentStreak: 1, maxStreak: 6, distribution: { 1: 1, 3: 5, 4: 1 } }],
    "victoria y derrota": ["gen1", [[dia(11), true, 2], [dia(12), false, 20]], { totalGames: 8, wins: 7, currentStreak: 0, maxStreak: 7, distribution: { 1: 1, 2: 1, 3: 5 } }],
    "tres partidas": ["gen1", [[dia(11), true, 2], [dia(12), true, 2], [dia(13), true, 2]], { totalGames: 9, wins: 9, currentStreak: 9, maxStreak: 9, distribution: { 1: 1, 2: 3, 3: 5 } }],
    "dos de Infinito": ["infinite", [["inf-b", true, 2], ["inf-c", true, 4]], { totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8, distribution: { 1: 1, 2: 1, 3: 5, 4: 1 } }],
    "dos de Infinito con una derrota": ["infinite", [["inf-b", false, 20], ["inf-c", true, 4]], { totalGames: 8, wins: 7, currentStreak: 1, maxStreak: 6, distribution: { 1: 1, 3: 5, 4: 1 } }],
  };
  for (const [nombre, [modo, nuevas, final]] of Object.entries(casos)) {
    test(nombre, async () => {
      const primera = modo === "infinite" ? "inf-a" : dia(10);
      const { leer, poner: guardar } = almacen(seis(modo, modo === "infinite" ? "inf-0" : dia(9)));
      await registrar(modo, [[primera, true]]);
      for (const [id, won, intentos] of nuevas) guardar(V(modo, id), partida(won, intentos));
      const esperada = { ...final, lastPlayedDay: nuevas.at(-1)[0] };
      guardar(S(modo), esperada);
      for (let i = 0; i < 2; i++) {
        await syncStats([modo]);
        expect(sinCeros(leer(S(modo)))).toEqual(esperada);
        expect(leer(R(modo)).results.map((r) => r.id)).toEqual([primera, ...nuevas.map(([id]) => id)]);
      }
      // Abrirlas después tampoco suma.
      await registrar(modo, nuevas);
      expect(sinCeros(leer(S(modo)))).toEqual(esperada);
    });
  }
  test("una guardada y otra que no quedó: cada una suma una vez", async () => {
    const { leer, poner: guardar } = almacen(seis("gen1", dia(9)));
    await registrar("gen1", [[dia(10), true]]);
    guardar(V("gen1", dia(11)), partida(true, 2));
    guardar(S("gen1"), { totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8, distribution: { 1: 1, 2: 1, 3: 5, 4: 1 }, lastPlayedDay: dia(12) });
    await syncStats(["gen1"]);
    await registrar("gen1", [[dia(13), true]]);
    expect(sinCeros(leer(S("gen1")))).toEqual({ totalGames: 9, wins: 9, currentStreak: 9, maxStreak: 9, distribution: { 1: 2, 2: 1, 3: 5, 4: 1 }, lastPlayedDay: dia(13) });
  });
  test("lo absorbido nunca suma más victorias que partidas", async () => {
    const { leer, poner: guardar } = almacen(seis("gen1", dia(9)));
    await registrar("gen1", [[dia(10), true]]);
    // Una derrota que la copia no contó, y dos victorias contadas que no dejaron la partida.
    guardar(V("gen1", dia(11)), partida(false, 20));
    guardar(S("gen1"), { totalGames: 8, wins: 8, currentStreak: 8, maxStreak: 8, distribution: { 1: 1, 2: 1, 3: 5, 4: 1 }, lastPlayedDay: dia(13) });
    await syncStats(["gen1"]);
    const s = leer(S("gen1"));
    expect(s).toMatchObject({ totalGames: 8, wins: 7 });
    expect(Object.values(s.distribution).reduce((a, b) => a + b, 0)).toBe(7);
  });
});

test.describe("primera inicialización sin registro ni estadística", () => {
  test("lo terminado desde que existen las estadísticas se recupera: sin copia, nunca se contó", async () => {
    const { leer } = almacen({ [V("gen1", dia(10))]: partida(true, 2), [V("gen1", dia(11))]: partida(false, 20), [V("gen1", dia(12))]: partida(true, 3) });
    for (let i = 0; i < 2; i++) {
      await syncStats(["gen1"]);
      expect(leer(S("gen1"))).toMatchObject({ totalGames: 3, wins: 2, currentStreak: 1, maxStreak: 1, lastPlayedDay: dia(12) });
    }
  });
  test("lo anterior a las estadísticas, y el día en que aparecieron, no se reconstruye", async () => {
    const { leer } = almacen({
      [V("gen1", "2026-01-10")]: partida(true), [V("gen1", "2026-01-27")]: partida(true), [V("gen1", "2026-01-28")]: partida(true),
      [V("gen2", "2026-01-27")]: partida(true),
    });
    await syncStats(["gen1", "gen2"]);
    expect(leer(R("gen1"))).toMatchObject({ before: ["2026-01-10", "2026-01-27"], results: [{ id: "2026-01-28" }] });
    expect(leer(S("gen1"))).toMatchObject({ totalGames: 1, wins: 1 });
    expect(leer(S("gen2"))).toBeNull();
  });
  test("Infinito también se recupera: nació con estadísticas", async () => {
    const { leer } = almacen({ [V("infinite", "inf-a")]: partida(true, 2), [V("infinite", "inf-b")]: partida(true, 3) });
    await syncStats(["infinite"]);
    expect(leer(S("infinite"))).toMatchObject({ totalGames: 2, wins: 2, currentStreak: 2 });
  });
  test("si hubo una estadística o un registro y no se entiende, no se recuenta", async () => {
    for (const clave of [S("gen1"), R("gen1")]) {
      const { leer } = almacen({ [clave]: "{roto", [V("gen1", dia(10))]: partida(true) });
      await syncStats(["gen1"]);
      expect(leer(R("gen1")), clave).toMatchObject({ before: [dia(10)], results: [] });
    }
  });
});

test("el registro dañado se rehace desde la estadística, sin recontar las partidas guardadas", async () => {
  const { leer, poner: guardar } = almacen({ [S("gen1")]: previa, [V("gen1", dia(10))]: partida(true), [V("gen1", dia(11))]: partida(true) });
  await registrar("gen1", [[dia(10), true], [dia(11), true]]);
  for (const roto of ["{roto", "[]", '{"results":[]}', '{"base":{},"results":[],"before":3}']) {
    guardar(R("gen1"), roto);
    await registrar("gen1", [[dia(10), true], [dia(11), true]]);
    expect(leer(S("gen1")), roto).toMatchObject({ totalGames: 7, wins: 7, currentStreak: 7 });
  }
});
