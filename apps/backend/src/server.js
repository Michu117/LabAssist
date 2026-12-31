const crypto = require("node:crypto");
const http = require("node:http");
const app = require("./app");
const config = require("./config");
const { iniciarRecepcionMQTT } = require("./modules/biometria/biometria.service");
const { iniciarExpiracionReservas } = require("./modules/reservas/reservas.expiracion");
const { conectar } = require("./services/websocket.service");

try {
  crypto.createPublicKey(config.jwtPublicKey);
  if (config.authInternalKey.length < 32) throw new Error("AUTH_INTERNAL_KEY incompleta");
} catch {
  console.error("Configuración inválida: revisa JWT_PUBLIC_KEY y AUTH_INTERNAL_KEY (apps/auth, npm run generar:claves)");
  process.exit(1);
}

iniciarRecepcionMQTT();
iniciarExpiracionReservas();
const servidor = http.createServer(app);
conectar(servidor);
servidor.listen(config.port, () => {
  console.log(`API de LabAssist escuchando en http://localhost:${config.port}`);
});
