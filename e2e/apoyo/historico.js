// Formatos de partida que existieron de verdad, según el historial de Git. Ningún formato es inventado:
// cada uno indica el commit que lo escribía. Ver "Almacenamiento histórico" en e2e/README.md.
import { DIA } from "./entorno.js";
import { partidaGuardada } from "./backend.js";

/**
 * 1b915a0 (2026-01-02) a 5152981 (2026-01-04): una sola variante, sin modo en la clave ni en el valor.
 * El valor es idéntico al actual; solo cambia la clave. No tenía límite de intentos.
 */
export const claveSinModo = (dia = DIA) => `pokedleplus:v1:${dia}`;

/**
 * Nunca tuvo escritor: 8ffbde5 (2026-01-10) agregó solo la LECTURA y ninguna revisión hace setItem con
 * esta clave. Por lo tanto no hay un formato original que reproducir. Las pruebas le ponen una partida con
 * la forma actual para caracterizar qué hace el lector, no para afirmar que alguien la tenga guardada.
 */
export const CLAVE_SIN_ESCRITOR = "pokedle_state_v1";

/** Límites anteriores por variante: sin límite (hasta 2026-01-26), 15, 20 (40821fc), 30 (21c92cb), y por modo (2343115). */
export const LIMITE_ORIGINAL = 15;

/** Partida perdida con el límite de 15 intentos: terminada con menos intentos que el límite de hoy. */
export async function perdidaConLimiteOriginal(modo, pokemones, dia = DIA) {
  const p = await partidaGuardada(modo, pokemones.slice(0, LIMITE_ORIGINAL), dia);
  return { ...p, finished: true };
}
