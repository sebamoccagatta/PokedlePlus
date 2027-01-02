// Estadísticas por variante: una base histórica más los resultados con identidad. Los totales y las rachas se
// calculan; no hay contadores que mantener en paralelo.
import { getMaxAttempts } from "../constants/game.js";
import { parseProgress } from "./gameProgress.js";
import { exclusive, listKeys, readJson, setText } from "./persistence.js";

const GAME_PREFIX = "pokedleplus:v1:";
// Copia con el formato de siempre, para las versiones anteriores. También es el candado de las dos claves.
const statsKey = (mode) => `pokedleplus:stats:${mode}`;
/**
 * { base, before, results }
 *  - base: los contadores que había al empezar el registro. No se sabe qué partidas incluyen.
 *  - before: partidas que ya estaban terminadas en ese momento y no se puede asegurar que falten en la base.
 *  - results: [{ id, won, attempts }], uno por partida. `id` es la fecha del desafío o la clave de Infinito.
 */
const resultsKey = (mode) => `${statsKey(mode)}:results`;
// Día en que la app empezó a llevar estadísticas. Infinito es posterior.
const STATS_SINCE = "2026-01-27";

// Solo las fechas tienen orden; las claves de Infinito no.
const isDate = (id) => /^\d{4}-\d{2}-\d{2}$/.test(id || "");
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const count = (value) => Math.max(0, Math.trunc(Number(value)) || 0);

/** Lleva contadores guardados a un formato confiable, sin descartar intentos que superen el límite actual. */
function parseStats(raw) {
  const distribution = {};
  for (const [attempt, games] of Object.entries(Object(raw?.distribution))) {
    if (count(attempt) >= 1 && count(games)) distribution[count(attempt)] = count(games);
  }
  const currentStreak = count(raw?.currentStreak);
  return {
    totalGames: count(raw?.totalGames),
    wins: count(raw?.wins),
    currentStreak,
    maxStreak: Math.max(count(raw?.maxStreak), currentStreak),
    distribution,
    lastPlayedDay: typeof raw?.lastPlayedDay === "string" ? raw.lastPlayedDay : null,
  };
}

/** null si el registro no está o no es confiable: sin `before` se recontarían partidas históricas. */
function parseRecord(raw) {
  const { base, before, results } = raw ?? {};
  if (!base || typeof base !== "object" || !Array.isArray(before) || !Array.isArray(results)) return null;
  const byKey = new Map();
  for (const r of results) {
    if (r && typeof r.id === "string" && !byKey.has(r.id)) {
      byKey.set(r.id, { id: r.id, won: r.won === true, attempts: count(r.attempts) });
    }
  }
  return { base: parseStats(base), before, results: [...byKey.values()] };
}

/**
 * Aplica los resultados sobre la base: por fecha en las variantes diarias, por orden de registro en Infinito.
 * Uno anterior a lo último contado en la base suma, pero no mueve la racha: no se sabe qué había alrededor.
 */
function derive(mode, { base, results }) {
  const stats = { ...base, distribution: { ...base.distribution } };
  const ordered = mode === "infinite" ? results : [...results].sort(byId);
  for (const { id, won, attempts } of ordered) {
    stats.totalGames += 1;
    if (won) {
      stats.wins += 1;
      if (attempts) stats.distribution[attempts] = (stats.distribution[attempts] || 0) + 1;
    }
    if (isDate(base.lastPlayedDay) && id < base.lastPlayedDay) continue;
    stats.currentStreak = won ? stats.currentStreak + 1 : 0;
    stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
    stats.lastPlayedDay = id;
  }
  return stats;
}

function withZeros(mode, stats) {
  const empty = Array.from({ length: getMaxAttempts(mode) }, (_, i) => [i + 1, 0]);
  return { ...stats, distribution: { ...Object.fromEntries(empty), ...stats.distribution } };
}

/** Partidas terminadas que hay guardadas de una variante, por identidad. null si no se pudieron leer. */
function finishedGames(mode) {
  const keys = listKeys();
  if (!keys) return null;
  const games = new Map();
  for (const key of keys) {
    if (!key.startsWith(GAME_PREFIX) || !key.endsWith(`:${mode}`)) continue;
    const id = key.slice(GAME_PREFIX.length, -(mode.length + 1));
    if (mode === "infinite" ? !id.startsWith("inf-") : !isDate(id)) continue;
    const { status, value } = readJson(key);
    if (status === "failed") return null;
    // Sin límite: una partida vieja que quedó abierta no es un resultado, aunque hoy supere los intentos.
    const { attempts, won, finished } = parseProgress(value, Infinity);
    if (finished) games.set(id, { id, won, attempts: attempts.length });
  }
  return games;
}

/**
 * Punto de transición: lo que había pasa a ser la base, tal cual. `neverCounted`: no hay ni hubo estadística.
 * Contar siempre la creó y nada la borra, así que ninguna partida está contada; las anteriores a STATS_SINCE
 * son históricas y no se reconstruyen.
 */
function startRecord(raw, games, neverCounted) {
  const base = parseStats(raw);
  // Contar una partida siempre dejó `lastPlayedDay` en ese día o en uno posterior: una más nueva no está en la base.
  const since = neverCounted ? STATS_SINCE : base.lastPlayedDay;
  const missing = (id) => (isDate(id) ? isDate(since) && id > since : neverCounted);
  return { base, before: [...games.keys()].filter((id) => !missing(id)).sort(), results: [] };
}

/**
 * Suma lo que falte, una vez por identidad. `incoming` es una partida que se acaba de terminar o de abrir
 * terminada. Si el final guardado de una partida ya registrada cambió, el resultado lo sigue: así las
 * estadísticas coinciden con lo que se ve.
 */
function addResults(mode, { base, before, results }, games, incoming) {
  const counted = new Set(results.map((r) => r.id));
  if (base.lastPlayedDay) counted.add(base.lastPlayedDay);
  const old = new Set(before);
  const missing = [...games.values()].filter(({ id }) => !counted.has(id) && !old.has(id)).sort(byId);

  if (incoming && !counted.has(incoming.id) && !missing.some((r) => r.id === incoming.id)) {
    // De las que ya estaban, solo si es seguro que no se contó: no hay nada contado, o es la partida de Infinito
    // en curso (contar otra exige haber empezado otra).
    const nothingCounted = base.totalGames === 0 && !base.lastPlayedDay;
    if (!old.has(incoming.id) || nothingCounted || mode === "infinite") {
      missing.push(games.get(incoming.id) ?? incoming);
    }
  }
  return { base, before, results: [...results.map((r) => games.get(r.id) ?? r), ...missing] };
}

/**
 * Una versión anterior abierta en otra pestaña solo conoce la copia. Lo que contó suele estar entre las partidas
 * guardadas, que ya tienen que estar en `record`: con identidad, cada una suma una vez. Si aun así la copia tiene
 * más partidas, solo esa diferencia pasa a la base en vez de perderse.
 */
function absorbForeign(mode, record, raw) {
  const foreign = parseStats(raw);
  const own = derive(mode, record);
  if (foreign.totalGames <= own.totalGames) return record;

  const base = { ...record.base, distribution: { ...record.base.distribution } };
  const extraGames = foreign.totalGames - own.totalGames;
  let extraWins = Math.min(extraGames, Math.max(0, foreign.wins - own.wins));
  base.totalGames += extraGames;
  base.wins += extraWins;
  for (const [attempt, games] of Object.entries(foreign.distribution)) {
    const extra = Math.min(extraWins, games - (own.distribution[attempt] || 0));
    if (extra <= 0) continue;
    base.distribution[attempt] = (base.distribution[attempt] || 0) + extra;
    extraWins -= extra;
  }
  const last = foreign.lastPlayedDay;
  if (mode === "infinite" || !isDate(last)) return { ...record, base };
  if (isDate(own.lastPlayedDay) && last <= own.lastPlayedDay) {
    return { ...record, base, before: [...new Set([...record.before, last])].sort() };
  }
  // Contó después de todo lo registrado: su racha ya lo incluye.
  base.currentStreak = foreign.currentStreak;
  base.maxStreak = Math.max(foreign.maxStreak, own.maxStreak);
  base.lastPlayedDay = last;
  return { ...record, base };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Devuelve { stats, changed }, o null si no se pudo leer o guardar. */
async function update(mode, incoming) {
  try {
    return await exclusive(`lock:${statsKey(mode)}`, () => {
      const stored = readJson(resultsKey(mode));
      const copy = readJson(statsKey(mode));
      const games = finishedGames(mode);
      if (!games || stored.status === "failed" || copy.status === "failed") return null;

      // Primero las partidas guardadas, después lo que la copia tenga de más, y al final la que se acaba de terminar:
      // así no se absorbe sin identidad una partida guardada, ni se confunde la nueva con una que contó otra pestaña.
      const known = parseRecord(stored.value);
      const neverCounted = stored.status === "missing" && copy.status === "missing";
      const start = known
        ? absorbForeign(mode, addResults(mode, known, games, null), copy.value)
        : startRecord(copy.value, games, neverCounted);
      const record = addResults(mode, start, games, incoming);
      const stats = derive(mode, record);

      const recordChanged = !same(record, stored.value);
      // Primero el registro: si se corta en el medio, la copia se rehace.
      if (recordChanged && !setText(resultsKey(mode), JSON.stringify(record))) return null;
      const copyChanged = record.results.length > 0 && !same(stats, parseStats(copy.value));
      if (copyChanged) setText(statsKey(mode), JSON.stringify(withZeros(mode, stats)));
      return { stats: withZeros(mode, stats), changed: recordChanged || copyChanged };
    });
  } catch {
    return null;
  }
}

/** Contabiliza una partida terminada, una sola vez. Devuelve las estadísticas, o null si no se pudo guardar. */
export async function recordGameResult(mode, id, won, attempts) {
  const done = await update(mode, { id, won: Boolean(won), attempts: count(attempts) });
  return done && done.stats;
}

/** Recupera lo que haya quedado sin contabilizar. Devuelve si cambió algo. */
export async function syncStats(modes) {
  const done = await Promise.all(modes.map((mode) => update(mode, null)));
  return done.some((d) => d?.changed);
}

/** Lo que hay que mostrar. null si no se pudo leer: no es lo mismo que no tener estadísticas. */
export function readStats(mode) {
  const stored = readJson(resultsKey(mode));
  if (stored.status === "failed") return null;
  let record = parseRecord(stored.value);
  if (!record) {
    const copy = readJson(statsKey(mode));
    if (copy.status === "failed") return null;
    record = { base: parseStats(copy.value), results: [] };
  }
  const stats = withZeros(mode, derive(mode, record));
  const max = getMaxAttempts(mode);
  const shown = Object.entries(stats.distribution).filter(([attempt]) => attempt <= max);
  return { ...stats, distribution: Object.fromEntries(shown) };
}
