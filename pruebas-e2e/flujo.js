// Recorre LabAssist como caja negra. Devuelve una traza normalizada (sin fechas,
// tokens ni identificadores aleatorios) para comparar dos despliegues.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { WebSocket } = require("ws");

const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizar(valor, clave = "") {
  if (Array.isArray(valor)) return valor.map((v) => normalizar(v, clave));
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor)
      .filter(([k]) => k !== "token")
      .map(([k, v]) => [k, normalizar(v, k)]));
  }
  if (clave === "contrasena_temporal") return "<clave>";
  if (typeof valor === "number" && /minutos|horas|segundos|duracion|tiempo/i.test(clave)) return "<duracion>";
  if (typeof valor !== "string") return valor;
  return valor
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})/g, "<fecha>")
    .replace(/\b[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g, "<uuid>")
    .replace(/\b[0-9a-f]{64}\b/g, "<hex64>")
    .replace(/\b\d{2}:\d{2}(:\d{2})?\b/g, "<hora>");
}

async function recorrer({ api, auth, lector, firmar, correos, semilla }) {
  const traza = [];
  const separado = Boolean(auth);
  const servicioAuth = auth || api;

  async function llamar(metodo, url, { token, cuerpo, encabezados } = {}) {
    const respuesta = await fetch(url, {
      method: metodo,
      headers: {
        ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...encabezados,
      },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const tipo = respuesta.headers.get("content-type") || "";
    return {
      status: respuesta.status,
      tipo,
      body: tipo.includes("json") ? await respuesta.json() : Buffer.from(await respuesta.arrayBuffer()),
    };
  }

  function anotar(paso, respuesta, esperado) {
    traza.push({
      paso, status: respuesta.status,
      body: Buffer.isBuffer(respuesta.body) ? `<${respuesta.tipo}>` : normalizar(respuesta.body),
    });
    assert.equal(respuesta.status, esperado,
      `${paso}: se esperaba ${esperado} y llegó ${respuesta.status} ${JSON.stringify(respuesta.body)}`);
    return respuesta.body?.data;
  }
  const pedir = async (paso, metodo, ruta, esperado, opciones) =>
    anotar(paso, await llamar(metodo, api + ruta, opciones), esperado);

  // Con auth separado el nombre y apellido los aporta el backend, como hace el frontend.
  async function entrar(paso, correo, contrasena, esperado = 200) {
    const login = await llamar("POST", `${servicioAuth}/auth/login`, { cuerpo: { correo, contrasena } });
    if (separado && login.status === 200) {
      const sesion = await llamar("GET", `${api}/usuarios/me/sesion`, { token: login.body.data.token });
      assert.equal(sesion.status, 200, `${paso}: sesión ${JSON.stringify(sesion.body)}`);
      login.body.data.usuario = sesion.body.data.usuario;
    }
    return anotar(paso, login, esperado);
  }
  async function cambiarClave(paso, token, cuerpo, esperado = 200) {
    const r = await llamar("PATCH",
      separado ? `${auth}/auth/contrasena` : `${api}/usuarios/me/contrasena`, { token, cuerpo });
    const data = anotar(paso, r, esperado);
    return data?.token || token;
  }

  // --- Acceso ---
  await pedir("salud", "GET", "/salud", 200);
  await pedir("sin token", "GET", "/usuarios/me", 401);
  await pedir("token basura", "GET", "/usuarios/me", 401, { token: "no-es-un-jwt" });
  await entrar("login clave incorrecta", semilla.correo, "Incorrecta123", 401);
  await entrar("login desconocido", "nadie@unl.edu.ec", "Segura123", 401);
  await entrar("login correo externo", "ana@gmail.com", "Segura123", 400);
  const admin = await entrar("login técnico", semilla.correo.toUpperCase(), semilla.clave);
  const token = admin.token;
  const alterado = token.slice(0, -4) + (token.endsWith("AAAA") ? "BBBB" : "AAAA");
  await pedir("token alterado", "GET", "/usuarios/me", 401, { token: alterado });
  await pedir("perfil", "GET", "/usuarios/me", 200, { token });
  await pedir("editar perfil", "PATCH", "/usuarios/me", 200, { token, cuerpo: { nombre: "Tecnica" } });
  await pedir("perfil no acepta correo", "PATCH", "/usuarios/me", 400, { token, cuerpo: { correo: "x@unl.edu.ec" } });

  // --- Administración de técnicos ---
  const nuevo = {
    nombre: "Rosa", apellido: "Vega", cedula: "1000000008", correo: "rosa.vega@unl.edu.ec",
    contrasena: "Segura123", confirmar_contrasena: "Segura123",
  };
  const rosa = (await pedir("crear técnico", "POST", "/usuarios", 201, { token, cuerpo: nuevo })).usuario;
  await pedir("cédula duplicada", "POST", "/usuarios", 409, { token, cuerpo: { ...nuevo, correo: "otra@unl.edu.ec" } });
  await pedir("correo duplicado", "POST", "/usuarios", 409, { token, cuerpo: { ...nuevo, cedula: "1000000099" } });
  let sesionRosa = await entrar("login técnico nuevo", nuevo.correo, nuevo.contrasena);
  await cambiarClave("clave actual incorrecta", sesionRosa.token, {
    contrasena_actual: "Incorrecta123", contrasena: "Nueva12345", confirmar_contrasena: "Nueva12345",
  }, 401);
  await cambiarClave("claves que no coinciden", sesionRosa.token, {
    contrasena_actual: "Segura123", contrasena: "Nueva12345", confirmar_contrasena: "Otra12345",
  }, 400);
  await cambiarClave("cambiar clave", sesionRosa.token, {
    contrasena_actual: "Segura123", contrasena: "Nueva12345", confirmar_contrasena: "Nueva12345",
  });
  await entrar("clave anterior", nuevo.correo, "Segura123", 401);
  sesionRosa = await entrar("clave nueva", nuevo.correo, "Nueva12345");

  // --- Recuperación de contraseña ---
  const olvido = async (paso, correo, esperado = 200) => anotar(paso,
    await llamar("POST", `${servicioAuth}/auth/forgot-password`, { cuerpo: { correo } }), esperado);
  const restablecer = async (paso, enlace, contrasena, esperado) => anotar(paso,
    await llamar("POST", `${servicioAuth}/auth/reset-password`, {
      cuerpo: { token: enlace, contrasena, confirmar_contrasena: contrasena },
    }), esperado);
  await olvido("recuperar desconocido", "nadie@unl.edu.ec");
  assert.equal(fs.existsSync(correos), false, "no debe salir correo a desconocidos");
  await olvido("recuperar", nuevo.correo);
  const correo = JSON.parse(fs.readFileSync(correos, "utf8").trim().split("\n").at(-1));
  assert.match(correo, /To: rosa\.vega@unl\.edu\.ec/);
  const enlace = /\/restablecer-contrasena\?token=([a-f0-9]{64})/.exec(correo)[1];
  await restablecer("restablecer con token falso", "0".repeat(64), "Final12345", 400);
  await restablecer("restablecer", enlace, "Final12345", 200);
  await restablecer("enlace de un solo uso", enlace, "Otra123456", 400);
  sesionRosa = await entrar("login tras restablecer", nuevo.correo, "Final12345");

  // --- Laboratorio y lector ---
  const lab = (await pedir("crear laboratorio", "POST", "/laboratorios", 201, {
    token, cuerpo: { codigo: "LAB-1", nombre: "Redes", cantidad_computadoras: 3 },
  })).laboratorio;
  await pedir("crear lector", "POST", "/laboratorios/lectores", 201, {
    token, cuerpo: { id: lector.id, capacidad: 10, laboratorio_id: lab.id },
  });
  await pedir("listar laboratorios", "GET", "/laboratorios", 200, { token });
  await pedir("listar lectores", "GET", "/laboratorios/lectores", 200, { token });

  // --- Registro de estudiantes con huella ---
  await pedir("captura sin lector", "POST", "/biometria/capturas", 503, { token, cuerpo: {} });
  async function capturar(paso, plantilla) {
    await lector.presente();
    await pausa(150);
    const captura = await pedir(`${paso}: captura`, "POST", "/biometria/capturas", 201, { token, cuerpo: {} });
    await lector.presente({ captura_id: captura.captura_id, fase_captura: "PRIMERA_HUELLA" });
    await pausa(150);
    await pedir(`${paso}: guía`, "GET", `/biometria/capturas/${captura.captura_id}`, 200, { token });
    const { acuse } = await lector.enrolar(plantilla);
    assert.equal(acuse.resultado, "ACEPTADO");
    await pedir(`${paso}: completada`, "GET", `/biometria/capturas/${captura.captura_id}`, 200, { token });
    return captura;
  }
  const datosAna = {
    nombre: "Ana", apellido: "Pérez", cedula: "0100000009", correo: "ana.perez@unl.edu.ec",
    carrera: "Computación", ciclo: "5",
  };
  const capturaAna = await capturar("Ana", "huella-ana");
  await pedir("registro sin token", "POST", "/auth/registro", 401, { cuerpo: { ...datosAna, captura_id: capturaAna.captura_id } });
  await pedir("registro inválido", "POST", "/auth/registro", 400, { token, cuerpo: { ...datosAna, cedula: "1", captura_id: capturaAna.captura_id } });
  await pedir("registro con captura ajena", "POST", "/auth/registro", 400, {
    token: sesionRosa.token, cuerpo: { ...datosAna, captura_id: capturaAna.captura_id },
  });
  const ana = (await pedir("registrar Ana", "POST", "/auth/registro", 201, {
    token, cuerpo: { ...datosAna, captura_id: capturaAna.captura_id },
  })).usuario;
  await pedir("registro duplicado", "POST", "/auth/registro", 409, {
    token, cuerpo: { ...datosAna, captura_id: capturaAna.captura_id },
  });
  const capturaLuis = await capturar("Luis", "huella-luis");
  const luis = (await pedir("registrar Luis", "POST", "/auth/registro", 201, {
    token, cuerpo: { ...datosAna, nombre: "Luis", apellido: "Mora", cedula: "0100000017",
      correo: "luis.mora@unl.edu.ec", captura_id: capturaLuis.captura_id },
  })).usuario;
  await entrar("estudiante no entra con clave", ana.correo, ana.contrasena_temporal, 403);

  await pedir("listar usuarios", "GET", "/usuarios?limite=10", 200, { token });
  await pedir("filtrar usuarios", "GET", "/usuarios?tipo=ESTUDIANTE&busqueda=mora", 200, { token });
  await pedir("editar correo", "PATCH", `/usuarios/${ana.id}`, 200, { token, cuerpo: { correo: "ana.nueva@unl.edu.ec" } });
  await pedir("correo de otro", "PATCH", `/usuarios/${ana.id}`, 409, { token, cuerpo: { correo: nuevo.correo } });
  await entrar("correo anterior", ana.correo, ana.contrasena_temporal, 401);
  await entrar("correo nuevo", "ana.nueva@unl.edu.ec", ana.contrasena_temporal, 403);

  // --- Sesión, reserva y kiosco ---
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
  const anio = hoy.slice(0, 4);
  const periodo = (await pedir("crear período", "POST", "/reportes/periodos", 201, {
    token, cuerpo: { nombre: "Período E2E", fecha_inicio: `${anio}-01-01`, fecha_fin: `${Number(anio) + 1}-12-31` },
  })).periodo;
  const asignatura = (await pedir("crear asignatura", "POST", "/reportes/asignaturas", 201, {
    token, cuerpo: { carrera: "Computación", ciclo: "5", paralelo: "A", nombre: "Redes", codigo: "RED-5A" },
  })).asignatura;
  const sesion = (await pedir("abrir sesión", "POST", `/ocupacion/laboratorios/${lab.id}/sesiones`, 201, {
    token, cuerpo: { asignatura_id: asignatura.id, periodo_id: periodo.id },
  })).sesion;

  // Nadie emite hoy tokens de estudiante: la prueba los firma para ejercitar la API de reservas.
  let tokenAna = firmar(ana.id, { debe_cambiar_contrasena: true });
  await pedir("reservas exige cambiar clave", "GET", "/reservas/sesiones", 403, { token: tokenAna });
  await pedir("estudiante sin permiso", "GET", "/ocupacion/laboratorios", 403, { token: tokenAna });
  tokenAna = await cambiarClave("estudiante cambia clave", tokenAna, {
    contrasena_actual: ana.contrasena_temporal, contrasena: "Alumna12345", confirmar_contrasena: "Alumna12345",
  });
  await pedir("sesiones para reservar", "GET", "/reservas/sesiones", 200, { token: tokenAna });
  const { computadoras } = await pedir("PC disponibles", "GET", `/reservas/sesiones/${sesion.id}/computadoras`, 200, { token: tokenAna });
  const reserva = { sesionId: sesion.id, computadoraId: computadoras[0].id };
  await pedir("reservar", "POST", "/reservas", 201, { token: tokenAna, cuerpo: reserva });
  await pedir("reservar otra vez", "POST", "/reservas", 200, { token: tokenAna, cuerpo: reserva });
  await pedir("segunda reserva", "POST", "/reservas", 409, { token: tokenAna, cuerpo: { ...reserva, computadoraId: computadoras[1].id } });
  await pedir("reserva activa", "GET", "/reservas/me/activa", 200, { token: tokenAna });
  await pedir("técnico no reserva", "GET", "/reservas/sesiones", 403, { token });

  await lector.presente();
  await pausa(150);
  const modo = await pedir("activar kiosco", "POST", "/biometria/identificacion", 202, { token, cuerpo: { laboratorio_id: lab.id } });
  await lector.siguiente("IDENTIFICAR");
  const urlWs = `${api.replace(/^http/, "ws").replace(/\/api\/v1$/, "")}/ws/kiosco?token=`;
  for (const [quien, malo] of [["inválido", "x"], ["de estudiante", tokenAna]]) {
    const estado = await new Promise((resolve) => {
      const ws = new WebSocket(urlWs + malo);
      ws.on("unexpected-response", (_req, res) => { resolve(res.statusCode); ws.terminate(); });
      ws.on("open", () => { resolve(101); ws.close(); });
      ws.on("error", () => {});
    });
    anotar(`kiosco con token ${quien}`, { status: estado, body: null }, 401);
  }
  const ws = new WebSocket(urlWs + token);
  const avisos = [];
  ws.on("message", (m) => avisos.push(JSON.parse(m.toString())));
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  ws.send(JSON.stringify({ tipo: "SUSCRIBIR_MODO", modo_id: modo.modo_id }));
  await pausa(100);

  const lectura = (evento, slot) => lector.emitir("IDENTIFICACION", { modo_id: modo.modo_id, evento_id: evento, slot });
  await lectura("evento-desconocido-1", 9);
  const respuestaMqtt = async (paso) => {
    traza.push({ paso, mqtt: normalizar(await lector.siguiente("RESULTADO_ASISTENCIA")) });
    return traza.at(-1).mqtt;
  };
  assert.equal((await respuestaMqtt("huella desconocida")).codigo, "HUELLA_NO_REGISTRADA");
  await lectura("evento-luis-000001", capturaLuis.slot);
  await pausa(200);
  const pendiente = await pedir("identificación pendiente", "GET",
    `/biometria/identificacion/${modo.modo_id}?dispositivo_id=${lector.id}`, 200, { token });
  assert.equal(pendiente.estudiante.nombre, "Luis");
  await pedir("asignar PC", "POST", "/biometria/asignaciones", 201, {
    token, cuerpo: { dispositivo_id: lector.id, modo_id: modo.modo_id, evento_id: "evento-luis-000001",
      computadora_id: pendiente.computadoras[0].id },
  });
  assert.equal((await respuestaMqtt("asistencia autorizada")).resultado, "AUTORIZADA");
  await lectura("evento-luis-000002", capturaLuis.slot);
  assert.equal((await respuestaMqtt("asistencia repetida")).codigo, "ASISTENCIA_YA_REGISTRADA");
  await pausa(200);
  traza.push({ paso: "avisos del kiosco", ws: normalizar(avisos) });
  assert.deepEqual(avisos.map((a) => a.tipo), [
    "HUELLA_NO_REGISTRADA", "IDENTIFICACION_RECIBIDA", "ASIGNACION_COMPLETADA", "ASISTENCIA_YA_REGISTRADA",
  ]);
  ws.close();

  await pedir("plano de ocupación", "GET", `/ocupacion/laboratorios/${lab.id}`, 200, { token });
  await pedir("ocupante", "GET",
    `/ocupacion/laboratorios/${lab.id}/computadoras/${pendiente.computadoras[0].id}/ocupante`, 200, { token });
  await pedir("cerrar sin confirmar", "POST", `/ocupacion/laboratorios/${lab.id}/sesiones/${sesion.id}/finalizar`, 409, { token, cuerpo: {} });
  await pedir("cerrar sesión de laboratorio", "POST", `/ocupacion/laboratorios/${lab.id}/sesiones/${sesion.id}/finalizar`, 200, { token, cuerpo: { desocupado: true } });

  // --- Reportes ---
  await pedir("opciones de reportes", "GET", "/reportes/opciones", 200, { token });
  for (const tipo of ["asistencia", "utilizacion"]) {
    const reporte = await pedir(`reporte ${tipo}`, "GET", `/reportes/${tipo}?periodo_id=${periodo.id}`, 200, { token });
    const consulta = JSON.stringify(reporte).match(/"consulta_?[iI]d":"([0-9a-f-]{36})"/)[1];
    const pdf = await llamar("GET", `${api}/reportes/consultas/${consulta}/pdf`, { token });
    anotar(`PDF ${tipo}`, pdf, 200);
    assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
  }

  // --- Reenrolar y revocar ---
  await lector.presente();
  await pausa(150);
  const otra = await pedir("reenrolar", "POST", `/biometria/huellas/${luis.id}/enrolar`, 201, { token, cuerpo: {} });
  assert.equal((await lector.enrolar("huella-luis-2")).acuse.resultado, "ACEPTADO");
  await pedir("confirmar reenrolamiento", "POST", `/biometria/huellas/${luis.id}/confirmar`, 200, { token, cuerpo: { captura_id: otra.captura_id } });
  await pedir("revocar huella", "POST", `/biometria/huellas/${luis.id}/revocar`, 200, { token });

  // --- Eliminación y pérdida inmediata de acceso ---
  await pedir("no eliminarse", "DELETE", `/usuarios/${admin.usuario.id}`, 409, { token });
  await pedir("eliminar estudiante", "DELETE", `/usuarios/${ana.id}`, 200, { token });
  await pedir("token de eliminado", "GET", "/usuarios/me", 401, { token: tokenAna });
  await entrar("login de eliminado", "ana.nueva@unl.edu.ec", "Alumna12345", 401);
  await pedir("eliminar técnico", "DELETE", `/usuarios/${rosa.id}`, 200, { token });
  await pedir("token de técnico eliminado", "GET", "/usuarios", 401, { token: sesionRosa.token });
  await entrar("login de técnico eliminado", nuevo.correo, "Final12345", 401);
  await pedir("reutilizar datos liberados", "POST", "/usuarios", 201, { token, cuerpo: nuevo });
  await pedir("eliminar inexistente", "DELETE", "/usuarios/999999", 404, { token });
  await pedir("ruta inexistente", "GET", "/nada", 404);
  return traza;
}

module.exports = { recorrer };
