// El SQL vive solo en los repositorios.

async function buscarPorId(pool, id) {
  const { rows } = await pool.query(
    `SELECT p.id, p.nombre, p.apellido, p.cedula, p.correo,
            CASE
              WHEN e.persona_id IS NOT NULL THEN 'ESTUDIANTE'
              WHEN d.persona_id IS NOT NULL THEN 'DOCENTE'
              ELSE 'TECNICO_DOCENTE'
            END AS tipo,
            ca.nombre AS carrera, ci.nombre AS ciclo
       FROM persona p
       LEFT JOIN estudiante e ON e.persona_id = p.id
       LEFT JOIN docente d ON d.persona_id = p.id
       LEFT JOIN carrera ca ON ca.id = e.carrera_id
       LEFT JOIN ciclo ci ON ci.id = e.ciclo_id
      WHERE p.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function buscarCuentaPorUsuario(pool, id) {
  const { rows } = await pool.query(
    "SELECT clave FROM cuenta WHERE persona_id = $1",
    [id]
  );
  return rows[0] || null;
}

// Actualiza los datos del usuario y, si es estudiante, su carrera y ciclo.
async function actualizarPerfil(pool, id, datos) {
  const { nombre, apellido, carrera, ciclo } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");
    await cliente.query(
      "UPDATE persona SET nombre = $1, apellido = $2 WHERE id = $3",
      [nombre, apellido, id]
    );
    if (carrera !== undefined) {
      await cliente.query(
        `WITH carrera_creada AS (
           INSERT INTO carrera (nombre) VALUES ($1)
           ON CONFLICT (nombre) DO UPDATE SET nombre = EXCLUDED.nombre
           RETURNING id
         ), ciclo_creado AS (
           INSERT INTO ciclo (carrera_id, nombre, paralelo)
           SELECT carrera_creada.id, $2, NULL FROM carrera_creada
           ON CONFLICT (carrera_id, nombre, paralelo) DO UPDATE SET nombre = EXCLUDED.nombre
            RETURNING id, carrera_id
         )
         UPDATE estudiante
             SET carrera_id = ciclo_creado.carrera_id, ciclo_id = ciclo_creado.id
           FROM ciclo_creado
           WHERE persona_id = $3`,
        [carrera, ciclo, id]
      );
    }
    await cliente.query("COMMIT");
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

async function actualizarClave(pool, id, hashClave) {
  await pool.query(
    "UPDATE cuenta SET clave = $1 WHERE persona_id = $2",
    [hashClave, id]
  );
}

async function listar(pool, { limite, offset, tipo, busqueda }) {
  const { rows } = await pool.query(
    `SELECT p.id, p.nombre, p.apellido, p.cedula, p.correo,
            CASE
              WHEN e.persona_id IS NOT NULL THEN 'ESTUDIANTE'
              WHEN d.persona_id IS NOT NULL THEN 'DOCENTE'
              ELSE 'TECNICO_DOCENTE'
            END AS tipo,
            ca.nombre AS carrera, ci.nombre AS ciclo,
            COUNT(*) OVER()::int AS total
       FROM persona p
       LEFT JOIN estudiante e ON e.persona_id = p.id
       LEFT JOIN docente d ON d.persona_id = p.id
       LEFT JOIN tecnico_docente t ON t.persona_id = p.id
       LEFT JOIN carrera ca ON ca.id = e.carrera_id
       LEFT JOIN ciclo ci ON ci.id = e.ciclo_id
      WHERE ($1::text IS NULL
              OR ($1 = 'ESTUDIANTE' AND e.persona_id IS NOT NULL)
              OR ($1 = 'DOCENTE' AND d.persona_id IS NOT NULL)
              OR ($1 = 'TECNICO_DOCENTE' AND t.persona_id IS NOT NULL))
        AND ($2::text IS NULL
              OR p.nombre ILIKE '%' || $2 || '%'
              OR p.apellido ILIKE '%' || $2 || '%'
              OR p.cedula LIKE '%' || $2 || '%'
              OR p.correo ILIKE '%' || $2 || '%')
       ORDER BY p.apellido, p.nombre, p.id
      LIMIT $3 OFFSET $4`,
    [tipo ?? null, busqueda ?? null, limite, offset]
  );
  return rows;
}

// Crea un Técnico Docente con su cuenta en una sola transacción.
async function crearTecnico(pool, datos, hashClave) {
  const { nombre, apellido, cedula, correo } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");
    const { rows } = await cliente.query(
      `INSERT INTO persona (nombre, apellido, cedula, correo)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [nombre, apellido, cedula, correo]
    );
    const usuarioId = rows[0].id;

    await cliente.query(
      "INSERT INTO tecnico_docente (persona_id) VALUES ($1)",
      [usuarioId]
    );
    await cliente.query(
      "INSERT INTO cuenta (persona_id, cuenta, clave) VALUES ($1, $2, $3)",
      [usuarioId, correo, hashClave]
    );

    await cliente.query("COMMIT");
    return usuarioId;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

// Actualiza usuario, estudiante y la cuenta de acceso (cuenta.cuenta) en una
// sola transacción, para que el correo quede sincronizado.
async function actualizarUsuario(pool, id, datos) {
  const { nombre, apellido, cedula, correo, carrera, ciclo } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");
    await cliente.query(
      "UPDATE persona SET nombre = $1, apellido = $2, cedula = $3, correo = $4 WHERE id = $5",
      [nombre, apellido, cedula, correo, id]
    );
    if (carrera !== undefined) {
      await cliente.query(
        `WITH carrera_creada AS (
           INSERT INTO carrera (nombre) VALUES ($1)
           ON CONFLICT (nombre) DO UPDATE SET nombre = EXCLUDED.nombre
           RETURNING id
         ), ciclo_creado AS (
           INSERT INTO ciclo (carrera_id, nombre, paralelo)
           SELECT carrera_creada.id, $2, NULL FROM carrera_creada
           ON CONFLICT (carrera_id, nombre, paralelo) DO UPDATE SET nombre = EXCLUDED.nombre
           RETURNING id
         )
         UPDATE estudiante
             SET carrera_id = ciclo_creado.carrera_id, ciclo_id = ciclo_creado.id
           FROM ciclo_creado
           WHERE persona_id = $3`,
        [carrera, ciclo, id]
      );
    }
    await cliente.query("UPDATE cuenta SET cuenta = $1 WHERE persona_id = $2", [
      correo,
      id,
    ]);
    await cliente.query("COMMIT");
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

async function eliminar(pool, id) {
  await pool.query("DELETE FROM persona WHERE id = $1", [id]);
}

module.exports = {
  buscarPorId,
  buscarCuentaPorUsuario,
  actualizarPerfil,
  actualizarClave,
  listar,
  crearTecnico,
  actualizarUsuario,
  eliminar,
};
