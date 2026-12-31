// El SQL vive solo en los repositorios.

const auth = require("../../services/auth.cliente");

// El tipo de usuario se deriva de la tabla en la que existe, no de una
// columna rol.
async function buscarUsuarioPorId(pool, id) {
  const { rows } = await pool.query(
    `SELECT u.id,
            u.nombre,
            u.apellido,
            u.cedula,
            u.correo,
            CASE
              WHEN e.usuario_id IS NOT NULL THEN 'ESTUDIANTE'
              WHEN t.usuario_id IS NOT NULL THEN 'TECNICO_DOCENTE'
            END AS tipo
       FROM usuario u
       LEFT JOIN estudiante e ON e.usuario_id = u.id
       LEFT JOIN tecnico_docente t ON t.usuario_id = u.id
      WHERE u.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function buscarPorId(pool, id) {
  const { rows } = await pool.query(
    `SELECT u.id,
            u.nombre,
            u.apellido,
            u.cedula,
            u.correo,
            CASE
              WHEN e.usuario_id IS NOT NULL THEN 'ESTUDIANTE'
              ELSE 'TECNICO_DOCENTE'
            END AS tipo,
            e.carrera,
            e.ciclo
       FROM usuario u
       LEFT JOIN estudiante e ON e.usuario_id = u.id
      WHERE u.id = $1`,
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
      "UPDATE usuario SET nombre = $1, apellido = $2 WHERE id = $3",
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
           RETURNING id
         )
         UPDATE estudiante
            SET carrera = $1, ciclo = $2, ciclo_id = ciclo_creado.id
           FROM ciclo_creado
          WHERE usuario_id = $3`,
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

async function listar(pool, { limite, offset, tipo, busqueda }) {
  const { rows } = await pool.query(
    `SELECT u.id,
            u.nombre,
            u.apellido,
            u.cedula,
            u.correo,
            CASE
              WHEN e.usuario_id IS NOT NULL THEN 'ESTUDIANTE'
              ELSE 'TECNICO_DOCENTE'
            END AS tipo,
            e.carrera,
            e.ciclo,
            COUNT(*) OVER()::int AS total
       FROM usuario u
       LEFT JOIN estudiante e ON e.usuario_id = u.id
       LEFT JOIN tecnico_docente t ON t.usuario_id = u.id
      WHERE ($1::text IS NULL
             OR ($1 = 'ESTUDIANTE' AND e.usuario_id IS NOT NULL)
             OR ($1 = 'TECNICO_DOCENTE' AND t.usuario_id IS NOT NULL))
        AND ($2::text IS NULL
             OR u.nombre ILIKE '%' || $2 || '%'
             OR u.apellido ILIKE '%' || $2 || '%'
             OR u.cedula LIKE '%' || $2 || '%'
             OR u.correo ILIKE '%' || $2 || '%')
      ORDER BY u.apellido, u.nombre, u.id
      LIMIT $3 OFFSET $4`,
    [tipo ?? null, busqueda ?? null, limite, offset]
  );
  return rows;
}

// Crea un Técnico Docente y lo confirma solo si se pudo crear su cuenta de acceso.
async function crearTecnico(pool, datos) {
  const { nombre, apellido, cedula, correo, contrasena } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");
    const { rows } = await cliente.query(
      `INSERT INTO usuario (nombre, apellido, cedula, correo)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [nombre, apellido, cedula, correo]
    );
    const usuarioId = rows[0].id;

    await cliente.query(
      "INSERT INTO tecnico_docente (usuario_id) VALUES ($1)",
      [usuarioId]
    );
    await auth.confirmarCon(
      cliente,
      () => auth.crearCuenta({ usuario_id: usuarioId, correo, tipo: "TECNICO_DOCENTE", contrasena }),
      () => auth.deshacerCuenta(usuarioId)
    );
    return usuarioId;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

// Actualiza usuario y estudiante. Si cambia el correo, confirma solo cuando el
// servicio de autenticación también lo cambió, para que sigan sincronizados.
async function actualizarUsuario(pool, id, datos, correoAnterior) {
  const { nombre, apellido, cedula, correo, carrera, ciclo } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");
    await cliente.query(
      "UPDATE usuario SET nombre = $1, apellido = $2, cedula = $3, correo = $4 WHERE id = $5",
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
            SET carrera = $1, ciclo = $2, ciclo_id = ciclo_creado.id
           FROM ciclo_creado
          WHERE usuario_id = $3`,
        [carrera, ciclo, id]
      );
    }
    const cambiaCorreo = correo !== correoAnterior;
    await auth.confirmarCon(
      cliente,
      () => cambiaCorreo && auth.cambiarCorreo(id, correo),
      () => cambiaCorreo && auth.cambiarCorreo(id, correoAnterior)
    );
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

// Borra primero en local: si una restricción lo impide, la cuenta no se toca.
async function eliminar(pool, id) {
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    await cliente.query("DELETE FROM usuario WHERE id = $1", [id]);
    await auth.confirmarCon(cliente, () => auth.eliminarCuenta(id));
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

module.exports = {
  buscarUsuarioPorId,
  buscarPorId,
  actualizarPerfil,
  listar,
  crearTecnico,
  actualizarUsuario,
  eliminar,
};
