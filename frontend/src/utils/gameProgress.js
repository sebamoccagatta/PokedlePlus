// Reglas para combinar el avance de una partida entre pestañas. `attempts` va del más nuevo al más viejo.
import { readJson, updateJson } from "./persistence.js";

/** Lee un avance guardado tolerando campos ausentes o inválidos. */
export function parseProgress(raw, max) {
  const attempts = (Array.isArray(raw?.attempts) ? raw.attempts : []).filter(
    (a) => a && typeof a === "object" && a.id != null,
  );
  const won = Boolean(raw?.won);
  return {
    attempts,
    won,
    finished: won || Boolean(raw?.finished) || attempts.length >= max,
  };
}

const has = (progress, attempt) =>
  progress.attempts.some((a) => a.id === attempt.id);

export function sameProgress(a, b) {
  return (
    a.finished === b.finished &&
    a.won === b.won &&
    a.attempts.length === b.attempts.length &&
    a.attempts.every((x, i) => x.id === b.attempts[i].id)
  );
}

/**
 * Lo guardado manda, salvo que le falte algo que esta pestaña ya había guardado (`confirmed`): significa que
 * una escritura obsoleta lo pisó. Una partida terminada nunca vuelve a quedar abierta. Entre dos finales
 * distintos también manda lo guardado: no hay cómo saber cuál fue primero, y así las pestañas convergen.
 */
export function reconcile(stored, confirmed, max) {
  if (!confirmed || stored.finished) return stored;
  if (confirmed.finished) return confirmed;
  if (confirmed.attempts.every((a) => has(stored, a))) return stored;

  const attempts = [
    ...stored.attempts.filter((a) => !has(confirmed, a)),
    ...confirmed.attempts,
  ].slice(-max);
  return { attempts, won: false, finished: attempts.length >= max };
}

/** Aplica intentos en orden (el más viejo primero). Terminada la partida o repetido el Pokémon, se descartan. */
export function applyAttempts(progress, attempts, max) {
  return attempts.reduce((current, attempt) => {
    if (current.finished || has(current, attempt)) return current;
    const next = [attempt, ...current.attempts];
    const won = Boolean(attempt.isCorrect);
    return { attempts: next, won, finished: won || next.length >= max };
  }, progress);
}

/**
 * Una partida guardada: `parse(raw)` la lleva a avance y `build(progress, raw)` arma lo que se escribe.
 * En ambas operaciones `confirmed` es lo que esta pestaña vio guardado y `unsaved` lo que no pudo guardar.
 * `confirmed.finished` es si la vio guardada terminada: combinar lo de dos pestañas puede completar el límite sin
 * que nadie la haya guardado así, y entonces quien la guarde tiene que contabilizarla.
 */
export function readProgress({ key, max, parse }, confirmed, unsaved) {
  const { status, value } = readJson(key);
  const stored = parse(value);
  const base = reconcile(stored, confirmed, max);
  return {
    status,
    raw: value,
    confirmed: { ...base, finished: stored.finished || Boolean(confirmed?.finished) },
    progress: applyAttempts(base, unsaved, max),
    // Hay que escribir: algo pisó lo guardado, o quedó abierta una partida que ya terminó.
    stale:
      status === "ok" &&
      (!sameProgress(base, stored) || stored.finished !== Boolean(value.finished)),
  };
}

/**
 * Aplica `unsaved` a lo que esté guardado en ese momento. El orden entre pestañas es el de llegada al candado.
 * `accepted` indica si entró el último de `unsaved`.
 * `closed` indica que esta operación la guardó terminada por primera vez: solo esa contabiliza el resultado.
 */
export async function commitProgress({ key, max, parse, build }, confirmed, unsaved) {
  let result = null;
  const resolve = (raw) => {
    const stored = parse(raw);
    const base = reconcile(stored, confirmed, max);
    const progress = applyAttempts(base, unsaved, max);
    const last = unsaved.at(-1);
    result = {
      progress,
      accepted: Boolean(last) && !has(base, last) && has(progress, last),
      raw,
      closed: progress.finished && !stored.finished && !confirmed?.finished,
    };
    return raw && sameProgress(progress, stored) && stored.finished === Boolean(raw.finished)
      ? undefined
      : build(progress, raw);
  };
  const saved = await updateJson(key, resolve);
  if (!result) resolve(null);
  return { ...result, saved, closed: saved && result.closed };
}

/**
 * Qué mostrar cuando termina una escritura. Entre que se suelta el candado y se llega acá, otra pestaña pudo
 * guardar algo más nuevo (y esta haberlo mostrado): se relee en vez de mostrar el resultado de la escritura.
 * `confirmed` y `unsaved` son los actuales de la pestaña; `written`, lo que esa escritura intentó guardar.
 * `synced` indica si todo lo que se muestra está guardado.
 */
export function settleProgress(entry, { progress, saved }, { confirmed, unsaved }, written) {
  // Puede haber otra escritura en curso: solo se toca lo que era de esta.
  const pending = saved
    ? unsaved.filter((a) => !written.includes(a))
    : [...unsaved, ...written.filter((a) => !unsaved.includes(a))];
  // Lo que la pestaña vio después de esta escritura va después de ella, haya llegado el aviso o no.
  const known =
    saved && confirmed
      ? { ...reconcile(confirmed, progress, entry.max), finished: progress.finished || confirmed.finished }
      : saved ? progress : confirmed;
  const read = readProgress(entry, known, pending);
  const synced = pending.length === 0 && (saved || (read.status === "ok" && !read.stale));
  return { ...read, unsaved: pending, synced };
}
