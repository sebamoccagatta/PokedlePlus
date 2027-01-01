# Red de pruebas de Pokedle+ (Fase 0)

Paquete **aislado** de desarrollo. No entra en el bundle ni en el despliegue, y no tiene dependencias de runtime.
Ejecuta los handlers reales de `netlify/functions/` sobre una base simulada. No hay conexión a Neon, Upstash ni producción: cualquier pedido de red no autorizado hace fallar la prueba.

## Comandos

```powershell
npm ci --prefix e2e
npx --prefix e2e playwright install chromium
npm run test:autocontrol --prefix e2e   # audita el propio mecanismo de fallos esperados
npm run test:logica --prefix e2e        # handlers, generaciones, desafíos, contratos
npm run test:correcto --prefix e2e      # UI: comportamiento correcto (build de producción y dev con StrictMode)
npm run test:conocidos --prefix e2e     # defectos conocidos, cada uno con su firma exacta
npm run test:visual --prefix e2e        # línea base visual (generada en Linux, como CI)
```

Para ver los defectos "en rojo" con su diff y su captura, sin la marca de fallo esperado:

```powershell
npx --prefix e2e playwright test --config e2e/playwright.diagnostico.config.js --project=conocidos-build
```

## Cómo funciona

| Pieza | Archivo | Qué hace |
|---|---|---|
| Handlers reales | `apoyo/backend.js` | Carga los `netlify/functions` reales; reemplaza solo `_lib/db.js`. Sin `DATABASE_URL`, sin Upstash, semilla ficticia. |
| Base simulada | `apoyo/base.js` | Lista cerrada de las 11 consultas actuales, comparadas por texto exacto. No interpreta SQL: cambiar una palabra falla con `CONSULTA_NO_CONTEMPLADA`. Las filas tienen las columnas de `db/schema.sql`. `base.fallo` simula errores de base. |
| Guardia de red (Node) | `apoyo/red-node.js` | Un `connect` a un host que no sea loopback lanza `RED_INESPERADA`. |
| Guardia de red (navegador) | `apoyo/fixtures.js` | Todo pedido fuera de `localhost`, de `/api/*` y de los recursos autorizados (fuentes y sprites locales) se corta y falla la prueba. |
| Reloj | `apoyo/fixtures.js` | `page.clock` fijado a 2026-03-10 12:00 (Argentina). `meta.js` usa su propio `Date` simulado. |
| Fallos programables | `Api.responder`, `cortarRed`, `retener` | 429, 500, corte de red y respuestas retenidas (para capturar estados de carga). |
| Dos servidores | `playwright.config.js` | `build`: `vite build` real en `e2e/.tmp`. `strict`: dev server con StrictMode (`servidor/vite.strict.config.js`, sin PWA para no reescribir `frontend/dev-dist`). |
| Fallos esperados | `apoyo/defecto.js` | Ver "Defectos conocidos". |
| Adaptador de UI | `apoyo/juego.js` | Único lugar que conoce selectores y textos. En el rediseño se adapta este archivo, no las pruebas. |

## Estado (commit base `ef8c3e6`)

Verificado con la imagen fijada en CI, Node 22 y el contenedor **sin red**. Casos únicos y ejecuciones se cuentan por separado:

| Suite | Casos únicos | Configuraciones | Repeticiones | Ejecuciones | Resultado |
|---|---|---|---|---|---|
| Autocontrol | 16 | 1 | 1 | 16 | 16 según lo esperado |
| Lógica, correcto | 68 | 1 | 3 | 204 | 204 pasan |
| Lógica, defectos | 8 | 1 | 3 | 24 | 24 fallos esperados |
| UI, correcto | 61 | 2 (build, strict) | 3 | 366 | 366 pasan |
| UI, defectos | 16 | 2 (build, strict) | 3 | 96 | 96 fallos esperados |
| Visual | 17 | 1 (build) | 2 | 34 | 34 pasan |

Omitidos: B4 (UI) e I4 (lógica), a la espera de una decisión. Playwright suma los fallos esperados dentro de "passed".
Los pasos de prueba del workflow tardan unos 4 minutos con 4 CPU, sin contar la instalación.

### Defectos conocidos (`conocidos/`)

`await defectoConocido(id, { motivo, observar, correcto, defectuoso })` solo acepta el valor **literal** que produce hoy el defecto:

| Se observa | Resultado |
|---|---|
| Exactamente `defectuoso`, y se mantiene | Fallo esperado (la suite sigue en verde) |
| `correcto` | Rojo `DEFECTO_NO_REPRODUCIDO`: si se corrigió, mover la prueba a `correcto/` |
| Cualquier otro valor | Rojo `FALLO_DISTINTO`, con lo observado y lo documentado |
| Selector roto, TypeError, tiempo agotado, red inesperada o excepción de la página | Rojo |

`autocontrol/` inyecta 16 escenarios y exige ese resultado en cada uno. No usar `test.fail` directamente: una prueba lo prohíbe.

| Id | Dónde se verifica | Resultado esperado hoy |
|---|---|---|
| B1 | `ui/conocidos/defectos.spec.js` | Ganar en Gen I y cambiar de modo registra victoria en Clásico. Falla en build y en strict (40/40 repeticiones). |
| B2 | idem | Victoria en Infinito suma en Clásico. Falla en build y en strict. |
| B3 | idem | Al perder se muestra "¡Ganaste!". |
| B4 | idem | `test.fixme`: no revelar la respuesta al perder es una decisión funcional pendiente. |
| B5 | idem | Cambiar el tema no recolorea las casillas de la partida. |
| B6 | idem | Silueta no muestra avisos (no hay `ToastContainer`). |
| B7 | idem (viewport 375) | Cabeceras y filas de Clásico desfasadas: crece de 12 px (tercera columna) a 82 px (última). |
| B8 | idem | Compartir desde Estadísticas con partida en curso dice "Perdido". |
| B9 | `pruebas/logica/conocidos/compartir.spec.js` | Flechas compartidas inversas a las de pantalla. |
| B10 | `ui/conocidos/defectos.spec.js` | La racha del encabezado queda en 0 justo después de ganar. |
| I1 | `pruebas/logica/conocidos/integridad.spec.js` | `guess` devuelve `target` (id, nombre y sprite) en cada intento. |
| I2 | idem | `guess` y `silhouette-target` aceptan fechas futuras. |
| I3 | idem | `silhouette-target` entrega nombre e id antes de terminar la partida. |
| I4 | `pruebas/logica/conocidos/integridad.spec.js` | `test.fixme`: Silueta y Clásico comparten objetivo; decisión pendiente. |
| I5 | idem | `silhouette-target` y `pokemon` no limitan pedidos por IP. |
| I7 | idem | Los 500 devuelven el mensaje interno de la base al cliente. |
| I6 | `ui/conocidos/variantes.spec.js` | Silueta expone el nombre en `alt` y en localStorage desde la etapa 1. |
| B1b, B1c, B2b | `ui/conocidos/variantes.spec.js` | Victoria fantasma al seguir la variante sugerida; victoria real sin sus intentos; derrota en Infinito corta la racha de Clásico. |
| N1 | idem | Una pestaña desactualizada pisa la victoria de otra. |
| N2 | idem | Elegir antes de cargar la partida borra los intentos guardados. |
| N3 | idem | Una victoria que responde después de cambiar de variante se muestra y se cuenta en la nueva. |
| N4 | idem | La carga tardía de otra variante mezcla sus intentos con la partida actual y quedan guardados. |

Nota sobre B1 y B2: una primera versión leía las estadísticas antes de que el efecto las escribiera y parecía "solo StrictMode". Al sincronizar la lectura (la prueba vuelve a Home, lo que deja que el render posterior escriba), fallan en build y en strict.

### Cobertura pendiente

- Búsqueda real con `pg_trgm`: la base simulada siempre fuerza el respaldo `ILIKE`.
- Upstash real: solo se ejercita el respaldo en memoria del límite de pedidos.
- Silueta: teclado, filtros visuales de cada etapa y recarga después de terminar.
- Claves anteriores (`pokedleplus:v1:{día}` y `pokedle_state_v1`, leídas por `dailyMission.js`): no hay pruebas. Por lectura del código, valen para todos los modos y la segunda no depende del día.
- Recarga tras derrota: solo Clásico y Gen VI (más estadística en Gen I).
- Estadísticas y Silueta en inglés; compartir con Web Share nativo; misión diaria completa (10/10).
- Service worker/PWA: bloqueado en las pruebas. Navegadores distintos de Chromium.
- B4 e I4 esperan una decisión de producto (`test.fixme`).

## Concurrencia

`listo()`, `intentar()`, `cambiarModo()` y `volverAlHome()` **serializan**: esperan a que la app se asiente. Para superponer operaciones se usan `elegir()` + `api.retener(funcion, filtro)`, que deja los pedidos en vuelo hasta soltarlos (`concurrencia.spec.js`, N2, N3, N4). Las pestañas de un mismo `context` comparten `localStorage`; cada prueba tiene su contexto. No se controla el entrelazado de escrituras dentro del navegador: N1 es el caso consecutivo con estado viejo.

`cambiarModo()` vence los avisos con el reloj simulado, porque tapan el encabezado durante 5 s.

## Capturas

Referencia única: Linux, imagen fijada en CI. `linea-base/win32` y `darwin` están ignoradas por git, así que Windows no puede pisar las de Linux. Nada se escribe solo (`updateSnapshots: "none"`). Tolerancia: 20 píxeles con umbral de color 0,02.

Para actualizarlas (en Puzzle Mark v0.5, una vez por pantalla aprobada y en el mismo cambio que la modifica):

1. Correr `test:visual` y revisar `*-diff.png` en `playwright-report`: solo deben cambiar las pantallas tocadas.
2. Regenerar dentro de la imagen de CI, sobre una copia limpia del repositorio: `npm run test:visual:actualizar --prefix e2e -- -g "nombre de la prueba"`.
3. Copiar los PNG a `linea-base/linux` y revisarlos uno por uno en el PR, contra el diseño aprobado.
4. Nunca regenerar todo para "poner en verde" ni hacerlo desde CI.

Si cambia el marcado, se adapta `apoyo/juego.js`; las aserciones de comportamiento no deberían tocarse.

## Limitaciones

- En Windows, `test:visual` falla por falta de referencias: es intencional.
- Las capturas muestran la UI **actual**, no un diseño aprobado.
- Los sprites son sintéticos (`apoyo/sprites.js`): no se versiona material de terceros.

## Orden de trabajo siguiente (sin implementar)

**Fase 1A: integridad del estado de juego**

- N2: pérdida de intentos guardados.
- N3: respuestas tardías contaminan otras variantes.
- N4: cargas tardías mezclan y persisten estados incorrectos.

Antes de modificar el almacenamiento o `useGameState`:

- Caracterizar `pokedle_state_v1` y `pokedleplus:v1:{día}`.
- Agregar fixtures de los formatos anteriores.
- Confirmar las reglas de recuperación y compatibilidad de partidas.

**Fase 1B: persistencia concurrente**

- N1, protección frente a escrituras obsoletas, compatibilidad de almacenamiento y concurrencia entre pestañas.

**Fase 1C: integridad de estadísticas**

- B1, B1b, B1c, B2, B2b y B10.
- Contabilización idempotente, aislamiento entre modos y conservación de las estadísticas existentes.
