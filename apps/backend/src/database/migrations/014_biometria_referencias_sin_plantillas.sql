-- Elimina la persistencia recuperable de plantillas y deja solo metadatos,
-- referencia HMAC de la plantilla y MAC de asociación.

ALTER TABLE biometria_captura
  DROP CONSTRAINT IF EXISTS biometria_captura_plantilla_ck;

ALTER TABLE biometria_captura
  ADD COLUMN referencia_hmac CHAR(64),
  ADD COLUMN referencia_version INTEGER,
  ADD COLUMN estudiante_id BIGINT REFERENCES usuario(id);

UPDATE biometria_captura
   SET estado = 'ERROR',
       error_mensaje = 'REFERENCIA_LEGADA_NO_MIGRABLE'
 WHERE estado = 'COMPLETADA';

ALTER TABLE biometria_captura
  DROP COLUMN IF EXISTS plantilla;

ALTER TABLE biometria_captura
  ADD CONSTRAINT biometria_captura_referencia_ck
    CHECK (estado <> 'COMPLETADA'
      OR (referencia_hmac IS NOT NULL AND referencia_version IS NOT NULL));

DROP INDEX IF EXISTS biometria_captura_lector_slot;

CREATE UNIQUE INDEX biometria_captura_lector_slot
  ON biometria_captura (dispositivo_id, slot)
  WHERE slot IS NOT NULL AND estado = 'PENDIENTE';

ALTER TABLE huella_estudiante
  ADD COLUMN enrolamiento_id VARCHAR(64),
  ADD COLUMN referencia_hmac CHAR(64),
  ADD COLUMN referencia_version INTEGER,
  ADD COLUMN asociacion_mac CHAR(64),
  ADD COLUMN asociacion_version INTEGER,
  ADD COLUMN version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE';

ALTER TABLE huella_estudiante
  DROP COLUMN IF EXISTS plantilla;

ALTER TABLE huella_estudiante
  ADD CONSTRAINT huella_estudiante_estado_ck
    CHECK (estado IN ('PENDIENTE', 'ACTIVA', 'REVOCADA'));

ALTER TABLE huella_estudiante
  ADD CONSTRAINT huella_estudiante_referencia_ck
    CHECK (estado = 'PENDIENTE'
      OR (enrolamiento_id IS NOT NULL
        AND referencia_hmac IS NOT NULL
        AND referencia_version IS NOT NULL
        AND asociacion_mac IS NOT NULL
        AND asociacion_version IS NOT NULL));

DROP INDEX IF EXISTS huella_estudiante_lector_slot;

CREATE UNIQUE INDEX huella_estudiante_lector_slot_activa
  ON huella_estudiante (dispositivo_id, slot)
  WHERE slot IS NOT NULL AND estado = 'ACTIVA';

CREATE INDEX huella_estudiante_estado
  ON huella_estudiante (estado);
