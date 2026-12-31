// El SQL vive solo en los repositorios.

const referenciaBiometrica = require("../../services/biometria.referencia");
const biometria = require("../biometria/biometria.repository");

async function buscarPorCedula(pool, cedula) {
  const { rows } = await pool.query(
    "SELECT id FROM persona WHERE cedula = $1",
    [cedula]
  );
  return rows[0] || null;
}

async function buscarPorCorreo(pool, correo) {
  const { rows } = await pool.query(
    "SELECT id FROM persona WHERE correo = $1",
    [correo]
  );
  return rows[0] || null;
}

async function buscarCuentaPorCorreo(pool, correo) {
  const { rows } = await pool.query(
    `SELECT persona_id, clave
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
    `SELECT p.id,
            p.nombre, p.apellido, p.cedula, p.correo,
            CASE
              WHEN e.persona_id IS NOT NULL THEN 'ESTUDIANTE'
              WHEN d.persona_id IS NOT NULL THEN 'DOCENTE'
              WHEN t.persona_id IS NOT NULL THEN 'TECNICO_DOCENTE'
            END AS tipo
       FROM persona p
       LEFT JOIN estudiante e ON e.persona_id = p.id
       LEFT JOIN docente d ON d.persona_id = p.id
       LEFT JOIN tecnico_docente t ON t.persona_id = p.id
      WHERE p.id = $1`,
    [id]
  );
  return rows[0] || null;
}

// Crea al estudiante y su huella en una sola transacción.
async function crearEstudiante(pool, datos, captura) {
  const { nombre, apellido, cedula, correo, carrera, ciclo } = datos;
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const capturaBiometrica = await biometria.consumirCaptura(cliente, {
      capturaId: captura.id, actor: captura.actor, estudianteId: null,
    });
    if (!capturaBiometrica) {
      const error = new Error("La captura biométrica no es válida o expiró");
      error.codigo = "CAPTURA_INVALIDA";
      throw error;
    }
    const { rows } = await cliente.query(
     `INSERT INTO persona (nombre, apellido, cedula, correo)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [nombre, apellido, cedula, correo]
    );
     const personaId = rows[0].id;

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
        INSERT INTO estudiante (persona_id, carrera_id, ciclo_id)
        SELECT $1, carrera_creada.id, ciclo_creado.id FROM carrera_creada JOIN ciclo_creado ON true`,
       [personaId, carrera, ciclo]
    );
    const { asociacion_mac, asociacion_version } = referenciaBiometrica.firmarAsociacion({
       persona_id: personaId,
      dispositivo_id: capturaBiometrica.dispositivo_id,
      slot: capturaBiometrica.slot,
      enrolamiento_id: captura.id,
      referencia_hmac: capturaBiometrica.referencia_hmac,
      referencia_version: capturaBiometrica.referencia_version,
      version: referenciaBiometrica.VERSION,
      estado: "ACTIVA",
    });
    await biometria.guardarHuella(cliente, {
       persona_id: personaId,
      dispositivo_id: capturaBiometrica.dispositivo_id,
      slot: capturaBiometrica.slot,
      enrolamiento_id: captura.id,
      referencia_hmac: capturaBiometrica.referencia_hmac,
      referencia_version: capturaBiometrica.referencia_version,
      asociacion_mac,
      asociacion_version,
      version: 1,
    });
    await cliente.query("COMMIT");
     return personaId;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}

async function guardarTokenRecuperacion(pool, personaId, tokenHash) {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    await cliente.query(
      `DELETE FROM recuperacion_contrasena
        WHERE persona_id = $1`,
      [personaId]
    );

    await cliente.query(
      `INSERT INTO recuperacion_contrasena
        (persona_id, token_hash, fecha_expiracion)
       VALUES ($1, $2, NOW() + INTERVAL '15 minutes')`,
      [personaId, tokenHash]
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
    `SELECT persona_id
     FROM recuperacion_contrasena
     WHERE token_hash = $1
       AND fecha_expiracion > NOW()
        `,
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
       WHERE token_hash = $1
         AND fecha_expiracion > NOW()
        RETURNING persona_id`,
      [tokenHash]
    );

    if (rows.length === 0) {
      await cliente.query("ROLLBACK");
      return false;
    }

     const personaId = rows[0].persona_id;

    const resultado = await cliente.query(
      `UPDATE cuenta
       SET clave = $1
        WHERE persona_id = $2`,
      [hashClave, personaId]
    );

    if (resultado.rowCount !== 1) {
      throw new Error("No se encontró la cuenta asociada");
    }

    await cliente.query(
      `DELETE FROM recuperacion_contrasena
        WHERE persona_id = $1`,
      [personaId]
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
