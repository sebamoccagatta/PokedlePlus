import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { invocar, nuevaIp } from "./backend.js";
import { AHORA } from "./entorno.js";
import { spriteSvg } from "./sprites.js";
import { Juego } from "./juego.js";

const require = createRequire(import.meta.url);
const FUENTE = readFileSync(require.resolve("@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2"));
const CSS_FUENTE = `@font-face{font-family:"Outfit";font-weight:100 900;font-display:block;src:url(https://fonts.gstatic.com/outfit.woff2) format("woff2")}`;

/** API simulada de una prueba: handlers reales + fallos programables + registro de pedidos. */
class Api {
  constructor() {
    this.ahora = AHORA;
    this.ip = nuevaIp();
    this.pedidos = [];
    this.reglas = [];
  }
  /** Responde con un estado HTTP; `veces` limita cuántas (por defecto, siempre). */
  responder(funcion, estado, cuerpo = { error: "SIMULADO" }, veces = Infinity) {
    this.reglas.push({ funcion, estado, cuerpo, veces });
  }
  cortarRed(funcion, veces = Infinity) { this.reglas.push({ funcion, corte: true, veces }); }
  /**
   * Retiene las respuestas (opcionalmente, solo las que cumplan `filtro`) hasta llamar a la función devuelta.
   * Esa función acepta `{ estado, cuerpo }` para que lo retenido termine en error en vez de responder normal.
   */
  retener(funcion, filtro = () => true) {
    let soltar;
    const espera = new Promise((r) => { soltar = r; });
    const regla = { funcion, filtro, espera, veces: Infinity };
    this.reglas.push(regla);
    return (falla) => { this.reglas = this.reglas.filter((r) => r !== regla); soltar(falla); };
  }
  de(funcion) { return this.pedidos.filter((p) => p.funcion === funcion); }

  async atender(route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const funcion = url.pathname.split("/")[2];
    const query = Object.fromEntries(url.searchParams);
    const registro = { funcion, metodo: pedido.method(), ruta: url.pathname, query, cuerpo: pedido.postDataJSON() };
    this.pedidos.push(registro);

    const regla = this.reglas.find((r) => r.funcion === funcion && r.veces > 0 && (!r.filtro || r.filtro(registro)));
    if (regla) {
      regla.veces -= 1;
      if (regla.corte) return route.abort("connectionrefused");
      if (regla.espera) {
        const falla = await regla.espera;
        if (falla) return route.fulfill({ status: falla.estado, json: falla.cuerpo ?? { error: "SIMULADO" } });
      } else return route.fulfill({ status: regla.estado, json: regla.cuerpo });
    }
    const r = await invocar(funcion, {
      metodo: pedido.method(), ruta: url.pathname, query, cuerpo: pedido.postData() ?? undefined, ip: this.ip, ahora: this.ahora,
    });
    // Sin caché HTTP: cada prueba controla sola lo que ve el navegador.
    return route.fulfill({ status: r.estado, headers: { ...r.cabeceras, "cache-control": "no-store" }, body: r.texto });
  }
}

/** Todo pedido que no sea local, API simulada o recurso autorizado se corta y hace fallar la prueba. */
async function aislarRed(context, baseURL, api, inesperados) {
  const local = new URL(baseURL).host;
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    try {
      if (url.host === local) {
        return url.pathname.startsWith("/api/") ? await api.atender(route) : await route.continue();
      }
      if (url.host === "fonts.googleapis.com") return await route.fulfill({ contentType: "text/css", body: CSS_FUENTE });
      if (url.href === "https://fonts.gstatic.com/outfit.woff2") {
        return await route.fulfill({ contentType: "font/woff2", headers: { "access-control-allow-origin": "*" }, body: FUENTE });
      }
      const sprite = url.href.match(/^https:\/\/raw\.githubusercontent\.com\/PokeAPI\/sprites\/master\/sprites\/pokemon\/(\d+)\.png$/);
      if (sprite) return await route.fulfill({ contentType: "image/svg+xml", body: spriteSvg(Number(sprite[1])) });
      inesperados.push(`${route.request().method()} ${url.href}`);
      return await route.abort("blockedbyclient");
    } catch (e) {
      // La página pudo cerrarse o navegar con el pedido en vuelo.
      if (!/closed|already handled|Target page/i.test(e.message)) inesperados.push(`error al atender ${url.pathname}: ${e.message}`);
    }
  });
  await context.routeWebSocket(/.*/, (ws) => {
    if (new URL(ws.url()).host === local) return ws.connectToServer();
    inesperados.push(`WS ${ws.url()}`);
    return ws.close();
  });
}

/**
 * page.clock reemplaza los temporizadores y se traga lo que lancen sus callbacks: sin esto, un error
 * dentro de setTimeout o requestAnimationFrame no llega a `weberror`. Se instala DESPUÉS del reloj.
 */
function informarErroresDeTemporizadores() {
  for (const nombre of ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"]) {
    const original = window[nombre];
    window[nombre] = (fn, ...resto) => original.call(window, typeof fn !== "function" ? fn : (...args) => {
      try { return fn(...args); } catch (e) { window.reportError(e); }
    }, ...resto);
  }
}

export const test = base.extend({
  api: async ({}, use) => { await use(new Api()); },
  inesperados: async ({}, use) => { await use([]); },
  erroresPagina: async ({}, use) => { await use([]); },
  context: async ({ context, baseURL, api, inesperados, erroresPagina }, use, testInfo) => {
    await aislarRed(context, baseURL, api, inesperados);
    // Portapapeles observable y sin Web Share: el texto copiado queda en window.__copiado.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (texto) => { window.__copiado = texto; } },
      });
    });
    context.on("weberror", (e) => erroresPagina.push(String(e.error())));
    await use(context);
    // Un defecto conocido no puede tapar un problema ajeno: sin esto, el error de abajo se
    // contaría como el "fallo esperado" de la prueba.
    if (inesperados.length || erroresPagina.length) testInfo.expectedStatus = "passed";
    expect(inesperados, "pedidos de red no autorizados").toEqual([]);
    expect(erroresPagina, "excepciones sin capturar en la página").toEqual([]);
  },
  page: async ({ page }, use) => {
    await page.clock.install({ time: AHORA });
    await page.context().addInitScript(informarErroresDeTemporizadores);
    await use(page);
  },
  juego: async ({ page, api }, use) => { await use(new Juego(page, api)); },
});
export { expect };
