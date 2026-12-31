const { Router } = require("express");

const { validar } = require("../../middlewares/validar");
const { autenticar, soloTecnicoDocente } = require("../../middlewares/autenticar");
const controlador = require("./auth.controller");
const { esquemaRegistro } = require("./auth.schemas");

// El inicio de sesión y las contraseñas están en apps/auth. El registro sigue
// aquí porque consume la captura biométrica en la misma transacción.
const router = Router();
router.post(
  "/registro",
  autenticar,
  soloTecnicoDocente,
  validar(esquemaRegistro),
  controlador.registrar
);

module.exports = router;
