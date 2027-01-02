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
| N6 | `ui/conocidos/orden-de-racha.spec.js` | Un resultado de un día anterior al último contado suma totales y distribución, pero no reordena la racha. |

### Cobertura pendiente

- Búsqueda real con `pg_trgm`: la base simulada siempre fuerza el respaldo `ILIKE`.
- Upstash real: solo se ejercita el respaldo en memoria del límite de pedidos.
- Silueta: teclado, filtros visuales de cada etapa y recarga después de terminar.
- Claves anteriores: caracterizadas (ver "Almacenamiento histórico"), pero no se decidió migrarlas ni dejar de leerlas.
- Recarga tras derrota: solo Clásico y Gen VI (más estadística en Gen I).
- Estadísticas y Silueta en inglés; compartir con Web Share nativo; misión diaria completa (10/10).
- Service worker/PWA: bloqueado en las pruebas. Navegadores distintos de Chromium.
- B4 e I4 esperan una decisión de producto (`test.fixme`).

## Concurrencia

`listo()`, `intentar()`, `cambiarModo()` y `volverAlHome()` **serializan**: esperan a que la app se asiente. Para superponer operaciones se usan `elegir()` + `api.retener(funcion, filtro)`, que deja los pedidos en vuelo hasta soltarlos (`concurrencia.spec.js`, `integridad-partida.spec.js`). Las pestañas de un mismo `context` comparten `localStorage`; cada prueba tiene su contexto. Las carreras al guardar se fuerzan tomando el candado desde otra página (`apoyo/almacen.js`); las copias atrasadas de `localStorage`, que el navegador no deja elegir, se prueban en `logica/correcto/persistencia.spec.js` con un almacenamiento instrumentado.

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

## Integridad de la partida (Fase 1A)

Resueltos: N2, N3, N4, N5, N5b y N5c (`correcto/estadisticas-fuera-de-pantalla.spec.js`); y como consecuencia B1, B1b, B1c, B2 y B2b (`correcto/estadisticas-variantes.spec.js`).
Relación causal comprobada: al volver a exponer la última partida cargada bajo otra variante, esos cinco fallan otra vez.

Invariantes de `useGameState`:

1. Una partida se identifica por variante + desafío (fecha, o clave de Infinito). El estado solo se expone si coincide con la actual.
2. No se puede intentar hasta que la partida está cargada. Una carga fallida muestra un aviso que no vence, con reintento.
3. Cada ejecución del efecto de carga es un ciclo; al salir queda invalidado, incluso si se vuelve a la misma variante.
4. Un intento pertenece a la partida que lo envió. Se agrega al estado en pantalla si esa partida está cargada; si no, a lo guardado. Nunca reabre una partida terminada ni repite un Pokémon.
5. Hay como máximo un intento en vuelo por partida; otra variante puede jugar mientras tanto.
6. Avisos, festejo, revelado y errores solo aparecen sobre su propia partida. Un guardado fuera de pantalla emite `pokedleplus:game-saved`.

Por qué alcanza con la identidad de la partida:

- Una carga lee el almacenamiento **después** de recibir el día y publica la partida en la misma tarea, sin esperas en el medio: no puede restaurar una lectura vieja.
- Un intento nuevo no puede empezar mientras haya otro de la misma partida, así que el `finally` de uno nunca libera a otro.
- Infinito no hace pedidos, pero espera el candado para guardar: si se sale en ese momento, se guarda y se cuenta igual.

Entre pestañas, ver "Persistencia entre pestañas (Fase 1B)".

### Contabilización de resultados

- Hay una sola función, `recordGameResult(modo, día, ganada, intentos)` en `useStats.js`. En pantalla la llama `App`; fuera de pantalla, `useGameState` con la identidad de la partida. Nunca las dos para el mismo guardado.
- No repite `lastPlayedDay` de la variante, que está guardado: reabrir o recargar no vuelve a contar. El formato de las estadísticas no cambió.
- Un día anterior al último contado suma, pero no mueve la racha ni `lastPlayedDay` (N6).
- Leer y escribir la estadística es una sola operación entre pestañas. Solo contabiliza la pestaña que terminó la partida, o la que la abre ya terminada.
- **No es idempotencia general**: solo se recuerda el último día contado. Registrar A, B y otra vez A suma A dos veces (1C).

Si falla un intento de otra variante, no se avisa: al volver, el Pokémon no figura y se puede repetir.

## Persistencia entre pestañas (Fase 1B)

Resuelto: N1 (`correcto/persistencia-concurrente.spec.js`), también en Silueta, que tenía el mismo problema.

- `utils/persistence.js`: acceso a `localStorage` sin excepciones y `updateJson(clave, reducir)`, que lee, transforma y escribe con un candado de Web Locks por clave (`lock:{clave}`). Si no se puede leer, o el candado no llega en 5 s, no escribe.
- `utils/gameProgress.js`: reglas puras para combinar el avance.

Reglas:

1. Lo guardado manda. Cada intento se aplica a lo que haya guardado al conseguir el candado: el orden es el de llegada al candado, no el de envío ni el de respuesta.
2. El primer intento que termina la partida **según lo guardado que se leyó con el candado** gana. Los que llegan después se rechazan, aunque sean el acierto. Un Pokémon repetido ocupa un solo intento.
3. Si a lo guardado le falta algo que esta pestaña ya había guardado, una escritura obsoleta lo pisó: se repone. Una partida terminada no se reabre.
4. Lo que no se pudo guardar se muestra con un aviso y reintento, no se contabiliza, y se agrega después de lo que hayan guardado otras pestañas. Sobrevive a cambiar de variante y a salir de Silueta, no a cerrar o recargar la pestaña.
5. Las pestañas se ponen al día con `storage`, al volver a primer plano y antes de enviar un intento.
6. Al terminar una escritura se relee antes de mostrar: otra pestaña pudo guardar apenas se soltó el candado. Una escritura solo quita o agrega sus propios intentos a la lista de lo no guardado, porque puede haber otra en curso.
7. Contabiliza la operación que guarda la partida terminada por primera vez, aunque termine al reponer intentos de dos pestañas. Lo que una pestaña combinó no cuenta como guardado hasta que se escribe.

Qué se garantiza y qué no:

- Con Web Locks (Chrome 69, Firefox 96, Safari 15.4; requiere HTTPS) no hay dos escrituras superpuestas de la misma clave. Si una pestaña se cierra, el navegador libera su candado.
- La especificación no asegura que `localStorage` esté al día en otro proceso al conseguir el candado. En Chromium no se observó ninguna pérdida; si ocurriera, la regla 3 lo repara mientras siga abierta la pestaña que lo había guardado.
- Sin Web Locks no hay exclusión mutua: solo la regla 3.
- **Dos finales incompatibles** (victoria y derrota de la misma partida) no pueden salir de dos pestañas coordinadas que leen lo guardado al día. Sí de un escritor sin coordinar: una pestaña con la versión anterior, una lectura atrasada, o dos procesos sin Web Locks. Lo guardado no dice cuándo ni quién la terminó, así que **no se garantiza que quede el primero**: queda el último que se escribió, sea cual sea. Todas las pestañas convergen a ese y ninguna lo reescribe. La estadística conserva el que se contó primero ese día, así que puede no coincidir con la partida guardada (1C).
- **Clave desaparecida**: no se puede distinguir un borrado de la persona de una lectura inconsistente, así que no se restaura por cuenta propia. Lo jugado sigue en pantalla; se vuelve a guardar completo con el próximo intento o con "Reintentar", y se pierde al recargar si no se hace ninguna de las dos.
- Lo pendiente de un día no se guarda si se entra recién al día siguiente: queda en memoria sin mostrarse.
- La regla 3 no alcanza a las estadísticas: son contadores y no se pueden combinar.
- Lo que no se pudo guardar vive en la memoria de la pestaña: se pierde al cerrarla.
- Las métricas locales siguen sin coordinarse: dos pestañas a la vez pueden perder un evento.

## Almacenamiento histórico

| Clave | Quién la escribió | Identidad que conserva | Quién la lee hoy |
|---|---|---|---|
| `pokedleplus:v1:{día}` | `1b915a0` (2026-01-02) hasta antes de `5152981` (2026-01-04) | Día. No hay variante: existía una sola. | Nadie |
| `pokedleplus:v1:{día}:{modo}` | `5152981` en adelante | Día (o clave de Infinito) y variante | `useGameState` y `dailyMission.js` |
| `pokedle_state_v1` | Nadie: `8ffbde5` agregó solo la lectura | Ninguna | Nadie |

- El valor siempre fue `{ dayKey, attempts, finished, won }`, con la misma forma de intento desde `1b915a0`. No hace falta conversión.
- Regla: una partida solo se atribuye por su clave completa, con día y variante. Las otras dos se conservan sin leerlas, migrarlas ni borrarlas.
- `pokedleplus:v1:{día}` no es Clásico: antes de `5152981` el objetivo salía de `secreto:día` y hoy de `secreto:día|variante`. El mismo día era otro desafío.
- `pokedle_state_v1` no tiene día ni variante. Hasta la Fase 1B marcaba como jugadas todas las variantes, todos los días.
- `frontend/src/storage.js` (formato sin `won`, con borrado de días viejos) no lo importa ningún archivo desde que existe en el historial revisado.
- Los límites de intentos cambiaron (sin límite, 15, 20, 30 y por variante). Una partida abierta que supera el límite actual se cierra como perdida sin recortar intentos.

## Orden de trabajo siguiente (sin implementar)

**Fase 1C: integridad de estadísticas**

- Idempotencia por identidad completa de la partida, orden de la racha (N6) y B10.
- Reconciliar partidas terminadas con estadísticas: si la pestaña se cierra entre guardar la partida y contarla, solo se recupera al reabrirla el mismo día.
- Conservar totales, distribución y rachas existentes. `updateJson` sirve para hacerlo bajo el mismo candado.
