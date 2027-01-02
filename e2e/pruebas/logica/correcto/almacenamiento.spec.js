// Lectura del progreso diario (utils/dailyMission.js) y de las claves anteriores.
// Ver "Almacenamiento histórico" en el README: las claves anteriores se conservan, pero no se atribuyen.
import { test, expect } from "@playwright/test";
import { getModeStatus, getSilhouetteStatus, readModeStateForDay, DAILY_MODE_IDS } from "../../../../frontend/src/utils/dailyMission.js";
import { DIA, DIA_SIGUIENTE } from "../../../apoyo/entorno.js";
import { CLAVE_SIN_ESCRITOR, claveSinModo } from "../../../apoyo/historico.js";

const partida = (n, won = false) => ({ dayKey: DIA, attempts: Array.from({ length: n }, (_, i) => ({ id: i + 1 })), finished: won, won });
const PENDIENTE = { attempts: 0, won: false, played: false };

function conDatos(datos) {
  const mapa = new Map(Object.entries(datos).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => mapa.get(k) ?? null } });
  return mapa;
}
test.afterEach(() => { delete globalThis.localStorage; });

test("la clave con día y variante vale solo para ese día y esa variante", () => {
  conDatos({ [`${claveSinModo()}:gen1`]: partida(2, true) });
  expect(getModeStatus(DIA, "gen1")).toEqual({ attempts: 2, won: true, played: true });
  expect(getModeStatus(DIA, "gen2")).toEqual(PENDIENTE);
  expect(getModeStatus(DIA_SIGUIENTE, "gen1")).toEqual(PENDIENTE);
});

test("las claves anteriores no se atribuyen a ninguna variante ni fecha, y quedan intactas", () => {
  const datos = conDatos({ [claveSinModo()]: partida(2, true), [CLAVE_SIN_ESCRITOR]: partida(1, true) });
  const antes = [...datos];
  for (const dia of [DIA, DIA_SIGUIENTE]) for (const modo of DAILY_MODE_IDS) {
    expect(readModeStateForDay(dia, modo), `${dia} ${modo}`).toBeNull();
    expect(getModeStatus(dia, modo)).toEqual(PENDIENTE);
  }
  expect(getSilhouetteStatus(DIA).played).toBe(false);
  expect([...datos]).toEqual(antes);
});

test("una clave ilegible cuenta como pendiente", () => {
  for (const malo of ["{roto", "null", "3", '"texto"', "[]"]) {
    conDatos({ [`${claveSinModo()}:gen1`]: malo, [claveSinModo()]: partida(2) });
    expect(getModeStatus(DIA, "gen1"), malo).toEqual(PENDIENTE);
  }
});

test("si el almacenamiento falla o no existe, el progreso diario no lanza", () => {
  for (const descriptor of [
    { get() { throw new Error("bloqueado"); } }, { value: null }, { value: { getItem() { throw new Error("falla"); } } },
  ]) {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, ...descriptor });
    expect(getModeStatus(DIA, "gen1")).toEqual(PENDIENTE);
  }
});
