// Reglas de persistencia con un almacenamiento instrumentado: intercalaciones que el navegador no deja elegir.
import { test, expect } from "@playwright/test";
import { applyAttempts, commitProgress, parseProgress, readProgress, reconcile, settleProgress } from "../../../../frontend/src/utils/gameProgress.js";
import { readJson, updateJson } from "../../../../frontend/src/utils/persistence.js";
import { recordGameResult } from "../../../../frontend/src/hooks/useStats.js";

const MAX = 4;
const CLAVE = "partida";
const entrada = { key: CLAVE, max: MAX, parse: (raw) => parseProgress(raw, MAX), build: (p) => ({ dayKey: "d", ...p }) };
const fallo = (id) => ({ id, isCorrect: false });
const acierto = (id) => ({ id, isCorrect: true });
const avance = (...intentos) => applyAttempts(parseProgress(null, MAX), intentos, MAX);
const ids = (p) => p.attempts.map((a) => a.id);

const poner = (nombre, valor) => Object.defineProperty(globalThis, nombre, { configurable: true, writable: true, value: valor });
const navegador = Object.getOwnPropertyDescriptor(globalThis, "navigator");
test.afterEach(() => { delete globalThis.localStorage; Object.defineProperty(globalThis, "navigator", navegador); });

/** Almacenamiento compartido en el que cada pestaña puede tener una copia atrasada. */
function compartido(inicial) {
  const real = new Map(inicial ? [[CLAVE, JSON.stringify(inicial)]] : []);
  const pestana = () => {
    let copia = new Map(real);
    return {
      actualizar: () => { copia = new Map(real); },
      usar() { poner("localStorage", { getItem: (k) => copia.get(k) ?? null, setItem: (k, v) => { copia.set(k, v); real.set(k, v); } }); },
    };
  };
  return { pestana, guardado: () => JSON.parse(real.get(CLAVE) ?? "null") };
}
/** Web Locks mínimo: una cola por nombre. */
function candados() {
  const colas = new Map();
  const activos = { ahora: 0, maximo: 0, nombres: [] };
  poner("navigator", { locks: { request: (nombre, _o, fn) => {
    activos.nombres.push(nombre);
    const turno = (colas.get(nombre) ?? Promise.resolve()).then(async () => {
      activos.maximo = Math.max(activos.maximo, ++activos.ahora);
      try { return await fn(); } finally { activos.ahora--; }
    });
    colas.set(nombre, turno.catch(() => {}));
    return turno;
  } } });
  return activos;
}

test.describe("reglas para combinar", () => {
  test("lo guardado manda si incluye todo lo que la pestaña conocía", () => {
    const guardado = avance(fallo(1), fallo(2));
    expect(reconcile(guardado, avance(fallo(1)), MAX)).toBe(guardado);
    expect(reconcile(guardado, null, MAX)).toBe(guardado);
  });
  test("si le falta algo ya guardado, se repone antes de lo desconocido y sin exceder el límite", () => {
    expect(ids(reconcile(avance(fallo(1), fallo(3)), avance(fallo(1), fallo(2)), MAX))).toEqual([3, 2, 1]);
    const lleno = reconcile(avance(fallo(4), fallo(5)), avance(fallo(1), fallo(2), fallo(3)), MAX);
    expect(ids(lleno)).toEqual([4, 3, 2, 1]);
    expect(lleno).toMatchObject({ finished: true, won: false });
  });
  test("una partida terminada no se reabre ni recibe intentos", () => {
    const ganada = avance(fallo(1), acierto(9));
    expect(reconcile(avance(fallo(1), fallo(2)), ganada, MAX)).toBe(ganada);
    expect(reconcile(ganada, avance(fallo(1), fallo(2)), MAX)).toBe(ganada);
    expect(applyAttempts(ganada, [fallo(5)], MAX)).toEqual(ganada);
    const perdida = avance(fallo(1), fallo(2), fallo(3), fallo(4));
    expect(applyAttempts(perdida, [acierto(9)], MAX)).toEqual(perdida);
  });
  test("un Pokémon repetido ocupa un solo intento", () => {
    const uno = avance(fallo(1));
    expect(applyAttempts(uno, [fallo(1)], MAX)).toEqual(uno);
    expect(ids(applyAttempts(uno, [fallo(2), fallo(1), fallo(2)], MAX))).toEqual([2, 1]);
    // Los repetidos no consumen el límite.
    const casi = avance(fallo(1), fallo(2), fallo(3));
    expect(applyAttempts(casi, [fallo(1), fallo(2), fallo(3)], MAX)).toEqual(casi);
    // El que conocían las dos pestañas no se duplica al reponer.
    expect(ids(reconcile(avance(fallo(2), fallo(3)), avance(fallo(1), fallo(2)), MAX))).toEqual([3, 2, 1]);
  });
  test("datos incompletos: se ignora lo inválido, y ganada implica terminada", () => {
    expect(parseProgress({ attempts: [null, 3, {}, { id: 7 }] }, MAX)).toEqual({ attempts: [{ id: 7 }], won: false, finished: false });
    expect(parseProgress({ won: true, attempts: [] }, MAX).finished).toBe(true);
    expect(parseProgress({ attempts: { 0: 1 } }, MAX).attempts).toEqual([]);
  });
});

test.describe("escritura", () => {
  test("cada clave usa su candado y las secciones de una misma clave no se superponen", async () => {
    const almacen = compartido();
    almacen.pestana().usar();
    const activos = candados();
    await Promise.all([1, 2, 3].map((n) => commitProgress(entrada, null, [fallo(n)])));
    expect(activos.maximo).toBe(1);
    expect(new Set(activos.nombres)).toEqual(new Set([`lock:${CLAVE}`]));
    expect(ids(almacen.guardado())).toEqual([3, 2, 1]);
  });

  test("copia atrasada: el intento pisado se repone cuando la pestaña se entera", async () => {
    const almacen = compartido();
    const [a, b] = [almacen.pestana(), almacen.pestana()];
    a.usar();
    const deA = await commitProgress(entrada, null, [fallo(1)]);
    b.usar(); // todavía no ve lo que escribió A
    await commitProgress(entrada, null, [fallo(2)]);
    expect(ids(almacen.guardado())).toEqual([2]);
    a.actualizar(); a.usar();
    const leido = readProgress(entrada, deA.progress, []);
    expect(leido.stale).toBe(true);
    await commitProgress(entrada, deA.progress, []);
    expect(ids(almacen.guardado())).toEqual([2, 1]);
    b.actualizar(); b.usar();
    expect(readProgress(entrada, avance(fallo(2)), []).stale).toBe(false);
  });

  test("el mismo Pokémon desde dos pestañas: se guarda el primero y el segundo se rechaza sin escribir", async () => {
    const mapa = new Map();
    let escrituras = 0;
    poner("localStorage", { getItem: (k) => mapa.get(k) ?? null, setItem: (k, v) => { escrituras++; mapa.set(k, v); } });
    candados();
    const [a, b] = await Promise.all([1, 2].map(() => commitProgress(entrada, avance(), [fallo(7)])));
    expect(a).toMatchObject({ saved: true, accepted: true });
    expect(b).toMatchObject({ saved: true, accepted: false });
    expect(ids(b.progress)).toEqual([7]);
    expect(ids(JSON.parse(mapa.get(CLAVE)))).toEqual([7]);
    expect(escrituras).toBe(1);
  });

  test("un intento sin guardar que otra pestaña ya guardó no se agrega de nuevo", async () => {
    const almacen = compartido(avance(fallo(1), fallo(2)));
    almacen.pestana().usar();
    const r = await commitProgress(entrada, avance(fallo(1)), [fallo(2), fallo(3)]);
    expect(r).toMatchObject({ saved: true, accepted: true, closed: false });
    expect(ids(almacen.guardado())).toEqual([3, 2, 1]);
  });

  test("solo quien termina la partida informa que la cerró", async () => {
    compartido().pestana().usar();
    const gana = await commitProgress(entrada, null, [acierto(9)]);
    expect(gana).toMatchObject({ saved: true, accepted: true, closed: true });
    expect(await commitProgress(entrada, null, [acierto(9)])).toMatchObject({ saved: true, accepted: false, closed: false });
    expect(await commitProgress(entrada, gana.progress, [])).toMatchObject({ accepted: false, closed: false });
  });

  test("si falla la lectura, la escritura o el candado, no queda guardado y se conserva el intento", async () => {
    const escrito = [];
    const casos = {
      lectura: () => poner("localStorage", { getItem() { throw new Error("x"); }, setItem: (k) => escrito.push(k) }),
      escritura: () => poner("localStorage", { getItem: () => null, setItem() { throw new Error("cuota"); } }),
      candado: () => {
        poner("localStorage", { getItem: () => null, setItem: (k) => escrito.push(k) });
        poner("navigator", { locks: { request: () => Promise.reject(new DOMException("x", "AbortError")) } });
      },
      deshabilitado: () => poner("localStorage", null),
    };
    for (const [nombre, preparar] of Object.entries(casos)) {
      preparar();
      const r = await commitProgress(entrada, avance(fallo(1)), [acierto(9)]);
      expect(r, nombre).toMatchObject({ saved: false, closed: false, accepted: true });
      expect(ids(r.progress), nombre).toEqual([9, 1]);
    }
    expect(escrito).toEqual([]);
  });

  test("distingue vacío, inválido, ilegible y deshabilitado", () => {
    const casos = { missing: () => null, invalid: () => "{roto", failed: () => { throw new Error("x"); }, ok: () => "{}" };
    for (const [estado, getItem] of Object.entries(casos)) {
      poner("localStorage", { getItem });
      expect(readJson("k").status).toBe(estado);
    }
    poner("localStorage", null);
    expect(readJson("k").status).toBe("disabled");
  });

  test("sin Web Locks escribe igual", async () => {
    const almacen = compartido();
    almacen.pestana().usar();
    poner("navigator", {});
    expect(await updateJson(CLAVE, () => ({ a: 1 }))).toBe(true);
    expect(almacen.guardado()).toEqual({ a: 1 });
  });
});

test.describe("al terminar una escritura", () => {
  const [a, b, c] = [fallo(1), fallo(2), fallo(3)];
  const guardar = (p) => poner("localStorage", { getItem: () => JSON.stringify(p) });

  test("se muestra lo que hay guardado en ese momento, no lo que dejó la escritura", () => {
    guardar(avance(a, b));
    const r = settleProgress(entrada, { progress: avance(a), saved: true }, { confirmed: avance(), unsaved: [] }, [a]);
    expect([ids(r.progress), ids(r.confirmed), r.unsaved, r.stale]).toEqual([[2, 1], [2, 1], [], false]);
  });
  test("si algo viejo pisó lo recién escrito, queda marcado para reponer", () => {
    guardar(avance(b));
    const r = settleProgress(entrada, { progress: avance(a), saved: true }, { confirmed: avance(b), unsaved: [] }, [a]);
    expect([ids(r.progress), r.stale]).toEqual([[2, 1], true]);
    // El orden no depende de si la pestaña llegó a enterarse antes.
    expect(ids(settleProgress(entrada, { progress: avance(a), saved: true }, { confirmed: avance(), unsaved: [] }, [a]).progress)).toEqual([2, 1]);
  });
  test("si no se puede releer, no se olvida lo que otra pestaña ya había mostrado", () => {
    poner("localStorage", { getItem() { throw new Error("x"); } });
    const r = settleProgress(entrada, { progress: avance(a), saved: true }, { confirmed: avance(a, b), unsaved: [] }, [a]);
    expect(ids(r.progress)).toEqual([2, 1]);
  });
  test("escrituras superpuestas: cada una quita o agrega solo lo suyo", () => {
    guardar(avance());
    const sigue = (saved, unsaved, written) =>
      settleProgress(entrada, { progress: avance(), saved }, { confirmed: avance(), unsaved }, written).unsaved;
    expect(sigue(false, [a, c], [a])).toEqual([a, c]); // falló después que la que llevaba `c`
    expect(sigue(false, [a], [a, c])).toEqual([a, c]);
    expect(sigue(true, [a, c], [a])).toEqual([c]);
    expect(sigue(true, [a], [a, c])).toEqual([]);
  });
});

test.describe("partida que termina al combinar lo de dos pestañas", () => {
  const M = 3;
  const chica = { ...entrada, max: M, parse: (raw) => parseProgress(raw, M) };
  const abierta = (...intentos) => applyAttempts(parseProgress(null, M), intentos, M);
  const [a, b, c] = [fallo(1), fallo(2), fallo(3)];

  test("quien la guarda terminada informa que la cerró, una sola vez", async () => {
    const almacen = compartido(abierta(a, c));
    almacen.pestana().usar();
    const leido = readProgress(chica, abierta(a, b), []);
    expect([ids(leido.progress), leido.progress.finished, leido.stale]).toEqual([[3, 2, 1], true, true]);
    const r = await commitProgress(chica, leido.confirmed, []);
    expect(r).toMatchObject({ saved: true, closed: true });
    expect(almacen.guardado()).toMatchObject({ finished: true, won: false });
    // Ni repetirla ni reponerla después vuelve a cerrarla.
    const visto = settleProgress(chica, r, { confirmed: leido.confirmed, unsaved: [] }, []).confirmed;
    expect(await commitProgress(chica, visto, [])).toMatchObject({ closed: false });
    compartido(abierta(a, c)).pestana().usar();
    expect(await commitProgress(chica, readProgress(chica, visto, []).confirmed, [])).toMatchObject({ saved: true, closed: false });
  });

  test("si termina al releer después de guardar, también", async () => {
    compartido(abierta(a, c)).pestana().usar();
    const fin = settleProgress(chica, { progress: abierta(a, b), saved: true }, { confirmed: abierta(a), unsaved: [] }, [b]);
    expect([fin.progress.finished, fin.stale]).toEqual([true, true]);
    expect(await commitProgress(chica, fin.confirmed, [])).toMatchObject({ saved: true, closed: true });
  });

  test("si no se pudo guardar no se cierra, y el reintento sí", async () => {
    poner("localStorage", { getItem: () => JSON.stringify(abierta(a, c)), setItem() { throw new Error("cuota"); } });
    const { confirmed } = readProgress(chica, abierta(a, b), []);
    const r = await commitProgress(chica, confirmed, []);
    expect(r).toMatchObject({ saved: false, closed: false });
    const despues = settleProgress(chica, r, { confirmed, unsaved: [] }, []);
    compartido(abierta(a, c)).pestana().usar();
    expect(await commitProgress(chica, despues.confirmed, [])).toMatchObject({ saved: true, closed: true });
  });
});

// Lo guardado no dice cuándo ni quién terminó la partida: entre dos finales incompatibles no se puede saber cuál fue primero.
test.describe("dos finales incompatibles", () => {
  const previos = [fallo(1), fallo(2), fallo(3)];
  const finales = { victoria: acierto(9), derrota: fallo(4) };
  for (const [primero, segundo] of [["victoria", "derrota"], ["derrota", "victoria"]]) {
    test(`con candado y lectura al día, la ${primero} guardada primero no se reemplaza`, async () => {
      const almacen = compartido(avance(...previos));
      almacen.pestana().usar();
      candados();
      const [r1, r2] = await Promise.all([primero, segundo].map((f) => commitProgress(entrada, avance(...previos), [finales[f]])));
      expect(r1).toMatchObject({ accepted: true, closed: true });
      expect(r2).toMatchObject({ accepted: false, closed: false });
      expect(almacen.guardado()).toMatchObject({ finished: true, won: primero === "victoria" });
    });

    for (const conCandado of [true, false]) {
      test(`lectura atrasada ${conCandado ? "con" : "sin"} candado: la ${segundo} pisa la ${primero}, las dos pestañas convergen y se cuenta una vez`, async () => {
        const almacen = compartido(avance(...previos));
        const [a, b] = [almacen.pestana(), almacen.pestana()];
        if (conCandado) candados(); else poner("navigator", {});
        a.usar();
        const deA = await commitProgress(entrada, avance(...previos), [finales[primero]]);
        await recordGameResult("gen1", "2026-03-10", deA.progress.won, 4);
        b.usar(); // todavía no ve el final de A
        const deB = await commitProgress(entrada, avance(...previos), [finales[segundo]]);
        b.actualizar(); b.usar();
        const cuenta = await recordGameResult("gen1", "2026-03-10", deB.progress.won, 4);
        expect([deA.closed, deB.closed]).toEqual([true, true]);
        for (const [pestana, suyo] of [[a, deA], [b, deB]]) {
          pestana.actualizar(); pestana.usar();
          const visto = readProgress(entrada, suyo.progress, []);
          expect(visto.progress).toMatchObject({ finished: true, won: segundo === "victoria" });
          expect(visto.stale).toBe(false); // nadie vuelve a escribir: no se pisan para siempre
        }
        // La estadística conserva el primero que se contó: puede no coincidir con la partida guardada.
        expect(cuenta).toMatchObject({ totalGames: 1, wins: primero === "victoria" ? 1 : 0 });
      });
    }
  }
});

test.describe("clave desaparecida", () => {
  test("se conserva lo conocido sin marcarlo para reponer; el próximo intento lo vuelve a guardar todo", async () => {
    const almacen = compartido();
    almacen.pestana().usar();
    const conocido = avance(fallo(1), fallo(2));
    const leido = readProgress(entrada, conocido, []);
    expect([leido.status, ids(leido.progress), leido.stale]).toEqual(["missing", [2, 1], false]);
    await commitProgress(entrada, leido.confirmed, [fallo(3)]);
    expect(ids(almacen.guardado())).toEqual([3, 2, 1]);
  });
});

test.describe("estadísticas", () => {
  test("dos resultados simultáneos de la misma variante se cuentan los dos; el mismo, una vez", async () => {
    const mapa = new Map();
    poner("localStorage", { getItem: (k) => mapa.get(k) ?? null, setItem: (k, v) => mapa.set(k, v) });
    candados();
    await Promise.all(["inf-a", "inf-b", "inf-b"].map((k) => recordGameResult("infinite", k, true, 1)));
    expect(JSON.parse(mapa.get("pokedleplus:stats:infinite"))).toMatchObject({ totalGames: 2, wins: 2 });
  });
  test("si no se pudo guardar devuelve null", async () => {
    poner("localStorage", { getItem: () => null, setItem() { throw new Error("cuota"); } });
    expect(await recordGameResult("gen1", "2026-03-10", true, 1)).toBeNull();
  });
});

// Era un límite de la Fase 1B: solo se recordaba el último día contado. El resto está en estadisticas.spec.js.
test("la deduplicación es por partida: A, B, A, B suma dos", async () => {
  const mapa = new Map();
  poner("localStorage", { getItem: (k) => mapa.get(k) ?? null, setItem: (k, v) => mapa.set(k, v) });
  const totales = [];
  for (const dia of ["2026-03-09", "2026-03-10", "2026-03-09", "2026-03-10"]) totales.push((await recordGameResult("gen1", dia, true, 1)).wins);
  expect(totales).toEqual([1, 2, 2, 2]);
});
