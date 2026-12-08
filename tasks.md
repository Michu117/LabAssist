# HU-06 — Reportes de asistencia y utilización de equipos con gráficos

## Objetivo y fuentes

Implementar en la aplicación existente la consulta y exportación en PDF de reportes de asistencia y tiempo de utilización de computadoras, con filtros combinables por período académico, carrera, ciclo, asignatura, laboratorio y fechas. Utilizar los registros reales del sistema y la arquitectura del repositorio. Complementar las tablas con gráficos pertinentes: interactivos mediante JavaScript en el panel web y estáticos en el PDF.

Fuentes funcionales: HU-06 proporcionada por el usuario, tipos de reportes solicitados y último diagrama de clases adjunto, `image(3).webp`. Esta nueva versión conserva íntegramente el alcance funcional del plan anterior y agrega visualizaciones, integración con PDF y verificaciones de coherencia. Es un plan de implementación; no acredita que las tareas ya se hayan realizado. Revisar el estado real del repositorio y no repetir cambios ya completados.

| Campo | Valor |
| --- | --- |
| Historia | HU-06 |
| Actor | Técnico Docente de la UNL |
| Entrega | MMR-03 |
| Clase de servicio | Estándar |
| Formato obligatorio | PDF |
| Fechas indicadas en la historia original | Entrada: 18/11/2026; finalización consignada: 29/11/2026 |

Las fechas anteriores son metadatos proporcionados, no evidencia de implementación. Registrar los avances y verificaciones con sus fechas reales.

**Redacción consolidada:** Como Técnico Docente de la UNL, quiero consultar y exportar reportes consolidados de asistencia y utilización de equipos por período académico, carrera, ciclo y asignatura, para respaldar el seguimiento de las prácticas de laboratorio y presentar documentos imprimibles ante las autoridades académicas.

## 0. Inspección y delimitación del alcance

- [x] T00. Leer las instrucciones del repositorio y revisar la arquitectura, modelos, migraciones, autenticación, reservas, asistencias, asignaciones de computadoras y reportes existentes. Identificar el stack real antes de proponer archivos o dependencias.
- [x] T01. Elaborar una correspondencia breve entre las clases del diagrama y las entidades reales. Clasificar cada requisito como existente, parcial, pendiente o bloqueado. Reutilizar lo implementado.
- [x] T02. Confirmar cómo se crean las sesiones, se registra entrada/salida y se determina la asistencia. Mantener operativos los flujos existentes de huellas, MQTT y reservas.
- [x] T03. Revisar la representación de Paralelo. La persona usuaria confirmó que es un atributo de Ciclo y lo administra el Técnico Docente; se implementó como `ciclo.paralelo`, filtro y dato de reporte. No se creó clase paralela separada ni rol ADMINISTRADOR (no existe en los tipos actuales).
- [x] T04. Revisar el alcance de Incidencias. La persona usuaria precisó que se refiere a fallas de computadoras. No hay módulo ni historial; se documenta un modelo mínimo opcional y se pregunta si desea un historial abierta/resuelta. No se interpreta `estado_fisico` como evento ni se declara el reporte de incidencias implementado.
- [x] T05. Mantener PDF como entrega obligatoria. El enum FORMATO_REPORTE contiene PDF y EXCEL; conservar Excel si ya existe, pero no añadir su exportación como requisito nuevo de esta HU.

## 1. Modelo y consistencia de datos

### Relaciones de referencia

| Asociación | Regla |
| --- | --- |
| PeriodoAcademico — Reserva | Período vinculado opcionalmente a Sesión/Reserva nueva; los registros históricos sin fuente permanecen sin vínculo |
| Carrera — Ciclo | Una carrera tiene 1..* ciclos; cada ciclo pertenece a 1 carrera |
| Ciclo.paralelo | Atributo opcional del ciclo; diferentes paralelos pueden compartir carrera y número de ciclo |
| Ciclo — Asignatura | Un ciclo tiene 1..* asignaturas; cada asignatura pertenece a 1 ciclo, según el modelo entregado |
| Asignatura — Reserva | Asignatura vinculada opcionalmente a Sesión/Reserva nueva; los registros históricos sin fuente permanecen sin vínculo |
| Laboratorio — Reserva | Un laboratorio tiene 0..* reservas; cada reserva corresponde a 1 laboratorio |
| Laboratorio — Computadora | Un laboratorio tiene 0..* computadoras; cada computadora pertenece a 1 laboratorio |
| Reserva — RegistroAsistencia | Una reserva tiene 0..* registros; cada registro corresponde a 1 reserva |
| Estudiante — RegistroAsistencia | Cada registro pertenece a 1 estudiante; admitir estudiantes sin registros, aunque el dibujo marque 1..* |
| Computadora — RegistroAsistencia | Una computadora tiene 0..* registros; el diagrama asigna 1 computadora a cada registro |
| TecnicoDocente — Reportes | Cada emisión registrada pertenece a 1 técnico; admitir técnicos sin reportes, aunque el dibujo marque 1..* |

Las flechas del diagrama representan navegación y no cambian estas multiplicidades. Conservar la relación directa RegistroAsistencia–Computadora: llegar a los equipos por Reserva–Laboratorio no identifica cuál utilizó el estudiante.

- [x] T10. Incorporar o adaptar `PeriodoAcademico` con identificador, nombre, fecha_inicio y fecha_fin. Asegurar fecha_inicio <= fecha_fin y un nombre comprensible para el selector.
- [x] T11. Incorporar o adaptar `Carrera` y `Ciclo` según el modelo: nombre de carrera, numeración de ciclo y relaciones indicadas. Verificar la coherencia de `n_ciclos` si se conserva; evitar duplicaciones contradictorias. **Implementado:** `carrera`/`ciclo` normalizados en `012`; backfill desde las cadenas existentes; se conservan columnas antiguas.
- [ ] T12. Relacionar las reservas con período, asignatura y laboratorio; relacionar las asistencias con reserva, estudiante y computadora. No duplicar relaciones ya presentes con otros nombres. **Parcial:** nuevas sesiones/reservas guardan FKs opcionales y nuevas reservas heredan el contexto; paralelo se deriva de Ciclo; no se inventan vínculos históricos ni paralelos retroactivos.
- [ ] T13. Validar que la fecha de la reserva esté dentro del período asociado, incluidos sus extremos. La asignación automática solo procede ante una coincidencia inequívoca; si no hay coincidencia o hay varias, resolver la asignación explícitamente. No prohibir globalmente períodos superpuestos sin revisar los calendarios y ámbitos existentes. **Parcial:** la apertura y reserva validan el día local inclusivo; faltan pruebas específicas de ambos extremos y cambio de fecha.
- [ ] T14. Mantener distinguido el período del calendario respecto al ciclo curricular. Obtener carrera y ciclo del contexto académico de la sesión, no del ciclo actual del estudiante. Verificar si una asignatura se comparte entre carreras/ciclos: si ocurre, reutilizar o proponer la oferta académica intermedia necesaria, sin imponer una relación incorrecta. **Parcial:** contexto nuevo viene de Asignatura→Ciclo→Carrera; históricos sin contexto usan el ciclo actual del estudiante. Se confirmó que no se comparte una fila de asignatura; códigos únicos distinguen nombres repetidos.
- [x] T15. Revisar la representación de PRESENTE/AUSENTE y usar el enum o dominio equivalente del proyecto. Las fechas y horas de entrada/salida deben admitir los casos de ausencia o sesión abierta según el flujo real.
- [x] T16. Resolver de forma coherente las ausencias: conservar 1 computadora por registro si siempre hay asignación previa; si las ausencias se registran sin equipo, permitir 0..1 o reutilizar la separación existente entre asistencia y asignación. Documentar la decisión y actualizar el modelo si cambia. Nunca asignar una PC ficticia para satisfacer una restricción.
- [x] T17. Validar que el equipo utilizado pertenezca al laboratorio de la reserva en el momento de la sesión. Revisar cómo conservar esa información si se permiten traslados posteriores de equipos; no reconstruir el laboratorio histórico únicamente desde la ubicación actual de la PC.
- [x] T18. Verificar que un registro representa el uso de una sola computadora. Si el sistema permite cambiar de equipo durante una sesión, reutilizar o introducir intervalos de uso por equipo, vinculados a la asistencia. No atribuir toda la duración a varias computadoras.
- [x] T19. Aplicar las restricciones y claves foráneas adecuadas, y proteger los datos históricos frente a borrados o cambios que los reclasifiquen silenciosamente. Evitar asistencias duplicadas para un estudiante y una misma sesión cuando la regla sea una asistencia por sesión; no bloquear los intervalos legítimos del modelo real.
- [x] T20. Preparar migraciones compatibles con los datos existentes. Para registros históricos, asignar período o reserva únicamente cuando la correspondencia sea inequívoca. Enumerar los casos ambiguos o sin correspondencia y resolverlos antes de imponer obligatoriedad. No borrar, fabricar ni ocultar registros para completar una migración.
- [x] T21. Habilitar gestión mínima de períodos y asignaturas. El panel permite alta/lista/edición de períodos y alta de asignaturas, reutilizando o creando Carrera/Ciclo; no se agregan borrados destructivos.

## 2. Consultas, filtros y métricas

- [x] T30. Implementar una consulta y agregaciones compartidas para tabla, indicadores, gráficos y exportación, con validación de filtros en el servidor y acceso según los permisos del Técnico Docente.
- [x] T31. Ofrecer filtros combinables: período académico, carrera, ciclo, asignatura, laboratorio, rango de fechas y paralelo. Permitir seleccionar todos los elementos autorizados sin obligar a elegir una asignatura para obtener un consolidado.
- [x] T32. Encadenar selectores Carrera → Ciclo → Paralelo → Asignatura. Limpiar selecciones incompatibles al cambiar un filtro superior y validar combinaciones recibidas por API.
- [x] T33. Validar inicio <= fin en rangos de fechas. Al combinar período y rango, aplicar la intersección de ambos y comunicar cuando esté vacía. Usar la fecha de la sesión/reserva para los filtros académicos y explicitar ese criterio en la consulta.
- [x] T34. Definir agrupaciones de asistencia por período, carrera, ciclo, paralelo y asignatura, con detalle de las sesiones. Permitir el desglose por laboratorio cuando corresponda.
- [x] T35. Mostrar en el detalle de asistencia: fecha de sesión, contexto académico, laboratorio, identificación académica necesaria del estudiante, estado, entrada, salida y código de equipo cuando exista. No exportar huellas, plantillas, credenciales ni claves.
- [x] T36. Calcular totales de presentes, ausentes registrados y registros incluidos sin duplicar filas por las uniones entre tablas. Solo mostrar porcentaje de asistencia si existe un denominador válido y documentado.
- [x] T37. No considerar ausente a todo estudiante sin marcación, salvo que exista matrícula/listado de participantes esperados para esa sesión y una regla de cierre que lo justifique. Distinguir ausencia registrada de falta de datos.
- [x] T38. Implementar el reporte de utilización por computadora: código, laboratorio de la sesión, contexto académico, estudiante cuando se consulte detalle, inicio, fin, duración válida y total por equipo. Ofrecer consolidación por período, carrera, ciclo y asignatura.
- [x] T39. Calcular duración a partir de intervalos reales registrados: salida − entrada. Sumar en segundos y formatear al presentar para evitar errores de redondeo. La duración de Reserva representa tiempo programado y no debe sustituir la duración registrada.
- [x] T40. Contabilizar como utilización cerrada únicamente registros presentes con equipo e intervalo completo y válido. Mostrar entradas sin salida como En curso y excluirlas del total definitivo; mostrar ausencias y datos incompletos sin asignarles una duración ficticia.
- [x] T41. Validar salida >= entrada y evitar contabilizar intervalos superpuestos del mismo equipo. Si hay anomalías históricas, identificarlas y reportar cuántos intervalos se excluyen; no sumar dos veces ni corregir horarios arbitrariamente.
- [x] T42. Respetar la zona horaria configurada del proyecto; para operación UNL, utilizar America/Guayaquil si no existe otra definición justificada. Manejar correctamente cambios de fecha y sesiones nocturnas; no perder la fecha al restar solo horas.
- [x] T43. Etiquetar la métrica como tiempo de utilización registrado: la asistencia o asignación no demuestra actividad de CPU, teclado o encendido. No calcular porcentajes de ocupación sin disponer de la capacidad/horario de referencia.
- [x] T44. Si se habilita un filtro horario específico de utilización, distinguirlo del rango de fechas y del filtro por duración. No añadir un umbral de duración obligatorio: el requisito principal es medir y reportar el tiempo utilizado.
- [ ] T45. Revisar el plan de consulta, índices, paginación y agregaciones con datos representativos. El PDF debe incluir todos los resultados filtrados, no solo la página visible. Evitar consultas repetidas por fila. **Parcial:** se agregaron índices y el PDF incluye todo, pero la tabla web no pagina.

## 3. Interfaz de reportes

- [x] T50. Incorporar o adaptar el acceso al módulo desde el panel del Técnico Docente, siguiendo los componentes y estilos existentes.
- [x] T51. Presentar tipos de reporte claros: Asistencia de estudiantes y Utilización de equipos. Incluir Incidencias solo cuando T04 tenga una fuente y alcance resueltos.
- [ ] T52. Incluir filtros, acciones Consultar/Limpiar y el botón Descargar Reporte PDF. Mostrar los filtros efectivos y los totales, con una tabla de detalle paginada cuando sea necesario. **Parcial:** filtros/cifras/PDF implementados; la tabla web sigue sin paginación.
- [x] T53. Mostrar estados de carga, sin resultados y error; impedir envíos repetidos mientras se procesa la descarga. Ante datos vacíos, informar sin generar un reporte con información inventada.
- [x] T54. Tras modificar filtros, actualizar la consulta antes de exportar o indicar que debe consultarse nuevamente. Garantizar que tabla, indicadores, gráficos y PDF correspondan a la consulta que el usuario está revisando, usando el mismo conjunto de datos o identificador de consulta según G10–G12.
- [ ] T55. Verificar que filtros y tabla sean utilizables en las resoluciones que soporte el panel, con etiquetas comprensibles y navegación por teclado en los controles principales. **Parcial:** controles nativos, foco visible y contenedores horizontales enfocables; no se ejecutó prueba en navegador/teclado ni varios anchos.

## 4. Documento PDF y trazabilidad de emisión

- [x] T60. Reutilizar la solución PDF existente o elegir una compatible con el stack real. Generar un archivo PDF válido, con texto seleccionable e imprimible; no una captura de la pantalla. Incluir las versiones estáticas de los gráficos pertinentes, sin depender de JavaScript dentro del PDF.
- [ ] T61. Utilizar la cabecera y/o marca de agua oficial de la UNL disponible en el repositorio. Si falta el recurso institucional, documentarlo como pendiente y preparar su incorporación; no inventar logotipos ni declarar el formato institucional completo con un marcador de posición. **Pendiente:** no hay recurso oficial; el PDF usa cabecera textual.
- [x] T62. Incluir título y tipo de reporte, filtros efectivos —incluido período—, fecha y hora de emisión con zona horaria, nombre del Técnico Docente emisor, tabla de resultados y totales pertinentes.
- [ ] T63. Agregar espacio identificado para la firma del Técnico Docente, numeración de páginas y encabezados de tabla repetidos. Comprobar saltos de página, tildes, nombres largos y columnas de fechas/duración. **Parcial:** visualmente revisado con PDF renderizado y se corrigieron horas/paginación; falta impresión física y la firma de asistencia queda en una página final con poco contenido.
- [x] T64. En asistencia, incluir presentes y ausentes registrados según T36–T37. En utilización, diferenciar intervalos completos, en curso y anomalías excluidas, con la unidad y regla de cálculo de los totales.
- [x] T65. Entregar la descarga con tipo MIME application/pdf y un nombre de archivo descriptivo y seguro. Informar errores sin dejar un archivo inválido presentado como descarga exitosa.
- [x] T66. Adaptar `Reportes` o el mecanismo de auditoría existente para registrar emisiones exitosas: identificador, emisor, instante de emisión, formato PDF, tipo y filtros efectivos, además de las cantidades/totales relevantes. Preferir un único instante canónico para evitar discrepancias entre fecha y hora. Crear el registro tras completar la generación; no afirmar que se puede comprobar la impresión o recepción física del archivo.
- [x] T67. Mantener coincidentes los metadatos del PDF y la emisión registrada. Documentar que cabecera, fecha y espacio de firma aportan identificación/trazabilidad; no equivalen a una firma digital ni certifican criptográficamente la integridad. No agregar firmas digitales, QR, hashes o almacenamiento permanente de PDFs como requisitos nuevos.

## 5. Gráficos pertinentes e interacción en JavaScript

### Criterio de selección

Los gráficos complementan las tablas y responden una pregunta concreta. No son un tipo de reporte adicional ni obligan a crear un dashboard separado. Mostrar normalmente uno o dos por consulta, únicamente si los datos permiten interpretar una distribución o comparar grupos. Si la consulta devuelve un solo valor o una única categoría útil, priorizar un indicador y el detalle; si no hay datos, mostrar un estado vacío. No añadir gráficos decorativos para llenar espacio.

| Reporte o contexto | Pregunta | Gráfico propuesto | Condición y unidad |
| --- | --- | --- | --- |
| Asistencia consolidada | ¿Cómo se distribuyen los estados registrados? | Pastel o dona de PRESENTE/AUSENTE | Solo si ambos estados se registran de forma fiable y existe más de una categoría con datos. Medir registros estudiante–sesión, no estudiantes únicos |
| Asistencia por carrera, ciclo o asignatura | ¿Cómo se comparan las asistencias registradas entre grupos? | Barras agrupadas de presentes/ausentes por una dimensión seleccionada | Al menos dos grupos comparables; conteos absolutos de registros, sin confundirlos con tasas ni tamaño de matrícula |
| Asistencia en un rango de fechas | ¿En qué fechas se concentran las asistencias registradas? | Barras por día, semana o mes | Solo con varias fechas; elegir una granularidad legible, informar el criterio y no inferir ausencias en fechas sin sesiones/datos |
| Utilización de computadoras | ¿Qué equipos acumulan más tiempo registrado? | Barras horizontales de horas por computadora | Al menos dos equipos con intervalos válidos; mostrar código y laboratorio si hace falta desambiguar |
| Utilización por contexto académico | ¿Cómo se distribuyen las horas de uso registradas? | Barras por carrera, ciclo o asignatura | Elegir una dimensión pertinente, con al menos dos grupos; sumar intervalos válidos sin superposición por equipo |
| Incidencias, si T04 se resuelve | ¿Qué tipos o estados de incidencias predominan? | Barras por tipo o estado; pastel solo para pocas categorías | Usar exclusivamente incidencias reales y categorías existentes. No representar computadoras dañadas como eventos de incidencia |

No generar todos estos gráficos a la vez. Para asistencia, preferir la distribución por estado y, cuando se solicite comparación, una gráfica de barras por la dimensión elegida. Para utilización, preferir horas por equipo y, si aporta contexto, una comparación por agrupación académica. Usar barras en vez de pastel cuando haya muchas categorías, nombres largos o diferencias pequeñas.

### Implementación y reglas de datos

- [x] G01. Revisar las dependencias y componentes de gráficos existentes. Reutilizar una solución compatible con el frontend real; si hace falta una dependencia, elegir una sola y registrar su instalación/configuración con el gestor del proyecto. No cambiar el framework para implementar los gráficos.
- [x] G02. Implementar gráficos interactivos con JavaScript o TypeScript según el proyecto. Deben actualizarse con los filtros aplicados sin recargar toda la página. Esto no exige streaming, WebSockets nuevos ni publicar datos adicionales por MQTT.
- [x] G03. Aplicar el criterio de selección anterior. Documentar para cada gráfico su pregunta, unidad, origen de datos, filtros, agrupación y condición de visibilidad. No mostrar comparaciones cuando la consulta ya está limitada a una sola categoría.
- [x] G04. Implementar los gráficos de asistencia: dona/pastel únicamente para distribución fiable de estados y barras para comparaciones o evolución por fechas. Seleccionar un máximo habitual de dos visualizaciones pertinentes, evitando repetir la misma información con formas diferentes.
- [x] G05. Implementar barras horizontales de tiempo registrado por computadora y barras por agrupación académica cuando corresponda. El eje numérico debe representar una unidad explícita —por ejemplo, horas decimales—; el detalle emergente y la tabla deben mostrar también una duración comprensible, como 2 h 45 min. No interpretar 2 h 45 min como 2,45 horas: equivale a 2,75 h.
- [ ] G06. Integrar gráficos de incidencias solo si T04 tiene datos y alcance resueltos. Si continúa bloqueado, dejar pendiente esta tarea sin mostrar datos simulados. **Bloqueado:** no hay incidencias.
- [x] G07. Obtener agregados del conjunto completo filtrado y autorizado, no de la página de resultados visible. Usar identificadores de entidades para agrupar; no fusionar carreras, asignaturas o computadoras distintas porque compartan nombre o código visible. Desambiguar ciclos de diferentes carreras en los consolidados.
- [x] G08. En pastel/dona, usar categorías mutuamente excluyentes que cubran el conjunto declarado; indicar el total y la base del porcentaje. PRESENTE/AUSENTE describe registros, no proporción de estudiantes únicos ni tasa de cumplimiento académico. Si faltan estados, no construir un porcentaje que aparente cobertura completa; usar barras de conteos conocidos o informar que no hay base suficiente.
- [x] G09. Para comparar grupos con diferente cantidad de sesiones/participantes, identificar las barras como conteos absolutos. Mostrar tasas de asistencia solo cuando exista el denominador validado por T36–T37. En utilización, conservar las exclusiones de intervalos abiertos, inválidos o superpuestos y mostrar su cantidad fuera de los totales de horas. No inventar capacidad disponible para calcular ocupación.
- [x] G10. Centralizar filtros y estado de consulta para tabla, indicadores y gráficos. Incluir herramienta emergente con valor exacto, leyenda y unidades. Al cambiar filtros, mostrar carga y descartar respuestas antiguas que lleguen después de la consulta más reciente; no mezclar consultas ni dejar gráficos desactualizados.
- [x] G11. Si un clic en una barra o categoría filtra el detalle, convertirlo en un filtro explícito, visible y reversible, y aplicarlo a todo el reporte, incluido el PDF. No implementar esta acción si no aporta utilidad; actualizar filtros y mostrar valores al pasar el cursor ya satisface la interacción básica. No permitir que ocultar una serie de la leyenda cambie silenciosamente los totales o el significado de una distribución. **Decisión:** no se agregó filtrado por clic; los valores están en títulos y leyendas.
- [x] G12. Mantener una base consistente entre la consulta revisada y su exportación aunque se registren nuevas asistencias entretanto. Reutilizar, si existe, una instantánea o identificador de consulta con sus filtros/instante; si no existe, implementar un mecanismo proporcional para conservar el resultado o detectar cambios y refrescarlo explícitamente antes de exportar. El backend debe validar los permisos y calcular los datos; no confiar en totales o imágenes arbitrarias enviados por el navegador como fuente oficial.
- [x] G13. Manejar cero resultados, datos insuficientes, una sola categoría y errores sin gráficos vacíos engañosos ni porcentajes NaN/Infinity. Diferenciar cero registrado de dato desconocido. Para períodos sin datos, no rellenar valores como si probaran ausencia de actividad.
- [x] G14. Limitar las categorías visibles cuando afecten la lectura, por ejemplo a las diez con mayor valor. Indicar explícitamente Top 10 y el criterio; conservar el total global y la tabla completa. En una distribución de partes de un total, agregar Otras cuando corresponda para no alterar el denominador. Mantener igual selección y orden en pantalla y PDF; no agrupar porcentajes sumándolos sin recalcular desde los conteos.
- [x] G15. Para barras de conteos/horas, comenzar el eje cuantitativo en cero, usar orden estable y etiquetas legibles; para fechas, usar orden cronológico. Evitar gráficos 3D, efectos que distorsionen valores y escalas dobles. Distinguir visualmente los estados de forma consistente en todos los reportes.
- [x] G16. Hacer los gráficos adaptables al contenedor y legibles con nombres largos. Añadir título, leyenda cuando haga falta y alternativa textual o tabla accesible. No depender solo del color o de pasar el cursor para conocer los valores; respetar movimiento reducido si hay animaciones.
- [x] G17. Mantener bajo el costo de renderizado. En el frontend real, actualizar o destruir las instancias según su ciclo de vida, evitar listeners duplicados y liberar recursos. Cargar dependencias y recursos desde los mecanismos del proyecto, sin exigir un CDN externo para consultar o exportar.
- [x] G18. Incluir en cada PDF los mismos gráficos pertinentes y seleccionados para esa consulta, con títulos, unidades, filtros, base de porcentajes y valores necesarios para interpretar el documento sin interacción. Mantener la tabla y los totales como información completa y verificable.
- [x] G19. Renderizar versiones estáticas con el mecanismo compatible con el generador PDF real: preferir SVG/vector cuando esté soportado o imágenes con resolución adecuada. Si se reutiliza un renderer JavaScript, ejecutarlo en un entorno controlado y esperar fuentes, datos y fin del renderizado; no capturar animaciones incompletas ni tomar una captura de toda la pantalla como informe.
- [x] G20. Usar los mismos agregados validados para gráficos web y PDF, con redondeo consistente, colores y categorías coincidentes. Generar las figuras de manera controlada desde esos datos, no desde parámetros arbitrarios de la petición. El PDF debe abrir y mostrar sus gráficos sin ejecutar JavaScript ni consultar servicios de terceros.
- [ ] G21. Comprobar legibilidad a tamaño de impresión y, en lo posible, en escala de grises. Mantener cada gráfico con su título y leyenda, sin cortes entre páginas, sin tapar la cabecera o firma y sin comprimir tablas para introducir figuras. Si el conjunto seleccionado exige espacio, usar una página de resumen antes del detalle. **Parcial:** PDF revisado visualmente en render normal y escala de grises; no se imprimió físicamente. En asistencia la firma queda en página final con poco contenido.
- [x] G22. Ante un fallo de renderizado, informar el error y permitir reintentar; no descargar silenciosamente un PDF presentado como completo cuando le faltan gráficos aplicables. La ausencia intencional de gráficos por datos insuficientes debe quedar explicada en el documento y no se trata como fallo.
- [x] G23. Verificar una distribución de 8 registros PRESENTE y 2 AUSENTE: 10 registros, 80 % y 20 %, siempre que la base esté completa. Comprobar con un estudiante que asiste a varias sesiones que el gráfico sigue contando registros y no estudiantes únicos.
- [x] G24. Verificar horas por equipo con 2 h + 45 min para PC-A y 1 h 30 min para PC-B: barras 2,75 h y 1,5 h, total 4 h 15 min. Comprobar coincidencia con detalle, totales y PDF. Estos son datos sintéticos de prueba, no datos para producción.
- [ ] G25. Verificar filtros combinados y cambios rápidos de filtros; ningún gráfico debe quedar con datos de una respuesta antigua. Verificar que paginar la tabla no cambia los totales ni los gráficos de la consulta completa. **Pendiente:** no hay paginación ni prueba de cambios rápidos.
- [ ] G26. Verificar cero datos, una categoría, categorías numerosas, etiquetas repetidas de entidades distintas, nombres largos y estados desconocidos. Comprobar que se selecciona un indicador o barras cuando no procede un pastel. **Parcial:** cero datos y Top 10 + Otros se probaron/renderizaron; faltan etiquetas repetidas, estados desconocidos y nombres largos extremos.
- [ ] G27. Verificar la exportación mientras se registra una nueva asistencia: conservar la misma base o actualizar el reporte explícitamente según G12. Si hay interacción de filtrado por clic, comprobar que el PDF refleja exactamente el filtro visible. **Pendiente:** la instantánea está implementada, pero no se probó con concurrencia real.
- [ ] G28. Revisar un PDF de varias páginas con gráficos y otro sin datos suficientes para graficar. Verificar valores, porcentajes, selección Top N/Otras si aplica, unidades, etiquetas, resolución y legibilidad impresa. Comparar con el panel usando la misma consulta. **Parcial:** render de PDFs de asistencia/utilización y muestras con Top 10 + Otros inspeccionado; falta muestra visual sin gráficos, impresión y comparación en navegador.
- [x] G29. Añadir a la documentación el mapa reporte → gráfico → métrica, los criterios para ocultar figuras, el comportamiento interactivo, las exclusiones y las limitaciones. Marcar estas tareas según implementación y evidencia reales.

## 6. Validación funcional

- [ ] T70. Verificar filtros individuales y combinados con datos controlados de distintos períodos, carreras, ciclos, asignaturas, laboratorios y paralelos si existen. Probar reservas exactamente en fecha_inicio y fecha_fin del período y rechazar asociaciones fuera de rango. **Parcial:** filtros combinados, asignatura y rechazo de cambio de fechas vinculadas probados; faltan extremos y Paralelo.
- [ ] T71. Verificar la migración con registros existentes y casos ambiguos, y comprobar que los reportes históricos conservan su contexto académico. **Parcial:** backfill de estudiante legado validado en base temporal; asignatura/período históricos quedan sin vínculo por falta de fuente y no se probaron casos ambiguos representativos.
- [ ] T72. Verificar presentes, ausencias explícitas, estudiantes sin registro, sesiones sin asistencias y entrada sin salida. Comprobar que no se inventan ausencias ni duraciones. **Parcial:** los estados presentes/ausentes/pendientes y lotes vacíos están probados; faltan estudiantes sin reserva/sesiones sin asistencias en PostgreSQL.
- [ ] T73. Verificar utilización con una sesión de 08:00 a 10:00 = 2 h y otra de 10:30 a 11:15 = 45 min para la misma PC: total 2 h 45 min. Probar además varios equipos, intervalos inválidos, superpuestos y cambios de fecha; si hay cambio de equipo, comprobar los intervalos por PC. **Parcial:** el 2 h + 45 min se probó contra PostgreSQL y la lógica de anomalías en unit tests; faltan cambios de fecha/sesión nocturna y otros extremos.
- [ ] T74. Verificar coherencia entre tabla, indicadores, gráficos y PDF para los mismos filtros, incluida una consulta con más registros que el tamaño de página de la interfaz. **Parcial:** la integración comprueba agregados filtrados y descarga PDF desde instantánea; no hay prueba E2E web ni escenario superior a página (la tabla no pagina).
- [ ] T75. Verificar visualmente un PDF de varias páginas: identidad UNL, fecha/hora/zona, filtros, emisor, firma, paginación, tildes y tablas legibles. Confirmar que abre correctamente y permite seleccionar texto. **Parcial:** render/inspección PyMuPDF y extracción de texto comprobadas; impresión física no realizada y no hay logotipo oficial.
- [x] T76. Verificar autenticación y autorización tanto en consultas como en descargas; comprobar que no se filtran datos de biometría o credenciales. **Ejecutado:** integración HU-06 pasa control de rol, token, cambio obligatorio de contraseña, propiedad de consulta/PDF y omisión de datos biométricos.
- [x] T77. Ejecutar las pruebas relevantes del repositorio y las comprobaciones de compilación/lint aplicables. Registrar los comandos reales, resultados y límites de verificación; no declarar pruebas físicas de ESP32/AS608 si no se realizaron.
- [ ] T78. Si T04 habilita incidencias, verificar que sus resultados provienen de los eventos registrados y respetan sus filtros, permisos y contenido acordado. Si no está resuelto, mantener el criterio pendiente visible. **Bloqueado:** no hay incidencias.

## 7. Documentación y cierre

- [x] T80. Actualizar la documentación del modelo, las migraciones, la configuración PDF, la integración de los gráficos y el uso del módulo. Explicar las fórmulas de asistencia/utilización, el tratamiento de sesiones abiertas y el alcance real de la trazabilidad.
- [x] T81. Actualizar la HU-06 con criterios verificables: consulta por filtros, reporte consolidado, cálculo de uso, gráficos pertinentes e interactivos en el panel, PDF coincidente con la consulta y sus gráficos, formato institucional, permisos y estado sin resultados. Mantener visible Incidencias como pendiente hasta decidir si se crea el historial.
- [x] T82. Actualizar este tasks.md marcando solo tareas implementadas y verificadas. Informar archivos modificados, migraciones necesarias, pruebas ejecutadas y pendientes concretos. No marcar como completado un requisito satisfecho solo con una propuesta.

### Condiciones para considerar completa la entrega

- [x] El Técnico Docente consulta reportes de asistencia y utilización por período, carrera, ciclo y asignatura, con laboratorio y fechas combinables.
- [x] La relación directa entre asistencia y computadora permite identificar el equipo realmente asociado y calcular los intervalos sin duplicación.
- [x] Tabla, indicadores, gráficos y PDF usan los mismos agregados/instantánea filtrada; la exportación incluye todos los resultados.
- [x] Los gráficos web se actualizan con JavaScript al aplicar filtros; solo se muestran visualizaciones pertinentes.
- [x] El PDF contiene versiones estáticas de gráficos aplicables, con unidades, valores y base de porcentajes, y no requiere JavaScript.
- [x] Los gráficos no convierten datos desconocidos en ceros o ausencias ni presentan el tiempo registrado como actividad física comprobada del equipo.
- [ ] El PDF contiene identidad UNL, fecha/hora de emisión, filtros, identificación del emisor y espacio de firma.
- [ ] Los datos existentes siguen disponibles y los flujos previos de reservas/asistencia siguen funcionando.
- [ ] Paralelo está implementado como atributo de Ciclo; Incidencias (fallas) queda explícitamente pendiente de decidir si se añade un historial. No declarar cumplimiento total mientras no se resuelva/incorpore el registro de Incidencias.
- [x] Se registran pruebas ejecutadas, documentación actualizada y estado honesto de las tareas; los puntos sin verificar permanecen pendientes.

## Estado de implementación (2026-12-07)

### Implementado

- Migraciones `011_mmr03_reportes.sql`, `012_mmr03_academico.sql` y `013_mmr03_paralelo_codigo_asignatura.sql`: período/auditoría; Carrera/Ciclo/Asignatura; paralelo como atributo de ciclo; código único de Asignatura; contexto opcional en Sesión/Reserva y backfill compatible.
- Backend `apps/backend/src/modules/reportes/`: esquemas Zod, repositorio SQL, agregaciones de asistencia/utilización, instantáneas en memoria, PDF con `pdfkit` y rutas protegidas para Técnico Docente.
- Frontend: reportes con filtros Carrera → Ciclo → Paralelo → Asignatura, códigos y contexto, gestión de asignaturas/períodos, contexto opcional al abrir sesión, SVG, foco accesible y ruta `/reportes`.
- Descarga binaria autenticada en `api/cliente.js`; errores de la API se muestran en pantalla.
- Documentación: README, `docs/requerimientos/HU-06-reportes.md`, `docs/database/esquema.md`, OpenAPI y este archivo.
- Pruebas: `tests/reportes.agregacion.test.js`, `tests/reportes.pdf.test.js` y `tests/reportes.test.js` (esta última requiere PostgreSQL).

### Archivos principales

- `apps/backend/src/database/migrations/011_mmr03_reportes.sql`
- `apps/backend/src/database/migrations/012_mmr03_academico.sql`
- `apps/backend/src/modules/reportes/reportes.schemas.js`
- `apps/backend/src/modules/reportes/reportes.repository.js`
- `apps/backend/src/modules/reportes/reportes.agregacion.js`
- `apps/backend/src/modules/reportes/reportes.snapshot.js`
- `apps/backend/src/modules/reportes/reportes.pdf.js`
- `apps/backend/src/modules/reportes/reportes.service.js`
- `apps/backend/src/modules/reportes/reportes.controller.js`
- `apps/backend/src/modules/reportes/reportes.routes.js`
- `apps/backend/src/app.js`
- `apps/frontend/src/api/reportes.js`
- `apps/frontend/src/api/cliente.js`
- `apps/frontend/src/pages/Reportes.jsx`
- `apps/frontend/src/pages/Reportes.css`
- `apps/frontend/src/components/GraficosReporte.jsx`
- `apps/frontend/src/routes/index.jsx`
- `apps/frontend/src/components/Layout.jsx`

### Verificación ejecutada

- Auditoría: del resultado anterior de 90 omitidas, 8 eran de HU-06; las otras 82 correspondían a administración, auth, autorización, biometría MQTT, laboratorios, migraciones, ocupación, perfil, reservas, semilla del técnico y sesiones.
- Con `HU06_TEST_DATABASE_URL` configurada en la invocación de PowerShell hacia `127.0.0.1:5432/labassist_hu06_test`, `npm test -- --runInBand`: 32 aprobadas, 82 omitidas, 114 en total. La base es dedicada; `labassist` se mantuvo intacta.
- `npm run build` en `apps/frontend`: correcto.
- `docs/api/openapi.yaml` parseado con `js-yaml`: 28 rutas y 38 esquemas.
- `git diff --check`: sin errores de whitespace. No hay script de lint en los `package.json`.
- Backfill legado probado en una base temporal que aplicó `001`–`011`, insertó estudiante con solo carrera/ciclo y aplicó `012`–`013`: se recuperó la FK de ciclo normalizada con paralelo nulo; la base temporal fue eliminada.
- PDFs reales de la base HU-06 renderizados a PNG con PyMuPDF: asistencia de 3 páginas y utilización de 2; verificados totales, porcentajes, gráficos, cabecera, tabla, horas `HH:mm`, código/paralelo, firma y paginación. Muestras sintéticas de 12 categorías/equipos verificaron “Otros (2)” y unidades en 4/4 páginas; se revisaron muestras en escala de grises de pantalla, no en impresora.
- No se ejecutó navegador/teclado/responsive real; se inspeccionó semántica/foco y compiló el frontend. Tampoco prueba física ESP32/AS608.

### Pendiente o bloqueado

- No marcar como completadas las pruebas en navegador de teclado/responsividad ni la impresión física; faltan herramientas de browser/driver.
- La migración backfill se validó con una fila legado controlada, no con la base real ni casos ambiguos representativos.
- Paralelo ya es `ciclo.paralelo`, administrado al crear asignaturas por Técnico Docente. El repositorio no tiene rol `ADMINISTRADOR`; no se inventó uno y no se backfillean paralelos históricos.
- Incidencias se aclaró como fallas de PC, pero no hay historial. Propuesta si se solicita: equipo, descripción, fecha/autor, estado abierta/resuelta y resolución. **Pregunta pendiente:** ¿se desea crear este historial de eventos, o HU-06 solo reporta incidencias que existan en una fuente externa? T04 por sí solo pide revisar/proponer, no crear registros.
- No hay logotipo/marca de agua oficial de la UNL; el PDF usa cabecera textual.
- No hay salida individual por estudiante; la utilización se mide hasta el cierre de la sesión.
- La tabla web no pagina; el PDF incluye todos los resultados filtrados.

La HU no se declara completa mientras falten definiciones/datos de Paralelo e
Incidencias, la prueba real de teclado/responsividad y la revisión de impresión.
