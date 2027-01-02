import { useState, useEffect, useRef, useCallback } from "react";
import { apiGuess, apiMeta, apiPokemon } from "../api.js";
import { DAILY_MODE_IDS } from "../utils/dailyMission.js";
import { recordGameResult, syncStats } from "../utils/statistics.js";
import pokemonData from "../data/pokemon.json";
import { compareGuess, fnv1a } from "../utils/gameLogic.js";
import { getMaxAttempts } from "../constants/game.js";
import {
  trackLocalMetricEvent,
  trackLocalMetricEventOnce,
} from "../utils/localMetrics.js";
import {
  commitProgress,
  parseProgress,
  readProgress,
  sameProgress,
  settleProgress,
} from "../utils/gameProgress.js";
import { getText, setText } from "../utils/persistence.js";
import confetti from "canvas-confetti";

const STORAGE_PREFIX = "pokedleplus:v1:";
const EMPTY_STATE = { attempts: [], finished: false, won: false };
// Claves cuyo cambio en otra pestaña afecta lo que se muestra.
const SHARED_KEYS = /^pokedleplus:(v1|stats):/;
const STATS_MODES = [...DAILY_MODE_IDS, "infinite"];
// Se emite cuando cambia una partida guardada que no está en pantalla.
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

// Cómo se lee y se escribe una partida. Ver utils/gameProgress.js.
function gameEntry(dayKey, mode) {
  const max = getMaxAttempts(mode);
  return {
    key: storageKey(dayKey, mode),
    max,
    parse: (raw) => parseProgress(raw, max),
    build: ({ attempts, finished, won }) => ({ dayKey, attempts, finished, won }),
  };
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
  // `confirmed` es lo último que esta pestaña vio guardado; `state` le suma lo que no pudo guardar.
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);
  const [loadRetry, setLoadRetry] = useState(0);
  // Partidas con un intento en vuelo.
  const pendingRef = useRef(new Set());
  const [pending, setPending] = useState(() => new Set());
  // Intentos respondidos que no se pudieron guardar, por partida.
  const unsavedRef = useRef(new Map());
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
    return getText("pokedleplus:infiniteKey") || "";
  });

  const nextInfinite = useCallback(() => {
    const next = "inf-" + Math.random().toString(36).substring(2, 11);
    setText("pokedleplus:infiniteKey", next);
    setInfiniteKey(next);
  }, []);

  const showSession = useCallback((next) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const retryLoad = useCallback(() => setLoadRetry((n) => n + 1), []);

  const notifySaved = useCallback(() => {
    setSavedRevision((n) => n + 1);
    window.dispatchEvent(new Event(GAME_SAVED_EVENT));
  }, []);

  /** Contabiliza una partida guardada terminada. Si falla o se interrumpe, la recupera el próximo syncStats. */
  const recordResult = useCallback(async (mode, dayKey, { won, attempts }) => {
    if (await recordGameResult(mode, dayKey, won, attempts.length)) notifySaved();
  }, [notifySaved]);

  const recoverStats = useCallback(async (modes) => {
    if (await syncStats(modes)) notifySaved();
  }, [notifySaved]);

  const unsavedOf = (mode, dayKey) =>
    unsavedRef.current.get(gameId(mode, dayKey)) ?? [];

  /** La partida en pantalla, si es esa y terminó de cargar. */
  const shownGame = (mode, dayKey) => {
    const current = sessionRef.current;
    return current?.status === "ready" &&
      gameId(current.mode, current.dayKey) === gameId(mode, dayKey)
      ? current
      : null;
  };

  /** Guarda lo pendiente de una partida, más `attempt` si hay, sobre lo que esté guardado en ese momento. */
  const commit = useCallback(
    async (mode, dayKey, attempt = null) => {
      const id = gameId(mode, dayKey);
      const pendingAttempts = [...unsavedOf(mode, dayKey), ...(attempt ? [attempt] : [])];
      const entry = gameEntry(dayKey, mode);
      const result = await commitProgress(
        entry,
        shownGame(mode, dayKey)?.confirmed,
        pendingAttempts,
      );
      const { progress, saved, closed } = result;

      const shown = shownGame(mode, dayKey);
      const settled = settleProgress(
        entry,
        result,
        { confirmed: shown?.confirmed, unsaved: unsavedOf(mode, dayKey) },
        pendingAttempts,
      );
      if (settled.unsaved.length === 0) unsavedRef.current.delete(id);
      else unsavedRef.current.set(id, settled.unsaved);

      if (closed) {
        trackLocalMetricEventOnce({
          type: "game_finished",
          ts: Date.now(),
          mode,
          dayKey,
          meta: {
            won: progress.won,
            attemptsCount: progress.attempts.length,
          },
        });
      }

      if (shown) {
        showSession({
          ...shown,
          state: settled.progress,
          confirmed: settled.confirmed,
          saved: settled.synced,
        });
        if (closed) recordResult(mode, dayKey, progress);
        if (saved && settled.stale) commit(mode, dayKey);
      } else {
        if (closed) await recordResult(mode, dayKey, progress);
        if (saved) notifySaved();
      }
      return { ...result, shown: Boolean(shown) };
    },
    [notifySaved, recordResult, showSession],
  );

  /** Lleva a la pantalla lo que haya guardado otra pestaña, y repone lo que haya pisado. */
  const syncShown = useCallback(() => {
    const current = sessionRef.current;
    if (current?.status !== "ready") return;
    const { mode, dayKey } = current;
    const unsaved = unsavedOf(mode, dayKey);
    const read = readProgress(gameEntry(dayKey, mode), current.confirmed, unsaved);
    if (read.status !== "ok") return;

    if (!sameProgress(read.progress, current.state) || !sameProgress(read.confirmed, current.confirmed)) {
      showSession({
        ...current,
        state: read.progress,
        confirmed: read.confirmed,
      });
    }
    if (read.stale || unsaved.length > 0) commit(mode, dayKey);
  }, [commit, showSession]);

  const retrySave = useCallback(() => {
    const current = sessionRef.current;
    if (current?.status === "ready") commit(current.mode, current.dayKey);
  }, [commit]);

  useEffect(() => {
    const refresh = () => {
      syncShown();
      notifySaved();
    };
    const onStorage = (event) => {
      if (event.key !== null && !SHARED_KEYS.test(event.key)) return;
      refresh();
      // Otra pestaña pudo cerrarse antes de contabilizar, o ser de una versión anterior.
      const changed = STATS_MODES.filter((id) => event.key?.split(":").includes(id));
      if (changed.length > 0) recoverStats(changed);
    };
    // Una pestaña congelada puede no haber recibido los eventos.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      refresh();
      recoverStats(STATS_MODES);
    };
    recoverStats(STATS_MODES);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [notifySaved, recoverStats, syncShown]);

  // Solo se expone la partida si corresponde a la variante y al desafío actuales:
  // nunca se renderiza la anterior bajo la nueva, ni siquiera un instante.
  const isShown =
    session !== null &&
    session.mode === mode &&
    (mode !== "infinite" || session.dayKey === infiniteKey);
  const ready = isShown && session.status === "ready";
  const loadError = isShown && session.status === "error";
  const saveError = ready && !session.saved;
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
          setText("pokedleplus:infiniteKey", first);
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

      const unsaved = unsavedOf(mode, activeDayKey);
      const loaded = readProgress(gameEntry(activeDayKey, mode), null, unsaved);
      // No se pudo leer: puede haber una partida guardada, no se la trata como vacía.
      if (loaded.status === "failed") throw new Error("storage_read_failed");
      const normalized = loaded.progress;

      showSession({
        mode,
        dayKey: activeDayKey,
        status: "ready",
        state: normalized,
        confirmed: loaded.confirmed,
        saved: unsaved.length === 0,
      });
      if (loaded.confirmed.finished) recordResult(mode, activeDayKey, loaded.confirmed);
      if (loaded.stale || unsaved.length > 0) commit(mode, activeDayKey);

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
  }, [mode, infiniteKey, loadRetry, addToast, clearToasts, showSession, commit, recordResult]);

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
      setText("pokedleplus:lastMode", newMode);
    }
    setMode(newMode);
  }, [dayKey, mode]);

  const handleTryWithItem = useCallback(
    async (pick) => {
      // Otra pestaña pudo avanzar sin que haya llegado el aviso.
      syncShown();
      const origin = sessionRef.current;
      if (!pick || origin?.status !== "ready" || origin.mode !== mode) return;

      const { dayKey, state } = origin;
      const id = gameId(origin.mode, dayKey);
      // Un intento por partida a la vez, aunque se haya salido y vuelto a entrar.
      if (pendingRef.current.has(id)) return;

      const notifyRejected = ({ finished, won }) => {
        if (!finished) {
          addToast({
            kind: "info",
            title: t("game.already_tried_title"),
            message: t("game.already_tried_message"),
          });
          return;
        }
        addToast({
          kind: won ? "info" : "warning",
          title: won ? t("game.already_played_title") : t("game.lost_title"),
          message: won ? t("game.day_end_message") : t("game.lost_message"),
        });
      };

      if (state.finished || state.attempts.some((a) => a.id === pick.id)) {
        notifyRejected(state);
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

        // La respuesta pertenece a la partida que la pidió, esté o no en pantalla, y se aplica a lo guardado:
        // otra pestaña pudo terminarla o usar el mismo Pokémon mientras tanto.
        const result = await commit(activeMode, dayKey, attempt);
        if (!result.shown) return;
        if (!result.accepted) {
          notifyRejected(result.progress);
          return;
        }

        const isWin = result.progress.won;
        const isOutOfAttempts = result.progress.finished && !isWin;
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
    [mode, t, addToast, scheduleReveal, commit, syncShown],
  );

  return {
    mode,
    dayKey,
    state,
    busy,
    ready,
    loadError,
    retryLoad,
    saveError,
    retrySave,
    savedRevision,
    error,
    setError,
    canReveal,
    changeMode,
    handleTryWithItem,
    nextInfinite,
  };
}
