const ErrorApi = require("../errores");
const { usuarioDelToken } = require("../services/token.service");

async function autenticar(req, res, next) {
  const [esquema, token] = (req.headers.authorization || "").split(" ");
  try {
    const usuario = esquema === "Bearer" && token ? await usuarioDelToken(token) : null;
    if (!usuario) {
      throw new ErrorApi(401, "AUTENTICACION", "Se requiere un token de acceso válido");
    }
    req.usuario = usuario;
    return next();
  } catch (error) {
    return next(error);
  }
}

function soloTecnicoDocente(req, res, next) {
  if (!req.usuario || req.usuario.tipo !== "TECNICO_DOCENTE") {
    return next(
      new ErrorApi(403, "PROHIBIDO", "No tienes permiso para realizar esta acción")
    );
  }
  return next();
}

function sinCambioObligatorio(req, res, next) {
  if (req.usuario?.debe_cambiar_contrasena) {
    return next(
      new ErrorApi(
        403,
        "CAMBIO_CONTRASENA_OBLIGATORIO",
        "Debes cambiar tu contraseña antes de continuar"
      )
    );
  }
  return next();
}

module.exports = { autenticar, soloTecnicoDocente, sinCambioObligatorio };
