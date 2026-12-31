const crypto = require("node:crypto");
const bcrypt = require("bcrypt");
const { Router } = require("express");
const { z } = require("zod");

const ErrorApi = require("../../errores");
const { obtenerPool } = require("../../database/pool");
const { soloServicioInterno } = require("../../middlewares/autenticar");
const { validar } = require("../../middlewares/validar");
const { esquemaCorreo, esquemaContrasena } = require("../../validaciones");
const repositorio = require("./cuentas.repository");

const COSTO_BCRYPT = 10;
const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const esquemaUsuario = z.object({ usuarioId: id });
const esquemaCrear = z.object({
  usuario_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  correo: esquemaCorreo,
  tipo: z.enum(["ESTUDIANTE", "TECNICO_DOCENTE"]),
  // Sin contraseña se genera una temporal que habrá que cambiar.
  contrasena: esquemaContrasena.optional(),
}).strict();
const esquemaCambiarCorreo = z.object({ correo: esquemaCorreo }).strict();
const esquemaListar = z.object({
  desde: z.coerce.number().int().min(0).default(0),
  limite: z.coerce.number().int().min(1).max(1000).default(500),
}).strict();

async function detectarConflicto(operacion) {
  try {
    return await operacion();
  } catch (error) {
    if (error.code === "23505") {
      throw new ErrorApi(409, "CONFLICTO", "La cuenta o el correo ya están registrados");
    }
    throw error;
  }
}

// API interna: el backend mantiene aquí las cuentas de los usuarios que administra.
const router = Router();
router.use(soloServicioInterno);

router.get("/", validar(esquemaListar, "query"), async (req, res) => {
  const cuentas = await repositorio.listar(obtenerPool(), req.queryValidada);
  res.json({ ok: true, data: { cuentas } });
});

router.post("/", validar(esquemaCrear), async (req, res) => {
  const { contrasena, ...datos } = req.body;
  const temporal = contrasena ? undefined : crypto.randomBytes(9).toString("base64url");
  const clave = await bcrypt.hash(contrasena ?? temporal, COSTO_BCRYPT);
  await detectarConflicto(() => repositorio.crear(obtenerPool(), {
    ...datos, clave, debe_cambiar_contrasena: Boolean(temporal),
  }));
  res.status(201).json({ ok: true, data: { contrasena_temporal: temporal } });
});

router.patch("/:usuarioId", validar(esquemaUsuario, "params"), validar(esquemaCambiarCorreo), async (req, res) => {
  const existe = await detectarConflicto(
    () => repositorio.cambiarCorreo(obtenerPool(), req.params.usuarioId, req.body.correo)
  );
  if (!existe) throw new ErrorApi(404, "NO_ENCONTRADO", "La cuenta no existe");
  res.json({ ok: true, data: {} });
});

// Idempotente: eliminar una cuenta inexistente también es un éxito.
router.delete("/:usuarioId", validar(esquemaUsuario, "params"), async (req, res) => {
  await repositorio.eliminar(obtenerPool(), req.params.usuarioId);
  res.json({ ok: true, data: {} });
});

module.exports = router;
