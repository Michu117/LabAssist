-- usuario_id lo asigna el backend de LabAssist. No hay clave foránea porque los
-- perfiles viven en otra base de datos.
CREATE TABLE cuenta (
  usuario_id              BIGINT PRIMARY KEY CHECK (usuario_id > 0),
  correo                  VARCHAR(150) NOT NULL UNIQUE,
  clave                   VARCHAR(60)  NOT NULL,
  tipo                    VARCHAR(20)  NOT NULL CHECK (tipo IN ('ESTUDIANTE', 'TECNICO_DOCENTE')),
  debe_cambiar_contrasena BOOLEAN      NOT NULL DEFAULT FALSE,
  creada_en               TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE recuperacion_contrasena (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id        BIGINT      NOT NULL REFERENCES cuenta(usuario_id) ON DELETE CASCADE,
  token_hash        CHAR(64)    NOT NULL UNIQUE,
  fecha_expiracion  TIMESTAMPTZ NOT NULL,
  fecha_utilizacion TIMESTAMPTZ,
  fecha_creacion    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_recuperacion_usuario ON recuperacion_contrasena (usuario_id);
