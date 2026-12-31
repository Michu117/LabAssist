const { z } = require("zod");
const { esquemaCorreo, esquemaContrasena } = require("../../validaciones");

const coinciden = [
  (datos) => datos.contrasena === datos.confirmar_contrasena,
  { message: "Las contraseñas no coinciden", path: ["confirmar_contrasena"] },
];

const esquemaLogin = z.object({ correo: esquemaCorreo, contrasena: esquemaContrasena }).strict();
const esquemaSolicitarRecuperacion = z.object({ correo: esquemaCorreo }).strict();
const esquemaRestablecerContrasena = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, "Token inválido"),
  contrasena: esquemaContrasena,
  confirmar_contrasena: esquemaContrasena,
}).strict().refine(...coinciden);
const esquemaCambiarContrasena = z.object({
  contrasena_actual: esquemaContrasena,
  contrasena: esquemaContrasena,
  confirmar_contrasena: esquemaContrasena,
}).strict().refine(...coinciden);

module.exports = {
  esquemaLogin, esquemaSolicitarRecuperacion, esquemaRestablecerContrasena, esquemaCambiarContrasena,
};
