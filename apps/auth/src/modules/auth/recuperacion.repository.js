// El SQL vive solo en los repositorios.

async function enTransaccion(pool, operacion) {
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    const resultado = await operacion(cliente);
    await cliente.query("COMMIT");
    return resultado;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

function guardar(pool, usuarioId, tokenHash) {
  return enTransaccion(pool, async (cliente) => {
    await cliente.query("DELETE FROM recuperacion_contrasena WHERE usuario_id = $1", [usuarioId]);
    await cliente.query(
      `INSERT INTO recuperacion_contrasena (usuario_id, token_hash, fecha_expiracion)
       VALUES ($1, $2, now() + INTERVAL '15 minutes')`,
      [usuarioId, tokenHash]
    );
  });
}

async function vigente(pool, tokenHash) {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM recuperacion_contrasena
      WHERE token_hash = $1 AND fecha_expiracion > now() AND fecha_utilizacion IS NULL`,
    [tokenHash]
  );
  return rowCount > 0;
}

// Consume el token y cambia la contraseña a la vez. Devuelve false si otro
// intento ya lo utilizó.
function utilizar(pool, tokenHash, clave) {
  return enTransaccion(pool, async (cliente) => {
    const { rows } = await cliente.query(
      `UPDATE recuperacion_contrasena SET fecha_utilizacion = now()
        WHERE token_hash = $1 AND fecha_expiracion > now() AND fecha_utilizacion IS NULL
        RETURNING usuario_id`,
      [tokenHash]
    );
    if (!rows.length) return false;
    await cliente.query("UPDATE cuenta SET clave = $1 WHERE usuario_id = $2", [clave, rows[0].usuario_id]);
    return true;
  });
}

module.exports = { guardar, vigente, utilizar };
