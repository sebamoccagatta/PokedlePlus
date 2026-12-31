import { test, expect } from "@playwright/test";
import { isDeepStrictEqual } from "node:util";

const LIMITE = 5_000;
const PAUSA = 100;
const ESTABLES = 5;

const cumple = (valor, esperado) => {
  try { expect(valor).toEqual(esperado); return true; } catch { return false; }
};

/**
 * Verifica un defecto conocido por su FIRMA EXACTA, no por "algo falló".
 *
 *  - observar():   lee el estado; si lanza (selector roto, TypeError, API caída) la prueba sale en rojo.
 *  - defectuoso:   valor literal que produce hoy el defecto, y ningún otro.
 *  - correcto:     valor esperado tras la corrección (admite comparadores como expect.arrayContaining).
 *
 * Solo si lo observado es exactamente `defectuoso`, y se mantiene, la prueba cuenta como fallo esperado.
 * Si es `correcto`, sale en rojo pidiendo mover la prueba. Cualquier otro valor también sale en rojo.
 * Debe ser la última instrucción de la prueba.
 */
export async function defectoConocido(id, { motivo, observar, correcto, defectuoso }) {
  const info = test.info();
  if (info.errors.length) throw new Error(`${id}: la prueba ya tenía errores antes de observar el defecto`);
  if (cumple(defectuoso, correcto)) throw new Error(`${id}: la firma defectuosa también cumple lo correcto; no distingue nada`);

  const fin = Date.now() + LIMITE;
  let valor;
  let iguales = 0;
  while (iguales < ESTABLES) {
    valor = await observar();
    iguales = isDeepStrictEqual(valor, defectuoso) ? iguales + 1 : 0;
    if (!iguales && Date.now() > fin) break;
    await new Promise((r) => setTimeout(r, PAUSA));
  }

  if (iguales < ESTABLES) {
    if (cumple(valor, correcto)) {
      throw new Error(`DEFECTO_NO_REPRODUCIDO ${id}: se observa el comportamiento correcto. Si se corrigió, mover la prueba a correcto/.`);
    }
    throw new Error(`FALLO_DISTINTO ${id}: no coincide con el defecto documentado (${motivo}).\n` +
      `Observado:  ${JSON.stringify(valor)}\nDocumentado: ${JSON.stringify(defectuoso)}`);
  }

  info.annotations.push({ type: "defecto-conocido", description: `${id}: ${motivo}` });
  if (!process.env.MOSTRAR_FALLOS) test.fail(true, `${id}: ${motivo}`);
  expect(valor, `${id}: ${motivo}`).toEqual(correcto);
}
