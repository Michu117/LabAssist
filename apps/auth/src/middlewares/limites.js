const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const ErrorApi = require("../errores");

const VENTANA_MS = 15 * 60 * 1000;

function limitar(limite, clave, opciones = {}) {
  return rateLimit({
    windowMs: VENTANA_MS,
    limit: limite,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: clave,
    handler: (req, res, next) => next(new ErrorApi(
      429, "DEMASIADOS_INTENTOS", "Demasiados intentos. Espera unos minutos y vuelve a intentarlo."
    )),
    ...opciones,
  });
}

const porIp = (req) => ipKeyGenerator(req.ip);
// La universidad puede salir por una sola IP: el límite estricto combina IP y
// correo para que los fallos de una persona no bloqueen a las demás.
const porCorreo = (req) => `${ipKeyGenerator(req.ip)}|${req.body.correo}`;
const soloFallos = {
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
};

module.exports = {
  limitesLogin: () => [limitar(10, porCorreo, soloFallos), limitar(200, porIp, soloFallos)],
  limitesRecuperacion: () => [limitar(5, porCorreo), limitar(100, porIp)],
  limitesRestablecer: () => [limitar(50, porIp)],
  limitesCambio: () => [limitar(10, (req) => `usuario|${req.usuarioId}`, soloFallos)],
};
