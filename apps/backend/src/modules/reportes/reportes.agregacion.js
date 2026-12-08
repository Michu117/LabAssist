const ZONA = "America/Guayaquil";
const FORMATO_FECHA = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const COLORES = {
  PRESENTE: "#15803d",
  AUSENTE: "#b91c1c",
  UTILIZACION: "#1d4ed8",
  EN_CURSO: "#d97706",
  ANOMALO: "#64748b",
};

function fechaLocal(valor) {
  return FORMATO_FECHA.format(valor instanceof Date ? valor : new Date(valor));
}

function etiquetaMes(clave) {
  const [anio, mes] = clave.split("-");
  return `${mes}/${anio}`;
}

function etiquetaLaboratorio(codigo, nombre) {
  return codigo ? `${codigo} — ${nombre}` : nombre;
}

function redondear(valor, decimales) {
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}

function horasDecimales(segundos) {
  return redondear(Math.max(0, segundos) / 3600, 2);
}

function formatearDuracion(segundos) {
  const total = Math.max(0, Math.round(segundos));
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const restantes = total % 60;
  if (horas > 0) return `${horas} h ${minutos} min`;
  if (minutos > 0) return `${minutos} min${restantes > 0 ? ` ${restantes} s` : ""}`;
  return `${restantes} s`;
}

function sesionCerrada(fila) {
  return fila.sesion_estado === "FINALIZADA"
    || (fila.sesion_estado === null && fila.fin !== null);
}

function dimensionElegida(registros) {
  const dimensiones = [
    {
      id: "carrera",
      etiqueta: "Carrera",
      clave: (registro) => registro.carrera,
      valor: (registro) => registro.carrera,
    },
    {
      id: "ciclo",
      etiqueta: "Ciclo",
      clave: (registro) => (registro.ciclo == null
        ? null
        : `${registro.carrera ?? ""}|${registro.ciclo}`),
      valor: (registro) => (registro.carrera
        ? `${registro.ciclo} (${registro.carrera})`
        : registro.ciclo),
    },
    {
      id: "paralelo",
      etiqueta: "Paralelo",
      clave: (registro) => registro.paralelo ?? null,
      valor: (registro) => registro.paralelo,
    },
    {
      id: "asignatura",
      etiqueta: "Asignatura",
      clave: (registro) => registro.asignatura_id ?? registro.asignatura ?? null,
      valor: (registro) => {
        const nombre = registro.asignatura_codigo
          ? `${registro.asignatura_codigo} · ${registro.asignatura}`
          : registro.asignatura;
        return nombre && registro.ciclo
          ? `${nombre} (${registro.ciclo}${registro.paralelo ? ` ${registro.paralelo}` : ""})`
          : nombre;
      },
    },
    {
      id: "periodo",
      etiqueta: "Período académico",
      clave: (registro) => registro.periodo_id ?? null,
      valor: (registro) => registro.periodo,
    },
    {
      id: "laboratorio",
      etiqueta: "Laboratorio",
      clave: (registro) => String(registro.laboratorio_id),
      valor: (registro) => registro.laboratorio,
    },
  ];
  return dimensiones.find((dimension) => {
    const valores = new Set(
      registros.map((registro) => dimension.clave(registro)).filter((valor) => valor != null)
    );
    return valores.size >= 2;
  }) || null;
}

function topAsistencia(items, maximo = 10) {
  if (items.length <= maximo) {
    return { items, truncado: false, total_categorias: items.length, agrupadas: 0 };
  }
  const cabeza = items.slice(0, maximo);
  const resto = items.slice(maximo);
  const otros = resto.reduce(
    (acumulado, item) => ({
      clave: "otros",
      etiqueta: `Otros (${resto.length})`,
      presentes: acumulado.presentes + item.presentes,
      ausentes: acumulado.ausentes + item.ausentes,
      total: acumulado.total + item.total,
    }),
    { clave: "otros", etiqueta: `Otros (${resto.length})`, presentes: 0, ausentes: 0, total: 0 }
  );
  return {
    items: [...cabeza, otros],
    truncado: true,
    total_categorias: items.length,
    agrupadas: resto.length,
  };
}

function topUtilizacion(items, maximo = 10) {
  if (items.length <= maximo) {
    return { items, truncado: false, total_categorias: items.length, agrupadas: 0 };
  }
  const cabeza = items.slice(0, maximo);
  const resto = items.slice(maximo);
  const segundos = resto.reduce((total, item) => total + item.segundos, 0);
  const otros = {
    clave: "otros",
    etiqueta: `Otros (${resto.length})`,
    segundos,
    horas: horasDecimales(segundos),
    duracion: formatearDuracion(segundos),
  };
  return {
    items: [...cabeza, otros],
    truncado: true,
    total_categorias: items.length,
    agrupadas: resto.length,
  };
}

function barrasDimensionAsistencia(detalle) {
  const registros = detalle.filter((registro) => registro.estado !== "PENDIENTE");
  const dimension = dimensionElegida(registros);
  if (!dimension) return null;
  const grupos = new Map();
  for (const registro of registros) {
    const clave = dimension.clave(registro);
    if (clave == null) continue;
    const valor = dimension.valor(registro);
    if (!grupos.has(clave)) {
      grupos.set(clave, { clave, etiqueta: valor, presentes: 0, ausentes: 0, total: 0 });
    }
    const grupo = grupos.get(clave);
    if (registro.estado === "PRESENTE") grupo.presentes += 1;
    else grupo.ausentes += 1;
    grupo.total += 1;
  }
  const items = [...grupos.values()]
    .sort((a, b) => b.total - a.total || a.etiqueta.localeCompare(b.etiqueta));
  if (items.length < 2) return null;
  const top = topAsistencia(items);
  return {
    id: "barras_dimension",
    dimension: dimension.id,
    titulo: `Asistencias registradas por ${dimension.etiqueta.toLowerCase()}`,
    unidad: "registros",
    items: top.items,
    truncado: top.truncado,
    total_categorias: top.total_categorias,
    nota: top.truncado
      ? `Se muestran las 10 categorías con más registros; "Otros" agrupa las ${top.agrupadas} categorías restantes.`
      : null,
  };
}

function barrasFechaAsistencia(detalle) {
  const registros = detalle.filter((registro) => registro.estado !== "PENDIENTE");
  if (registros.length === 0) return null;
  const fechas = [...new Set(registros.map((registro) => registro.fecha))];
  if (fechas.length < 2) return null;

  let granularidad = "dia";
  let claveDe = (registro) => registro.fecha;
  if (fechas.length > 12) {
    granularidad = "mes";
    claveDe = (registro) => registro.fecha.slice(0, 7);
  }

  const grupos = new Map();
  for (const registro of registros) {
    const clave = claveDe(registro);
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave,
        etiqueta: granularidad === "mes" ? etiquetaMes(clave) : clave,
        presentes: 0,
        ausentes: 0,
        total: 0,
      });
    }
    const grupo = grupos.get(clave);
    if (registro.estado === "PRESENTE") grupo.presentes += 1;
    else grupo.ausentes += 1;
    grupo.total += 1;
  }

  let items = [...grupos.values()].sort((a, b) => a.clave.localeCompare(b.clave));
  let truncado = false;
  if (items.length > 12) {
    items = items.slice(-12);
    truncado = true;
  }
  return {
    id: "barras_fecha",
    titulo: "Asistencias registradas por fecha",
    granularidad,
    unidad: "registros",
    items,
    truncado,
    nota: truncado
      ? "Se muestran los últimos 12 períodos con datos; el total global incluye todos los registros."
      : granularidad === "mes"
        ? "La granularidad es mensual porque hay más de 12 fechas con datos."
        : null,
  };
}

function agregarAsistencia(filas) {
  const grupos = new Map();
  for (const fila of filas) {
    const clave = `${fila.sesion_id}:${fila.estudiante_id}`;
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        sesion_id: fila.sesion_id,
        inicio: fila.inicio,
        fin: fila.fin,
        sesion_estado: fila.sesion_estado,
        laboratorio_id: fila.laboratorio_id,
        laboratorio_codigo: fila.laboratorio_codigo,
        laboratorio: fila.laboratorio,
        estudiante_id: fila.estudiante_id,
        estudiante_nombre: fila.estudiante_nombre,
        estudiante_apellido: fila.estudiante_apellido,
        cedula: fila.cedula,
        carrera: fila.carrera,
        ciclo: fila.ciclo,
        paralelo: fila.paralelo,
        asignatura_id: fila.asignatura_id,
        asignatura_codigo: fila.asignatura_codigo,
        asignatura: fila.asignatura,
        periodo_id: fila.periodo_id,
        periodo: fila.periodo,
        confirmaciones: [],
      });
    }
    const grupo = grupos.get(clave);
    if (fila.asistencia_confirmada_en) {
      grupo.confirmaciones.push({
        entrada: new Date(fila.asistencia_confirmada_en),
        salida: fila.ocupacion_finalizada_en
          ? new Date(fila.ocupacion_finalizada_en)
          : null,
        computadora_id: fila.computadora_id,
        codigo_pc: fila.codigo_pc,
      });
    }
  }

  const detalle = [];
  let presentes = 0;
  let ausentes = 0;
  let pendientes = 0;
  const sesiones = new Set();
  const estudiantes = new Set();

  for (const grupo of grupos.values()) {
    const cerrada = sesionCerrada(grupo);
    const confirmaciones = grupo.confirmaciones
      .sort((a, b) => a.entrada.getTime() - b.entrada.getTime());
    let estado;
    let entrada = null;
    let salida = null;
    let computadoraId = null;
    let codigoPc = null;

    if (confirmaciones.length > 0) {
      estado = "PRESENTE";
      entrada = confirmaciones[0].entrada;
      computadoraId = confirmaciones[0].computadora_id;
      codigoPc = confirmaciones[0].codigo_pc;
      const salidas = confirmaciones.map((confirmacion) => confirmacion.salida).filter(Boolean);
      if (salidas.length > 0) {
        salida = new Date(Math.max(...salidas.map((valor) => valor.getTime())));
      } else if (cerrada && grupo.fin) {
        salida = new Date(grupo.fin);
      }
      presentes += 1;
    } else if (cerrada) {
      estado = "AUSENTE";
      ausentes += 1;
    } else {
      estado = "PENDIENTE";
      pendientes += 1;
    }

    const codigos = [...new Set(
      confirmaciones.map((confirmacion) => confirmacion.codigo_pc).filter(Boolean)
    )];

    detalle.push({
      sesion_id: grupo.sesion_id,
      fecha: fechaLocal(grupo.inicio),
      inicio: grupo.inicio instanceof Date ? grupo.inicio.toISOString() : grupo.inicio,
      laboratorio_id: grupo.laboratorio_id,
      laboratorio: etiquetaLaboratorio(grupo.laboratorio_codigo, grupo.laboratorio),
      carrera: grupo.carrera,
      ciclo: grupo.ciclo,
      paralelo: grupo.paralelo,
      asignatura_id: grupo.asignatura_id,
      asignatura_codigo: grupo.asignatura_codigo,
      asignatura: grupo.asignatura,
      periodo_id: grupo.periodo_id,
      periodo: grupo.periodo,
      estudiante_id: grupo.estudiante_id,
      estudiante: `${grupo.estudiante_nombre} ${grupo.estudiante_apellido}`.trim(),
      cedula: grupo.cedula,
      estado,
      entrada: entrada ? entrada.toISOString() : null,
      salida: salida ? salida.toISOString() : null,
      computadora_id: computadoraId,
      codigo_pc: codigos.length > 0 ? codigos.join(", ") : (codigoPc ?? null),
    });
    sesiones.add(grupo.sesion_id);
    estudiantes.add(grupo.estudiante_id);
  }

  detalle.sort(
    (a, b) => a.inicio.localeCompare(b.inicio) || a.estudiante.localeCompare(b.estudiante)
  );

  const cerrados = presentes + ausentes;
  const resumen = {
    total_registros: cerrados,
    registros_incluidos: detalle.length,
    presentes,
    ausentes,
    pendientes,
    sesiones: sesiones.size,
    estudiantes: estudiantes.size,
    porcentaje_asistencia: cerrados > 0 ? redondear((presentes * 100) / cerrados, 2) : null,
    base_porcentaje: cerrados > 0
      ? "registros estudiante-sesión de sesiones cerradas"
      : null,
  };

  const seleccion = [];
  if (presentes > 0 && ausentes > 0) {
    seleccion.push({
      id: "dona_estados",
      titulo: "Distribución de estados registrados",
      unidad: "registros",
      total: cerrados,
      items: [
        { clave: "PRESENTE", etiqueta: "Presente", valor: presentes, color: COLORES.PRESENTE },
        { clave: "AUSENTE", etiqueta: "Ausente", valor: ausentes, color: COLORES.AUSENTE },
      ],
      nota: "Base: registros estudiante-sesión de sesiones cerradas. No representa estudiantes únicos.",
    });
  }

  const dimension = barrasDimensionAsistencia(detalle);
  if (dimension) seleccion.push(dimension);

  if (seleccion.length < 2) {
    const fecha = barrasFechaAsistencia(detalle);
    if (fecha) seleccion.push(fecha);
  }

  const avisos = [];
  if (detalle.length === 0) {
    avisos.push("Sin registros de asistencia para los filtros seleccionados.");
  } else {
    if (cerrados === 0) {
      avisos.push(
        `No hay registros de sesiones cerradas. Los ${pendientes} registros restantes están en sesiones abiertas sin confirmar y no se consideran ausencias.`
      );
    } else if (pendientes > 0) {
      avisos.push(
        `Se excluyen ${pendientes} registros de sesiones abiertas sin confirmar; no se consideran ausencias.`
      );
    }
    if (presentes === 0 || ausentes === 0) {
      avisos.push("Solo hay registros de un estado; no se genera un gráfico de pastel.");
    }
    if (seleccion.length === 0) {
      avisos.push("No hay datos suficientes para graficar; se muestra el detalle y los totales.");
    }
  }

  return { resumen, detalle, graficos: { seleccion }, avisos };
}

function agregarUtilizacion(filas) {
  const intervalos = filas.map((fila) => {
    const entrada = new Date(fila.asistencia_confirmada_en);
    const cerrada = sesionCerrada(fila);
    let salida = null;
    if (fila.ocupacion_finalizada_en) salida = new Date(fila.ocupacion_finalizada_en);
    else if (cerrada && fila.fin) salida = new Date(fila.fin);

    const base = {
      reserva_id: fila.reserva_id,
      sesion_id: fila.sesion_id,
      fecha: fechaLocal(fila.inicio),
      inicio: fila.inicio instanceof Date ? fila.inicio.toISOString() : fila.inicio,
      laboratorio_id: fila.laboratorio_id,
      laboratorio: etiquetaLaboratorio(fila.laboratorio_codigo, fila.laboratorio),
      computadora_id: fila.computadora_id,
      codigo_pc: fila.codigo_pc,
      carrera: fila.carrera,
      ciclo: fila.ciclo,
      paralelo: fila.paralelo,
      asignatura_id: fila.asignatura_id,
      asignatura_codigo: fila.asignatura_codigo,
      asignatura: fila.asignatura,
      periodo_id: fila.periodo_id,
      periodo: fila.periodo,
      estudiante_id: fila.estudiante_id,
      estudiante: `${fila.estudiante_nombre} ${fila.estudiante_apellido}`.trim(),
      cedula: fila.cedula,
      entrada: entrada.toISOString(),
      salida: salida ? salida.toISOString() : null,
      entradaMs: entrada.getTime(),
      salidaMs: salida ? salida.getTime() : null,
      estado: null,
      segundos: null,
      duracion: null,
      motivo: null,
    };

    if (!salida) {
      return { ...base, estado: "EN_CURSO" };
    }
    if (salida.getTime() < entrada.getTime()) {
      return {
        ...base,
        estado: "ANOMALO",
        motivo: "salida anterior a la entrada",
      };
    }
    const segundos = Math.round((salida.getTime() - entrada.getTime()) / 1000);
    return {
      ...base,
      estado: "COMPLETO",
      segundos,
      duracion: formatearDuracion(segundos),
    };
  });

  intervalos.sort(
    (a, b) => a.computadora_id - b.computadora_id
      || a.entradaMs - b.entradaMs
      || a.reserva_id - b.reserva_id
  );

  const ultimoFin = new Map();
  for (const intervalo of intervalos) {
    if (intervalo.estado === "COMPLETO") {
      const previo = ultimoFin.get(intervalo.computadora_id);
      if (previo !== undefined && intervalo.entradaMs < previo) {
        intervalo.estado = "ANOMALO";
        intervalo.motivo = "intervalo superpuesto con otro uso del mismo equipo";
        intervalo.segundos = null;
        intervalo.duracion = null;
      }
      ultimoFin.set(
        intervalo.computadora_id,
        Math.max(previo ?? Number.NEGATIVE_INFINITY, intervalo.salidaMs)
      );
    }
  }

  const validos = intervalos.filter((intervalo) => intervalo.estado === "COMPLETO");
  const enCurso = intervalos.filter((intervalo) => intervalo.estado === "EN_CURSO");
  const anomalos = intervalos.filter((intervalo) => intervalo.estado === "ANOMALO");
  const segundosValidos = validos.reduce((total, intervalo) => total + intervalo.segundos, 0);

  const resumen = {
    intervalos_total: intervalos.length,
    intervalos_validos: validos.length,
    intervalos_en_curso: enCurso.length,
    intervalos_anomalos: anomalos.length,
    segundos_validos: segundosValidos,
    horas_validas: horasDecimales(segundosValidos),
    duracion_total: formatearDuracion(segundosValidos),
    computadoras: new Set(validos.map((intervalo) => intervalo.computadora_id)).size,
    nota: "Tiempo de utilización registrado: desde la confirmación de asistencia hasta el cierre de la sesión. No representa actividad física comprobada del equipo.",
  };

  const detalle = intervalos
    .map(({ entradaMs, salidaMs, ...intervalo }) => intervalo)
    .sort(
      (a, b) => a.inicio.localeCompare(b.inicio)
        || a.laboratorio.localeCompare(b.laboratorio)
        || a.codigo_pc.localeCompare(b.codigo_pc)
    );

  const seleccion = [];

  const porComputadora = new Map();
  for (const intervalo of validos) {
    const clave = String(intervalo.computadora_id);
    if (!porComputadora.has(clave)) {
      porComputadora.set(clave, {
        clave,
        etiqueta: `${intervalo.codigo_pc} — ${intervalo.laboratorio}`,
        codigo_pc: intervalo.codigo_pc,
        laboratorio: intervalo.laboratorio,
        segundos: 0,
      });
    }
    porComputadora.get(clave).segundos += intervalo.segundos;
  }
  const itemsComputadora = [...porComputadora.values()]
    .map((item) => ({
      ...item,
      horas: horasDecimales(item.segundos),
      duracion: formatearDuracion(item.segundos),
    }))
    .sort((a, b) => b.segundos - a.segundos || a.etiqueta.localeCompare(b.etiqueta));

  if (itemsComputadora.length >= 2) {
    const top = topUtilizacion(itemsComputadora);
    seleccion.push({
      id: "barras_computadora",
      titulo: "Tiempo registrado por computadora",
      unidad: "horas",
      items: top.items,
      truncado: top.truncado,
      total_categorias: top.total_categorias,
      nota: top.truncado
        ? `Se muestran los 10 equipos con más tiempo; "Otros" agrupa los ${top.agrupadas} equipos restantes.`
        : null,
    });
  }

  const dimension = dimensionElegida(validos);
  if (dimension) {
    const grupos = new Map();
    for (const intervalo of validos) {
      const clave = dimension.clave(intervalo);
      if (clave == null) continue;
      if (!grupos.has(clave)) {
        grupos.set(clave, {
          clave,
          etiqueta: dimension.valor(intervalo),
          segundos: 0,
        });
      }
      grupos.get(clave).segundos += intervalo.segundos;
    }
    const items = [...grupos.values()]
      .map((item) => ({
        ...item,
        horas: horasDecimales(item.segundos),
        duracion: formatearDuracion(item.segundos),
      }))
      .sort((a, b) => b.segundos - a.segundos || a.etiqueta.localeCompare(b.etiqueta));
    if (items.length >= 2) {
      const top = topUtilizacion(items);
      seleccion.push({
        id: "barras_dimension",
        dimension: dimension.id,
        titulo: `Tiempo registrado por ${dimension.etiqueta.toLowerCase()}`,
        unidad: "horas",
        items: top.items,
        truncado: top.truncado,
        total_categorias: top.total_categorias,
        nota: top.truncado
          ? `Se muestran las 10 categorías con más tiempo; "Otros" agrupa las ${top.agrupadas} categorías restantes.`
          : null,
      });
    }
  }

  if (seleccion.length === 0) {
    const estados = [
      { clave: "COMPLETO", etiqueta: "Completos", total: resumen.intervalos_validos, color: COLORES.UTILIZACION },
      { clave: "EN_CURSO", etiqueta: "En curso", total: resumen.intervalos_en_curso, color: COLORES.EN_CURSO },
      { clave: "ANOMALO", etiqueta: "Anómalos excluidos", total: resumen.intervalos_anomalos, color: COLORES.ANOMALO },
    ].filter((item) => item.total > 0);
    if (estados.length >= 2) {
      seleccion.push({
        id: "barras_intervalos",
        titulo: "Estado de los intervalos registrados",
        unidad: "intervalos",
        items: estados,
        nota: "Solo los intervalos completos y válidos suman tiempo de utilización.",
      });
    }
  }

  const avisos = [resumen.nota];
  if (intervalos.length === 0) {
    avisos.push("Sin intervalos de utilización registrados para los filtros seleccionados.");
  } else if (validos.length === 0) {
    avisos.push("No hay intervalos completos y válidos; no se calcula tiempo de utilización.");
  }
  if (enCurso.length > 0) {
    avisos.push(`Se excluyen ${enCurso.length} intervalos en curso del total definitivo.`);
  }
  if (anomalos.length > 0) {
    avisos.push(
      `Se excluyen ${anomalos.length} intervalos anómalos (salida inválida o superposición) del total.`
    );
  }
  if (resumen.computadoras === 1) {
    avisos.push("Solo hay un equipo con tiempo válido; no se genera comparación por equipo.");
  }
  if (seleccion.length === 0 && intervalos.length > 0) {
    avisos.push("No hay datos suficientes para graficar; se muestra el detalle y los totales.");
  }

  return { resumen, detalle, graficos: { seleccion }, avisos };
}

module.exports = {
  COLORES,
  fechaLocal,
  etiquetaLaboratorio,
  formatearDuracion,
  horasDecimales,
  agregarAsistencia,
  agregarUtilizacion,
};
