import { api, descargar } from "./cliente";

const base = "/reportes";

function conFiltros(ruta, filtros) {
  const parametros = new URLSearchParams();
  for (const [clave, valor] of Object.entries(filtros)) {
    if (valor !== "" && valor !== null && valor !== undefined) {
      parametros.set(clave, valor);
    }
  }
  const consulta = parametros.toString();
  return api.get(`${ruta}${consulta ? `?${consulta}` : ""}`);
}

export const obtenerOpciones = () => api.get(`${base}/opciones`);
export const consultarAsistencia = (filtros) => conFiltros(`${base}/asistencia`, filtros);
export const consultarUtilizacion = (filtros) => conFiltros(`${base}/utilizacion`, filtros);
export const descargarReporte = (consultaId) =>
  descargar(`${base}/consultas/${consultaId}/pdf`);

export const listarPeriodos = () => api.get(`${base}/periodos`);
export const crearPeriodo = (datos) => api.post(`${base}/periodos`, datos);
export const actualizarPeriodo = (id, datos) =>
  api.patch(`${base}/periodos/${id}`, datos);
export const crearAsignatura = (datos) => api.post(`${base}/asignaturas`, datos);
