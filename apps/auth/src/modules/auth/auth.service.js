const crypto = require("node:crypto");
const bcrypt = require("bcrypt");
const config = require("../../config");
const ErrorApi = require("../../errores");
const { obtenerPool } = require("../../database/pool");
const cuentas = require("../cuentas/cuentas.repository");
const recuperacion = require("./recuperacion.repository");
const { emitirToken } = require("../../services/token.service");
const { enviarCorreoRecuperacion } = require("../../services/gmail.service");

const COSTO_BCRYPT = 10;
// Se compara contra este hash cuando el correo no existe, para que la respuesta
// tarde lo mismo y no revele qué correos están registrados.
const HASH_SEÑUELO = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), COSTO_BCRYPT);

async function iniciarSesion({ correo, contrasena }) {
  const cuenta = await cuentas.buscarPorCorreo(obtenerPool(), correo);
  const coincide = await bcrypt.compare(contrasena, cuenta?.clave ?? HASH_SEÑUELO);
  if (!cuenta || !coincide) {
    throw new ErrorApi(401, "CREDENCIALES", "Credenciales de acceso inválidas");
  }
  if (cuenta.tipo !== "TECNICO_DOCENTE") {
    throw new ErrorApi(403, "LOGIN_ESTUDIANTE_NO_DISPONIBLE", "El acceso estudiantil se realiza mediante huella");
  }
  return {
    token: emitirToken(cuenta),
    usuario: {
      id: cuenta.usuario_id,
      correo: cuenta.correo,
      tipo: cuenta.tipo,
      debe_cambiar_contrasena: cuenta.debe_cambiar_contrasena,
    },
  };
}

// Devuelve un token nuevo porque el anterior puede exigir el cambio de contraseña.
async function cambiarContrasena(usuarioId, datos) {
  const pool = obtenerPool();
  const cuenta = await cuentas.buscarPorUsuario(pool, usuarioId);
  if (!cuenta || !(await bcrypt.compare(datos.contrasena_actual, cuenta.clave))) {
    throw new ErrorApi(401, "CREDENCIALES", "La contraseña actual es incorrecta");
  }
  await cuentas.cambiarClave(pool, usuarioId, await bcrypt.hash(datos.contrasena, COSTO_BCRYPT));
  return { token: emitirToken({ ...cuenta, debe_cambiar_contrasena: false }) };
}

const calcularHash = (token) => crypto.createHash("sha256").update(token).digest("hex");

async function solicitarRecuperacion({ correo }) {
  const pool = obtenerPool();
  // No revelamos si el correo existe en el sistema.
  const respuesta = { mensaje: "Si el correo está registrado, recibirás un enlace de recuperación." };
  const cuenta = await cuentas.buscarPorCorreo(pool, correo);
  if (!cuenta) return respuesta;

  const token = crypto.randomBytes(32).toString("hex");
  await recuperacion.guardar(pool, cuenta.usuario_id, calcularHash(token));
  const enlace = new URL("/restablecer-contrasena", config.frontendUrl);
  enlace.searchParams.set("token", token);
  await enviarCorreoRecuperacion(correo, enlace.toString());
  return respuesta;
}

async function restablecerContrasena({ token, contrasena }) {
  const pool = obtenerPool();
  const hash = calcularHash(token);
  if (!(await recuperacion.vigente(pool, hash))
    || !(await recuperacion.utilizar(pool, hash, await bcrypt.hash(contrasena, COSTO_BCRYPT)))) {
    throw new ErrorApi(400, "TOKEN_INVALIDO", "El enlace de recuperación es inválido o ha expirado");
  }
  return { mensaje: "Contraseña actualizada correctamente. Ya puedes iniciar sesión." };
}

module.exports = { iniciarSesion, cambiarContrasena, solicitarRecuperacion, restablecerContrasena };
