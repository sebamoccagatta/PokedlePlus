import { useState, useEffect, useCallback } from "react";
import { getMaxAttempts } from "../constants/game.js";
import { readJson, updateJson } from "../utils/persistence.js";

const STATS_KEY_PREFIX = "pokedleplus:stats:";

function createEmptyDistribution(maxAttempts) {
  return Array.from({ length: maxAttempts }, (_, idx) => idx + 1).reduce(
    (acc, attempt) => {
      acc[attempt] = 0;
      return acc;
    },
    {},
  );
}

function getInitialStats(maxAttempts) {
  return {
    totalGames: 0,
    wins: 0,
    currentStreak: 0,
    maxStreak: 0,
    distribution: createEmptyDistribution(maxAttempts),
    lastPlayedDay: null,
  };
}

function normalizeStats(rawStats, maxAttempts) {
  const base = getInitialStats(maxAttempts);
  const distribution = createEmptyDistribution(maxAttempts);

  if (rawStats?.distribution && typeof rawStats.distribution === "object") {
    for (const [attempt, count] of Object.entries(rawStats.distribution)) {
      const attemptNumber = Number(attempt);
      if (attemptNumber >= 1 && attemptNumber <= maxAttempts) {
        distribution[attemptNumber] = Number(count) || 0;
      }
    }
  }

  return {
    ...base,
    ...rawStats,
    distribution,
  };
}

/** null si no se pudo leer: no es lo mismo que no tener estadísticas. */
function loadStats(mode) {
  const { status, value } = readJson(`${STATS_KEY_PREFIX}${mode}`);
  return status === "failed" ? null : normalizeStats(value, getMaxAttempts(mode));
}

// Solo las fechas tienen orden; las claves de Infinito no.
function isEarlierDay(dayKey, otherDayKey) {
  const isDate = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k || "");
  return isDate(dayKey) && isDate(otherDayKey) && dayKey < otherDayKey;
}

/**
 * Única contabilización de resultados. La identidad la pasa quien llama: no depende de lo que esté en
 * pantalla. Actualiza lo guardado como una sola operación entre pestañas, y no repite el último día contado
 * de esa variante. Devuelve lo que quedó guardado, o null si no se pudo guardar.
 */
export async function recordGameResult(mode, dayKey, won, attemptsCount) {
  const maxAttempts = getMaxAttempts(mode);
  let stats = null;
  const saved = await updateJson(`${STATS_KEY_PREFIX}${mode}`, (raw) => {
    const prev = normalizeStats(raw, maxAttempts);
    stats = prev;
    if (prev.lastPlayedDay === dayKey) return undefined;

    // Un día anterior al último contado suma, pero no mueve la racha ni el último día:
    // retrocederlo permitiría volver a contar el día más nuevo.
    const late = isEarlierDay(dayKey, prev.lastPlayedDay);
    const streak = won ? prev.currentStreak + 1 : 0;

    stats = {
      totalGames: prev.totalGames + 1,
      wins: won ? prev.wins + 1 : prev.wins,
      currentStreak: late ? prev.currentStreak : streak,
      maxStreak: late ? prev.maxStreak : Math.max(prev.maxStreak, streak),
      distribution: { ...prev.distribution },
      lastPlayedDay: late ? prev.lastPlayedDay : dayKey,
    };

    if (won && attemptsCount >= 1 && attemptsCount <= maxAttempts) {
      stats.distribution[attemptsCount] = (stats.distribution[attemptsCount] || 0) + 1;
    }
    return stats;
  });
  return saved ? stats : null;
}

// `savedRevision` cambia cuando cambia algo guardado fuera de la partida en pantalla.
export function useStats(mode, savedRevision) {
  const shownMode = mode || "classic";
  const [loaded, setLoaded] = useState({ mode: null, stats: null });

  // Si la lectura falla se conserva lo que ya se mostraba de esa variante.
  const show = useCallback((forMode, next) => {
    setLoaded((prev) => (next ? { mode: forMode, stats: next } : prev));
  }, []);

  useEffect(() => {
    show(shownMode, loadStats(shownMode));
  }, [shownMode, savedRevision, show]);

  const recordGame = useCallback(async (dayKey, won, attemptsCount) => {
    if (!mode) return;
    const saved = await recordGameResult(mode, dayKey, won, attemptsCount);
    // Otra pestaña pudo guardar después: se muestra lo que hay ahora.
    const next = saved && (loadStats(mode) ?? saved);
    setLoaded((prev) => (next && prev.mode === mode ? { mode, stats: next } : prev));
  }, [mode]);

  const stats =
    loaded.mode === shownMode ? loaded.stats : getInitialStats(getMaxAttempts(shownMode));
  return { stats, recordGame };
}
