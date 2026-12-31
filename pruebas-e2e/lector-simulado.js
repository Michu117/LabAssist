// Simula el ESP32 + AS608 según docs/api/contrato-mqtt-biometria.md: firma los
// mensajes, informa su presencia, enrola y reconoce huellas por slot.
const crypto = require("node:crypto");
const mqtt = require("mqtt");

const PREFIJO = "labassist/biometria";

async function crearLector({ url, id, clave }) {
  const cliente = await mqtt.connectAsync(url);
  const recibidos = [];
  const esperas = new Set();
  const ocupados = new Set();
  const firmar = (topico, datos) => crypto
    .createHmac("sha256", Buffer.from(clave, "hex")).update(`${topico}\n${datos}`).digest("hex");

  cliente.on("message", (topico, mensaje) => {
    const { datos, firma } = JSON.parse(mensaje.toString());
    if (firmar(topico, datos) !== firma) return;
    recibidos.push(JSON.parse(datos));
    esperas.forEach((revisar) => revisar());
  });
  await cliente.subscribeAsync([`${PREFIJO}/${id}/comandos`, `${PREFIJO}/${id}/respuestas`], { qos: 1 });

  async function emitir(operacion, campos) {
    const topico = `${PREFIJO}/${id}/eventos`;
    const datos = JSON.stringify({ operacion, dispositivo_id: id, ...campos });
    await cliente.publishAsync(topico, JSON.stringify({ datos, firma: firmar(topico, datos) }), { qos: 1 });
  }

  function siguiente(operacion, plazo = 5000) {
    return new Promise((resolve, reject) => {
      const revisar = () => {
        const indice = recibidos.findIndex((dato) => dato.operacion === operacion);
        if (indice < 0) return;
        clearTimeout(limite);
        esperas.delete(revisar);
        resolve(recibidos.splice(indice, 1)[0]);
      };
      const limite = setTimeout(() => {
        esperas.delete(revisar);
        reject(new Error(`El lector no recibió ${operacion}`));
      }, plazo);
      esperas.add(revisar);
      revisar();
    });
  }

  const presente = (extra = {}) => emitir("ESTADO", {
    emitido_en: Date.now(), listo: true, slots_ocupados: [...ocupados], ...extra,
  });

  return {
    emitir, siguiente, presente,
    // Atiende la orden ENROLAR pendiente como lo haría el sensor.
    async enrolar(plantilla) {
      const orden = await siguiente("ENROLAR");
      await emitir("RESULTADO_ENROLAR", {
        captura_id: orden.captura_id, slot: orden.slot, resultado: "OK",
        plantilla: Buffer.from(plantilla).toString("base64"),
      });
      const acuse = await siguiente("ACUSE_ENROLAR");
      if (acuse.resultado === "ACEPTADO") ocupados.add(orden.slot);
      return { orden, acuse };
    },
    cerrar: () => cliente.endAsync(true),
  };
}

module.exports = { crearLector };
