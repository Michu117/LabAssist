const servicio = require("./reportes.service");

async function opciones(req, res, next) {
  try {
    const data = await servicio.obtenerOpciones();
    res.status(200).json({ ok: true, data });
  } catch (error) {
    next(error);
  }
}

async function asistencia(req, res, next) {
  try {
    const data = await servicio.consultar("ASISTENCIA", req.queryValidada, req.usuario.id);
    res.status(200).json({ ok: true, data });
  } catch (error) {
    next(error);
  }
}

async function utilizacion(req, res, next) {
  try {
    const data = await servicio.consultar("UTILIZACION", req.queryValidada, req.usuario.id);
    res.status(200).json({ ok: true, data });
  } catch (error) {
    next(error);
  }
}

async function pdf(req, res, next) {
  try {
    const { buffer, archivo, emitidoEn, consultaId, tipo } = await servicio.exportar(
      req.params.consultaId,
      req.usuario
    );
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${archivo}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "no-store",
      "X-Reporte-Consulta": consultaId,
      "X-Reporte-Tipo": tipo,
      "X-Reporte-Emitido-En": emitidoEn.toISOString(),
    });
    res.send(buffer);
  } catch (error) {
    next(error);
  }
}

async function listarPeriodos(req, res, next) {
  try {
    const periodos = await servicio.listarPeriodos();
    res.status(200).json({ ok: true, data: { periodos } });
  } catch (error) {
    next(error);
  }
}

async function crearPeriodo(req, res, next) {
  try {
    const periodo = await servicio.crearPeriodo(req.body);
    res.status(201).json({ ok: true, data: { periodo } });
  } catch (error) {
    next(error);
  }
}

async function actualizarPeriodo(req, res, next) {
  try {
    const periodo = await servicio.actualizarPeriodo(Number(req.params.id), req.body);
    res.status(200).json({ ok: true, data: { periodo } });
  } catch (error) {
    next(error);
  }
}

async function crearAsignatura(req, res, next) {
  try {
    const asignatura = await servicio.crearAsignatura(req.body);
    res.status(201).json({ ok: true, data: { asignatura } });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  opciones,
  asistencia,
  utilizacion,
  pdf,
  listarPeriodos,
  crearPeriodo,
  actualizarPeriodo,
  crearAsignatura,
};
