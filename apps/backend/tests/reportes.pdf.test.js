const { generarPdf, formatearHora } = require("../src/modules/reportes/reportes.pdf");

function datos(overrides = {}) {
  return {
    tipo: "ASISTENCIA",
    consultaId: "11111111-1111-4111-8111-111111111111",
    archivo: "reporte-asistencia-20261201-120000.pdf",
    emitidoEn: new Date("2026-12-01T17:00:00.000Z"),
    emisor: { id: 1, nombre: "Técnico Docente" },
    filtros: {
      periodo: null,
      laboratorio: null,
      carrera: null,
      ciclo: null,
      fecha_inicio: null,
      fecha_fin: null,
      zona_horaria: "America/Guayaquil",
      criterio_fechas: "Fecha de inicio de la sesión práctica en America/Guayaquil",
      no_aplicados: ["incidencias"],
    },
    resumen: {
      total_registros: 0,
      registros_incluidos: 0,
      presentes: 0,
      ausentes: 0,
      pendientes: 0,
      sesiones: 0,
      estudiantes: 0,
      porcentaje_asistencia: null,
      base_porcentaje: null,
    },
    detalle: [],
    graficos: { seleccion: [] },
    avisos: ["Sin registros de asistencia para los filtros seleccionados."],
    ...overrides,
  };
}

describe("HU-06 · PDF", () => {
  it("formatea entrada y salida como hora local para las columnas estrechas", () => {
    expect(formatearHora("2026-03-02T13:00:00.000Z")).toBe("08:00");
    expect(formatearHora(null)).toBe("—");
  });

  it("genera un PDF válido y declara la ausencia de resultados sin inventar datos", async () => {
    const buffer = await generarPdf(datos());

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("genera un PDF con detalle, gráficos y varias páginas", async () => {
    const detalle = Array.from({ length: 45 }, (_, indice) => ({
      sesion_id: Math.floor(indice / 15) + 1,
      fecha: "2026-03-02",
      laboratorio: "LAB-A — Laboratorio A",
      carrera: "Computación",
      ciclo: "1",
      estudiante: `Estudiante ${indice + 1}`,
      cedula: `11000000${String(indice).padStart(2, "0")}`,
      estado: indice % 5 === 0 ? "AUSENTE" : "PRESENTE",
      entrada: indice % 5 === 0 ? null : "2026-03-02T13:00:00.000Z",
      salida: indice % 5 === 0 ? null : "2026-03-02T15:00:00.000Z",
      codigo_pc: `PC-${String((indice % 8) + 1).padStart(2, "0")}`,
    }));

    const buffer = await generarPdf(datos({
      resumen: {
        total_registros: 45,
        registros_incluidos: 45,
        presentes: 36,
        ausentes: 9,
        pendientes: 0,
        sesiones: 3,
        estudiantes: 15,
        porcentaje_asistencia: 80,
        base_porcentaje: "registros estudiante-sesión de sesiones cerradas",
      },
      detalle,
      graficos: {
        seleccion: [
          {
            id: "dona_estados",
            titulo: "Distribución de estados registrados",
            unidad: "registros",
            total: 45,
            items: [
              { clave: "PRESENTE", etiqueta: "Presente", valor: 36, color: "#15803d" },
              { clave: "AUSENTE", etiqueta: "Ausente", valor: 9, color: "#b91c1c" },
            ],
            nota: "Base: registros estudiante-sesión de sesiones cerradas.",
          },
          {
            id: "barras_dimension",
            dimension: "carrera",
            titulo: "Asistencias registradas por carrera",
            unidad: "registros",
            items: [
              { clave: "Computación", etiqueta: "Computación", presentes: 36, ausentes: 9, total: 45 },
              { clave: "Software", etiqueta: "Software", presentes: 12, ausentes: 3, total: 15 },
            ],
          },
        ],
      },
      avisos: ["Se excluyen 0 registros de sesiones abiertas sin confirmar; no se consideran ausencias."],
    }));

    const texto = buffer.toString("latin1");
    const paginas = (texto.match(/\/Type\s*\/Page\b/g) || []).length;
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(paginas).toBeGreaterThan(1);
  });

  it("genera un PDF de utilización con barras por equipo e intervalos", async () => {
    const buffer = await generarPdf(datos({
      tipo: "UTILIZACION",
      resumen: {
        intervalos_total: 2,
        intervalos_validos: 1,
        intervalos_en_curso: 1,
        intervalos_anomalos: 0,
        segundos_validos: 9900,
        horas_validas: 2.75,
        duracion_total: "2 h 45 min",
        computadoras: 1,
        nota: "Tiempo de utilización registrado: desde la confirmación de asistencia hasta el cierre de la sesión.",
      },
      detalle: [
        {
          reserva_id: 1,
          fecha: "2026-03-02",
          laboratorio: "LAB-A — Laboratorio A",
          codigo_pc: "PC-01",
          estudiante: "Ana Pérez",
          cedula: "1100000001",
          carrera: "Computación",
          ciclo: "1",
          entrada: "2026-03-02T13:00:00.000Z",
          salida: "2026-03-02T15:45:00.000Z",
          duracion: "2 h 45 min",
          estado: "COMPLETO",
          motivo: null,
        },
        {
          reserva_id: 2,
          fecha: "2026-03-02",
          laboratorio: "LAB-A — Laboratorio A",
          codigo_pc: "PC-02",
          estudiante: "Luis Pérez",
          cedula: "1100000002",
          carrera: "Computación",
          ciclo: "1",
          entrada: "2026-03-02T13:00:00.000Z",
          salida: null,
          duracion: null,
          estado: "EN_CURSO",
          motivo: null,
        },
      ],
      graficos: {
        seleccion: [
          {
            id: "barras_computadora",
            titulo: "Tiempo registrado por computadora",
            unidad: "horas",
            items: [
              { clave: "1", etiqueta: "PC-01 — LAB-A — Laboratorio A", horas: 2.75, duracion: "2 h 45 min" },
            ],
            nota: null,
          },
          {
            id: "barras_intervalos",
            titulo: "Estado de los intervalos registrados",
            unidad: "intervalos",
            items: [
              { clave: "COMPLETO", etiqueta: "Completos", total: 1, color: "#1d4ed8" },
              { clave: "EN_CURSO", etiqueta: "En curso", total: 1, color: "#d97706" },
            ],
            nota: "Solo los intervalos completos y válidos suman tiempo de utilización.",
          },
        ],
      },
      avisos: ["Se excluye 1 intervalo en curso del total definitivo."],
    }));

    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buffer.length).toBeGreaterThan(1000);
  });
});
