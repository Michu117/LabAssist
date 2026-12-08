CREATE TABLE carrera (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE ciclo (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carrera_id BIGINT NOT NULL REFERENCES carrera(id),
  nombre VARCHAR(20) NOT NULL,
  UNIQUE (carrera_id, nombre)
);

CREATE TABLE asignatura (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ciclo_id BIGINT NOT NULL REFERENCES ciclo(id),
  codigo VARCHAR(30),
  nombre VARCHAR(100) NOT NULL,
  UNIQUE (ciclo_id, nombre)
);

ALTER TABLE estudiante ADD COLUMN ciclo_id BIGINT REFERENCES ciclo(id);

INSERT INTO carrera (nombre)
SELECT DISTINCT btrim(carrera)
  FROM estudiante
 WHERE carrera IS NOT NULL AND btrim(carrera) <> ''
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO ciclo (carrera_id, nombre)
SELECT DISTINCT c.id, btrim(e.ciclo)
  FROM estudiante e
  JOIN carrera c ON c.nombre = btrim(e.carrera)
 WHERE e.ciclo IS NOT NULL AND btrim(e.ciclo) <> ''
ON CONFLICT (carrera_id, nombre) DO NOTHING;

UPDATE estudiante e
   SET ciclo_id = ci.id
  FROM ciclo ci
  JOIN carrera c ON c.id = ci.carrera_id
 WHERE ci.nombre = btrim(e.ciclo)
   AND c.nombre = btrim(e.carrera)
   AND e.ciclo_id IS NULL;

ALTER TABLE sesion_practica
  ADD COLUMN asignatura_id BIGINT REFERENCES asignatura(id),
  ADD COLUMN periodo_id BIGINT REFERENCES periodo_academico(id);

ALTER TABLE reserva
  ADD COLUMN asignatura_id BIGINT REFERENCES asignatura(id),
  ADD COLUMN periodo_id BIGINT REFERENCES periodo_academico(id);

UPDATE reserva r
   SET asignatura_id = s.asignatura_id,
       periodo_id = s.periodo_id
  FROM sesion_practica s
 WHERE r.sesion_id = s.id
   AND (s.asignatura_id IS NOT NULL OR s.periodo_id IS NOT NULL);

CREATE INDEX ciclo_carrera ON ciclo (carrera_id, nombre);
CREATE INDEX asignatura_ciclo ON asignatura (ciclo_id, nombre);
CREATE INDEX estudiante_ciclo ON estudiante (ciclo_id);
CREATE INDEX sesion_practica_asignatura ON sesion_practica (asignatura_id);
CREATE INDEX sesion_practica_periodo ON sesion_practica (periodo_id);
CREATE INDEX reserva_asignatura ON reserva (asignatura_id);
CREATE INDEX reserva_periodo ON reserva (periodo_id);
