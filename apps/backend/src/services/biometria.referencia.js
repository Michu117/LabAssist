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

function referenciaBase64(plantilla) {
  const bytes = Buffer.from(plantilla, "base64");
  try {
    if (!bytes.length || bytes.toString("base64") !== plantilla) return null;
    return referenciaPlantilla(bytes);
  } finally {
    bytes.fill(0);
  }
}

function macCaptura(datos, version = VERSION) {
  if (!versionValida(version) || !versionValida(datos.referencia_version)) {
    throw new RangeError("Versión de captura no admitida");
  }
  const canonico = JSON.stringify([
    "captura", version, datos.id, datos.dispositivo_id, Number(datos.slot),
    String(datos.creada_por), datos.estudiante_id == null ? null : String(datos.estudiante_id),
    new Date(datos.expira_en).toISOString(), datos.referencia_hmac, Number(datos.referencia_version),
  ]);
  return crypto.createHmac("sha256", leerClave(CLAVE_ASOCIACION))
    .update(`labassist/captura/v${version}\n`).update(canonico).digest("hex");
}

function capturaValida(datos) {
  if (!/^[a-f0-9]{64}$/.test(datos?.captura_mac ?? "")) return false;
  try {
    const esperado = Buffer.from(macCaptura(datos, Number(datos.captura_mac_version)), "hex");
    const recibido = Buffer.from(String(datos.captura_mac), "hex");
    return recibido.length === esperado.length && crypto.timingSafeEqual(recibido, esperado);
  } catch {
    return false;
  }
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
  referenciaBase64,
  macCaptura,
  capturaValida,
  serializarAsociacion,
  firmarAsociacion,
  verificarAsociacion,
};
