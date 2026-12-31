# LabAssist

Sistema para el registro de asistencia y la gestión del uso de los laboratorios de computación de la Carrera de Computación de la UNL.

Este avance corresponde a **MMR-01: Autenticación y Control de Acceso** (módulo de usuarios): registro de estudiantes, inicio de sesión con JWT, perfil propio, cambio de contraseña y CRUD de usuarios por el Técnico Docente.

## Tecnologías

| Área | Tecnología |
| --- | --- |
| Frontend | React, Vite, React Router |
| Backend | Node.js, Express |
| Base de datos | PostgreSQL con `pg` (sin ORM) |
| Autenticación | JWT (`jsonwebtoken`) y `bcrypt` |
| Validación | Zod |
| Pruebas | Jest y Supertest |
| Mensajería biométrica | MQTT con Mosquitto |
| Contenedores | Docker y Docker Compose |

## Estructura

```text
LabAssist/
├── apps/
│   ├── auth/           # Servicio de autenticación, con su propia base
│   ├── backend/        # API REST (Express)
│   └── frontend/       # Cliente web (React + Vite)
├── docs/
│   ├── api/openapi.yaml        # Contrato OpenAPI 3
│   ├── database/esquema.md     # Esquema de PostgreSQL
│   └── diagrama-dominio.png    # Diagrama de dominio (UML)
├── pruebas-e2e/        # Flujo completo con lector simulado
├── .env.example        # Variables para Docker Compose
└── docker-compose.yml
```

Cada aplicación tiene su propio `package.json` y se instala y ejecuta por separado. El login puede desplegarse en otro proveedor: consulta [`docs/microservicio-auth.md`](docs/microservicio-auth.md), que también explica cómo migrar una instalación existente.

## Requisitos

- **Con Docker:** Docker y Docker Compose v2.
- **Sin Docker:** Node.js 22 o superior (los scripts usan `--env-file-if-exists`) y PostgreSQL 16.

Clona el repositorio:

```bash
git clone https://github.com/Michu117/LabAssist.git
cd LabAssist
```

## Ejecución con Docker

1. Copia la configuración local:

   ```bash
   cp .env.example .env
   node apps/auth/src/generar-claves.js >> .env   # solo la primera vez
   ```

2. Construye y levanta las bases de datos, el broker MQTT, la autenticación, el backend y el frontend:

   ```bash
   docker compose up -d --wait db
   docker compose run --rm --no-deps --build backend npm run migrate
   docker compose up --build -d
   ```

   Las migraciones se aplican de forma explícita al preparar o actualizar el esquema.
   Si el historial ya está al día, puedes iniciar los servicios directamente.

   Para habilitar biometría, configura `BIOMETRIA_CLAVES_JSON` con la clave MQTT
   de cada lector y las claves separadas `BIOMETRIA_HMAC_PLANTILLA` y
   `BIOMETRIA_HMAC_ASOCIACION` (64 dígitos hexadecimales cada una) en el `.env`
   local de la raíz o en el entorno de Compose. Aprovisiona el lector según el
   [contrato MQTT](docs/api/contrato-mqtt-biometria.md).

3. Crea el primer Técnico Docente (solo la primera vez; si ya existe, no se duplica):

   ```bash
   docker compose exec backend npm run seed:tecnico
   ```

4. Abre la aplicación:

   | Servicio | URL |
   | --- | --- |
   | Frontend | <http://localhost:5173> |
   | API | <http://localhost:3000/api/v1> |
   | Autenticación | <http://localhost:3001/api/v1> |
   | Estado de la API | <http://localhost:3000/api/v1/salud> |
   | PostgreSQL | `127.0.0.1:5432` |

Comandos útiles:

```bash
docker compose logs -f backend   # consulta los registros del backend
docker compose ps                # estado de los servicios
docker compose down              # detiene el sistema y conserva los datos
```

> `docker compose down -v` borra también el volumen de la base de datos. Úsalo solo si quieres empezar desde cero.

`VITE_API_URL` y `VITE_AUTH_URL` se incluyen en el frontend al compilar. Si las cambias en `.env`, reconstruye la imagen con `docker compose up --build -d frontend`.

Si el puerto `5432` ya está ocupado por un PostgreSQL local, detén ese servicio o cambia el puerto publicado de `db` en `docker-compose.yml` (por ejemplo, `127.0.0.1:5434:5432`).

## Ejecución sin Docker

### 1. Base de datos

Con PostgreSQL en ejecución, crea las bases de datos:

```bash
createdb -U postgres labassist
createdb -U postgres labassist_auth
```

### 2. Autenticación

```bash
cd apps/auth
npm install
npm run generar:claves   # copia los valores a los .env de auth y backend
cp .env.example .env     # completa JWT_PRIVATE_KEY y AUTH_INTERNAL_KEY
npm run migrate
npm run dev              # inicia el servicio en http://localhost:3001
```

### 3. Backend

En otra terminal, con la autenticación en marcha:

```bash
cd apps/backend
cp .env.example .env     # completa JWT_PUBLIC_KEY y AUTH_INTERNAL_KEY
npm install
npm run migrate          # crea las tablas
npm run seed:tecnico     # crea el primer Técnico Docente
npm run dev              # inicia la API en http://localhost:3000
```

### 4. Frontend

En otra terminal:

```bash
cd apps/frontend
cp .env.example .env     # VITE_API_URL apunta a la API
npm install
npm run dev              # inicia la aplicación en http://localhost:5173
```

Para generar la versión de producción: `npm run build` (salida en `dist/`) y `npm run preview` para revisarla.

## Variables de entorno

### Backend (`apps/backend/.env`)

| Variable | Descripción | Ejemplo |
| --- | --- | --- |
| `PORT` | Puerto de la API | `3000` |
| `DATABASE_URL` | Conexión a PostgreSQL | `postgresql://postgres:postgres@localhost:5432/labassist` |
| `JWT_PUBLIC_KEY` | Clave pública para verificar los tokens | `npm run generar:claves` en `apps/auth` |
| `AUTH_URL` | URL del servicio de autenticación | `http://localhost:3001` |
| `AUTH_INTERNAL_KEY` | Clave de la API interna, igual en auth | `npm run generar:claves` en `apps/auth` |
| `AUTH_TIMEOUT_MS` | Espera máxima a auth (opcional) | `10000` |
| `FRONTEND_URL` | Origen permitido por CORS | `http://localhost:5173` |
| `SEED_TECNICO_*` | Datos del primer Técnico Docente (`NOMBRE`, `APELLIDO`, `CEDULA`, `CORREO`, `CLAVE`) | Ver `.env.example` |
| `TEST_DATABASE_URL` | Base de datos de pruebas (solo para `npm test`) | `postgresql://postgres:postgres@localhost:5432/labassist_test` |

### Autenticación (`apps/auth/.env`)

| Variable | Descripción | Ejemplo |
| --- | --- | --- |
| `PORT` | Puerto del servicio | `3001` |
| `DATABASE_URL` | Base propia de cuentas | `postgresql://postgres:postgres@localhost:5432/labassist_auth` |
| `JWT_PRIVATE_KEY` | Clave privada para firmar los tokens | `npm run generar:claves` |
| `AUTH_INTERNAL_KEY` | Clave de la API interna, igual en el backend | `npm run generar:claves` |
| `JWT_EXPIRES_IN` | Vigencia del token | `1h` |
| `FRONTEND_URL` | Origen permitido por CORS y base de los enlaces de recuperación | `http://localhost:5173` |
| `TRUST_PROXY` | Proxies delante del servicio | `0` |
| `GMAIL_*` | Credenciales de Gmail API para recuperar contraseñas | Ver `.env.example` |

### Frontend (`apps/frontend/.env`)

| Variable | Descripción | Ejemplo |
| --- | --- | --- |
| `VITE_API_URL` | URL base de la API | `http://localhost:3000/api/v1` |
| `VITE_AUTH_URL` | URL base de la autenticación | `http://localhost:3001/api/v1` |

### Docker Compose (`.env` en la raíz)

Incluye `POSTGRES_DB`, `POSTGRES_USER` y `POSTGRES_PASSWORD` para el contenedor de la base de datos, `AUTH_POSTGRES_PASSWORD` para la base de autenticación, las claves generadas y las variables de los demás servicios. Cada `DATABASE_URL` se arma automáticamente.

> Los valores de los archivos `.env.example` son genéricos y solo sirven para desarrollo local. Cámbialos antes de cualquier despliegue. Los archivos `.env` no se suben al repositorio.

## Primer acceso

Inicia sesión en <http://localhost:5173/login> con el Técnico Docente creado por la semilla. Con los valores de ejemplo:

- **Correo:** `tecnico@unl.edu.ec`
- **Contraseña:** `Tecnico123`

Un Técnico Docente registra a los estudiantes con su huella en `/registro`; ellos no inician sesión con contraseña. Solo un Técnico Docente puede crear otros Técnicos Docentes desde `/usuarios/nuevo`.

| Ruta | Pantalla | Acceso |
| --- | --- | --- |
| `/login` | Inicio de sesión | Público |
| `/registro` | Registro de estudiante con huella | Técnico Docente |
| `/perfil` | Perfil y edición | Autenticado |
| `/perfil/contrasena` | Cambio de contraseña | Autenticado |
| `/usuarios` | Listado, búsqueda y eliminación | Técnico Docente |
| `/usuarios/nuevo` | Creación de Técnico Docente | Técnico Docente |
| `/usuarios/:id` | Detalle y edición | Técnico Docente |

## API

Prefijo: `/api/v1`. El contrato completo está en [`docs/api/openapi.yaml`](docs/api/openapi.yaml) y el de autenticación en [`docs/api/openapi-auth.yaml`](docs/api/openapi-auth.yaml).

Servicio de autenticación (puerto 3001):

| Método | Endpoint | Función | Acceso |
| --- | --- | --- | --- |
| POST | `/auth/login` | Iniciar sesión | Público |
| PATCH | `/auth/contrasena` | Cambiar contraseña | Autenticado |
| POST | `/auth/forgot-password` | Solicitar enlace de recuperación | Público |
| POST | `/auth/reset-password` | Restablecer contraseña con el enlace | Público |

Backend (puerto 3000):

| Método | Endpoint | Función | Acceso |
| --- | --- | --- | --- |
| GET | `/salud` | Estado de la API | Público |
| POST | `/auth/registro` | Registrar estudiante con huella | Técnico Docente |
| GET | `/usuarios/me/sesion` | Identidad del usuario del token | Autenticado |
| GET | `/usuarios/me` | Consultar perfil propio | Autenticado |
| PATCH | `/usuarios/me` | Editar perfil propio | Autenticado |
| GET | `/usuarios` | Listar usuarios | Técnico Docente |
| POST | `/usuarios` | Crear Técnico Docente | Técnico Docente |
| GET | `/usuarios/:id` | Consultar usuario | Técnico Docente |
| PATCH | `/usuarios/:id` | Editar usuario | Técnico Docente |
| DELETE | `/usuarios/:id` | Eliminar usuario | Técnico Docente |
| POST | `/biometria/capturas` | Activar captura de huella | Técnico Docente |
| GET | `/biometria/capturas/:id` | Consultar estado de captura | Técnico Docente |
| POST | `/biometria/identificacion` | Activar el modo de identificación del lector | Técnico Docente |
| GET | `/biometria/identificacion/:modoId` | Consultar una identidad pendiente para el kiosco | Técnico Docente |
| POST | `/biometria/asignaciones` | Confirmar asistencia y asignar PC seleccionada en el kiosco | Técnico Docente |
| POST | `/biometria/huellas/:usuarioId/enrolar` | Iniciar reenrolamiento de un estudiante | Técnico Docente |
| POST | `/biometria/huellas/:usuarioId/confirmar` | Confirmar el reenrolamiento | Técnico Docente |
| POST | `/biometria/huellas/:usuarioId/revocar` | Revocar la referencia biométrica | Técnico Docente |
| GET | `/reportes/opciones` | Opciones de filtros y limitaciones de reportes | Técnico Docente |
| GET | `/reportes/periodos` | Listar períodos académicos | Técnico Docente |
| POST | `/reportes/periodos` | Registrar período académico | Técnico Docente |
| PATCH | `/reportes/periodos/:id` | Actualizar período académico | Técnico Docente |
| POST | `/reportes/asignaturas` | Crear asignatura y reutilizar/crear carrera y ciclo | Técnico Docente |
| GET | `/reportes/asistencia` | Consultar reporte de asistencia | Técnico Docente |
| GET | `/reportes/utilizacion` | Consultar reporte de utilización | Técnico Docente |
| GET | `/reportes/consultas/:consultaId/pdf` | Descargar PDF de una consulta | Técnico Docente |

La asistencia biométrica se completa en el flujo `/kiosco`: un Técnico Docente
selecciona un laboratorio activo, el AS608 identifica un estudiante con
referencia protegida válida y el kiosco permite asignar una computadora
disponible. La reserva y confirmación de asistencia se guardan transaccionalmente
antes de responder al lector.

El módulo de reportes se documenta en
[`docs/requerimientos/HU-06-reportes.md`](docs/requerimientos/HU-06-reportes.md).
El PDF se genera en el backend desde la instantánea de la consulta, no desde el
navegador.

El flujo MMR-02 requiere que un Técnico Docente active primero una captura en
`POST /biometria/capturas`. El backend publica una orden por MQTT; la ESP32/AS608
realiza la doble captura, genera el modelo en el sensor y publica el resultado con
la plantilla final solo de forma transitoria. El backend calcula la referencia
HMAC y la MAC de asociación, descarta la plantilla y guarda únicamente metadatos.
El formulario espera el estado de la captura y luego usa su identificador interno
para crear al estudiante y generar una contraseña temporal.

La plantilla recuperable permanece solo en la memoria del AS608; la base no
almacena imágenes, minucias ni Base64. Para reenrolar o revocar una referencia
existen `POST /biometria/huellas/:usuarioId/enrolar`,
`.../confirmar` y `.../revocar`. Si se pierde la memoria del sensor, el hash no
sirve como respaldo: se requiere un nuevo enrolamiento de dos capturas.

### Comunicación con la ESP32

El [contrato MQTT de biometría](docs/api/contrato-mqtt-biometria.md) documenta
el enrolamiento por slot, la asistencia, la configuración de lectores y la
autenticación de mensajes. El sketch incluido implementa ese contrato.
Antes de cargarlo en el ESP32, configura `labassist_secrets.h` localmente
según las instrucciones de la cabecera del sketch.

La ESP32 debe conectarse al mismo WiFi que el equipo donde se ejecuta Docker y
al broker MQTT publicado en el puerto `1883`. El sketch se encuentra en
`hardware/esp32_as608/esp32_as608.ino`. Configura allí la IP del equipo en
`MQTT_HOST`; no uses `localhost`, porque desde la ESP32 significa la propia
placa.

El AS608 se conecta por UART: `TX` del sensor a GPIO27 de la ESP32, `RX` del
sensor a GPIO26 y ambos dispositivos con `GND` común. Verifica el voltaje de
alimentación del modelo antes de conectarlo.

El broker incluido está configurado sin autenticación únicamente para desarrollo
local. Antes de usarlo fuera de una red controlada, configura usuarios, ACL y
TLS para MQTT.

Las rutas protegidas exigen el encabezado `Authorization: Bearer <token>`.

## Pruebas

Las pruebas de `apps/backend` y `apps/auth` usan una base de datos separada, definida en `TEST_DATABASE_URL`. Su nombre debe contener `test`; si la variable no está definida, las pruebas de base de datos se omiten.

**Con PostgreSQL local:**

```bash
createdb -U postgres labassist_test
cd apps/backend
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/labassist_test npm test
```

**Con la base de datos de Docker Compose** (la imagen del backend no incluye dependencias de desarrollo, por lo que las pruebas se ejecutan fuera del contenedor):

```bash
docker compose exec db createdb -U postgres labassist_test   # solo la primera vez
cd apps/backend
npm install
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/labassist_test npm test
```

**De extremo a extremo:** [`pruebas-e2e`](pruebas-e2e/README.md) recorre todo el sistema con el lector de huellas y el correo simulados.

## Flujo de trabajo

El proyecto sigue GitFlow: `main` (versiones estables), `develop` (integración), `feature/*`, `release/*` y `hotfix/*`. Los cambios se integran a `develop` mediante Pull Request.
