const crypto = require("node:crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { prepararEntornoPrueba, crearPoolPrueba, reiniciarEsquema } = require("./utilidades/db");

const hayBase = prepararEntornoPrueba();
jest.mock("../src/services/gmail.service", () => ({ enviarCorreoRecuperacion: jest.fn() }));

const { enviarCorreoRecuperacion } = require("../src/services/gmail.service");
const app = require("../src/app");
const { cerrarPool } = require("../src/database/pool");
const { ejecutarMigraciones } = require("../src/database/migrate");
const { importarCuentas } = require("../src/database/importar-cuentas");

const interna = (peticion, clave = process.env.AUTH_INTERNAL_KEY) =>
  peticion.set("Authorization", `Bearer ${clave}`);
const CUENTAS = "/interno/v1/cuentas";
const tecnico = { usuario_id: 1, correo: "tecnico@unl.edu.ec", tipo: "TECNICO_DOCENTE", contrasena: "Tecnico123" };

(hayBase ? describe : describe.skip)("Servicio de autenticación", () => {
  let pool;

  beforeAll(async () => {
    pool = crearPoolPrueba();
    await reiniciarEsquema(pool);
    expect(await ejecutarMigraciones(pool)).toEqual(["001_cuentas.sql"]);
    expect(await ejecutarMigraciones(pool)).toEqual([]);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE cuenta CASCADE");
    await interna(request(app).post(CUENTAS)).send(tecnico).expect(201);
    enviarCorreoRecuperacion.mockClear();
  });
  afterAll(async () => {
    await pool.end();
    await cerrarPool();
  });

  const entrar = (correo, contrasena) => request(app).post("/api/v1/auth/login").send({ correo, contrasena });

  describe("Inicio de sesión", () => {
    it("emite un RS256 verificable con la clave pública y sin datos personales", async () => {
      const res = await entrar("TECNICO@UNL.EDU.EC", tecnico.contrasena);
      expect(res.status).toBe(200);
      expect(res.body.data.usuario).toEqual({
        id: 1, correo: tecnico.correo, tipo: "TECNICO_DOCENTE", debe_cambiar_contrasena: false,
      });
      const publica = crypto.createPublicKey(process.env.JWT_PRIVATE_KEY);
      const payload = jwt.verify(res.body.data.token, publica, {
        algorithms: ["RS256"], issuer: "labassist-auth", audience: "labassist",
      });
      expect(Object.keys(payload).sort()).toEqual(["aud", "debe_cambiar_contrasena", "exp", "iat", "iss", "sub"]);
      expect(payload.sub).toBe("1");
      expect(JSON.stringify(res.body)).not.toContain("clave");
    });

    it("responde igual a una contraseña incorrecta y a un correo desconocido", async () => {
      const incorrecta = await entrar(tecnico.correo, "Incorrecta123");
      const desconocido = await entrar("nadie@unl.edu.ec", "Segura123");
      expect(incorrecta.status).toBe(401);
      expect(incorrecta.body).toEqual({
        ok: false, error: { codigo: "CREDENCIALES", mensaje: "Credenciales de acceso inválidas", detalles: [] },
      });
      expect([desconocido.status, desconocido.body]).toEqual([401, incorrecta.body]);
    });

    it("valida el formato con 400", async () => {
      expect((await entrar("no-es-correo", "Segura123")).status).toBe(400);
      expect((await entrar("ana@gmail.com", "Segura123")).status).toBe(400);
      expect((await entrar(tecnico.correo, undefined)).status).toBe(400);
    });

    it("rechaza a los estudiantes, que entran con huella", async () => {
      const { body } = await interna(request(app).post(CUENTAS))
        .send({ usuario_id: 2, correo: "ana@unl.edu.ec", tipo: "ESTUDIANTE" });
      const res = await entrar("ana@unl.edu.ec", body.data.contrasena_temporal);
      expect(res.status).toBe(403);
      expect(res.body.error.codigo).toBe("LOGIN_ESTUDIANTE_NO_DISPONIBLE");
    });

    it("limita los intentos fallidos por cuenta sin afectar a las demás", async () => {
      const otro = { ...tecnico, usuario_id: 3, correo: "atacado@unl.edu.ec" };
      await interna(request(app).post(CUENTAS)).send(otro).expect(201);
      for (let i = 0; i < 10; i++) expect((await entrar(otro.correo, "Incorrecta123")).status).toBe(401);
      const bloqueado = await entrar(otro.correo, otro.contrasena);
      expect(bloqueado.status).toBe(429);
      expect(bloqueado.body.error.codigo).toBe("DEMASIADOS_INTENTOS");
      expect((await entrar(tecnico.correo, tecnico.contrasena)).status).toBe(200);
    });
  });

  describe("Cambio de contraseña", () => {
    const cambiar = (token, datos) => request(app).patch("/api/v1/auth/contrasena")
      .set("Authorization", `Bearer ${token}`)
      .send({ contrasena_actual: "Tecnico123", contrasena: "Nueva12345", confirmar_contrasena: "Nueva12345", ...datos });

    it("cambia la contraseña y entrega un token sin la obligación de cambiarla", async () => {
      await pool.query("UPDATE cuenta SET debe_cambiar_contrasena = TRUE");
      const { token } = (await entrar(tecnico.correo, tecnico.contrasena)).body.data;
      expect(jwt.decode(token).debe_cambiar_contrasena).toBe(true);
      const res = await cambiar(token);
      expect(res.status).toBe(200);
      expect(jwt.decode(res.body.data.token)).toMatchObject({ sub: "1", debe_cambiar_contrasena: false });
      expect((await entrar(tecnico.correo, tecnico.contrasena)).status).toBe(401);
      expect((await entrar(tecnico.correo, "Nueva12345")).body.data.usuario.debe_cambiar_contrasena).toBe(false);
    });

    it("rechaza token inválido, clave actual incorrecta y confirmación distinta", async () => {
      const { token } = (await entrar(tecnico.correo, tecnico.contrasena)).body.data;
      expect((await cambiar("falso")).status).toBe(401);
      const incorrecta = await cambiar(token, { contrasena_actual: "Incorrecta123" });
      expect([incorrecta.status, incorrecta.body.error.mensaje]).toEqual([401, "La contraseña actual es incorrecta"]);
      expect((await cambiar(token, { confirmar_contrasena: "Distinta123" })).status).toBe(400);
    });
  });

  describe("Recuperación", () => {
    const pedir = (correo) => request(app).post("/api/v1/auth/forgot-password").send({ correo });
    const restablecer = (token, contrasena = "Final12345") => request(app).post("/api/v1/auth/reset-password")
      .send({ token, contrasena, confirmar_contrasena: contrasena });

    it("envía un enlace de un solo uso y no revela si el correo existe", async () => {
      const desconocido = await pedir("nadie@unl.edu.ec");
      expect(enviarCorreoRecuperacion).not.toHaveBeenCalled();
      const conocido = await pedir(tecnico.correo);
      expect(conocido.body).toEqual(desconocido.body);

      const token = new URL(enviarCorreoRecuperacion.mock.calls[0][1]).searchParams.get("token");
      expect((await pool.query("SELECT token_hash FROM recuperacion_contrasena")).rows[0].token_hash).not.toBe(token);
      expect((await restablecer(token)).status).toBe(200);
      expect((await restablecer(token, "Otra123456")).status).toBe(400);
      expect((await entrar(tecnico.correo, "Final12345")).status).toBe(200);
    });

    it("rechaza un enlace vencido", async () => {
      await pedir(tecnico.correo);
      const token = new URL(enviarCorreoRecuperacion.mock.calls[0][1]).searchParams.get("token");
      await pool.query("UPDATE recuperacion_contrasena SET fecha_expiracion = now() - interval '1 second'");
      expect((await restablecer(token)).body.error.codigo).toBe("TOKEN_INVALIDO");
    });
  });

  describe("API interna", () => {
    it("exige la clave interna; no sirve un token de usuario", async () => {
      const { token } = (await entrar(tecnico.correo, tecnico.contrasena)).body.data;
      expect((await request(app).get(CUENTAS)).status).toBe(401);
      expect((await interna(request(app).get(CUENTAS), "otra")).status).toBe(401);
      expect((await interna(request(app).delete(`${CUENTAS}/1`), token)).status).toBe(401);
    });

    it("genera una contraseña temporal y guarda solo su hash", async () => {
      const { body } = await interna(request(app).post(CUENTAS))
        .send({ usuario_id: 2, correo: "ana@unl.edu.ec", tipo: "ESTUDIANTE" });
      const { rows: [cuenta] } = await pool.query("SELECT * FROM cuenta WHERE usuario_id = 2");
      expect(cuenta.debe_cambiar_contrasena).toBe(true);
      expect(await bcrypt.compare(body.data.contrasena_temporal, cuenta.clave)).toBe(true);
    });

    it("detecta conflictos, cambia el correo y elimina de forma idempotente", async () => {
      await interna(request(app).post(CUENTAS)).send({ ...tecnico, usuario_id: 2 }).expect(409);
      await interna(request(app).post(CUENTAS)).send({ ...tecnico, correo: "otro@unl.edu.ec" }).expect(409);
      await interna(request(app).post(CUENTAS)).send({ ...tecnico, usuario_id: 2, correo: "otro@unl.edu.ec" }).expect(201);
      await interna(request(app).patch(`${CUENTAS}/2`)).send({ correo: tecnico.correo }).expect(409);
      await interna(request(app).patch(`${CUENTAS}/2`)).send({ correo: "nuevo@unl.edu.ec" }).expect(200);
      await interna(request(app).patch(`${CUENTAS}/9`)).send({ correo: "x@unl.edu.ec" }).expect(404);
      const { body } = await interna(request(app).get(`${CUENTAS}?desde=1`));
      expect(body.data.cuentas).toEqual([
        { usuario_id: 2, correo: "nuevo@unl.edu.ec", tipo: "TECNICO_DOCENTE", creada_en: expect.any(String) },
      ]);
      await interna(request(app).delete(`${CUENTAS}/2`)).expect(200);
      await interna(request(app).delete(`${CUENTAS}/2`)).expect(200);
    });
  });

  it("importa las cuentas anteriores conservando ID y contraseña, sin pisar cambios", async () => {
    const hash = await bcrypt.hash("Anterior123", 4);
    const fila = (usuario_id, correo, tipo) => ({ usuario_id, correo, clave: hash, tipo, debe_cambiar_contrasena: false });
    const origen = { query: async () => ({ rows: [
      fila(1, tecnico.correo, "TECNICO_DOCENTE"), fila(7, "rosa@unl.edu.ec", "TECNICO_DOCENTE"), fila(8, "sin@unl.edu.ec", null),
    ] }) };
    expect(await importarCuentas(origen, pool)).toEqual({ total: 3, importadas: 1, sinTipo: [8] });
    expect(await importarCuentas(origen, pool)).toEqual({ total: 3, importadas: 0, sinTipo: [8] });
    expect((await entrar("rosa@unl.edu.ec", "Anterior123")).body.data.usuario.id).toBe(7);
    expect((await entrar(tecnico.correo, tecnico.contrasena)).status).toBe(200);
  });
});
