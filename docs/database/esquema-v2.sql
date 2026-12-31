-- LabAssist - linea base PostgreSQL v2
-- Este archivo representa el modelo nuevo. No almacena plantillas biometricas.

CREATE TABLE persona (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  apellido VARCHAR(100) NOT NULL,
  cedula CHAR(10) NOT NULL UNIQUE,
  correo VARCHAR(150) NOT NULL UNIQUE
);

CREATE TABLE cuenta (
  persona_id BIGINT PRIMARY KEY REFERENCES persona(id) ON DELETE CASCADE,
  cuenta VARCHAR(150) NOT NULL UNIQUE,
  clave VARCHAR(255) NOT NULL
);

CREATE TABLE estudiante (
  persona_id BIGINT PRIMARY KEY REFERENCES persona(id) ON DELETE CASCADE,
  carrera_id BIGINT,
  ciclo_id BIGINT
);

CREATE TABLE docente (
  persona_id BIGINT PRIMARY KEY REFERENCES persona(id) ON DELETE CASCADE
);

CREATE TABLE tecnico_docente (
  persona_id BIGINT PRIMARY KEY REFERENCES persona(id) ON DELETE CASCADE
);

CREATE TABLE carrera (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE ciclo (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carrera_id BIGINT NOT NULL REFERENCES carrera(id),
  nombre VARCHAR(20) NOT NULL,
  paralelo VARCHAR(20),
  UNIQUE (carrera_id, nombre, paralelo)
);

ALTER TABLE estudiante
  ADD CONSTRAINT estudiante_carrera_fk FOREIGN KEY (carrera_id) REFERENCES carrera(id),
  ADD CONSTRAINT estudiante_ciclo_fk FOREIGN KEY (ciclo_id) REFERENCES ciclo(id);

CREATE TABLE asignatura (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ciclo_id BIGINT NOT NULL REFERENCES ciclo(id),
  codigo VARCHAR(30),
  nombre VARCHAR(100) NOT NULL,
  UNIQUE (ciclo_id, nombre),
  UNIQUE (ciclo_id, codigo)
);

CREATE TABLE dispositivo (
  id VARCHAR(100) PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  nombre VARCHAR(100) NOT NULL,
  capacidad INTEGER NOT NULL CHECK (capacidad BETWEEN 1 AND 65535),
  habilitado BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE huella (
  estudiante_id BIGINT PRIMARY KEY REFERENCES estudiante(persona_id) ON DELETE CASCADE,
  dispositivo_id VARCHAR(100) NOT NULL REFERENCES dispositivo(id),
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 65535),
  enrolamiento_id VARCHAR(64) NOT NULL UNIQUE CHECK (enrolamiento_id ~ '^[a-f0-9]{64}$'),
  referencia_hmac BYTEA NOT NULL CHECK (octet_length(referencia_hmac) = 32),
  referencia_version INTEGER NOT NULL CHECK (referencia_version > 0),
  asociacion_mac BYTEA NOT NULL CHECK (octet_length(asociacion_mac) = 32),
  asociacion_version INTEGER NOT NULL CHECK (asociacion_version > 0),
  version INTEGER NOT NULL CHECK (version > 0),
  estado VARCHAR(20) NOT NULL CHECK (estado IN ('ACTIVA', 'REVOCADA')),
  fecha_registro TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  UNIQUE (dispositivo_id, slot)
);

CREATE TABLE laboratorio (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  codigo VARCHAR(30) UNIQUE,
  ubicacion VARCHAR(150),
  habilitado BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE computadora (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  laboratorio_id BIGINT NOT NULL REFERENCES laboratorio(id),
  codigo VARCHAR(50) NOT NULL,
  estado_fisico VARCHAR(10) NOT NULL DEFAULT 'NORMAL'
    CHECK (estado_fisico IN ('NORMAL', 'DANADA')),
  fila INTEGER CHECK (fila IS NULL OR fila > 0),
  columna INTEGER CHECK (columna IS NULL OR columna > 0),
  UNIQUE (laboratorio_id, codigo),
  UNIQUE (id, laboratorio_id),
  UNIQUE (laboratorio_id, fila, columna)
);

ALTER TABLE dispositivo
  ADD COLUMN laboratorio_id BIGINT REFERENCES laboratorio(id);

CREATE TABLE periodo_academico (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  CHECK (fecha_inicio <= fecha_fin)
);

CREATE TABLE sesion_practica (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  laboratorio_id BIGINT NOT NULL REFERENCES laboratorio(id),
  asignatura_id BIGINT REFERENCES asignatura(id),
  periodo_id BIGINT REFERENCES periodo_academico(id),
  inicio TIMESTAMPTZ NOT NULL,
  fin TIMESTAMPTZ NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'ABIERTA'
    CHECK (estado IN ('ABIERTA', 'CERRADA', 'CANCELADA')),
  CHECK (inicio < fin),
  UNIQUE (id, laboratorio_id)
);

CREATE TABLE sesion_practica_estudiante (
  sesion_id BIGINT NOT NULL REFERENCES sesion_practica(id) ON DELETE CASCADE,
  estudiante_id BIGINT NOT NULL REFERENCES estudiante(persona_id) ON DELETE CASCADE,
  PRIMARY KEY (sesion_id, estudiante_id)
);

CREATE TABLE reserva (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sesion_id BIGINT NOT NULL,
  estudiante_id BIGINT NOT NULL REFERENCES estudiante(persona_id) ON DELETE CASCADE,
  computadora_id BIGINT NOT NULL,
  laboratorio_id BIGINT NOT NULL,
  asignatura_id BIGINT REFERENCES asignatura(id),
  periodo_id BIGINT REFERENCES periodo_academico(id),
  creada_en TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  vence_en TIMESTAMPTZ NOT NULL,
  expirada_en TIMESTAMPTZ,
  CHECK (creada_en < vence_en),
  FOREIGN KEY (sesion_id, estudiante_id)
    REFERENCES sesion_practica_estudiante(sesion_id, estudiante_id) ON DELETE CASCADE,
  FOREIGN KEY (sesion_id, laboratorio_id)
    REFERENCES sesion_practica(id, laboratorio_id),
  FOREIGN KEY (computadora_id, laboratorio_id)
    REFERENCES computadora(id, laboratorio_id)
);

CREATE UNIQUE INDEX reserva_pc_vigente
  ON reserva (computadora_id) WHERE expirada_en IS NULL;
CREATE UNIQUE INDEX reserva_estudiante_vigente
  ON reserva (estudiante_id) WHERE expirada_en IS NULL;

CREATE TABLE registro_asistencia (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reserva_id BIGINT NOT NULL UNIQUE REFERENCES reserva(id) ON DELETE CASCADE,
  estudiante_id BIGINT NOT NULL REFERENCES estudiante(persona_id),
  fecha_entrada TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  fecha_salida TIMESTAMPTZ
);

CREATE TABLE biometria_captura (
  id VARCHAR(64) PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  dispositivo_id VARCHAR(100) NOT NULL REFERENCES dispositivo(id),
  creada_por BIGINT NOT NULL REFERENCES persona(id),
  estudiante_id BIGINT REFERENCES estudiante(persona_id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 65535),
  creada_en TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  expira_en TIMESTAMPTZ NOT NULL,
  completada_en TIMESTAMPTZ,
  estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
    CHECK (estado IN ('PENDIENTE', 'COMPLETADA', 'USADA', 'EXPIRADA', 'ERROR')),
  error_mensaje TEXT,
  referencia_hmac BYTEA,
  referencia_version INTEGER,
  captura_mac BYTEA,
  captura_mac_version INTEGER
);

CREATE TABLE biometria_modo (
  id CHAR(64) PRIMARY KEY,
  dispositivo_id VARCHAR(100) NOT NULL REFERENCES dispositivo(id),
  sesion_id BIGINT NOT NULL REFERENCES sesion_practica(id),
  vence_en TIMESTAMPTZ NOT NULL
);

CREATE TABLE biometria_identificacion (
  dispositivo_id VARCHAR(100) NOT NULL REFERENCES dispositivo(id),
  evento_id VARCHAR(64) NOT NULL,
  modo_id CHAR(64) NOT NULL REFERENCES biometria_modo(id),
  slot INTEGER NOT NULL,
  respuesta JSONB NOT NULL,
  PRIMARY KEY (dispositivo_id, evento_id)
);

CREATE TABLE recuperacion_contrasena (
  persona_id BIGINT PRIMARY KEY REFERENCES persona(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  fecha_expiracion TIMESTAMPTZ NOT NULL
);

CREATE TABLE reporte_emision (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tecnico_id BIGINT NOT NULL REFERENCES tecnico_docente(persona_id),
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('ASISTENCIA', 'UTILIZACION')),
  formato VARCHAR(10) NOT NULL CHECK (formato IN ('PDF', 'EXCEL')),
  emitido_en TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  filtros JSONB,
  resumen JSONB,
  archivo BYTEA
);
