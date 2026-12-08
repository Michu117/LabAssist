const jwt = require("jsonwebtoken");
const request = require("supertest");

const urlPrueba = process.env.HU06_TEST_DATABASE_URL;
if (urlPrueba) {
  const url = new URL(urlPrueba);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    !url.port || url.pathname !== "/labassist_hu06_test" || url.search
  ) {
    throw new Error("HU06_TEST_DATABASE_URL requiere una base dedicada local labassist_hu06_test");
  }
  process.env.DATABASE_URL = urlPrueba;
  process.env.JWT_SECRET = "hu06-pruebas-aisladas";
}

const app = require("../src/app");
const { obtenerPool, cerrarPool } = require("../src/database/pool");
const { ejecutarMigraciones } = require("../src/database/migrate");
const usuariosRepository = require("../src/modules/usuarios/usuarios.repository");

const base = "/api/v1/reportes";

function pdfParser(res, callback) {
  const partes = [];
  res.on("data", (parte) => partes.push(parte));
  res.on("end", () => callback(null, Buffer.concat(partes)));
}

(urlPrueba ? describe : describe.skip)("HU-06 · Reportes", () => {
  let pool;
  let tecnico;
  let tecnicoCambio;
  let otroTecnico;
  let estudiante;
  let laboratorio;
  let laboratorioVacio;
  let sesion1;
  let sesion2;
  let sesionAbierta;
  let asignatura;
  let periodoId;
  let periodoVigenteId;
  let cicloId;
  let consultaAsistencia;
  let consultaUtilizacion;

  async function crearActor(numero, tabla, cambiarClave = false) {
    const correo = `hu06-${numero}@example.test`;
    const { rows: [usuario] } = await pool.query(
      "INSERT INTO usuario (nombre, apellido, cedula, correo) VALUES ('HU06', 'Prueba', $1, $2) RETURNING id",
      [String(numero).padStart(10, "0"), correo]
    );
    await pool.query(
      `INSERT INTO cuenta (usuario_id, cuenta, clave, debe_cambiar_contrasena)
       VALUES ($1, $2, 'fixture', $3)`,
      [usuario.id, correo, cambiarClave]
    );
    await pool.query(
      tabla === "estudiante"
        ? "INSERT INTO estudiante (usuario_id, carrera, ciclo, ciclo_id) VALUES ($1, 'Computación', '1', $2)"
        : "INSERT INTO tecnico_docente (usuario_id) VALUES ($1)",
      tabla === "estudiante" ? [usuario.id, cicloId] : [usuario.id]
    );
    return usuario.id;
  }

  function token(actor) {
    return jwt.sign({ sub: String(actor) }, process.env.JWT_SECRET);
  }

  function get(ruta, actor = tecnico) {
    return request(app).get(ruta).auth(token(actor), { type: "bearer" });
  }

  async function crearSesion({ inicio, fin, estado, asignaturaId = null, periodo = null }) {
    const cerrada = estado === "FINALIZADA";
    const { rows: [sesion] } = await pool.query(
      `INSERT INTO sesion_practica
         (laboratorio_id, inicio, fin, estado, abierta_por_id, abierta_por_nombre,
          finalizada_por_id, finalizada_por_nombre, asignatura_id, periodo_id)
       VALUES ($1, $2, $3, $4, $5, 'Técnico HU06', $6, $7, $8, $9)
       RETURNING id`,
      [
        laboratorio,
        inicio,
        fin,
        estado,
        tecnico,
        cerrada ? tecnico : null,
        cerrada ? "Técnico HU06" : null,
        asignaturaId,
        periodo,
      ]
    );
    return sesion.id;
  }

  async function crearReserva({
    sesionId,
    estudianteId,
    computadoraId,
    creada,
    vence,
    confirmada = null,
    finalizada = null,
    expirada = null,
  }) {
    await pool.query(
      `INSERT INTO sesion_practica_estudiante (sesion_id, estudiante_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [sesionId, estudianteId]
    );
    const { rows: [reserva] } = await pool.query(
      `INSERT INTO reserva
         (sesion_id, estudiante_id, computadora_id, laboratorio_id, creada_en, vence_en,
          asistencia_confirmada_en, ocupacion_finalizada_en, expirada_en, asignatura_id, periodo_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               (SELECT asignatura_id FROM sesion_practica WHERE id = $1),
               (SELECT periodo_id FROM sesion_practica WHERE id = $1))
       RETURNING id`,
      [
        sesionId,
        estudianteId,
        computadoraId,
        laboratorio,
        creada,
        vence,
        confirmada,
        finalizada,
        expirada,
      ]
    );
    return reserva.id;
  }

  beforeAll(async () => {
    pool = obtenerPool();
    const { rows: [entorno] } = await pool.query(
      `SELECT current_database() AS nombre, NOT EXISTS (
         SELECT 1 FROM information_schema.tables
          WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
       ) AS vacia`
    );
    if (entorno.nombre !== "labassist_hu06_test" || !entorno.vacia) {
      throw new Error("Las pruebas HU-06 requieren una base dedicada y vacía");
    }
    await ejecutarMigraciones(pool);

    const { rows: [carrera] } = await pool.query(
      "INSERT INTO carrera (nombre) VALUES ('Computación') RETURNING id"
    );
    const { rows: [ciclo] } = await pool.query(
      "INSERT INTO ciclo (carrera_id, nombre, paralelo) VALUES ($1, '1', 'A') RETURNING id",
      [carrera.id]
    );
    cicloId = ciclo.id;
    const { rows: [asignaturaCreada] } = await pool.query(
      "INSERT INTO asignatura (ciclo_id, codigo, nombre) VALUES ($1, 'SIS-101', 'Sistemas') RETURNING id",
      [cicloId]
    );
    asignatura = asignaturaCreada.id;
    const { rows: [periodo] } = await pool.query(
      "INSERT INTO periodo_academico (nombre, fecha_inicio, fecha_fin) VALUES ('2026-1', '2026-01-01', '2026-06-30') RETURNING id"
    );
    periodoId = periodo.id;
    const { rows: [periodoVigente] } = await pool.query(
      `INSERT INTO periodo_academico (nombre, fecha_inicio, fecha_fin)
       VALUES ('2026-contexto',
         timezone('America/Guayaquil', clock_timestamp())::date - 1,
         timezone('America/Guayaquil', clock_timestamp())::date + 1)
       RETURNING id`
    );
    periodoVigenteId = periodoVigente.id;

    tecnico = await crearActor(1, "tecnico");
    tecnicoCambio = await crearActor(2, "tecnico", true);
    otroTecnico = await crearActor(3, "tecnico");
    estudiante = await crearActor(4, "estudiante");
    const estudiantes = [];
    for (let numero = 5; numero <= 9; numero += 1) {
      estudiantes.push(await crearActor(numero, "estudiante"));
    }

    const { rows: laboratorios } = await pool.query(
      "INSERT INTO laboratorio (codigo, nombre) VALUES ('LAB-A', 'Laboratorio A'), ('LAB-B', 'Laboratorio B') RETURNING id"
    );
    [laboratorio, laboratorioVacio] = laboratorios.map(({ id }) => id);
    const { rows: computadoras } = await pool.query(
      `INSERT INTO computadora (laboratorio_id, codigo_pc, estado_fisico)
       VALUES ($1, 'PC-01', 'NORMAL'), ($1, 'PC-02', 'NORMAL'), ($1, 'PC-03', 'NORMAL')
       RETURNING id`,
      [laboratorio]
    );
    const [pc1, pc2, pc3] = computadoras.map(({ id }) => id);

    sesion1 = await crearSesion({
      inicio: "2026-03-02T13:00:00.000Z",
      fin: "2026-03-02T16:00:00.000Z",
      estado: "FINALIZADA",
      asignaturaId: asignatura,
      periodo: periodoId,
    });
    sesion2 = await crearSesion({
      inicio: "2026-03-03T13:00:00.000Z",
      fin: "2026-03-03T16:00:00.000Z",
      estado: "FINALIZADA",
      asignaturaId: asignatura,
      periodo: periodoId,
    });
    sesionAbierta = await crearSesion({
      inicio: "2026-03-04T13:00:00.000Z",
      fin: null,
      estado: "ABIERTA",
      asignaturaId: asignatura,
      periodo: periodoId,
    });

    await crearReserva({
      sesionId: sesion1,
      estudianteId: estudiantes[0],
      computadoraId: pc1,
      creada: "2026-03-02T12:00:00.000Z",
      vence: "2026-03-02T13:10:00.000Z",
      confirmada: "2026-03-02T13:00:00.000Z",
      finalizada: "2026-03-02T15:45:00.000Z",
    });
    await crearReserva({
      sesionId: sesion1,
      estudianteId: estudiantes[1],
      computadoraId: pc2,
      creada: "2026-03-02T12:00:00.000Z",
      vence: "2026-03-02T13:10:00.000Z",
      confirmada: "2026-03-02T13:00:00.000Z",
      finalizada: "2026-03-02T14:30:00.000Z",
    });
    await crearReserva({
      sesionId: sesion2,
      estudianteId: estudiantes[2],
      computadoraId: pc1,
      creada: "2026-03-03T12:00:00.000Z",
      vence: "2026-03-03T13:10:00.000Z",
      confirmada: "2026-03-03T13:00:00.000Z",
      finalizada: "2026-03-03T15:00:00.000Z",
    });
    await crearReserva({
      sesionId: sesion2,
      estudianteId: estudiantes[3],
      computadoraId: pc2,
      creada: "2026-03-03T12:00:00.000Z",
      vence: "2026-03-03T13:10:00.000Z",
      expirada: "2026-03-03T13:20:00.000Z",
    });
    await crearReserva({
      sesionId: sesionAbierta,
      estudianteId: estudiantes[4],
      computadoraId: pc3,
      creada: "2026-03-04T12:00:00.000Z",
      vence: "2026-03-04T13:10:00.000Z",
    });

  });

  afterAll(cerrarPool);

  it("protege todos los endpoints y evita cachear respuestas", async () => {
    const rutas = [
      `${base}/opciones`,
      `${base}/periodos`,
      `${base}/asistencia`,
      `${base}/utilizacion`,
      `${base}/consultas/11111111-1111-4111-8111-111111111111/pdf`,
    ];
    for (const ruta of rutas) {
      expect((await request(app).get(ruta)).status).toBe(401);
      expect((await get(ruta, estudiante)).status).toBe(403);
      expect((await get(ruta, tecnicoCambio)).status).toBe(403);
    }
    const opciones = await get(`${base}/opciones`);
    expect(opciones.status).toBe(200);
    expect(opciones.headers["cache-control"]).toBe("no-store");
  });

  it("expone opciones reales y declara las limitaciones del modelo", async () => {
    const respuesta = await get(`${base}/opciones`);
    expect(respuesta.body.data.laboratorios.map(({ id }) => id)).toEqual([laboratorio, laboratorioVacio]);
    expect(respuesta.body.data.carreras).toContain("Computación");
    expect(respuesta.body.data.ciclos).toEqual(expect.arrayContaining([
      expect.objectContaining({ carrera: "Computación", ciclo: "1", paralelo: "A" }),
    ]));
    expect(respuesta.body.data.asignaturas).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: asignatura, codigo: "SIS-101", nombre: "Sistemas", carrera: "Computación", ciclo: "1", paralelo: "A" }),
    ]));
    expect(respuesta.body.data.periodos.map(({ nombre }) => nombre)).toContain("2026-1");
    expect(respuesta.body.data.limitaciones).toMatchObject({
      incidencias: { disponible: false },
    });
    expect(respuesta.body.data.limitaciones.paralelo).toBeUndefined();
  });

  it("consulta asistencia con 3 presentes, 1 ausente, 1 pendiente y 75 %", async () => {
    const respuesta = await get(`${base}/asistencia?fecha_inicio=2026-03-01&fecha_fin=2026-03-31`);
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers["cache-control"]).toBe("no-store");
    consultaAsistencia = respuesta.body.data.consulta_id;
    expect(respuesta.body.data.resumen).toMatchObject({
      total_registros: 4,
      presentes: 3,
      ausentes: 1,
      pendientes: 1,
      sesiones: 3,
      estudiantes: 5,
      porcentaje_asistencia: 75,
    });
    expect(respuesta.body.data.detalle).toHaveLength(5);
    expect(respuesta.body.data.filtros.criterio_fechas).toContain("America/Guayaquil");
    expect(respuesta.body.data.graficos.seleccion.some(({ id }) => id === "dona_estados")).toBe(true);
  });

  it("consulta utilización con 6.25 horas válidas y excluye pendientes", async () => {
    const respuesta = await get(`${base}/utilizacion?fecha_inicio=2026-03-01&fecha_fin=2026-03-31`);
    expect(respuesta.status).toBe(200);
    consultaUtilizacion = respuesta.body.data.consulta_id;
    expect(respuesta.body.data.resumen).toMatchObject({
      intervalos_total: 3,
      intervalos_validos: 3,
      intervalos_en_curso: 0,
      intervalos_anomalos: 0,
      horas_validas: 6.25,
      duracion_total: "6 h 15 min",
      computadoras: 2,
    });
    expect(respuesta.body.data.graficos.seleccion.some(({ id }) => id === "barras_computadora")).toBe(true);
  });

  it("suma 2 h y 45 min de intervalos PostgreSQL no superpuestos en la misma PC", async () => {
    const { rows: [pc] } = await pool.query(
      "SELECT id FROM computadora WHERE laboratorio_id = $1 AND codigo_pc = 'PC-03'",
      [laboratorio]
    );
    const sesion1 = await crearSesion({
      inicio: "2026-03-10T13:00:00.000Z",
      fin: "2026-03-10T15:00:00.000Z",
      estado: "FINALIZADA",
    });
    const sesion2 = await crearSesion({
      inicio: "2026-03-10T15:30:00.000Z",
      fin: "2026-03-10T16:15:00.000Z",
      estado: "FINALIZADA",
    });
    await crearReserva({
      sesionId: sesion1, estudianteId: estudiante, computadoraId: pc.id,
      creada: "2026-03-10T12:50:00.000Z", vence: "2026-03-10T13:20:00.000Z",
      confirmada: "2026-03-10T13:00:00.000Z", finalizada: "2026-03-10T15:00:00.000Z",
    });
    await crearReserva({
      sesionId: sesion2, estudianteId: estudiante, computadoraId: pc.id,
      creada: "2026-03-10T15:20:00.000Z", vence: "2026-03-10T15:50:00.000Z",
      confirmada: "2026-03-10T15:30:00.000Z", finalizada: "2026-03-10T16:15:00.000Z",
    });

    const respuesta = await get(
      `${base}/utilizacion?laboratorio_id=${laboratorio}&fecha_inicio=2026-03-10&fecha_fin=2026-03-10`
    );
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.data.resumen).toMatchObject({
      intervalos_total: 2,
      intervalos_validos: 2,
      intervalos_anomalos: 0,
      segundos_validos: 9900,
      horas_validas: 2.75,
      duracion_total: "2 h 45 min",
    });
  });

  it("aplica filtros de laboratorio, carrera, ciclo, fechas y período", async () => {
    const unDia = await get(
      `${base}/asistencia?laboratorio_id=${laboratorio}&carrera=Computaci%C3%B3n&ciclo=1&fecha_inicio=2026-03-02&fecha_fin=2026-03-02`
    );
    expect(unDia.status).toBe(200);
    expect(unDia.body.data.resumen).toMatchObject({
      total_registros: 2,
      presentes: 2,
      ausentes: 0,
      pendientes: 0,
      porcentaje_asistencia: 100,
    });
    const porParalelo = await get(
      `${base}/asistencia?paralelo=A&fecha_inicio=2026-03-02&fecha_fin=2026-03-02`
    );
    expect(porParalelo.status).toBe(200);
    expect(porParalelo.body.data.resumen.registros_incluidos).toBe(2);

    const { rows: [periodo] } = await pool.query(
      "SELECT id FROM periodo_academico WHERE nombre = '2026-1'"
    );
    const conPeriodo = await get(
      `${base}/asistencia?periodo_id=${periodo.id}&fecha_inicio=2026-03-01&fecha_fin=2026-03-02`
    );
    expect(conPeriodo.status).toBe(200);
    expect(conPeriodo.body.data.resumen.total_registros).toBe(2);

    const conAsignatura = await get(
      `${base}/asistencia?asignatura_id=${asignatura}&fecha_inicio=2026-03-01&fecha_fin=2026-03-31`
    );
    expect(conAsignatura.status).toBe(200);
    expect(conAsignatura.body.data.resumen.registros_incluidos).toBe(5);
    expect(conAsignatura.body.data.filtros.asignatura).toMatchObject({
      id: asignatura,
      nombre: "Sistemas",
      ciclo: "1",
      paralelo: "A",
      carrera: "Computación",
    });
    const utilizacionAsignatura = await get(
      `${base}/utilizacion?asignatura_id=${asignatura}&fecha_inicio=2026-03-01&fecha_fin=2026-03-31`
    );
    expect(utilizacionAsignatura.status).toBe(200);
    expect(utilizacionAsignatura.body.data.resumen).toMatchObject({
      intervalos_total: 3,
      horas_validas: 6.25,
    });

    const vacio = await get(
      `${base}/asistencia?fecha_inicio=2026-04-01&fecha_fin=2026-04-30`
    );
    expect(vacio.body.data.resumen.total_registros).toBe(0);
    expect(vacio.body.data.detalle).toEqual([]);
    expect(vacio.body.data.avisos.join(" ")).toContain("Sin registros");
  });

  it("valida filtros y recursos inexistentes", async () => {
    expect((await get(`${base}/asistencia?fecha_inicio=2026-03-31&fecha_fin=2026-03-01`)).status).toBe(400);
    expect((await get(`${base}/asistencia?laboratorio_id=999999`)).status).toBe(404);
    expect((await get(`${base}/asistencia?periodo_id=999999`)).status).toBe(404);
    expect((await get(`${base}/asistencia?asignatura_id=999999`)).status).toBe(404);
    expect((await get(`${base}/asistencia?asignatura_id=${asignatura}&ciclo=2`)).status).toBe(400);
    expect((await get(`${base}/asistencia?asignatura_id=${asignatura}&paralelo=B`)).status).toBe(400);
    expect((await get(`${base}/asistencia?campo=1`)).status).toBe(400);
    expect((await get(`${base}/consultas/no-es-uuid/pdf`)).status).toBe(400);
  });

  it("crea asignaturas y reutiliza su carrera y ciclo", async () => {
    const alta = await request(app)
      .post(`${base}/asignaturas`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ carrera: "Computación", ciclo: "2", paralelo: "B", codigo: "MAT-201", nombre: "Matemática" });
    expect(alta.status).toBe(201);
    expect(alta.body.data.asignatura).toMatchObject({
      carrera: "Computación",
      ciclo: "2",
      paralelo: "B",
      codigo: "MAT-201",
      nombre: "Matemática",
    });
    const mismoNombreOtroCodigo = await request(app)
      .post(`${base}/asignaturas`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ carrera: "Computación", ciclo: "2", paralelo: "B", codigo: "MAT-202", nombre: "Matemática" });
    expect(mismoNombreOtroCodigo.status).toBe(201);
    const codigoDuplicado = await request(app)
      .post(`${base}/asignaturas`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ carrera: "Computación", ciclo: "2", paralelo: "B", codigo: "MAT-201", nombre: "Matemática II" });
    expect(codigoDuplicado.status).toBe(409);
    expect(codigoDuplicado.body.error.codigo).toBe("ASIGNATURA_CODIGO_DUPLICADO");
  });

  it("sincroniza cambios de ciclo del perfil con Ciclo.paralelo nulo sin inventarlo", async () => {
    await usuariosRepository.actualizarPerfil(pool, estudiante, {
      nombre: "HU06",
      apellido: "Prueba",
      carrera: "Computación",
      ciclo: "2",
    });
    const { rows: [actualizado] } = await pool.query(
      `SELECT e.ciclo, c.nombre AS ciclo_normalizado, c.paralelo
         FROM estudiante e JOIN ciclo c ON c.id = e.ciclo_id
        WHERE e.usuario_id = $1`,
      [estudiante]
    );
    expect(actualizado).toEqual({ ciclo: "2", ciclo_normalizado: "2", paralelo: null });
  });

  it("propaga el contexto académico de la sesión a la reserva", async () => {
    const { rows: [lab] } = await pool.query(
      "INSERT INTO laboratorio (codigo, nombre) VALUES ('LAB-C', 'Laboratorio Contexto') RETURNING id"
    );
    const { rows: [pc] } = await pool.query(
      "INSERT INTO computadora (laboratorio_id, codigo_pc, estado_fisico) VALUES ($1, 'PC-01', 'NORMAL') RETURNING id",
      [lab.id]
    );

    const apertura = await request(app)
      .post(`/api/v1/ocupacion/laboratorios/${lab.id}/sesiones`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ asignatura_id: Number(asignatura), periodo_id: Number(periodoVigenteId) });
    expect(apertura.status).toBe(201);

    const sesiones = await request(app)
      .get("/api/v1/reservas/sesiones")
      .auth(token(estudiante), { type: "bearer" });
    expect(sesiones.status).toBe(200);
    expect(sesiones.body.data.sesiones).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: apertura.body.data.sesion.id,
        asignatura_id: asignatura,
        asignatura: "Sistemas",
        paralelo: "A",
        periodo_id: periodoVigenteId,
        periodo_vigente: true,
      }),
    ]));

    const reserva = await request(app)
      .post("/api/v1/reservas")
      .auth(token(estudiante), { type: "bearer" })
      .send({ sesionId: Number(apertura.body.data.sesion.id), computadoraId: Number(pc.id) });
    expect(reserva.status).toBe(201);

    const { rows: [vinculo] } = await pool.query(
      "SELECT asignatura_id, periodo_id FROM reserva WHERE id = $1",
      [reserva.body.data.id]
    );
    expect(vinculo).toEqual({ asignatura_id: asignatura, periodo_id: periodoVigenteId });

    const fechaFutura = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const cambioPeriodo = await request(app)
      .patch(`${base}/periodos/${periodoVigenteId}`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ fecha_inicio: fechaFutura, fecha_fin: fechaFutura });
    expect(cambioPeriodo.status).toBe(409);
    expect(cambioPeriodo.body.error.codigo).toBe("PERIODO_FECHAS_VINCULADAS");
  });

  it("crea, actualiza y valida períodos académicos", async () => {
    const alta = await request(app)
      .post(`${base}/periodos`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ nombre: "2026-2", fecha_inicio: "2026-07-01", fecha_fin: "2026-12-31" });
    expect(alta.status).toBe(201);
    expect(alta.body.data.periodo).toMatchObject({
      nombre: "2026-2",
      fecha_inicio: "2026-07-01",
      fecha_fin: "2026-12-31",
    });

    const duplicado = await request(app)
      .post(`${base}/periodos`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ nombre: "2026-2", fecha_inicio: "2026-07-01", fecha_fin: "2026-12-31" });
    expect(duplicado.status).toBe(409);

    const invalido = await request(app)
      .post(`${base}/periodos`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ nombre: "Inválido", fecha_inicio: "2026-12-31", fecha_fin: "2026-01-01" });
    expect(invalido.status).toBe(400);

    const { rows: [periodo] } = await pool.query(
      "SELECT id FROM periodo_academico WHERE nombre = '2026-2'"
    );
    const actualizacion = await request(app)
      .patch(`${base}/periodos/${periodo.id}`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ fecha_fin: "2026-12-15" });
    expect(actualizacion.status).toBe(200);
    expect(actualizacion.body.data.periodo.fecha_fin).toBe("2026-12-15");

    const rangoInvalido = await request(app)
      .patch(`${base}/periodos/${periodo.id}`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ fecha_inicio: "2027-01-01" });
    expect(rangoInvalido.status).toBe(400);

    const inexistente = await request(app)
      .patch(`${base}/periodos/999999`)
      .auth(token(tecnico), { type: "bearer" })
      .send({ nombre: "Nada" });
    expect(inexistente.status).toBe(404);
  });

  it("descarga el PDF de la consulta, registra la emisión y no mezcla usuarios", async () => {
    const pdf = await get(`${base}/consultas/${consultaAsistencia}/pdf`)
      .buffer(true)
      .parse(pdfParser);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.headers["cache-control"]).toBe("no-store");
    expect(pdf.headers["content-disposition"]).toContain(".pdf");
    expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");

    const { rows } = await pool.query(
      "SELECT tipo, formato, consulta_id::text AS consulta_id FROM reporte_emision WHERE consulta_id = $1",
      [consultaAsistencia]
    );
    expect(rows).toEqual([
      { tipo: "ASISTENCIA", formato: "PDF", consulta_id: consultaAsistencia },
    ]);

    const ajeno = await get(`${base}/consultas/${consultaAsistencia}/pdf`, otroTecnico);
    expect(ajeno.status).toBe(404);

    const utilizacion = await get(`${base}/consultas/${consultaUtilizacion}/pdf`)
      .buffer(true)
      .parse(pdfParser);
    expect(utilizacion.status).toBe(200);
    expect(utilizacion.body.subarray(0, 5).toString()).toBe("%PDF-");

    const inexistente = await get(`${base}/consultas/22222222-2222-4222-8222-222222222222/pdf`);
    expect(inexistente.status).toBe(410);
    expect(inexistente.body.error.codigo).toBe("CONSULTA_EXPIRADA");
  });
});
