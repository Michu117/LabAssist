const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const mqtt = require("mqtt");
const request = require("supertest");
const { once } = require("node:events");

const basePrueba = process.env.BIOMETRIA_TEST_DATABASE_URL;
const brokerPrueba = process.env.BIOMETRIA_TEST_MQTT_URL;
const lector = "lector-prueba";
const lectorAjeno = "lector-otro-lab";
const claves = { [lector]: "12".repeat(32), [lectorAjeno]: "34".repeat(32) };
if (basePrueba || brokerPrueba) {
  const pg = new URL(basePrueba);
  const broker = new URL(brokerPrueba);
  if (!["postgres:", "postgresql:"].includes(pg.protocol) || pg.hostname !== "127.0.0.1"
    || !pg.port || pg.pathname !== "/labassist_biometria_test" || pg.search
    || broker.protocol !== "mqtt:" || broker.hostname !== "127.0.0.1" || !broker.port || broker.port === "1883") {
    throw new Error("La prueba requiere PostgreSQL y MQTT locales dedicados");
  }
  process.env.DATABASE_URL = basePrueba;
  process.env.MQTT_URL = brokerPrueba;
  process.env.MQTT_DEVICE_ID = lector;
  process.env.JWT_SECRET = "jwt-prueba-biometria";
  process.env.BIOMETRIA_CLAVES_JSON = JSON.stringify(claves);
  process.env.BIOMETRIA_HMAC_PLANTILLA = "ab".repeat(32);
  process.env.BIOMETRIA_HMAC_ASOCIACION = "cd".repeat(32);
}

const app = require("../src/app");
const referenciaBiometrica = require("../src/services/biometria.referencia");
const { obtenerPool, cerrarPool } = require("../src/database/pool");
const { ejecutarMigraciones } = require("../src/database/migrate");
const { iniciarRecepcionMQTT } = require("../src/modules/biometria/biometria.service");
const raiz = "/api/v1";
const prefijo = "labassist/biometria";
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(basePrueba && brokerPrueba ? describe : describe.skip)("Biometría sobre PostgreSQL y MQTT", () => {
  let db, cliente, backend, tecnico, otroTecnico, alumno, laboratorio, pc, pc2, captura, sesion, modo, reserva;
  const recibidos = [];
  let indice = 0;

  function autenticar(llamada, actor = tecnico) {
    return llamada.auth(jwt.sign({ sub: String(actor) }, process.env.JWT_SECRET), { type: "bearer" });
  }
  const post = (ruta, datos = {}, actor) => autenticar(request(app).post(raiz + ruta), actor).send(datos);
  const get = (ruta, actor) => autenticar(request(app).get(raiz + ruta), actor);
  async function huellaProtegida(id) {
    const { rows: [huella] } = await db.query(`SELECT h.*, encode(referencia_hmac,'hex') AS referencia_hmac,
      encode(asociacion_mac,'hex') AS asociacion_mac FROM huella_estudiante_protegida h WHERE usuario_id = $1`, [id]);
    return huella;
  }
  const firma = (topic, datos, clave) => crypto.createHmac("sha256", Buffer.from(clave, "hex"))
    .update(topic + "\n" + datos).digest("hex");

  async function emitir(operacion, campos, id = lector, clave = claves[id]) {
    const topic = `${prefijo}/${id}/eventos`;
    const datos = JSON.stringify({ operacion, dispositivo_id: id, ...campos });
    await cliente.publishAsync(topic, JSON.stringify({ datos, firma: firma(topic, datos, clave) }), { qos: 1 });
  }

  async function siguiente(operacion) {
    for (let intento = 0; intento < 100; intento++) {
      const encontrado = recibidos.slice(indice).findIndex((dato) => dato.operacion === operacion);
      if (encontrado >= 0) {
        indice += encontrado + 1;
        return recibidos[indice - 1];
      }
      await esperar(20);
    }
    throw new Error("MQTT no entregó " + operacion);
  }

  const presente = (id = lector, extra = {}) => emitir("ESTADO", {
    emitido_en: Date.now(), listo: true, slots_ocupados: [1],
    ...extra,
  }, id);

  async function crearTecnico(numero) {
    const correo = `tecnico-${numero}@example.test`;
    const { rows: [{ id }] } = await db.query(
      "INSERT INTO usuario (nombre, apellido, cedula, correo) VALUES ('Fixture', 'Técnico', $1, $2) RETURNING id",
      [String(numero).padStart(10, "0"), correo]
    );
    await db.query("INSERT INTO cuenta (usuario_id, cuenta, clave) VALUES ($1, $2, 'fixture')", [id, correo]);
    await db.query("INSERT INTO tecnico_docente VALUES ($1)", [id]);
    return id;
  }

  async function crearEstudiante(numero) {
    const correo = `alumno-${numero}@example.test`;
    const { rows: [{ id }] } = await db.query(
      "INSERT INTO usuario (nombre, apellido, cedula, correo) VALUES ('Fixture', 'Estudiante', $1, $2) RETURNING id",
      [String(numero).padStart(10, "0"), correo]
    );
    await db.query(
      "INSERT INTO cuenta (usuario_id, cuenta, clave, debe_cambiar_contrasena) VALUES ($1, $2, 'fixture', FALSE)",
      [id, correo]
    );
    await db.query("INSERT INTO estudiante (usuario_id, carrera, ciclo) VALUES ($1, 'Computación', '1')", [id]);
    return id;
  }

  beforeAll(async () => {
    db = obtenerPool();
    const { rows: [entorno] } = await db.query(
      "SELECT current_database() AS nombre, to_regclass('public.migracion') AS migracion"
    );
    if (entorno.nombre !== "labassist_biometria_test" || entorno.migracion) throw new Error("Base biométrica de prueba no vacía");
    await ejecutarMigraciones(db);
    tecnico = await crearTecnico(1);
    otroTecnico = await crearTecnico(2);
    const { body } = await post("/laboratorios", { codigo: "BIO", nombre: "Biometría", cantidad_computadoras: 2 });
    laboratorio = body.data.laboratorio.id;
    const otro = await post("/laboratorios", { codigo: "OTRO", nombre: "Otro", cantidad_computadoras: 1 });
    await db.query("INSERT INTO biometria_lector (id, laboratorio_id, capacidad) VALUES ($1,$2,6),($3,$4,6)",
      [lector, laboratorio, lectorAjeno, otro.body.data.laboratorio.id]);
    pc = (await get("/ocupacion/laboratorios/" + laboratorio)).body.data.computadoras[0].id;
    pc2 = (await get("/ocupacion/laboratorios/" + laboratorio)).body.data.computadoras[1].id;
    backend = iniciarRecepcionMQTT();
    await once(backend, "connect");
    cliente = mqtt.connect(brokerPrueba);
    await once(cliente, "connect");
    cliente.on("message", (topic, mensaje) => {
      const sobre = JSON.parse(mensaje.toString());
      const datos = JSON.parse(sobre.datos);
      if (firma(topic, sobre.datos, claves[datos.dispositivo_id]) === sobre.firma) recibidos.push(datos);
    });
    await cliente.subscribeAsync([prefijo + "/+/comandos", prefijo + "/+/respuestas"], { qos: 1 });
  }, 15000);

  afterAll(async () => {
    await Promise.all([cliente?.endAsync(true), backend?.endAsync(true)]);
    await cerrarPool();
  });

  test("asigna un slot libre, autentica resultados y vincula una captura de un solo uso al estudiante", async () => {
    expect((await post("/biometria/capturas")).status).toBe(503);
    await presente();
    await esperar(100);
    const solicitudes = await Promise.all([post("/biometria/capturas"), post("/biometria/capturas")]);
    expect(solicitudes.map((r) => r.status).sort()).toEqual([201, 409]);
    captura = solicitudes.find((r) => r.status === 201).body.data;
    expect(captura.slot).toBe(2);
    expect(await siguiente("ENROLAR")).toMatchObject({ captura_id: captura.captura_id, slot: 2, dispositivo_id: lector });
    const ruta = "/biometria/capturas/" + captura.captura_id;
    for (const [fase, instruccion] of [
      ["PRIMERA_HUELLA", "Coloca el primer dedo"],
      ["RETIRAR_DEDO", "Retira el dedo completamente"],
      ["SEGUNDA_HUELLA", "coloca el mismo dedo nuevamente"],
    ]) {
      await presente(lector, { captura_id: captura.captura_id, fase_captura: fase });
      await esperar(40);
      const consulta = await get(ruta);
      expect(consulta.body.data.captura.fase_captura).toBe(fase);
      expect(consulta.body.data.captura.instruccion).toContain(instruccion);
    }

    const resultado = { captura_id: captura.captura_id, slot: 2, resultado: "OK", plantilla: "AQIDBA==" };
    await emitir("RESULTADO_ENROLAR", resultado, lector, claves[lectorAjeno]);
    await esperar(100);
    expect((await get(ruta)).body.data.captura.estado).toBe("PENDIENTE");
    await emitir("RESULTADO_ENROLAR", { ...resultado, slot: 3 });
    expect(await siguiente("ACUSE_ENROLAR")).toMatchObject({ resultado: "RECHAZADO", slot: 3 });
    await emitir("RESULTADO_ENROLAR", resultado);
    expect(await siguiente("ACUSE_ENROLAR")).toMatchObject({ resultado: "ACEPTADO", slot: 2 });
    await emitir("RESULTADO_ENROLAR", resultado);
    expect(await siguiente("ACUSE_ENROLAR")).toMatchObject({ resultado: "ACEPTADO", slot: 2 });
    expect((await get(ruta, otroTecnico)).status).toBe(404);

    const datos = { nombre: "Ana", apellido: "Fixture", cedula: "0100000009", correo: "ana-fixture@unl.edu.ec",
      carrera: "Computación", ciclo: "1", captura_id: captura.captura_id };
    expect((await post("/auth/registro", datos, otroTecnico)).body.error.codigo).toBe("CAPTURA_INVALIDA");
    const registro = await post("/auth/registro", datos);
    expect(registro.status).toBe(201);
    alumno = registro.body.data.usuario.id;
    const huella = await huellaProtegida(alumno);
    expect(huella).toMatchObject({
      dispositivo_id: lector,
      slot: 2,
      estado: "ACTIVA",
      version: 1,
      referencia_version: 1,
      referencia_hmac: referenciaBiometrica.referenciaPlantilla(Buffer.from("AQIDBA==", "base64")),
    });
    expect(huella.asociacion_mac).toMatch(/^[a-f0-9]{64}$/);
    expect(huella).not.toHaveProperty("plantilla");
    expect(referenciaBiometrica.verificarAsociacion(huella)).toBe(true);
    expect((await db.query("SELECT 1 FROM huella_estudiante WHERE usuario_id=$1", [alumno])).rowCount).toBe(0);
    expect((await get(ruta)).body.data.captura.estado).toBe("USADA");
    await db.query("UPDATE cuenta SET debe_cambiar_contrasena = FALSE WHERE usuario_id = $1", [alumno]);

    const segunda = (await post("/biometria/capturas")).body.data;
    expect(await siguiente("ENROLAR")).toMatchObject({ captura_id: segunda.captura_id, slot: 3 });
    await emitir("RESULTADO_ENROLAR", { captura_id: segunda.captura_id, slot: 3, resultado: "ERROR", codigo: "SLOT_OCUPADO" });
    expect(await siguiente("ACUSE_ENROLAR")).toMatchObject({ resultado: "ACEPTADO" });
    expect((await get("/biometria/capturas/" + segunda.captura_id)).body.data.captura.estado).toBe("ERROR");

    const tercera = (await autenticar(request(app).post(raiz + "/biometria/capturas"))).body.data;
    expect(await siguiente("ENROLAR")).toMatchObject({ captura_id: tercera.captura_id, slot: 3 });
    await db.query("UPDATE biometria_captura_protegida SET expira_en = now() WHERE id = $1", [tercera.captura_id]);
    await emitir("RESULTADO_ENROLAR", { ...resultado, captura_id: tercera.captura_id, slot: 3 });
    expect(await siguiente("ACUSE_ENROLAR")).toMatchObject({ resultado: "RECHAZADO" });
    expect((await get("/biometria/capturas/" + tercera.captura_id)).body.data.captura.estado).toBe("EXPIRADA");
    const cuarta = (await post("/biometria/capturas")).body.data;
    expect(await siguiente("ENROLAR")).toMatchObject({ captura_id: cuarta.captura_id, slot: 3 });
  });

  test("autentica la huella y confirma una asignación de PC del kiosco una sola vez", async () => {
    await presente();
    await presente(lectorAjeno);
    await esperar(80);
    expect((await post("/biometria/identificacion")).status).toBe(409);
    const abierta = await post("/ocupacion/laboratorios/" + laboratorio + "/sesiones");
    sesion = abierta.body.data.sesion.id;
    expect((await post("/biometria/identificacion", { dispositivo_id: lectorAjeno })).status).toBe(409);
    const activar = await post("/biometria/identificacion");
    expect(activar.status).toBe(202);
    modo = activar.body.data.modo_id;
    expect(await siguiente("IDENTIFICAR")).toMatchObject({ modo_id: modo, dispositivo_id: lector });

    const { rows: [vinculo] } = await db.query(
      `SELECT m.lector_id, h.dispositivo_id, h.slot, h.estado
         FROM biometria_modo m LEFT JOIN huella_estudiante_protegida h
           ON h.dispositivo_id = m.lector_id AND h.slot = 2
        WHERE m.id = $1`, [modo]
    );
    expect(vinculo).toMatchObject({ lector_id: lector, dispositivo_id: lector, slot: 2, estado: "ACTIVA" });

    const original = await huellaProtegida(alumno);
    await db.query("UPDATE huella_estudiante_protegida SET asociacion_mac = $1 WHERE usuario_id = $2", [Buffer.alloc(32), alumno]);
    await emitir("IDENTIFICACION", { modo_id: modo, evento_id: "mac-invalida-0001", slot: 2 });
    expect(await siguiente("RESULTADO_ASISTENCIA"))
      .toMatchObject({ resultado: "RECHAZADA", codigo: "REFERENCIA_INVALIDA" });
    await db.query("UPDATE huella_estudiante_protegida SET asociacion_mac = decode($1,'hex') WHERE usuario_id = $2", [original.asociacion_mac, alumno]);
    expect((await post(`/biometria/huellas/${alumno}/revocar`)).status).toBe(200);
    await emitir("IDENTIFICACION", { modo_id: modo, evento_id: "revocada-hue-0001", slot: 2 });
    expect(await siguiente("RESULTADO_ASISTENCIA"))
      .toMatchObject({ resultado: "RECHAZADA", codigo: "REFERENCIA_REVOCADA" });
    await db.query("UPDATE huella_estudiante_protegida SET estado = 'ACTIVA', asociacion_mac = decode($1,'hex') WHERE usuario_id = $2", [original.asociacion_mac, alumno]);

    const evento = { modo_id: modo, evento_id: "autorizacion-0001", slot: 2 };
    await emitir("IDENTIFICACION", evento, lectorAjeno);
    expect(await siguiente("RESULTADO_ASISTENCIA")).toMatchObject({ codigo: "MODO_NO_VIGENTE" });
    await emitir("IDENTIFICACION", { ...evento, evento_id: "desconocida-0001", slot: 5 });
    expect(await siguiente("RESULTADO_ASISTENCIA")).toMatchObject({ codigo: "HUELLA_NO_REGISTRADA" });
    await emitir("IDENTIFICACION", evento, lector, claves[lectorAjeno]);
    await esperar(100);
    expect((await get(`/biometria/identificacion/${modo}?dispositivo_id=${lector}`)).body.data).toBeNull();

    await emitir("IDENTIFICACION", evento);
    await esperar(100);
    const kiosco = await get(`/biometria/identificacion/${modo}?dispositivo_id=${lector}`);
    expect(kiosco.body.data).toMatchObject({
      modo_id: modo,
      evento_id: evento.evento_id,
      estudiante: { nombre: "Ana", apellido: "Fixture" },
      computadoras: [{ id: pc }, { id: pc2 }],
    });
    expect(kiosco.body.data).not.toHaveProperty("huella");
    const macOriginal = await db.query(
      "SELECT encode(asociacion_mac,'hex') AS mac FROM huella_estudiante_protegida WHERE usuario_id=$1", [alumno]
    );
    await db.query("UPDATE huella_estudiante_protegida SET asociacion_mac=$1 WHERE usuario_id=$2", [Buffer.alloc(32), alumno]);
    const manipulada = await post("/biometria/asignaciones", {
      dispositivo_id: lector, modo_id: modo, evento_id: evento.evento_id, computadora_id: pc,
    });
    expect(manipulada.status).toBe(409);
    expect(manipulada.body.error.codigo).toBe("REFERENCIA_INVALIDA");
    expect((await db.query("SELECT 1 FROM reserva WHERE sesion_id=$1 AND estudiante_id=$2", [sesion, alumno])).rowCount).toBe(0);
    await db.query("UPDATE huella_estudiante_protegida SET asociacion_mac=decode($1,'hex') WHERE usuario_id=$2", [macOriginal.rows[0].mac, alumno]);
    const asignacion = await post("/biometria/asignaciones", {
      dispositivo_id: lector,
      modo_id: modo,
      evento_id: evento.evento_id,
      computadora_id: pc,
    });
    if (asignacion.status !== 201) console.info("respuesta de asignación kiosco:", asignacion.status, JSON.stringify(asignacion.body));
    expect(asignacion.status).toBe(201);
    const respuesta = await siguiente("RESULTADO_ASISTENCIA");
    expect(respuesta).toMatchObject({ resultado: "AUTORIZADA", evento_id: evento.evento_id });
    await emitir("IDENTIFICACION", evento);
    expect(await siguiente("RESULTADO_ASISTENCIA")).toEqual(respuesta);
    const { rows: [fila] } = await db.query(
      "SELECT id, asistencia_confirmada_en, (SELECT count(*) FROM biometria_identificacion WHERE lector_id = $2 AND evento_id = $3) AS eventos FROM reserva WHERE sesion_id = $1 AND estudiante_id = $4",
      [sesion, lector, evento.evento_id, alumno]
    );
    reserva = fila.id;
    expect(fila.asistencia_confirmada_en.toISOString()).toBe(respuesta.asistencia_en);
    expect(fila.eventos).toBe(1);
    expect((await get("/reservas/me/activa", alumno)).body.data.estado_pc).toBe("Ocupada");
    expect((await get("/ocupacion/laboratorios/" + laboratorio)).body.data.estadisticas)
      .toMatchObject({ reservadas: 0, ocupadas: 1, presentes: 1 });
    const final = await post(`/ocupacion/laboratorios/${laboratorio}/sesiones/${sesion}/finalizar`, { desocupado: true });
    expect(final.status).toBe(200);
    await emitir("IDENTIFICACION", { ...evento, evento_id: "sesion-cerrada-01" });
    expect(await siguiente("RESULTADO_ASISTENCIA")).toMatchObject({ resultado: "RECHAZADA", codigo: "MODO_NO_VIGENTE" });
  });

  test("rechaza identificaciones cuando vence el modo biométrico", async () => {
    await presente();
    await esperar(80);
    const abierta = await post("/ocupacion/laboratorios/" + laboratorio + "/sesiones");
    const nueva = abierta.body.data.sesion.id;
    const activar = await post("/biometria/identificacion");
    const nuevoModo = activar.body.data.modo_id;
    expect(await siguiente("IDENTIFICAR")).toMatchObject({ modo_id: nuevoModo });
    await db.query("UPDATE biometria_modo SET vence_en = now() - interval '1 second' WHERE id=$1", [nuevoModo]);
    await emitir("IDENTIFICACION", { modo_id: nuevoModo, evento_id: "reserva-vencida-01", slot: 2 });
    expect(await siguiente("RESULTADO_ASISTENCIA")).toMatchObject({ resultado: "RECHAZADA", codigo: "MODO_NO_VIGENTE" });
    expect((await db.query("SELECT 1 FROM reserva WHERE sesion_id=$1 AND estudiante_id=$2", [nueva, alumno])).rowCount).toBe(0);
  });

  test("reenrola conservando la referencia anterior hasta confirmar la nueva", async () => {
    await db.query("UPDATE biometria_captura_protegida SET expira_en = now() WHERE estado = 'PENDIENTE'");
    await presente();
    await esperar(80);
    const anterior = await huellaProtegida(alumno);
    const solicitud = await post(`/biometria/huellas/${alumno}/enrolar`);
    expect(solicitud.status).toBe(201);
    const nueva = solicitud.body.data;
    expect(await siguiente("ENROLAR")).toMatchObject({ captura_id: nueva.captura_id, slot: nueva.slot });
    await emitir("RESULTADO_ENROLAR", {
      captura_id: nueva.captura_id, slot: nueva.slot, resultado: "OK", plantilla: "BQYHCA==",
    });
    expect(await siguiente("ACUSE_ENROLAR")).toMatchObject({ resultado: "ACEPTADO" });
    expect(await huellaProtegida(alumno))
      .toMatchObject({ slot: anterior.slot, version: anterior.version });
    const confirmacion = await post(`/biometria/huellas/${alumno}/confirmar`, { captura_id: nueva.captura_id });
    expect(confirmacion.status).toBe(200);
    const actual = await huellaProtegida(alumno);
    expect(actual).toMatchObject({
      slot: nueva.slot,
      version: anterior.version + 1,
      enrolamiento_id: nueva.captura_id,
      estado: "ACTIVA",
      referencia_hmac: referenciaBiometrica.referenciaPlantilla(Buffer.from("BQYHCA==", "base64")),
    });
    expect(referenciaBiometrica.verificarAsociacion(actual)).toBe(true);
    expect((await post(`/biometria/huellas/${alumno}/confirmar`, { captura_id: nueva.captura_id })).status).toBe(400);
  });

  test("prefiere la referencia ACTIVA frente a una REVOCADA antigua del mismo lector y slot", async () => {
    await presente();
    await esperar(80);
    const activa = await huellaProtegida(alumno);
    expect(activa.estado).toBe("ACTIVA");
    const antiguo = await crearEstudiante(90);
    await db.query(
      `INSERT INTO huella_estudiante_protegida
         (usuario_id, dispositivo_id, slot, enrolamiento_id, referencia_hmac,
          referencia_version, asociacion_mac, asociacion_version, version, estado)
       VALUES ($1, $2, $3, $4, decode($5,'hex'), 1, decode($6,'hex'), 1, 1, 'REVOCADA')`,
      [antiguo, activa.dispositivo_id, activa.slot, "f".repeat(64), "e".repeat(64), "d".repeat(64)]
    );

    const { rows: [sesionAbierta] } = await db.query(
      "SELECT id FROM sesion_practica WHERE laboratorio_id = $1 AND estado = 'ABIERTA' ORDER BY id DESC LIMIT 1",
      [laboratorio]
    );
    let nuevaSesion = sesionAbierta?.id;
    if (!nuevaSesion) {
      const abierta = await post("/ocupacion/laboratorios/" + laboratorio + "/sesiones");
      nuevaSesion = abierta.body.data.sesion.id;
    }
    const activar = await post("/biometria/identificacion");
    expect(activar.status).toBe(202);
    const modoActual = activar.body.data.modo_id;
    expect(await siguiente("IDENTIFICAR")).toMatchObject({ modo_id: modoActual });
    const eventoId = "activa-vs-revocada-01";
    await emitir("IDENTIFICACION", { modo_id: modoActual, evento_id: eventoId, slot: activa.slot });
    await esperar(100);
    const kiosco = await get(`/biometria/identificacion/${modoActual}?dispositivo_id=${lector}`);
    expect(kiosco.body.data).toMatchObject({
      evento_id: eventoId,
      estudiante: { nombre: "Ana", apellido: "Fixture" },
    });
    expect((await post("/biometria/asignaciones", {
      dispositivo_id: lector, modo_id: modoActual, evento_id: eventoId, computadora_id: pc,
    })).status).toBe(201);
    expect(await siguiente("RESULTADO_ASISTENCIA"))
      .toMatchObject({ resultado: "AUTORIZADA", evento_id: eventoId });
  });
});
