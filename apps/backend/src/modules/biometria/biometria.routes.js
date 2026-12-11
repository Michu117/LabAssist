const { Router } = require("express");

const { autenticar, soloTecnicoDocente } = require("../../middlewares/autenticar");
const { validar } = require("../../middlewares/validar");
const controlador = require("./biometria.controller");
const {
  esquemaIdCaptura,
  esquemaUsuarioId,
  esquemaIniciarCaptura,
  esquemaConfirmar,
} = require("./biometria.schemas");

const router = Router();
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// El técnico activa una captura. El backend ordena la captura por MQTT.
router.post(
  "/capturas",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaIniciarCaptura),
  controlador.iniciar
);
router.get(
  "/capturas/:id",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaIdCaptura, "params"),
  controlador.consultar
);

router.post(
  "/identificacion",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaIniciarCaptura),
  controlador.identificar
);

router.post(
  "/huellas/:usuarioId/revocar",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaUsuarioId, "params"),
  controlador.revocar
);

router.post(
  "/huellas/:usuarioId/enrolar",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaUsuarioId, "params"),
  validar(esquemaIniciarCaptura),
  controlador.reenrolar
);

router.post(
  "/huellas/:usuarioId/confirmar",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaUsuarioId, "params"),
  validar(esquemaConfirmar),
  controlador.confirmar
);

module.exports = router;
