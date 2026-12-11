const { randomInt } = require("node:crypto");
const { setTimeout: esperar } = require("node:timers/promises");

const api = process.env.HU07_API_URL || "http://127.0.0.1:54000/api/v1";
const token = process.env.HU07_TOKEN_PRUEBA;
const dispositivo = process.env.MQTT_DEVICE_ID;

async function peticion(ruta, datos) {
  const comienzo = performance.now();
  const res = await fetch(api + ruta, {
    method: datos ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: datos ? JSON.stringify(datos) : undefined,
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  const cuerpo = await res.json();
  return { status: res.status, ms: performance.now() - comienzo, data: cuerpo.data, codigo: cuerpo.error?.codigo };
}

async function probar() {
  if (!token || !dispositivo || process.env.HU07_INTERVENCION_FISICA !== "confirmada") {
    throw new Error("Configura el Técnico Docente y lector de prueba y confirma la intervención física.");
  }
  const desde = performance.now();
  const inicio = await peticion("/biometria/capturas", { dispositivo_id: dispositivo });
  if (inicio.status !== 201) throw new Error(`Activación HTTP ${inicio.status} (${inicio.codigo ?? "sin código"})`);
  console.log(`Activación HTTP ${inicio.status}: ${inicio.ms.toFixed(1)} ms. Sigue las instrucciones del kiosco/lector.`);
  const id = inicio.data.captura_id;
  const plazo = Math.min(Date.parse(inicio.data.expira_en), Date.now() + 90_000);
  while (Date.now() < plazo) {
    const consulta = await peticion(`/biometria/capturas/${id}`);
    if (consulta.status !== 200) throw new Error(`Consulta HTTP ${consulta.status}`);
    const captura = consulta.data.captura;
    if (captura.estado === "COMPLETADA") {
      console.log(`Captura completada tras ${(performance.now() - desde).toFixed(1)} ms (incluye espera y sondeo).`);
      const numero = randomInt(100_000_000, 999_999_999);
      const alta = await peticion("/auth/registro", {
        nombre: "Fixture", apellido: "Prueba", cedula: `0${numero}`,
        correo: `hu07-prueba-${numero}@unl.edu.ec`, carrera: "Computación", ciclo: "1", captura_id: id,
      });
      console.log(`Alta HTTP ${alta.status}: ${alta.ms.toFixed(1)} ms; extremo a extremo: ${(performance.now() - desde).toFixed(1)} ms.`);
      if (alta.status !== 201 || alta.ms >= 2000) throw new Error("Alta fuera del criterio HTTP de HU-07");
      console.log("Este guion no observa ni acredita la purga del buffer interno del AS608.");
      return;
    }
    if (captura.estado === "ERROR") throw new Error(`El lector rechazó la captura (${captura.error_mensaje})`);
    if (captura.estado !== "PENDIENTE") throw new Error(`Captura terminó en estado ${captura.estado}`);
    await esperar(200);
  }
  throw new Error("El lector no completó la captura dentro del plazo del ensayo");
}

probar().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
