// Corre los escenarios sintéticos y exige que cada uno termine como dice su prefijo.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const env = { ...process.env };
delete env.MOSTRAR_FALLOS;
const r = spawnSync(process.execPath, [cli, "test", "--config", fileURLToPath(new URL("./playwright.config.js", import.meta.url))],
  { encoding: "utf8", env, maxBuffer: 1 << 26 });

// Prefijo -> [¿Playwright lo da por bueno?, estado, texto obligatorio en el error]
const ESPERADO = {
  ACEPTA: [true, "failed", /X: defecto documentado/],
  NO_REPRODUCIDO: [false, "failed", /DEFECTO_NO_REPRODUCIDO/],
  DISTINTO: [false, "failed", /FALLO_DISTINTO/],
  ERROR: [false, "failed", /Timeout 300ms|TypeError|previa|ya tenía errores|no distingue nada|pedidos de red no autorizados|excepciones sin capturar/],
  TIEMPO: [false, "timedOut", /./],
};
const pruebas = [];
const recorrer = (s) => { s.specs?.forEach((x) => pruebas.push(x)); s.suites?.forEach(recorrer); };
try { recorrer(JSON.parse(r.stdout)); } catch { console.error(r.stdout, r.stderr); process.exit(1); }

let mal = 0;
for (const { title, ok, tests } of pruebas) {
  const [bueno, estado, texto] = ESPERADO[title.split(" ")[0]];
  const res = tests[0].results[0];
  const errores = res.errors.map((e) => e.message).join("\n");
  const cumple = tests[0].results.length === 1 && ok === bueno && res.status === estado && texto.test(errores);
  if (!cumple) mal += 1;
  console.log(`${cumple ? "ok " : "MAL"} ${title} -> ${ok ? "aceptado" : "rojo"} (${res.status})${cumple ? "" : `\n${errores}`}`);
}
const TOTAL = 16;
if (pruebas.length !== TOTAL) { console.error(`Se esperaban ${TOTAL} escenarios y corrieron ${pruebas.length}`); mal += 1; }
process.exit(mal ? 1 : 0);
