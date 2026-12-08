CREATE TABLE periodo_academico (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT periodo_academico_fechas_ck CHECK (fecha_inicio <= fecha_fin)
);

CREATE TABLE reporte_emision (
  id UUID PRIMARY KEY,
  consulta_id UUID NOT NULL,
  tecnico_id BIGINT NOT NULL REFERENCES tecnico_docente(usuario_id),
  tipo VARCHAR(20) NOT NULL,
  formato VARCHAR(10) NOT NULL DEFAULT 'PDF',
  emitido_en TIMESTAMPTZ NOT NULL,
  filtros JSONB NOT NULL,
  resumen JSONB NOT NULL,
  archivo VARCHAR(200) NOT NULL,
  CONSTRAINT reporte_emision_tipo_ck CHECK (tipo IN ('ASISTENCIA', 'UTILIZACION')),
  CONSTRAINT reporte_emision_formato_ck CHECK (formato IN ('PDF', 'EXCEL'))
);

CREATE INDEX reporte_emision_tecnico_fecha
  ON reporte_emision (tecnico_id, emitido_en DESC);
CREATE INDEX reporte_emision_consulta
  ON reporte_emision (consulta_id);

CREATE INDEX reserva_asistencia_confirmada
  ON reserva (asistencia_confirmada_en) WHERE asistencia_confirmada_en IS NOT NULL;
CREATE INDEX reserva_ocupacion_finalizada
  ON reserva (ocupacion_finalizada_en) WHERE ocupacion_finalizada_en IS NOT NULL;
CREATE INDEX reserva_sesion_reporte
  ON reserva (sesion_id, estudiante_id, computadora_id);
CREATE INDEX sesion_practica_inicio_reporte
  ON sesion_practica (inicio);
CREATE INDEX estudiante_carrera_ciclo
  ON estudiante (carrera, ciclo);
