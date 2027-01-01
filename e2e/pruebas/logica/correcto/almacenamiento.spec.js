// Caracterización de la lectura de claves anteriores (utils/dailyMission.js), la única que las consulta.
// Describe lo que hace HOY: no afirma que sea lo deseable. Ver "Almacenamiento histórico" en el README.
import { test, expect } from "@playwright/test";
import { getModeStatus, readModeStateForDay } from "../../../../frontend/src/utils/dailyMission.js";
import { DIA, DIA_SIGUIENTE } from "../../../apoyo/entorno.js";
import { CLAVE_SIN_ESCRITOR, claveSinModo } from "../../../apoyo/historico.js";

const partida = (n, won = false) => ({ dayKey: DIA, attempts: Array.from({ length: n }, (_, i) => ({ id: i + 1 })), finished: won, won });

function conDatos(datos) {
  const mapa = new Map(Object.entries(datos).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  globalThis.localStorage = { getItem: (k) => mapa.get(k) ?? null };
}
test.afterEach(() => { delete globalThis.localStorage; });

test("precedencia: clave con modo, después clave sin modo, después pokedle_state_v1", () => {
  const todas = { [`${claveSinModo()}:gen1`]: partida(1), [claveSinModo()]: partida(2), [CLAVE_SIN_ESCRITOR]: partida(3) };
  for (const esperados of [1, 2, 3]) {
    conDatos(todas);
    expect(readModeStateForDay(DIA, "gen1").attempts).toHaveLength(esperados);
    delete todas[Object.keys(todas)[0]];
  }
  conDatos({});
  expect(readModeStateForDay(DIA, "gen1")).toBeNull();
});

test("la clave sin modo vale para todas las variantes, pero solo para su día", () => {
  conDatos({ [claveSinModo()]: partida(2, true) });
  for (const modo of ["classic", "gen1", "gen9"]) expect(getModeStatus(DIA, modo), modo).toEqual({ attempts: 2, won: true, played: true });
  expect(readModeStateForDay(DIA_SIGUIENTE, "classic")).toBeNull();
});

test("pokedle_state_v1 vale para cualquier variante y cualquier día, aunque traiga otra fecha", () => {
  conDatos({ [CLAVE_SIN_ESCRITOR]: partida(1) });
  for (const dia of [DIA, DIA_SIGUIENTE]) expect(getModeStatus(dia, "gen4")).toEqual({ attempts: 1, won: false, played: true });
});

test("una clave ilegible se saltea; una válida pero vacía corta la búsqueda", () => {
  for (const malo of ["{roto", "null", "3", '"texto"']) {
    conDatos({ [`${claveSinModo()}:gen1`]: malo, [claveSinModo()]: partida(2) });
    expect(getModeStatus(DIA, "gen1").attempts, malo).toBe(2);
  }
  conDatos({ [`${claveSinModo()}:gen1`]: {}, [claveSinModo()]: partida(2) });
  expect(getModeStatus(DIA, "gen1")).toEqual({ attempts: 0, won: false, played: false });
});
