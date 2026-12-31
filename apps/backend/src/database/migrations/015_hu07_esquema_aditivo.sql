-- HU-07: almacenamiento biométrico protegido y aditivo sobre el esquema 001–013.
-- No modifica ni elimina columnas, restricciones o filas históricas.
CREATE TABLE biometria_captura_protegida (
  id VARCHAR(64) PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  dispositivo_id VARCHAR(100) NOT NULL REFERENCES biometria_lector(id),
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 65535),
  creada_por BIGINT NOT NULL REFERENCES usuario(id),
  estudiante_id BIGINT REFERENCES estudiante(usuario_id) ON DELETE CASCADE,
  creada_en TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  expira_en TIMESTAMPTZ NOT NULL DEFAULT (statement_timestamp() + INTERVAL '10 minutes'),
  completada_en TIMESTAMPTZ,
  estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
    CHECK (estado IN ('PENDIENTE', 'COMPLETADA', 'USADA', 'EXPIRADA', 'ERROR')),
  error_mensaje TEXT,
  referencia_hmac BYTEA,
  referencia_version INTEGER,
  captura_mac BYTEA,
  captura_mac_version INTEGER,
  CHECK (expira_en > creada_en),
  CHECK (completada_en IS NULL OR completada_en >= creada_en),
  CHECK (
    (estado = 'COMPLETADA' AND completada_en IS NOT NULL
      AND referencia_hmac IS NOT NULL AND octet_length(referencia_hmac) = 32
      AND referencia_version IS NOT NULL AND referencia_version > 0
      AND captura_mac IS NOT NULL AND octet_length(captura_mac) = 32
      AND captura_mac_version IS NOT NULL AND captura_mac_version > 0)
    OR (estado <> 'COMPLETADA' AND referencia_hmac IS NULL AND referencia_version IS NULL
      AND captura_mac IS NULL AND captura_mac_version IS NULL)
  )
);

CREATE UNIQUE INDEX biometria_captura_protegida_pendiente_lector
  ON biometria_captura_protegida (dispositivo_id) WHERE estado = 'PENDIENTE';
CREATE UNIQUE INDEX biometria_captura_protegida_slot
  ON biometria_captura_protegida (dispositivo_id, slot)
  WHERE estado IN ('PENDIENTE', 'COMPLETADA');

CREATE TABLE huella_estudiante_protegida (
  usuario_id BIGINT PRIMARY KEY REFERENCES estudiante(usuario_id) ON DELETE CASCADE,
  dispositivo_id VARCHAR(100) NOT NULL REFERENCES biometria_lector(id),
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 65535),
  enrolamiento_id VARCHAR(64) NOT NULL UNIQUE CHECK (enrolamiento_id ~ '^[a-f0-9]{64}$'),
  referencia_hmac BYTEA NOT NULL CHECK (octet_length(referencia_hmac) = 32),
  referencia_version INTEGER NOT NULL CHECK (referencia_version > 0),
  asociacion_mac BYTEA NOT NULL CHECK (octet_length(asociacion_mac) = 32),
  asociacion_version INTEGER NOT NULL CHECK (asociacion_version > 0),
  version INTEGER NOT NULL CHECK (version > 0),
  estado VARCHAR(20) NOT NULL CHECK (estado IN ('ACTIVA', 'REVOCADA')),
  registrada_en TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE UNIQUE INDEX huella_estudiante_protegida_slot_activo
  ON huella_estudiante_protegida (dispositivo_id, slot) WHERE estado = 'ACTIVA';
