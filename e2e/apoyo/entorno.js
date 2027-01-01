// Constantes compartidas. Todo es ficticio: ni la semilla ni el día corresponden a producción.
export const SEMILLA_FICTICIA = "semilla-ficticia-solo-para-pruebas";
export const DIA = "2026-03-10";
export const DIA_SIGUIENTE = "2026-03-11";
// 12:00 en Argentina (UTC-3).
export const AHORA = "2026-03-10T15:00:00.000Z";
export const ZONA = "America/Argentina/Buenos_Aires";

export const PUERTO_BUILD = 4317;
export const PUERTO_STRICT = 4318;

export const MODOS_GENERACION = Array.from({ length: 9 }, (_, i) => `gen${i + 1}`);
export const MODOS_DIARIOS = ["classic", ...MODOS_GENERACION];
export const TOTAL_POR_GENERACION = [151, 251, 386, 493, 649, 721, 809, 905, 1025];
export const LIMITES = {
  classic: 30, infinite: 30,
  gen1: 20, gen2: 20, gen3: 20, gen4: 20, gen5: 20,
  gen6: 30, gen7: 30, gen8: 30, gen9: 30,
};
