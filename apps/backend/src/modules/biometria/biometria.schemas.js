const { z } = require("zod");

const esquemaIdCaptura = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/, "El identificador de captura no es válido"),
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
  esquemaModoId,
  esquemaIniciarCaptura,
  esquemaIniciarIdentificacion,
  esquemaAsignarComputadora,
};
