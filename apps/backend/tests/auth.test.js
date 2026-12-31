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
const { sembrarTecnico } = require("../src/database/seed-tecnico");

const semillaTecnico = {
  nombre: "Tecnico",
  apellido: "Docente",
  cedula: "1100000007",
  correo: "tecnico@unl.edu.ec",
  clave: "Tecnico123",
};

const datosValidos = {
  nombre: "Ana",
  apellido: "Pérez",
  cedula: "0100000009",
  correo: "ana.perez@unl.edu.ec",
  carrera: "Computación",
  ciclo: "2026-1",
};

(hayBase ? describe : describe.skip)("Registro de estudiantes", () => {
  let pool;
  let auth;
  let idTecnico;
  let registroValido;

  beforeAll(async () => {
    auth = await iniciarAuthDoble();
    pool = crearPoolPrueba();
    await reiniciarEsquema(pool);
    await ejecutarMigraciones(pool);
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE usuario CASCADE");
    auth.cuentas.clear();
    auth.fallar = null;
    idTecnico = (await sembrarTecnico(pool, semillaTecnico)).usuarioId;
    registroValido = { ...datosValidos, captura_id: await crearCapturaCompletada(pool, idTecnico) };
  });

  const registrar = (datos, token = firmarToken(idTecnico)) => {
    const peticion = request(app).post("/api/v1/auth/registro");
    if (token) peticion.set("Authorization", `Bearer ${token}`);
    return peticion.send(datos);
  };

  afterAll(async () => {
    await pool.end();
    await cerrarPool();
    await auth.cerrar();
  });

  describe("POST /api/v1/auth/registro", () => {
    it("registra un estudiante con 201 y crea su cuenta temporal", async () => {
      const res = await registrar(registroValido);

      expect(res.status).toBe(201);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.usuario).toMatchObject({
        nombre: "Ana",
        apellido: "Pérez",
        cedula: "0100000009",
        correo: "ana.perez@unl.edu.ec",
        carrera: "Computación",
        ciclo: "2026-1",
        tipo: "ESTUDIANTE",
      });
      expect(res.body.data.usuario.id).toBeDefined();

      expect(res.body.data.usuario.contrasena_temporal).toBe("temporal-de-prueba");
      expect(auth.cuentas.get(res.body.data.usuario.id)).toMatchObject({
        correo: "ana.perez@unl.edu.ec",
        tipo: "ESTUDIANTE",
      });
    });

    it("exige un Técnico Docente", async () => {
      expect((await registrar(registroValido, null)).status).toBe(401);
      const { id } = (await registrar(registroValido)).body.data.usuario;
      expect((await registrar(registroValido, firmarToken(id))).status).toBe(403);
    });

    it("consume la captura una sola vez y solo para quien la inició", async () => {
      expect((await registrar({ ...registroValido, captura_id: "f".repeat(64) })).body.error.codigo)
        .toBe("CAPTURA_INVALIDA");
      expect((await registrar(registroValido)).status).toBe(201);
      const otra = { ...registroValido, cedula: "1710000009", correo: "otra.persona@unl.edu.ec" };
      expect((await registrar(otra)).body.error.codigo).toBe("CAPTURA_INVALIDA");
    });

    it("conserva la captura si auth no responde y permite reintentar", async () => {
      const error = jest.spyOn(console, "error").mockImplementation(() => {});
      auth.fallar = "despues";
      expect((await registrar(registroValido)).status).toBe(503);
      expect(auth.cuentas.size).toBe(1);

      auth.fallar = null;
      expect((await registrar(registroValido)).status).toBe(201);
      error.mockRestore();
    });

    it("no devuelve clave ni huella", async () => {
      const res = await registrar(registroValido);

      const cuerpo = JSON.stringify(res.body);
      expect(cuerpo).not.toContain("clave");
      expect(cuerpo).not.toContain("huella");
    });

    it("rechaza la cédula duplicada con 409", async () => {
      await registrar(registroValido);

      const res = await registrar({ ...registroValido, correo: "otra.persona@unl.edu.ec" });

      expect(res.status).toBe(409);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.codigo).toBe("CONFLICTO");
    });

    it("rechaza el correo duplicado con 409", async () => {
      await registrar(registroValido);

      const res = await registrar({ ...registroValido, cedula: "1710000009" });

      expect(res.status).toBe(409);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.codigo).toBe("CONFLICTO");
    });

    it("rechaza una cédula que no tiene 10 dígitos con 400", async () => {
      const res = await registrar({ ...registroValido, cedula: "010000000" });

      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe("VALIDACION");
      expect(res.body.error.detalles.some((d) => d.campo === "cedula")).toBe(
        true
      );
    });

    it("rechaza una cédula de 11 dígitos con 400", async () => {
      const res = await registrar({ ...registroValido, cedula: "01000000099" });

      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe("VALIDACION");
    });

    it("rechaza un correo que no termina en @unl.edu.ec con 400", async () => {
      const res = await registrar({ ...registroValido, correo: "ana@gmail.com" });

      expect(res.status).toBe(400);
      expect(res.body.error.detalles.some((d) => d.campo === "correo")).toBe(
        true
      );
    });

    it("rechaza campos fuera del UML como huella, rol o contrasena con 400", async () => {
      const res = await registrar({ ...registroValido, huella: "x", rol: "ADMIN", contrasena: "Segura123" });

      expect(res.status).toBe(400);
      expect(res.body.error.codigo).toBe("VALIDACION");
    });
  });
});
