const { z } = require("zod");

const { esquemaCorreo, esquemaCedula } = require("../../validaciones");

// HU-02: registro de estudiante con una captura biométrica activada por un
// Técnico Docente. La contraseña temporal la genera el servicio de autenticación.
const esquemaRegistro = z
  .object({
    nombre: z
      .string({ error: "El nombre es obligatorio" })
      .trim()
      .min(1, "El nombre no puede estar vacío")
      .max(100, "El nombre no puede superar 100 caracteres"),
    apellido: z
      .string({ error: "El apellido es obligatorio" })
      .trim()
      .min(1, "El apellido no puede estar vacío")
      .max(100, "El apellido no puede superar 100 caracteres"),
    cedula: esquemaCedula,
    correo: esquemaCorreo,
    carrera: z
      .string({ error: "La carrera es obligatoria" })
      .trim()
      .min(1, "La carrera no puede estar vacía")
      .max(100, "La carrera no puede superar 100 caracteres"),
    ciclo: z
      .string({ error: "El ciclo es obligatorio" })
      .trim()
      .min(1, "El ciclo no puede estar vacío")
      .max(20, "El ciclo no puede superar 20 caracteres"),
    captura_id: z
      .string()
      .regex(/^[a-f0-9]{64}$/, "El identificador de captura no es válido"),
  })
  .strict();

module.exports = { esquemaRegistro };
