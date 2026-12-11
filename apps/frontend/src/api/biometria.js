import { api } from "./cliente";

export function iniciarCaptura() {
  return api.post("/biometria/capturas", {});
}

export function consultarCaptura(id) {
  return api.get(`/biometria/capturas/${id}`);
}

export function iniciarIdentificacion(datos = {}) {
  return api.post("/biometria/identificacion", datos);
}

export function asignarComputadora(datos) {
  return api.post("/biometria/asignaciones", datos);
}

export function consultarIdentificacion(modoId, dispositivo_id) {
  const lector = dispositivo_id ? `?dispositivo_id=${encodeURIComponent(dispositivo_id)}` : "";
  return api.get(`/biometria/identificacion/${modoId}${lector}`);
}
