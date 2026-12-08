const PDFDocument = require("pdfkit");

const { COLORES } = require("./reportes.agregacion");

const ZONA = "America/Guayaquil";
const MARGEN = 36;
const CABECERA_ALTO = 58;
const PIE_ALTO = 34;
const TITULO_ASISTENCIA = "REPORTE DE ASISTENCIA DE ESTUDIANTES";
const TITULO_UTILIZACION = "REPORTE DE UTILIZACIÓN DE EQUIPOS";

const FORMATO_FECHA_HORA = new Intl.DateTimeFormat("es-EC", {
  timeZone: ZONA,
  dateStyle: "medium",
  timeStyle: "short",
});

const FORMATO_HORA = new Intl.DateTimeFormat("es-EC", {
  timeZone: ZONA,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatearFechaHora(valor) {
  if (!valor) return "—";
  return FORMATO_FECHA_HORA.format(valor instanceof Date ? valor : new Date(valor));
}

function formatearHora(valor) {
  if (!valor) return "—";
  return FORMATO_HORA.format(valor instanceof Date ? valor : new Date(valor));
}

function formatearFechaCorta(valor) {
  if (!valor) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [anio, mes, dia] = valor.split("-");
    return `${dia}/${mes}/${anio}`;
  }
  return formatearFechaHora(valor);
}

function formatearNumero(valor, decimales = 2) {
  if (valor === null || valor === undefined) return "—";
  return Number(valor).toFixed(decimales).replace(".", ",");
}

function recortar(texto, maximo) {
  const valor = String(texto ?? "");
  return valor.length > maximo ? `${valor.slice(0, maximo - 1)}…` : valor;
}

function altoTexto(doc, texto, opciones) {
  return doc.heightOfString(String(texto ?? ""), opciones);
}

function dibujarCabecera(doc, datos) {
  const x = MARGEN;
  const ancho = doc.page.width - MARGEN * 2;
  doc.save();
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(9)
    .text("UNIVERSIDAD NACIONAL DE LOJA", x, 18, { lineBreak: false });
  doc.fillColor("#475569").font("Helvetica").fontSize(7.5)
    .text("Carrera de Computación", x, 31, { lineBreak: false });
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(9)
    .text("LabAssist", x + ancho - 90, 18, { width: 90, align: "right", lineBreak: false });
  doc.fillColor("#475569").font("Helvetica").fontSize(7.5)
    .text("Reportes académicos", x + ancho - 120, 31, { width: 120, align: "right", lineBreak: false });
  doc.strokeColor("#cbd5e1").lineWidth(0.8)
    .moveTo(x, 46).lineTo(x + ancho, 46).stroke();
  doc.restore();
  return 56;
}

function dibujarCaja(doc, x, y, ancho, alto, color = "#ffffff") {
  doc.save();
  doc.roundedRect(x, y, ancho, alto, 5).fillAndStroke(color, "#e2e8f0");
  doc.restore();
}

function escribirLineas(doc, lineas, x, y, ancho, opciones = {}) {
  const { tamano = 8.5, color = "#0f172a", interlineado = 2 } = opciones;
  let actual = y;
  for (const linea of lineas) {
    const alto = altoTexto(doc, linea, { width: ancho, lineGap: interlineado });
    doc.fillColor(color).font("Helvetica").fontSize(tamano)
      .text(linea, x, actual, { width: ancho, lineGap: interlineado });
    actual += alto + 2;
  }
  return actual;
}

function dibujarFiltros(doc, datos, x, y, ancho) {
  const { filtros } = datos;
  const lineas = [];
  lineas.push(`Asignatura: ${filtros.asignatura ? `${filtros.asignatura.codigo ? `${filtros.asignatura.codigo} — ` : ""}${filtros.asignatura.nombre}${filtros.asignatura.ciclo ? ` (${filtros.asignatura.ciclo}${filtros.asignatura.paralelo ? ` ${filtros.asignatura.paralelo}` : ""})` : ""}` : "Todas"}`);
  lineas.push(`Tipo de reporte: ${datos.tipo === "UTILIZACION" ? "Utilización de equipos" : "Asistencia de estudiantes"}`);
  lineas.push(`Período académico: ${filtros.periodo ? `${filtros.periodo.nombre} (${formatearFechaCorta(filtros.periodo.fecha_inicio)} a ${formatearFechaCorta(filtros.periodo.fecha_fin)})` : "No especificado"}`);
  lineas.push(`Laboratorio: ${filtros.laboratorio ? `${filtros.laboratorio.codigo ? `${filtros.laboratorio.codigo} — ` : ""}${filtros.laboratorio.nombre}` : "Todos"}`);
  lineas.push(`Carrera: ${filtros.carrera || "Todas"}    ·    Ciclo: ${filtros.ciclo || "Todos"}`);
  lineas.push(`Paralelo: ${filtros.paralelo || "Todos"}`);
  lineas.push(`Rango de fechas aplicado: ${filtros.fecha_inicio ? formatearFechaCorta(filtros.fecha_inicio) : "sin límite"} a ${filtros.fecha_fin ? formatearFechaCorta(filtros.fecha_fin) : "sin límite"}`);
  lineas.push(`Zona horaria: ${filtros.zona_horaria}. Criterio: ${filtros.criterio_fechas}.`);
  lineas.push(`Filtros no disponibles en el modelo actual: ${filtros.no_aplicados.join(", ")}.`);

  const alto = lineas.reduce(
    (total, linea) => total + altoTexto(doc, linea, { width: ancho - 20, lineGap: 2 }) + 2,
    0
  ) + 24;
  dibujarCaja(doc, x, y, ancho, alto);
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(9)
    .text("Filtros efectivos", x + 10, y + 7, { lineBreak: false });
  escribirLineas(doc, lineas, x + 10, y + 21, ancho - 20, { tamano: 8, color: "#334155" });
  return y + alto + 8;
}

function dibujarResumen(doc, datos, x, y, ancho) {
  const { resumen } = datos;
  const lineas = [];
  if (datos.tipo === "UTILIZACION") {
    lineas.push(`Intervalos: ${resumen.intervalos_total} · Válidos: ${resumen.intervalos_validos} · En curso: ${resumen.intervalos_en_curso} · Anómalos excluidos: ${resumen.intervalos_anomalos}`);
    lineas.push(`Tiempo de utilización registrado: ${resumen.duracion_total} (${formatearNumero(resumen.horas_validas)} h) · Equipos con tiempo válido: ${resumen.computadoras}`);
    lineas.push(resumen.nota);
  } else {
    lineas.push(`Registros incluidos: ${resumen.registros_incluidos} · Registros cerrados: ${resumen.total_registros} · Presentes: ${resumen.presentes} · Ausentes: ${resumen.ausentes} · Pendientes: ${resumen.pendientes}`);
    lineas.push(`Sesiones: ${resumen.sesiones} · Estudiantes: ${resumen.estudiantes} · Asistencia: ${resumen.porcentaje_asistencia === null ? "no calculable" : `${formatearNumero(resumen.porcentaje_asistencia)} %`}`);
    lineas.push(resumen.base_porcentaje
      ? `Base del porcentaje: ${resumen.base_porcentaje}.`
      : "No se calcula porcentaje porque no hay registros de sesiones cerradas.");
  }
  const avisos = datos.avisos || [];
  for (const aviso of avisos) {
    if (datos.tipo === "UTILIZACION" && aviso === resumen.nota) continue;
    lineas.push(`• ${aviso}`);
  }

  const alto = lineas.reduce(
    (total, linea) => total + altoTexto(doc, linea, { width: ancho - 20, lineGap: 2 }) + 2,
    0
  ) + 18;
  dibujarCaja(doc, x, y, ancho, alto, "#f8fafc");
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(9)
    .text("Totales y observaciones", x + 10, y + 7, { lineBreak: false });
  escribirLineas(doc, lineas, x + 10, y + 21, ancho - 20, { tamano: 8, color: "#334155" });
  return y + alto + 8;
}

function dibujarDona(doc, grafico, x, y, ancho, alto) {
  dibujarCaja(doc, x, y, ancho, alto);
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(10)
    .text(grafico.titulo, x + 10, y + 8, { lineBreak: false });

  const centroX = x + 95;
  const centroY = y + alto / 2 + 8;
  const radio = Math.min(58, (alto - 60) / 2);
  const total = grafico.items.reduce((suma, item) => suma + item.valor, 0);
  const dosPi = Math.PI * 2;
  let angulo = -Math.PI / 2;

  for (const item of grafico.items) {
    const barrido = total > 0 ? (item.valor / total) * dosPi : 0;
    if (barrido <= 0) continue;
    if (barrido >= dosPi - 0.0001) {
      doc.circle(centroX, centroY, radio).fill(item.color || COLORES.UTILIZACION);
    } else {
      doc.save();
      doc.moveTo(centroX, centroY);
      doc.arc(centroX, centroY, radio, angulo, angulo + barrido, false);
      doc.closePath();
      doc.fill(item.color || COLORES.UTILIZACION);
      doc.restore();
    }
    angulo += barrido;
  }

  let leyendaY = y + 38;
  for (const item of grafico.items) {
    const porcentaje = total > 0 ? (item.valor * 100) / total : 0;
    doc.save();
    doc.rect(x + 190, leyendaY + 1, 9, 9).fill(item.color || COLORES.UTILIZACION);
    doc.restore();
    doc.fillColor("#0f172a").font("Helvetica").fontSize(8.5)
      .text(`${item.etiqueta}: ${item.valor} (${formatearNumero(porcentaje)} %)`, x + 204, leyendaY, {
        width: ancho - 220,
        lineBreak: false,
      });
    leyendaY += 18;
  }
  doc.fillColor("#64748b").font("Helvetica").fontSize(7.5)
    .text(`Total: ${total} ${grafico.unidad}${grafico.nota ? ` · ${grafico.nota}` : ""}`, x + 10, y + alto - 22, {
      width: ancho - 20,
      lineBreak: false,
      ellipsis: true,
    });
}

function maximoDe(items, claves) {
  return Math.max(
    1,
    ...items.flatMap((item) => claves.map((clave) => Number(item[clave]) || 0))
  );
}

function dibujarBarrasAgrupadas(doc, grafico, x, y, ancho, alto) {
  dibujarCaja(doc, x, y, ancho, alto);
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(10)
    .text(grafico.titulo, x + 10, y + 8, { lineBreak: false });

  doc.save();
  doc.rect(x + 10, y + 27, 9, 9).fill(COLORES.PRESENTE);
  doc.rect(x + 82, y + 27, 9, 9).fill(COLORES.AUSENTE);
  doc.restore();
  doc.fillColor("#334155").font("Helvetica").fontSize(8)
    .text("Presente", x + 23, y + 27, { lineBreak: false })
    .text("Ausente", x + 95, y + 27, { lineBreak: false });

  const etiquetaAncho = 150;
  const areaInicio = x + 10 + etiquetaAncho;
  const areaAncho = ancho - etiquetaAncho - 100;
  const maximo = maximoDe(grafico.items, ["presentes", "ausentes"]);
  let filaY = y + 44;

  for (const item of grafico.items) {
    doc.fillColor("#0f172a").font("Helvetica").fontSize(7.8)
      .text(recortar(item.etiqueta, 28), x + 10, filaY + 2, {
        width: etiquetaAncho - 8,
        lineBreak: false,
        ellipsis: true,
      });
    const anchoPresente = ((item.presentes || 0) / maximo) * areaAncho;
    const anchoAusente = ((item.ausentes || 0) / maximo) * areaAncho;
    if (anchoPresente > 0) {
      doc.rect(areaInicio, filaY + 1, anchoPresente, 7).fill(COLORES.PRESENTE);
    }
    if (anchoAusente > 0) {
      doc.rect(areaInicio, filaY + 10, anchoAusente, 7).fill(COLORES.AUSENTE);
    }
    doc.fillColor("#334155").font("Helvetica").fontSize(7.5)
      .text(`P ${item.presentes || 0} · A ${item.ausentes || 0}`, areaInicio + areaAncho + 5, filaY + 3, {
        width: 88,
        lineBreak: false,
      });
    filaY += 24;
  }

  if (grafico.nota) {
    doc.fillColor("#64748b").font("Helvetica").fontSize(7.5)
      .text(grafico.nota, x + 10, y + alto - 18, { width: ancho - 20, lineBreak: false, ellipsis: true });
  }
}

function dibujarBarrasSimples(doc, grafico, x, y, ancho, alto) {
  dibujarCaja(doc, x, y, ancho, alto);
  doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(10)
    .text(grafico.titulo, x + 10, y + 8, { lineBreak: false });

  const usaHoras = grafico.unidad === "horas";
  const etiquetaAncho = 220;
  const areaInicio = x + 10 + etiquetaAncho;
  const areaAncho = ancho - etiquetaAncho - 150;
  const maximo = usaHoras
    ? Math.max(0.01, ...grafico.items.map((item) => Number(item.horas) || 0))
    : maximoDe(grafico.items, ["total", "valor"]);
  let filaY = y + 30;

  for (const item of grafico.items) {
    doc.fillColor("#0f172a").font("Helvetica").fontSize(7.8)
      .text(recortar(item.etiqueta, 40), x + 10, filaY + 3, {
        width: etiquetaAncho - 8,
        lineBreak: false,
        ellipsis: true,
      });
    const valor = usaHoras ? Number(item.horas) || 0 : Number(item.total ?? item.valor) || 0;
    const anchoBarra = (valor / maximo) * areaAncho;
    const color = item.color || (usaHoras ? COLORES.UTILIZACION : COLORES.ANOMALO);
    if (anchoBarra > 0) {
      doc.rect(areaInicio, filaY + 2, anchoBarra, 11).fill(color);
    }
    const etiqueta = usaHoras
      ? `${formatearNumero(item.horas)} h · ${item.duracion}`
      : `${item.total ?? item.valor} ${grafico.unidad}`;
    doc.fillColor("#334155").font("Helvetica").fontSize(7.5)
      .text(etiqueta, areaInicio + areaAncho + 5, filaY + 3, {
        width: 140,
        lineBreak: false,
        ellipsis: true,
      });
    filaY += 22;
  }

  if (grafico.nota) {
    doc.fillColor("#64748b").font("Helvetica").fontSize(7.5)
      .text(grafico.nota, x + 10, y + alto - 18, { width: ancho - 20, lineBreak: false, ellipsis: true });
  }
}

function altoGrafico(grafico) {
  if (grafico.id === "dona_estados") return 180;
  const filas = Math.max(1, grafico.items.length);
  const incremento = grafico.id === "barras_computadora" || grafico.id === "barras_dimension" ? 22 : 24;
  return 58 + filas * incremento + (grafico.nota ? 22 : 0);
}

function dibujarGrafico(doc, grafico, x, y, ancho) {
  const alto = altoGrafico(grafico);
  if (grafico.id === "dona_estados") {
    dibujarDona(doc, grafico, x, y, ancho, alto);
  } else if (grafico.id === "barras_computadora" || grafico.id === "barras_intervalos") {
    dibujarBarrasSimples(doc, grafico, x, y, ancho, alto);
  } else if (grafico.id === "barras_dimension" && grafico.unidad === "horas") {
    dibujarBarrasSimples(doc, grafico, x, y, ancho, alto);
  } else {
    dibujarBarrasAgrupadas(doc, grafico, x, y, ancho, alto);
  }
  return y + alto + 10;
}

function columnasAsistencia() {
  return [
    { titulo: "Fecha", clave: "fecha", ancho: 54, formato: (valor) => formatearFechaCorta(valor) },
    { titulo: "Laboratorio", clave: "laboratorio", ancho: 80 },
    { titulo: "Carrera", clave: "carrera", ancho: 70 },
    { titulo: "Ciclo", clave: "ciclo", ancho: 34 },
    { titulo: "Paralelo", clave: "paralelo", ancho: 50 },
    { titulo: "Asignatura", clave: "asignatura", ancho: 100, formato: (valor, fila) => fila.asignatura_codigo ? `${fila.asignatura_codigo} · ${valor}` : valor },
    { titulo: "Estudiante", clave: "estudiante", ancho: 105 },
    { titulo: "Cédula", clave: "cedula", ancho: 52 },
    { titulo: "Estado", clave: "estado", ancho: 48 },
    { titulo: "Entrada", clave: "entrada", ancho: 40, formato: (valor) => formatearHora(valor) },
    { titulo: "Salida", clave: "salida", ancho: 40, formato: (valor) => formatearHora(valor) },
    { titulo: "PC", clave: "codigo_pc", ancho: 40 },
    { titulo: "Sesión", clave: "sesion_id", ancho: 30 },
  ];
}

function columnasUtilizacion() {
  return [
    { titulo: "Fecha", clave: "fecha", ancho: 50, formato: (valor) => formatearFechaCorta(valor) },
    { titulo: "Laboratorio", clave: "laboratorio", ancho: 80 },
    { titulo: "PC", clave: "codigo_pc", ancho: 40 },
    { titulo: "Estudiante", clave: "estudiante", ancho: 95 },
    { titulo: "Cédula", clave: "cedula", ancho: 52 },
    { titulo: "Carrera", clave: "carrera", ancho: 70 },
    { titulo: "Ciclo", clave: "ciclo", ancho: 32 },
    { titulo: "Paralelo", clave: "paralelo", ancho: 50 },
    { titulo: "Asignatura", clave: "asignatura", ancho: 85, formato: (valor, fila) => fila.asignatura_codigo ? `${fila.asignatura_codigo} · ${valor}` : valor },
    { titulo: "Entrada", clave: "entrada", ancho: 40, formato: (valor) => formatearHora(valor) },
    { titulo: "Salida", clave: "salida", ancho: 40, formato: (valor) => formatearHora(valor) },
    { titulo: "Duración", clave: "duracion", ancho: 68, formato: (valor, fila) => {
      if (fila.estado === "EN_CURSO") return "En curso";
      if (fila.estado === "ANOMALO") return `Excluido: ${fila.motivo || "anómalo"}`;
      return valor || "—";
    } },
    { titulo: "Estado", clave: "estado", ancho: 48 },
  ];
}

function dibujarTabla(doc, { filas, columnas, x, y, ancho, limiteInferior, nuevaPagina }) {
  const alturaFila = 13;
  const alturaCabecera = 16;
  let actual = y;

  function cabecera() {
    doc.save();
    doc.rect(x, actual, ancho, alturaCabecera).fill("#1e3a8a");
    doc.restore();
    let columnaX = x;
    for (const columna of columnas) {
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(7)
        .text(columna.titulo, columnaX + 3, actual + 4, {
          width: columna.ancho - 6,
          height: alturaCabecera - 5,
          lineBreak: false,
          ellipsis: true,
        });
      columnaX += columna.ancho;
    }
    actual += alturaCabecera;
  }

  cabecera();
  for (let indice = 0; indice < filas.length; indice += 1) {
    if (actual + alturaFila > limiteInferior) {
      actual = nuevaPagina();
      cabecera();
    }
    const fila = filas[indice];
    doc.save();
    doc.rect(x, actual, ancho, alturaFila).fill(indice % 2 === 0 ? "#ffffff" : "#f8fafc");
    doc.strokeColor("#e2e8f0").lineWidth(0.4)
      .moveTo(x, actual + alturaFila).lineTo(x + ancho, actual + alturaFila).stroke();
    doc.restore();
    let columnaX = x;
    for (const columna of columnas) {
      const valor = columna.formato
        ? columna.formato(fila[columna.clave], fila)
        : fila[columna.clave];
      doc.fillColor("#0f172a").font("Helvetica").fontSize(6.9)
        .text(String(valor ?? "—"), columnaX + 3, actual + 3, {
          width: columna.ancho - 6,
          height: alturaFila - 3,
          lineBreak: false,
          ellipsis: true,
        });
      columnaX += columna.ancho;
    }
    actual += alturaFila;
  }
  return actual;
}

function dibujarFirma(doc, datos, x, y, ancho) {
  doc.moveTo(x, y).lineTo(x + 240, y).strokeColor("#334155").lineWidth(0.8).stroke();
  doc.fillColor("#334155").font("Helvetica").fontSize(8)
    .text("Firma del Técnico Docente", x, y + 5, { width: 240, align: "center" });
  doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(8.5)
    .text(datos.emisor.nombre, x, y + 18, { width: 240, align: "center" });
  doc.fillColor("#64748b").font("Helvetica").fontSize(7)
    .text("Espacio para firma manuscrita. El documento no incluye firma digital ni certificación criptográfica.",
      x, y + 34, { width: ancho });
}

function generarPdf(datos) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margins: { top: MARGEN, bottom: MARGEN, left: MARGEN, right: MARGEN },
      bufferPages: true,
      info: {
        Title: datos.tipo === "UTILIZACION" ? TITULO_UTILIZACION : TITULO_ASISTENCIA,
        Author: "LabAssist",
        Subject: "Reporte académico",
        Creator: "LabAssist",
      },
    });

    const partes = [];
    doc.on("data", (parte) => partes.push(parte));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);

    const anchoPagina = doc.page.width - MARGEN * 2;
    const limiteInferior = doc.page.height - PIE_ALTO - 10;
    const contenidoSuperior = CABECERA_ALTO + 8;
    let y = contenidoSuperior;

    function nuevaPagina() {
      doc.addPage();
      return contenidoSuperior;
    }

    function asegurar(alto) {
      if (y + alto > limiteInferior) {
        doc.addPage();
        y = contenidoSuperior;
      }
    }

    doc.on("pageAdded", () => dibujarCabecera(doc, datos));
    dibujarCabecera(doc, datos);

    doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(16)
      .text(datos.tipo === "UTILIZACION" ? TITULO_UTILIZACION : TITULO_ASISTENCIA,
        MARGEN, y, { width: anchoPagina, lineBreak: false });
    y += 24;

    const emision = `Emitido: ${formatearFechaHora(datos.emitidoEn)} (${ZONA}) · Emisor: ${datos.emisor.nombre} · Formato: PDF`;
    doc.fillColor("#334155").font("Helvetica").fontSize(8.5)
      .text(emision, MARGEN, y, { width: anchoPagina, lineBreak: false });
    y += 14;
    doc.fillColor("#64748b").font("Helvetica").fontSize(7.5)
      .text(`ID de consulta: ${datos.consultaId} · Archivo: ${datos.archivo}`, MARGEN, y, {
        width: anchoPagina,
        lineBreak: false,
      });
    y += 18;

    asegurar(140);
    y = dibujarFiltros(doc, datos, MARGEN, y, anchoPagina);
    asegurar(120);
    y = dibujarResumen(doc, datos, MARGEN, y, anchoPagina);

    const seleccion = datos.graficos?.seleccion || [];
    if (seleccion.length > 0) {
      asegurar(30 + altoGrafico(seleccion[0]) + 10);
      doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(11)
        .text("Gráficos", MARGEN, y, { lineBreak: false });
      y += 18;
      for (const grafico of seleccion) {
        const alto = altoGrafico(grafico);
        asegurar(alto + 12);
        y = dibujarGrafico(doc, grafico, MARGEN, y, anchoPagina);
      }
    } else {
      asegurar(30);
      doc.fillColor("#64748b").font("Helvetica").fontSize(8.5)
        .text("No se generan gráficos porque los datos no permiten una comparación o distribución legible.",
          MARGEN, y, { width: anchoPagina });
      y += 20;
    }

    asegurar(47);
    doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(11)
      .text("Detalle de resultados", MARGEN, y, { lineBreak: false });
    y += 18;

    const columnas = datos.tipo === "UTILIZACION" ? columnasUtilizacion() : columnasAsistencia();
    if (datos.detalle.length === 0) {
      doc.fillColor("#64748b").font("Helvetica").fontSize(8.5)
        .text("Sin resultados para los filtros seleccionados. No se inventan registros ni totales.",
          MARGEN, y, { width: anchoPagina });
      y += 22;
    } else {
      y = dibujarTabla(doc, {
        filas: datos.detalle,
        columnas,
        x: MARGEN,
        y,
        ancho: anchoPagina,
        limiteInferior,
        nuevaPagina,
      });
    }

    asegurar(58);
    dibujarFirma(doc, datos, MARGEN, y + 8, anchoPagina);

    const rango = doc.bufferedPageRange();
    for (let indice = 0; indice < rango.count; indice += 1) {
      doc.switchToPage(rango.start + indice);
      doc.fillColor("#64748b").font("Helvetica").fontSize(7)
        .text(`Página ${indice + 1} de ${rango.count} · LabAssist · ${formatearFechaHora(datos.emitidoEn)} (${ZONA})`,
          MARGEN, doc.page.height - MARGEN - 10, {
            width: anchoPagina,
            align: "center",
            lineBreak: false,
          });
    }

    doc.end();
  });
}

module.exports = { generarPdf, formatearFechaHora, formatearFechaCorta, formatearHora, formatearNumero };
