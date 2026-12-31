const { z } = require("zod");

// Mismas reglas de credenciales que el backend (RF02 y HU-01).
const esquemaCorreo = z
  .string({ error: "El correo es obligatorio" })
  .trim()
  .toLowerCase()
  .refine((valor) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor), {
    message: "El correo no tiene un formato válido",
  })
  .refine((valor) => valor.endsWith("@unl.edu.ec"), {
    message: "El correo debe terminar en @unl.edu.ec",
  });

// Entre 8 y 72 caracteres: bcrypt limita la contraseña a 72.
const esquemaContrasena = z
  .string({ error: "La contraseña es obligatoria" })
  .min(8, "La contraseña debe tener entre 8 y 72 caracteres")
  .max(72, "La contraseña debe tener entre 8 y 72 caracteres");

module.exports = { esquemaCorreo, esquemaContrasena };
