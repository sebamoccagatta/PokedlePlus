import { useEffect, useState } from "react";
import { readStats } from "../utils/statistics.js";

export { recordGameResult } from "../utils/statistics.js";

const NO_STATS = { totalGames: 0, wins: 0, currentStreak: 0, maxStreak: 0, distribution: {}, lastPlayedDay: null };

// `savedRevision` cambia cuando cambia algo guardado, en esta pestaña o en otra. `refreshKey` cambia al abrir
// el modal: se lee otra vez aunque no haya llegado ningún aviso.
export function useStats(mode, savedRevision, refreshKey) {
  const shownMode = mode || "classic";
  const [loaded, setLoaded] = useState({ mode: null, stats: null });

  useEffect(() => {
    // Si la lectura falla se conserva lo que ya se mostraba de esa variante.
    const stats = readStats(shownMode);
    setLoaded((prev) => (stats ? { mode: shownMode, stats } : prev));
  }, [shownMode, savedRevision, refreshKey]);

  return loaded.mode === shownMode ? loaded.stats : NO_STATS;
}
