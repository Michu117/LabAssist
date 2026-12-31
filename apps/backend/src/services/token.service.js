const jwt = require("jsonwebtoken");
const config = require("../config");
const { obtenerPool } = require("../database/pool");
const { buscarUsuarioPorId } = require("../modules/usuarios/usuarios.repository");

// Verifica un token emitido por el servicio de autenticación y consulta en la
// base local que el usuario exista y su tipo; así, un usuario eliminado pierde el
// acceso de inmediato y no hace falta llamar a otro servicio en cada petición.
async function usuarioDelToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, config.jwtPublicKey, {
      algorithms: ["RS256"], issuer: config.jwtIssuer, audience: config.jwtAudience,
    });
  } catch {
    return null;
  }
  const usuario = await buscarUsuarioPorId(obtenerPool(), Number(payload.sub));
  return usuario && {
    ...usuario,
    debe_cambiar_contrasena: payload.debe_cambiar_contrasena === true,
  };
}

module.exports = { usuarioDelToken };
