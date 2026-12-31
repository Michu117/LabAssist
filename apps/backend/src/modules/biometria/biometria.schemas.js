const { z } = require("zod");

const esquemaIdCaptura = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/, "El identificador de captura no es válido"),
});

const esquemaUsuarioId = z.object({
  usuarioId: z.string().regex(/^[1-9][0-9]*$/, "El identificador de usuario no es válido").transform(Number),
});

const esquemaModoId = z.object({
  modoId: z.string().regex(/^[a-f0-9]{64}$/, "El identificador de modo no es válido"),
});

const esquemaIniciarCaptura = z
  .object({
    dispositivo_id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
  })
  .strict()
  .default({});

const esquemaConfirmar = z.object({
  captura_id: z.string().regex(/^[a-f0-9]{64}$/, "El identificador de captura no es válido"),
}).strict();

const esquemaIniciarIdentificacion = z.object({
  dispositivo_id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
  laboratorio_id: z.coerce.number().int().positive().optional(),
}).strict();

const esquemaAsignarComputadora = z.object({
  dispositivo_id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
  modo_id: z.string().regex(/^[a-f0-9]{64}$/),
  evento_id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  computadora_id: z.coerce.number().int().positive(),
}).strict();

module.exports = {
  esquemaIdCaptura,
  esquemaUsuarioId,
  esquemaIniciarCaptura,
  esquemaConfirmar,
  esquemaModoId,
  esquemaIniciarIdentificacion,
  esquemaAsignarComputadora,
};
