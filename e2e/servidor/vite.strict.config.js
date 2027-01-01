// Dev server para las pruebas: conserva el doble montaje de React.StrictMode.
// No usa frontend/vite.config.js porque su PWA con devOptions reescribe frontend/dev-dist (versionado).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "../..");
const delFrontend = createRequire(path.join(raiz, "frontend/package.json"));
const react = (await import(pathToFileURL(delFrontend.resolve("@vitejs/plugin-react")).href)).default;

export default {
  root: path.join(raiz, "frontend"),
  cacheDir: path.join(raiz, "e2e/.tmp/vite-strict"),
  plugins: [(react.default ?? react)()],
  resolve: { alias: { "@shared": path.join(raiz, "shared") } },
  server: { hmr: false, watch: null, fs: { allow: [raiz] } },
};
