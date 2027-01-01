// B9: las flechas del texto compartido son inversas a las de la pantalla.
// "higher" = el intento es MAYOR que el secreto (gameLogic). La pantalla muestra ↓ ("buscá más bajo").
import { test, expect } from "@playwright/test";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { DIA } from "../../../apoyo/entorno.js";
import { arrow } from "../../../../frontend/src/ui.js";
import { generateShareText } from "../../../../frontend/src/utils/share.js";

test("B9 · la flecha compartida coincide con la flecha que se ve en pantalla", async () => {
  const columns = { type1: "correct", type2: "correct", habitat: "correct", color: "correct", evolution: "higher", height: "higher", weight: "lower" };
  expect([arrow("higher"), arrow("lower")]).toEqual(["↓", "↑"]);
  await defectoConocido("B9", {
    motivo: "utils/share.js mapea higher→🔼 y lower→🔽, opuesto a ui.js arrow()",
    observar: () => generateShareText("gen1", DIA, [{ columns }], false, 0, {}).split("\n").find((l) => l.includes("🟩")),
    correcto: "🟩🟩🟩🟩🔽🔽🔼",
    defectuoso: "🟩🟩🟩🟩🔼🔼🔽",
  });
});
