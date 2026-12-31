// Integridad de los desafíos. Firma exacta del defecto y propiedad deseada. Ver apoyo/defecto.js.
import { test, expect } from "@playwright/test";
import { adivinar, base, erroneos, invocar, nuevaIp, objetivo } from "../../../apoyo/backend.js";
import { defectoConocido } from "../../../apoyo/defecto.js";
import { DIA } from "../../../apoyo/entorno.js";

const silueta = (dayKey, extra) => invocar("silhouette-target", { query: { dayKey, mode: "classic" }, ...extra });

test("I1 · un intento erróneo no revela el objetivo", async () => {
  const meta = await objetivo("classic");
  const [p] = await erroneos("classic", 1);
  const r = await adivinar(p.id);
  expect(r.estado).toBe(200);
  expect(r.json.comparison.isCorrect).toBe(false);
  await defectoConocido("I1", {
    motivo: "guess devuelve target {id, name, sprite} en todos los intentos",
    observar: () => r.json.target ?? null,
    correcto: null,
    defectuoso: {
      id: meta.id, name: meta.name,
      sprite: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${meta.id}.png`,
    },
  });
});

for (const [nombre, pedir] of [["guess", (d) => adivinar(25, "classic", d)], ["silhouette-target", (d) => silueta(d)]]) {
  test(`I2 · ${nombre} rechaza un día que todavía no empezó`, async () => {
    await defectoConocido("I2", {
      motivo: "dayKey solo se valida por formato y calendario, no contra la fecha actual",
      observar: async () => ({ hoy: (await pedir(DIA)).estado, futuro: (await pedir("2099-01-01")).estado }),
      correcto: { hoy: 200, futuro: 400 },
      defectuoso: { hoy: 200, futuro: 200 },
    });
  });
}

test("I3 · silhouette-target no entrega la identidad antes de terminar", async () => {
  const p = await objetivo("classic");
  await defectoConocido("I3", {
    motivo: "la respuesta incluye id, nombre y una URL de sprite que contiene el id",
    observar: async () => {
      const r = await silueta(DIA);
      return { estado: r.estado, nombre: r.texto.includes(p.name), id: r.json.target.id === p.id };
    },
    correcto: { estado: 200, nombre: false, id: false },
    defectuoso: { estado: 200, nombre: true, id: true },
  });
});

for (const [nombre, pedir] of [
  ["silhouette-target", (ip) => silueta(DIA, { ip })],
  ["pokemon", (ip) => invocar("pokemon", { ruta: "/api/pokemon/25", ip })],
]) {
  test(`I5 · ${nombre} limita los pedidos por IP`, async () => {
    const ip = nuevaIp();
    const estados = new Set();
    for (let i = 0; i < 200; i++) estados.add((await pedir(ip)).estado);
    await defectoConocido("I5", {
      motivo: `${nombre} no usa rateLimitRedis`,
      observar: () => [...estados],
      correcto: [200, 429],
      defectuoso: [200],
    });
  });
}

test("I7 · un error interno no se detalla en la respuesta", async () => {
  const detalle = "connect ECONNREFUSED servidor-interno-ficticio:5432";
  base.fallo = new Error(detalle);
  try {
    await defectoConocido("I7", {
      motivo: "los 500 devuelven e.message de la base al cliente",
      observar: async () => {
        const r = await adivinar(25);
        return { estado: r.estado, codigo: r.json.error, exponeDetalle: r.texto.includes(detalle) };
      },
      correcto: { estado: 500, codigo: "GUESS_FAILED", exponeDetalle: false },
      defectuoso: { estado: 500, codigo: "GUESS_FAILED", exponeDetalle: true },
    });
  } finally {
    base.fallo = null;
  }
});

test.fixme("I4 · Silueta y Clásico comparten objetivo (decisión funcional pendiente)", async () => {
  // Ambos usan `dayKey|classic`: resolver uno revela el otro. El producto debe decidir si es intencional.
});
