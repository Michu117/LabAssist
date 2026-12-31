const crypto = require("node:crypto");
const { z } = require("zod");
const ErrorApi = require("../../errores");
const { obtenerPool } = require("../../database/pool");
const { enTransaccion } = require("../sesiones/sesiones.service");
const repo = require("./biometria.repository");
const mqtt = require("../../services/mqtt.service");
const referencia = require("../../services/biometria.referencia");
const websocket = require("../../services/websocket.service");
const config = require("../../config");

const generarId = () => crypto.randomBytes(32).toString("hex");
const presencia = new Map();
const idHex = z.string().regex(/^[a-f0-9]{64}$/);
const slotValido = z.number().int().min(1).max(65535);
const idEvento = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const dispositivo_id = z.string();
const estado = z.strictObject({
  operacion: z.literal("ESTADO"), dispositivo_id,
  emitido_en: z.number().int(), listo: z.boolean(), slots_ocupados: z.array(slotValido).max(65535),
  captura_id: idHex.optional(),
  fase_captura: z.enum(["PRIMERA_HUELLA", "RETIRAR_DEDO", "SEGUNDA_HUELLA"]).optional(),
});
const captura = z.strictObject({
  operacion: z.literal("RESULTADO_ENROLAR"), dispositivo_id,
  captura_id: idHex, slot: slotValido, resultado: z.enum(["OK", "ERROR"]),
  plantilla: z.string().min(4).max(100000).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(),
  codigo: z.enum(["SLOT_OCUPADO", "HUELLA_DUPLICADA", "SENSOR_OCUPADO", "CAPTURA_FALLIDA"]).optional(),
}).refine((dato) => dato.resultado === "OK"
  ? Boolean(dato.plantilla && dato.plantilla.length % 4 === 0 && !dato.codigo)
  : Boolean(dato.codigo && !dato.plantilla));
const identificacion = z.strictObject({
  operacion: z.literal("IDENTIFICACION"), dispositivo_id,
  evento_id: idEvento, modo_id: idHex, slot: slotValido,
});
const mensajes = {
  SLOT_OCUPADO: "El slot ya contiene una huella",
  HUELLA_DUPLICADA: "El lector ya tiene registrada esta huella",
  SENSOR_OCUPADO: "El lector está ocupado",
  CAPTURA_FALLIDA: "El sensor no pudo completar la captura",
};

function noDisponible() {
  return new ErrorApi(503, "LECTOR_NO_DISPONIBLE", "El lector biométrico no está disponible");
}

async function comprobarLector(db, id) {
  if (!mqtt.conectado() || !mqtt.tieneClave(id)) throw noDisponible();
  const lector = await repo.lector(db, id);
  const actual = presencia.get(id);
  const ahora = Date.now();
  if (!lector || !actual?.listo || ahora - Math.min(actual.emitido_en, actual.recibido_en) > 15000) {
    throw noDisponible();
  }
  return { lector, ocupados: actual.slots_ocupados };
}

async function iniciarCaptura(actor, id = config.mqttDeviceId, estudianteId = null) {
  if (!referencia.disponibles()) {
    throw new ErrorApi(
      503,
      "BIOMETRIA_NO_CONFIGURADA",
      "Faltan las claves HMAC de referencia y asociación biométrica"
    );
  }
  const solicitud = await enTransaccion(async (db) => {
    if (estudianteId && !await repo.estudiante(db, estudianteId)) {
      throw new ErrorApi(404, "ESTUDIANTE_NO_ENCONTRADO");
    }
    const { lector, ocupados } = await comprobarLector(db, id);
    await repo.vencerCapturas(db, id);
    if (await repo.capturaPendiente(db, id)) {
      throw new ErrorApi(409, "LECTOR_OCUPADO", "Ya hay una captura pendiente para el lector");
    }
    const fila = await repo.crearCaptura(db, generarId(), lector, actor, ocupados, estudianteId);
    if (!fila) throw new ErrorApi(409, "SIN_SLOTS", "No hay slots disponibles para registrar huellas");
    return fila;
  });
  try {
    await mqtt.publicar(id, "comandos", {
      operacion: "ENROLAR", captura_id: solicitud.captura_id,
      slot: solicitud.slot, vence_en: solicitud.expira_en.toISOString(),
    });
  } catch {
    await repo.resolverCaptura(obtenerPool(), { ...solicitud, mensaje: "No se pudo entregar la orden MQTT" });
    throw noDisponible();
  }
  return solicitud;
}

async function consultarCaptura(id, actor) {
  const fila = await repo.obtenerEstado(obtenerPool(), id, actor);
  if (!fila) throw new ErrorApi(404, "NO_ENCONTRADO", "Captura biométrica no encontrada");
  const actual = presencia.get(fila.dispositivo_id);
  if (fila.estado !== "PENDIENTE" || actual?.captura_id !== id || !actual.fase_captura ||
      Date.now() - Math.min(actual.emitido_en, actual.recibido_en) > 15000) return fila;
  const instrucciones = {
    PRIMERA_HUELLA: "Coloca el primer dedo en el lector y mantenlo hasta que confirme la captura.",
    RETIRAR_DEDO: "Primera toma registrada. Retira el dedo completamente para continuar.",
    SEGUNDA_HUELLA: "Ahora coloca el mismo dedo nuevamente para completar la captura.",
  };
  return { ...fila, fase_captura: actual.fase_captura, instruccion: instrucciones[actual.fase_captura] };
}

async function iniciarIdentificacion({ dispositivoId, laboratorioId } = {}) {
  let id = dispositivoId || config.mqttDeviceId;
  const modo = await enTransaccion(async (db) => {
    if (laboratorioId) {
      const lector = await repo.lectorPorLaboratorio(db, laboratorioId);
      if (!lector) throw noDisponible();
      id = lector.id;
    }
    const { lector } = await comprobarLector(db, id);
    const fila = await repo.crearModo(db, generarId(), lector);
    if (!fila) throw new ErrorApi(409, "SESION_CERRADA", "No hay una sesión abierta con plazo vigente para el lector");
    await repo.limpiarPendientes(db, lector.id);
    return fila;
  });
  try {
    await mqtt.publicar(id, "comandos", {
      operacion: "IDENTIFICAR", modo_id: modo.modo_id, vence_en: modo.vence_en.toISOString(),
    });
  } catch {
    await obtenerPool().query("DELETE FROM biometria_modo WHERE id = $1", [modo.modo_id]);
    throw noDisponible();
  }
  return { ...modo, dispositivo_id: id };
}

async function responderIdentificacion(id, evento) {
  const resultado = await enTransaccion(async (db) => {
    const lector = await repo.lector(db, id);
    if (!lector) return null;
    const base = { operacion: "RESULTADO_ASISTENCIA", evento_id: evento.evento_id, modo_id: evento.modo_id };
    const rechazar = (codigo) => ({ ...base, resultado: "RECHAZADA", codigo });
    const previa = await repo.obtenerRespuesta(db, id, evento.evento_id);
    if (previa) {
      return previa.modo_id === evento.modo_id && previa.slot === evento.slot
        ? { respuesta: previa.respuesta, repetir: previa.respuesta.resultado !== "PENDIENTE" }
        : { respuesta: rechazar("EVENTO_EN_CONFLICTO"), repetir: true };
    }
    const identidad = await repo.buscarIdentidad(db, lector, evento);
    if (!identidad || evento.slot > lector.capacidad || !identidad.estudiante_id) {
      const salida = rechazar(!identidad ? "MODO_NO_VIGENTE" : "HUELLA_NO_REGISTRADA");
      await repo.guardarRespuesta(db, id, evento, salida);
      return {
        respuesta: salida,
        repetir: true,
        notificacion: salida.codigo === "HUELLA_NO_REGISTRADA"
          ? { tipo: "HUELLA_NO_REGISTRADA", modo_id: evento.modo_id, evento_id: evento.evento_id }
          : null,
      };
    }
    const rechazo = (codigo) => {
      const respuesta = rechazar(codigo);
      repo.guardarRespuesta(db, id, evento, respuesta);
      return { respuesta, repetir: true, notificacion: null };
    };
    if (identidad.huella_dispositivo !== lector.id || Number(identidad.huella_slot) !== evento.slot) {
      return rechazo("HUELLA_NO_REGISTRADA");
    }
    if (identidad.huella_estado !== "ACTIVA") return rechazo("REFERENCIA_REVOCADA");
    const datosAsociacion = {
      persona_id: identidad.estudiante_id,
      dispositivo_id: identidad.huella_dispositivo,
      slot: identidad.huella_slot,
      enrolamiento_id: identidad.enrolamiento_id,
      referencia_hmac: identidad.referencia_hmac,
      referencia_version: identidad.referencia_version,
      version: identidad.huella_version,
      asociacion_mac: identidad.asociacion_mac,
      asociacion_version: identidad.asociacion_version,
      estado: identidad.huella_estado,
    };
    if (!referencia.verificarAsociacion(datosAsociacion)) return rechazo("REFERENCIA_INVALIDA");
    if (await repo.tieneAsistenciaActiva(db, identidad.estudiante_id, identidad.sesion_id)) {
      const salida = rechazar("ASISTENCIA_YA_REGISTRADA");
      await repo.guardarRespuesta(db, id, evento, salida);
      return {
        respuesta: salida,
        repetir: true,
        notificacion: {
          tipo: "ASISTENCIA_YA_REGISTRADA",
          modo_id: evento.modo_id,
          evento_id: evento.evento_id,
        },
      };
    }
    const computadoras = await repo.listarComputadorasDisponibles(db, identidad.sesion_id);
    const salida = {
      ...base,
      resultado: "PENDIENTE",
      estudiante_id: identidad.estudiante_id,
      sesion_id: identidad.sesion_id,
      laboratorio_id: identidad.laboratorio_id,
      estudiante: { nombre: identidad.nombre, apellido: identidad.apellido },
      computadoras,
      huella: datosAsociacion,
    };
    await repo.guardarRespuesta(db, id, evento, salida);
    return {
      respuesta: salida,
      repetir: false,
      notificacion: {
        tipo: "IDENTIFICACION_RECIBIDA",
        modo_id: evento.modo_id,
        evento_id: evento.evento_id,
        estudiante: salida.estudiante,
        computadoras,
      },
    };
  });
  if (!resultado) {
    console.warn("Asistencia biométrica descartada:", id, "LECTOR_NO_PROVISIONADO_O_INACTIVO");
    return;
  }
  if (resultado.notificacion) websocket.publicar(resultado.notificacion);
  if (resultado.repetir) {
    await mqtt.publicar(id, "respuestas", resultado.respuesta);
    console.info("Respuesta de asistencia publicada:", id, resultado.respuesta.resultado, resultado.respuesta.codigo ?? "");
  }
}

function asociacionPendienteValida(identificacion) {
  const identidad = identificacion?.respuesta;
  const huella = identidad?.huella;
  return Boolean(huella && identidad.estudiante_id && huella.estado === "ACTIVA" &&
     huella.dispositivo_id === identificacion.dispositivo_id &&
    Number(huella.slot) === Number(identificacion.slot) &&
    referencia.verificarAsociacion({
       persona_id: identidad.estudiante_id,
      dispositivo_id: huella.dispositivo_id,
      slot: huella.slot,
      enrolamiento_id: huella.enrolamiento_id,
      referencia_hmac: huella.referencia_hmac,
      referencia_version: huella.referencia_version,
      asociacion_mac: huella.asociacion_mac,
      asociacion_version: huella.asociacion_version,
      version: huella.version,
      estado: huella.estado,
    }));
}

async function asignarComputadora({ modoId, eventoId, computadoraId, dispositivoId = config.mqttDeviceId }) {
  const resultado = await enTransaccion(async (db) => {
    let identificacion = await repo.obtenerIdentificacion(db, dispositivoId, eventoId, true);
    if (!identificacion) {
      identificacion = await repo.obtenerPendiente(db, dispositivoId, modoId, true);
    }
    if (!identificacion || identificacion.modo_id !== modoId || identificacion.respuesta.resultado !== "PENDIENTE") {
      console.warn("Asignación biométrica sin pendiente válido", {
        dispositivoId, modoId, eventoId, encontrada: Boolean(identificacion),
      });
      throw new ErrorApi(409, "IDENTIFICACION_NO_DISPONIBLE", "La identificación ya no está disponible");
    }
    if (!asociacionPendienteValida(identificacion)) {
      await repo.actualizarRespuesta(db, identificacion, {
        ...identificacion.respuesta,
        resultado: "RECHAZADA",
        codigo: "REFERENCIA_INVALIDA",
      });
      throw new ErrorApi(409, "REFERENCIA_INVALIDA", "La asociación biométrica no superó la verificación de integridad");
    }
    const huellaActual = await repo.obtenerHuellaProtegida(db, identificacion.respuesta.estudiante_id, true);
    if (!huellaActual || huellaActual.estado !== "ACTIVA" ||
      !referencia.verificarAsociacion(huellaActual) ||
      huellaActual.dispositivo_id !== identificacion.respuesta.huella.dispositivo_id ||
      Number(huellaActual.slot) !== Number(identificacion.slot) ||
      huellaActual.enrolamiento_id !== identificacion.respuesta.huella.enrolamiento_id ||
      huellaActual.referencia_hmac !== identificacion.respuesta.huella.referencia_hmac ||
      Number(huellaActual.version) !== Number(identificacion.respuesta.huella.version)) {
      throw new ErrorApi(409, "REFERENCIA_INVALIDA", "La referencia biométrica cambió desde la identificación");
    }
    const asignacion = await repo.asignarComputadora(db, identificacion, computadoraId);
    if (!asignacion) throw new ErrorApi(409, "PC_NO_DISPONIBLE", "La computadora ya no está disponible");
    const respuesta = {
      operacion: "RESULTADO_ASISTENCIA",
      evento_id: eventoId,
      modo_id: modoId,
      resultado: "AUTORIZADA",
      asistencia_en: asignacion.asistencia_confirmada_en.toISOString(),
    };
    await repo.actualizarRespuesta(db, identificacion, respuesta);
    return { respuesta, estudiante: identificacion.respuesta.estudiante, pc: asignacion };
  });
  await mqtt.publicar(dispositivoId, "respuestas", resultado.respuesta);
  websocket.publicar({
    tipo: "ASIGNACION_COMPLETADA",
    modo_id: modoId,
    evento_id: eventoId,
    computadora: resultado.pc,
  });
  return resultado;
}

async function consultarIdentificacion({ modoId, dispositivoId = config.mqttDeviceId }) {
  return enTransaccion(async (db) => {
    const pendiente = await repo.obtenerPendiente(db, dispositivoId, modoId);
    if (!pendiente) return null;
    return {
      modo_id: pendiente.modo_id,
      evento_id: pendiente.evento_id,
      estudiante: pendiente.respuesta.estudiante,
      computadoras: await repo.listarComputadorasDisponibles(db, pendiente.respuesta.sesion_id),
    };
  });
}

async function procesarEvento(id, datos) {
  if (datos.operacion === "ESTADO") {
    const evento = estado.safeParse(datos);
    if (evento.success && Math.abs(Date.now() - evento.data.emitido_en) <= 15000
      && evento.data.emitido_en > (presencia.get(id)?.emitido_en ?? 0)) {
      presencia.set(id, { ...evento.data, recibido_en: Date.now() });
    }
  }
  if (datos.operacion === "RESULTADO_ENROLAR") {
    const evento = captura.safeParse(datos);
    if (!evento.success) return;
    const { captura_id, slot, codigo } = evento.data;
    let referenciaHmac = null;
    let referenciaVersion = null;
    if (evento.data.resultado === "OK") {
      try {
        referenciaHmac = referencia.referenciaBase64(evento.data.plantilla);
        if (!referenciaHmac) {
          await mqtt.publicar(id, "respuestas", {
            operacion: "ACUSE_ENROLAR", captura_id, slot, resultado: "RECHAZADO",
            codigo: "FORMATO_INVALIDO",
          });
          return;
        }
        referenciaVersion = referencia.VERSION;
      } catch {
        await mqtt.publicar(id, "respuestas", {
          operacion: "ACUSE_ENROLAR", captura_id, slot, resultado: "RECHAZADO",
          codigo: "BIOMETRIA_NO_CONFIGURADA",
        });
        return;
      }
    }
    const aceptado = await enTransaccion(async (db) => {
      if (!await repo.lector(db, id)) return false;
      await repo.resolverCaptura(db, {
        ...evento.data,
        referencia_hmac: referenciaHmac,
        referencia_version: referenciaVersion,
        mensaje: mensajes[codigo],
      });
      return repo.comprobarResultado(db, evento.data, referenciaHmac, referenciaVersion, mensajes[codigo]);
    });
    await mqtt.publicar(id, "respuestas", {
      operacion: "ACUSE_ENROLAR", captura_id, slot, resultado: aceptado ? "ACEPTADO" : "RECHAZADO",
      ...(aceptado ? {} : { codigo: "CAPTURA_NO_VIGENTE_O_EN_CONFLICTO" }),
    });
  }
  if (datos.operacion === "IDENTIFICACION") {
    const evento = identificacion.safeParse(datos);
    if (!evento.success) {
      console.warn("Identificación biométrica descartada:", id, "FORMATO_INVALIDO");
      return;
    }
    await responderIdentificacion(id, evento.data);
  }
}

function iniciarRecepcionMQTT() {
  const cliente = mqtt.conectarMqtt(procesarEvento);
  cliente.on("close", () => presencia.clear());
  return cliente;
}

async function revocar(usuarioId) {
  const revocada = await enTransaccion((db) => repo.revocarHuella(db, usuarioId));
  if (!revocada) throw new ErrorApi(404, "HUELLA_NO_ENCONTRADA", "No hay una referencia biométrica activa");
  return { persona_id: usuarioId, estado: "REVOCADA" };
}

async function confirmarReenrolamiento(actor, usuarioId, capturaId) {
  if (!referencia.disponibles()) {
    throw new ErrorApi(503, "BIOMETRIA_NO_CONFIGURADA", "Faltan las claves HMAC biométricas");
  }
  return enTransaccion(async (db) => {
    if (!await repo.estudiante(db, usuarioId)) throw new ErrorApi(404, "ESTUDIANTE_NO_ENCONTRADO");
    const actual = await repo.huellaBloqueada(db, usuarioId);
    const captura = await repo.consumirCaptura(db, { capturaId, actor, estudianteId: usuarioId });
    if (!captura) throw new ErrorApi(400, "CAPTURA_INVALIDA", "La captura biométrica no es válida o expiró");
    const version = (actual?.version ?? 0) + 1;
    const datos = {
      persona_id: usuarioId,
      dispositivo_id: captura.dispositivo_id,
      slot: captura.slot,
      enrolamiento_id: capturaId,
      referencia_hmac: captura.referencia_hmac,
      referencia_version: captura.referencia_version,
      version,
      estado: "ACTIVA",
    };
    const { asociacion_mac, asociacion_version } = referencia.firmarAsociacion(datos);
    await repo.guardarHuella(db, { ...datos, asociacion_mac, asociacion_version });
    return {
      persona_id: usuarioId,
      dispositivo_id: datos.dispositivo_id,
      slot: datos.slot,
      enrolamiento_id: datos.enrolamiento_id,
      version,
      estado: "ACTIVA",
    };
  });
}

module.exports = {
  iniciarCaptura, consultarCaptura, iniciarIdentificacion, iniciarRecepcionMQTT,
  revocar, confirmarReenrolamiento, consultarIdentificacion, asignarComputadora,
};
