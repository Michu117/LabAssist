async function lector(db, id) {
  const { rows: [fila] } = await db.query(
    "SELECT * FROM biometria_lector WHERE id = $1 AND habilitado FOR UPDATE", [id]
  );
  return fila;
}

async function crearCaptura(db, id, dispositivo, actor, ocupados) {
  const { rows: [fila] } = await db.query(
    `INSERT INTO biometria_captura (id, dispositivo_id, creada_por, slot)
     SELECT $1, $2::varchar, $3, candidato
       FROM generate_series(1, $4::integer) AS candidato
      WHERE candidato <> ALL($5::integer[])
        AND NOT EXISTS (SELECT 1 FROM biometria_captura WHERE dispositivo_id = $2 AND slot = candidato)
        AND NOT EXISTS (SELECT 1 FROM huella_estudiante WHERE dispositivo_id = $2 AND slot = candidato)
      ORDER BY candidato LIMIT 1
     RETURNING id AS captura_id, estado, dispositivo_id, slot, expira_en`,
    [id, dispositivo.id, actor, dispositivo.capacidad, ocupados]
  );
  return fila;
}

async function obtenerEstado(db, id, actor) {
  const { rows: [fila] } = await db.query(
    `SELECT id, CASE WHEN estado IN ('PENDIENTE', 'COMPLETADA') AND expira_en <= statement_timestamp()
                     THEN 'EXPIRADA' ELSE estado END AS estado,
            dispositivo_id, slot, creada_en, completada_en, expira_en, error_mensaje
       FROM biometria_captura WHERE id = $1 AND creada_por = $2`,
    [id, actor]
  );
  return fila;
}

async function resolverCaptura(db, { captura_id, dispositivo_id, slot, plantilla, mensaje }) {
  await db.query(
    `UPDATE biometria_captura
        SET estado = CASE WHEN $4::text IS NULL THEN 'ERROR' ELSE 'COMPLETADA' END,
            plantilla = $4, error_mensaje = $5, completada_en = statement_timestamp()
      WHERE id = $1 AND dispositivo_id = $2 AND slot = $3 AND estado = 'PENDIENTE'
        AND expira_en > statement_timestamp()`,
    [captura_id, dispositivo_id, slot, plantilla ?? null, mensaje ?? null]
  );
}

async function comprobarResultado(db, evento, mensaje) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM biometria_captura
      WHERE id = $1 AND dispositivo_id = $2 AND slot = $3
        AND ((estado IN ('COMPLETADA', 'USADA') AND plantilla = $4)
          OR (estado = 'ERROR' AND error_mensaje = $5))`,
    [evento.captura_id, evento.dispositivo_id, evento.slot, evento.plantilla ?? null, mensaje ?? null]
  );
  return rowCount === 1;
}

async function crearModo(db, id, dispositivo) {
  const { rows: [fila] } = await db.query(
    `INSERT INTO biometria_modo (id, lector_id, sesion_id, vence_en)
     SELECT $1, $2, s.id,
            LEAST(COALESCE(s.fin, statement_timestamp() + interval '15 minutes'),
                  statement_timestamp() + interval '15 minutes')
       FROM sesion_practica s JOIN laboratorio l ON l.id = s.laboratorio_id
       WHERE l.id = $3 AND l.habilitado AND s.estado = 'ABIERTA'
         AND (s.fin IS NULL OR s.fin > statement_timestamp())
     ON CONFLICT (lector_id) DO UPDATE SET id = EXCLUDED.id, sesion_id = EXCLUDED.sesion_id,
                                          vence_en = EXCLUDED.vence_en
     RETURNING id AS modo_id, vence_en`,
    [id, dispositivo.id, dispositivo.laboratorio_id]
  );
  return fila;
}

async function lectorPorLaboratorio(db, laboratorioId) {
  const { rows: [fila] } = await db.query(
    `SELECT * FROM biometria_lector
      WHERE laboratorio_id = $1 AND habilitado
      ORDER BY id LIMIT 1`,
    [laboratorioId]
  );
  return fila;
}

async function buscarIdentidad(db, dispositivo, evento) {
  const { rows: [fila] } = await db.query(
    `SELECT h.usuario_id AS estudiante_id, s.id AS sesion_id,
            u.nombre, u.apellido, u.cedula, l.id AS laboratorio_id
       FROM biometria_modo m
       JOIN sesion_practica s ON s.id = m.sesion_id AND s.laboratorio_id = $2
       JOIN laboratorio l ON l.id = s.laboratorio_id
       LEFT JOIN huella_estudiante h ON h.dispositivo_id = m.lector_id AND h.slot = $3
       LEFT JOIN usuario u ON u.id = h.usuario_id
      WHERE m.id = $4 AND m.lector_id = $1 AND m.vence_en > statement_timestamp()
        AND l.habilitado AND s.estado = 'ABIERTA'
      LIMIT 1`,
    [dispositivo.id, dispositivo.laboratorio_id, evento.slot, evento.modo_id]
  );
  return fila;
}

async function listarComputadorasDisponibles(db, sesionId) {
  const { rows } = await db.query(
    `SELECT c.id, c.codigo_pc
       FROM sesion_practica s
       JOIN laboratorio l ON l.id = s.laboratorio_id
       JOIN computadora c ON c.laboratorio_id = l.id
       LEFT JOIN reserva r ON r.computadora_id = c.id
                            AND r.expirada_en IS NULL
                            AND r.cancelada_por_cierre_en IS NULL
                            AND r.ocupacion_finalizada_en IS NULL
      WHERE s.id = $1 AND s.estado = 'ABIERTA' AND l.habilitado
        AND c.estado_fisico = 'NORMAL' AND r.id IS NULL
      ORDER BY substring(c.codigo_pc FROM '^PC-([0-9]+)$')::numeric NULLS LAST,
               c.codigo_pc, c.id`,
    [sesionId]
  );
  return rows;
}

async function tieneAsistenciaActiva(db, estudianteId, sesionId) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM reserva
      WHERE estudiante_id = $1 AND sesion_id = $2
        AND asistencia_confirmada_en IS NOT NULL
        AND expirada_en IS NULL AND cancelada_por_cierre_en IS NULL
        AND ocupacion_finalizada_en IS NULL
      LIMIT 1`,
    [estudianteId, sesionId]
  );
  return rowCount > 0;
}

async function obtenerRespuesta(db, id, eventoId) {
  const { rows: [fila] } = await db.query(
    "SELECT modo_id, slot, respuesta FROM biometria_identificacion WHERE lector_id = $1 AND evento_id = $2",
    [id, eventoId]
  );
  return fila;
}

async function obtenerIdentificacion(db, id, eventoId, bloquear = false) {
  const { rows: [fila] } = await db.query(
    `SELECT lector_id, evento_id, modo_id, slot, respuesta
       FROM biometria_identificacion
      WHERE lector_id = $1 AND evento_id = $2
      ${bloquear ? "FOR UPDATE" : ""}`,
    [id, eventoId]
  );
  return fila;
}

async function obtenerPendiente(db, id, modoId, bloquear = false) {
  const { rows: [fila] } = await db.query(
    `SELECT lector_id, evento_id, modo_id, slot, respuesta
       FROM biometria_identificacion
      WHERE lector_id = $1 AND modo_id = $2
        AND respuesta->>'resultado' = 'PENDIENTE'
      ORDER BY evento_id DESC LIMIT 1
      ${bloquear ? "FOR UPDATE" : ""}`,
    [id, modoId]
  );
  return fila;
}

async function limpiarPendientes(db, lectorId) {
  await db.query(
    `DELETE FROM biometria_identificacion
      WHERE lector_id = $1 AND respuesta->>'resultado' = 'PENDIENTE'`,
    [lectorId]
  );
}

async function asignarComputadora(db, identificacion, computadoraId) {
  const identidad = identificacion.respuesta;
  await db.query(
    `INSERT INTO sesion_practica_estudiante (sesion_id, estudiante_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [identidad.sesion_id, identidad.estudiante_id]
  );
  const { rows: [fila] } = await db.query(
    `WITH datos AS (
       SELECT m.sesion_id, s.laboratorio_id, clock_timestamp() AS ahora,
              (i.respuesta->>'estudiante_id')::bigint AS estudiante_id
         FROM biometria_identificacion i
         JOIN biometria_modo m ON m.id = i.modo_id
         JOIN sesion_practica s ON s.id = m.sesion_id
        WHERE i.lector_id = $1 AND i.evento_id = $2
     ), asignacion AS (
       INSERT INTO reserva
         (sesion_id, estudiante_id, computadora_id, laboratorio_id,
          creada_en, vence_en, asistencia_confirmada_en)
       SELECT d.sesion_id, d.estudiante_id, c.id, d.laboratorio_id,
              d.ahora, COALESCE(s.fin, d.ahora + interval '12 hours'), d.ahora
         FROM datos d
         JOIN sesion_practica s ON s.id = d.sesion_id
         JOIN computadora c ON c.id = $3 AND c.laboratorio_id = d.laboratorio_id
        WHERE s.estado = 'ABIERTA' AND d.ahora < COALESCE(s.fin, d.ahora + interval '12 hours')
          AND c.estado_fisico = 'NORMAL'
          AND NOT EXISTS (
            SELECT 1 FROM reserva r
             WHERE r.computadora_id = c.id AND r.expirada_en IS NULL
               AND r.cancelada_por_cierre_en IS NULL AND r.ocupacion_finalizada_en IS NULL
          )
       RETURNING computadora_id, laboratorio_id, asistencia_confirmada_en
     )
     SELECT * FROM asignacion`,
    [identificacion.lector_id, identificacion.evento_id, computadoraId]
  );
  if (!fila) return fila;
  const { rows: [computadora] } = await db.query(
    "SELECT id, codigo_pc FROM computadora WHERE id = $1 AND laboratorio_id = $2",
    [fila.computadora_id, fila.laboratorio_id]
  );
  return { ...fila, codigo_pc: computadora?.codigo_pc };
}

async function guardarRespuesta(db, id, evento, respuesta) {
  await db.query(
    `INSERT INTO biometria_identificacion (lector_id, evento_id, modo_id, slot, respuesta)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, evento.evento_id, evento.modo_id, evento.slot, respuesta]
  );
}

async function actualizarRespuesta(db, identificacion, respuesta) {
  await db.query(
    `UPDATE biometria_identificacion
        SET respuesta = $3
      WHERE lector_id = $1 AND evento_id = $2`,
    [identificacion.lector_id, identificacion.evento_id, respuesta]
  );
}

module.exports = {
  lector, crearCaptura, obtenerEstado, resolverCaptura, comprobarResultado,
  crearModo, lectorPorLaboratorio, limpiarPendientes, buscarIdentidad,
  listarComputadorasDisponibles, tieneAsistenciaActiva, obtenerRespuesta,
  obtenerIdentificacion, obtenerPendiente,
  asignarComputadora, guardarRespuesta, actualizarRespuesta,
};
