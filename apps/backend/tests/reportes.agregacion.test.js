const {
  agregarAsistencia,
  agregarUtilizacion,
  formatearDuracion,
  horasDecimales,
} = require("../src/modules/reportes/reportes.agregacion");

function fila(overrides = {}) {
  return {
    sesion_id: 1,
    inicio: new Date("2026-03-02T13:00:00.000Z"),
    fin: new Date("2026-03-02T16:00:00.000Z"),
    sesion_estado: "FINALIZADA",
    laboratorio_id: 1,
    laboratorio_codigo: "LAB-A",
    laboratorio: "Laboratorio A",
    reserva_id: 1,
    estudiante_id: 1,
    estudiante_nombre: "Ana",
    estudiante_apellido: "Pérez",
    cedula: "1100000001",
    carrera: "Computación",
    ciclo: "1",
    paralelo: null,
    asignatura_id: null,
    asignatura: null,
    periodo_id: null,
    periodo: null,
    computadora_id: 1,
    codigo_pc: "PC-01",
    asistencia_confirmada_en: new Date("2026-03-02T13:00:00.000Z"),
    ocupacion_finalizada_en: new Date("2026-03-02T15:00:00.000Z"),
    expirada_en: null,
    cancelada_por_cierre_en: null,
    vence_en: new Date("2026-03-02T13:10:00.000Z"),
    ...overrides,
  };
}

function asistencias({ sesiones = 2, estudiantes = 5, presentes = 4 } = {}) {
  const filas = [];
  for (let sesion = 1; sesion <= sesiones; sesion += 1) {
    for (let estudiante = 1; estudiante <= estudiantes; estudiante += 1) {
      const confirmada = estudiante <= presentes;
      filas.push(fila({
        sesion_id: sesion,
        estudiante_id: estudiante,
        reserva_id: sesion * 100 + estudiante,
        estudiante_apellido: `Estudiante ${estudiante}`,
        inicio: new Date(`2026-03-0${sesion + 1}T13:00:00.000Z`),
        fin: new Date(`2026-03-0${sesion + 1}T16:00:00.000Z`),
        asistencia_confirmada_en: confirmada
          ? new Date(`2026-03-0${sesion + 1}T13:00:00.000Z`)
          : null,
        ocupacion_finalizada_en: confirmada
          ? new Date(`2026-03-0${sesion + 1}T15:00:00.000Z`)
          : null,
      }));
    }
  }
  return filas;
}

describe("HU-06 · agregación de asistencia", () => {
  it("calcula 8 presentes y 2 ausentes sobre 10 registros cerrados (80 %)", () => {
    const { resumen, detalle, graficos } = agregarAsistencia(asistencias());

    expect(resumen).toMatchObject({
      total_registros: 10,
      registros_incluidos: 10,
      presentes: 8,
      ausentes: 2,
      pendientes: 0,
      sesiones: 2,
      estudiantes: 5,
      porcentaje_asistencia: 80,
    });
    expect(detalle).toHaveLength(10);
    expect(graficos.seleccion[0]).toMatchObject({
      id: "dona_estados",
      total: 10,
      items: [
        { clave: "PRESENTE", valor: 8 },
        { clave: "AUSENTE", valor: 2 },
      ],
    });
  });

  it("deduplica por sesión y estudiante y conserva la primera entrada y la última salida", () => {
    const { resumen, detalle } = agregarAsistencia([
      fila({ reserva_id: 1 }),
      fila({
        reserva_id: 2,
        asistencia_confirmada_en: new Date("2026-03-02T14:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T16:00:00.000Z"),
      }),
    ]);

    expect(resumen).toMatchObject({ total_registros: 1, presentes: 1, ausentes: 0 });
    expect(detalle).toHaveLength(1);
    expect(detalle[0]).toMatchObject({
      estado: "PRESENTE",
      entrada: "2026-03-02T13:00:00.000Z",
      salida: "2026-03-02T16:00:00.000Z",
    });
  });

  it("marca pendiente, no ausente, cuando la sesión está abierta sin confirmación", () => {
    const { resumen, detalle, avisos } = agregarAsistencia([
      fila({
        sesion_estado: "ABIERTA",
        fin: null,
        asistencia_confirmada_en: null,
        ocupacion_finalizada_en: null,
      }),
    ]);

    expect(resumen).toMatchObject({
      total_registros: 0,
      presentes: 0,
      ausentes: 0,
      pendientes: 1,
      porcentaje_asistencia: null,
    });
    expect(detalle[0].estado).toBe("PENDIENTE");
    expect(avisos.join(" ")).toContain("No hay registros de sesiones cerradas");
  });

  it("marca ausente cuando la sesión está cerrada y no hubo confirmación", () => {
    const { resumen, detalle } = agregarAsistencia([
      fila({ asistencia_confirmada_en: null, ocupacion_finalizada_en: null }),
    ]);

    expect(resumen).toMatchObject({ total_registros: 1, ausentes: 1, presentes: 0 });
    expect(detalle[0]).toMatchObject({ estado: "AUSENTE", entrada: null, salida: null });
  });

  it("no inventa registros ni ausencias cuando no hay filas de asistencia", () => {
    const { resumen, detalle, graficos, avisos } = agregarAsistencia([]);

    expect(resumen).toMatchObject({
      total_registros: 0,
      registros_incluidos: 0,
      presentes: 0,
      ausentes: 0,
      pendientes: 0,
      sesiones: 0,
      estudiantes: 0,
      porcentaje_asistencia: null,
    });
    expect(detalle).toEqual([]);
    expect(graficos.seleccion).toEqual([]);
    expect(avisos.join(" ")).toContain("Sin registros de asistencia");
  });

  it("agrupa asistencias por identificador de período cuando hay más de uno", () => {
    const { graficos } = agregarAsistencia([
      fila({ sesion_id: 1, estudiante_id: 1, periodo_id: 10, periodo: "2026-1" }),
      fila({ sesion_id: 2, estudiante_id: 2, periodo_id: 20, periodo: "2026-2" }),
    ]);
    expect(graficos.seleccion.find(({ id }) => id === "barras_dimension")).toMatchObject({
      dimension: "periodo",
      items: expect.arrayContaining([
        expect.objectContaining({ clave: 10, etiqueta: "2026-1" }),
        expect.objectContaining({ clave: 20, etiqueta: "2026-2" }),
      ]),
    });
  });

  it("separa paralelos distintos del mismo ciclo para el gráfico de comparación", () => {
    const { graficos } = agregarAsistencia([
      fila({ sesion_id: 1, estudiante_id: 1, paralelo: "A" }),
      fila({ sesion_id: 2, estudiante_id: 2, paralelo: "B" }),
    ]);
    expect(graficos.seleccion.find(({ id }) => id === "barras_dimension")).toMatchObject({
      dimension: "paralelo",
      items: expect.arrayContaining([
        expect.objectContaining({ clave: "A", etiqueta: "A" }),
        expect.objectContaining({ clave: "B", etiqueta: "B" }),
      ]),
    });
  });
});

describe("HU-06 · agregación de utilización", () => {
  it("suma 2 h 45 min y 1 h 30 min como 4 h 15 min y 4.25 horas", () => {
    const { resumen, detalle, graficos } = agregarUtilizacion([
      fila({
        reserva_id: 1,
        computadora_id: 1,
        codigo_pc: "PC-01",
        asistencia_confirmada_en: new Date("2026-03-02T13:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T15:45:00.000Z"),
      }),
      fila({
        reserva_id: 2,
        computadora_id: 2,
        codigo_pc: "PC-02",
        asistencia_confirmada_en: new Date("2026-03-02T13:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T14:30:00.000Z"),
      }),
    ]);

    expect(resumen).toMatchObject({
      intervalos_total: 2,
      intervalos_validos: 2,
      intervalos_en_curso: 0,
      intervalos_anomalos: 0,
      segundos_validos: 15300,
      horas_validas: 4.25,
      duracion_total: "4 h 15 min",
      computadoras: 2,
    });
    expect(detalle.map(({ duracion }) => duracion)).toEqual(["2 h 45 min", "1 h 30 min"]);
    expect(graficos.seleccion.some(({ id }) => id === "barras_computadora")).toBe(true);
  });

  it("suma 2 h y 45 min de la misma computadora como 2 h 45 min", () => {
    const { resumen, detalle } = agregarUtilizacion([
      fila({
        reserva_id: 1,
        computadora_id: 1,
        asistencia_confirmada_en: new Date("2026-03-02T08:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T10:00:00.000Z"),
      }),
      fila({
        reserva_id: 2,
        computadora_id: 1,
        asistencia_confirmada_en: new Date("2026-03-02T10:30:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T11:15:00.000Z"),
      }),
    ]);

    expect(resumen).toMatchObject({
      intervalos_total: 2,
      intervalos_validos: 2,
      intervalos_anomalos: 0,
      segundos_validos: 9900,
      horas_validas: 2.75,
      duracion_total: "2 h 45 min",
      computadoras: 1,
    });
    expect(detalle.map(({ duracion }) => duracion)).toEqual(["2 h 0 min", "45 min"]);
  });

  it("no inventa intervalos ni tiempos cuando no hay filas de utilización", () => {
    const { resumen, detalle, graficos, avisos } = agregarUtilizacion([]);

    expect(resumen).toMatchObject({
      intervalos_total: 0,
      intervalos_validos: 0,
      intervalos_en_curso: 0,
      intervalos_anomalos: 0,
      segundos_validos: 0,
      horas_validas: 0,
      duracion_total: "0 s",
      computadoras: 0,
    });
    expect(detalle).toEqual([]);
    expect(graficos.seleccion).toEqual([]);
    expect(avisos.join(" ")).toContain("Sin intervalos de utilización");
  });

  it("usa el cierre de la sesión como salida cuando no hay fin de ocupación", () => {
    const { resumen, detalle } = agregarUtilizacion([
      fila({
        asistencia_confirmada_en: new Date("2026-03-02T10:00:00.000Z"),
        ocupacion_finalizada_en: null,
        fin: new Date("2026-03-02T12:00:00.000Z"),
      }),
    ]);

    expect(resumen).toMatchObject({
      intervalos_validos: 1,
      horas_validas: 2,
      duracion_total: "2 h 0 min",
    });
    expect(detalle[0]).toMatchObject({
      estado: "COMPLETO",
      salida: "2026-03-02T12:00:00.000Z",
    });
  });

  it("excluye intervalos en curso y anómalos del tiempo válido", () => {
    const { resumen, avisos } = agregarUtilizacion([
      fila({
        reserva_id: 1,
        sesion_estado: "ABIERTA",
        fin: null,
        ocupacion_finalizada_en: null,
      }),
      fila({
        reserva_id: 2,
        computadora_id: 2,
        codigo_pc: "PC-02",
        asistencia_confirmada_en: new Date("2026-03-02T15:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T14:00:00.000Z"),
      }),
    ]);

    expect(resumen).toMatchObject({
      intervalos_total: 2,
      intervalos_validos: 0,
      intervalos_en_curso: 1,
      intervalos_anomalos: 1,
      horas_validas: 0,
    });
    expect(avisos.join(" ")).toContain("Se excluyen 1 intervalos en curso");
    expect(avisos.join(" ")).toContain("Se excluyen 1 intervalos anómalos");
  });

  it("marca superposición del mismo equipo como anómala y conserva el primer uso", () => {
    const { resumen, detalle } = agregarUtilizacion([
      fila({
        reserva_id: 1,
        computadora_id: 1,
        asistencia_confirmada_en: new Date("2026-03-02T10:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T12:00:00.000Z"),
      }),
      fila({
        reserva_id: 2,
        computadora_id: 1,
        asistencia_confirmada_en: new Date("2026-03-02T11:00:00.000Z"),
        ocupacion_finalizada_en: new Date("2026-03-02T13:00:00.000Z"),
      }),
    ]);

    expect(resumen).toMatchObject({
      intervalos_validos: 1,
      intervalos_anomalos: 1,
      horas_validas: 2,
    });
    expect(detalle.find(({ reserva_id }) => reserva_id === 2)).toMatchObject({
      estado: "ANOMALO",
      motivo: "intervalo superpuesto con otro uso del mismo equipo",
    });
  });

  it("agrupa en Otros cuando hay más de 10 computadoras", () => {
    const filas = Array.from({ length: 12 }, (_, indice) => fila({
      reserva_id: indice + 1,
      computadora_id: indice + 1,
      codigo_pc: `PC-${String(indice + 1).padStart(2, "0")}`,
      asistencia_confirmada_en: new Date("2026-03-02T10:00:00.000Z"),
      ocupacion_finalizada_en: new Date("2026-03-02T11:00:00.000Z"),
    }));
    const { graficos } = agregarUtilizacion(filas);
    const barras = graficos.seleccion.find(({ id }) => id === "barras_computadora");

    expect(barras.items).toHaveLength(11);
    expect(barras.items.at(-1)).toMatchObject({
      clave: "otros",
      etiqueta: "Otros (2)",
      horas: 2,
    });
    expect(barras.total_categorias).toBe(12);
  });

  it("formatea duraciones y horas decimales de forma estable", () => {
    expect(formatearDuracion(0)).toBe("0 s");
    expect(formatearDuracion(9900)).toBe("2 h 45 min");
    expect(formatearDuracion(15300)).toBe("4 h 15 min");
    expect(horasDecimales(15300)).toBe(4.25);
    expect(horasDecimales(-10)).toBe(0);
  });
});
