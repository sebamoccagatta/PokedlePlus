import { test, expect } from "@playwright/test";
import { POKEMON, adivinar, invocar, objetivo, porNombre } from "../../../apoyo/backend.js";
import { MODOS_GENERACION, TOTAL_POR_GENERACION } from "../../../apoyo/entorno.js";

const ficha = async (p, mode) =>
  (await invocar("pokemon", { ruta: `/api/pokemon/${p.id}`, query: { mode } })).json;

/** Recorre la búsqueda real, página por página, y junta los ids del pool. */
async function pool(mode, q) {
  const ids = [];
  for (let offset = 0; ; ) {
    const { json } = await invocar("search", { query: { q, mode, offset: String(offset) } });
    ids.push(...json.items.map((i) => i.id));
    if (!json.hasMore) return ids;
    offset = json.nextOffset;
  }
}

test.describe("pools acumulativos", () => {
  for (const [i, modo] of MODOS_GENERACION.entries()) {
    test(`${modo} admite desde Gen I hasta Gen ${i + 1} y nada posterior`, async () => {
      const habilitados = POKEMON.filter((p) => p.gen <= i + 1);
      expect(habilitados).toHaveLength(TOTAL_POR_GENERACION[i]);
      const esperados = habilitados.filter((p) => p.name.includes("a")).map((p) => p.id);
      expect((await pool(modo, "a")).sort((a, b) => a - b)).toEqual(esperados);
    });
  }

  for (const modo of ["classic", "infinite"]) {
    test(`${modo} usa las nueve generaciones`, async () => {
      const esperados = POKEMON.filter((p) => p.name.includes("a")).map((p) => p.id);
      expect((await pool(modo, "a")).sort((a, b) => a - b)).toEqual(esperados);
    });
  }

  test("el objetivo diario siempre pertenece al pool de su modo", async () => {
    for (const [i, modo] of MODOS_GENERACION.entries()) {
      for (let d = 1; d <= 28; d++) {
        const p = await objetivo(modo, `2026-02-${String(d).padStart(2, "0")}`);
        expect(p.gen, `${modo} día ${d}: ${p.name}`).toBeLessThanOrEqual(i + 1);
      }
    }
  });
});

test.describe("datos históricos por modo", () => {
  const casos = [
    ["pikachu", "evolution_stage", { gen1: 1, gen2: 2, gen9: 2, classic: 2, infinite: 2 }],
    ["magnemite", "types", {
      gen1: ["electric"], gen2: ["electric", "steel"], gen9: ["electric", "steel"],
      classic: ["electric", "steel"], infinite: ["electric", "steel"],
    }],
    ["clefairy", "types", {
      gen1: ["normal"], gen5: ["normal"], gen6: ["fairy"], gen9: ["fairy"], classic: ["fairy"], infinite: ["fairy"],
    }],
  ];
  for (const [nombre, campo, porModo] of casos) {
    for (const [modo, valor] of Object.entries(porModo)) {
      test(`${nombre} en ${modo}: ${campo} = ${valor}`, async () => {
        expect((await ficha(porNombre(nombre), modo))[campo]).toEqual(valor);
      });
    }
  }

  test("ningún modo muestra un tipo anterior a su aparición", async () => {
    for (const [i, modo] of MODOS_GENERACION.entries()) {
      const gen = i + 1;
      const fichas = await Promise.all(POKEMON.filter((p) => p.gen <= gen).map((p) => ficha(p, modo)));
      const prohibidos = [...(gen < 2 ? ["steel", "dark"] : []), ...(gen < 6 ? ["fairy"] : [])];
      const anacronicos = fichas.filter((p) => p.types.some((t) => prohibidos.includes(t))).map((p) => p.name);
      expect(anacronicos, modo).toEqual([]);
      expect(fichas.every((p) => p.types.length >= 1), modo).toBe(true);
    }
  });

  test("Clásico e Infinito devuelven los datos actuales sin alterar", async () => {
    for (const modo of ["classic", "infinite"]) {
      const fichas = await Promise.all(POKEMON.map((p) => ficha(p, modo)));
      expect(fichas.map((p) => [p.id, p.types, p.evolution_stage]))
        .toEqual(POKEMON.map((p) => [p.id, p.types, p.evolution_stage]));
    }
  });

  test("guess compara con la ficha histórica del modo, no con la actual", async () => {
    // Se busca un día cuyo objetivo de Gen I tenga otra ficha hoy.
    let dia, meta;
    for (let i = 0; i < 365 && !meta; i++) {
      dia = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
      const p = await objetivo("gen1", dia);
      if (JSON.stringify((await ficha(p, "gen1")).types) !== JSON.stringify(p.types)) meta = p;
    }
    expect(meta, "la semilla ficticia debe dar al menos un caso").toBeTruthy();
    const { json } = await adivinar(meta.id, "gen1", dia);
    expect(json.comparison.isCorrect).toBe(true);
    // Contra un Pokémon de Gen I de tipo único igual al tipo histórico, el tipo 1 debe coincidir.
    const historica = await ficha(meta, "gen1");
    const par = POKEMON.find((p) => p.gen === 1 && p.id !== meta.id && p.types.length === 1 && p.types[0] === historica.types[0]);
    expect((await adivinar(par.id, "gen1", dia)).json.comparison.columns.type1).toBe("correct");
  });
});
