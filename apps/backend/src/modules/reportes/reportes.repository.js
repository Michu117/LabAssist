const ZONA = "America/Guayaquil";

function aFiltros(filtros) {
  return [
    filtros.fechaInicio ?? null,
    filtros.fechaFin ?? null,
    filtros.laboratorioId ?? null,
    filtros.carrera ?? null,
    filtros.ciclo ?? null,
    filtros.asignaturaId ?? null,
    filtros.periodoId ?? null,
    filtros.paralelo ?? null,
  ];
}

async function listarOpciones(db) {
  const [laboratorios, carreras, ciclos, asignaturas] = await Promise.all([
    db.query(
      "SELECT id, codigo, nombre FROM laboratorio ORDER BY nombre, codigo, id"
    ),
    db.query(
      `SELECT nombre
         FROM (
           SELECT nombre FROM carrera
           UNION
           SELECT DISTINCT btrim(carrera) AS nombre
             FROM estudiante
            WHERE carrera IS NOT NULL AND btrim(carrera) <> ''
         ) opciones
        ORDER BY nombre`
    ),
    db.query(
      `SELECT DISTINCT ON (carrera, ciclo, paralelo) id, carrera_id, carrera, ciclo, paralelo
         FROM (
           SELECT ci.id, ca.id AS carrera_id, ca.nombre AS carrera,
                  ci.nombre AS ciclo, ci.paralelo, 0 AS prioridad
             FROM ciclo ci
             JOIN carrera ca ON ca.id = ci.carrera_id
           UNION ALL
           SELECT NULL::bigint, NULL::bigint, btrim(e.carrera), btrim(e.ciclo),
                  NULL::varchar, 1
             FROM estudiante e
            WHERE e.ciclo IS NOT NULL AND btrim(e.ciclo) <> ''
         ) opciones
        ORDER BY carrera, ciclo, paralelo, prioridad, id`
    ),
    db.query(
      `SELECT a.id, a.nombre, a.codigo, ci.id AS ciclo_id, ci.nombre AS ciclo,
              ci.paralelo,
              ca.id AS carrera_id, ca.nombre AS carrera
         FROM asignatura a
         JOIN ciclo ci ON ci.id = a.ciclo_id
         JOIN carrera ca ON ca.id = ci.carrera_id
        ORDER BY ca.nombre, ci.nombre, a.nombre, a.id`
    ),
  ]);
  return {
    laboratorios: laboratorios.rows,
    carreras: carreras.rows.map(({ nombre }) => nombre),
    ciclos: ciclos.rows,
    asignaturas: asignaturas.rows,
  };
}

async function buscarLaboratorio(db, id) {
  const { rows } = await db.query(
    "SELECT id, codigo, nombre FROM laboratorio WHERE id = $1",
    [id]
  );
  return rows[0] || null;
}

async function listarPeriodos(db) {
  const { rows } = await db.query(
    `SELECT id, nombre, fecha_inicio::text AS fecha_inicio, fecha_fin::text AS fecha_fin
       FROM periodo_academico
      ORDER BY fecha_inicio DESC, id DESC`
  );
  return rows;
}

async function buscarPeriodo(db, id) {
  const { rows } = await db.query(
    `SELECT id, nombre, fecha_inicio::text AS fecha_inicio, fecha_fin::text AS fecha_fin
       FROM periodo_academico WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function tieneFechasFueraPeriodo(db, id, fechaInicio, fechaFin) {
  const { rows: [resultado] } = await db.query(
    `SELECT EXISTS (
       SELECT 1 FROM sesion_practica s
        WHERE s.periodo_id = $1
          AND timezone('America/Guayaquil', s.inicio)::date NOT BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT 1
         FROM reserva r
         JOIN sesion_practica s ON s.id = r.sesion_id
        WHERE COALESCE(r.periodo_id, s.periodo_id) = $1
          AND timezone('America/Guayaquil', r.creada_en)::date NOT BETWEEN $2::date AND $3::date
     ) AS fuera`,
    [id, fechaInicio, fechaFin]
  );
  return resultado.fuera;
}

async function buscarAsignatura(db, id) {
  const { rows } = await db.query(
    `SELECT a.id, a.nombre, a.codigo, ci.id AS ciclo_id, ci.nombre AS ciclo,
            ci.paralelo,
            ca.id AS carrera_id, ca.nombre AS carrera
       FROM asignatura a
       JOIN ciclo ci ON ci.id = a.ciclo_id
       JOIN carrera ca ON ca.id = ci.carrera_id
      WHERE a.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function crearAsignatura(db, { carrera, ciclo, paralelo, nombre, codigo }) {
  const { rows } = await db.query(
    `WITH carrera_creada AS (
       INSERT INTO carrera (nombre) VALUES ($1)
       ON CONFLICT (nombre) DO UPDATE SET nombre = EXCLUDED.nombre
        RETURNING id
     ), ciclo_creado AS (
       INSERT INTO ciclo (carrera_id, nombre, paralelo)
       SELECT carrera_creada.id, $2, $3 FROM carrera_creada
       ON CONFLICT (carrera_id, nombre, paralelo) DO UPDATE SET nombre = EXCLUDED.nombre
        RETURNING id, carrera_id
     ), asignatura_creada AS (
       INSERT INTO asignatura (ciclo_id, codigo, nombre)
       SELECT ciclo_creado.id, $4, $5 FROM ciclo_creado
       RETURNING id, ciclo_id, codigo, nombre
     )
      SELECT a.id, a.nombre, a.codigo, a.ciclo_id, $2::varchar AS ciclo,
             $3::varchar AS paralelo,
             ci.carrera_id, $1::varchar AS carrera
        FROM asignatura_creada a
        JOIN ciclo_creado ci ON ci.id = a.ciclo_id`,
    [carrera, ciclo, paralelo ?? null, codigo, nombre]
  );
  return rows[0] || null;
}

async function crearPeriodo(db, { nombre, fecha_inicio, fecha_fin }) {
  const { rows } = await db.query(
    `INSERT INTO periodo_academico (nombre, fecha_inicio, fecha_fin)
     VALUES ($1, $2, $3)
     RETURNING id, nombre, fecha_inicio::text AS fecha_inicio, fecha_fin::text AS fecha_fin`,
    [nombre, fecha_inicio, fecha_fin]
  );
  return rows[0];
}

async function actualizarPeriodo(db, id, { nombre, fecha_inicio, fecha_fin }) {
  const { rows } = await db.query(
    `UPDATE periodo_academico
        SET nombre = $2, fecha_inicio = $3, fecha_fin = $4
      WHERE id = $1
      RETURNING id, nombre, fecha_inicio::text AS fecha_inicio, fecha_fin::text AS fecha_fin`,
    [id, nombre, fecha_inicio, fecha_fin]
  );
  return rows[0] || null;
}

async function listarAsistencia(db, filtros) {
  const { rows } = await db.query(
    `SELECT s.id AS sesion_id,
            s.inicio,
            s.fin,
            s.estado AS sesion_estado,
            l.id AS laboratorio_id,
            l.codigo AS laboratorio_codigo,
            l.nombre AS laboratorio,
            r.id AS reserva_id,
            r.estudiante_id,
            u.nombre AS estudiante_nombre,
            u.apellido AS estudiante_apellido,
            u.cedula,
            COALESCE(ca.nombre, e.carrera) AS carrera,
            COALESCE(ci.nombre, e.ciclo) AS ciclo,
            ci.paralelo,
            a.id AS asignatura_id,
            a.codigo AS asignatura_codigo,
            a.nombre AS asignatura,
            COALESCE(r.periodo_id, s.periodo_id) AS periodo_id,
            p.nombre AS periodo,
            c.id AS computadora_id,
            c.codigo_pc,
            r.asistencia_confirmada_en,
            r.ocupacion_finalizada_en,
            r.expirada_en,
            r.cancelada_por_cierre_en,
            r.vence_en
       FROM reserva r
       JOIN sesion_practica s ON s.id = r.sesion_id
       JOIN laboratorio l ON l.id = r.laboratorio_id
       JOIN usuario u ON u.id = r.estudiante_id
       JOIN estudiante e ON e.usuario_id = r.estudiante_id
       JOIN computadora c ON c.id = r.computadora_id
       LEFT JOIN asignatura a ON a.id = COALESCE(r.asignatura_id, s.asignatura_id)
       LEFT JOIN ciclo ci ON ci.id = COALESCE(a.ciclo_id, e.ciclo_id)
       LEFT JOIN carrera ca ON ca.id = ci.carrera_id
       LEFT JOIN periodo_academico p ON p.id = COALESCE(r.periodo_id, s.periodo_id)
      WHERE ($1::date IS NULL OR (timezone($9, s.inicio))::date >= $1::date)
        AND ($2::date IS NULL OR (timezone($9, s.inicio))::date <= $2::date)
        AND ($3::bigint IS NULL OR l.id = $3)
        AND ($4::text IS NULL OR COALESCE(ca.nombre, e.carrera) = $4)
        AND ($5::text IS NULL OR COALESCE(ci.nombre, e.ciclo) = $5)
        AND ($6::bigint IS NULL OR a.id = $6)
        AND ($7::bigint IS NULL OR COALESCE(r.periodo_id, s.periodo_id) IS NULL
             OR COALESCE(r.periodo_id, s.periodo_id) = $7)
        AND ($8::text IS NULL OR ci.paralelo = $8)
      ORDER BY s.inicio, s.id, u.apellido, u.nombre, r.id`,
    [...aFiltros(filtros), ZONA]
  );
  return rows;
}

async function listarUtilizacion(db, filtros) {
  const { rows } = await db.query(
    `SELECT s.id AS sesion_id,
            s.inicio,
            s.fin,
            s.estado AS sesion_estado,
            l.id AS laboratorio_id,
            l.codigo AS laboratorio_codigo,
            l.nombre AS laboratorio,
            r.id AS reserva_id,
            r.estudiante_id,
            u.nombre AS estudiante_nombre,
            u.apellido AS estudiante_apellido,
            u.cedula,
            COALESCE(ca.nombre, e.carrera) AS carrera,
            COALESCE(ci.nombre, e.ciclo) AS ciclo,
            ci.paralelo,
            a.id AS asignatura_id,
            a.codigo AS asignatura_codigo,
            a.nombre AS asignatura,
            COALESCE(r.periodo_id, s.periodo_id) AS periodo_id,
            p.nombre AS periodo,
            c.id AS computadora_id,
            c.codigo_pc,
            r.asistencia_confirmada_en,
            r.ocupacion_finalizada_en
       FROM reserva r
       JOIN sesion_practica s ON s.id = r.sesion_id
       JOIN laboratorio l ON l.id = r.laboratorio_id
       JOIN usuario u ON u.id = r.estudiante_id
       JOIN estudiante e ON e.usuario_id = r.estudiante_id
       JOIN computadora c ON c.id = r.computadora_id
       LEFT JOIN asignatura a ON a.id = COALESCE(r.asignatura_id, s.asignatura_id)
       LEFT JOIN ciclo ci ON ci.id = COALESCE(a.ciclo_id, e.ciclo_id)
       LEFT JOIN carrera ca ON ca.id = ci.carrera_id
       LEFT JOIN periodo_academico p ON p.id = COALESCE(r.periodo_id, s.periodo_id)
      WHERE r.asistencia_confirmada_en IS NOT NULL
        AND ($1::date IS NULL OR (timezone($9, s.inicio))::date >= $1::date)
        AND ($2::date IS NULL OR (timezone($9, s.inicio))::date <= $2::date)
        AND ($3::bigint IS NULL OR l.id = $3)
        AND ($4::text IS NULL OR COALESCE(ca.nombre, e.carrera) = $4)
        AND ($5::text IS NULL OR COALESCE(ci.nombre, e.ciclo) = $5)
        AND ($6::bigint IS NULL OR a.id = $6)
        AND ($7::bigint IS NULL OR COALESCE(r.periodo_id, s.periodo_id) IS NULL
             OR COALESCE(r.periodo_id, s.periodo_id) = $7)
        AND ($8::text IS NULL OR ci.paralelo = $8)
      ORDER BY c.id, r.asistencia_confirmada_en, r.id`,
    [...aFiltros(filtros), ZONA]
  );
  return rows;
}

async function registrarEmision(db, datos) {
  await db.query(
    `INSERT INTO reporte_emision
       (id, consulta_id, tecnico_id, tipo, formato, emitido_en, filtros, resumen, archivo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      datos.id,
      datos.consultaId,
      datos.tecnicoId,
      datos.tipo,
      datos.formato,
      datos.emitidoEn,
      JSON.stringify(datos.filtros),
      JSON.stringify(datos.resumen),
      datos.archivo,
    ]
  );
}

module.exports = {
  listarOpciones,
  buscarLaboratorio,
  listarPeriodos,
  buscarPeriodo,
  tieneFechasFueraPeriodo,
  buscarAsignatura,
  crearAsignatura,
  crearPeriodo,
  actualizarPeriodo,
  listarAsistencia,
  listarUtilizacion,
  registrarEmision,
};
