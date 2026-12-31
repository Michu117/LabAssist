const { WebSocketServer } = require("ws");
const jwt = require("jsonwebtoken");
const config = require("../config");
const { obtenerPool } = require("../database/pool");
const { buscarUsuarioPorId } = require("../modules/auth/auth.repository");

let servidor;

async function autenticarProtocolo(request) {
  const token = new URL(request.url, "http://localhost").searchParams.get("token");
  if (!token || !config.jwtSecret) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const usuario = await buscarUsuarioPorId(obtenerPool(), Number(payload.sub));
    return usuario?.tipo === "TECNICO_DOCENTE" ? usuario : null;
  } catch {
    return null;
  }
}

function conectar(httpServer) {
  servidor = new WebSocketServer({ noServer: true });
  httpServer.on("upgrade", async (request, socket, head) => {
    if (!request.url?.startsWith("/ws/kiosco")) {
      socket.destroy();
      return;
    }
    const usuario = await autenticarProtocolo(request);
    if (!usuario) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    servidor.handleUpgrade(request, socket, head, (ws) => {
      ws.usuario = usuario;
      servidor.emit("connection", ws, request);
    });
  });
  servidor.on("connection", (ws) => {
    ws.on("message", (mensaje) => {
      try {
        const dato = JSON.parse(mensaje.toString());
        if (dato.tipo === "SUSCRIBIR_MODO" && /^[a-f0-9]{64}$/.test(dato.modo_id)) {
          ws.modoId = dato.modo_id;
        }
      } catch {
        // Ignora mensajes que no pertenecen al protocolo del kiosco.
      }
    });
  });
  return servidor;
}

function publicar(evento) {
  if (!servidor) return;
  const mensaje = JSON.stringify(evento);
  servidor.clients.forEach((cliente) => {
    if (cliente.readyState === 1 && cliente.modoId === evento.modo_id) cliente.send(mensaje);
  });
}

module.exports = { conectar, publicar };
