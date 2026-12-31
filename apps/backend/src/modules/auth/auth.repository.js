// El SQL vive solo en los repositorios.

const referenciaBiometrica = require("../../services/biometria.referencia");
const biometria = require("../biometria/biometria.repository");
const auth = require("../../services/auth.cliente");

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

// Crea al estudiante y su huella en una transacción que solo se confirma si el
// servicio de autenticación acepta su cuenta temporal.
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
    await biometria.guardarHuella(cliente, {
      usuario_id: usuarioId,
      dispositivo_id: capturaBiometrica.dispositivo_id,
      slot: capturaBiometrica.slot,
      enrolamiento_id: captura.id,
      referencia_hmac: capturaBiometrica.referencia_hmac,
      referencia_version: capturaBiometrica.referencia_version,
      asociacion_mac,
      asociacion_version,
      version: 1,
    });
    const cuenta = await auth.confirmarCon(
      cliente,
      () => auth.crearCuenta({ usuario_id: usuarioId, correo, tipo: "ESTUDIANTE" }),
      () => auth.deshacerCuenta(usuarioId)
    );
    return { usuarioId, contrasenaTemporal: cuenta.contrasena_temporal };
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
  crearEstudiante,
};
