# HU-06 · Reportes de asistencia y utilización

Corresponde a HU-06 de MMR-03. El Técnico Docente consulta asistencia y utilización
de equipos, ve los totales y gráficos en el panel y descarga un PDF generado con
la misma instantánea de datos. Carrera, Ciclo, Paralelo, Asignatura y
PeríodoAcadémico tienen entidades/atributos implementados. Incidencias se aclaró
como fallas de computadoras, pero todavía no existe historial de eventos y no se
inventan registros.

## Acceso y endpoints

Todos los endpoints requieren JWT, rol `TECNICO_DOCENTE` y no tener cambio de
contraseña pendiente. Las respuestas se envían con `Cache-Control: no-store`.

| Método | Endpoint | Función |
| --- | --- | --- |
| GET | `/api/v1/reportes/opciones` | Laboratorios, carreras, ciclos, asignaturas, períodos, tipos y limitaciones |
| GET | `/api/v1/reportes/periodos` | Listar períodos académicos |
| POST | `/api/v1/reportes/periodos` | Registrar un período |
| PATCH | `/api/v1/reportes/periodos/:id` | Corregir nombre o fechas de un período |
| POST | `/api/v1/reportes/asignaturas` | Registrar asignatura y reutilizar o crear su carrera/ciclo |
| GET | `/api/v1/reportes/asistencia` | Consultar asistencia y guardar la instantánea |
| GET | `/api/v1/reportes/utilizacion` | Consultar utilización y guardar la instantánea |
| GET | `/api/v1/reportes/consultas/:consultaId/pdf` | Descargar el PDF de una consulta propia |

La pantalla está en `/reportes` y el enlace aparece en la navegación del Técnico
Docente. El contrato HTTP está en `docs/api/openapi.yaml`.

## Migración

`011_mmr03_reportes.sql` agrega:

- `periodo_academico(id, nombre único, fecha_inicio, fecha_fin, creado_en)` con
  `fecha_inicio <= fecha_fin`.
- `reporte_emision`, auditoría de PDFs emitidos con `consulta_id`, técnico,
  tipo, formato, instante, filtros, resumen y nombre de archivo.
- Índices para emisiones, asistencias confirmadas, ocupación finalizada,
  reservas por sesión/estudiante/equipo, inicio de sesión y carrera/ciclo.

`012_mmr03_academico.sql` agrega `carrera`, `ciclo` y `asignatura`; incorpora
`estudiante.ciclo_id` y las relaciones opcionales `sesion_practica.asignatura_id`,
`sesion_practica.periodo_id`, `reserva.asignatura_id` y `reserva.periodo_id`.
Completa Carrera/Ciclo y el vínculo de estudiante desde las cadenas académicas
existentes, conserva esas columnas por compatibilidad y añade índices. No asigna
asignatura/período inventados a reservas históricas. No modifica ni borra reservas,
asistencias, sesiones, huellas o mensajes MQTT.

`013_mmr03_paralelo_codigo_asignatura.sql` agrega `ciclo.paralelo` (nullable para
no inventar valores históricos), permite varias filas del mismo número de ciclo
con paralelos distintos y permite nombres de asignatura repetidos. Los códigos de
asignatura informados son únicos; el API exige código para las nuevas altas.

## Correspondencia con el diagrama

| Clase del diagrama | Entidad real | Estado |
| --- | --- | --- |
| PeriodoAcademico | `periodo_academico`; `sesion_practica.periodo_id`; `reserva.periodo_id` | Catálogo en `011`; vínculos opcionales en `012`. La apertura/reserva valida el día local dentro del período; los históricos siguen sin vínculo si no había fuente. |
| Carrera / Ciclo | `carrera`, `ciclo`, `estudiante.ciclo_id` | Tablas y FK en `012`; `estudiante.carrera/ciclo` se conservan y sincronizan por compatibilidad. |
| Asignatura | `asignatura`; `sesion_practica.asignatura_id`; `reserva.asignatura_id` | Cada asignatura pertenece a un ciclo; código obligatorio y único en nuevas altas; su contexto se copia a nuevas reservas. |
| Paralelo | `ciclo.paralelo` | Atributo opcional en `013`; Técnico Docente lo administra en el alta de Asignatura/Ciclo. No hay rol `ADMINISTRADOR` en los tipos de usuario actuales. |
| Laboratorio | `laboratorio` | Existente. |
| Computadora | `computadora` | Existente. |
| Reserva | `reserva` | Existente; aporta entrada, salida, equipo, período y asignatura opcionales. |
| RegistroAsistencia | `reserva.asistencia_confirmada_en` y `ocupacion_finalizada_en` | Parcial: no es una tabla independiente. |
| TecnicoDocente | `tecnico_docente` | Existente. |
| Reportes | `reporte_emision` | Implementado en `011` para auditoría de PDF. |
| Incidencias | — | Pendiente: no existe módulo ni historial. |

## Asistencia

Se agrupa por `(sesion_id, estudiante_id)`, por lo que una reserva duplicada no
duplica el registro. La entrada es la primera `asistencia_confirmada_en`; la salida
es la última `ocupacion_finalizada_en` o, si la sesión ya cerró y no hay cierre de
ocupación, el `fin` de la sesión.

| Estado | Regla |
| --- | --- |
| PRESENTE | Existe al menos una confirmación de asistencia. |
| AUSENTE | No hay confirmación, la sesión está cerrada y existe una reserva registrada. |
| PENDIENTE | No hay confirmación y la sesión sigue abierta. No se considera ausencia. |

El porcentaje usa como denominador solo los registros cerrados
(`PRESENTE + AUSENTE`). Si no hay denominador, se muestra `null`/`—`, no 0 %.
Los pendientes se informan aparte y no suman al porcentaje. La base se documenta
como registros estudiante–sesión, no como estudiantes únicos.

## Utilización

Cada reserva con `asistencia_confirmada_en` es un intervalo. La salida es
`ocupacion_finalizada_en`; si no existe y la sesión cerró, se usa `fin`. La duración
se calcula en segundos y se formatea como `2 h 45 min`, no como `2,45 h`.

- `COMPLETO`: salida válida, suma tiempo.
- `EN_CURSO`: sesión abierta sin salida; se excluye del total.
- `ANOMALO`: salida anterior a la entrada o superposición con otro uso del mismo
  equipo; se excluye y se informa cuántos intervalos quedaron fuera.

La métrica es **tiempo de utilización registrado**, desde la confirmación hasta el
cierre de la sesión. No demuestra actividad física de la computadora ni calcula
ocupación contra una capacidad horaria inexistente. Tampoco existe una salida
individual por estudiante en el modelo actual.

## Filtros y fechas

Filtros disponibles: período, laboratorio, carrera, ciclo, paralelo, asignatura,
fecha inicial y fecha final. Los selectores Carrera → Ciclo → Paralelo → Asignatura
se encadenan y el servidor rechaza una combinación de asignatura/carrera/ciclo/
paralelo incompatible. El
período se aplica por su FK para reservas nuevas y por el rango de fechas como
respaldo de datos históricos no vinculados; al combinarlo con fechas se usa la
intersección. Si queda vacía, se informa y no se consultan datos.

Las fechas se aplican sobre el inicio de la sesión práctica en
`America/Guayaquil`. Si una sesión tiene asignatura, carrera y ciclo se derivan de
esa relación curricular y la reserva conserva la asignatura. En sesiones antiguas
sin contexto se usa `estudiante.ciclo_id` (o sus cadenas conservadas como respaldo);
por ello el modelo no puede reconstruir el ciclo histórico anterior a un cambio de
perfil. El período no se confunde con el ciclo curricular.

## Gráficos

La selección se calcula en el backend y se usa igual en pantalla y PDF. Se muestran
como máximo dos gráficos pertinentes por consulta; si no hay datos suficientes, se
explica y se conserva la tabla.

| Reporte | Pregunta | Gráfico | Unidad y condición |
| --- | --- | --- | --- |
| Asistencia | ¿Cómo se distribuyen los estados? | Dona | Registros; solo con PRESENTE y AUSENTE. |
| Asistencia | ¿Cómo se comparan los grupos? | Barras agrupadas | Registros; al menos dos períodos, carreras, ciclos, asignaturas o laboratorios. |
| Asistencia | ¿En qué fechas se concentran? | Barras por fecha | Registros; varias fechas; mes si hay más de 12. |
| Utilización | ¿Qué equipos acumulan más tiempo? | Barras horizontales | Horas decimales; al menos dos equipos válidos. |
| Utilización | ¿Cómo se distribuyen las horas? | Barras por período/contexto académico | Horas; al menos dos grupos con identificadores distintos. |
| Utilización | ¿Qué estados tienen los intervalos? | Barras | Intervalos; cuando no hay otra comparación. |

Los gráficos del panel son SVG interactivos con títulos y valores accesibles; no
requieren una dependencia nueva. Se limita a Top 10 y se agrupa “Otros” cuando hay
más categorías, conservando el total global y el detalle completo.

## PDF y trazabilidad

El PDF usa `pdfkit` (`^0.17.2`) en el backend, A4 horizontal, texto seleccionable,
cabecera, filtros efectivos, emisor, fecha/hora, totales, avisos, gráficos
vectoriales, tabla con encabezados repetidos, numeración y espacio de firma. Ante
cero resultados muestra un estado vacío explícito. No usa JavaScript dentro del PDF
ni servicios externos.

Al consultar se guarda una instantánea en memoria (15 minutos, máximo 200) con un
`consulta_id`. El PDF se genera desde esa instantánea y solo para el mismo técnico;
luego se inserta `reporte_emision` con el mismo instante canónico. La cabecera y el
espacio de firma identifican el documento, pero no son una firma digital ni
certifican criptográficamente su integridad.

## Verificación ejecutada (2026-12-07)

- Auditoría del resultado anterior: de las 90 omitidas, 8 eran los casos
  PostgreSQL-gated de `tests/reportes.test.js`; las otras 82 pertenecían a otras
  suites: administración, auth, autorización, biometría MQTT, laboratorios,
  migraciones, ocupación, perfil, reservas, semilla del técnico y sesiones. Se
  habilitaron las de HU-06 con `HU06_TEST_DATABASE_URL` hacia la base local
  exclusiva `labassist_hu06_test`. Se comprobó el nombre de la base y se dejó
  intacta `labassist`.
- `npm test -- --runInBand tests/reportes.test.js`: 12 pruebas aprobadas. Incluyen
  filtros de asignatura/paralelo en asistencia/utilización, códigos únicos con
  nombres repetidos, incompatibilidad de contexto, apertura de sesión con
  asignatura/período, propagación a Reserva, sincronización del ciclo de perfil sin
  inventar paralelo y 2 h + 45 min = 2,75 h en PostgreSQL.
- Suite completa con la variable HU-06: 32 pruebas aprobadas, 82 omitidas de otras
  suites, 114 pruebas totales. No se habilitaron sus bases/brokers ajenos a HU-06.
- `npm run build` en `apps/frontend`: compilación Vite correcta.
- `docs/api/openapi.yaml` se parseó con `js-yaml`: 28 rutas y 38 esquemas.
- `git diff --check`: sin errores de whitespace.
- PDFs de la base de pruebas renderizados con PyMuPDF y revisados como imágenes:
  asistencia (3 páginas) y utilización (2 páginas) con filas de PostgreSQL, más
  muestras sintéticas de 12 grupos/equipos (4/4 páginas) para comprobar Top 10 +
  “Otros (2)”. Totales,
  porcentajes, horas, etiquetas, cabecera y tablas fueron legibles; el donut se ve
  en verde/rojo y sigue distinguiéndose en el render de grises. La salida y entrada
  de tabla usan hora local `HH:mm`. Se corrigió un salto doble que creaba páginas
  en blanco; las cabeceras/filas se repiten y gráficos/notas no se solapan. La firma
  de asistencia queda en una página final con poco contenido; la de utilización y
  las muestras extensas queda junto a las últimas filas.
- Se revisó el código responsive y accesible: filas pasan a una columna bajo 640 px,
  tablas/gráficos tienen región desplazable enfocable, SVG con texto alternativo y
  controles nativos con estados/foco visibles. No se hizo navegación real con
  teclado ni prueba en navegador a varios anchos: Playwright, Selenium y WebDriver
  no están instalados. No se declara esa comprobación como verificada.
- No se imprimió físicamente; el render de grises es una comprobación de pantalla,
  no prueba de impresora. Tampoco se realizó prueba física de ESP32/AS608.

## Estado y limitaciones pendientes

- **Carrera/Ciclo:** antes de `012` eran solo cadenas en `estudiante`; ahora hay
  tablas normalizadas y backfill por coincidencia exacta de sus cadenas, con las
  columnas antiguas conservadas. El backfill `012`–`013` se probó en una base
  temporal aislada con un estudiante legado; falta validarlo en una copia
  representativa y revisar posibles variantes/casos ambiguos de datos reales.
- **PeriodoAcademico:** catálogo y alta/listado/edición desde `011`; `012` añade
  vínculos opcionales en Sesión/Reserva. Apertura y reserva validan vigencia por
  fecha local, inclusiva; la edición de fechas rechaza sacar del rango sesiones o
  reservas vinculadas. Los registros históricos quedan sin vínculo explícito;
  reportes aplican el rango del período como respaldo cuando no hay FK.
- **Contexto académico histórico:** las sesiones nuevas pueden elegir Asignatura y
  Período; Reserva hereda esos identificadores. Para sesiones anteriores sin
  asignatura se usa el ciclo actual guardado del estudiante como respaldo, por lo
  que no se puede reconstruir un cambio de ciclo pasado.
- **Asignatura:** se confirmó que cada fila pertenece a un Ciclo; no se comparte
  una fila de Asignatura entre carreras/ciclos. El nombre puede repetirse; el código
  único identifica cada asignatura. Nuevas altas requieren código.
- **Paralelo:** se confirmó como atributo de `ciclo`, no como una entidad aparte.
  `013` lo agrega como texto opcional, permite ciclo/número repetido por paralelo,
  y el filtro se encadena con carrera/ciclo/paralelo/asignatura. Se administra en el alta de
  asignatura por Técnico Docente; el repositorio no tiene un tipo/rol
  `ADMINISTRADOR`, así que no se inventó uno. No hay fuente para completar paralelos
  históricos; quedan nulos hasta que el Técnico los registre.
- **Incidencias:** se aclaró que significa fallas de computadoras; aún no existe
  historial de eventos. Propuesta mínima, si se solicita ese módulo: computadora,
  descripción, fecha, Técnico que reporta, estado abierta/resuelta y Técnico/fecha
  de resolución. `computadora.estado_fisico` solo refleja el estado actual. T04 pide
  revisar fuentes y proponer el alcance, pero no obliga a crear un módulo si no
  existe; confirmar si se quiere ese registro histórico además del estado actual.
- **Identidad institucional:** no hay logotipo/marca de agua oficial; el PDF conserva
  cabecera textual UNL. La aprobación/entrega del recurso institucional sigue
  pendiente.
- **Salida individual:** no existe salida por estudiante; la utilización mide hasta
  el cierre de sesión.

HU-06 no se declara completa mientras Incidencias siga sin decisión de registro
histórico, el backfill no se valide en datos históricos representativos, y sigan
sin prueba las interacciones reales de teclado/ancho de navegador y la impresión
física.
