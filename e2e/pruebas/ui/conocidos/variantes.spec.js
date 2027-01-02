// Hallazgos de la Fase 0.
import { test, expect } from "../../../apoyo/fixtures.js";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { objetivo } from "../../../apoyo/backend.js";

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
