-- Las cuentas de acceso pasan al servicio de autenticación (apps/auth). La reserva
-- depende del estudiante y ya no de la tabla cuenta. Las tablas cuenta y
-- recuperacion_contrasena se conservan, sin uso, hasta validar la importación.
ALTER TABLE reserva DROP CONSTRAINT reserva_estudiante_id_fkey;
ALTER TABLE reserva
  ADD CONSTRAINT reserva_estudiante_id_fkey
  FOREIGN KEY (estudiante_id) REFERENCES estudiante(usuario_id) ON DELETE CASCADE;
