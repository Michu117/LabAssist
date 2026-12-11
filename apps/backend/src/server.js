const http = require("node:http");
const app = require("./app");
const config = require("./config");
const { iniciarRecepcionMQTT } = require("./modules/biometria/biometria.service");
const { iniciarExpiracionReservas } = require("./modules/reservas/reservas.expiracion");
const { conectar } = require("./services/websocket.service");

iniciarRecepcionMQTT();
iniciarExpiracionReservas();
const servidor = http.createServer(app);
conectar(servidor);
servidor.listen(config.port, () => {
  console.log(`API de LabAssist escuchando en http://localhost:${config.port}`);
});
