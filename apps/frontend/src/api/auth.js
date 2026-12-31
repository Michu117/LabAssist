import { api, apiAuth, pedir } from "./cliente";

// El registro consume la captura de huella, así que lo atiende la API principal.
export function registrarEstudiante(datos) {
  return api.post("/auth/registro", datos);
}

// Auth valida las credenciales y emite el token; el nombre lo aporta la API, que
// también confirma que el usuario sigue existiendo.
export async function iniciarSesion(datos) {
  const { token } = await apiAuth.post("/auth/login", datos);
  const { usuario } = await pedir("/usuarios/me/sesion", { token });
  return { token, usuario };
}

// Devuelve un token nuevo, que reemplaza al que exigía cambiar la contraseña.
export function cambiarContrasena(datos) {
  return apiAuth.patch("/auth/contrasena", datos);
}

export function solicitarRecuperacion(datos) {
  return apiAuth.post("/auth/forgot-password", datos);
}

export function restablecerContrasena(datos) {
  return apiAuth.post("/auth/reset-password", datos);
}
