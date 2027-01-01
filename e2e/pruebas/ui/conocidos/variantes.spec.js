// Hallazgos de la Fase 0.
import { test, expect } from "../../../apoyo/fixtures.js";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { erroneos, objetivo } from "../../../apoyo/backend.js";
import { Juego } from "../../../apoyo/juego.js";

const ids = (partida) => partida.attempts.map((x) => x.id);

test("N1 · una pestaña desactualizada no pisa la victoria de otra", async ({ juego, api, context }) => {
  const otra = new Juego(await context.newPage(), api);
  await juego.entrar("gen1");
  await otra.entrar("gen1");
  const meta = await objetivo("gen1");
  const [fallo] = await erroneos("gen1", 1);
  await juego.intentar(meta);
  expect((await juego.partida("gen1")).won).toBe(true);
  await otra.intentar(fallo);
  await defectoConocido("N1", {
    motivo: "cada pestaña guarda su state completo sin releer localStorage",
    observar: async () => {
      const p = await juego.partida("gen1");
      return { won: p.won, ids: ids(p) };
    },
    correcto: { won: true, ids: expect.arrayContaining([meta.id]) },
    defectuoso: { won: false, ids: [fallo.id] },
  });
});

test("I6 · Silueta no expone el nombre en el alt ni en localStorage antes de terminar", async ({ juego }) => {
  const p = await objetivo("classic");
  await juego.abrirSilueta();
  await defectoConocido("I6", {
    motivo: "alt={target.name} desde la etapa 1 y target completo persistido",
    observar: async () => {
      const guardada = await juego.partida("silhouette");
      return {
        terminada: guardada.finished,
        nombreEnAlt: (await juego.imagenSilueta().getAttribute("alt")) === p.name,
        nombreGuardado: JSON.stringify(guardada).includes(p.name),
      };
    },
    correcto: { terminada: false, nombreEnAlt: false, nombreGuardado: false },
    defectuoso: { terminada: false, nombreEnAlt: true, nombreGuardado: true },
  });
});
