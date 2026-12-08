const { z } = require("zod");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function opcional(esquema) {
  return z.preprocess(
    (valor) => (valor === "" || valor === null || valor === undefined ? undefined : valor),
    esquema.optional()
  );
}

const fecha = z
  .string({ error: "La fecha es obligatoria" })
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato AAAA-MM-DD")
  .refine((valor) => {
    const [anio, mes, dia] = valor.split("-").map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    return fecha.getUTCFullYear() === anio
      && fecha.getUTCMonth() === mes - 1
      && fecha.getUTCDate() === dia;
  }, "La fecha no es válida");

const texto = (max, campo) => z
  .string({ error: `${campo} no es válido` })
  .trim()
  .min(1, `${campo} no puede estar vacío`)
  .max(max, `${campo} no puede superar ${max} caracteres`);

const numeroPositivo = z.coerce
  .number({ error: "El identificador no es válido" })
  .int("El identificador no es válido")
  .positive("El identificador no es válido");

const esquemaConsulta = z
  .object({
    periodo_id: opcional(numeroPositivo),
    laboratorio_id: opcional(numeroPositivo),
    carrera: opcional(texto(100, "La carrera")),
    ciclo: opcional(texto(20, "El ciclo")),
    paralelo: opcional(texto(20, "El paralelo")),
    asignatura_id: opcional(numeroPositivo),
    fecha_inicio: opcional(fecha),
    fecha_fin: opcional(fecha),
  })
  .strict()
  .refine(
    (datos) => !datos.fecha_inicio || !datos.fecha_fin || datos.fecha_inicio <= datos.fecha_fin,
    {
      message: "La fecha de inicio no puede ser posterior a la fecha de fin",
      path: ["fecha_inicio"],
    }
  );

const esquemaPeriodo = z
  .object({
    nombre: texto(100, "El nombre"),
    fecha_inicio: fecha,
    fecha_fin: fecha,
  })
  .strict()
  .refine((datos) => datos.fecha_inicio <= datos.fecha_fin, {
    message: "La fecha de inicio no puede ser posterior a la fecha de fin",
    path: ["fecha_inicio"],
  });

const esquemaAsignatura = z
  .object({
    carrera: texto(100, "La carrera"),
    ciclo: texto(20, "El ciclo"),
    paralelo: opcional(texto(20, "El paralelo")),
    nombre: texto(100, "La asignatura"),
    codigo: texto(30, "El código"),
  })
  .strict();

const esquemaActualizarPeriodo = z
  .object({
    nombre: opcional(texto(100, "El nombre")),
    fecha_inicio: opcional(fecha),
    fecha_fin: opcional(fecha),
  })
  .strict()
  .refine((datos) => Object.keys(datos).length > 0, {
    message: "Envía al menos un campo para actualizar",
    path: ["nombre"],
  });

const esquemaId = z.object({ id: numeroPositivo });

const esquemaConsultaId = z.object({
  consultaId: z.string().regex(UUID, "El identificador de consulta no es válido"),
});

module.exports = {
  esquemaConsulta,
  esquemaPeriodo,
  esquemaActualizarPeriodo,
  esquemaAsignatura,
  esquemaId,
  esquemaConsultaId,
};
