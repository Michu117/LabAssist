const crypto = require("node:crypto");
const config = require("../config");
const ErrorApi = require("../errores");
const { verificarToken } = require("../services/token.service");

function noAutorizado() {
  return new ErrorApi(401, "AUTENTICACION", "Se requiere un token de acceso válido");
}

function leerBearer(req) {
  const [esquema, token] = (req.headers.authorization || "").split(" ");
  return esquema === "Bearer" ? token : undefined;
}

function autenticar(req, res, next) {
  try {
    req.usuarioId = Number(verificarToken(leerBearer(req)).sub);
    return next();
  } catch {
    return next(noAutorizado());
  }
}

const resumen = (valor) => crypto.createHash("sha256").update(valor).digest();

// La API interna solo la usa el backend de LabAssist, con una clave compartida.
function soloServicioInterno(req, res, next) {
  const recibida = leerBearer(req);
  if (!recibida || !config.internalKey
    || !crypto.timingSafeEqual(resumen(recibida), resumen(config.internalKey))) {
    return next(noAutorizado());
  }
  return next();
}

module.exports = { autenticar, soloServicioInterno };
