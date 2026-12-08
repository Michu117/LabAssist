const crypto = require("node:crypto");

const VERSION = 1;
const VERSIONES = new Set([VERSION]);
const CLAVE_PLANTILLA = "BIOMETRIA_HMAC_PLANTILLA";
const CLAVE_ASOCIACION = "BIOMETRIA_HMAC_ASOCIACION";
const PROPOSITO_PLANTILLA = (version) => `labassist/plantilla/v${version}`;
const PROPOSITO_ASOCIACION = (version) => `labassist/asociacion/v${version}`;

function versionValida(version) {
  return Number.isInteger(Number(version)) && VERSIONES.has(Number(version));
}

function leerClave(nombre) {
  const valor = process.env[nombre] || "";
  if (!/^[a-f0-9]{64}$/.test(valor)) {
    const error = new Error(`Falta ${nombre} con 64 dígitos hexadecimales`);
    error.codigo = "BIOMETRIA_NO_CONFIGURADA";
    throw error;
  }
  return Buffer.from(valor, "hex");
}

function disponibles() {
  try {
    leerClave(CLAVE_PLANTILLA);
    leerClave(CLAVE_ASOCIACION);
    return true;
  } catch {
    return false;
  }
}

function referenciaPlantilla(bytes, version = VERSION) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new TypeError("La plantilla debe ser un Buffer no vacío");
  }
  if (!versionValida(version)) throw new RangeError("Versión de referencia no admitida");
  return crypto
    .createHmac("sha256", leerClave(CLAVE_PLANTILLA))
    .update(`${PROPOSITO_PLANTILLA(version)}\n`)
    .update(bytes)
    .digest("hex");
}

function serializarAsociacion(datos) {
  return JSON.stringify([
    "asociacion",
    String(datos.usuario_id),
    datos.dispositivo_id,
    Number(datos.slot),
    datos.enrolamiento_id,
    datos.referencia_hmac,
    Number(datos.referencia_version),
    Number(datos.version),
    Number(datos.asociacion_version),
    datos.estado,
  ]);
}

function firmarAsociacion(datos, asociacionVersion = VERSION) {
  if (!versionValida(asociacionVersion)) throw new RangeError("Versión de asociación no admitida");
  const mensaje = serializarAsociacion({ ...datos, asociacion_version: asociacionVersion });
  return {
    asociacion_mac: crypto
      .createHmac("sha256", leerClave(CLAVE_ASOCIACION))
      .update(`${PROPOSITO_ASOCIACION(asociacionVersion)}\n`)
      .update(mensaje)
      .digest("hex"),
    asociacion_version: asociacionVersion,
    canonico: mensaje,
  };
}

function verificarAsociacion(datos) {
  if (!datos?.asociacion_mac || !versionValida(datos.asociacion_version)) return false;
  let esperado;
  try {
    const mensaje = serializarAsociacion(datos);
    esperado = crypto
      .createHmac("sha256", leerClave(CLAVE_ASOCIACION))
      .update(`${PROPOSITO_ASOCIACION(Number(datos.asociacion_version))}\n`)
      .update(mensaje)
      .digest();
  } catch {
    return false;
  }
  const recibido = Buffer.from(String(datos.asociacion_mac), "hex");
  return recibido.length === esperado.length && crypto.timingSafeEqual(recibido, esperado);
}

module.exports = {
  VERSION,
  disponibles,
  referenciaPlantilla,
  serializarAsociacion,
  firmarAsociacion,
  verificarAsociacion,
};
