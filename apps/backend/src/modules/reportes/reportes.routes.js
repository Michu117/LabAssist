const { Router } = require("express");

const {
  autenticar,
  sinCambioObligatorio,
  soloTecnicoDocente,
} = require("../../middlewares/autenticar");
const { validar } = require("../../middlewares/validar");
const controlador = require("./reportes.controller");
const {
  esquemaConsulta,
  esquemaPeriodo,
  esquemaActualizarPeriodo,
  esquemaAsignatura,
  esquemaId,
  esquemaConsultaId,
} = require("./reportes.schemas");

const router = Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.use(autenticar, sinCambioObligatorio, soloTecnicoDocente);

router.get("/opciones", controlador.opciones);
router.get("/periodos", controlador.listarPeriodos);
router.post("/periodos", validar(esquemaPeriodo), controlador.crearPeriodo);
router.patch(
  "/periodos/:id",
  validar(esquemaId, "params"),
  validar(esquemaActualizarPeriodo),
  controlador.actualizarPeriodo
);
router.post("/asignaturas", validar(esquemaAsignatura), controlador.crearAsignatura);
router.get("/asistencia", validar(esquemaConsulta, "query"), controlador.asistencia);
router.get("/utilizacion", validar(esquemaConsulta, "query"), controlador.utilizacion);
router.get(
  "/consultas/:consultaId/pdf",
  validar(esquemaConsultaId, "params"),
  controlador.pdf
);

module.exports = router;
