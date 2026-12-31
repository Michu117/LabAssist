const ErrorApi = require("../../errores");
const { obtenerPool } = require("../../database/pool");
const repositorio = require("./auth.repository");

async function registrarEstudiante(datos, actor) {
  const pool = obtenerPool();
  const {
    nombre,
    apellido,
    cedula,
    correo,
    carrera,
    ciclo,
    captura_id,
  } = datos;

  const [porCedula, porCorreo] = await Promise.all([
    repositorio.buscarPorCedula(pool, cedula),
    repositorio.buscarPorCorreo(pool, correo),
  ]);

  if (porCedula) {
    throw new ErrorApi(409, "CONFLICTO", "La cédula ya está registrada");
  }
  if (porCorreo) {
    throw new ErrorApi(409, "CONFLICTO", "El correo ya está registrado");
  }

  let creado;
  try {
    creado = await repositorio.crearEstudiante(
      pool,
      { nombre, apellido, cedula, correo, carrera, ciclo },
      { id: captura_id, actor }
    );
  } catch (error) {
    if (error.codigo === "CAPTURA_INVALIDA") {
      throw new ErrorApi(400, "CAPTURA_INVALIDA", error.message);
    }
    if (error.codigo === "BIOMETRIA_NO_CONFIGURADA") {
      throw new ErrorApi(
        503,
        "BIOMETRIA_NO_CONFIGURADA",
        "Faltan las claves HMAC para asociar la referencia biométrica"
      );
    }
    // 23505 = unique_violation: cubre la carrera entre la consulta y la
    // inserción.
    if (error.code === "23505") {
      throw new ErrorApi(
        409,
        "CONFLICTO",
        "La cédula o el correo ya están registrados"
      );
    }
    throw error;
  }

  return {
    id: creado.usuarioId,
    nombre,
    apellido,
    cedula,
    correo,
    carrera,
    ciclo,
    tipo: "ESTUDIANTE",
    contrasena_temporal: creado.contrasenaTemporal,
  };
}

module.exports = { registrarEstudiante };
