# HU-07 — Protección biométrica aditiva y reinscripción

## Diseño de almacenamiento

La migración `015_hu07_esquema_aditivo.sql` añade `biometria_captura_protegida`
y `huella_estudiante_protegida`; no modifica ni elimina las tablas y filas
históricas `biometria_captura` y `huella_estudiante`. El migrador usa una lista
exacta que ejecuta `001`–`013` y `015`, y conserva `014_biometria_referencias_sin_plantillas.sql`
como artefacto histórico sin volver a aplicarla.

Las referencias de plantilla son HMAC-SHA-256 de los bytes transitorios del
modelo final, con clave externa a PostgreSQL. Las MAC de captura y de asociación
usan serializaciones con dominio/versión. El backend verifica MAC y versión
antes de asociar identidad, conserva digest/tag solo durante el proceso
transitorio necesario y nunca devuelve esos valores por HTTP. El modelo de
matching permanece dentro del AS608; el digest no sustituye la comparación del
sensor ni es un respaldo biométrico.

Las altas y reenrolamientos escriben la asociación protegida en una transacción
con el usuario. Un fallo revierte el alta. La referencia anterior se conserva
hasta que una nueva captura autorizada y su MAC de captura pasan verificación.
La revocación valida la MAC vigente y genera una MAC para el estado revocado.
Slots históricos no se liberan ni se reutilizan automáticamente.

## Procedimiento de reinscripción

1. En un entorno aislado, comprobar que el esquema está en `013` o que `014`
   aparece registrada. No intentar “deshacer” `014` ni reconstruir columnas o
   datos que pudieran haberse eliminado.
2. Aplicar solamente la selección de migraciones habilitadas del repositorio;
   verificar que 015 crea las dos tablas nuevas y que la migración 014 no se
   repite. Probar con filas sintéticas legadas y comparar sus valores antes y
   después.
3. Inventariar lector y slots con datos de estado del sensor; no leer, exportar
   ni copiar modelos legados. Asociar al estudiante mediante una nueva captura
   autorizada, validada por el matcher del AS608 y confirmada en backend. Si el
   slot anterior sigue ocupado físicamente, no borrarlo: solicitar intervención
   autorizada y reconciliar inventario antes de reasignar.
4. Si el enrolamiento o asociación falla, conservar estudiantes, reservas,
   asistencias e historial; la captura incompleta expira sin convertirse en
   identidad. No habilitar fallback a plantilla/hash de las tablas históricas.
5. Aprovisionar claves HMAC separadas por propósito fuera de la base y mantener
   rotación versionada. HMAC acredita integridad/contexto, no cifra la plantilla
   ni demuestra cumplimiento de ISO/IEC 24745.

## Evidencia y limitaciones

- Migración 015 probada en PostgreSQL aislado al aplicar desde 013: preserva
  filas sintéticas en las tablas históricas, omite 014 y no repite 015.
- Integración MQTT/PostgreSQL probó captura autenticada, rechazo de tag
  alterado, claves ausentes, rollback de alta, enrolamiento de un solo uso,
  revocación y asociación. El flujo del kiosco añade nueva verificación de la
  MAC antes de asignar PC.
- La medición física anterior acreditó un alta `201` menor de dos segundos en
  el entorno de prueba. No acreditó borrado verificable del buffer interno del
  AS608; su firmware/SDK no expone una observación confiable de esa memoria.
  Esta limitación debe permanecer visible en la aceptación HU-07.
