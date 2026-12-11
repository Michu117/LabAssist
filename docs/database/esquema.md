# Esquema de base de datos — MMR-01

Migración aplicada: `apps/backend/src/database/migrations/001_esquema_inicial.sql`.

Se ejecuta con `npm run migrate` y registra lo aplicado en la tabla técnica
`migracion`, por lo que no se repite en cada arranque.

## Tablas del dominio

| Tabla | Columnas | Restricciones |
| --- | --- | --- |
| `usuario` | `id`, `nombre`, `apellido`, `cedula`, `correo` | `id` PK; `cedula` y `correo` únicas |
| `cuenta` | `usuario_id`, `cuenta`, `clave` | `usuario_id` PK y FK → `usuario` (CASCADE); `cuenta` única |
| `estudiante` | `usuario_id`, `carrera`, `ciclo`, `huella` | `usuario_id` PK y FK → `usuario` (CASCADE) |
| `tecnico_docente` | `usuario_id` | `usuario_id` PK y FK → `usuario` (CASCADE) |

## Reglas

- `id` y `usuario_id` son claves técnicas, no atributos del dominio UML.
- `cuenta.cuenta` guarda el correo institucional, porque RF02 y HU-01 exigen
  iniciar sesión con correo y contraseña.
- `cuenta.clave` guarda el hash de bcrypt (costo mínimo 10).
- `huella` queda en `NULL` en este avance; la API no la recibe ni la devuelve.
- El tipo de usuario se deriva de la tabla en la que existe: `estudiante` o
  `tecnico_docente`. No hay columna `rol`.
- No existen columnas de negocio como `estado`, `activo`, `clave_temporal` o
  `creado_en`.
- La creación de un usuario con sus tablas relacionadas se hace en una
  transacción.

## Tabla técnica

| Tabla | Columnas | Propósito |
| --- | --- | --- |
| `migracion` | `nombre`, `aplicada_en` | Registrar las migraciones ya aplicadas. No pertenece al dominio UML. |

## Tablas pendientes (siguientes entregas)

`Laboratorio`, `Computadora`, `Reportes` y `RegistroAsistencia` y sus
enumeraciones no se crean en MMR-01.

## MMR-02: biometría

La migración `003_mmr02_biometria.sql` agrega:

- `cuenta.debe_cambiar_contrasena`, para obligar el cambio de la contraseña temporal.
- `biometria_captura`, que guarda sesiones temporales activadas por un Técnico Docente y su estado MQTT.
- `huella_estudiante`, que vincula cada estudiante con su referencia biométrica.

La migración `014_biometria_referencias_sin_plantillas.sql` elimina la
persistencia recuperable:

- `biometria_captura` pierde `plantilla` y gana `referencia_hmac`,
  `referencia_version` y `estudiante_id` opcional para reenrolamientos. Las
  capturas `COMPLETADA` heredadas pasan a `ERROR` con
  `REFERENCIA_LEGADA_NO_MIGRABLE`, porque no es posible reconstruir una
  referencia fiable sin la plantilla original.
- `huella_estudiante` pierde `plantilla` y gana `enrolamiento_id`,
  `referencia_hmac`, `referencia_version`, `asociacion_mac`,
  `asociacion_version`, `version` y `estado`
  (`PENDIENTE`/`ACTIVA`/`REVOCADA`). Las filas heredadas quedan `PENDIENTE` y
  requieren reenrolamiento.
- `referencia_hmac` usa `HMAC-SHA-256(K_plantilla, "labassist/plantilla/v1\n" +
  bytes de la plantilla final)`. `asociacion_mac` usa una clave distinta y una
  serialización canónica de estudiante, dispositivo, slot, enrolamiento,
  referencia, versión y estado.
- La unicidad de asociación activa es parcial: un solo `ACTIVA` por
  `(dispositivo_id, slot)`. La unicidad de captura pendiente también es parcial
  por `(dispositivo_id, slot)`; las capturas vencidas o cerradas no bloquean el
  slot para siempre.
- La base conserva únicamente metadatos y digests HMAC. La plantilla
  recuperable vive solo en la memoria del AS608. Un hash no es respaldo: si se
  pierde la memoria del sensor, se requiere un nuevo enrolamiento de dos
  capturas.
- El alcance sobre copias históricas, réplicas y respaldos anteriores no queda
  resuelto por borrar columnas; su tratamiento debe documentarse y ejecutarse
  aparte. Esta migración no borra respaldos externos.

## MMR-03: reservas, sesiones y reportes

Las migraciones `005` a `010` agregan el dominio de reservas y ocupación:
`laboratorio`, `computadora`, `sesion_practica`, `sesion_practica_estudiante`,
`reserva`, posiciones de equipos, código de laboratorio, sesiones manuales y
lectores biométricos. No se repiten aquí sus columnas; el detalle está en los
archivos de migración y en las pruebas de integración.

La migración `011_mmr03_reportes.sql` agrega:

| Tabla | Columnas | Restricciones |
| --- | --- | --- |
| `periodo_academico` | `id`, `nombre`, `fecha_inicio`, `fecha_fin`, `creado_en` | `id` PK; `nombre` único; `fecha_inicio <= fecha_fin` |
| `reporte_emision` | `id`, `consulta_id`, `tecnico_id`, `tipo`, `formato`, `emitido_en`, `filtros`, `resumen`, `archivo` | `id` PK; FK `tecnico_id → tecnico_docente`; `tipo` en `ASISTENCIA`/`UTILIZACION`; `formato` en `PDF`/`EXCEL` |

`filtros` y `resumen` son `JSONB`. La tabla registra únicamente emisiones de PDF
completadas; no almacena el archivo ni sustituye una firma digital. Los índices
de la misma migración aceleran las consultas de asistencia y utilización por
fecha, laboratorio y carrera/ciclo.

La migración `012_mmr03_academico.sql` normaliza el catálogo académico y agrega:

| Tabla/campo | Relación y propósito |
| --- | --- |
| `carrera(id, nombre)` | Catálogo normalizado; se completa desde los valores existentes de `estudiante.carrera`. |
| `ciclo(id, carrera_id, nombre)` | Cada ciclo pertenece a una carrera; la columna `paralelo` se añade después en `013`. |
| `asignatura(id, ciclo_id, codigo, nombre)` | Cada asignatura pertenece a un ciclo; el código es obligatorio y único para altas nuevas; nombres repetidos son válidos si el código difiere. |
| `estudiante.ciclo_id` | FK opcional al ciclo normalizado; se conserva `carrera`/`ciclo` por compatibilidad. Los flujos de alta y edición sincronizan ambas representaciones. |
| `sesion_practica.asignatura_id`, `periodo_id` | Contexto académico opcional definido al abrir una sesión. |
| `reserva.asignatura_id`, `periodo_id` | FKs opcionales copiadas desde la sesión al reservar; identifican el contexto histórico de cada reserva. |

No se infiere asignatura ni período para reservas históricas: las fuentes anteriores
no los registraban. Al abrir una sesión con período, la fecha local
`America/Guayaquil` debe estar dentro de sus extremos; al reservar se vuelve a
validar que el período siga vigente. El período es calendario académico, distinto
del ciclo curricular. Para datos históricos sin contexto de sesión, los reportes
conservan el respaldo de carrera/ciclo del estudiante.

La migración `013_mmr03_paralelo_codigo_asignatura.sql` agrega `ciclo.paralelo`,
permite ciclos de igual número en distintos paralelos, permite asignaturas con el
mismo nombre y códigos distintos, y crea un índice único para los códigos
informados. El API exige código para nuevas altas; los registros heredados sin
código no reciben un valor inventado.

Incidencias sigue sin historial. El alcance aclarado es fallas de computadoras;
`computadora.estado_fisico` continúa siendo un estado actual y no sustituye un
evento histórico de falla.
