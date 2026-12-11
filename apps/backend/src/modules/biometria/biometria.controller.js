const servicio = require("./biometria.service");

async function iniciar(req, res, next) {
  try {
    const captura = await servicio.iniciarCaptura(
      req.usuario.id,
      req.body.dispositivo_id
    );
    res.status(201).json({ ok: true, data: captura });
  } catch (error) {
    next(error);
  }
}

async function consultar(req, res, next) {
  try {
    const captura = await servicio.consultarCaptura(req.params.id, req.usuario.id);
    res.status(200).json({ ok: true, data: { captura } });
  } catch (error) {
    next(error);
  }
}

async function identificar(req, res, next) {
  try {
    const modo = await servicio.iniciarIdentificacion({
      dispositivoId: req.body.dispositivo_id,
      laboratorioId: req.body.laboratorio_id,
    });
    res.status(202).json({ ok: true, data: modo });
  } catch (error) {
    next(error);
  }
}

async function revocar(req, res, next) {
  try {
    const huella = await servicio.revocar(req.params.usuarioId);
    res.status(200).json({ ok: true, data: { huella } });
  } catch (error) {
    next(error);
  }
}

async function asignar(req, res, next) {
  try {
    const resultado = await servicio.asignarComputadora({
      modoId: req.body.modo_id,
      eventoId: req.body.evento_id,
      computadoraId: req.body.computadora_id,
      dispositivoId: req.body.dispositivo_id,
    });
    res.status(201).json({ ok: true, data: resultado });
  } catch (error) {
    next(error);
  }
}

async function consultarIdentificacion(req, res, next) {
  try {
    const data = await servicio.consultarIdentificacion({
      modoId: req.params.modoId,
      dispositivoId: req.query.dispositivo_id,
    });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
}

async function reenrolar(req, res, next) {
  try {
    const captura = await servicio.iniciarCaptura(
      req.usuario.id,
      req.body.dispositivo_id,
      req.params.usuarioId
    );
    res.status(201).json({ ok: true, data: captura });
  } catch (error) {
    next(error);
  }
}

async function confirmar(req, res, next) {
  try {
    const huella = await servicio.confirmarReenrolamiento(
      req.usuario.id,
      req.params.usuarioId,
      req.body.captura_id
    );
    res.status(200).json({ ok: true, data: { huella } });
  } catch (error) {
    next(error);
  }
}

module.exports = { iniciar, consultar, identificar, revocar, reenrolar, confirmar, asignar, consultarIdentificacion };
