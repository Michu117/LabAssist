// El SQL vive solo en los repositorios.

const referenciaBiometrica = require("../../services/biometria.referencia");

async function buscarPorCedula(pool, cedula) {
  const { rows } = await pool.query(
    "SELECT id FROM usuario WHERE cedula = $1",
    [cedula]
  );
  return rows[0] || null;
}

async function buscarPorCorreo(pool, correo) {
  const { rows } = await pool.query(
    "SELECT id FROM usuario WHERE correo = $1",
    [correo]
  );
  return rows[0] || null;
}

async function buscarCuentaPorCorreo(pool, correo) {
  const { rows } = await pool.query(
    `SELECT usuario_id, clave
       FROM cuenta
      WHERE cuenta = $1`,
    [correo]
  );
  return rows[0] || null;
}

// El tipo de usuario se deriva de la tabla en la que existe, no de una
// columna rol.
async function buscarUsuarioPorId(pool, id) {
  const { rows } = await pool.query(
    `SELECT u.id,
            u.nombre,
            u.apellido,
            u.cedula,
             u.correo,
             c.debe_cambiar_contrasena,
            CASE
              WHEN e.usuario_id IS NOT NULL THEN 'ESTUDIANTE'
              WHEN t.usuario_id IS NOT NULL THEN 'TECNICO_DOCENTE'
            END AS tipo
       FROM usuario u
       LEFT JOIN cuenta c ON c.usuario_id = u.id
       LEFT JOIN estudiante e ON e.usuario_id = u.id
       LEFT JOIN tecnico_docente t ON t.usuario_id = u.id
      WHERE u.id = $1`,
    [id]
  );
  return rows[0] || null;
}

// Crea al estudiante, su cuenta temporal y su huella en una sola transacción.
async function crearEstudiante(pool, datos, hashClave, captura) {
  const { nombre, apellido, cedula, correo, carrera, ciclo } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const capturaResult = await cliente.query(
      `UPDATE biometria_captura SET estado = 'USADA'
        WHERE id = $1 AND creada_por = $2 AND slot IS NOT NULL
          AND estado = 'COMPLETADA'
          AND referencia_hmac IS NOT NULL
          AND expira_en > clock_timestamp()
        RETURNING referencia_hmac, referencia_version, dispositivo_id, slot`,
      [captura.id, captura.actor]
    );
    if (capturaResult.rows.length === 0) {
      const error = new Error("La captura biométrica no es válida o expiró");
      error.codigo = "CAPTURA_INVALIDA";
      throw error;
    }
    const capturaBiometrica = capturaResult.rows[0];

    const { rows } = await cliente.query(
      `INSERT INTO usuario (nombre, apellido, cedula, correo)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [nombre, apellido, cedula, correo]
    );
    const usuarioId = rows[0].id;

    await cliente.query(
      `WITH carrera_creada AS (
         INSERT INTO carrera (nombre) VALUES ($2)
         ON CONFLICT (nombre) DO UPDATE SET nombre = EXCLUDED.nombre
         RETURNING id
       ), ciclo_creado AS (
         INSERT INTO ciclo (carrera_id, nombre, paralelo)
         SELECT carrera_creada.id, $3, NULL FROM carrera_creada
         ON CONFLICT (carrera_id, nombre, paralelo) DO UPDATE SET nombre = EXCLUDED.nombre
         RETURNING id
       )
       INSERT INTO estudiante (usuario_id, carrera, ciclo, ciclo_id)
       SELECT $1, $2, $3, ciclo_creado.id FROM ciclo_creado`,
      [usuarioId, carrera, ciclo]
    );
    await cliente.query(
      `INSERT INTO cuenta (usuario_id, cuenta, clave, debe_cambiar_contrasena)
       VALUES ($1, $2, $3, TRUE)`,
      [usuarioId, correo, hashClave]
    );

    const { asociacion_mac, asociacion_version } = referenciaBiometrica.firmarAsociacion({
      usuario_id: usuarioId,
      dispositivo_id: capturaBiometrica.dispositivo_id,
      slot: capturaBiometrica.slot,
      enrolamiento_id: captura.id,
      referencia_hmac: capturaBiometrica.referencia_hmac,
      referencia_version: capturaBiometrica.referencia_version,
      version: referenciaBiometrica.VERSION,
      estado: "ACTIVA",
    });
    await cliente.query(
      `INSERT INTO huella_estudiante
         (usuario_id, dispositivo_id, slot, enrolamiento_id,
          referencia_hmac, referencia_version, asociacion_mac, asociacion_version,
          version, estado)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 'ACTIVA')`,
      [
        usuarioId,
        capturaBiometrica.dispositivo_id,
        capturaBiometrica.slot,
        captura.id,
        capturaBiometrica.referencia_hmac,
        capturaBiometrica.referencia_version,
        asociacion_mac,
        asociacion_version,
      ]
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

async function guardarTokenRecuperacion(pool, usuarioId, tokenHash) {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    await cliente.query(
      `DELETE FROM recuperacion_contrasena
       WHERE usuario_id = $1`,
      [usuarioId]
    );

    await cliente.query(
      `INSERT INTO recuperacion_contrasena
       (usuario_id, token_hash, fecha_expiracion)
       VALUES ($1, $2, NOW() + INTERVAL '15 minutes')`,
      [usuarioId, tokenHash]
    );

    await cliente.query("COMMIT");
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

async function buscarTokenRecuperacion(pool, tokenHash) {
  const { rows } = await pool.query(
    `SELECT usuario_id
     FROM recuperacion_contrasena
     WHERE token_hash = $1
       AND fecha_expiracion > NOW()
       AND fecha_utilizacion IS NULL`,
    [tokenHash]
  );

  return rows[0] || null;
}

async function actualizarContrasenaConToken(pool, tokenHash, hashClave) {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const { rows } = await cliente.query(
      `UPDATE recuperacion_contrasena
       SET fecha_utilizacion = NOW()
       WHERE token_hash = $1
         AND fecha_expiracion > NOW()
         AND fecha_utilizacion IS NULL
       RETURNING usuario_id`,
      [tokenHash]
    );

    if (rows.length === 0) {
      await cliente.query("ROLLBACK");
      return false;
    }

    const usuarioId = rows[0].usuario_id;

    const resultado = await cliente.query(
      `UPDATE cuenta
       SET clave = $1
       WHERE usuario_id = $2`,
      [hashClave, usuarioId]
    );

    if (resultado.rowCount !== 1) {
      throw new Error("No se encontró la cuenta asociada");
    }

    await cliente.query(
      `DELETE FROM recuperacion_contrasena
       WHERE usuario_id = $1
         AND fecha_utilizacion IS NULL`,
      [usuarioId]
    );

    await cliente.query("COMMIT");
    return true;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

module.exports = {
  buscarPorCedula,
  buscarPorCorreo,
  buscarCuentaPorCorreo,
  buscarUsuarioPorId,
  crearEstudiante,
  guardarTokenRecuperacion,
  buscarTokenRecuperacion,
  actualizarContrasenaConToken,
};
