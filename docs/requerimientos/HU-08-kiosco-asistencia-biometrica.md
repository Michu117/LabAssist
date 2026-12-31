# HU-08 — Matching biométrico y asignación de asistencia en kiosco

## Contrato revisado

El AS608 compara la captura fresca contra sus modelos internos. El slot
identificado solo se usa para consultar una asociación activa protegida; no se
acepta un digest estático como prueba de presencia. El backend verifica MAC de
asociación, versión, lector, slot, enrolamiento, estudiante y estado antes de
mostrar la identidad al kiosco. Las claves HMAC permanecen fuera de PostgreSQL.

El flujo de negocio de `feature/reserva_pc` se mantiene: el kiosco autenticado
consulta un laboratorio/sesión activa, solicita identificación y ofrece las
computadoras operativas disponibles. El Técnico Docente selecciona una PC; la
reserva/asistencia se asignan atómicamente antes de autorizar al lector. Un
evento repetido es idempotente; una asociación revocada, tag alterado, slot sin
huella activa, modo vencido, sesión cerrada o PC ocupada se rechaza sin crear
reserva/asistencia. Las reservas anteriores y la regla de una sola ocupación
vigente siguen gobernadas por las restricciones del esquema existente.

### Criterios originales y estado con el flujo de reserva

- **CA08-01 (parcialmente integrado):** el matching AS608 exitoso pasa por una
  asociación activa y HMAC válida. El kiosco devuelve HTTP `201` al asignar una
  PC; el backend registra una asistencia/reserva atómica y autoriza al lector
  por MQTT. La activación de identificación mantiene el contrato existente
  HTTP `202` (no se reemplaza por 201). Falta validación física end-to-end y
  latencia bajo carga.
- **CA08-02 (pendiente de cierre):** las referencias no registradas o
  modificadas no reciben identidad ni reserva en backend. Sin embargo, el
  firmware del lector actual solo informa la falta de coincidencia en serie y
  no emite un evento MQTT de rechazo; la interfaz del kiosco puede quedar en
  espera y aún no devuelve HTTP `401`/`Huella / Hash no reconocido`. Hace falta
  completar el protocolo de rechazo autenticado para el contrato original.
- **CA08-03 (flujo de kiosco, distinto del criterio original):** el kiosco solo
  permite activar modos para laboratorios con sesión abierta. El backend
  rechaza modos vencidos y sesiones cerradas y no inserta una reserva. El caso
  específico de un estudiante con huella válida intentando fuera de horario
  debe validarse contra el mensaje HTTP 400 original antes de darlo por cerrado.
- Registros manipulados/revocados, sesión inválida, doble asignación y PC
  ocupada se rechazan sin crear una nueva asistencia/reserva; las reglas de
  reserva y unicidad de `feature/reserva_pc` siguen siendo fuente de verdad.

## Pruebas y criterio de cierre

Las pruebas PostgreSQL/MQTT cubren autenticación de mensajes, asociación activa
frente a revocada, tags modificados, modo vencido, identificación pendiente,
asignación de PC y retransmisión de eventos. Se ejecuta además la regresión de
reservas, sesiones, ocupación y reportes. La aplicación conserva sus permisos
JWT actuales.

La prueba física anterior de HU-07 registró una referencia protegida activa en
slot 3 y una reserva/sesión fixture local; no se ejecutó de nuevo con el
firmware actualizado del último commit de reserva. Los ensayos de 50 usuarios
concurrentes, métricas p50/p95/p99, replays físicos y tasas de falsas
aceptaciones/rechazos requieren un entorno de carga y consentimiento; no se
infieren de las pruebas MQTT sintéticas. No declarar HU-08 completa hasta
verificar CA08-01/02/03, los límites de menos de 2 segundos y regresión del
dashboard/historial/reportes. No afirmar certificación ISO/IEC 24745.
