// Sustituye al servicio de autenticación en las pruebas del backend. Debe
// requerirse antes que src/app, porque prepara las variables de entorno.
const crypto = require("node:crypto");
const http = require("node:http");
const jwt = require("jsonwebtoken");

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
process.env.JWT_PUBLIC_KEY = publicKey;
process.env.AUTH_INTERNAL_KEY = "clave-interna-de-pruebas-de-labassist";

const conCambioPendiente = new Set();
const exigirCambio = (usuarioId) => conCambioPendiente.add(Number(usuarioId));

function firmarToken(usuarioId, opciones = {}) {
  return jwt.sign(
    { debe_cambiar_contrasena: conCambioPendiente.has(Number(usuarioId)) },
    opciones.clave ?? privateKey,
    {
      algorithm: "RS256", subject: String(usuarioId), expiresIn: "1h",
      issuer: "labassist-auth", audience: "labassist", ...opciones.jwt,
    }
  );
}

// Doble en memoria de la API interna de cuentas. `fallar` simula cortes:
// "antes" no guarda nada; "despues" guarda la cuenta y pierde la respuesta.
async function iniciarAuthDoble() {
  const cuentas = new Map();
  const doble = { cuentas, fallar: null };
  const servidor = http.createServer(async (req, res) => {
    let texto = "";
    for await (const parte of req) texto += parte;
    const cuerpo = texto ? JSON.parse(texto) : {};
    const responder = (status, data = {}) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(status < 400 ? { ok: true, data } : { ok: false, error: { codigo: "X" } }));
    };
    if (req.headers.authorization !== `Bearer ${process.env.AUTH_INTERNAL_KEY}`) return responder(401);
    const fallo = req.method === "DELETE" && doble.fallar === "despues" ? null : doble.fallar;
    if (fallo === "antes") return responder(500);
    const id = Number(new URL(req.url, "http://x").pathname.split("/")[4]);
    const correoUsado = [...cuentas].some(([otro, c]) => c.correo === cuerpo.correo && otro !== id);
    if (req.method === "GET") {
      return responder(200, { cuentas: [...cuentas].map(([usuario_id, c]) => ({ usuario_id, ...c })) });
    }
    if (req.method === "POST") {
      if (correoUsado || cuentas.has(cuerpo.usuario_id)) return responder(409);
      const { usuario_id, ...datos } = cuerpo;
      cuentas.set(usuario_id, { ...datos, creada_en: new Date() });
      if (fallo === "despues") return req.socket.destroy();
      return responder(201, cuerpo.contrasena ? {} : { contrasena_temporal: "temporal-de-prueba" });
    }
    if (req.method === "PATCH") {
      if (!cuentas.has(id)) return responder(404);
      if (correoUsado) return responder(409);
      cuentas.get(id).correo = cuerpo.correo;
      return responder(200);
    }
    cuentas.delete(id);
    return responder(200);
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  // La configuración ya puede estar cargada, por lo que se actualiza el objeto.
  require("../../src/config").authUrl = `http://127.0.0.1:${servidor.address().port}`;
  doble.cerrar = () => new Promise((resolve) => { servidor.close(resolve); servidor.closeAllConnections(); });
  return doble;
}

module.exports = { exigirCambio, firmarToken, iniciarAuthDoble };
