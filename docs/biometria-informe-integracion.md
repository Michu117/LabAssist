# Informe de integración biométrica (borrador)

Fecha: 8 de diciembre de 2026.

Este informe cubre la integración de software del incremento de biometría
AS608 con referencias HMAC y sin plantillas recuperables. No acredita pruebas
con hardware físico. El árbol de trabajo aún no tiene commit de este incremento.

## Entorno

- Windows, PowerShell 5.1.
- Node.js `v24.16.0`, npm `11.13.0`.
- PostgreSQL 16 (`labassist-db-1`, `postgres:16-alpine`) en `127.0.0.1:5432`.
- Mosquitto 2.1.4 de prueba en un contenedor temporal, publicado en
  `127.0.0.1:1884`. No es el broker de producción.
- Bases de prueba desechables: `labassist_test`, `labassist_biometria_test` y
  `labassist_bio_mig_test`.
- Claves HMAC y claves MQTT de prueba generadas solo para el entorno aislado;
  no se incluyen en este informe.

## Comandos y resultados

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Unitarias de referencia/MAC | `npx jest tests/biometria-referencia.test.js --runInBand` | 5 aprobadas, 0 fallidas |
| Integración MQTT + PostgreSQL | `BIOMETRIA_TEST_DATABASE_URL=... BIOMETRIA_TEST_MQTT_URL=mqtt://127.0.0.1:1884 npx jest tests/biometria-mqtt.test.js --runInBand` | 4 aprobadas, 0 fallidas |
| Suite completa del backend | `TEST_DATABASE_URL=... npx jest --runInBand` | 35 aprobadas, 50 fallidas, 35 omitidas |
| Compilación del frontend | `npm run build` (en `apps/frontend`) | Correcta |
| OpenAPI | Lectura YAML | 31 rutas, 38 esquemas |
| Migración 014 con datos legados | Aplicación 001–013, datos ficticios, luego 014 | Correcta |

Los fallos de la suite completa son previos a este incremento: pruebas de
`auth`, `administración` y `autorización` aún esperan el registro sin captura
biométrica obligatoria (reciben 401), y `migraciones.test.js` espera el esquema
UML antiguo (1 migración, sin `debe_cambiar_contrasena`). No se introdujeron
fallos nuevos en los módulos biométricos.

No hay script de lint en `apps/backend/package.json` ni en
`apps/frontend/package.json`.

## Casos verificados con software simulado

- Dos capturas y deduplicación del firmware: implementadas en el sketch; no
  ejecutadas con AS608 físico.
- Enrolamiento: captura autorizada, ID único, slot libre, bloqueo por lector y
  rechazo de captura vencida o de otro técnico.
- Persistencia: la base no conserva `plantilla`; guarda `referencia_hmac`,
  `referencia_version`, `enrolamiento_id`, `asociacion_mac`,
  `asociacion_version`, `version` y `estado`.
- Alteración de la MAC, versión desconocida, referencia revocada y evento
  repetido: rechazo o respuesta idempotente sin nueva asistencia. Las versiones
  de referencia y asociación distintas de `1` se rechazan de forma explícita.
- Reenrolamiento: la referencia anterior permanece activa hasta confirmar la
  nueva; al confirmar se incrementa `version` y se sustituye la asociación en
  una transacción.
- Revocación: `estado='REVOCADA'` en el servidor; el borrado físico del modelo
  en el lector queda pendiente y no se simula como hecho.
- Migración legada: una captura `COMPLETADA` pasa a `ERROR` con
  `REFERENCIA_LEGADA_NO_MIGRABLE`; las columnas de plantilla se eliminan; la
  huella existente queda `PENDIENTE` para reenrolamiento. No se creó una tabla
  de respaldo con biometría.

## Pendientes y bloqueos

- No hay AS608, ESP32 ni dedo autorizado en el entorno: INT-01 a INT-08 y
  INT-09 a INT-14 no pueden acreditarse con hardware.
- No se midieron latencias de backend o panel (BIO-44).
- No se ejecutó la matriz completa INT-15 a INT-26.
- El firmware actual no implementa borrado de modelos ni reenrolamiento
  idempotente del mismo dedo; un modelo anterior puede seguir ocupando memoria
  y bloquear la reutilización física del slot hasta reconciliar el sensor.
- No se inventariaron copias históricas, réplicas ni respaldos externos
  (BIO-28). Borrar columnas no elimina esas copias.
- La migración 014 se validó en bases de prueba; no se aplicó a producción.

## Addendum de integración con kiosco de reserva — 10 de diciembre de 2026

- El merge local `3ec4123` integra el commit de HU-11 `9c4f1f6` desde
  `feature/reserva_pc` con el hashing de `feature/hashing`. La asociación HMAC
  se vuelve a comprobar al identificar y justo antes de asignar la PC en el
  kiosco. La asignación crea la reserva y asistencia en una transacción y el
  backend envía el acuse autorizado al lector después del commit.
- La migración histórica 014 permanece archivada y excluida del conjunto
  ejecutable. La nueva 015 añade tablas protegidas sin borrar/converter filas
  legadas. PostgreSQL/MQTT aislados verificaron migración, MAC alterada y
  revocada, modo vencido, flujo kiosco/asignación y duplicados. Los grupos
  dirigidos de HU-04, HU-05, HU-06, sesiones, migraciones y biometría pasaron;
  el build del frontend pasó. La suite sin variables de bases ejecutó 26
  pruebas unitarias y omitió 97 de integración que requieren sus entornos.
- El firmware actual de la rama de reserva se compiló contra Arduino-ESP32
  3.3.8 y falla cerrado sin configuración local; no se cargó sobre el ESP32
  durante esta integración. La prueba física anterior pertenece al firmware
  USB fixture de HU-07, no demuestra interoperabilidad del firmware MQTT/TLS
  integrado ni purga del buffer interno AS608. No se declara validación física
  del kiosco ni cumplimiento ISO/IEC 24745.
- El scan `npm audit --omit=dev` no reportó vulnerabilidades de producción.
  No se hizo push, merge a `develop` ni despliegue.
