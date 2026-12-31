const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const config = require("../config");

const opciones = { issuer: config.jwtIssuer, audience: config.jwtAudience };

// Solo este servicio tiene la clave privada; los demás verifican con la pública.
function emitirToken(cuenta) {
  return jwt.sign(
    { debe_cambiar_contrasena: cuenta.debe_cambiar_contrasena },
    config.jwtPrivateKey,
    { ...opciones, algorithm: "RS256", subject: String(cuenta.usuario_id), expiresIn: config.jwtExpiresIn }
  );
}

let clavePublica;
function verificarToken(token) {
  clavePublica ??= crypto.createPublicKey(config.jwtPrivateKey);
  return jwt.verify(token, clavePublica, { ...opciones, algorithms: ["RS256"] });
}

module.exports = { emitirToken, verificarToken };
