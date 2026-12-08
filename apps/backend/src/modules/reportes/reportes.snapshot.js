const crypto = require("node:crypto");

const VIGENCIA_MS = 15 * 60 * 1000;
const MAXIMO = 200;
const instantaneas = new Map();

function limpiarVencidas(ahora = Date.now()) {
  for (const [id, instantanea] of instantaneas) {
    if (ahora - instantanea.creadoEn > VIGENCIA_MS) instantaneas.delete(id);
  }
}

function guardar({ usuarioId, tipo, filtros, datos }) {
  const ahora = Date.now();
  limpiarVencidas(ahora);
  if (instantaneas.size >= MAXIMO) {
    const masAntigua = [...instantaneas.entries()]
      .sort((a, b) => a[1].creadoEn - b[1].creadoEn)[0];
    if (masAntigua) instantaneas.delete(masAntigua[0]);
  }
  const consultaId = crypto.randomUUID();
  instantaneas.set(consultaId, {
    consultaId,
    usuarioId,
    tipo,
    filtros,
    datos,
    creadoEn: ahora,
  });
  return consultaId;
}

function obtener(consultaId) {
  const instantanea = instantaneas.get(consultaId);
  if (!instantanea) return null;
  if (Date.now() - instantanea.creadoEn > VIGENCIA_MS) {
    instantaneas.delete(consultaId);
    return null;
  }
  return instantanea;
}

function limpiar() {
  instantaneas.clear();
}

module.exports = { guardar, obtener, limpiar, VIGENCIA_MS };
