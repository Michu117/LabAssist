ALTER TABLE ciclo ADD COLUMN paralelo VARCHAR(20);

ALTER TABLE ciclo DROP CONSTRAINT IF EXISTS ciclo_carrera_id_nombre_key;
ALTER TABLE ciclo
  ADD CONSTRAINT ciclo_carrera_nombre_paralelo_uk
  UNIQUE NULLS NOT DISTINCT (carrera_id, nombre, paralelo);

ALTER TABLE asignatura DROP CONSTRAINT IF EXISTS asignatura_ciclo_id_nombre_key;
CREATE UNIQUE INDEX asignatura_codigo_uk
  ON asignatura (codigo) WHERE codigo IS NOT NULL;

CREATE INDEX ciclo_por_paralelo
  ON ciclo (paralelo, carrera_id, nombre);
