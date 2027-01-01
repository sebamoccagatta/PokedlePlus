import { useState, useEffect, useCallback } from "react";
import { getMaxAttempts } from "../constants/game.js";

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

function loadStats(mode) {
  const maxAttempts = getMaxAttempts(mode);
  const raw = localStorage.getItem(`${STATS_KEY_PREFIX}${mode}`);
  if (!raw) return getInitialStats(maxAttempts);
  try {
    return normalizeStats(JSON.parse(raw), maxAttempts);
  } catch {
    return getInitialStats(maxAttempts);
  }
}

// Solo las fechas tienen orden; las claves de Infinito no.
function isEarlierDay(dayKey, otherDayKey) {
  const isDate = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k || "");
  return isDate(dayKey) && isDate(otherDayKey) && dayKey < otherDayKey;
}

/**
 * Única contabilización de resultados. La identidad la pasa quien llama: no depende de lo que esté en
 * pantalla. Lee y escribe lo guardado, y no repite el último día contado de esa variante.
 */
export function recordGameResult(mode, dayKey, won, attemptsCount) {
  const maxAttempts = getMaxAttempts(mode);
  const prev = loadStats(mode);
  if (prev.lastPlayedDay === dayKey) return prev;

  // Un día anterior al último contado suma, pero no mueve la racha ni el último día:
  // retrocederlo permitiría volver a contar el día más nuevo.
  const late = isEarlierDay(dayKey, prev.lastPlayedDay);
  const streak = won ? prev.currentStreak + 1 : 0;

  const newStats = {
    totalGames: prev.totalGames + 1,
    wins: won ? prev.wins + 1 : prev.wins,
    currentStreak: late ? prev.currentStreak : streak,
    maxStreak: late ? prev.maxStreak : Math.max(prev.maxStreak, streak),
    distribution: { ...prev.distribution },
    lastPlayedDay: late ? prev.lastPlayedDay : dayKey,
  };

  if (won && attemptsCount >= 1 && attemptsCount <= maxAttempts) {
    newStats.distribution[attemptsCount] = (newStats.distribution[attemptsCount] || 0) + 1;
  }

  localStorage.setItem(`${STATS_KEY_PREFIX}${mode}`, JSON.stringify(newStats));
  return newStats;
}

// `savedRevision` cambia cuando se guarda una partida fuera de pantalla.
export function useStats(mode, savedRevision) {
  const [stats, setStats] = useState(() => getInitialStats(getMaxAttempts(mode || "classic")));

  useEffect(() => {
    setStats(loadStats(mode || "classic"));
  }, [mode, savedRevision]);

  const recordGame = useCallback((dayKey, won, attemptsCount) => {
    if (!mode) return;
    setStats(recordGameResult(mode, dayKey, won, attemptsCount));
  }, [mode]);

  return { stats, recordGame };
}
