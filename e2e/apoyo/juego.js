// Único lugar que conoce el marcado actual. En el rediseño se adapta este archivo, no las pruebas.
import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { RAIZ } from "./backend.js";
import { DIA } from "./entorno.js";

const idioma = (l) => JSON.parse(readFileSync(path.join(RAIZ, `frontend/src/locales/${l}.json`), "utf8"));
export const TEXTOS = { es: idioma("es"), en: idioma("en") };

const COLUMNAS = ["type1", "type2", "gen", "habitat", "color", "evolution", "height", "weight"];
const RESULTADO_POR_COLOR = { emerald: "correct", yellow: "present", rose: "absent", sky: "numerico" };

export const clavePartida = (modo, dia = DIA) => `pokedleplus:v1:${dia}:${modo}`;
export const claveStats = (modo) => `pokedleplus:stats:${modo}`;

export class Juego {
  constructor(page, api) {
    this.page = page;
    this.api = api;
    this.t = TEXTOS.es;
    this.buscador = page.locator("#pokemon-search");
    this.filas = page.locator(".surface-hover");
    this.avisos = page.locator(".fixed.top-4.right-4");
    // Preferencias fijas salvo que la prueba las cambie: tema claro e idioma español.
    page.addInitScript(() => {
      if (!localStorage.getItem("pokedleplus:theme")) localStorage.setItem("pokedleplus:theme", "light");
      if (!localStorage.getItem("pokedleplus:locale")) localStorage.setItem("pokedleplus:locale", "es");
    });
  }

  usarIdioma(l) { this.t = TEXTOS[l]; return this; }

  /** Escribe localStorage una sola vez, antes de cargar la app. */
  async sembrar(datos) {
    await this.page.addInitScript((d) => {
      if (sessionStorage.getItem("__sembrado")) return;
      sessionStorage.setItem("__sembrado", "1");
      for (const [k, v] of Object.entries(d)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
    }, datos);
  }
  async leer(clave) {
    const v = await this.page.evaluate((k) => localStorage.getItem(k), clave);
    try { return JSON.parse(v); } catch { return v; }
  }
  stats(modo) { return this.leer(claveStats(modo)); }
  /** Estadística guardada completa y sin los ceros de la distribución (null si no hay registro). */
  async estadistica(modo) {
    const s = await this.stats(modo);
    return s && { ...s, distribution: Object.fromEntries(Object.entries(s.distribution).filter(([, n]) => n)) };
  }
  partida(modo, dia = DIA) { return this.leer(clavePartida(modo, dia)); }

  // --- Navegación -------------------------------------------------------------------------
  async abrir() {
    await this.page.goto("/");
    // El encabezado del Home muestra el día recién cuando respondió /api/meta.
    await expect(this.page.getByRole("heading", { name: "Pokedle+", exact: true })).toBeVisible();
  }
  async abrirVariantes() {
    await this.page.getByRole("button", { name: `${this.t.home.daily_games.active_title} · ${this.t.home.daily_games.play_now}` }).click();
    await this.enVariantes();
  }
  enVariantes() { return expect(this.page.getByRole("heading", { name: this.t.home.mode_hub.title })).toBeVisible(); }
  tarjeta(modo) { return this.page.getByTitle(this.t.home.modes[modo].title, { exact: true }); }
  async elegirModo(modo) {
    await this.tarjeta(modo).click();
    await this.listo(modo);
  }
  /**
   * La partida está lista cuando el encabezado muestra la clave del desafío y las filas coinciden con
   * lo guardado. El encabezado solo no alcanza: muestra la fecha del Home antes de cargar la partida.
   */
  async listo(modo) {
    const encabezado = this.page.locator("header");
    await expect(encabezado).toContainText(new RegExp(`${modo}\\s*•\\s*${modo === "infinite" ? "inf-" : "\\d{4}-"}`));
    const dia = modo === "infinite"
      ? await this.leer("pokedleplus:infiniteKey")
      : (await encabezado.textContent()).match(/\d{4}-\d{2}-\d{2}/)[0];
    const guardados = (await this.partida(modo, dia))?.attempts?.length ?? 0;
    await expect(this.filas).toHaveCount(guardados);
  }
  async entrar(modo) {
    await this.abrir();
    await this.abrirVariantes();
    await this.elegirModo(modo);
  }
  /** Vence los avisos con el reloj simulado: duran 5 s y tapan los botones del encabezado. */
  async vencerAvisos() {
    if (await this.avisos.count()) await this.page.clock.fastForward(6_000);
  }
  async cambiarModo() {
    await this.vencerAvisos();
    await this.page.getByRole("button", { name: this.t.game.change_mode }).last().click();
    await this.enVariantes();
  }
  /** Tras una recarga la app abre en Home (diseño actual): hay que volver a entrar a la variante. */
  async reanudar(modo) {
    await this.abrirVariantes();
    await this.elegirModo(modo);
  }
  async volverAlHome() { await this.page.getByRole("button", { name: this.t.home.mode_hub.back_home }).click(); }

  // --- Partida ----------------------------------------------------------------------------
  opcion(p) { return this.page.getByRole("button", { name: `${p.name} ${p.name} #${p.id}`, exact: true }); }
  async buscar(p) {
    await this.buscador.fill(p.name);
    await expect(this.opcion(p)).toBeVisible();
  }
  async elegir(p) {
    await this.buscar(p);
    await this.opcion(p).click();
  }
  async intentar(p) {
    const antes = await this.filas.count();
    await this.elegir(p);
    await expect(this.filas).toHaveCount(antes + 1);
  }
  /** Lee una fila como la ve la persona: texto, flecha y resultado según el color. */
  async leerFila(i = 0) {
    const celdas = this.filas.nth(i).locator(":scope > div");
    const n = await celdas.count();
    const columnas = n === 9 ? COLUMNAS : COLUMNAS.filter((c) => c !== "gen");
    const datos = await celdas.evaluateAll((els) => els.slice(1).map((el) => {
      const pastilla = el.firstElementChild;
      return { texto: pastilla.textContent.trim(), clase: pastilla.className };
    }));
    return Object.fromEntries(datos.map(({ texto, clase }, k) => {
      const color = clase.match(/(?:^|\s)bg-([a-z]+)-/)?.[1];
      return [columnas[k], { texto, resultado: RESULTADO_POR_COLOR[color] ?? null }];
    }));
  }
  /** Espera el revelado completo (la última columna tiene color). */
  async revelado() {
    await expect.poll(async () => (await this.leerFila()).weight.resultado).not.toBeNull();
  }

  // --- Resultado y estadísticas -------------------------------------------------------------
  resumen() { return this.page.getByText(this.t.game.session_summary.title, { exact: true }); }
  async rachaEncabezado() {
    const texto = await this.page.locator("header").textContent();
    const m = texto.match(new RegExp(`${this.t.game.daily_loop.streak_compact}\\s*(\\d+)`));
    if (!m) throw new Error(`No se encontró la racha en el encabezado: ${texto}`);
    return Number(m[1]);
  }
  async abrirEstadisticas() {
    await this.page.getByTitle(this.t.stats.title, { exact: true }).click();
    await expect(this.page.getByRole("tab", { name: this.t.stats.tabs.summary })).toBeVisible();
  }
  async copiado() { return this.page.evaluate(() => window.__copiado); }

  // --- Silueta ------------------------------------------------------------------------------
  async abrirSilueta() {
    await this.abrir();
    await this.entrarSilueta();
  }
  /** Desde el Home, sin recargar la página. */
  async entrarSilueta() {
    await this.page.getByRole("button", { name: `${this.t.home.daily_games.silhouette_title} · ${this.t.home.daily_games.play_now}` }).click();
    await expect(this.page.getByRole("heading", { name: this.t.silhouette.title })).toBeVisible();
    await expect(this.imagenSilueta()).toBeVisible();
  }
  async salirDeSilueta() {
    await this.page.getByRole("button", { name: `← ${this.t.silhouette.back_home}` }).click();
    await expect(this.page.getByRole("heading", { name: "Pokedle+", exact: true })).toBeVisible();
  }
  imagenSilueta() { return this.page.locator("img.absolute.inset-0"); }
  intentosSilueta() { return this.page.locator("li"); }
  async elegirEnSilueta(p) {
    await this.page.getByPlaceholder(this.t.silhouette.input_placeholder).fill(p.name);
    await this.opcion(p).click();
    await expect(this.page.getByText(`${this.t.silhouette.selected} ${p.name}`)).toBeVisible();
  }
  async probarSilueta() { await this.page.getByRole("button", { name: this.t.silhouette.try, exact: true }).click(); }
  async intentarSilueta(p) {
    const antes = await this.intentosSilueta().count();
    await this.elegirEnSilueta(p);
    await this.probarSilueta();
    await expect(this.intentosSilueta()).toHaveCount(antes + 1);
  }
}
