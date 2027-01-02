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

/** Toma el candado de una partida desde `page` y devuelve la función que lo suelta. */
export async function tomarCandado(page, modo, dia) {
  await page.evaluate((nombre) => new Promise((tomado) => {
    navigator.locks.request(nombre, () => new Promise((soltar) => { window.__soltar = soltar; tomado(); }));
  }), candado(clavePartida(modo, dia)));
  return () => page.evaluate(() => window.__soltar());
}
export const enEspera = (page, modo, dia) => page.evaluate(
  async (nombre) => (await navigator.locks.query()).pending.filter((l) => l.name === nombre).length,
  candado(clavePartida(modo, dia)),
);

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
