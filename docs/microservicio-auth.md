# Servicio de autenticación (`apps/auth`)

El inicio de sesión es un servicio independiente, con su propio código, base de datos e imagen. Puede desplegarse en un proveedor distinto al del resto de LabAssist.

```text
              ┌─► auth (proveedor A) ──► BD auth
Frontend ─────┤      ▲ API interna: crear, cambiar correo y eliminar cuentas
              └─► backend (proveedor B) ──► BD LabAssist + MQTT
```

## Responsabilidades

| | `apps/auth` | `apps/backend` |
| --- | --- | --- |
| Datos | `cuenta`, `recuperacion_contrasena` | `usuario`, `estudiante`, `tecnico_docente`, huellas, reservas, reportes |
| Funciones | Login, cambio y recuperación de contraseña, correo de Gmail | Perfiles, registro con huella y todo lo demás |
| Claves | Privada (`JWT_PRIVATE_KEY`) | Pública (`JWT_PUBLIC_KEY`) |

El registro (`POST /auth/registro`) sigue en el backend porque consume la captura de huella en la misma transacción.

## Cómo funciona

- **Token:** auth firma un JWT RS256 con `sub`, `debe_cambiar_contrasena`, emisor, audiencia y vencimiento. El backend lo verifica con la clave pública, sin llamar a auth.
- **Usuario eliminado:** el backend consulta en su base que el usuario exista en cada petición, así que pierde el acceso de inmediato.
- **Inicio de sesión:** el frontend pide el token a auth y luego `GET /usuarios/me/sesion` al backend, que aporta nombre y apellido.
- **Cambio de contraseña:** `PATCH /auth/contrasena` devuelve un token nuevo, que reemplaza al anterior.
- **Altas, cambios de correo y bajas:** el backend abre su transacción, llama a la API interna de auth y solo entonces confirma. Si auth falla, responde 503 `AUTH_NO_DISPONIBLE` y no cambia nada.
- **Límite de intentos:** 10 fallos cada 15 minutos por IP y correo. El contador está en memoria: con varias instancias, cada una lleva el suyo.

Si auth se cae, las sesiones abiertas siguen hasta que vence el token (1 h por defecto). No se puede iniciar sesión, cambiar contraseñas ni crear o eliminar usuarios.

## Claves

```bash
node apps/auth/src/generar-claves.js
```

| Variable | auth | backend |
| --- | --- | --- |
| `JWT_PRIVATE_KEY` | Sí | **No** |
| `JWT_PUBLIC_KEY` | No | Sí |
| `AUTH_INTERNAL_KEY` | Sí | Sí, la misma |

Guárdalas como secretos de cada proveedor. Al cambiar el par de claves, todos deben volver a iniciar sesión.

## Despliegue en proveedores distintos

1. Crea una base PostgreSQL para auth y despliega `apps/auth/Dockerfile` con `DATABASE_URL`, `JWT_PRIVATE_KEY`, `AUTH_INTERNAL_KEY`, `FRONTEND_URL` y las variables `GMAIL_*`.
2. Define `TRUST_PROXY` con el número de proxies delante del servicio (normalmente `1`). Con `0`, todos los usuarios parecerían venir de la misma IP; con un valor mayor al real, la IP se podría falsificar.
3. Ejecuta `npm run migrate` en auth antes de iniciar la versión nueva.
4. Configura en el backend `AUTH_URL` (la URL HTTPS de auth, sin `/api/v1`), `JWT_PUBLIC_KEY` y `AUTH_INTERNAL_KEY`. Si auth se suspende por inactividad, aumenta `AUTH_TIMEOUT_MS` (10000 por defecto).
5. Compila el frontend con `VITE_API_URL` y `VITE_AUTH_URL`.

Usa siempre HTTPS: por la API interna viajan contraseñas iniciales. Si el proveedor lo permite, limita `/interno` a la IP del backend.

El backend debe estar siempre encendido por MQTT y WebSocket. El broker incluido no tiene autenticación ni TLS: hay que configurarlos, junto con el ESP32, antes de exponerlo a Internet.

## Migrar una instalación existente

Haz antes una copia de seguridad y detén el backend anterior para que no cambien las cuentas durante la copia.

1. Añade a tu `.env` las variables nuevas de `.env.example` y las claves generadas.
2. Importa las cuentas. Conserva los ID y las contraseñas, solo lee del origen y se puede repetir:

   ```bash
   docker compose stop backend
   docker compose up --build -d --wait db auth
   docker compose exec \
     -e ORIGEN_DATABASE_URL=postgresql://USUARIO:CLAVE@db:5432/labassist \
     auth npm run importar:cuentas
   ```

3. Inicia el resto (aplica la migración `016`) y comprueba que no haya diferencias:

   ```bash
   docker compose up --build -d
   docker compose exec backend npm run reconciliar:cuentas
   ```

Todos deberán iniciar sesión de nuevo. Los enlaces de recuperación pendientes dejan de valer.

Las tablas `cuenta` y `recuperacion_contrasena` del backend quedan sin uso y no se borran solas. Contienen hashes de contraseñas: cuando confirmes que todo funciona, elimínalas con `DROP TABLE recuperacion_contrasena, cuenta;`. Hasta entonces permiten volver a la versión anterior, aunque sin los cambios posteriores.

## Reconciliación

Si la conexión se corta justo al confirmar un cambio, las bases podrían diferir. `npm run reconciliar:cuentas` en el backend informa las diferencias; con `-- --aplicar` elimina las cuentas sin usuario (de más de 10 minutos) y corrige los correos. Los usuarios sin cuenta requieren revisión manual.

## Pruebas

- **Unitarias y de integración:** `npm test` en `apps/auth` y `apps/backend`, con `TEST_DATABASE_URL`.
- **De extremo a extremo:** ver [`pruebas-e2e`](../pruebas-e2e/README.md).
