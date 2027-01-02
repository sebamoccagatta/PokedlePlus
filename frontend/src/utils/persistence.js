// Acceso a localStorage sin excepciones y con exclusión mutua entre pestañas.
const LOCK_TIMEOUT_MS = 5000;

// Con el almacenamiento deshabilitado, leer la propiedad ya lanza (o devuelve null).
function area() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function getText(key) {
  try {
    return area()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Devuelve si quedó escrito. */
export function setText(key, value) {
  try {
    const store = area();
    if (!store) return false;
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lee un objeto JSON sin confundir "no hay datos" con "no se pudo leer":
 * ok | missing | invalid | disabled (no hay almacenamiento) | failed (puede haber datos válidos).
 */
export function readJson(key) {
  const store = area();
  if (!store) return { status: "disabled", value: null };
  let raw;
  try {
    raw = store.getItem(key);
  } catch {
    return { status: "failed", value: null };
  }
  if (raw === null || raw === undefined) return { status: "missing", value: null };
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return { status: "ok", value };
    }
  } catch {
    // JSON roto: igual que un valor de otro tipo.
  }
  return { status: "invalid", value: null };
}

/** Todas las claves, o null si no se pueden listar. */
export function listKeys() {
  try {
    const store = area();
    return store && Array.from({ length: store.length }, (_, i) => store.key(i));
  } catch {
    return null;
  }
}

/**
 * Ejecuta `section` (síncrona) sin que otra pestaña ejecute una con el mismo nombre. El navegador libera
 * el candado si la pestaña se cierra. Sin Web Locks corre directo: ahí no hay exclusión mutua.
 */
export async function exclusive(name, section) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return section();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOCK_TIMEOUT_MS);
  try {
    return await locks.request(name, { signal: controller.signal }, () => section());
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lee, transforma y escribe una clave como una sola operación. `reduce(value)` recibe lo guardado (null si
 * no hay nada utilizable) y devuelve lo que hay que escribir, o undefined para no escribir.
 * Devuelve si lo guardado quedó al día. Si no se pudo leer o no se consiguió el candado, no escribe.
 */
export async function updateJson(key, reduce) {
  try {
    return await exclusive(`lock:${key}`, () => {
      const { status, value } = readJson(key);
      if (status === "failed") return false;
      const next = reduce(value);
      return next === undefined || setText(key, JSON.stringify(next));
    });
  } catch {
    return false;
  }
}
