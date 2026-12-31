const { Router } = require("express");
const { autenticar } = require("../../middlewares/autenticar");
const { validar } = require("../../middlewares/validar");
const {
  limitesLogin, limitesRecuperacion, limitesRestablecer, limitesCambio,
} = require("../../middlewares/limites");
const servicio = require("./auth.service");
const {
  esquemaLogin, esquemaSolicitarRecuperacion, esquemaRestablecerContrasena, esquemaCambiarContrasena,
} = require("./auth.schemas");

const responder = (operacion) => async (req, res) => {
  res.set("Cache-Control", "no-store").json({ ok: true, data: await operacion(req) });
};

const router = Router();
router.post("/login", validar(esquemaLogin), limitesLogin(),
  responder((req) => servicio.iniciarSesion(req.body)));
router.post("/forgot-password", validar(esquemaSolicitarRecuperacion), limitesRecuperacion(),
  responder((req) => servicio.solicitarRecuperacion(req.body)));
router.post("/reset-password", validar(esquemaRestablecerContrasena), limitesRestablecer(),
  responder((req) => servicio.restablecerContrasena(req.body)));
router.patch("/contrasena", autenticar, validar(esquemaCambiarContrasena), limitesCambio(),
  responder((req) => servicio.cambiarContrasena(req.usuarioId, req.body)));

module.exports = router;
