// Ejecuta los handlers REALES de netlify/functions. Solo se reemplazan sus dependencias externas:
//  - _lib/db.js  -> lista cerrada de consultas sobre frontend/src/data/pokemon.json (ver base.js)
//  - Upstash     -> sin credenciales, rateLimitRedis usa su respaldo en memoria (código real)
//  - SECRET      -> semilla ficticia
import "./red-node.js";
import { createRequire } from "node:module";
import path from "node:path";
import { AHORA, DIA, SEMILLA_FICTICIA } from "./entorno.js";
import { POKEMON, RAIZ, base, consulta } from "./base.js";

export { POKEMON, RAIZ, base };

const require = createRequire(import.meta.url);
const FUNCIONES = path.join(RAIZ, "netlify/functions");

for (const nombre of [
  "DATABASE_URL", "NETLIFY_DATABASE_URL", "NETLIFY_DATABASE_URL_UNPOOLED",
  "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN",
]) delete process.env[nombre];
process.env.SECRET = SEMILLA_FICTICIA;

export function porNombre(nombre) {
  const p = POKEMON.find((x) => x.name === nombre);
  if (!p) throw new Error(`No existe ${nombre} en pokemon.json`);
  return p;
}

const rutaDb = require.resolve(path.join(FUNCIONES, "_lib/db.js"));
require.cache[rutaDb] = { id: rutaDb, filename: rutaDb, loaded: true, exports: { sql: () => consulta } };

const handlers = Object.fromEntries(
  ["meta", "search", "guess", "pokemon", "silhouette-target"].map((n) => [
    n, require(path.join(FUNCIONES, `${n}.js`)).handler,
  ]),
);
export const modulo = (relativo) => require(path.join(RAIZ, relativo));

// meta.js es síncrono: alcanza con reemplazar Date mientras se lo invoca.
function conReloj(ahora, fn) {
  const Real = globalThis.Date;
  const instante = new Real(ahora).getTime();
  globalThis.Date = class extends Real {
    constructor(...a) { super(...(a.length ? a : [instante])); }
    static now() { return instante; }
  };
  try { return fn(); } finally { globalThis.Date = Real; }
}

let contadorIp = 0;
export const nuevaIp = () => `prueba-${process.pid}-${++contadorIp}`;

export async function invocar(nombre, { metodo = "GET", ruta, query = {}, cuerpo, ip = nuevaIp(), ahora = AHORA } = {}) {
  const evento = {
    httpMethod: metodo,
    path: ruta ?? `/.netlify/functions/${nombre}`,
    headers: { "client-ip": ip },
    queryStringParameters: query,
    body: cuerpo === undefined ? null : typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
  };
  const avisos = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  let r;
  try {
    r = await (nombre === "meta" ? conReloj(ahora, () => handlers.meta(evento)) : handlers[nombre](evento));
  } finally {
    Object.assign(console, avisos);
  }
  // El handler atrapa todo y responde 500: una consulta desconocida no puede pasar por error simulado.
  if (/CONSULTA_NO_CONTEMPLADA|RED_INESPERADA|no contemplado por la base/.test(r.body)) throw new Error(`${nombre}: ${r.body}`);
  let json;
  try { json = JSON.parse(r.body); } catch { json = null; }
  return { estado: r.statusCode, cabeceras: r.headers ?? {}, texto: r.body, json };
}

export const adivinar = (guessId, modo = "classic", dayKey = DIA, extra = {}) =>
  invocar("guess", { metodo: "POST", cuerpo: { guessId, dayKey, mode: modo }, ...extra });

export async function objetivo(modo = "classic", dayKey = DIA) {
  const r = await invocar("silhouette-target", { query: { dayKey, mode: modo } });
  return POKEMON.find((p) => p.id === r.json.target.id);
}

/** Pokémon del pool del modo que NO son el objetivo. */
export async function erroneos(modo, cantidad, dayKey = DIA) {
  const { id } = await objetivo(modo, dayKey);
  const gen = Number(modo.match(/^gen(\d)$/)?.[1] ?? 9);
  return POKEMON.filter((p) => p.gen <= gen && p.id !== id).slice(0, cantidad);
}

/** Intento con el formato exacto que guarda useGameState, armado con respuestas reales. */
export async function intentoGuardado(pokemon, modo, dayKey = DIA) {
  const [p, g] = await Promise.all([
    invocar("pokemon", { ruta: `/api/pokemon/${pokemon.id}`, query: { mode: modo } }),
    adivinar(pokemon.id, modo, dayKey),
  ]);
  const { id, name, types, habitat, color, gen, evolution_stage, height_dm, weight_hg } = p.json;
  return {
    id, name, sprite: g.json.comparison.sprite, types, habitat, color, gen,
    evolution_stage, height_dm, weight_hg,
    columns: g.json.comparison.columns, isCorrect: g.json.comparison.isCorrect,
  };
}

export async function partidaGuardada(modo, pokemones, dayKey = DIA) {
  const attempts = (await Promise.all(pokemones.map((p) => intentoGuardado(p, modo, dayKey)))).reverse();
  return { dayKey, attempts, finished: false, won: false };
}

// Infinito se resuelve en el cliente: misma fórmula que useGameState.
export function objetivoInfinito(clave) {
  const { fnv1a } = modulo("shared/gameLogic.cjs");
  return POKEMON[fnv1a(`secret-local:${clave}`) % POKEMON.length];
}
