// Base simulada. NO interpreta SQL: reconoce, por texto exacto, las consultas que hoy emiten los
// handlers. Cambiar una sola palabra de una consulta (un filtro, un orden, una columna) hace fallar
// la prueba con el SQL recibido, en vez de devolver datos plausibles pero incorrectos.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const POKEMON = JSON.parse(
  readFileSync(path.join(RAIZ, "frontend/src/data/pokemon.json"), "utf8"),
).sort((a, b) => a.id - b.id);

/** Fila con las columnas de db/schema.sql (los tipos viven en types_json). */
export function fila({ types, ...p }) {
  return { ...p, types_json: [...types] };
}
const idYNombre = ({ id, name }) => ({ id, name });
const deGens = (gens) => POKEMON.filter((p) => gens.includes(p.gen));

// Solo se admiten los patrones que arma search.js: "%texto%" y "texto%", sin comodines internos.
function literal(patron, forma) {
  const m = String(patron).match(forma);
  if (!m || /[%_\\]/.test(m[1])) throw new Error(`Patrón ILIKE no contemplado por la base simulada: ${patron}`);
  return m[1].toLowerCase();
}
function ilike(filas, contiene, prefijo, limite, desde) {
  const c = literal(contiene, /^%(.*)%$/);
  const p = literal(prefijo, /^(.*)%$/);
  return filas
    .filter((x) => x.name.includes(c))
    .sort((a, b) =>
      Number(!a.name.startsWith(p)) - Number(!b.name.startsWith(p)) ||
      a.name.length - b.name.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id))
    .slice(desde, desde + limite)
    .map(idYNombre);
}
// pg_trgm no se emula: se responde "no disponible" y el handler toma su respaldo ILIKE real.
function sinTrigramas() {
  throw Object.assign(new Error("function word_similarity(unknown, text) does not exist"), { code: "42883" });
}

const ORDEN_ILIKE = "ORDER BY CASE WHEN name ILIKE ? THEN 0 ELSE 1 END, char_length(name), name, id LIMIT ? OFFSET ?";
const ORDEN_TRGM = "ORDER BY CASE WHEN name ILIKE ? THEN 0 ELSE 1 END, sim DESC, id LIMIT ? OFFSET ?";

export const CONSULTAS = new Map([
  ["SELECT COUNT(*)::int AS c FROM pokemon", () => [{ c: POKEMON.length }]],
  ["SELECT COUNT(*)::int AS c FROM pokemon WHERE gen = ANY(?)", (g) => [{ c: deGens(g).length }]],
  ["SELECT * FROM pokemon WHERE id = ? LIMIT 1", (id) => POKEMON.filter((p) => p.id === id).map(fila)],
  ["SELECT * FROM pokemon ORDER BY id LIMIT 1 OFFSET ?", (o) => POKEMON.slice(o, o + 1).map(fila)],
  ["SELECT * FROM pokemon WHERE gen = ANY(?) ORDER BY id LIMIT 1 OFFSET ?", (g, o) => deGens(g).slice(o, o + 1).map(fila)],
  ["SELECT id, name FROM pokemon ORDER BY id LIMIT 1 OFFSET ?", (o) => POKEMON.slice(o, o + 1).map(idYNombre)],
  ["SELECT id, name FROM pokemon WHERE gen = ANY(?) ORDER BY id LIMIT 1 OFFSET ?", (g, o) => deGens(g).slice(o, o + 1).map(idYNombre)],
  [`SELECT id, name FROM pokemon WHERE name ILIKE ? ${ORDEN_ILIKE}`, (...v) => ilike(POKEMON, ...v)],
  [`SELECT id, name FROM pokemon WHERE gen = ANY(?) AND name ILIKE ? ${ORDEN_ILIKE}`, (g, ...v) => ilike(deGens(g), ...v)],
  [`SELECT id, name, word_similarity(?, name) AS sim FROM pokemon WHERE name ILIKE ? OR word_similarity(?, name) >= ? ${ORDEN_TRGM}`, sinTrigramas],
  [`SELECT id, name, word_similarity(?, name) AS sim FROM pokemon WHERE gen = ANY(?) AND ( name ILIKE ? OR word_similarity(?, name) >= ? ) ${ORDEN_TRGM}`, sinTrigramas],
]);

export const normalizar = (sql) => sql.replace(/\s+/g, " ").trim();

/** Estado programable: `fallo` hace fallar toda consulta; `usadas` registra cuáles se ejecutaron. */
export const base = { fallo: null, usadas: new Set() };

export async function consulta(partes, ...valores) {
  const sql = normalizar(partes.join("?"));
  const resolver = CONSULTAS.get(sql);
  if (!resolver) throw new Error(`CONSULTA_NO_CONTEMPLADA: ${sql}`);
  base.usadas.add(sql);
  if (base.fallo) throw base.fallo;
  return resolver(...valores);
}
