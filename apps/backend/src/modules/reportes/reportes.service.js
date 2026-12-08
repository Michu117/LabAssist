const crypto = require("node:crypto");

const { obtenerPool } = require("../../database/pool");
const ErrorApi = require("../../errores");
const repositorio = require("./reportes.repository");
const { agregarAsistencia, agregarUtilizacion } = require("./reportes.agregacion");
const instantaneas = require("./reportes.snapshot");
const { generarPdf } = require("./reportes.pdf");

const TIPOS = ["ASISTENCIA", "UTILIZACION"];
const LIMITACIONES = {
  incidencias: {
    disponible: false,
    motivo: "No existe un módulo de incidencias con registros reales; el estado DAÑADA de una PC no es un historial de incidencias.",
  },
  contexto_academico: {
    disponible: true,
    motivo: "Carrera, ciclo y asignatura se guardan en la sesión y se copian a la reserva. En sesiones históricas sin contexto se usa el registro del estudiante como respaldo.",
  },
};

function maxFecha(a, b) {
  return a > b ? a : b;
}

function minFecha(a, b) {
  return a < b ? a : b;
}

async function obtenerOpciones() {
  const pool = obtenerPool();
  const [opciones, periodos] = await Promise.all([
    repositorio.listarOpciones(pool),
    repositorio.listarPeriodos(pool),
  ]);
  return {
    ...opciones,
    periodos,
    tipos: [
      { valor: "ASISTENCIA", etiqueta: "Asistencia de estudiantes" },
      { valor: "UTILIZACION", etiqueta: "Utilización de equipos" },
    ],
    limitaciones: LIMITACIONES,
  };
}

function filtrosEfectivos(tipo, filtros, { periodo, laboratorio, asignatura, fechaInicio, fechaFin }) {
  return {
    tipo,
    periodo: periodo
      ? {
        id: periodo.id,
        nombre: periodo.nombre,
        fecha_inicio: periodo.fecha_inicio,
        fecha_fin: periodo.fecha_fin,
      }
      : null,
    laboratorio: laboratorio
      ? { id: laboratorio.id, codigo: laboratorio.codigo, nombre: laboratorio.nombre }
      : null,
    carrera: filtros.carrera ?? null,
    ciclo: filtros.ciclo ?? null,
    paralelo: filtros.paralelo ?? null,
    asignatura: asignatura
      ? {
        id: asignatura.id,
        nombre: asignatura.nombre,
        codigo: asignatura.codigo,
        ciclo: asignatura.ciclo,
        paralelo: asignatura.paralelo,
        carrera: asignatura.carrera,
      }
      : null,
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    zona_horaria: "America/Guayaquil",
    criterio_fechas: "Fecha de inicio de la sesión práctica en America/Guayaquil",
    no_aplicados: ["incidencias"],
  };
}

function vacio(tipo, aviso) {
  const agregado = tipo === "UTILIZACION" ? agregarUtilizacion([]) : agregarAsistencia([]);
  return {
    resumen: agregado.resumen,
    detalle: [],
    graficos: agregado.graficos,
    avisos: [aviso, ...agregado.avisos],
  };
}

async function consultar(tipo, filtros, usuarioId) {
  if (!TIPOS.includes(tipo)) {
    throw new ErrorApi(400, "TIPO_REPORTE", "El tipo de reporte no es válido");
  }

  const pool = obtenerPool();
  let laboratorio = null;
  if (filtros.laboratorio_id) {
    laboratorio = await repositorio.buscarLaboratorio(pool, filtros.laboratorio_id);
    if (!laboratorio) {
      throw new ErrorApi(404, "LABORATORIO_NO_ENCONTRADO", "No se encontró el laboratorio");
    }
  }

  let periodo = null;
  if (filtros.periodo_id) {
    periodo = await repositorio.buscarPeriodo(pool, filtros.periodo_id);
    if (!periodo) {
      throw new ErrorApi(404, "PERIODO_NO_ENCONTRADO", "No se encontró el período académico");
    }
  }

  let asignatura = null;
  if (filtros.asignatura_id) {
    asignatura = await repositorio.buscarAsignatura(pool, filtros.asignatura_id);
    if (!asignatura) {
      throw new ErrorApi(404, "ASIGNATURA_NO_ENCONTRADA", "No se encontró la asignatura");
    }
    if ((filtros.carrera && filtros.carrera !== asignatura.carrera)
      || (filtros.ciclo && filtros.ciclo !== asignatura.ciclo)
      || (filtros.paralelo && filtros.paralelo !== asignatura.paralelo)) {
      throw new ErrorApi(400, "FILTROS_INCOMPATIBLES", "La asignatura no pertenece a la carrera, ciclo y paralelo seleccionados");
    }
  }

  let fechaInicio = filtros.fecha_inicio || null;
  let fechaFin = filtros.fecha_fin || null;
  if (periodo) {
    fechaInicio = fechaInicio
      ? maxFecha(fechaInicio, periodo.fecha_inicio)
      : periodo.fecha_inicio;
    fechaFin = fechaFin
      ? minFecha(fechaFin, periodo.fecha_fin)
      : periodo.fecha_fin;
  }

  const efectivos = filtrosEfectivos(tipo, filtros, {
    periodo,
    laboratorio,
    asignatura,
    fechaInicio,
    fechaFin,
  });

  let agregado;
  const interseccionVacia = Boolean(fechaInicio && fechaFin && fechaInicio > fechaFin);
  if (interseccionVacia) {
    agregado = vacio(
      tipo,
      "La intersección entre el período académico y el rango de fechas está vacía; no se consultaron registros."
    );
  } else {
    const filas = tipo === "UTILIZACION"
      ? await repositorio.listarUtilizacion(pool, {
        fechaInicio,
        fechaFin,
        laboratorioId: laboratorio?.id ?? null,
        carrera: filtros.carrera ?? null,
        ciclo: filtros.ciclo ?? null,
        asignaturaId: asignatura?.id ?? null,
        periodoId: periodo?.id ?? null,
        paralelo: filtros.paralelo ?? null,
      })
      : await repositorio.listarAsistencia(pool, {
        fechaInicio,
        fechaFin,
        laboratorioId: laboratorio?.id ?? null,
        carrera: filtros.carrera ?? null,
        ciclo: filtros.ciclo ?? null,
        asignaturaId: asignatura?.id ?? null,
        periodoId: periodo?.id ?? null,
        paralelo: filtros.paralelo ?? null,
      });
    agregado = tipo === "UTILIZACION" ? agregarUtilizacion(filas) : agregarAsistencia(filas);
  }

  const corte = new Date().toISOString();
  const datos = {
    tipo,
    filtros: efectivos,
    corte,
    resumen: agregado.resumen,
    detalle: agregado.detalle,
    graficos: agregado.graficos,
    avisos: agregado.avisos,
  };

  const consultaId = instantaneas.guardar({
    usuarioId,
    tipo,
    filtros: efectivos,
    datos,
  });

  return { consulta_id: consultaId, ...datos };
}

function marcaTiempo(fecha) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(fecha);
  const valor = (tipo) => partes.find((parte) => parte.type === tipo)?.value ?? "00";
  return `${valor("year")}${valor("month")}${valor("day")}-${valor("hour")}${valor("minute")}${valor("second")}`;
}

function nombreArchivo(tipo, emitidoEn) {
  const nombre = tipo === "UTILIZACION" ? "utilizacion" : "asistencia";
  return `reporte-${nombre}-${marcaTiempo(emitidoEn)}.pdf`;
}

async function exportar(consultaId, usuario) {
  const instantanea = instantaneas.obtener(consultaId);
  if (!instantanea) {
    throw new ErrorApi(
      410,
      "CONSULTA_EXPIRADA",
      "La consulta expiró; vuelve a consultar antes de descargar el reporte"
    );
  }
  if (instantanea.usuarioId !== usuario.id) {
    throw new ErrorApi(404, "CONSULTA_NO_ENCONTRADA", "No se encontró la consulta");
  }

  const emitidoEn = new Date();
  const archivo = nombreArchivo(instantanea.tipo, emitidoEn);
  const emisor = {
    id: usuario.id,
    nombre: `${usuario.nombre} ${usuario.apellido}`.trim(),
  };

  const buffer = await generarPdf({
    ...instantanea.datos,
    emisor,
    emitidoEn,
    consultaId,
    archivo,
  });

  await repositorio.registrarEmision(obtenerPool(), {
    id: crypto.randomUUID(),
    consultaId,
    tecnicoId: usuario.id,
    tipo: instantanea.tipo,
    formato: "PDF",
    emitidoEn,
    filtros: instantanea.filtros,
    resumen: instantanea.datos.resumen,
    archivo,
  });

  return { buffer, archivo, emitidoEn, consultaId, tipo: instantanea.tipo };
}

async function listarPeriodos() {
  return repositorio.listarPeriodos(obtenerPool());
}

function validarFechas(fechaInicio, fechaFin) {
  if (fechaInicio > fechaFin) {
    throw new ErrorApi(400, "VALIDACION", "Los datos enviados no son válidos", [
      {
        campo: "fecha_inicio",
        mensaje: "La fecha de inicio no puede ser posterior a la fecha de fin",
      },
    ]);
  }
}

async function crearPeriodo(datos) {
  try {
    return await repositorio.crearPeriodo(obtenerPool(), datos);
  } catch (error) {
    if (error.code === "23505") {
      throw new ErrorApi(409, "PERIODO_DUPLICADO", "Ya existe un período con ese nombre");
    }
    throw error;
  }
}

async function actualizarPeriodo(id, datos) {
  const pool = obtenerPool();
  const actual = await repositorio.buscarPeriodo(pool, id);
  if (!actual) {
    throw new ErrorApi(404, "PERIODO_NO_ENCONTRADO", "No se encontró el período académico");
  }
  const actualizado = {
    nombre: datos.nombre ?? actual.nombre,
    fecha_inicio: datos.fecha_inicio ?? actual.fecha_inicio,
    fecha_fin: datos.fecha_fin ?? actual.fecha_fin,
  };
  validarFechas(actualizado.fecha_inicio, actualizado.fecha_fin);
  if (await repositorio.tieneFechasFueraPeriodo(
    pool, id, actualizado.fecha_inicio, actualizado.fecha_fin
  )) {
    throw new ErrorApi(
      409,
      "PERIODO_FECHAS_VINCULADAS",
      "Las fechas propuestas dejan sesiones o reservas vinculadas fuera del período"
    );
  }
  try {
    return await repositorio.actualizarPeriodo(pool, id, actualizado);
  } catch (error) {
    if (error.code === "23505") {
      throw new ErrorApi(409, "PERIODO_DUPLICADO", "Ya existe un período con ese nombre");
    }
    throw error;
  }
}

async function crearAsignatura(datos) {
  try {
    return await repositorio.crearAsignatura(obtenerPool(), datos);
  } catch (error) {
    if (error.code === "23505") {
      throw new ErrorApi(409, "ASIGNATURA_CODIGO_DUPLICADO", "Ya existe una asignatura con ese código");
    }
    throw error;
  }
}

function limpiarInstantaneas() {
  instantaneas.limpiar();
}

module.exports = {
  obtenerOpciones,
  consultar,
  exportar,
  listarPeriodos,
  crearPeriodo,
  actualizarPeriodo,
  crearAsignatura,
  limpiarInstantaneas,
};
