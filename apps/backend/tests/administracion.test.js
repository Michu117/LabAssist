const request = require("supertest");

const {
  prepararEntornoPrueba,
  crearPoolPrueba,
  reiniciarEsquema,
} = require("./utilidades/db");

const hayBase = prepararEntornoPrueba();

const { firmarToken, iniciarAuthDoble } = require("./utilidades/auth");
const { crearCapturaCompletada } = require("./utilidades/captura");
const app = hayBase ? require("../src/app") : null;
const { cerrarPool } = require("../src/database/pool");
const { ejecutarMigraciones } = require("../src/database/migrate");
const { reconciliar } = require("../src/database/reconciliar-cuentas");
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

(hayBase ? describe : describe.skip)("Administración de usuarios", () => {
  let pool;
  let auth;
  let tokenEstudiante;
  let tokenTecnico;
  let idEstudiante;
  let idTecnico;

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

  describe("GET /api/v1/usuarios", () => {
    it("responde 401 sin token", async () => {
      const res = await request(app).get("/api/v1/usuarios");
      expect(res.status).toBe(401);
    });

    it("responde 403 a un estudiante", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios")
        .set("Authorization", `Bearer ${tokenEstudiante}`);

      expect(res.status).toBe(403);
      expect(res.body.error.codigo).toBe("PROHIBIDO");
    });

    it("lista los usuarios con total y sin clave ni huella", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(2);
      expect(res.body.data.pagina).toBe(1);
      expect(res.body.data.usuarios).toHaveLength(2);
      expect(JSON.stringify(res.body)).not.toContain("clave");
      expect(JSON.stringify(res.body)).not.toContain("huella");
    });

    it("filtra por tipo", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios?tipo=ESTUDIANTE")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
      expect(res.body.data.usuarios[0].tipo).toBe("ESTUDIANTE");
    });

    it("filtra por búsqueda sobre nombre, cédula o correo", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios?busqueda=1100000007")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
      expect(res.body.data.usuarios[0].cedula).toBe("1100000007");
    });

    it("pagina con pagina y limite", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios?pagina=1&limite=1")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);
      expect(res.body.data.usuarios).toHaveLength(1);
      expect(res.body.data.total).toBe(2);
      expect(res.body.data.limite).toBe(1);
    });

    it("rechaza un tipo inválido con 400", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios?tipo=ADMIN")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe("VALIDACION");
    });
  });

  describe("GET /api/v1/usuarios/:id", () => {
    it("consulta un usuario existente", async () => {
      const res = await request(app)
        .get(`/api/v1/usuarios/${idEstudiante}`)
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);
      expect(res.body.data.usuario).toMatchObject({
        id: idEstudiante,
        tipo: "ESTUDIANTE",
        carrera: "Computación",
      });
      expect(JSON.stringify(res.body)).not.toContain("clave");
    });

    it("responde 404 si el usuario no existe", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios/999999")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(404);
    });

    it("responde 400 si el identificador no es numérico", async () => {
      const res = await request(app)
        .get("/api/v1/usuarios/abc")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/v1/usuarios", () => {
    const nuevoTecnico = {
      nombre: "Fabricio",
      apellido: "Ruiz",
      cedula: "1000000008",
      correo: "fabricio.ruiz@unl.edu.ec",
      contrasena: "Segura123",
      confirmar_contrasena: "Segura123",
    };

    it("crea un Técnico Docente con 201 y su cuenta de acceso", async () => {
      const res = await request(app)
        .post("/api/v1/usuarios")
        .set("Authorization", `Bearer ${tokenTecnico}`)
        .send(nuevoTecnico);

      expect(res.status).toBe(201);
      expect(res.body.data.usuario.tipo).toBe("TECNICO_DOCENTE");
      expect(JSON.stringify(res.body)).not.toContain("clave");

      expect(auth.cuentas.get(res.body.data.usuario.id)).toMatchObject({
        correo: nuevoTecnico.correo,
        tipo: "TECNICO_DOCENTE",
        contrasena: nuevoTecnico.contrasena,
      });
    });

    it("rechaza cédula o correo duplicados con 409", async () => {
      const res = await request(app)
        .post("/api/v1/usuarios")
        .set("Authorization", `Bearer ${tokenTecnico}`)
        .send({ ...nuevoTecnico, correo: "otro@unl.edu.ec" });

      expect(res.status).toBe(409);
    });

    it("responde 403 a un estudiante", async () => {
      const res = await request(app)
        .post("/api/v1/usuarios")
        .set("Authorization", `Bearer ${tokenEstudiante}`)
        .send(nuevoTecnico);

      expect(res.status).toBe(403);
    });
  });

  describe("PATCH /api/v1/usuarios/:id", () => {
    it("actualiza el correo del usuario y el de su cuenta de acceso", async () => {
      const correoNuevo = "ana.perez2@unl.edu.ec";

      const res = await request(app)
        .patch(`/api/v1/usuarios/${idEstudiante}`)
        .set("Authorization", `Bearer ${tokenTecnico}`)
        .send({ correo: correoNuevo });

      expect(res.status).toBe(200);
      expect(res.body.data.usuario.correo).toBe(correoNuevo);

      const { rows } = await pool.query(
        "SELECT correo FROM usuario WHERE id = $1",
        [idEstudiante]
      );
      expect(rows[0].correo).toBe(correoNuevo);
      expect(auth.cuentas.get(idEstudiante).correo).toBe(correoNuevo);
    });

    it("rechaza intentar cambiar tipo o huella con 400", async () => {
      for (const campo of ["tipo", "huella"]) {
        const res = await request(app)
          .patch(`/api/v1/usuarios/${idEstudiante}`)
          .set("Authorization", `Bearer ${tokenTecnico}`)
          .send({ [campo]: "x" });

        expect(res.status).toBe(400);
        expect(res.body.error.codigo).toBe("VALIDACION");
      }
    });

    it("rechaza carrera o ciclo en un Técnico Docente con 400", async () => {
      const res = await request(app)
        .patch(`/api/v1/usuarios/${idTecnico}`)
        .set("Authorization", `Bearer ${tokenTecnico}`)
        .send({ carrera: "Computación" });

      expect(res.status).toBe(400);
    });

    it("responde 404 si el usuario no existe", async () => {
      const res = await request(app)
        .patch("/api/v1/usuarios/999999")
        .set("Authorization", `Bearer ${tokenTecnico}`)
        .send({ nombre: "Nadie" });

      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/v1/usuarios/:id", () => {
    it("responde 409 al intentar eliminar la cuenta propia", async () => {
      const res = await request(app)
        .delete(`/api/v1/usuarios/${idTecnico}`)
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(409);
      expect(res.body.error.mensaje).toBe("No puedes eliminar tu propia cuenta");
    });

    it("elimina un usuario y su token deja de dar acceso", async () => {
      const res = await request(app)
        .delete(`/api/v1/usuarios/${idEstudiante}`)
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(200);

      const perfil = await request(app)
        .get("/api/v1/usuarios/me")
        .set("Authorization", `Bearer ${tokenEstudiante}`);
      expect(perfil.status).toBe(401);

      const consulta = await request(app)
        .get(`/api/v1/usuarios/${idEstudiante}`)
        .set("Authorization", `Bearer ${tokenTecnico}`);
      expect(consulta.status).toBe(404);
      expect(auth.cuentas.has(idEstudiante)).toBe(false);
    });

    it("responde 404 al eliminar un usuario inexistente", async () => {
      const res = await request(app)
        .delete("/api/v1/usuarios/999999")
        .set("Authorization", `Bearer ${tokenTecnico}`);

      expect(res.status).toBe(404);
    });
  });

  describe("Consistencia con el servicio de autenticación", () => {
    const datos = {
      nombre: "Eva", apellido: "Lara", cedula: "1000000016", correo: "eva.lara@unl.edu.ec",
      contrasena: "Segura123", confirmar_contrasena: "Segura123",
    };
    const pedir = (metodo, ruta) => request(app)[metodo](`/api/v1/usuarios${ruta}`)
      .set("Authorization", `Bearer ${tokenTecnico}`);
    const existe = async (correo) =>
      (await pool.query("SELECT 1 FROM usuario WHERE correo = $1", [correo])).rowCount === 1;

    beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
    afterEach(() => {
      auth.fallar = null;
      jest.restoreAllMocks();
    });

    it.each(["antes", "despues"])("no deja usuarios ni cuentas a medias si falla al crear (%s)", async (momento) => {
      const total = auth.cuentas.size;
      auth.fallar = momento;
      const res = await pedir("post", "").send(datos);

      expect(res.status).toBe(503);
      expect(res.body.error.codigo).toBe("AUTH_NO_DISPONIBLE");
      expect(await existe(datos.correo)).toBe(false);
      expect(auth.cuentas.size).toBe(total);
    });

    it("no cambia nada si auth no responde al editar el correo o eliminar", async () => {
      const { id } = (await pedir("post", "").send(datos)).body.data.usuario;
      auth.fallar = "antes";

      expect((await pedir("patch", `/${id}`).send({ correo: "eva.otra@unl.edu.ec" })).status).toBe(503);
      expect((await pedir("delete", `/${id}`)).status).toBe(503);
      expect(await existe(datos.correo)).toBe(true);
      expect(auth.cuentas.get(id).correo).toBe(datos.correo);

      // Lo que no toca la cuenta sigue funcionando durante el corte.
      expect((await pedir("patch", `/${id}`).send({ nombre: "Evita" })).status).toBe(200);
      expect((await pedir("get", `/${id}`)).body.data.usuario.nombre).toBe("Evita");
    });

    it("no toca la cuenta si la base impide eliminar al usuario", async () => {
      const { rows: [{ id }] } = await pool.query("SELECT id FROM usuario WHERE correo = $1", [datos.correo]);
      await crearCapturaCompletada(pool, id);

      expect((await pedir("delete", `/${id}`)).status).toBe(500);
      expect(auth.cuentas.has(id)).toBe(true);
    });

    it("reconcilia cuentas huérfanas y correos distintos sin tocar las recientes", async () => {
      const { rows: [{ id }] } = await pool.query("SELECT id FROM usuario WHERE correo = $1", [datos.correo]);
      auth.cuentas.get(id).correo = "desfasado@unl.edu.ec";
      auth.cuentas.set(90001, { correo: "vieja@unl.edu.ec", creada_en: new Date(Date.now() - 3600000) });
      auth.cuentas.set(90002, { correo: "reciente@unl.edu.ec", creada_en: new Date() });

      const informe = await reconciliar(pool);
      expect(informe.huerfanas.map((c) => c.usuario_id)).toEqual([90001]);
      expect(informe.correoDistinto).toEqual([{ usuario_id: id, correo: datos.correo }]);
      expect(auth.cuentas.has(90001)).toBe(true);

      await reconciliar(pool, { aplicar: true });
      expect(auth.cuentas.has(90001)).toBe(false);
      expect(auth.cuentas.has(90002)).toBe(true);
      expect(auth.cuentas.get(id).correo).toBe(datos.correo);
    });
  });
});
