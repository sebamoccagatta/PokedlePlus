// La red de seguridad también se prueba: si estas guardias fallan, lo demás no vale.
import { test, expect } from "@playwright/test";
import net from "node:net";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { POKEMON, RAIZ, adivinar, base, invocar } from "../../../apoyo/backend.js";
import { CONSULTAS, consulta, fila } from "../../../apoyo/base.js";
import { DIA } from "../../../apoyo/entorno.js";

test("Node no puede salir a la red, y el motivo es la guardia", async () => {
  expect(() => net.connect(443, "db.ejemplo.invalid")).toThrow(/RED_INESPERADA/);
  // 192.0.2.0/24 está reservada para documentación: no depende de DNS.
  expect(() => net.connect({ host: "192.0.2.1", port: 443 })).toThrow(/RED_INESPERADA/);
  const error = await fetch("https://192.0.2.1").catch((e) => e);
  expect(String(error.cause ?? error)).toContain("RED_INESPERADA");
});

test("no hay credenciales reales en el proceso", () => {
  for (const k of ["DATABASE_URL", "NETLIFY_DATABASE_URL", "NETLIFY_DATABASE_URL_UNPOOLED", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
    expect(process.env[k], k).toBeUndefined();
  }
});

test("los datos de prueba tienen ids consecutivos 1..1025", () => {
  expect(POKEMON.map((p) => p.id)).toEqual(Array.from({ length: 1025 }, (_, i) => i + 1));
});

test("las filas simuladas tienen exactamente las columnas de db/schema.sql", () => {
  const esquema = readFileSync(path.join(RAIZ, "db/schema.sql"), "utf8").match(/CREATE TABLE IF NOT EXISTS pokemon \(([\s\S]*?)\n\);/)[1];
  const columnas = esquema.split("\n").map((l) => l.trim().split(/\s+/)).filter((c) => c[0]);
  const enteras = columnas.filter((c) => c[1] === "INT").map((c) => c[0]);
  const obligatorias = columnas.filter((c) => /NOT NULL|PRIMARY KEY/.test(c.join(" "))).map((c) => c[0]);
  for (const p of POKEMON.map(fila)) {
    expect(Object.keys(p).sort(), p.name).toEqual(columnas.map((c) => c[0]).sort());
    expect(enteras.every((c) => Number.isInteger(p[c])), p.name).toBe(true);
    expect(obligatorias.every((c) => p[c] != null), p.name).toBe(true);
  }
});

test("una consulta que no es idéntica a las conocidas falla", async () => {
  for (const sql of [
    "SELECT * FROM pokemon WHERE id >= ? LIMIT 1",
    "SELECT COUNT(*)::int AS c FROM pokemon WHERE NOT gen = ANY(?)",
    "SELECT id, name FROM pokemon ORDER BY name LIMIT 1 OFFSET ?",
    "DELETE FROM pokemon",
  ]) await expect(consulta([sql])).rejects.toThrow(/CONSULTA_NO_CONTEMPLADA/);
});

test("los handlers ejercitan todas las consultas de la lista", async () => {
  base.usadas.clear();
  for (const mode of ["classic", "gen1"]) {
    await adivinar(25, mode);
    await invocar("search", { query: { q: "pika", mode } });
    await invocar("silhouette-target", { query: { dayKey: DIA, mode } });
  }
  expect([...base.usadas].sort()).toEqual([...CONSULTAS.keys()].sort());
});

test.describe("errores de base", () => {
  test.afterEach(() => { base.fallo = null; });
  for (const [nombre, codigo, pedir] of [
    ["guess", "GUESS_FAILED", () => adivinar(25)],
    ["search", "SEARCH_FAILED", () => invocar("search", { query: { q: "pika" } })],
    ["pokemon", "POKEMON_FAILED", () => invocar("pokemon", { ruta: "/api/pokemon/25" })],
    ["silhouette-target", "SILHOUETTE_TARGET_FAILED", () => invocar("silhouette-target", { query: { dayKey: DIA } })],
  ]) {
    test(`${nombre} responde 500 con ${codigo} y se recupera`, async () => {
      base.fallo = Object.assign(new Error("connection terminated"), { code: "57P01" });
      const r = await pedir();
      expect([r.estado, r.json.error]).toEqual([500, codigo]);
      base.fallo = null;
      expect((await pedir()).estado).toBe(200);
    });
  }
});

test("solo B4 e I4 están fuera de la ejecución, y nadie usa test.fail suelto", () => {
  const dir = path.join(RAIZ, "e2e/pruebas");
  const archivos = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".spec.js") && !String(f).includes("infraestructura"));
  const fuente = archivos.map((f) => readFileSync(path.join(dir, String(f)), "utf8")).join("\n");
  expect(fuente.match(/test\.(fail|skip|only|slow)\b/g)).toBeNull();
  expect([...fuente.matchAll(/test\.fixme\("(\w+)/g)].map((m) => m[1]).sort()).toEqual(["B4", "I4"]);
});
