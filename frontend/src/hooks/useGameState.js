import { useState, useEffect, useRef, useCallback } from "react";
import { apiGuess, apiMeta, apiPokemon } from "../api.js";
import { recordGameResult } from "./useStats.js";
import pokemonData from "../data/pokemon.json";
import { compareGuess, fnv1a } from "../utils/gameLogic.js";
import { getMaxAttempts } from "../constants/game.js";
import {
  trackLocalMetricEvent,
  trackLocalMetricEventOnce,
} from "../utils/localMetrics.js";
import confetti from "canvas-confetti";

const STORAGE_PREFIX = "pokedleplus:v1:";
const EMPTY_STATE = { dayKey: "", attempts: [], finished: false, won: false };
// Se emite cuando se guarda una partida que no está en pantalla.
export const GAME_SAVED_EVENT = "pokedleplus:game-saved";

// Identidad de una partida: variante + desafío (fecha, o clave de Infinito).
function gameId(mode, dayKey) {
  return `${mode}:${dayKey}`;
}
function loadMode() {
  // UX decision: app should always open on Home.
  // We intentionally avoid restoring the previous in-game mode.
  return null;
}

function storageKey(dayKey, mode) {
  return `${STORAGE_PREFIX}${dayKey}:${mode || "classic"}`;
}

function loadState(dayKey, mode) {
  try {
    const raw = localStorage.getItem(storageKey(dayKey, mode));
    if (!raw) return { dayKey, attempts: [], finished: false, won: false };
    const parsed = JSON.parse(raw);
    return {
      dayKey,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
      finished: Boolean(parsed.finished),
      won: Boolean(parsed.won),
    };
  } catch {
    return { dayKey, attempts: [], finished: false, won: false };
  }
}

function saveState(state, mode) {
  try {
    localStorage.setItem(storageKey(state.dayKey, mode), JSON.stringify(state));
  } catch {
    // noop
  }
}

function triggerWinConfetti() {
  const duration = 2.5 * 1000;
  const animationEnd = Date.now() + duration;
  const defaults = { startVelocity: 25, spread: 360, ticks: 100, zIndex: 200 };

  const randomInRange = (min, max) => Math.random() * (max - min) + min;

  // Pokémon type colors: Fire, Grass, Water, Electric, Psychic
  const colors = ["#f87171", "#4ade80", "#60a5fa", "#facc15", "#a855f7"];

  const interval = setInterval(() => {
    const timeLeft = animationEnd - Date.now();

    if (timeLeft <= 0) {
      return clearInterval(interval);
    }

    const particleCount = 40 * (timeLeft / duration);

    // Side bursts
    confetti({
      ...defaults,
      particleCount,
      colors,
      origin: { x: randomInRange(0.1, 0.3), y: Math.random() - 0.2 },
    });
    confetti({
      ...defaults,
      particleCount,
      colors,
      origin: { x: randomInRange(0.7, 0.9), y: Math.random() - 0.2 },
    });

    // Center burst occasionally
    if (Math.random() < 0.1) {
      confetti({
        ...defaults,
        particleCount: particleCount * 1.5,
        colors,
        origin: { x: 0.5, y: 0.5 },
        scalar: 1.2,
      });
    }
  }, 200);
}

export function useGameState(t, addToast, clearToasts) {
  const [mode, setMode] = useState(loadMode());
  const [homeDayKey, setHomeDayKey] = useState("");
  // Partida en pantalla: null (cargando o sin variante), "ready" o "error".
  // El ref es la copia que leen las operaciones asíncronas al resolverse.
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);
  const [loadRetry, setLoadRetry] = useState(0);
  // Partidas con un intento en vuelo.
  const pendingRef = useRef(new Set());
  const [pending, setPending] = useState(() => new Set());
  const [savedRevision, setSavedRevision] = useState(0);
  const [error, setError] = useState("");
  const [revealIndex, setRevealIndex] = useState(-1);
  const revealTimersRef = useRef([]);

  const scheduleReveal = useCallback(() => {
    for (const t of revealTimersRef.current) clearTimeout(t);
    revealTimersRef.current = [];

    const steps = 8;
    setRevealIndex(0);

    for (let i = 1; i < steps; i++) {
      const timer = setTimeout(() => setRevealIndex(i), 100 * i);
      revealTimersRef.current.push(timer);
    }
  }, []);

  const canReveal = useCallback((i) => revealIndex >= i, [revealIndex]);

  const [infiniteKey, setInfiniteKey] = useState(() => {
    return localStorage.getItem("pokedleplus:infiniteKey") || "";
  });

  const nextInfinite = useCallback(() => {
    const next = "inf-" + Math.random().toString(36).substring(2, 11);
    localStorage.setItem("pokedleplus:infiniteKey", next);
    setInfiniteKey(next);
  }, []);

  const showSession = useCallback((next) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const retryLoad = useCallback(() => setLoadRetry((n) => n + 1), []);

  // Solo se expone la partida si corresponde a la variante y al desafío actuales:
  // nunca se renderiza la anterior bajo la nueva, ni siquiera un instante.
  const isShown =
    session !== null &&
    session.mode === mode &&
    (mode !== "infinite" || session.dayKey === infiniteKey);
  const ready = isShown && session.status === "ready";
  const loadError = isShown && session.status === "error";
  const state = ready ? session.state : EMPTY_STATE;
  // Mientras carga una variante diaria se muestra el día del Home, sin usarlo como identidad.
  const dayKey = ready
    ? session.dayKey
    : mode === "infinite"
      ? ""
      : homeDayKey;
  const busy = ready && pending.has(gameId(mode, session.dayKey));

  useEffect(() => {
    // Cada ejecución es un ciclo de carga; al salir queda invalidado (cubre A → B → A).
    let cancelled = false;
    for (const t of revealTimersRef.current) clearTimeout(t);
    revealTimersRef.current = [];
    setRevealIndex(-1);
    showSession(null);

    if (!mode) {
      setError("");
      clearToasts();
      return;
    }

    setError("");
    clearToasts();

    (async () => {
      let activeDayKey = "";
      if (mode === "infinite") {
        if (!infiniteKey) {
          const first = "inf-" + Math.random().toString(36).substring(2, 11);
          localStorage.setItem("pokedleplus:infiniteKey", first);
          setInfiniteKey(first);
          activeDayKey = first;
        } else {
          activeDayKey = infiniteKey;
        }
      } else {
        const meta = await apiMeta(mode);
        if (cancelled) return;
        if (!meta?.dayKey) throw new Error("meta_without_day_key");
        activeDayKey = meta.dayKey;
      }

      const loaded = loadState(activeDayKey, mode);
      const modeMaxAttempts = getMaxAttempts(mode);
      const shouldFinish =
        !loaded.won && loaded.attempts.length >= modeMaxAttempts;
      const normalized = shouldFinish
        ? { ...loaded, finished: true, won: false }
        : loaded;

      showSession({
        mode,
        dayKey: activeDayKey,
        status: "ready",
        state: normalized,
      });
      if (normalized !== loaded) {
        saveState(normalized, mode);
      }

      const activeMode = mode || "classic";
      if (normalized.finished) {
        trackLocalMetricEventOnce({
          type: "game_finished",
          ts: Date.now(),
          mode: activeMode,
          dayKey: activeDayKey,
          meta: {
            won: normalized.won,
            attemptsCount: normalized.attempts.length,
          },
        });
      } else {
        trackLocalMetricEventOnce({
          type: "game_started",
          ts: Date.now(),
          mode: activeMode,
          dayKey: activeDayKey,
          meta: {
            attemptsCount: normalized.attempts.length,
          },
        });
      }

      if (normalized.won) {
        clearToasts();
        addToast({
          kind: "success",
          title:
            mode === "infinite"
              ? t("game.win_title_infinite")
              : t("game.win_title"),
          message:
            mode === "infinite"
              ? t("game.win_message_infinite")
              : t("game.win_message"),
        });
        triggerWinConfetti();
      } else if (normalized.finished) {
        clearToasts();
        addToast({
          kind: "warning",
          title:
            mode === "infinite"
              ? t("game.lost_title_infinite")
              : t("game.lost_title"),
          message:
            mode === "infinite"
              ? t("game.lost_message_infinite")
              : t("game.lost_message"),
        });
      }
    })().catch((e) => {
      console.error(e);
      if (cancelled) return;
      showSession({ mode, dayKey: "", status: "error" });
    });

    return () => {
      cancelled = true;
    };
  }, [mode, infiniteKey, loadRetry, addToast, clearToasts, showSession]);

  // Global dayKey for Home
  useEffect(() => {
    if (mode) return;
    let cancelled = false;
    // El día anterior pudo vencer: no se muestra hasta confirmarlo.
    setHomeDayKey("");
    (async () => {
      try {
        const meta = await apiMeta("classic");
        if (!cancelled) setHomeDayKey(meta.dayKey);
      } catch (e) {
        console.error(e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const changeMode = useCallback((newMode) => {
    if (newMode !== mode) {
      trackLocalMetricEvent({
        type: "mode_changed",
        ts: Date.now(),
        mode: newMode || "home",
        dayKey: dayKey || "unknown",
        meta: {
          fromMode: mode || "home",
          toMode: newMode || "home",
        },
      });
    }

    if (newMode) {
      try {
        localStorage.setItem("pokedleplus:lastMode", newMode);
      } catch {}
    }
    setMode(newMode);
  }, [dayKey, mode]);

  const handleTryWithItem = useCallback(
    async (pick) => {
      const origin = sessionRef.current;
      if (!pick || origin?.status !== "ready" || origin.mode !== mode) return;

      const { dayKey, state } = origin;
      const id = gameId(origin.mode, dayKey);
      // Un intento por partida a la vez, aunque se haya salido y vuelto a entrar.
      if (pendingRef.current.has(id)) return;

      if (state.finished) {
        addToast({
          kind: state.won ? "info" : "warning",
          title: state.won
            ? t("game.already_played_title")
            : t("game.lost_title"),
          message: state.won
            ? t("game.day_end_message")
            : t("game.lost_message"),
        });
        return;
      }

      if (state.attempts.some((a) => a.id === pick.id)) {
        addToast({
          kind: "info",
          title: t("game.already_tried_title"),
          message: t("game.already_tried_message"),
        });
        return;
      }

      pendingRef.current.add(id);
      setPending(new Set(pendingRef.current));
      setError("");

      const shownNow = () => {
        const current = sessionRef.current;
        return current && gameId(current.mode, current.dayKey) === id
          ? current
          : null;
      };

      try {
        const activeMode = origin.mode;
        let p, g;

        if (activeMode === "infinite") {
          // En modo infinito, usamos la data local
          const targetIdx =
            fnv1a(`secret-local:${dayKey}`) % pokemonData.length;
          const target = pokemonData[targetIdx];
          p = pokemonData.find((pk) => pk.id === pick.id);

          if (!target || !p) {
            throw new Error("Pokémon data not found locally");
          }

          const comparison = compareGuess({ target, guess: p });
          g = { comparison };
        } else {
          // En otros modos, seguimos usando la API
          const [pokeRes, guessRes] = await Promise.all([
            apiPokemon(pick.id, activeMode),
            apiGuess(pick.id, dayKey, activeMode),
          ]);
          p = pokeRes;
          g = guessRes;
        }

        const attempt = {
          id: p.id,
          name: p.name,
          sprite: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${p.id}.png`,
          types: Array.isArray(p.types)
            ? p.types
            : typeof p.types === "string"
              ? p.types.split(",").map((t) => t.trim())
              : [],
          habitat: p.habitat ?? "unknown",
          color: p.color ?? "unknown",
          gen: Number(p.gen || 1),
          evolution_stage: Number(p.evolution_stage || 1),
          height_dm: Number(p.height_dm || 0),
          weight_hg: Number(p.weight_hg || 0),
          columns: g?.comparison?.columns || {},
          isCorrect: Boolean(g?.comparison?.isCorrect),
        };

        // La respuesta pertenece a la partida que la pidió, esté o no en pantalla.
        // Si no está lista en pantalla, su registro es lo guardado.
        const shown = shownNow();
        const base =
          shown?.status === "ready"
            ? shown.state
            : loadState(dayKey, activeMode);
        if (base.finished || base.attempts.some((a) => a.id === attempt.id)) {
          return;
        }

        const nextAttempts = [attempt, ...base.attempts];
        const isWin = Boolean(attempt.isCorrect);
        const modeMaxAttempts = getMaxAttempts(activeMode);
        const isOutOfAttempts = !isWin && nextAttempts.length >= modeMaxAttempts;

        const next = {
          dayKey,
          attempts: nextAttempts,
          finished: isWin || isOutOfAttempts,
          won: isWin,
        };

        saveState(next, activeMode);

        if (next.finished) {
          trackLocalMetricEventOnce({
            type: "game_finished",
            ts: Date.now(),
            mode: activeMode,
            dayKey,
            meta: {
              won: next.won,
              attemptsCount: next.attempts.length,
            },
          });
        }

        if (shown?.status !== "ready") {
          // Queda guardada; los efectos visibles se verán al volver a esa partida.
          // La estadística no puede esperar a que se reabra: en pantalla la registra App.
          if (next.finished) {
            recordGameResult(activeMode, dayKey, next.won, next.attempts.length);
          }
          setSavedRevision((n) => n + 1);
          window.dispatchEvent(new Event(GAME_SAVED_EVENT));
          return;
        }

        showSession({ ...shown, state: next });
        scheduleReveal();

        if (isWin) {
          addToast({
            kind: "success",
            title:
              mode === "infinite"
                ? t("game.win_title_infinite")
                : t("game.win_title"),
            message:
              mode === "infinite"
                ? t("game.win_message_infinite")
                : t("game.win_message"),
          });
          triggerWinConfetti();
        } else if (isOutOfAttempts) {
          addToast({
            kind: "warning",
            title:
              mode === "infinite"
                ? t("game.lost_title_infinite")
                : t("game.lost_title"),
            message:
              mode === "infinite"
                ? t("game.lost_message_infinite")
                : t("game.lost_message"),
          });
        }
      } catch (e) {
        console.error(e);
        if (!shownNow()) return;
        setError(`${t("game.try_error")} ${e.message}`);
        addToast({
          kind: "error",
          title: t("game.try_failed_title"),
          message: String(e.message || t("game.try_again")),
        });
      } finally {
        pendingRef.current.delete(id);
        setPending(new Set(pendingRef.current));
      }
    },
    [mode, t, addToast, scheduleReveal, showSession],
  );

  return {
    mode,
    dayKey,
    state,
    busy,
    ready,
    loadError,
    retryLoad,
    savedRevision,
    error,
    setError,
    canReveal,
    changeMode,
    handleTryWithItem,
    nextInfinite,
  };
}
