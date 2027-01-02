// Control de localStorage y de la exclusión mutua desde las pruebas: fallos, pestañas sordas y candados tomados.
import { clavePartida } from "./juego.js";

/** Contrato con frontend/src/utils/persistence.js: un candado por clave guardada. */
export const candado = (clave) => `lock:${clave}`;

/**
 * Instala fallos programables. Se activan y desactivan con `fallar(page, {...})`:
 *  - escritura / lectura: prefijo de clave cuya operación lanza.
 *  - sorda: la pestaña no recibe eventos `storage` (congelada o con el evento todavía en camino).
 */
export async function conFallos(page) {
  await page.addInitScript(() => {
    window.__fallos = {};
    const { setItem, getItem } = Storage.prototype;
    const toca = (area, prefijo, k) => area === window.localStorage && prefijo && String(k).startsWith(prefijo);
    Storage.prototype.setItem = function (k, v) {
      if (toca(this, window.__fallos.escritura, k)) throw new DOMException("sin espacio", "QuotaExceededError");
      return setItem.call(this, k, v);
    };
    Storage.prototype.getItem = function (k) {
      if (toca(this, window.__fallos.lectura, k)) throw new DOMException("no se pudo leer", "UnknownError");
      return getItem.call(this, k);
    };
    window.addEventListener("storage", (e) => { if (window.__fallos.sorda) e.stopImmediatePropagation(); }, true);
  });
}
export const fallar = (page, fallos) => page.evaluate((f) => { window.__fallos = f; }, fallos);

/** Lo mismo que provoca una pestaña congelada al volver a primer plano. */
export const despertar = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

/** Toma el candado de una clave guardada desde `page` y devuelve la función que lo suelta. */
export async function tomarCandadoDe(page, clave) {
  await page.evaluate((nombre) => new Promise((tomado) => {
    navigator.locks.request(nombre, () => new Promise((soltar) => { window.__soltar = soltar; tomado(); }));
  }), candado(clave));
  return () => page.evaluate(() => window.__soltar());
}
export const tomarCandado = (page, modo, dia) => tomarCandadoDe(page, clavePartida(modo, dia));
/** Cuántos tienen (`held`) y cuántos esperan (`pending`) el candado de una clave, en todas las pestañas. */
export const estadoCandado = (page, clave) => page.evaluate(async (nombre) => {
  const { held, pending } = await navigator.locks.query();
  return { held: held.filter((l) => l.name === nombre).length, pending: pending.filter((l) => l.name === nombre).length };
}, candado(clave));
export const enEspera = async (page, modo, dia) => (await estadoCandado(page, clavePartida(modo, dia))).pending;

/**
 * Detiene a `page` una vez, justo antes de escribir `clave`, con todo lo que necesitaba ya leído. Leer y escribir
 * es código síncrono: solo se puede intercalar otra pestaña frenando el hilo, y eso hace el pedido síncrono.
 * Mientras está detenida no se puede evaluar nada en ella.
 */
export async function pausarAlEscribir(page, clave) {
  let avisar, soltar;
  const detenida = new Promise((r) => { avisar = r; });
  const seguir = new Promise((r) => { soltar = r; });
  await page.route("**/__pausa", async (route) => { avisar(); await seguir; await route.fulfill({ body: "" }); });
  await page.evaluate((buscada) => {
    const { setItem } = Storage.prototype;
    let falta = true;
    Storage.prototype.setItem = function (k, v) {
      if (falta && this === window.localStorage && k === buscada) {
        falta = false;
        const pedido = new XMLHttpRequest();
        pedido.open("GET", "/__pausa", false);
        pedido.send();
      }
      return setItem.call(this, k, v);
    };
  }, clave);
  return { detenida, soltar };
}

/**
 * Demora el aviso de que una escritura terminó. El candado ya se soltó y lo escrito ya está: es el instante en
 * que otra pestaña puede guardar antes de que esta siga. `retenerEntrega` devuelve la función que lo entrega.
 */
export const conEntregas = (page) => page.addInitScript(() => {
  const { request } = LockManager.prototype;
  window.__entregas = { prefijo: null, pendientes: [] };
  LockManager.prototype.request = async function (nombre, ...resto) {
    const r = await request.call(this, nombre, ...resto);
    const { prefijo, pendientes } = window.__entregas;
    if (prefijo && nombre.startsWith(prefijo)) await new Promise((seguir) => pendientes.push(seguir));
    return r;
  };
});
export async function retenerEntrega(page, prefijo) {
  await page.evaluate((p) => { window.__entregas.prefijo = p; }, candado(prefijo));
  return async () => {
    await page.evaluate(() => {
      const { pendientes } = window.__entregas;
      window.__entregas.prefijo = null;
      for (const seguir of pendientes.splice(0)) seguir();
    });
    await asentar(page);
  };
}
/** Vueltas del ciclo de eventos para que la app termine lo que tiene en curso y React pinte. */
export const asentar = (page) => page.evaluate(async () => {
  for (let i = 0; i < 20; i++) await new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = ok; c.port2.postMessage(0); });
  await new Promise((ok) => requestAnimationFrame(ok));
});
export const retenidas = (page) => page.evaluate(() => window.__entregas.pendientes.length);

/** Navegador sin Web Locks. */
export const sinCandados = (page) => page.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, "locks", { value: undefined, configurable: true });
});

/**
 * Pestaña del mismo origen que no ejecuta la app, para escribir "por fuera". Con la app abierta recuperaría lo que
 * falte contar y taparía el defecto. Tiene que ser un archivo que exista: si no, el servidor responde la app.
 */
export async function sinApp(context) {
  const page = await context.newPage();
  await page.goto("/logo.png");
  if (await page.locator("#root").count()) throw new Error("la pestaña auxiliar ejecuta la app");
  return page;
}
