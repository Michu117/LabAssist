const request = require("supertest");

const {
  prepararEntornoPrueba,
  crearPoolPrueba,
  reiniciarEsquema,
} = require("./utilidades/db");

const hayBase = prepararEntornoPrueba();

const { exigirCambio, firmarToken, iniciarAuthDoble } = require("./utilidades/auth");
const { crearCapturaCompletada } = require("./utilidades/captura");
const app = hayBase ? require("../src/app") : null;
const { cerrarPool } = require("../src/database/pool");
const { ejecutarMigraciones } = require("../src/database/migrate");
const { sembrarTecnico } = require("../src/database/seed-tecnico");

const registroEstudiante = {
  nombre: "Ana",
  apellido: "Pérez",
  cedula: "0100000009",
  correo: "ana.perez@unl.edu.ec",
  carrera: "Computación",
  ciclo: "2026-1",
};

const semillaTecnico = {
  nombre: "Tecnico",
  apellido: "Docente",
  cedula: "1100000007",
  correo: "tecnico@unl.edu.ec",
  clave: "Tecnico123",
};

(hayBase ? describe : describe.skip)("Perfil propio", () => {
  let pool;
  let auth;
  let tokenEstudiante;
  let tokenTecnico;
  let idTecnico;
  let idEstudiante;

  beforeAll(async () => {
    auth = await iniciarAuthDoble();
    pool = crearPoolPrueba();
    await reiniciarEsquema(pool);
    await ejecutarMigraciones(pool);

    idTecnico = (await sembrarTecnico(pool, semillaTecnico)).usuarioId;
    tokenTecnico = firmarToken(idTecnico);
    const registro = await request(app)
      .post("/api/v1/auth/registro")
      .set("Authorization", `Bearer ${tokenTecnico}`)
      .send({ ...registroEstudiante, captura_id: await crearCapturaCompletada(pool, idTecnico) });
    idEstudiante = registro.body.data.usuario.id;
    tokenEstudiante = firmarToken(idEstudiante);
  });

  afterAll(async () => {
    await pool.end();
    await cerrarPool();
    await auth.cerrar();
  });

  describe("GET /api/v1/usuarios/me", () => {
    it("devuelve el perfil del estudiante con su tipo y sin datos sensibles", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${tokenEstudiante}`);

      expect(res.status).toBe(200);
      expect(res.body.data.usuario).toMatchObject({
        nombre: "Ana",
        apellido: "Pérez",
        cedula: "0100000009",
        correo: "ana.perez@unl.edu.ec",
        tipo: "ESTUDIANTE",
        carrera: "Computación",
        ciclo: "2026-1",
      });
      expect(JSON.stringify(res.body)).not.toContain("clave");
      expect(JSON.stringify(res.body)).not.toContain("huella");
    });

    it("responde 401 sin token", async () => {
      const res = await request(app).get("/api/v1/usuarios/me");

      expect(res.status).toBe(401);
      expect(res.body.ok).toBe(false);
    });

    it("no muestra carrera ni ciclo al Técnico Docente", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);
      expect(res.body.data.usuario.tipo).toBe("TECNICO_DOCENTE");
      expect(res.body.data.usuario).not.toHaveProperty("carrera");
      expect(res.body.data.usuario).not.toHaveProperty("ciclo");
    });
  });

  describe("PATCH /api/v1/usuarios/me", () => {
    it("actualiza nombre, apellido, carrera y ciclo", async () => {
      const res = await request(app)
        .patch("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${tokenEstudiante}`)
        .send({ nombre: "Ana Maria", apellido: "Pérez López", ciclo: "2026-2" });

      expect(res.status).toBe(200);
      expect(res.body.data.usuario).toMatchObject({
        nombre: "Ana Maria",
        apellido: "Pérez López",
        ciclo: "2026-2",
      });

      const consulta = await request(app)
        .get("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${tokenEstudiante}`);
      expect(consulta.body.data.usuario.nombre).toBe("Ana Maria");
    });

    it("rechaza cedula, correo, tipo o huella con 400", async () => {
      for (const campo of ["cedula", "correo", "tipo", "huella"]) {
        const res = await request(app)
          .patch("/api/v1/usuarios/me")
          .set("Authorization", `Bearer ${tokenEstudiante}`)
          .send({ [campo]: "x" });

        expect(res.status).toBe(400);
        expect(res.body.error.codigo).toBe("VALIDACION");
      }
    });

    it("rechaza carrera o ciclo en un Técnico Docente con 400", async () => {
      const res = await request(app)
        .patch("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${tokenTecnico}`)
        .send({ carrera: "Computación" });

      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe("VALIDACION");
    });

    it("responde 401 sin token", async () => {
      const res = await request(app)
        .patch("/api/v1/usuarios/me")
        .send({ nombre: "Sin Token" });

      expect(res.status).toBe(401);
    });
  });

  describe("GET /api/v1/usuarios/me/sesion", () => {
    it("devuelve la identidad aunque falte cambiar la contraseña", async () => {
      exigirCambio(idTecnico);
      const pendiente = firmarToken(idTecnico);

      const sesion = await request(app)
        .get("/api/v1/usuarios/me/sesion")
        .set("Authorization", `Bearer ${pendiente}`);
      expect(sesion.status).toBe(200);
      expect(sesion.body.data.usuario).toEqual({
        id: idTecnico,
        nombre: "Tecnico",
        apellido: "Docente",
        correo: "tecnico@unl.edu.ec",
        tipo: "TECNICO_DOCENTE",
        debe_cambiar_contrasena: true,
      });

      const perfil = await request(app)
        .get("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${pendiente}`);
      expect(perfil.status).toBe(403);
      expect(perfil.body.error.codigo).toBe("CAMBIO_CONTRASENA_OBLIGATORIO");
    });

    it("responde 401 sin token", async () => {
      expect((await request(app).get("/api/v1/usuarios/me/sesion")).status).toBe(401);
    });
  });
});
