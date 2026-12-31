# Esquema de base de datos

La linea base vigente es [`esquema-v2.sql`](./esquema-v2.sql). El migrador del
backend aplica esa linea base una sola vez mediante
`apps/backend/src/database/migrations/000_esquema_v2.sql`.

## Identidad y acceso

- `persona` contiene los datos comunes y es la identidad referenciada por
  `persona_id`.
- `estudiante` no tiene cuenta de contraseña. El estudiante se registra y se
  identifica exclusivamente mediante `huella` en el kiosco.
- `docente` y `tecnico_docente` son perfiles separados. Ambos pueden tener una
  fila en `cuenta` y autenticarse con contraseña.
- No existe `cuenta.debe_cambiar_contrasena` ni lógica de cambio obligatorio.
- La autorización administrativa sigue reservada a `TECNICO_DOCENTE`; el perfil
  `DOCENTE` no recibe permisos de administración, laboratorio o reportes.

## Biometria

`dispositivo` reemplaza a `biometria_lector` y `huella` reemplaza las tablas
`huella_estudiante*`. Las tablas técnicas `biometria_captura`, `biometria_modo`
e `biometria_identificacion` conservan únicamente referencias HMAC, MAC,
metadatos y eventos; nunca almacenan plantillas biométricas crudas.

## Dominio operativo

El resto del esquema v2 contiene catálogos académicos, laboratorios,
computadoras, sesiones, reservas, `registro_asistencia`, recuperación de
contraseña y emisiones de reportes. El detalle de columnas, claves y CHECK está
en el SQL de la linea base; no se deben ejecutar las migraciones históricas
junto con ella en una base nueva.
