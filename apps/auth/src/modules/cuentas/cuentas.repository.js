// El SQL vive solo en los repositorios.

const COLUMNAS = "usuario_id, correo, clave, tipo, debe_cambiar_contrasena";

async function buscarPorCorreo(db, correo) {
  const { rows } = await db.query(`SELECT ${COLUMNAS} FROM cuenta WHERE correo = $1`, [correo]);
  return rows[0] || null;
}

async function buscarPorUsuario(db, usuarioId) {
  const { rows } = await db.query(`SELECT ${COLUMNAS} FROM cuenta WHERE usuario_id = $1`, [usuarioId]);
  return rows[0] || null;
}

async function crear(db, { usuario_id, correo, clave, tipo, debe_cambiar_contrasena }) {
  await db.query(
    `INSERT INTO cuenta (usuario_id, correo, clave, tipo, debe_cambiar_contrasena)
     VALUES ($1, $2, $3, $4, $5)`,
    [usuario_id, correo, clave, tipo, debe_cambiar_contrasena]
  );
}

async function cambiarCorreo(db, usuarioId, correo) {
  const { rowCount } = await db.query(
    "UPDATE cuenta SET correo = $1 WHERE usuario_id = $2",
    [correo, usuarioId]
  );
  return rowCount > 0;
}

async function cambiarClave(db, usuarioId, clave) {
  const { rowCount } = await db.query(
    "UPDATE cuenta SET clave = $1, debe_cambiar_contrasena = FALSE WHERE usuario_id = $2",
    [clave, usuarioId]
  );
  return rowCount > 0;
}

async function eliminar(db, usuarioId) {
  await db.query("DELETE FROM cuenta WHERE usuario_id = $1", [usuarioId]);
}

async function listar(db, { desde, limite }) {
  const { rows } = await db.query(
    `SELECT usuario_id, correo, tipo, creada_en
       FROM cuenta WHERE usuario_id > $1 ORDER BY usuario_id LIMIT $2`,
    [desde, limite]
  );
  return rows;
}

module.exports = {
  buscarPorCorreo, buscarPorUsuario, crear, cambiarCorreo, cambiarClave, eliminar, listar,
};
